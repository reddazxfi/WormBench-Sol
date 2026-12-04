import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  type StageStatus,
  type StageStatusBus,
  type StageTheme,
  type StageViewportMetrics,
} from './stage/types';
import {
  BUILTIN_STAGE_THEMES,
  SOL_COSMOS_THEME,
  deleteUserStageTheme,
  importLocalWaIcons,
  importStageThemeFiles,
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
  FLOATING_HUD_CLEARANCE,
  WorkbenchPanelBody,
  WorkbenchWindowManager,
  type FloatingWindowState,
} from './components/workbench/WorkbenchWindowManager';
import { StageThemeModal } from './components/workbench/StageThemeModal';
import { t as __t, useLocale, count , Rich } from './i18n';

const StageReadoutPill: React.FC<{
  statusBus: StageStatusBus;
  aimDeg: number;
  themeName: string;
}> = ({ statusBus, aimDeg, themeName }) => {
  const [status, setStatus] = useState<StageStatus>(() => statusBus.get());

  useEffect(() => {
    setStatus(statusBus.get());
    return statusBus.subscribe(setStatus);
  }, [statusBus]);

  return (
    <div
      className="pointer-events-none absolute right-2.5 top-2.5 z-10 flex items-center gap-2 rounded-lg border px-2.5 py-1 font-mono text-[10px] text-stone-700 shadow-sm tabular-nums dark:text-stone-200"
      style={{
        backgroundColor: 'var(--wb-hud)',
        borderColor: 'var(--wb-border)',
      }}
    >
      <span className="font-semibold">{__t(status.label)}</span>
      <span className="text-stone-400" aria-hidden="true">·</span>
      <span>{__t('Aim')} {aimDeg > 0 ? `+${aimDeg}°` : `${aimDeg}°`}</span>
      <span className="hidden text-stone-400 xl:inline" aria-hidden="true">·</span>
      <span className="hidden text-stone-500 dark:text-stone-400 xl:inline">
        {themeName}
      </span>
      <span className="hidden text-stone-400 2xl:inline" aria-hidden="true">·</span>
      <span className="hidden text-stone-400 2xl:inline">{__t("Wheel: Zoom · Shift/Right-Drag: Pan")}</span>
    </div>
  );
};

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

  const [pack, setPack] = useState<PackProject>(() => ({
    id: INITIAL_PROJECT.id,
    name: INITIAL_PROJECT.name,
    author: INITIAL_PROJECT.author,
    version: INITIAL_PROJECT.version,
    weapons: [INITIAL_PROJECT],
  }));
  const [activeIndex, setActiveIndex] = useState(0);
  const project = pack.weapons[activeIndex] ?? pack.weapons[0];

  // Modals & PXL library state
  const [isWepModalOpen, setIsWepModalOpen] = useState(false);
  const [isModBrowserOpen, setIsModBrowserOpen] = useState(false);
  const [isPxlModalOpen, setIsPxlModalOpen] = useState(false);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [pxlLibraries, setPxlLibraries] = useState<PxlLibrary[]>([]);
  const [activePxlScope, setActivePxlScope] = useState<PxlActiveScope | undefined>(undefined);
  const [pickerRequest, setPickerRequest] = useState<PxlPickerRequest | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');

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
  const [cameraZoom, setCameraZoom] = useState<number>(1.0);
  const [cameraPan, setCameraPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [stageLayout, setStageLayout] = useState<StageLayout>(() => loadStageLayout());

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
  const [showGrid, setShowGrid] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [showWall, setShowWall] = useState(true);

  const zoomForPreset = (preset: CameraPreset, fitZoom: number): number => {
    const z = Math.max(0.25, fitZoom);
    if (preset === 'pixel') return 1.0;
    if (preset === 'sky') return Math.max(0.25, Number((z * 0.94).toFixed(2)));
    if (preset === 'targets') return Math.max(1.05, Number((z * 1.48).toFixed(2)));
    if (preset === 'worm') return Math.max(2.0, Number((z * 2.55).toFixed(2)));
    return Number(z.toFixed(2));
  };

  const selectCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraZoom(zoomForPreset(preset, fitZoomRef.current));
    setCameraPan({ x: 0, y: 0 });
  };

  const handleStageViewportMetrics = (metrics: StageViewportMetrics) => {
    fitZoomRef.current = metrics.fitZoom;
    setCameraZoom((prevZoom) => {
      if (cameraPreset === 'stage' || cameraPreset === 'sky') {
        return zoomForPreset(cameraPreset, metrics.fitZoom);
      }
      return prevZoom;
    });
  };

  const adjustZoom = (delta: number) => {
    setCameraPreset(null);
    setCameraZoom((z) => Math.max(0.25, Math.min(4.0, Number((z + delta).toFixed(2)))));
  };

  // Stage Themes + Preview-Only WA Weapon Icons
  const [stageThemes, setStageThemes] = useState<StageTheme[]>(BUILTIN_STAGE_THEMES);
  const [activeThemeId, setActiveThemeId] = useState<string>(() => {
    try {
      return localStorage.getItem('wf_active_stage_theme') || SOL_COSMOS_THEME.id;
    } catch {
      return SOL_COSMOS_THEME.id;
    }
  });
  const [waIconMap, setWaIconMap] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [userThemes, communityLowpoly, icons] = await Promise.all([
        loadSavedUserStageThemes(),
        probeCommunityLowpolyTheme(),
        loadSavedWaIcons(),
      ]);
      if (cancelled) return;
      const merged = [
        ...BUILTIN_STAGE_THEMES,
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

  const activeTheme = useMemo(
    () => stageThemes.find((t) => t.id === activeThemeId) ?? SOL_COSMOS_THEME,
    [stageThemes, activeThemeId],
  );

  const selectStageTheme = (id: string) => {
    setActiveThemeId(id);
    setSavedActiveThemeId(id);
  };

  // Workbench Chrome & Floating Window State
  const [leftOpen, setLeftOpen] = useState(true);
  const [leftExpanded, setLeftExpanded] = useState(false);
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 1024,
  );
  const [pinDockOpen, setPinDockOpen] = useState(false);
  const [pinDockWidth, setPinDockWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('wf_pin_dock_width'));
      return Number.isFinite(saved) && saved >= 340 && saved <= 760 ? saved : 420;
    } catch {
      return 420;
    }
  });
  const [rightSidebarWidth, setRightSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('wf_right_sidebar_width'));
      return Number.isFinite(saved) && saved >= 276 && saved <= 440 ? saved : 276;
    } catch {
      return 276;
    }
  });
  const [pinnedHeights, setPinnedHeights] = useState<
    Partial<Record<WorkbenchWindowId, number>>
  >(() => {
    try {
      const raw = localStorage.getItem('wf_pinned_heights');
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out: Partial<Record<WorkbenchWindowId, number>> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 120 && v <= 900) {
          out[k as WorkbenchWindowId] = Math.round(v);
        }
      }
      return out;
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('wf_pinned_heights', JSON.stringify(pinnedHeights));
    } catch {
      // Ignore storage write failures (private mode / quota)
    }
  }, [pinnedHeights]);
  const pinDockResizeRef = useRef<{ startX: number; origW: number } | null>(null);
  const rightSidebarResizeRef = useRef<{ startX: number; origW: number } | null>(null);
  const pinDockRef = useRef<HTMLElement | null>(null);
  const [focusPinnedTarget, setFocusPinnedTarget] = useState<{
    id: WorkbenchWindowId;
    seq: number;
  } | null>(null);
  const [highlightedPinnedId, setHighlightedPinnedId] = useState<WorkbenchWindowId | null>(null);
  const focusPinnedWindow = (id: WorkbenchWindowId) =>
    setFocusPinnedTarget((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }));
  const [mobileTab, setMobileTab] = useState<'tools' | 'inspector' | 'bundle'>('inspector');
  const [mobileActiveTool, setMobileActiveTool] = useState<WorkbenchWindowId>('loadout');
  const [windowSubTabs, setWindowSubTabs] = useState<Partial<Record<WorkbenchWindowId, string>>>({});
  const [mobileSearchSignal, setMobileSearchSignal] = useState(0);

  const zCounterRef = useRef(30);
  const [windows, setWindows] = useState<FloatingWindowState[]>([]);

  const panels = useMemo(() => buildWorkbenchPanels(project), [project]);
  const openWindowIds = useMemo(() => windows.map((w) => w.id), [windows]);
  const pinnedCount = useMemo(() => windows.filter((w) => w.pinned).length, [windows]);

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

  // Prune windows that no longer apply when fireType changes
  useEffect(() => {
    const valid = new Set(panels.map((p) => p.id));
    setWindows((prev) => prev.filter((w) => valid.has(w.id)));
    if (!valid.has(mobileActiveTool)) {
      setMobileActiveTool('loadout');
    }
  }, [panels, mobileActiveTool]);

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
  }, [project.fireType, project.teleport]);

  const triggerFire = () => {
    setScrubFrame(null);
    setPosePreview('auto');
    setPlaying(true);
    setFireNonce((n) => n + 1);
  };

  const clampWindowPos = (
    x: number,
    y: number,
    wPx = 400,
    bounds?: { width: number; height: number },
  ) => {
    const rect = bounds ?? viewportRef.current?.getBoundingClientRect();
    const effW = rect ? Math.min(wPx, Math.max(240, rect.width - 24)) : wPx;
    const maxX = rect ? Math.max(12, rect.width - effW - 12) : 640;
    const maxY = rect
      ? Math.max(12, rect.height - FLOATING_HUD_CLEARANCE - 180)
      : 420;
    return {
      x: Math.max(12, Math.min(maxX, x)),
      y: Math.max(12, Math.min(maxY, y)),
    };
  };

  // Re-clamp floating windows whenever stage container resizes (viewport, sidebar, rail, dock)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const reclamp = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 100) return;
      setWindows((prev) => {
        if (prev.length === 0) return prev;
        let changed = false;
        const next = prev.map((w) => {
          if (w.pinned) return w;
          const meta = panels.find((p) => p.id === w.id);
          const defaultW = meta?.defaultSize === 'wide' ? 620 : 400;
          const maxW = Math.max(340, rect.width - 24);
          const nextW = w.width !== undefined ? Math.max(340, Math.min(maxW, w.width)) : w.width;
          const effW = nextW ?? defaultW;
          const pos = clampWindowPos(w.x, w.y, effW, rect);
          const maxH = Math.max(200, rect.height - Math.round(pos.y) - FLOATING_HUD_CLEARANCE);
          const nextH =
            w.height !== undefined ? Math.max(180, Math.min(maxH, w.height)) : undefined;
          if (pos.x !== w.x || pos.y !== w.y || nextW !== w.width || nextH !== w.height) {
            changed = true;
            return { ...w, x: pos.x, y: pos.y, width: nextW, height: nextH };
          }
          return w;
        });
        return changed ? next : prev;
      });
    };
    const ro = new ResizeObserver(reclamp);
    ro.observe(el);
    return () => ro.disconnect();
  }, [panels, isDesktop]);

  const defaultSpawnPos = (id: WorkbenchWindowId, count: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    const meta = panels.find((p) => p.id === id);
    const wPx = meta?.defaultSize === 'wide' ? 620 : 400;
    const baseX = rect ? Math.max(12, rect.width - Math.min(wPx, rect.width - 24) - 16) : 420;
    return clampWindowPos(baseX - (count % 6) * 24, 56 + (count % 5) * 22, wPx);
  };

  // Tool windows pin into the side dock by default; Lua & Bundle Export ('code') floats unless pinned.
  const defaultPinnedFor = (id: WorkbenchWindowId): boolean => id !== 'code';

  const applySubTabSelection = (id: WorkbenchWindowId, subTab?: string) => {
    if (!subTab) return;
    setWindowSubTabs((prev) => ({ ...prev, [id]: subTab }));
    if (
      id === 'flight' &&
      ['primary', 'homing', 'clusters', 'homing_bit', 'roam', 'dig'].includes(subTab)
    ) {
      setPreviewFlightRole(subTab as FlightRoleMode);
    }
  };

  const openOrFocusWindow = (
    id: WorkbenchWindowId,
    opts?: { subTab?: string; focusCamera?: boolean },
  ) => {
    zCounterRef.current += 1;
    const nextZ = zCounterRef.current;
    const meta = panels.find((p) => p.id === id);
    applySubTabSelection(id, opts?.subTab);
    if (opts?.focusCamera && meta?.cameraPreset) {
      selectCameraPreset(meta.cameraPreset);
    }
    if (!isDesktop) {
      setMobileActiveTool(id);
      setMobileTab('inspector');
      return;
    }
    const existing = windows.find((w) => w.id === id);
    if (existing) {
      if (existing.pinned) {
        setPinDockOpen(true);
        focusPinnedWindow(id);
      }
      setWindows((prev) =>
        prev.map((w) => (w.id === id ? { ...w, collapsed: false, z: nextZ } : w)),
      );
      return;
    }
    const pinned = defaultPinnedFor(id);
    if (pinned) {
      setPinDockOpen(true);
      focusPinnedWindow(id);
    }
    const pos = defaultSpawnPos(id, windows.length);
    setWindows((prev) => [
      ...prev,
      { id, x: pos.x, y: pos.y, z: nextZ, collapsed: false, pinned, pinnedHeight: pinnedHeights[id] },
    ]);
  };

  const toggleWindow = (id: WorkbenchWindowId) => {
    if (!isDesktop) {
      setMobileActiveTool(id);
      setMobileTab('inspector');
      return;
    }
    zCounterRef.current += 1;
    const nextZ = zCounterRef.current;
    const exists = windows.find((w) => w.id === id);
    if (exists) {
      if (exists.pinned && (!pinDockOpen || exists.collapsed)) {
        setPinDockOpen(true);
        focusPinnedWindow(id);
        setWindows((prev) =>
          prev.map((w) => (w.id === id ? { ...w, collapsed: false, z: nextZ } : w)),
        );
        return;
      }
      const remainingPinned = windows.filter((w) => w.id !== id && w.pinned).length;
      setWindows((prev) => prev.filter((w) => w.id !== id));
      if (exists.pinned && remainingPinned === 0) setPinDockOpen(false);
      if (id === 'flight') setPreviewFlightRole('auto');
      return;
    }
    const pinned = defaultPinnedFor(id);
    if (pinned) {
      setPinDockOpen(true);
      focusPinnedWindow(id);
    }
    const pos = defaultSpawnPos(id, windows.length);
    setWindows((prev) => [
      ...prev,
      { id, x: pos.x, y: pos.y, z: nextZ, collapsed: false, pinned, pinnedHeight: pinnedHeights[id] },
    ]);
  };

  const focusWindow = (id: WorkbenchWindowId) => {
    setWindows((prev) => {
      const target = prev.find((w) => w.id === id);
      if (!target) return prev;
      const topZ = prev.reduce((m, w) => Math.max(m, w.z), 0);
      const countAtTop = prev.filter((w) => w.z === topZ).length;
      if (target.z === topZ && countAtTop === 1) return prev;
      zCounterRef.current = Math.max(zCounterRef.current + 1, topZ + 1);
      const nextZ = zCounterRef.current;
      return prev.map((w) => (w.id === id ? { ...w, z: nextZ } : w));
    });
  };

  const closeWindow = (id: WorkbenchWindowId) => {
    const target = windows.find((w) => w.id === id);
    const remainingPinned = windows.filter((w) => w.id !== id && w.pinned).length;
    setWindows((prev) => prev.filter((w) => w.id !== id));
    if (target?.pinned && remainingPinned === 0) setPinDockOpen(false);
    if (id === 'flight') setPreviewFlightRole('auto');
  };

  const toggleCollapseWindow = (id: WorkbenchWindowId) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, collapsed: !w.collapsed } : w)));
  };

  const togglePinWindow = (id: WorkbenchWindowId) => {
    const target = windows.find((w) => w.id === id);
    if (target && !target.pinned) {
      setPinDockOpen(true);
      focusPinnedWindow(id);
    } else if (target && target.pinned) {
      const remainingPinned = windows.filter((w) => w.id !== id && w.pinned).length;
      if (remainingPinned === 0) setPinDockOpen(false);
    }
    setWindows((prev) =>
      prev.map((w) =>
        w.id === id
          ? { ...w, pinned: !w.pinned, collapsed: false, pinnedHeight: w.pinnedHeight ?? pinnedHeights[id] }
          : w,
      ),
    );
  };

  const moveWindow = (id: WorkbenchWindowId, x: number, y: number) => {
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w;
        const meta = panels.find((p) => p.id === id);
        const wPx = w.width ?? (meta?.defaultSize === 'wide' ? 620 : 400);
        const pos = clampWindowPos(x, y, wPx);
        return { ...w, x: pos.x, y: pos.y };
      }),
    );
  };

  const resizeWindow = (
    id: WorkbenchWindowId,
    patch: { width?: number; height?: number; x?: number; pinnedHeight?: number },
  ) => {
    if ('pinnedHeight' in patch) {
      const nextPinnedH =
        patch.pinnedHeight !== undefined
          ? Math.max(120, Math.min(900, Math.round(patch.pinnedHeight)))
          : undefined;
      setPinnedHeights((prev) => {
        if (nextPinnedH === undefined) {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        }
        if (prev[id] === nextPinnedH) return prev;
        return { ...prev, [id]: nextPinnedH };
      });
      setWindows((prev) =>
        prev.map((w) => (w.id === id ? { ...w, pinnedHeight: nextPinnedH } : w)),
      );
      return;
    }
    const rect = viewportRef.current?.getBoundingClientRect();
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w;
        const meta = panels.find((p) => p.id === id);
        const curW = w.width ?? (meta?.defaultSize === 'wide' ? 620 : 400);
        const maxW = rect ? Math.max(360, rect.width - 24) : 1100;
        const nextW =
          patch.width !== undefined
            ? Math.max(340, Math.min(maxW, Math.round(patch.width)))
            : curW;
        const maxH = rect
          ? Math.max(200, rect.height - Math.round(w.y) - FLOATING_HUD_CLEARANCE)
          : 640;
        const nextH =
          'height' in patch
            ? patch.height !== undefined
              ? Math.max(200, Math.min(maxH, Math.round(patch.height)))
              : undefined
            : w.height;
        const pos = clampWindowPos(patch.x !== undefined ? patch.x : w.x, w.y, nextW);
        return { ...w, width: nextW, height: nextH, x: pos.x, y: pos.y };
      }),
    );
  };

  const cascadeWindows = () => {
    let floatIdx = 0;
    zCounterRef.current = Math.max(zCounterRef.current, 30);
    setWindows((prev) =>
      prev.map((w) => {
        if (w.pinned) return w;
        const pos = defaultSpawnPos(w.id, floatIdx);
        const z = 30 + floatIdx;
        floatIdx += 1;
        zCounterRef.current = Math.max(zCounterRef.current, z);
        return { ...w, x: pos.x, y: pos.y, z, collapsed: false };
      }),
    );
  };

  // Lua check status for Left Rail badge & Right Sidebar telemetry
  const luaFindings = useMemo(() => checkLua(generateLuaCode(project)), [project]);
  const luaErrorCount = useMemo(
    () => luaFindings.filter((f) => f.severity === 'error').length,
    [luaFindings],
  );
  const luaWarningCount = useMemo(
    () => luaFindings.filter((f) => f.severity !== 'error').length,
    [luaFindings],
  );

  // Workbench keyboard shortcuts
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
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const interactiveRole = target?.closest(
        'button, a, summary, input, textarea, select, [contenteditable="true"], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="slider"]',
      );
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        (e.key === ' ' && interactiveRole)
      ) {
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        triggerFire();
      } else if (e.key.toLowerCase() === 'p') {
        setPlaying((p) => !p);
      } else if (e.key === 'Escape') {
        if (isThemeModalOpen) setIsThemeModalOpen(false);
        else {
          const floatingOnly = windows.filter((w) => !w.pinned);
          if (floatingOnly.length > 0) {
            const top = [...floatingOnly].sort((a, b) => b.z - a.z)[0];
            if (top) closeWindow(top.id);
          }
        }
      } else if (/^[1-6]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const targetPanel = panels[idx];
        if (targetPanel) toggleWindow(targetPanel.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isThemeModalOpen, windows, panels, isDesktop]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3500);
  };

  const updateProject = (patch: Partial<WeaponProject>) => {
    setPack((prev) => {
      const current = prev.weapons[activeIndex] ?? prev.weapons[0];
      const donor =
        patch.based_on !== undefined && patch.based_on !== current.based_on
          ? patch.based_on
          : undefined;
      const next = { ...current, ...patch };
      const rebased = donor && !next.useWepFile ? rebaseToDonor(next, donor) : next;
      return withWeapon(prev, activeIndex, rebased);
    });
  };

  const updatePack = (patch: Partial<PackProject>) => {
    setPack((prev) => syncPackToSoleWeapon({ ...prev, ...patch }));
  };

  const selectWeapon = (index: number) => {
    const next = Math.max(0, Math.min(pack.weapons.length - 1, index));
    setActiveIndex(next);
  };

  const addBlankWeapon = () => {
    const result = addWeaponToPack(pack, {
      ...INITIAL_PROJECT,
      id: '',
      name: 'New Weapon',
      customIconFile: undefined,
      customIconPreview: undefined,
    });
    setPack(result.pack);
    setActiveIndex(result.index);
  };

  const duplicateWeapon = (index: number) => {
    const result = duplicateWeaponInPack(pack, index);
    setPack(result.pack);
    setActiveIndex(result.index);
  };

  const removeWeapon = (index: number) => {
    const result = removeWeaponFromPack(pack, index);
    setPack(result.pack);
    setActiveIndex(result.index);
  };

  const moveWeapon = (index: number, delta: -1 | 1) => {
    const result = moveWeaponInPack(pack, index, delta);
    setPack(result.pack);
    setActiveIndex(result.index);
  };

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

  const handleApplyWepImport = (
    parsed: Partial<WeaponProject> & {
      replaceProject?: boolean;
      modIcon?: { file: File; preview?: string };
    },
  ) => {
    const replace = !!parsed.replaceProject;
    const importedIcon = replace && importMode === 'replace' ? parsed.modIcon : undefined;
    if (replace && importMode === 'append') {
      const incoming = buildImportedWeapon(INITIAL_PROJECT, parsed);
      const result = addWeaponToPack(pack, incoming);
      setPack(result.pack);
      setActiveIndex(result.index);
      setImportMode('replace');
      showToast(`Added ${parsed.name || 'weapon'} to the bundle.`);
      return;
    }
    setImportMode('replace');
    setPack((prevPack) => {
      const open = prevPack.weapons[activeIndex] ?? prevPack.weapons[0];
      const prev = replace ? INITIAL_PROJECT : open;
      const merged = buildImportedWeapon(prev, parsed);
      const next = withWeapon(prevPack, activeIndex, merged);
      return importedIcon
        ? { ...next, iconFile: importedIcon.file, iconPreview: importedIcon.preview }
        : next;
    });
    showToast(
      parsed.useWepFile && parsed.wepFile
        ? `Imported ${parsed.wepFileName || parsed.wepFile.name}; the bundle will use that .wep record.`
        : `Imported ${parsed.name || 'weapon'} record into project.`,
    );
  };

  const handleImportPack = (imported: PackProject, warnings: string[] = []) => {
    setPack(imported);
    setActiveIndex(0);
    setImportMode('replace');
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
  };

  const addPxlFiles = async (
    files: File[],
  ): Promise<{ added: PxlLibrary[]; errors: string[] }> => {
    const added: PxlLibrary[] = [];
    const errors: string[] = [];
    const existingKeys = new Set(pxlLibraries.map((l) => l.key));

    for (const file of files) {
      const key = `${file.name}:${file.size}`;
      if (existingKeys.has(key)) {
        const existing = pxlLibraries.find((l) => l.key === key);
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
  };

  const removePxlLibrary = (key: string) => {
    setPxlLibraries((prev) => prev.filter((l) => l.key !== key));
    setActivePxlScope((prev) => (prev?.libraryKey === key ? undefined : prev));
  };

  const handleOpenPxlWeapon = (
    imported: Partial<WeaponProject> & { replaceProject: true },
    scope: PxlActiveScope,
    summary: string[],
  ) => {
    setImportMode('replace');
    handleApplyWepImport(imported);
    setActivePxlScope(scope);
    const notes = summary.filter((s) => /^(icon|hold|firing|flight|sounds)/.test(s));
    showToast(
      notes.length > 0
        ? `Opened ${imported.name || 'weapon'}: ${notes.slice(0, 3).join('; ')}`
        : `Opened ${imported.name || 'weapon'} from .pxl library.`,
    );
  };

  const handleAddPxlWeaponToBundle = (
    imported: Partial<WeaponProject> & { replaceProject: true },
    scope: PxlActiveScope,
    summary: string[],
  ) => {
    const incoming = buildImportedWeapon(INITIAL_PROJECT, imported);
    const result = addWeaponToPack(pack, incoming);
    setPack(result.pack);
    setActiveIndex(result.index);
    setActivePxlScope(scope);
    const notes = summary.filter((s) => /^(icon|hold|firing|flight|sounds)/.test(s));
    showToast(
      notes.length > 0
        ? `Added ${imported.name || 'weapon'} to bundle: ${notes.slice(0, 2).join('; ')}`
        : `Added ${imported.name || 'weapon'} to the bundle.`,
    );
  };

  const handleAddAllPxlWeapons = (
    items: {
      project: Partial<WeaponProject> & { replaceProject: true };
      scope: PxlActiveScope;
    }[],
    libName: string,
    skipped: string[] = [],
  ) => {
    let nextPack = pack;
    let firstAddedIndex = activeIndex;
    items.forEach((item, idx) => {
      const incoming = buildImportedWeapon(INITIAL_PROJECT, item.project);
      const res = addWeaponToPack(nextPack, incoming);
      nextPack = res.pack;
      if (idx === 0) firstAddedIndex = res.index;
    });
    setPack(nextPack);
    setActiveIndex(firstAddedIndex);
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
  };

  const handleExportZip = async () => {
    setIsExporting(true);
    try {
      const unresolved = pack.weapons
        .map((weapon) => ({
          label: weapon.name || weapon.id,
          names: [
            ...new Set(
              checkLua(generateLuaCode(weapon))
                .filter((finding) => finding.notGenerated)
                .map((finding) => finding.name ?? `${finding.rule} at line ${finding.line}`),
            ),
          ],
        }))
        .filter((entry) => entry.names.length > 0);
      const named = unresolved
        .slice(0, 3)
        .map((entry) => `${__t(entry.label)} (${entry.names.join(', ')})`)
        .join('; ');
      const namedMore =
        unresolved.length > 3 ? ` and ${unresolved.length - 3} more weapon(s)` : '';
      const blob = await exportPackZip(pack);
      const modFolder = sanitizeModFolder(pack.id);
      const fileName = `${modFolder}.zip`;
      const saved = await saveExportBlob(blob, fileName);
      if (saved.cancelled) return;
      const savedName = saved.path?.split(/[\\/]/).pop() ?? fileName;
      const contents =
        pack.weapons.length > 1
          ? __t('{weapons}, one mod.toml & profile', { weapons: count(pack.weapons.length, 'weapon') })
          : 'mod.toml & profile';
      const warning =
        unresolved.length > 0
          ? `Carried code in ${named}${namedMore} reads names nothing declares: those hooks fail at load (Lua & Bundle Export).`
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
      alert(/^this bundle would not load/.test(message) ? message : `Export failed: ${message}`);
    } finally {
      setIsExporting(false);
    }
  };

  const copyId = () => {
    navigator.clipboard.writeText(project.id);
    showToast(`Copied ${project.id} to clipboard.`);
  };

  const handleImportStageThemeFiles = async (files: File[]) => {
    const added = await importStageThemeFiles(files);
    if (added.length === 0) {
      showToast('No WA level.dir or PNG map found in dropped files.');
      return;
    }
    setStageThemes((prev) => {
      const ids = new Set(added.map((t) => t.id));
      return [...prev.filter((t) => !ids.has(t.id)), ...added];
    });
    selectStageTheme(added[0].id);
    showToast(`Loaded stage backdrop "${added[0].name}".`);
  };

  return (
    <PxlLibraryContext.Provider
      value={{
        libraries: pxlLibraries,
        activeScope: activePxlScope,
        openPicker: (req) => setPickerRequest(req),
        openLibraryModal: () => setIsPxlModalOpen(true),
      }}
    >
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
          onTogglePinDock={() => setPinDockOpen((v) => !v)}
          isDark={isDark}
          onToggleDark={() => setIsDark((d) => !d)}
          leftOpen={leftOpen}
          onToggleLeft={() => setLeftOpen((v) => !v)}
          rightOpen={rightOpen}
          onToggleRight={() => setRightOpen((v) => !v)}
          searchInputRef={searchInputRef}
          mobileSearchSignal={mobileSearchSignal}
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
          const pinnedWindows = windows.filter((w) => w.pinned);
          const floatCount = windows.filter((w) => !w.pinned).length;
          const activeToolMeta = panels.find((p) => p.id === mobileActiveTool) ?? panels[0];
          const ActiveToolIcon = iconForWorkbenchWindow(activeToolMeta?.id ?? mobileActiveTool);

          const renderStageCanvas = (
            <UnifiedStageCanvas
              ref={stageRef}
              project={project}
              theme={activeTheme}
              layout={stageLayout}
              onLayoutChange={setStageLayout}
              cameraPreset={cameraPreset}
              cameraZoom={cameraZoom}
              onCameraZoomChange={setCameraZoom}
              cameraPan={cameraPan}
              onCameraPanChange={setCameraPan}
              onManualCameraChange={() => setCameraPreset(null)}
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

          const renderStageTopBar = (
            <WorkbenchStageTopBar
              cameraPreset={cameraPreset}
              onSelectCameraPreset={selectCameraPreset}
              cameraZoom={cameraZoom}
              onAdjustZoom={adjustZoom}
              onResetCamera={() => selectCameraPreset('stage')}
              showGrid={showGrid}
              onToggleGrid={() => setShowGrid((v) => !v)}
              showGuides={showGuides}
              onToggleGuides={() => setShowGuides((v) => !v)}
              showWall={showWall}
              onToggleWall={() => setShowWall((v) => !v)}
              onFire={triggerFire}
            />
          );

          const renderHud = (compactDocked: boolean) => (
            <WorkbenchStageHud
              playing={playing}
              onTogglePlay={() => {
                setScrubFrame(null);
                setPlaying((p) => !p);
              }}
              onStepFrame={() => {
                setPlaying(false);
                setScrubFrame(null);
                stageRef.current?.stepFrame(1);
              }}
              autoLoop={autoLoop}
              onToggleLoop={() => setAutoLoop((v) => !v)}
              onReplay={triggerFire}
              statusBus={stageStatusBus}
              onScrubFrame={(frame) => {
                setPlaying(false);
                setScrubFrame(frame);
              }}
              posePreview={posePreview}
              onChangePose={setPosePreview}
              showRolePicker={project.fireType === 'power' || project.fireType === 'cursor'}
              previewRole={previewFlightRole}
              onChangePreviewRole={(r) => {
                setPreviewFlightRole(r);
                triggerFire();
              }}
              aimDeg={aimDeg}
              onChangeAim={setAimDeg}
              facing={facing}
              onToggleFacing={() => setFacing((f) => (f === 1 ? -1 : 1))}
              openWindowCount={floatCount}
              onCascadeWindows={cascadeWindows}
              onHideAllWindows={() => setWindows((prev) => prev.filter((w) => w.pinned))}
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
                  <span className="truncate">{activeToolMeta?.short ?? __t('Edit')}</span>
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
                  <span>Bundle ({pack.weapons.length})</span>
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
                    onImportWeapon={() => {
                      setImportMode('append');
                      setIsModBrowserOpen(true);
                    }}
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

          if (isDesktop) {
            return (
              <div className="relative flex min-h-0 flex-1 flex-row">
                {leftOpen && (
                  <WorkbenchLeftRail
                    panels={panels}
                    openIds={openWindowIds}
                    expanded={leftExpanded}
                    onToggleExpanded={() => setLeftExpanded((v) => !v)}
                    onToggleWindow={toggleWindow}
                    luaErrorCount={luaErrorCount}
                    luaWarningCount={luaWarningCount}
                  />
                )}

                <main ref={viewportRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                  {renderStageCanvas}
                  {renderStageTopBar}
                  <StageReadoutPill
                    statusBus={stageStatusBus}
                    aimDeg={aimDeg}
                    themeName={activeTheme.name}
                  />
                  {!pinDockOpen && pinnedWindows.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPinDockOpen(true)}
                      title={`Expand pinned panels dock (${pinnedWindows.length})`}
                      aria-label={`Expand pinned panels dock (${pinnedWindows.length})`}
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
                    onOpenWindow={openOrFocusWindow}
                    onFocusStage={selectCameraPreset}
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
                        pinDockResizeRef.current = { startX: e.clientX, origW: pinDockWidth };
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
                          localStorage.setItem('wf_pin_dock_width', String(pinDockWidth));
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
                      onClick={() => setPinDockOpen(false)}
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
                          onOpenWindow={openOrFocusWindow}
                          onFocusStage={selectCameraPreset}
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
                          origW: rightSidebarWidth,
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
                          localStorage.setItem('wf_right_sidebar_width', String(rightSidebarWidth));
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
                      onImportWeapon={() => {
                        setImportMode('append');
                        setIsModBrowserOpen(true);
                      }}
                      onDuplicateWeapon={duplicateWeapon}
                      onRemoveWeapon={removeWeapon}
                      onMoveWeapon={moveWeapon}
                      onCopyId={copyId}
                      onOpenWindow={openOrFocusWindow}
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
                    {renderStageCanvas}
                    {renderStageTopBar}
                    <StageReadoutPill
                      statusBus={stageStatusBus}
                      aimDeg={aimDeg}
                      themeName={activeTheme.name}
                    />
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
                {renderStageCanvas}
                {renderStageTopBar}
                <StageReadoutPill
                  statusBus={stageStatusBus}
                  aimDeg={aimDeg}
                  themeName={activeTheme.name}
                />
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
          onImportWep={() => setIsWepModalOpen(true)}
          onBrowsePxl={() => setIsPxlModalOpen(true)}
          onBrowseMods={() => setIsModBrowserOpen(true)}
          onExportZip={handleExportZip}
          activeTheme={activeTheme}
          themes={stageThemes}
          onSelectTheme={selectStageTheme}
          onOpenThemeModal={() => setIsThemeModalOpen(true)}
        />

        {/* Modals */}
        <StageThemeModal
          open={isThemeModalOpen}
          onClose={() => setIsThemeModalOpen(false)}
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
            if (activeThemeId === id) selectStageTheme(SOL_COSMOS_THEME.id);
          }}
          onLoadWaIcons={async (files) => {
            const loaded = await importLocalWaIcons(files);
            setWaIconMap((prev) => ({ ...prev, ...loaded }));
            showToast(`Loaded ${Object.keys(loaded).length} local preview icon(s).`);
          }}
          waIconCount={Object.keys(waIconMap).length}
        />

        {isModBrowserOpen && (
          <ModBrowserModal
            onClose={() => {
              setIsModBrowserOpen(false);
              setImportMode('replace');
            }}
            showToast={showToast}
            onImport={handleApplyWepImport}
            onImportPack={handleImportPack}
            appendToPack={importMode === 'append'}
          />
        )}

        {isPxlModalOpen && (
          <PxlLibraryModal
            libraries={pxlLibraries}
            onAddFiles={addPxlFiles}
            onRemoveLibrary={removePxlLibrary}
            onOpenWeapon={handleOpenPxlWeapon}
            onAddWeaponToBundle={handleAddPxlWeaponToBundle}
            onAddAllWeapons={handleAddAllPxlWeapons}
            onClose={() => setIsPxlModalOpen(false)}
          />
        )}

        {pickerRequest && (
          <PxlPickerModal
            request={pickerRequest}
            libraries={pxlLibraries}
            activeScope={activePxlScope}
            onAddFiles={async (list) => {
              const res = await addPxlFiles(Array.from(list));
              if (res.errors.length > 0) showToast(res.errors[0]);
            }}
            onClose={() => setPickerRequest(null)}
          />
        )}

        <WepImportModal
          isOpen={isWepModalOpen}
          onClose={() => setIsWepModalOpen(false)}
          onApply={handleApplyWepImport}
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
                          window.setTimeout(() => setCopiedExportPath(false), 1500);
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
