import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderDown,
  Layers,
  Pin,
  Sliders,
  Wrench,
  X,
} from 'lucide-react';
import { PackProject, WeaponProject } from './types/weapon';
import { resolveWeaponMode } from './utils/weaponMode';
import { SimpleModeWorkspace } from './components/simple/SimpleModeWorkspace';
import { TooltipTap } from './components/TooltipTap';
import { WepImportModal } from './components/WepImportModal';
import { ModBrowserModal } from './components/ModBrowserModal';
import { PxlLibraryModal } from './components/PxlLibraryModal';
import { PxlPickerModal } from './components/PxlPickerModal';
import {
  PxlLibraryContext,
  type PxlActiveScope,
  type PxlPickerRequest,
} from './context/PxlLibraryContext';
import type { PxlLibrary } from './types/pxl';
import { parsePxlLibrary } from './utils/pxl/loadPxl';
import { exportPackZip, saveExportBlob } from './utils/modExporter';
import { DEFAULT_ID_NAMESPACE } from './utils/weaponId';
import { generateLuaCode, sanitizeModFolder } from './utils/luaGenerator';
import {
  addWeaponToPack,
  duplicateWeaponInPack,
  moveWeaponInPack,
  removeWeaponFromPack,
  syncPackToSoleWeapon,
  withWeapon,
} from './utils/pack';
import { checkLua } from './utils/luaCheck';
import { rebaseToDonor } from './utils/donorRebase';
import {
  canRedo,
  canUndo,
  commitHistory,
  createHistory,
  redoHistory,
  undoHistory,
  type CommitOptions,
} from './utils/history';
import { DEFAULT_EXPLOSION_EFFECT } from './data/explosionPresets';
import { DEFAULT_AIM_CLIP } from './data/aimClip';
import { DEFAULT_MELEE } from './data/melee';
import { DEFAULT_AIRSTRIKE, cloneAirstrikeConfig } from './data/airstrike';
import { DEFAULT_BEAM, cloneBeamConfig } from './data/beam';
import { stockDonor, stockDonorBaseline } from './data/stockDonors';
import { DEFAULT_BODY, DEFAULT_DIG, DEFAULT_FIRE, DEFAULT_ROAM } from './data/defaults';
import { DEFAULT_CUSTOM_SOUNDS } from './data/soundPresets';
import { DEFAULT_TERRAIN_STAMP } from './data/terrainStamp';
import { DEFAULT_ROLE_ART } from './data/spriteBuilder';
import { UnifiedStageCanvas } from './stage/UnifiedStageCanvas';
import { loadStageLayout, saveStageLayout } from './stage/layout';
import type { FlightRoleMode } from './stage/sim/projectileSim';
import {
  createStageStatusBus,
  type CameraPreset,
  type PosePreviewMode,
  type StageLayout,
  type StageHandle,
  type StageTheme,
  type StageViewportMetrics,
} from './stage/types';
import {
  BUILTIN_STAGE_THEMES,
  SOL_COSMOS_THEME,
  SOL_DAYLIGHT_THEME,
  applyBundledWaWater,
  deleteUserStageTheme,
  getSavedActiveThemeId,
  importLocalWaIcons,
  importStageThemeFiles,
  loadBundledWaWater,
  loadSavedUserStageThemes,
  loadSavedWaIcons,
  probeCommunityLowpolyTheme,
  setSavedActiveThemeId,
} from './utils/waAssets/themeStore';
import {
  buildWorkbenchPanels,
  iconForWorkbenchWindow,
  type WorkbenchWindowId,
} from './components/workbench/workbenchPanels';
import { WorkbenchTopBar } from './components/workbench/WorkbenchTopBar';
import { WorkbenchLeftRail } from './components/workbench/WorkbenchLeftRail';
import { WorkbenchRightSidebar } from './components/workbench/WorkbenchRightSidebar';
import { WorkbenchBottomBar } from './components/workbench/WorkbenchBottomBar';
import { WorkbenchStageHud } from './components/workbench/WorkbenchStageHud';
import { WorkbenchStageTopBar } from './components/workbench/WorkbenchStageTopBar';
import {
  WorkbenchPanelBody,
  WorkbenchWindowManager,
} from './components/workbench/WorkbenchWindowManager';
import {
  createInitialWindowState,
  isPinDockOpen,
  savePinnedHeights,
  workbenchWindowReducer,
} from './components/workbench/windowReducer';
import { StageThemeModal } from './components/workbench/StageThemeModal';
import { WorkbenchHelpModal } from './components/workbench/WorkbenchHelpModal';
import { WorkbenchRolePreviewStrip } from './components/workbench/WorkbenchRolePreviewStrip';
import { CarriedLuaNoticeModal } from './components/workbench/CarriedLuaNoticeModal';
import { extractCarriedPreview } from './utils/carriedPreview';
import { t as __t, useLocale, count , Rich } from './i18n';

type ActiveModal =
  | null
  | { kind: 'wep' }
  | { kind: 'modBrowser'; mode: 'replace' | 'append' }
  | { kind: 'pxl' }
  | { kind: 'theme' }
  | { kind: 'help' }
  | { kind: 'picker'; request: PxlPickerRequest };

function zoomForPreset(preset: CameraPreset, fitZoom: number): number {
  const z = Math.max(0.25, fitZoom);
  if (preset === 'pixel') return 1.0;
  if (preset === 'sky') return Math.max(0.25, Number((z * 0.94).toFixed(2)));
  if (preset === 'targets') return Math.max(1.05, Number((z * 1.48).toFixed(2)));
  if (preset === 'worm') return Math.max(2.0, Number((z * 2.55).toFixed(2)));
  return Number(z.toFixed(2));
}

/**
 * A fresh project is WA's own Grenade.
 *
 * The record is the decoded stock donor (`stockDonors.json`), and the donor is
 * also the diff baseline: the panels show the values the engine really uses,
 * and an untouched export writes `copy_from = "stock.grenade"` plus nothing
 * else. Everything outside the record (hold art, the sprite builder, effects)
 * starts switched off.
 */
const INITIAL_PROJECT: WeaponProject = {
  ...(stockDonor('grenade') as Partial<WeaponProject>),
  donorBaseline: stockDonorBaseline('grenade'),
  body: { ...DEFAULT_BODY, ...(stockDonor('grenade')?.body ?? {}) },
  action: stockDonor('grenade')?.action ?? 'bounce',
  burst: stockDonor('grenade')?.burst ?? 'nothing',
  recordOverrides: { ...(stockDonor('grenade')?.recordOverrides ?? {}) },
  fireType: 'power',
  specialSubtype: stockDonor('grenade')?.specialSubtype ?? 0,
  teleport: false,
  id: `${DEFAULT_ID_NAMESPACE}.grenade`,
  name: 'Grenade',
  description: 'The stock Grenade record, ready to be changed.',
  version: '0.1.0',
  author: 'WormBench Author',
  slot: 'grenade',
  based_on: 'grenade',
  panel_icon: 'grenade',
  defaults: {
    ammo: 3,
    delay: 0,
    crateChance: 15,
    crateType: 'weapon',
    afterUse: 'retreat',
  },
  roamConfig: { ...DEFAULT_ROAM },
  digConfig: { ...DEFAULT_DIG },
  fireConfig: { ...DEFAULT_FIRE },
  missileSprite: {
    enabled: false,
    mode: 'stock',
    stockSprite: 'grenade',
    sheet: '',
    anim: 'rotation',
    frames: 1,
    fps: 15,
    animSpeed: 1.0,
    spinRate: 1.0,
    scale: 1.0,
    mirror: true,
    z: 5.0,
    animate: false,
    spin: true,
    hideStock: true,
  },
  bitFlight: { ...DEFAULT_ROLE_ART },
  behaviorArt: {},
  roamSheets: { flight1: {}, flight2: {} },
  ribbonTrail: {
    enabled: false,
    max: 12,
    every: 2,
    vanish: 2,
    coreWidth: 8,
    glowWidth: 13,
    noise: 0,
    rainbow: false,
    color: '#ffffff',
    target: 'main',
  },
  explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT },
  aimClip: { ...DEFAULT_AIM_CLIP, keys: DEFAULT_AIM_CLIP.keys.map((k) => ({ ...k })) },
  melee: { ...DEFAULT_MELEE },
  airstrike: cloneAirstrikeConfig(DEFAULT_AIRSTRIKE),
  beam: cloneBeamConfig(DEFAULT_BEAM),
  terrainStamp: { ...DEFAULT_TERRAIN_STAMP },
  customSounds: { ...DEFAULT_CUSTOM_SOUNDS },
  extraDependencies: [],
  hold: {
    enabled: false,
    sheet: '',
    handType: 'mid',
    handRadius: 10,
    weapRadius: -8,
    weapRotation: 0,
    scale: 1,
    handScale: 1,
    frames: 1,
    fps: 15,
    animate: false,
    drawHand: true,
    keepWhileFiring: false,
    thrown: true,
    putAway: false,
    handRad: 10,
    handRadLower: 0,
    handRadUpper: 0,
    aimClamp: { enabled: false, up: 60, down: 60 },
  },
  packArt: {},
  customSprites: {},
  enableCustomLua: false,
  customLuaSnippet: '',
  useWepFile: false,
};

export default function App() {
  useLocale();

  const [history, setHistory] = useState(() =>
    createHistory<{ pack: PackProject; activeIndex: number }>({
      pack: {
        id: INITIAL_PROJECT.id,
        name: INITIAL_PROJECT.name,
        author: INITIAL_PROJECT.author,
        version: INITIAL_PROJECT.version,
        weapons: [INITIAL_PROJECT],
      },
      activeIndex: 0,
    }),
  );
  const pack = history.present.pack;
  const activeIndex = Math.min(history.present.activeIndex, Math.max(0, pack.weapons.length - 1));
  const project = pack.weapons[activeIndex] ?? pack.weapons[0];
  const weaponMode = useMemo(() => resolveWeaponMode(project), [project]);
  const [codeJumpTarget, setCodeJumpTarget] = useState<{ sectionId: string; nonce: number } | null>(null);

  const historyRef = useRef(history);
  historyRef.current = history;
  const packRef = useRef(pack);
  packRef.current = pack;
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const commitPackState = useCallback(
    (
      updater: (prev: { pack: PackProject; activeIndex: number }) => {
        pack: PackProject;
        activeIndex: number;
      },
      opts?: CommitOptions,
    ) => {
      setHistory((h) => commitHistory(h, updater(h.present), opts));
    },
    [],
  );

  // Explicit modal state machine + PXL library state
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const activeModalRef = useRef(activeModal);
  activeModalRef.current = activeModal;
  const [pxlLibraries, setPxlLibraries] = useState<PxlLibrary[]>([]);
  const pxlLibrariesRef = useRef(pxlLibraries);
  pxlLibrariesRef.current = pxlLibraries;
  const [activePxlScope, setActivePxlScope] = useState<PxlActiveScope | undefined>(undefined);

  // Notifications & export status
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [justExported, setJustExported] = useState(false);
  const [exportNotice, setExportNotice] = useState<{
    fileName: string;
    path: string | null;
    contents: string;
    warning?: string;
  } | null>(null);
  const [copiedExportPath, setCopiedExportPath] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const exportBadgeTimerRef = useRef<number | null>(null);
  const exportNoticeTimerRef = useRef<number | null>(null);
  const copiedPathTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (exportBadgeTimerRef.current !== null) window.clearTimeout(exportBadgeTimerRef.current);
      if (exportNoticeTimerRef.current !== null) window.clearTimeout(exportNoticeTimerRef.current);
      if (copiedPathTimerRef.current !== null) window.clearTimeout(copiedPathTimerRef.current);
    };
  }, []);

  // Light mode default
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('wf_theme_v2');
      if (stored) return stored === 'dark';
    }
    return false;
  });

  useEffect(() => {
    const root = document.documentElement;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('wf_theme_v2', 'dark');
      themeColor?.setAttribute('content', '#071222');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('wf_theme_v2', 'light');
      themeColor?.setAttribute('content', '#f5f5f4');
    }
  }, [isDark]);

  // Unified Stage Camera, Simulation & Level Theme State
  const stageRef = useRef<StageHandle>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>(() =>
    typeof window === 'undefined'
      ? { width: 1440, height: 900 }
      : { width: window.innerWidth, height: window.innerHeight },
  );
  useEffect(() => {
    const onResize = () =>
      setViewportDims({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isDesktop = viewportDims.width >= 1024;
  const isDesktopRef = useRef(isDesktop);
  isDesktopRef.current = isDesktop;
  const isShortLandscape = !isDesktop && viewportDims.height <= 500 && viewportDims.width > viewportDims.height;

  const stageStatusBus = useMemo(
    () =>
      createStageStatusBus({
        label: 'Ready',
        frame: 0,
        total: 96,
        firing: false,
      }),
    [],
  );

  const fitZoomRef = useRef<number>(1.0);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset | null>('stage');
  const cameraPresetRef = useRef(cameraPreset);
  cameraPresetRef.current = cameraPreset;
  const [cameraZoom, setCameraZoom] = useState<number>(1.0);
  const [cameraPan, setCameraPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [stageLayout, setStageLayout] = useState<StageLayout>(() => loadStageLayout());

  const [editorMode, setEditorMode] = useState<'simple' | 'advanced'>(() => {
    try {
      return localStorage.getItem('wf_editor_mode') === 'simple' ? 'simple' : 'advanced';
    } catch {
      return 'advanced';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('wf_editor_mode', editorMode);
    } catch {
      // ignore storage quota
    }
  }, [editorMode]);

  useEffect(() => {
    saveStageLayout(stageLayout);
  }, [stageLayout]);

  const [posePreview, setPosePreview] = useState<PosePreviewMode>('auto');
  const [previewFlightRole, setPreviewFlightRole] = useState<FlightRoleMode>('auto');
  const [aimDeg, setAimDeg] = useState(18);
  const [facing, setFacing] = useState<1 | -1>(1);
  const [autoLoop, setAutoLoop] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [fireNonce, setFireNonce] = useState(0);
  const [scrubFrame, setScrubFrame] = useState<number | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [showWall, setShowWall] = useState(true);

  const selectCameraPreset = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraZoom(zoomForPreset(preset, fitZoomRef.current));
    setCameraPan({ x: 0, y: 0 });
  }, []);

  const clearCameraPreset = useCallback(() => {
    setCameraPreset(null);
  }, []);

  const handleStageViewportMetrics = useCallback((metrics: StageViewportMetrics) => {
    fitZoomRef.current = metrics.fitZoom;
    setCameraZoom((prevZoom) => {
      const curPreset = cameraPresetRef.current;
      if (curPreset === 'stage' || curPreset === 'sky') {
        return zoomForPreset(curPreset, metrics.fitZoom);
      }
      return prevZoom;
    });
  }, []);

  const adjustZoom = useCallback((delta: number) => {
    setCameraPreset(null);
    setCameraZoom((z) => Math.max(0.25, Math.min(4.0, Number((z + delta).toFixed(2)))));
  }, []);

  const resetStageCamera = useCallback(() => {
    selectCameraPreset('stage');
  }, [selectCameraPreset]);

  // Stage Themes + Preview-Only WA Weapon Icons
  const [stageThemes, setStageThemes] = useState<StageTheme[]>(BUILTIN_STAGE_THEMES);
  const [activeThemeId, setActiveThemeId] = useState<string>(() => getSavedActiveThemeId(isDark));
  const [waIconMap, setWaIconMap] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [userThemes, communityLowpoly, icons] = await Promise.all([
        loadSavedUserStageThemes(),
        probeCommunityLowpolyTheme(),
        loadSavedWaIcons(),
        loadBundledWaWater(),
      ]);
      if (cancelled) return;
      const merged = [
        ...BUILTIN_STAGE_THEMES.map(applyBundledWaWater),
        ...(communityLowpoly ? [communityLowpoly] : []),
        ...userThemes,
      ];
      setStageThemes(merged);
      setWaIconMap(icons);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const defaultStageTheme = isDark ? SOL_COSMOS_THEME : SOL_DAYLIGHT_THEME;
  const activeTheme = useMemo(
    () => stageThemes.find((t) => t.id === activeThemeId) ?? defaultStageTheme,
    [stageThemes, activeThemeId, defaultStageTheme],
  );

  const selectStageTheme = useCallback((id: string) => {
    setActiveThemeId(id);
    setSavedActiveThemeId(id);
  }, []);

  // Workbench Chrome & Explicit Window/Dock Reducer State
  const [leftOpen, setLeftOpen] = useState(true);
  const [leftExpanded, setLeftExpanded] = useState(false);
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 1024,
  );
  const [pinDockWidth, setPinDockWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('wf_pin_dock_width'));
      return Number.isFinite(saved) && saved >= 340 && saved <= 760 ? saved : 420;
    } catch {
      return 420;
    }
  });
  const pinDockWidthRef = useRef(pinDockWidth);
  pinDockWidthRef.current = pinDockWidth;

  const [rightSidebarWidth, setRightSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('wf_right_sidebar_width'));
      return Number.isFinite(saved) && saved >= 276 && saved <= 440 ? saved : 276;
    } catch {
      return 276;
    }
  });
  const rightSidebarWidthRef = useRef(rightSidebarWidth);
  rightSidebarWidthRef.current = rightSidebarWidth;

  const [winState, dispatchWin] = useReducer(
    workbenchWindowReducer,
    undefined,
    createInitialWindowState,
  );
  const { windows, pinnedHeights, windowSubTabs, focusPinnedTarget } = winState;
  const pinDockOpen = isPinDockOpen(winState);
  const pinDockOpenRef = useRef(pinDockOpen);
  pinDockOpenRef.current = pinDockOpen;
  const windowsRef = useRef(windows);
  windowsRef.current = windows;

  const pinnedHeightsRef = useRef(pinnedHeights);
  pinnedHeightsRef.current = pinnedHeights;
  const [pinnedHeightCommitSeq, setPinnedHeightCommitSeq] = useState(0);
  const commitPinnedHeights = useCallback(() => {
    setPinnedHeightCommitSeq((n) => n + 1);
  }, []);
  useEffect(() => {
    if (pinnedHeightCommitSeq === 0) return;
    savePinnedHeights(pinnedHeightsRef.current);
  }, [pinnedHeightCommitSeq]);

  const pinDockResizeRef = useRef<{ startX: number; origW: number } | null>(null);
  const rightSidebarResizeRef = useRef<{ startX: number; origW: number } | null>(null);
  const pinDockRef = useRef<HTMLElement | null>(null);
  const [highlightedPinnedId, setHighlightedPinnedId] = useState<WorkbenchWindowId | null>(null);
  const [mobileTab, setMobileTab] = useState<'tools' | 'inspector' | 'bundle'>('inspector');
  const [mobileActiveTool, setMobileActiveTool] = useState<WorkbenchWindowId>('loadout');
  const [mobileSearchSignal, setMobileSearchSignal] = useState(0);

  const panels = useMemo(() => buildWorkbenchPanels(project), [project]);
  const carriedPreview = useMemo(() => extractCarriedPreview(project), [project]);
  const [carriedNoticeOpen, setCarriedNoticeOpen] = useState(false);
  useEffect(() => {
    if (!carriedPreview) setCarriedNoticeOpen(false);
  }, [carriedPreview]);
  const panelsRef = useRef(panels);
  panelsRef.current = panels;
  const openWindowIds = useMemo(() => windows.map((w) => w.id), [windows]);
  const pinnedWindows = useMemo(() => windows.filter((w) => w.pinned), [windows]);
  const pinnedCount = pinnedWindows.length;
  const floatCount = windows.length - pinnedCount;

  // Auto-scroll newly opened, revealed, or pinned panels into view inside the pinned dock
  useEffect(() => {
    if (!pinDockOpen || !focusPinnedTarget) return;
    let raf1 = 0;
    let raf2 = 0;
    let timer: number | undefined;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const dock = pinDockRef.current;
        const card = dock?.querySelector<HTMLElement>(
          `[data-pinned-window="${focusPinnedTarget.id}"]`,
        );
        if (!dock || !card) return;
        const tallCard = card.getBoundingClientRect().height > dock.getBoundingClientRect().height;
        card.scrollIntoView({ behavior: 'smooth', block: tallCard ? 'start' : 'nearest' });
        setHighlightedPinnedId(focusPinnedTarget.id);
        timer = window.setTimeout(() => {
          setHighlightedPinnedId((cur) => (cur === focusPinnedTarget.id ? null : cur));
        }, 700);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [focusPinnedTarget, pinDockOpen]);

  // Prune windows and reset invalid preview role when panel set / weapon family changes
  useEffect(() => {
    const valid = new Set(panels.map((p) => p.id));
    dispatchWin({ type: 'PRUNE', validIds: valid });
    setMobileActiveTool((cur) => (valid.has(cur) ? cur : 'loadout'));
    if (!valid.has('flight')) {
      setPreviewFlightRole((cur) => (cur === 'auto' ? cur : 'auto'));
    }
  }, [panels]);

  // Auto-frame Sky corridor when switching to Air Strike / Worm on Melee
  const prevFireTypeRef = useRef(project.fireType);
  useEffect(() => {
    if (prevFireTypeRef.current !== project.fireType) {
      prevFireTypeRef.current = project.fireType;
      if (project.fireType === 'cursor' && !project.teleport) {
        selectCameraPreset('sky');
      } else if (project.fireType === 'melee') {
        selectCameraPreset('worm');
      } else {
        selectCameraPreset('stage');
      }
    }
  }, [project.fireType, project.teleport, selectCameraPreset]);

  const triggerFire = useCallback(() => {
    setScrubFrame(null);
    setPosePreview('auto');
    setPlaying(true);
    setFireNonce((n) => n + 1);
  }, []);

  const triggerExplosion = useCallback(() => {
    stageRef.current?.triggerExplosion();
  }, []);

  // Re-clamp floating windows whenever stage container resizes (stable observer, never recreated on edits)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const reclamp = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 100) return;
      dispatchWin({
        type: 'RECLAMP',
        panels: panelsRef.current,
        bounds: { width: rect.width, height: rect.height },
      });
    };
    const ro = new ResizeObserver(reclamp);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isDesktop]);

  const getViewportBounds = () => {
    const rect = viewportRef.current?.getBoundingClientRect();
    return rect ? { width: rect.width, height: rect.height } : undefined;
  };

  const applySubTabSelection = useCallback((id: WorkbenchWindowId, subTab?: string) => {
    if (!subTab) return;
    dispatchWin({ type: 'SET_SUB_TAB', id, subTab });
    if (
      id === 'flight' &&
      ['primary', 'homing', 'clusters', 'homing_bit', 'roam', 'dig'].includes(subTab)
    ) {
      setPreviewFlightRole(subTab as FlightRoleMode);
    }
  }, []);

  const openOrFocusWindow = useCallback(
    (id: WorkbenchWindowId, opts?: { subTab?: string; focusCamera?: boolean }) => {
      const meta = panelsRef.current.find((p) => p.id === id);
      if (opts?.subTab) applySubTabSelection(id, opts.subTab);
      if (opts?.focusCamera && meta?.cameraPreset) {
        selectCameraPreset(meta.cameraPreset);
      }
      if (!isDesktopRef.current) {
        setMobileActiveTool(id);
        setMobileTab('inspector');
        return;
      }
      dispatchWin({
        type: 'OPEN_OR_FOCUS',
        id,
        subTab: opts?.subTab,
        panels: panelsRef.current,
        bounds: getViewportBounds(),
      });
    },
    [applySubTabSelection, selectCameraPreset],
  );

  const toggleWindow = useCallback((id: WorkbenchWindowId) => {
    if (!isDesktopRef.current) {
      setMobileActiveTool(id);
      setMobileTab('inspector');
      return;
    }
    const existing = windowsRef.current.find((w) => w.id === id);
    const closingFlight =
      id === 'flight' &&
      !!existing &&
      !(existing.pinned && (!pinDockOpenRef.current || existing.collapsed));
    dispatchWin({
      type: 'TOGGLE',
      id,
      panels: panelsRef.current,
      bounds: getViewportBounds(),
    });
    if (closingFlight) setPreviewFlightRole('auto');
  }, []);

  const focusWindow = useCallback((id: WorkbenchWindowId) => {
    dispatchWin({ type: 'FOCUS', id });
  }, []);

  const closeWindow = useCallback((id: WorkbenchWindowId) => {
    dispatchWin({ type: 'CLOSE', id });
    if (id === 'flight') setPreviewFlightRole('auto');
  }, []);

  const hideAllFloatingWindows = useCallback(() => {
    dispatchWin({ type: 'CLOSE_ALL_FLOATING' });
  }, []);

  const toggleCollapseWindow = useCallback((id: WorkbenchWindowId) => {
    dispatchWin({ type: 'TOGGLE_COLLAPSE', id });
  }, []);

  const togglePinWindow = useCallback((id: WorkbenchWindowId) => {
    dispatchWin({ type: 'TOGGLE_PIN', id });
  }, []);

  const moveWindow = useCallback((id: WorkbenchWindowId, x: number, y: number) => {
    dispatchWin({
      type: 'MOVE',
      id,
      x,
      y,
      panels: panelsRef.current,
      bounds: getViewportBounds(),
    });
  }, []);

  const resizeWindow = useCallback(
    (
      id: WorkbenchWindowId,
      patch: { width?: number; height?: number; x?: number; pinnedHeight?: number },
    ) => {
      dispatchWin({
        type: 'RESIZE',
        id,
        patch,
        panels: panelsRef.current,
        bounds: getViewportBounds(),
      });
    },
    [],
  );

  const cascadeWindows = useCallback(() => {
    dispatchWin({
      type: 'CASCADE',
      panels: panelsRef.current,
      bounds: getViewportBounds(),
    });
  }, []);

  // Debounced Lua check for Left Rail badge & Right Sidebar telemetry
  // so typing / slider drags never synchronously run full codegen + parser on every tick.
  const [luaCounts, setLuaCounts] = useState<{ errors: number; warnings: number }>(() => {
    const initial = checkLua(generateLuaCode(INITIAL_PROJECT));
    const errors = initial.filter((f) => f.severity === 'error').length;
    return { errors, warnings: initial.length - errors };
  });
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const findings = checkLua(generateLuaCode(project));
      const errors = findings.filter((f) => f.severity === 'error').length;
      setLuaCounts((prev) =>
        prev.errors === errors && prev.warnings === findings.length - errors
          ? prev
          : { errors, warnings: findings.length - errors },
      );
    }, 220);
    return () => window.clearTimeout(timer);
  }, [project]);
  const luaErrorCount = luaCounts.errors;
  const luaWarningCount = luaCounts.warnings;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const handleUndo = useCallback(() => {
    if (!canUndo(historyRef.current)) return;
    setHistory((h) => undoHistory(h));
    showToast(__t('Undone'));
  }, [showToast]);

  const handleRedo = useCallback(() => {
    if (!canRedo(historyRef.current)) return;
    setHistory((h) => redoHistory(h));
    showToast(__t('Redone'));
  }, [showToast]);

  const jumpToLuaSection = useCallback(
    (sectionId: string) => {
      setCodeJumpTarget((prev) => ({ sectionId, nonce: (prev?.nonce ?? 0) + 1 }));
      openOrFocusWindow('code', { subTab: 'files' });
    },
    [openOrFocusWindow],
  );

  // Stable global keyboard shortcuts (reads latest modal/windows/panels from refs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (searchInputRef.current && searchInputRef.current.offsetParent !== null) {
          searchInputRef.current.focus();
        } else {
          setMobileSearchSignal((s) => s + 1);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextInput =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) {
          if (activeModalRef.current === null && !isTextInput) {
            e.preventDefault();
            handleUndo();
          }
          return;
        }
        if (k === 'y' || (k === 'z' && e.shiftKey)) {
          if (activeModalRef.current === null && !isTextInput) {
            e.preventDefault();
            handleRedo();
          }
          return;
        }
        return;
      }
      if (e.altKey) return;
      const interactiveRole = target?.closest(
        'button, a, summary, input, textarea, select, [contenteditable="true"], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="slider"]',
      );
      if (isTextInput || (e.key === ' ' && interactiveRole)) {
        return;
      }
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (activeModalRef.current !== null) {
          setActiveModal(null);
        } else {
          const floatingOnly = windowsRef.current.filter((w) => !w.pinned);
          if (floatingOnly.length > 0) {
            const top = [...floatingOnly].sort((a, b) => b.z - a.z)[0];
            if (top) closeWindow(top.id);
          }
        }
        return;
      }
      if (activeModalRef.current !== null) return;
      if (e.key === ' ') {
        e.preventDefault();
        triggerFire();
      } else if (e.key.toLowerCase() === 'p') {
        setPlaying((p) => !p);
      } else if (/^[1-6]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const targetPanel = panelsRef.current[idx];
        if (targetPanel) toggleWindow(targetPanel.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerFire, closeWindow, toggleWindow, handleUndo, handleRedo]);

  const updateProject = useCallback((patch: Partial<WeaponProject>) => {
    if (patch.burst !== undefined && patch.burst !== 'clusters') {
      setPreviewFlightRole((cur) => (cur === 'clusters' || cur === 'homing_bit' ? 'auto' : cur));
    }
    if (patch.action !== undefined) {
      setPreviewFlightRole((cur) => {
        if (cur === 'homing' && patch.action !== 'homing') return 'auto';
        if (cur === 'roam' && patch.action !== 'roam') return 'auto';
        if (cur === 'dig' && patch.action !== 'dig') return 'auto';
        return cur;
      });
    }
    const isMajorChange =
      patch.fireType !== undefined ||
      patch.based_on !== undefined ||
      patch.useWepFile !== undefined;
    commitPackState(
      (prevState) => {
        const prev = prevState.pack;
        const idx = Math.min(prevState.activeIndex, Math.max(0, prev.weapons.length - 1));
        const current = prev.weapons[idx] ?? prev.weapons[0];
        const donor =
          patch.based_on !== undefined && patch.based_on !== current.based_on
            ? patch.based_on
            : undefined;
        const leavingMelee =
          (current.fireType === 'melee' || !!current.melee?.enabled) &&
          patch.fireType !== undefined &&
          patch.fireType !== 'melee';
        const next: WeaponProject = {
          ...current,
          ...patch,
          ...(leavingMelee && !patch.melee?.enabled
            ? { melee: { ...(current.melee ?? DEFAULT_MELEE), ...(patch.melee ?? {}), enabled: false } }
            : {}),
          ...(leavingMelee && !patch.aimClip?.enabled
            ? {
                aimClip: {
                  ...(current.aimClip ?? DEFAULT_AIM_CLIP),
                  ...(patch.aimClip ?? {}),
                  enabled: false,
                },
              }
            : {}),
        };
        const rebased = donor && !next.useWepFile ? rebaseToDonor(next, donor) : next;
        return { pack: withWeapon(prev, idx, rebased), activeIndex: idx };
      },
      isMajorChange ? undefined : { coalesceKey: 'weapon-edit' },
    );
  }, [commitPackState]);

  const updatePack = useCallback(
    (patch: Partial<PackProject>) => {
      commitPackState(
        (prevState) => ({
          pack: syncPackToSoleWeapon({ ...prevState.pack, ...patch }),
          activeIndex: prevState.activeIndex,
        }),
        { coalesceKey: 'pack-edit' },
      );
    },
    [commitPackState],
  );

  const selectWeapon = useCallback((index: number) => {
    const next = Math.max(0, Math.min(packRef.current.weapons.length - 1, index));
    setHistory((h) => ({ ...h, present: { ...h.present, activeIndex: next } }));
    setPreviewFlightRole('auto');
  }, []);

  const addBlankWeapon = useCallback(() => {
    commitPackState((prevState) => {
      const result = addWeaponToPack(prevState.pack, {
        ...INITIAL_PROJECT,
        id: '',
        name: 'New Weapon',
        customIconFile: undefined,
        customIconPreview: undefined,
      });
      return { pack: result.pack, activeIndex: result.index };
    });
  }, [commitPackState]);

  const duplicateWeapon = useCallback(
    (index: number) => {
      commitPackState((prevState) => {
        const result = duplicateWeaponInPack(prevState.pack, index);
        return { pack: result.pack, activeIndex: result.index };
      });
    },
    [commitPackState],
  );

  const removeWeapon = useCallback(
    (index: number) => {
      commitPackState((prevState) => {
        const result = removeWeaponFromPack(prevState.pack, index);
        return { pack: result.pack, activeIndex: result.index };
      });
    },
    [commitPackState],
  );

  const moveWeapon = useCallback(
    (index: number, delta: -1 | 1) => {
      commitPackState((prevState) => {
        const result = moveWeaponInPack(prevState.pack, index, delta);
        return { pack: result.pack, activeIndex: result.index };
      });
    },
    [commitPackState],
  );

  const openAppendModBrowser = useCallback(() => {
    setActiveModal({ kind: 'modBrowser', mode: 'append' });
  }, []);

  const buildImportedWeapon = (
    prev: WeaponProject,
    parsed: Partial<WeaponProject>,
  ): WeaponProject => {
    const body: WeaponProject['body'] = {
      ...prev.body,
      ...(parsed.body || {}),
      clustlet: {
        ...prev.body.clustlet,
        ...(parsed.body?.clustlet || {}),
      },
    };
    const defaults: WeaponProject['defaults'] = {
      ...prev.defaults,
      ...(parsed.defaults || {}),
    };
    const recordOverrides = { ...(parsed.recordOverrides || {}) };
    const action = parsed.action ?? prev.action;
    const burst = parsed.burst ?? prev.burst;
    const missileSprite = parsed.missileSprite ?? prev.missileSprite;
    const roamConfig = parsed.roamConfig ?? prev.roamConfig;
    const digConfig = parsed.digConfig ?? prev.digConfig;
    const fireConfig = parsed.fireConfig ?? prev.fireConfig;
    const specialSubtype = parsed.specialSubtype ?? prev.specialSubtype;
    const useWepFile = !!parsed.useWepFile && !!parsed.wepFile;

    return {
      ...prev,
      ...parsed,
      body,
      defaults,
      recordOverrides,
      action,
      burst,
      missileSprite,
      roamConfig,
      digConfig,
      fireConfig,
      specialSubtype,
      enableCustomLua: parsed.enableCustomLua ?? false,
      customLuaSnippet: parsed.customLuaSnippet ?? '',
      useWepFile,
      wepFile: parsed.wepFile,
      wepFileName: parsed.wepFileName,
      wepBaseline:
        parsed.wepBaseline ??
        (parsed.wepFile
          ? {
              body: { ...body, clustlet: { ...body.clustlet } },
              action,
              burst,
              recordOverrides: { ...recordOverrides },
              missileSprite: { ...missileSprite },
              roamConfig: { ...roamConfig },
              digConfig: { ...digConfig },
              fireConfig: { ...fireConfig },
              specialSubtype,
            }
          : undefined),
      donorBaseline:
        parsed.donorBaseline ??
        stockDonorBaseline(parsed.based_on ?? prev.based_on) ??
        prev.donorBaseline,
    };
  };

  const handleApplyWepImport = useCallback(
    (
      parsed: Partial<WeaponProject> & {
        replaceProject?: boolean;
        modIcon?: { file: File; preview?: string };
      },
      mode: 'replace' | 'append' = 'replace',
    ) => {
      const replace = !!parsed.replaceProject;
      const importedIcon = replace && mode === 'replace' ? parsed.modIcon : undefined;
      if (replace && mode === 'append') {
        const incoming = buildImportedWeapon(INITIAL_PROJECT, parsed);
        commitPackState((prevState) => {
          const result = addWeaponToPack(prevState.pack, incoming);
          return { pack: result.pack, activeIndex: result.index };
        });
        showToast(__t('Added {name} to the bundle.', { name: parsed.name || __t('weapon') }));
        return;
      }
      commitPackState((prevState) => {
        const prevPack = prevState.pack;
        const idx = Math.min(prevState.activeIndex, Math.max(0, prevPack.weapons.length - 1));
        const open = prevPack.weapons[idx] ?? prevPack.weapons[0];
        const prev = replace ? INITIAL_PROJECT : open;
        const merged = buildImportedWeapon(prev, parsed);
        const next = withWeapon(prevPack, idx, merged);
        return {
          pack: importedIcon
            ? { ...next, iconFile: importedIcon.file, iconPreview: importedIcon.preview }
            : next,
          activeIndex: idx,
        };
      });
      showToast(
        parsed.useWepFile && parsed.wepFile
          ? __t('Imported {file}; the bundle will use that .wep record.', {
              file: parsed.wepFileName || parsed.wepFile.name,
            })
          : __t('Imported {name} record into project.', { name: parsed.name || __t('weapon') }),
      );
    },
    [commitPackState, showToast],
  );

  const handleImportPack = useCallback(
    (imported: PackProject, warnings: string[] = []) => {
      commitPackState(() => ({ pack: imported, activeIndex: 0 }));
      setImportWarnings(warnings);
      showToast(
        warnings.length > 0
          ? __t('Read {weapons} into {bundle}, with {blockers}.', {
              weapons: count(imported.weapons.length, 'weapon'),
              bundle: imported.id,
              blockers: count(warnings.length, 'blocker'),
            })
          : __t('Read {weapons} into {bundle}.', {
              weapons: count(imported.weapons.length, 'weapon'),
              bundle: imported.id,
            }),
      );
    },
    [commitPackState, showToast],
  );

  const addPxlFiles = useCallback(
    async (files: File[]): Promise<{ added: PxlLibrary[]; errors: string[] }> => {
      const added: PxlLibrary[] = [];
      const errors: string[] = [];
      const curLibs = pxlLibrariesRef.current;
      const existingKeys = new Set(curLibs.map((l) => l.key));

      for (const file of files) {
        const key = `${file.name}:${file.size}`;
        if (existingKeys.has(key)) {
          const existing = curLibs.find((l) => l.key === key);
          if (existing) added.push(existing);
          continue;
        }
        try {
          const buf = await file.arrayBuffer();
          const lib = parsePxlLibrary(buf, file.name);
          existingKeys.add(lib.key);
          added.push(lib);
        } catch (err) {
          errors.push((err as Error).message || `Failed to parse ${file.name}`);
        }
      }

      if (added.length > 0) {
        setPxlLibraries((prev) => {
          const seen = new Set(prev.map((l) => l.key));
          const fresh = added.filter((l) => !seen.has(l.key));
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
      }
      return { added, errors };
    },
    [],
  );

  const removePxlLibrary = useCallback((key: string) => {
    setPxlLibraries((prev) => prev.filter((l) => l.key !== key));
    setActivePxlScope((prev) => (prev?.libraryKey === key ? undefined : prev));
  }, []);

  const handleOpenPxlWeapon = useCallback(
    (
      imported: Partial<WeaponProject> & { replaceProject: true },
      scope: PxlActiveScope,
      summary: string[],
    ) => {
      handleApplyWepImport(imported, 'replace');
      setActivePxlScope(scope);
      const notes = summary.filter((s) => /^(icon|hold|firing|flight|sounds)/.test(s));
      showToast(
        notes.length > 0
          ? __t('Opened {name}: {notes}', {
              name: imported.name || __t('weapon'),
              notes: notes.slice(0, 3).join('; '),
            })
          : __t('Opened {name} from .pxl library.', { name: imported.name || __t('weapon') }),
      );
    },
    [handleApplyWepImport, showToast],
  );

  const handleAddPxlWeaponToBundle = useCallback(
    (
      imported: Partial<WeaponProject> & { replaceProject: true },
      scope: PxlActiveScope,
      summary: string[],
    ) => {
      const incoming = buildImportedWeapon(INITIAL_PROJECT, imported);
      commitPackState((prevState) => {
        const result = addWeaponToPack(prevState.pack, incoming);
        return { pack: result.pack, activeIndex: result.index };
      });
      setActivePxlScope(scope);
      const notes = summary.filter((s) => /^(icon|hold|firing|flight|sounds)/.test(s));
      showToast(
        notes.length > 0
          ? __t('Added {name} to bundle: {notes}', {
              name: imported.name || __t('weapon'),
              notes: notes.slice(0, 2).join('; '),
            })
          : __t('Added {name} to the bundle.', { name: imported.name || __t('weapon') }),
      );
    },
    [commitPackState, showToast],
  );

  const handleAddAllPxlWeapons = useCallback(
    (
      items: {
        project: Partial<WeaponProject> & { replaceProject: true };
        scope: PxlActiveScope;
      }[],
      libName: string,
      skipped: string[] = [],
    ) => {
      commitPackState((prevState) => {
        let nextPack = prevState.pack;
        let firstAddedIndex = prevState.activeIndex;
        items.forEach((item, idx) => {
          const incoming = buildImportedWeapon(INITIAL_PROJECT, item.project);
          const res = addWeaponToPack(nextPack, incoming);
          nextPack = res.pack;
          if (idx === 0) firstAddedIndex = res.index;
        });
        return { pack: nextPack, activeIndex: firstAddedIndex };
      });
      setActivePxlScope(items[0]?.scope);
      const skipNote =
        skipped.length > 0
          ? __t(' (skipped {count}: {list})', {
              count: count(skipped.length, 'blocker'),
              list: skipped.slice(0, 2).join('; '),
            })
          : '';
      showToast(
        __t('Added {weapons} from {source} to the bundle{note}.', {
          weapons: count(items.length, 'weapon'),
          source: libName,
          note: skipNote,
        }),
      );
    },
    [showToast],
  );

  const handleExportZip = useCallback(async () => {
    const curPack = packRef.current;
    setIsExporting(true);
    try {
      const unresolved = curPack.weapons
        .map((weapon) => ({
          label: weapon.name || weapon.id,
          names: [
            ...new Set(
              checkLua(generateLuaCode(weapon))
                .filter((finding) => finding.notGenerated)
                .map((finding) => finding.name ?? __t('{rule} at line {line}', { rule: finding.rule, line: finding.line })),
            ),
          ],
        }))
        .filter((entry) => entry.names.length > 0);
      const named = unresolved
        .slice(0, 3)
        .map((entry) => `${__t(entry.label)} (${entry.names.join(', ')})`)
        .join('; ');
      const namedMore =
        unresolved.length > 3 ? __t(' and {count} more weapon(s)', { count: unresolved.length - 3 }) : '';
      const blob = await exportPackZip(curPack);
      const modFolder = sanitizeModFolder(curPack.id);
      const fileName = `${modFolder}.zip`;
      const saved = await saveExportBlob(blob, fileName);
      if (saved.cancelled) return;
      const savedName = saved.path?.split(/[\\/]/).pop() ?? fileName;
      const contents =
        curPack.weapons.length > 1
          ? __t('{weapons}, one mod.toml', { weapons: count(curPack.weapons.length, 'weapon') })
          : 'mod.toml';
      const warning =
        unresolved.length > 0
          ? __t('Carried code in {named}{more} reads names nothing declares: those hooks fail at load (Lua & Bundle Export).', {
              named,
              more: namedMore,
            })
          : undefined;
      setCopiedExportPath(false);
      setJustExported(true);
      if (exportBadgeTimerRef.current !== null) window.clearTimeout(exportBadgeTimerRef.current);
      exportBadgeTimerRef.current = window.setTimeout(() => setJustExported(false), 2500);
      setExportNotice({ fileName: savedName, path: saved.path, contents, warning });
      if (exportNoticeTimerRef.current !== null) window.clearTimeout(exportNoticeTimerRef.current);
      exportNoticeTimerRef.current = window.setTimeout(() => setExportNotice(null), 10000);
    } catch (err: any) {
      const message = err?.message || String(err);
      alert(/^this bundle would not load/.test(message) ? message : __t('Export failed: {message}', { message }));
    } finally {
      setIsExporting(false);
    }
  }, []);

  const copyId = useCallback(() => {
    const id = (packRef.current.weapons[activeIndexRef.current] ?? packRef.current.weapons[0]).id;
    navigator.clipboard.writeText(id);
    showToast(__t('Copied {id} to clipboard.', { id }));
  }, [showToast]);

  const handleImportStageThemeFiles = useCallback(
    async (files: File[]) => {
      const added = await importStageThemeFiles(files);
      if (added.length === 0) {
        showToast(__t('No WA level.dir or PNG map found in dropped files.'));
        return;
      }
      setStageThemes((prev) => {
        const ids = new Set(added.map((t) => t.id));
        return [...prev.filter((t) => !ids.has(t.id)), ...added];
      });
      selectStageTheme(added[0].id);
      showToast(__t('Loaded stage backdrop "{name}".', { name: added[0].name }));
    },
    [selectStageTheme, showToast],
  );

  const handleSelectRoleAndFire = useCallback(
    (role: FlightRoleMode) => {
      setPreviewFlightRole(role);
      triggerFire();
    },
    [triggerFire],
  );

  const handleTogglePlay = useCallback(() => {
    setScrubFrame(null);
    setPlaying((p) => !p);
  }, []);

  const handleStepFrame = useCallback(() => {
    setPlaying(false);
    setScrubFrame(null);
    stageRef.current?.stepFrame(1);
  }, []);

  const handleToggleLoop = useCallback(() => {
    setAutoLoop((v) => !v);
  }, []);

  const handleScrubFrame = useCallback((frame: number) => {
    setPlaying(false);
    setScrubFrame(frame);
  }, []);

  const handleToggleFacing = useCallback(() => {
    setFacing((f) => (f === 1 ? -1 : 1));
  }, []);

  const handleToggleGrid = useCallback(() => setShowGrid((v) => !v), []);
  const handleToggleGuides = useCallback(() => setShowGuides((v) => !v), []);
  const handleToggleWall = useCallback(() => setShowWall((v) => !v), []);
  const handleToggleLeftExpanded = useCallback(() => setLeftExpanded((v) => !v), []);
  const handleTogglePinDock = useCallback(() => dispatchWin({ type: 'TOGGLE_PIN_DOCK' }), []);

  const pxlContextValue = useMemo(
    () => ({
      libraries: pxlLibraries,
      activeScope: activePxlScope,
      openPicker: (request: PxlPickerRequest) => setActiveModal({ kind: 'picker', request }),
      openLibraryModal: () => setActiveModal({ kind: 'pxl' }),
    }),
    [pxlLibraries, activePxlScope],
  );

  const activeToolMeta = panels.find((p) => p.id === mobileActiveTool) ?? panels[0];
  const ActiveToolIcon = iconForWorkbenchWindow(activeToolMeta?.id ?? mobileActiveTool);

  return (
    <PxlLibraryContext.Provider value={pxlContextValue}>
      <div
        className="flex h-screen w-screen flex-col overflow-hidden text-stone-900 dark:text-stone-100"
        style={{ backgroundColor: 'var(--wb-bg)' }}
      >
        <WorkbenchTopBar
          project={project}
          waIconMap={waIconMap}
          panels={panels}
          openWindowIds={openWindowIds}
          onOpenWindow={openOrFocusWindow}
          pinDockOpen={pinDockOpen}
          pinnedCount={pinnedCount}
          onTogglePinDock={handleTogglePinDock}
          isDark={isDark}
          onToggleDark={() => setIsDark((d) => !d)}
          leftOpen={leftOpen}
          onToggleLeft={() => setLeftOpen((v) => !v)}
          rightOpen={rightOpen}
          onToggleRight={() => setRightOpen((v) => !v)}
          searchInputRef={searchInputRef}
          mobileSearchSignal={mobileSearchSignal}
          onOpenHelp={() => setActiveModal({ kind: 'help' })}
          editorMode={editorMode}
          onChangeEditorMode={setEditorMode}
          canUndo={canUndo(history)}
          canRedo={canRedo(history)}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />

        {importWarnings.length > 0 && (
          <div
            role="alert"
            className="z-30 flex items-start justify-between gap-3 border-b border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-100"
          >
            <div className="min-w-0">
              <span className="font-semibold">
                {__t('{count}:', { count: count(importWarnings.length, 'blocker') })}
              </span>{' '}
              <span className="font-mono text-[11px]">
                {importWarnings.slice(0, 3).join(' · ')}
                {importWarnings.length > 3 ? ` (+${importWarnings.length - 3} more)` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setImportWarnings([])}
              aria-label={__t("Dismiss import blockers")}
              className="shrink-0 rounded px-1.5 text-rose-700 hover:bg-rose-100 dark:text-rose-200 dark:hover:bg-rose-900 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Main Workbench Row */}
        {(() => {
          const stageCanvasEl = (
            <UnifiedStageCanvas
              ref={stageRef}
              project={project}
              bundleWeapons={pack.weapons}
              theme={activeTheme}
              layout={stageLayout}
              onLayoutChange={setStageLayout}
              cameraPreset={cameraPreset}
              cameraZoom={cameraZoom}
              onCameraZoomChange={setCameraZoom}
              cameraPan={cameraPan}
              onCameraPanChange={setCameraPan}
              onManualCameraChange={clearCameraPreset}
              onViewportMetrics={handleStageViewportMetrics}
              posePreview={posePreview}
              previewRole={previewFlightRole}
              aimDeg={aimDeg}
              onAimChange={setAimDeg}
              facing={facing}
              autoLoop={autoLoop}
              playing={playing}
              fireNonce={fireNonce}
              scrubFrame={scrubFrame}
              showGrid={showGrid}
              showGuides={showGuides}
              showWall={showWall}
              statusBus={stageStatusBus}
              onDropThemeFiles={handleImportStageThemeFiles}
              className="h-full w-full"
            />
          );

          const stageTopBarEl = (
            <WorkbenchStageTopBar
              cameraPreset={cameraPreset}
              onSelectCameraPreset={selectCameraPreset}
              cameraZoom={cameraZoom}
              onAdjustZoom={adjustZoom}
              onResetCamera={resetStageCamera}
              showGrid={showGrid}
              onToggleGrid={handleToggleGrid}
              showGuides={showGuides}
              onToggleGuides={handleToggleGuides}
              showWall={showWall}
              onToggleWall={handleToggleWall}
              carriedPreview={carriedPreview}
              onOpenCarriedNotice={() => setCarriedNoticeOpen(true)}
            />
          );

          const roleStripEl = (
            <WorkbenchRolePreviewStrip
              project={project}
              previewRole={previewFlightRole}
              onSelectRole={handleSelectRoleAndFire}
              carriedPreview={carriedPreview}
              onOpenCarriedNotice={() => setCarriedNoticeOpen(true)}
            />
          );

          const renderHud = (compactDocked: boolean) => (
            <WorkbenchStageHud
              playing={playing}
              onTogglePlay={handleTogglePlay}
              onStepFrame={handleStepFrame}
              autoLoop={autoLoop}
              onToggleLoop={handleToggleLoop}
              onFire={triggerFire}
              statusBus={stageStatusBus}
              onScrubFrame={handleScrubFrame}
              posePreview={posePreview}
              onChangePose={setPosePreview}
              showRolePicker={weaponMode.supportsRolePicker}
              previewRole={previewFlightRole}
              onChangePreviewRole={handleSelectRoleAndFire}
              aimDeg={aimDeg}
              onChangeAim={setAimDeg}
              facing={facing}
              onToggleFacing={handleToggleFacing}
              openWindowCount={floatCount}
              onCascadeWindows={cascadeWindows}
              onHideAllWindows={hideAllFloatingWindows}
              compactDocked={compactDocked}
              cameraZoom={cameraZoom}
              onAdjustZoom={adjustZoom}
            />
          );

          const renderMobileDrawer = (borderCls: string) => (
            <div
              className={`flex min-h-0 flex-1 flex-col ${borderCls}`}
              style={{ borderColor: 'var(--wb-border)', backgroundColor: 'var(--wb-chrome)' }}
            >
              <div
                role="tablist"
                aria-label={__t("Mobile inspector sections")}
                className="grid grid-cols-3 shrink-0 border-b text-[11px] font-semibold"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === 'inspector'}
                  onClick={() => setMobileTab('inspector')}
                  className={`flex items-center justify-center gap-1 py-2 cursor-pointer ${
                    mobileTab === 'inspector'
                      ? 'border-b-2 border-forge-500 text-forge-700 dark:text-forge-300'
                      : 'text-stone-500 dark:text-stone-400'
                  }`}
                >
                  <Sliders className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{activeToolMeta ? __t(activeToolMeta.short) : __t('Edit')}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === 'tools'}
                  onClick={() => setMobileTab('tools')}
                  className={`flex items-center justify-center gap-1 py-2 cursor-pointer ${
                    mobileTab === 'tools'
                      ? 'border-b-2 border-forge-500 text-forge-700 dark:text-forge-300'
                      : 'text-stone-500 dark:text-stone-400'
                  }`}
                >
                  <Wrench className="h-3.5 w-3.5 shrink-0" />
                  <span>{__t("Tools")}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === 'bundle'}
                  onClick={() => setMobileTab('bundle')}
                  className={`flex items-center justify-center gap-1 py-2 cursor-pointer ${
                    mobileTab === 'bundle'
                      ? 'border-b-2 border-forge-500 text-forge-700 dark:text-forge-300'
                      : 'text-stone-500 dark:text-stone-400'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  <span>{__t('Bundle ({count})', { count: pack.weapons.length })}</span>
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-2.5 wb-compact">
                {mobileTab === 'inspector' ? (
                  <div className="space-y-2.5">
                    <div
                      className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
                      style={{
                        backgroundColor: 'var(--wb-panel-header)',
                        borderColor: 'var(--wb-border)',
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <ActiveToolIcon className="h-3.5 w-3.5 shrink-0 text-forge-600 dark:text-forge-400" />
                        <span className="truncate text-xs font-bold text-stone-900 dark:text-stone-100">
                          {__t(activeToolMeta?.label ?? mobileActiveTool)}
                        </span>
                      </div>
                      <select
                        aria-label={__t("Switch active tool panel")}
                        value={activeToolMeta?.id ?? mobileActiveTool}
                        onChange={(e) => setMobileActiveTool(e.target.value as WorkbenchWindowId)}
                        className="rounded border border-stone-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/70 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
                      >
                        {panels.map((p) => (
                          <option key={p.id} value={p.id}>
                            {__t(p.label)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <WorkbenchPanelBody
                      id={activeToolMeta?.id ?? mobileActiveTool}
                      pack={pack}
                      project={project}
                      activeIndex={activeIndex}
                      previewRole={previewFlightRole}
                      onChangePreviewRole={setPreviewFlightRole}
                      subTab={windowSubTabs[activeToolMeta?.id ?? mobileActiveTool]}
                      onChangeSubTab={(sub) =>
                        applySubTabSelection(activeToolMeta?.id ?? mobileActiveTool, sub)
                      }
                      onSelectWeapon={selectWeapon}
                      onUpdateWeapon={updateProject}
                      onOpenWindow={openOrFocusWindow}
                      onFocusStage={selectCameraPreset}
                      onTriggerExplosion={triggerExplosion}
                      codeJumpTarget={codeJumpTarget}
                    />
                  </div>
                ) : mobileTab === 'tools' ? (
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {panels.map((p) => {
                      const Icon = p.icon;
                      const active = p.id === (activeToolMeta?.id ?? mobileActiveTool);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setMobileActiveTool(p.id);
                            setMobileTab('inspector');
                          }}
                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-semibold cursor-pointer ${
                            active
                              ? 'border-forge-500 bg-forge-500/15 text-forge-700 dark:text-forge-300'
                              : 'border-stone-200 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{__t(p.label)}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <WorkbenchRightSidebar
                    pack={pack}
                    project={project}
                    activeIndex={activeIndex}
                    waIconMap={waIconMap}
                    luaErrorCount={luaErrorCount}
                    luaWarningCount={luaWarningCount}
                    onUpdatePack={updatePack}
                    onUpdateWeapon={updateProject}
                    onSelectWeapon={selectWeapon}
                    onAddWeapon={addBlankWeapon}
                    onImportWeapon={openAppendModBrowser}
                    onDuplicateWeapon={duplicateWeapon}
                    onRemoveWeapon={removeWeapon}
                    onMoveWeapon={moveWeapon}
                    onCopyId={copyId}
                    onOpenWindow={openOrFocusWindow}
                  />
                )}
              </div>
            </div>
          );

          if (editorMode === 'simple') {
            const simplePanelEl = (
              <SimpleModeWorkspace
                project={project}
                waIconMap={waIconMap}
                singleWeaponPack={pack.weapons.length === 1}
                onChange={updateProject}
                onTriggerFire={triggerFire}
                onTriggerExplosion={triggerExplosion}
                onExportZip={handleExportZip}
                onSwitchToAdvanced={() => setEditorMode('advanced')}
              />
            );

            if (isDesktop) {
              return (
                <div className="relative flex min-h-0 flex-1 flex-row">
                  <div
                    className="h-full w-[440px] xl:w-[490px] shrink-0 border-r"
                    style={{ borderColor: 'var(--wb-border)' }}
                  >
                    {simplePanelEl}
                  </div>
                  <main ref={viewportRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                    {stageCanvasEl}
                    {stageTopBarEl}
                    {renderHud(false)}
                  </main>
                </div>
              );
            }

            return (
              <div className="relative flex min-h-0 flex-1 flex-col">
                <main ref={viewportRef} className="relative h-[38vh] min-h-[180px] shrink-0 overflow-hidden">
                  {stageCanvasEl}
                  {stageTopBarEl}
                </main>
                {renderHud(true)}
                <div
                  className="min-h-0 flex-1 border-t"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  {simplePanelEl}
                </div>
              </div>
            );
          }

          if (isDesktop) {
            return (
              <div className="relative flex min-h-0 flex-1 flex-row">
                {leftOpen && (
                  <WorkbenchLeftRail
                    panels={panels}
                    openIds={openWindowIds}
                    expanded={leftExpanded}
                    onToggleExpanded={handleToggleLeftExpanded}
                    onToggleWindow={toggleWindow}
                    luaErrorCount={luaErrorCount}
                    luaWarningCount={luaWarningCount}
                  />
                )}

                <main ref={viewportRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                  {stageCanvasEl}
                  {stageTopBarEl}
                  {roleStripEl}
                  {!pinDockOpen && pinnedWindows.length > 0 && (
                    <button
                      type="button"
                      onClick={() => dispatchWin({ type: 'SET_PIN_DOCK_OPEN', open: true })}
                      title={__t('Expand pinned panels dock ({count})', { count: pinnedWindows.length })}
                      aria-label={__t('Expand pinned panels dock ({count})', { count: pinnedWindows.length })}
                      className="absolute right-0 top-1/2 z-30 flex h-24 w-7 -translate-y-1/2 flex-col items-center justify-center gap-1.5 rounded-l-xl border border-r-0 border-stone-300 bg-white/95 text-stone-800 shadow-xl transition-colors hover:border-forge-500 hover:bg-forge-600 hover:text-white dark:border-stone-600 dark:bg-stone-900/95 dark:text-stone-100 dark:hover:border-forge-400 dark:hover:bg-forge-500 cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      <Pin className="h-3 w-3" aria-hidden="true" />
                      <span className="rounded bg-forge-500/20 px-1 font-mono text-[9px] font-bold tabular-nums">
                        {pinnedWindows.length}
                      </span>
                    </button>
                  )}
                  <WorkbenchWindowManager
                    mode="floating-only"
                    windows={windows}
                    panels={panels}
                    pack={pack}
                    project={project}
                    activeIndex={activeIndex}
                    previewRole={previewFlightRole}
                    onChangePreviewRole={setPreviewFlightRole}
                    windowSubTabs={windowSubTabs}
                    onChangeWindowSubTab={applySubTabSelection}
                    onSelectWeapon={selectWeapon}
                    onUpdateWeapon={updateProject}
                    onFocusWindow={focusWindow}
                    onCloseWindow={closeWindow}
                    onToggleCollapse={toggleCollapseWindow}
                    onTogglePin={togglePinWindow}
                    onMoveWindow={moveWindow}
                    onResizeWindow={resizeWindow}
                    onCommitPinnedHeight={commitPinnedHeights}
                    onOpenWindow={openOrFocusWindow}
                    onFocusStage={selectCameraPreset}
                    onTriggerExplosion={triggerExplosion}
                    codeJumpTarget={codeJumpTarget}
                  />
                  {renderHud(false)}
                </main>

                {/* Non-occluding Pinned Tools Side Dock Column (horizontally resizable + scrollable + collapsible) */}
                {pinDockOpen && (
                  <div className="relative flex h-full shrink-0">
                    {/* Left-edge horizontal resize handle */}
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={__t("Resize pinned panels dock width")}
                      title={__t("Drag to resize pinned sidebar width")}
                      onPointerDown={(e) => {
                        if ((e.target as HTMLElement).closest('button')) return;
                        e.stopPropagation();
                        pinDockResizeRef.current = { startX: e.clientX, origW: pinDockWidthRef.current };
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        const r = pinDockResizeRef.current;
                        if (!r) return;
                        const next = Math.max(340, Math.min(760, Math.round(r.origW + (r.startX - e.clientX))));
                        setPinDockWidth(next);
                      }}
                      onPointerUp={() => {
                        if (!pinDockResizeRef.current) return;
                        pinDockResizeRef.current = null;
                        try {
                          localStorage.setItem('wf_pin_dock_width', String(pinDockWidthRef.current));
                        } catch {
                          // ignore storage quota
                        }
                      }}
                      onPointerCancel={() => {
                        pinDockResizeRef.current = null;
                      }}
                      className="absolute -left-1 bottom-0 top-0 z-20 w-2 cursor-ew-resize hover:bg-forge-400/35"
                    />

                    {/* Very visible edge collapse button */}
                    <button
                      type="button"
                      onClick={() => dispatchWin({ type: 'SET_PIN_DOCK_OPEN', open: false })}
                      title={__t("Collapse pinned panels dock")}
                      aria-label={__t("Collapse pinned panels dock")}
                      className="absolute -left-6 top-1/2 z-30 flex h-24 w-6 -translate-y-1/2 flex-col items-center justify-center gap-1 rounded-l-xl border border-r-0 border-stone-300 bg-white/95 text-stone-800 shadow-xl transition-colors hover:border-forge-500 hover:bg-forge-600 hover:text-white dark:border-stone-600 dark:bg-stone-900/95 dark:text-stone-100 dark:hover:border-forge-400 dark:hover:bg-forge-500 cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      <Pin className="h-3 w-3" aria-hidden="true" />
                    </button>

                    <aside
                      ref={pinDockRef}
                      aria-label={__t("Pinned workbench dock")}
                      className="flex h-full flex-col gap-2 overflow-y-auto border-l p-2"
                      style={{
                        width: `min(${pinDockWidth}px, 55vw)`,
                        backgroundColor: 'var(--wb-chrome)',
                        borderColor: 'var(--wb-border)',
                      }}
                    >
                      {pinnedWindows.length > 0 ? (
                        <WorkbenchWindowManager
                          mode="pinned-only"
                          highlightedPinnedId={highlightedPinnedId}
                          windows={windows}
                          panels={panels}
                          pack={pack}
                          project={project}
                          activeIndex={activeIndex}
                          previewRole={previewFlightRole}
                          onChangePreviewRole={setPreviewFlightRole}
                          windowSubTabs={windowSubTabs}
                          onChangeWindowSubTab={applySubTabSelection}
                          onSelectWeapon={selectWeapon}
                          onUpdateWeapon={updateProject}
                          onFocusWindow={focusWindow}
                          onCloseWindow={closeWindow}
                          onToggleCollapse={toggleCollapseWindow}
                          onTogglePin={togglePinWindow}
                          onMoveWindow={moveWindow}
                          onResizeWindow={resizeWindow}
                          onCommitPinnedHeight={commitPinnedHeights}
                          onOpenWindow={openOrFocusWindow}
                          onFocusStage={selectCameraPreset}
                          onTriggerExplosion={triggerExplosion}
                          codeJumpTarget={codeJumpTarget}
                        />
                      ) : (
                        <div
                          className="rounded-xl border border-dashed p-4 text-center text-xs text-stone-500 dark:text-stone-400"
                          style={{ borderColor: 'var(--wb-border)' }}
                        >
                          {__t("Click any tool from the left rail to pin it here. Lua & Bundle Export opens floating by default and can still be pinned manually.")}
                        </div>
                      )}
                    </aside>
                  </div>
                )}

                {rightOpen && (
                  <div className="relative flex h-full shrink-0">
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={__t("Resize bundle sidebar width")}
                      title={__t("Drag to resize bundle sidebar width")}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        rightSidebarResizeRef.current = {
                          startX: e.clientX,
                          origW: rightSidebarWidthRef.current,
                        };
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        const r = rightSidebarResizeRef.current;
                        if (!r) return;
                        const next = Math.max(276, Math.min(440, Math.round(r.origW + (r.startX - e.clientX))));
                        setRightSidebarWidth(next);
                      }}
                      onPointerUp={() => {
                        if (!rightSidebarResizeRef.current) return;
                        rightSidebarResizeRef.current = null;
                        try {
                          localStorage.setItem('wf_right_sidebar_width', String(rightSidebarWidthRef.current));
                        } catch {
                          // ignore storage quota
                        }
                      }}
                      onPointerCancel={() => {
                        rightSidebarResizeRef.current = null;
                      }}
                      className="absolute -left-1 bottom-0 top-0 z-20 w-2 cursor-ew-resize hover:bg-forge-400/35"
                    />
                    <WorkbenchRightSidebar
                      pack={pack}
                      project={project}
                      activeIndex={activeIndex}
                      waIconMap={waIconMap}
                      luaErrorCount={luaErrorCount}
                      luaWarningCount={luaWarningCount}
                      onUpdatePack={updatePack}
                      onUpdateWeapon={updateProject}
                      onSelectWeapon={selectWeapon}
                      onAddWeapon={addBlankWeapon}
                      onImportWeapon={openAppendModBrowser}
                      onDuplicateWeapon={duplicateWeapon}
                      onRemoveWeapon={removeWeapon}
                      onMoveWeapon={moveWeapon}
                      onCopyId={copyId}
                      onOpenWindow={openOrFocusWindow}
                      onJumpToLua={jumpToLuaSection}
                      width={rightSidebarWidth}
                    />
                  </div>
                )}
              </div>
            );
          }

          if (isShortLandscape) {
            return (
              <div className="relative flex min-h-0 flex-1 flex-row">
                <div className="flex min-h-0 w-[52%] min-w-[260px] flex-col">
                  <main ref={viewportRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                    {stageCanvasEl}
                    {stageTopBarEl}
                    {roleStripEl}
                  </main>
                  {renderHud(true)}
                </div>
                {renderMobileDrawer('w-[48%] border-l')}
              </div>
            );
          }

          return (
            <div className="relative flex min-h-0 flex-1 flex-col">
              <main ref={viewportRef} className="relative h-[42vh] min-h-[180px] shrink-0 overflow-hidden">
                {stageCanvasEl}
                {stageTopBarEl}
              </main>
              {renderHud(true)}
              {renderMobileDrawer('border-t')}
            </div>
          );
        })()}

        <WorkbenchBottomBar
          pack={pack}
          pxlLibraryCount={pxlLibraries.length}
          isExporting={isExporting}
          justExported={justExported}
          onImportWep={() => setActiveModal({ kind: 'wep' })}
          onBrowsePxl={() => setActiveModal({ kind: 'pxl' })}
          onBrowseMods={() => setActiveModal({ kind: 'modBrowser', mode: 'replace' })}
          onExportZip={handleExportZip}
          activeTheme={activeTheme}
          themes={stageThemes}
          onSelectTheme={selectStageTheme}
          onOpenThemeModal={() => setActiveModal({ kind: 'theme' })}
        />

        {/* Explicit Single-Modal Layer */}
        <WorkbenchHelpModal
          open={activeModal?.kind === 'help'}
          onClose={() => setActiveModal(null)}
        />

        <StageThemeModal
          open={activeModal?.kind === 'theme'}
          onClose={() => setActiveModal(null)}
          themes={stageThemes}
          activeThemeId={activeTheme.id}
          onSelectTheme={selectStageTheme}
          onImportFiles={handleImportStageThemeFiles}
          onAddTheme={(theme) => {
            setStageThemes((prev) => [...prev.filter((t) => t.id !== theme.id), theme]);
            selectStageTheme(theme.id);
          }}
          onDeleteTheme={async (id) => {
            await deleteUserStageTheme(id);
            setStageThemes((prev) => prev.filter((t) => t.id !== id));
            if (activeThemeId === id) selectStageTheme(defaultStageTheme.id);
          }}
          onLoadWaIcons={async (files) => {
            const loaded = await importLocalWaIcons(files);
            setWaIconMap((prev) => ({ ...prev, ...loaded }));
            showToast(__t('Loaded {count} local preview icon(s).', { count: Object.keys(loaded).length }));
          }}
          waIconCount={Object.keys(waIconMap).length}
        />

        {activeModal?.kind === 'modBrowser' && (
          <ModBrowserModal
            onClose={() => setActiveModal(null)}
            showToast={showToast}
            onImport={(parsed) => handleApplyWepImport(parsed, activeModal.mode)}
            onImportPack={handleImportPack}
            appendToPack={activeModal.mode === 'append'}
          />
        )}

        {activeModal?.kind === 'pxl' && (
          <PxlLibraryModal
            libraries={pxlLibraries}
            onAddFiles={addPxlFiles}
            onRemoveLibrary={removePxlLibrary}
            onOpenWeapon={handleOpenPxlWeapon}
            onAddWeaponToBundle={handleAddPxlWeaponToBundle}
            onAddAllWeapons={handleAddAllPxlWeapons}
            onClose={() => setActiveModal(null)}
          />
        )}

        {activeModal?.kind === 'picker' && (
          <PxlPickerModal
            request={activeModal.request}
            libraries={pxlLibraries}
            activeScope={activePxlScope}
            onAddFiles={async (list) => {
              const res = await addPxlFiles(Array.from(list));
              if (res.errors.length > 0) showToast(res.errors[0]);
            }}
            onClose={() => setActiveModal(null)}
          />
        )}

        <WepImportModal
          isOpen={activeModal?.kind === 'wep'}
          onClose={() => setActiveModal(null)}
          onApply={(parsed) => handleApplyWepImport(parsed, 'replace')}
        />

        <CarriedLuaNoticeModal
          open={carriedNoticeOpen && !!carriedPreview}
          info={carriedPreview}
          onClose={() => setCarriedNoticeOpen(false)}
          onOpenCarriedLua={() => {
            setCarriedNoticeOpen(false);
            openOrFocusWindow('code', { subTab: 'carried' });
          }}
        />

        <TooltipTap />

        {exportNotice && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-12 right-4 z-50 w-full max-w-md rounded-xl border border-stone-700/80 bg-stone-900 p-3.5 text-xs text-white shadow-2xl dark:border-stone-300/80 dark:bg-stone-100 dark:text-stone-900"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forge-400 dark:text-forge-600" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="font-semibold">
                  <Rich text="Exported <code>{file}</code>" vars={{ file: exportNotice.fileName }} />
                </div>
                <div className="text-[11px] text-stone-300 dark:text-stone-600">
                  <Rich text="Includes {contents}." vars={{ contents: exportNotice.contents }} />
                </div>
                {exportNotice.path ? (
                  <div className="rounded-lg border border-stone-700/80 bg-stone-950/80 p-2 dark:border-stone-300 dark:bg-white">
                    <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500">
                      <span className="inline-flex items-center gap-1">
                        <FolderDown className="h-3 w-3" aria-hidden="true" />
                        <span>{__t("Downloaded to")}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(exportNotice.path!);
                          setCopiedExportPath(true);
                          if (copiedPathTimerRef.current !== null) {
                            window.clearTimeout(copiedPathTimerRef.current);
                          }
                          copiedPathTimerRef.current = window.setTimeout(
                            () => setCopiedExportPath(false),
                            1500,
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-sky-300 hover:bg-stone-800 dark:text-sky-700 dark:hover:bg-stone-100 cursor-pointer"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>{copiedExportPath ? __t('Copied') : __t('Copy path')}</span>
                      </button>
                    </div>
                    <code className="block break-all select-all font-mono text-[11px] text-stone-100 dark:text-stone-900">
                      {exportNotice.path}
                    </code>
                  </div>
                ) : (
                  <div className="text-[11px] text-stone-300 dark:text-stone-600">
                    {__t("Saved to your browser's Downloads folder.")}
                  </div>
                )}
                {exportNotice.warning && (
                  <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200 dark:text-amber-800">
                    {exportNotice.warning}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setExportNotice(null)}
                aria-label={__t("Dismiss export notice")}
                className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-white dark:text-stone-500 dark:hover:bg-stone-200 dark:hover:text-stone-900 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {toastMessage && !exportNotice && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-12 right-4 z-50 flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xl dark:bg-stone-100 dark:text-stone-900"
          >
            <CheckCircle2 className="h-4 w-4 text-forge-400 dark:text-forge-600" aria-hidden="true" />
            <span>{toastMessage}</span>
          </div>
        )}
      </div>
    </PxlLibraryContext.Provider>
  );
}
