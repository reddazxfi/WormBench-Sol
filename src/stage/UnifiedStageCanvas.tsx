import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type {
  BeamArtStyle,
  BeamSpriteRole,
  FlightSpriteSwapConfig,
  FlightTrailConfig,
  PackArtAsset,
  WeaponProject,
} from '../types/weapon';
import {
  BEAM_ART_STYLE_URLS,
  WORM_HURT_URL,
  WORM_IDLE_URL,
} from '../data/beamAssets';
import { nativeAirstrikeConfig } from '../data/airstrike';
import { renderSpecialToolPreview } from './render/specialToolRenderer';
import { mergeContactAuraConfig, supportsContactAura } from '../data/contactAura';
import { mergeDigLandConfig, supportsDigLand } from '../data/digLand';
import { DEFAULT_EMITTER } from '../data/emitter';
import { mergeFireSequenceConfig, supportsFireSequence } from '../data/fireSequence';
import { mergeOwnerRideConfig, supportsOwnerRide } from '../data/ownerRide';
import { DEFAULT_FLIGHT_TRAIL } from '../data/flightTrail';
import { DEFAULT_MUZZLE_FLASH } from '../data/muzzleFlash';
import { DEFAULT_EXPLOSION_EFFECT } from '../data/explosionPresets';
import {
  DEFAULT_DIG_ROLE_ART,
  DEFAULT_ROAM_ROLE_ART,
  DEFAULT_ROLE_ART,
  bitActionOf,
  flightSwapIsKey,
  primaryBuilderOn,
} from '../data/spriteBuilder';
import { resolveWeaponMode } from '../utils/weaponMode';

function swapTriggeredAt(
  sw: FlightSpriteSwapConfig | undefined,
  tick: number,
  impactTick: number,
  allowKey: boolean,
): boolean {
  if (!sw?.enabled) return false;
  const trig = sw.trigger || 'time';
  const timeHit = tick * 20 >= Math.max(0, sw.afterMs ?? 0);
  const keyHit = allowKey && tick >= Math.max(8, Math.round(impactTick * 0.45));
  if (trig === 'time') return timeHit;
  if (trig === 'either') return timeHit || keyHit;
  return keyHit;
}
import {
  HAND_LOWER_SRC,
  HAND_MID_SRC,
  HAND_UPPER_SRC,
  type HoldPoseRole,
  WORM_AIM_SRC,
} from '../utils/drawHoldLayer';
import { defaultArtFor } from '../utils/defaultArt';
import {
  MUZZLE_FX_SHEETS,
  MUZZLE_SPARK_URLS,
  computeMuzzlePoint,
  createMuzzleLiveState,
  drawMuzzleBursts,
  drawMuzzleParticles,
  spawnMuzzleBurst,
  spawnMuzzleParticles,
  stepMuzzleLiveState,
  type MuzzleLiveState,
} from '../utils/muzzlePreview';
import {
  createPxEmitterSim,
  stepPxEmitterSim,
  type PxEmitterSim,
} from '../utils/previewRenderers/pxEmitterEngine';
import {
  DEFAULT_STAGE_LAYOUT,
  GROUND_Y,
  WORLD_H,
  WORLD_W,
  type CameraPreset,
  type PosePreviewMode,
  type StageHandle,
  type StageLayout,
  type StageStatus,
  type StageStatusBus,
  type StageTheme,
  type StageViewportMetrics,
} from './types';
import { hitTestWorm, moveWormTo, presetCenter, type StageWormHit } from './layout';
import { renderStageBackdrop, type CraterHole } from './render/backdropRenderer';
import { renderShooterWorm, renderTargetWorm, type TargetWormVisualState } from './render/actorRenderer';
import { actorSpriteAnchorShift, type ActorSpriteFeetPlatform } from './render/actorSpriteAnchor';
import {
  beamShotJitterDeg,
  renderContactAuraBeams,
  renderUnifiedBeam,
  type BeamAssetSheets,
  type ContactAuraBeamInstance,
} from './render/beamRenderer';
import { renderUnifiedAirstrike } from './render/airstrikeRenderer';
import {
  renderEmitterState,
  renderExplosionBurst,
  renderFlightParticles,
  renderRibbonTrail,
  renderTerrainStampAt,
  toPxExplosionSheets,
  type FxAssetImages,
} from './render/fxRenderer';
import {
  renderAimClampArc,
  renderBeamHurtGuide,
  renderCalibrationGrid,
  renderMeleeScanGuide,
  renderProjectileGuide,
} from './render/overlayRenderer';
import { buildBeamSimPlan } from './sim/beamSim';
import { simulateProjectilesPlan, type FlightRoleMode } from './sim/projectileSim';
import { evaluateMeleeSnapshot } from './sim/meleeSim';
import { buildUnifiedAirstrikePlan } from './sim/airstrikeSim';
import { buildArmageddonMeteors, buildFlameStream, buildHitscanRays } from './sim/specialSim';
import {
  drawFlightSprite,
  drawNativeStrip,
  drawPackArtProjectile,
  evaluateFlightSpritePose,
  evaluateRecordAnimation,
  evaluateStationaryFlightSpritePose,
  type FlightTrajectorySample,
} from './render/flightSpriteRenderer';
import { mergeMineLaunchConfig } from '../data/mineLaunch';
import { mergeActorArtConfig } from '../data/actorBase';
import { simulateActorPlan } from './sim/actorSim';
import { getCachedCanvas, setCachedCanvas, tintedAlphaSheet } from '../utils/sheetTint';
import { resolvePreviewSpriteStrip } from '../utils/sheetFrames';
import { recordField } from '../utils/recordField';
import { nativeRecordTrail, renderNativeTrailParticles } from '../utils/nativeTrail';
import { stockSpritePreviewFor } from '../utils/stockSpritePreview';
import { digSpriteIdAt, digSpriteIds, effectiveDigConfig } from '../utils/digSpriteSequence';
import {
  stockWormAimPreview,
  stockWormFirePreview,
  stockWormLinkPreview,
  stockWormPoseSubtype,
} from '../data/stockWormPoses';
import {
  THROW_ANIM_TICKS,
  evalThrownFireSequence,
  thrownSequenceTotalTicks,
} from '../utils/thrownFireAnim';
import { extractCarriedPreview } from '../utils/carriedPreview';
import { t as __t, useLocale } from '../i18n';

const actorStripFeetCache = new WeakMap<HTMLImageElement, Map<string, ActorSpriteFeetPlatform | null>>();

/**
 * Strip-wide feet platform matching WormBench's `feet_platform` in
 * `crates/gfx/src/lib.rs`: lowest opaque row across all frames in the strip,
 * plus horizontal bounds on those bottom rows.
 */
function actorStripFeetPlatform(
  img: HTMLImageElement,
  strip: { frames: number; cellW: number; cellH: number; orientation: 'horizontal' | 'vertical' },
): ActorSpriteFeetPlatform | null {
  const key = `${strip.orientation},${strip.frames},${strip.cellW},${strip.cellH}`;
  let cache = actorStripFeetCache.get(img);
  if (!cache) {
    cache = new Map();
    actorStripFeetCache.set(img, cache);
  }
  if (cache.has(key)) return cache.get(key) ?? null;
  try {
    const w = Math.max(1, Math.round(strip.cellW));
    const h = Math.max(1, Math.round(strip.cellH));
    const frameCount = Math.max(1, Math.round(strip.frames));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx2d) {
      cache.set(key, null);
      return null;
    }
    let y = -1;
    let x0 = w;
    let x1 = -1;
    for (let f = 0; f < frameCount; f += 1) {
      const sx = strip.orientation === 'horizontal' ? f * strip.cellW : 0;
      const sy = strip.orientation === 'vertical' ? f * strip.cellH : 0;
      ctx2d.clearRect(0, 0, w, h);
      ctx2d.drawImage(img, sx, sy, strip.cellW, strip.cellH, 0, 0, w, h);
      const data = ctx2d.getImageData(0, 0, w, h).data;
      let row = -1;
      let left = w;
      let right = -1;
      for (let py = h - 1; py >= 0; py -= 1) {
        let found = false;
        for (let px = 0; px < w; px += 1) {
          if (data[(py * w + px) * 4 + 3] > 0) {
            found = true;
            if (px < left) left = px;
            if (px > right) right = px;
          }
        }
        if (found) {
          row = py;
          break;
        }
      }
      if (row < 0) continue;
      if (row > y) y = row;
      if (left < x0) x0 = left;
      if (right > x1) x1 = right;
    }
    const feet = y >= 0 && x1 >= x0 ? { width: w, height: h, y, x0, x1 } : null;
    cache.set(key, feet);
    return feet;
  } catch {
    cache.set(key, null);
    return null;
  }
}

interface EmitterSimEntry {
 sim: PxEmitterSim;
 lastTick: number;
 sig: string;
}

interface MuzzleSimEntry {
 state: MuzzleLiveState;
 lastTick: number;
 sig: string;
}

interface WormDragState extends StageWormHit {
 pointerId: number;
 grabDx: number;
 grabDy: number;
 startClientX: number;
 startClientY: number;
 moved: boolean;
}

/**
 * Advance a persistent emitter sim to `targetTick`. Reuses the existing sim
 * for the common one-tick step and only rebuilds from frame 0 when the
 * signature changes or the timeline jumps backwards.
 */
function stepEmitterToTick(
 cache: Map<string, EmitterSimEntry>,
 id: string,
 targetTick: number,
 sig: string,
 create: () => PxEmitterSim,
 step: (sim: PxEmitterSim, tick: number) => void,
): PxEmitterSim {
 const tick = Math.max(0, targetTick);
 let entry = cache.get(id);
 if (!entry || entry.sig !== sig || tick < entry.lastTick) {
 entry = { sim: create(), lastTick: 0, sig };
 for (let t = 1; t <= tick; t += 1) step(entry.sim, t);
 entry.lastTick = tick;
 cache.set(id, entry);
 return entry.sim;
 }
 for (let t = entry.lastTick + 1; t <= tick; t += 1) step(entry.sim, t);
 entry.lastTick = tick;
 return entry.sim;
}

/**
 * Advance a persistent muzzle flash state to `targetTick`, spawning only the
 * dispatch frames that were crossed since the previous tick.
 */
function stepMuzzleToTick(
 cache: { current: MuzzleSimEntry | null },
 targetTick: number,
 sig: string,
 create: () => MuzzleLiveState,
 dispatchSet: Set<number>,
 spawn: (state: MuzzleLiveState) => void,
 step: (state: MuzzleLiveState) => void,
): MuzzleLiveState {
 const tick = Math.max(0, targetTick);
 let entry = cache.current;
 if (!entry || entry.sig !== sig || tick < entry.lastTick) {
 entry = { state: create(), lastTick: 0, sig };
 if (dispatchSet.has(0)) spawn(entry.state);
 cache.current = entry;
 }
 while (entry.lastTick < tick) {
 entry.lastTick += 1;
 step(entry.state);
 if (dispatchSet.has(entry.lastTick)) spawn(entry.state);
 }
 return entry.state;
}

export interface UnifiedStageCanvasProps {
  project: WeaponProject;
  bundleWeapons?: WeaponProject[];
  theme: StageTheme;
  layout?: StageLayout;
  onLayoutChange?: (layout: StageLayout) => void;
  cameraPreset: CameraPreset | null;
  cameraZoom: number;
  onCameraZoomChange: (zoom: number) => void;
  cameraPan: { x: number; y: number };
  onCameraPanChange: (pan: { x: number; y: number }) => void;
  onManualCameraChange?: () => void;
  onViewportMetrics?: (metrics: StageViewportMetrics) => void;
  posePreview: PosePreviewMode;
  previewRole?: FlightRoleMode;
  aimDeg: number;
  onAimChange: (deg: number) => void;
  facing: 1 | -1;
  autoLoop: boolean;
  playing: boolean;
  fireNonce: number;
  showGrid: boolean;
  showGuides: boolean;
  showWall: boolean;
  scrubFrame?: number | null;
  statusBus?: StageStatusBus;
  onStatusChange?: (status: StageStatus) => void;
  onDropThemeFiles?: (files: File[]) => void;
  className?: string;
}

const STAGE_IMG_CACHE = new Map<string, HTMLImageElement>();

function loadImg(src: string | undefined, onReady: () => void): HTMLImageElement | null {
  if (!src) return null;
  const cached = STAGE_IMG_CACHE.get(src);
  if (cached) {
    if (cached.complete && cached.naturalWidth > 0) queueMicrotask(onReady);
    else cached.addEventListener('load', onReady, { once: true });
    return cached;
  }
  const img = new Image();
  STAGE_IMG_CACHE.set(src, img);
  img.onload = onReady;
  img.onerror = onReady;
  img.src = src;
  if (img.complete && img.naturalWidth > 0) queueMicrotask(onReady);
  return img;
}

export const UnifiedStageCanvas = React.memo(forwardRef<StageHandle, UnifiedStageCanvasProps>(
  (
    {
      project,
      bundleWeapons = [],
      theme,
      layout = DEFAULT_STAGE_LAYOUT,
      onLayoutChange,
      cameraPreset,
      cameraZoom,
      onCameraZoomChange,
      cameraPan,
      onCameraPanChange,
      onManualCameraChange,
      onViewportMetrics,
      posePreview,
      previewRole = 'auto',
      aimDeg,
      onAimChange,
      facing,
      autoLoop,
      playing,
      fireNonce,
      showGrid,
      showGuides,
      showWall,
      scrubFrame = null,
      statusBus,
      onStatusChange,
      onDropThemeFiles,
      className = '',
    },
    ref,
  ) => {
    const locale = useLocale();
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const offRef = useRef<HTMLCanvasElement | null>(null);
    const tintCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
 const layoutRef = useRef<StageLayout>(layout);
 const draggingRef = useRef<WormDragState | null>(null);
 const hoverWormRef = useRef<StageWormHit | null>(null);
 const shotHoldRef = useRef(false);
 const emitterSimsRef = useRef<Map<string, EmitterSimEntry>>(new Map());
 const muzzleSimRef = useRef<MuzzleSimEntry | null>(null);
 const standaloneBlastAgeRef = useRef<number>(-1);
 const standaloneBlastSeedRef = useRef<number>(9100);
 const standaloneBlastMaxFramesRef = useRef<number>(75);
 standaloneBlastMaxFramesRef.current = Math.max(60, Math.round(project.explosionEffect?.duration ?? 30) + 45);

    const [viewportSize, setViewportSize] = useState<{ width: number; height: number; dpr: number }>({
      width: WORLD_W,
      height: WORLD_H,
      dpr: 1,
    });
    const viewportMetricsCbRef = useRef(onViewportMetrics);
    viewportMetricsCbRef.current = onViewportMetrics;

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));
        const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
 const dpr = Math.max(1, Math.min(rawDpr, width > 1920 ? 1 : 1.5));
        setViewportSize((prev) =>
          prev.width === width && prev.height === height && prev.dpr === dpr
            ? prev
            : { width, height, dpr },
        );
        const fitZoom = Math.max(0.25, Math.min(width / WORLD_W, height / WORLD_H));
        viewportMetricsCbRef.current?.({ width, height, fitZoom });
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      window.addEventListener('resize', update);
      return () => {
        ro.disconnect();
        window.removeEventListener('resize', update);
      };
    }, []);

    // Smooth camera interpolation state
    const lastCenterRef = useRef<{ cx: number; cy: number }>(
      presetCenter(layoutRef.current, cameraPreset ?? 'stage'),
    );
    const camRef = useRef({
      cx: lastCenterRef.current.cx + cameraPan.x,
      cy: lastCenterRef.current.cy + cameraPan.y,
      zoom: cameraZoom,
    });
    const targetCamRef = useRef({ ...camRef.current });
    const camSnapshotRef = useRef({ ...camRef.current });
    const livePanRef = useRef({ x: cameraPan.x, y: cameraPan.y });
    const gestureDirtyRef = useRef<{ pan: boolean; zoom: boolean }>({ pan: false, zoom: false });

    useEffect(() => {
      if (cameraPreset) {
        lastCenterRef.current = presetCenter(layoutRef.current, cameraPreset);
      }
      livePanRef.current = { x: cameraPan.x, y: cameraPan.y };
      targetCamRef.current = {
        cx: lastCenterRef.current.cx + cameraPan.x,
        cy: lastCenterRef.current.cy + cameraPan.y,
        zoom: Math.max(0.25, Math.min(4.0, cameraZoom)),
      };
      dirtyRef.current = true;
    }, [cameraPreset, cameraZoom, cameraPan.x, cameraPan.y]);

    const [cursorTarget, setCursorTarget] = useState({ x: 634, y: 340 });
    const shotTickRef = useRef(0);
 const dirtyRef = useRef(true);
 const cycleFramesRef = useRef(0);
 const drawRef = useRef<(() => void) | null>(null);
 const playingRef = useRef(playing);
 const autoLoopRef = useRef(autoLoop);
 const lastStatusRef = useRef('');
    const ambientTickRef = useRef(0);
    const [assetEpoch, setAssetEpoch] = useState(0);
    const [dragHover, setDragHover] = useState(false);
    const lastFireNonceRef = useRef(fireNonce);

    useEffect(() => {
      if (!draggingRef.current) layoutRef.current = layout;
      dirtyRef.current = true;
    }, [layout]);

    const pointerModeRef = useRef<'none' | 'aim' | 'pan' | 'cursor' | 'pinch' | 'worm'>('none');
    const panStartRef = useRef({ clientX: 0, clientY: 0, origPanX: 0, origPanY: 0 });
    const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const pinchRef = useRef<{ dist: number; cx: number; cy: number; origZoom: number; origPanX: number; origPanY: number } | null>(null);

    // Static & dynamic image assets
    const beamSheetsRef = useRef<BeamAssetSheets>({});
    const auraBeamsRef = useRef<ContactAuraBeamInstance[]>([]);
    const starImgRef = useRef<HTMLImageElement | null>(null);
    const cloudImgRef = useRef<HTMLImageElement | null>(null);
    const blobImgRef = useRef<HTMLImageElement | null>(null);
    const sparkImgsRef = useRef<HTMLImageElement[]>([]);

    const wormAimRef = useRef<HTMLImageElement | null>(null);
    const wormIdleRef = useRef<HTMLImageElement | null>(null);
    const wormHurtRef = useRef<HTMLImageElement | null>(null);
    const handMidRef = useRef<HTMLImageElement | null>(null);
    const handLowerRef = useRef<HTMLImageElement | null>(null);
    const handUpperRef = useRef<HTMLImageElement | null>(null);
    const defaultHoldRef = useRef<HTMLImageElement | null>(null);

    const holdImgRef = useRef<HTMLImageElement | null>(null);
    const bufferImgRef = useRef<HTMLImageElement | null>(null);
    const flashImgRef = useRef<HTMLImageElement | null>(null);
    const extraHandRef = useRef<HTMLImageElement | null>(null);
    const wormPoseAimRef = useRef<HTMLImageElement | null>(null);
    const wormPoseThrowRef = useRef<HTMLImageElement | null>(null);
    const wormPoseFireRef = useRef<HTMLImageElement | null>(null);
    const stockWormAimRef = useRef<HTMLImageElement | null>(null);
    const stockWormFireRef = useRef<HTMLImageElement | null>(null);
    const stockWormThrowRef = useRef<HTMLImageElement | null>(null);
    const stockWormThrowBackRef = useRef<HTMLImageElement | null>(null);
    const stockWormLinkRef = useRef<HTMLImageElement | null>(null);
    const missileImgRef = useRef<HTMLImageElement | null>(null);
    const swapImgRef = useRef<HTMLImageElement | null>(null);
    const bitImgRef = useRef<HTMLImageElement | null>(null);
    const bitSwapImgRef = useRef<HTMLImageElement | null>(null);
    const homingImgRef = useRef<HTMLImageElement | null>(null);
    const homingSwapImgRef = useRef<HTMLImageElement | null>(null);
    const homingBitImgRef = useRef<HTMLImageElement | null>(null);
    const homingBitSwapImgRef = useRef<HTMLImageElement | null>(null);
    const roamImgRef = useRef<HTMLImageElement | null>(null);
    const roamSwapImgRef = useRef<HTMLImageElement | null>(null);
  const digImgRef = useRef<HTMLImageElement | null>(null);
  const digSwapImgRef = useRef<HTMLImageElement | null>(null);
    const sheepARef = useRef<HTMLImageElement | null>(null);
    const sheepBRef = useRef<HTMLImageElement | null>(null);
    const packMissileImgRef = useRef<HTMLImageElement | null>(null);
    const carriedFlightImgRef = useRef<HTMLImageElement | null>(null);
    const packClusterImgRef = useRef<HTMLImageElement | null>(null);
    const packClusterHomingImgRef = useRef<HTMLImageElement | null>(null);
    const stockMainImgRef = useRef<HTMLImageElement | null>(null);
    // A thrown or placed mine becomes a MineEntity in the engine, which always
    // draws the stock mine sheet, never the weapon's missile or grenade art.
    const stockMineImgRef = useRef<HTMLImageElement | null>(null);
    const actorSpriteImgRef = useRef<HTMLImageElement | null>(null);
    const actorHeadImgRef = useRef<HTMLImageElement | null>(null);
    const actorHeadFireImgRef = useRef<HTMLImageElement | null>(null);
    const actorStateImgsRef = useRef<Map<string, HTMLImageElement | null>>(new Map());
    const stockMainHomingImgRef = useRef<HTMLImageElement | null>(null);
    const stockClusterImgRef = useRef<HTMLImageElement | null>(null);
    const stockClusterHomingImgRef = useRef<HTMLImageElement | null>(null);
    const stockSheepARef = useRef<HTMLImageElement | null>(null);
    const stockSheepBRef = useRef<HTMLImageElement | null>(null);
    const stockDigImgRef = useRef<HTMLImageElement | null>(null);
    const stockDigImgsRef = useRef<Map<number, HTMLImageElement | null>>(new Map());
    const packDigImgsRef = useRef<Partial<Record<string, HTMLImageElement | null>>>({});
    const stockMeteorImgRef = useRef<HTMLImageElement | null>(null);
    const planeImgRef = useRef<HTMLImageElement | null>(null);
    const packPlaneImgRef = useRef<HTMLImageElement | null>(null);
    const stockPlaneImgRef = useRef<HTMLImageElement | null>(null);
  const planePartImgsRef = useRef<(HTMLImageElement | null)[]>([]);
    const stampImgRef = useRef<HTMLImageElement | null>(null);
    const muzzleSheetRef = useRef<HTMLImageElement | null>(null);
    const flightTrailSheetRef = useRef<HTMLImageElement | null>(null);
    const bitTrailSheetRef = useRef<HTMLImageElement | null>(null);
  const packMissileTrailRef = useRef<HTMLImageElement | null>(null);
  const packHomingTrailRef = useRef<HTMLImageElement | null>(null);
  const packClusterTrailRef = useRef<HTMLImageElement | null>(null);
  const packClusterHomingTrailRef = useRef<HTMLImageElement | null>(null);
  const stockMissileTrailRef = useRef<HTMLImageElement | null>(null);
  const stockHomingTrailRef = useRef<HTMLImageElement | null>(null);
  const stockClusterTrailRef = useRef<HTMLImageElement | null>(null);
  const stockClusterHomingTrailRef = useRef<HTMLImageElement | null>(null);
    const homingTrailSheetRef = useRef<HTMLImageElement | null>(null);
    const homingBitTrailSheetRef = useRef<HTMLImageElement | null>(null);
    const roamTrailSheetRef = useRef<HTMLImageElement | null>(null);
    const digTrailSheetRef = useRef<HTMLImageElement | null>(null);

    useEffect(() => {
      const bump = () => setAssetEpoch((n) => n + 1);
      wormAimRef.current = loadImg(WORM_AIM_SRC, bump);
      wormIdleRef.current = loadImg(WORM_IDLE_URL, bump);
      wormHurtRef.current = loadImg(WORM_HURT_URL, bump);
      handMidRef.current = loadImg(HAND_MID_SRC, bump);
      handLowerRef.current = loadImg(HAND_LOWER_SRC, bump);
      handUpperRef.current = loadImg(HAND_UPPER_SRC, bump);
      stockWormThrowRef.current = loadImg(stockSpritePreviewFor('wthrow')?.url, bump);
      stockWormThrowBackRef.current = loadImg(stockSpritePreviewFor('wthrbak')?.url, bump);
      starImgRef.current = loadImg(MUZZLE_FX_SHEETS.star, bump);
      cloudImgRef.current = loadImg(MUZZLE_FX_SHEETS.cloud, bump);
      blobImgRef.current = loadImg(MUZZLE_FX_SHEETS.orb, bump);
      sparkImgsRef.current = MUZZLE_SPARK_URLS.map((u: string) => loadImg(u, bump)).filter(
        (x: HTMLImageElement | null): x is HTMLImageElement => x !== null,
      );

      for (const style of Object.keys(BEAM_ART_STYLE_URLS) as BeamArtStyle[]) {
        const urls = BEAM_ART_STYLE_URLS[style];
        const bucket: Partial<Record<BeamSpriteRole, HTMLImageElement>> = {};
        for (const role of Object.keys(urls) as BeamSpriteRole[]) {
          const img = loadImg(urls[role], bump);
          if (img) bucket[role] = img;
        }
        beamSheetsRef.current[style] = bucket;
      }
    }, []);

    const defaultArt = useMemo(() => defaultArtFor(project), [project]);
    const carriedPreview = useMemo(() => extractCarriedPreview(project), [project]);
    useEffect(() => {
      const bump = () => setAssetEpoch((n) => n + 1);
      defaultHoldRef.current = loadImg(defaultArt.url, bump);
    }, [defaultArt.url]);

    useEffect(() => {
      const bump = () => setAssetEpoch((n) => n + 1);
      holdImgRef.current = loadImg(project.hold?.sheetPreview, bump);
      bufferImgRef.current = loadImg(project.hold?.bufferPreview, bump);
      flashImgRef.current = loadImg(project.hold?.flashPreview, bump);
      extraHandRef.current = loadImg(project.hold?.extraHand?.preview, bump);
      wormPoseAimRef.current = loadImg(project.wormSprites?.poses?.weaponlnk?.preview, bump);
      wormPoseThrowRef.current = loadImg(project.wormSprites?.poses?.wthrow?.preview, bump);
      wormPoseFireRef.current = loadImg(project.wormSprites?.poses?.weaponfire?.preview, bump);
      const stockPoseSubtype = stockWormPoseSubtype(project);
      const stockPoseSprite = project.body?.sprite;
      stockWormAimRef.current = loadImg(
        stockWormAimPreview(stockPoseSubtype, stockPoseSprite)?.url,
        bump,
      );
      stockWormFireRef.current = loadImg(
        stockWormFirePreview(stockPoseSubtype, stockPoseSprite)?.url,
        bump,
      );
      stockWormLinkRef.current = loadImg(
        stockWormLinkPreview(stockPoseSubtype, stockPoseSprite)?.url,
        bump,
      );
      missileImgRef.current = loadImg(project.missileSprite?.sheetPreview, bump);
      swapImgRef.current = loadImg(project.missileSprite?.swap?.sheetPreview, bump);
      bitImgRef.current = loadImg(project.bitFlight?.sheetPreview, bump);
      bitSwapImgRef.current = loadImg(project.bitFlight?.swap?.sheetPreview, bump);
      homingImgRef.current = loadImg(project.behaviorArt?.homing?.sheetPreview, bump);
      homingSwapImgRef.current = loadImg(project.behaviorArt?.homing?.swap?.sheetPreview, bump);
      homingBitImgRef.current = loadImg(project.behaviorArt?.homing_bit?.sheetPreview, bump);
      homingBitSwapImgRef.current = loadImg(project.behaviorArt?.homing_bit?.swap?.sheetPreview, bump);
      roamImgRef.current = loadImg(project.behaviorArt?.roam?.sheetPreview, bump);
      roamSwapImgRef.current = loadImg(project.behaviorArt?.roam?.swap?.sheetPreview, bump);
      digImgRef.current = loadImg(project.behaviorArt?.dig?.sheetPreview, bump);
      digSwapImgRef.current = loadImg(project.behaviorArt?.dig?.swap?.sheetPreview, bump);
      sheepARef.current = loadImg(project.roamSheets?.flight1?.preview, bump);
      sheepBRef.current = loadImg(project.roamSheets?.flight2?.preview, bump);
      packMissileImgRef.current = loadImg(project.packArt?.strike_sprite?.previewUrl, bump);
      carriedFlightImgRef.current = loadImg(carriedPreview?.primary?.previewUrl, bump);
      packClusterImgRef.current = loadImg(project.packArt?.cluster_sprite?.previewUrl, bump);
      packClusterHomingImgRef.current = loadImg(project.packArt?.cluster_homing_sprite?.previewUrl, bump);
      const mainSpriteRaw =
        project.fireType === 'arrow' && project.recordOverrides?.['missile.sprite'] === undefined
          ? 'arrow'
          : recordField(project, 'missile.sprite', project.body.sprite);
      stockMainImgRef.current = loadImg(
        stockSpritePreviewFor(mainSpriteRaw)?.url,
        bump,
      );
      stockMineImgRef.current = loadImg(
        stockSpritePreviewFor('mine')?.url,
        bump,
      );
      actorSpriteImgRef.current = loadImg(
        project.actorBase?.spriteMode === 'custom' ? project.actorBase.spritePreviewUrl : undefined,
        bump,
      );
      const headCfgForLoad = project.actorBase?.head;
      actorHeadImgRef.current = loadImg(
        headCfgForLoad?.enabled
          ? headCfgForLoad.spriteMode === 'stock'
            ? (headCfgForLoad.stockSprite ? stockSpritePreviewFor(headCfgForLoad.stockSprite)?.url : undefined)
            : headCfgForLoad.spritePreviewUrl
          : undefined,
        bump,
      );
      actorHeadFireImgRef.current = loadImg(
        headCfgForLoad?.enabled
          ? (headCfgForLoad.fireSpritePreviewUrl ??
              (headCfgForLoad.fireSprite ? stockSpritePreviewFor(headCfgForLoad.fireSprite)?.url : undefined))
          : undefined,
        bump,
      );
      const nextActorStateImgs = new Map<string, HTMLImageElement | null>();
      for (const [k, st] of Object.entries(project.actorBase?.art?.states ?? {})) {
        if (!st) continue;
        const url = st.previewUrl ?? (st.sprite ? stockSpritePreviewFor(st.sprite)?.url : undefined);
        if (url) {
          nextActorStateImgs.set(k, loadImg(url, bump));
        }
      }
      actorStateImgsRef.current = nextActorStateImgs;
      stockMainHomingImgRef.current = loadImg(
        stockSpritePreviewFor(recordField(project, 'missile.homing.sprite', ''))?.url,
        bump,
      );
      stockClusterImgRef.current = loadImg(
        stockSpritePreviewFor(recordField(project, 'clusters.bit.sprite', project.body.clustlet.sprite))?.url,
        bump,
      );
      stockClusterHomingImgRef.current = loadImg(
        stockSpritePreviewFor(
          recordField(project, 'clusters.bit.homing.sprite', project.body.clustlet.homing_sprite ?? 0),
        )?.url,
        bump,
      );
      const roamFlight1 = project.roamConfig?.flight_1;
      const roamFlight2 = project.roamConfig?.flight_2;
      const hasNativeRoamFlight =
        !project.roamConfig?.grounded &&
        (Number(roamFlight1 || 0) > 0 || Number(roamFlight2 || 0) > 0);
      stockSheepARef.current = hasNativeRoamFlight
        ? loadImg(
            stockSpritePreviewFor(roamFlight1 !== 0 ? roamFlight1 : roamFlight2)?.url,
            bump,
          )
        : null;
      stockSheepBRef.current = hasNativeRoamFlight
        ? loadImg(stockSpritePreviewFor(roamFlight2)?.url, bump)
        : null;
      const digConfig = effectiveDigConfig(project);
      const digIds = digSpriteIds(digConfig);
      stockDigImgsRef.current = new Map(
        digIds.map((id) => [id, loadImg(stockSpritePreviewFor(id)?.url, bump)]),
      );
      stockDigImgRef.current =
        stockDigImgsRef.current.get(Number(digConfig?.dive_sprite)) ?? null;
      packDigImgsRef.current = {
        dig_dive: loadImg(project.packArt?.dig_dive?.previewUrl, bump),
        dig_1: loadImg(project.packArt?.dig_1?.previewUrl, bump),
        dig_2: loadImg(project.packArt?.dig_2?.previewUrl, bump),
        dig_3: loadImg(project.packArt?.dig_3?.previewUrl, bump),
        cluster_dig_dive: loadImg(project.packArt?.cluster_dig_dive?.previewUrl, bump),
        cluster_dig_1: loadImg(project.packArt?.cluster_dig_1?.previewUrl, bump),
        cluster_dig_2: loadImg(project.packArt?.cluster_dig_2?.previewUrl, bump),
        cluster_dig_3: loadImg(project.packArt?.cluster_dig_3?.previewUrl, bump),
      };
      stockMeteorImgRef.current = loadImg(
        stockSpritePreviewFor(recordField(project, 'armageddon.meteor.sprite', 'meteor'))?.url,
        bump,
      );
      planeImgRef.current = loadImg(
        project.airstrike?.plane?.spriteMode === 'custom'
          ? project.airstrike.plane.sheet?.previewUrl
          : undefined,
        bump,
      );
      packPlaneImgRef.current = loadImg(project.packArt?.strike_plane?.previewUrl, bump);
      stockPlaneImgRef.current = loadImg(
        stockSpritePreviewFor(
          recordField(
            project,
            'strike.plane',
            project.airstrike?.enabled ? project.airstrike.plane.stockSprite : 'airjetg',
          ),
        )?.url,
        bump,
      );
      planePartImgsRef.current = (project.airstrike?.plane?.parts ?? []).map((part) =>
        loadImg(part.spriteMode === 'custom' ? part.sheet?.previewUrl : undefined, bump),
      );
      stampImgRef.current = loadImg(project.terrainStamp?.sheet?.previewUrl, bump);
      muzzleSheetRef.current = loadImg(project.muzzleFlash?.sheetPreview, bump);
      flightTrailSheetRef.current = loadImg(project.missileSprite?.trail?.sheetPreview, bump);
      packMissileTrailRef.current = loadImg(project.packArt?.missile_trail?.previewUrl, bump);
      packHomingTrailRef.current = loadImg(project.packArt?.missile_homing_trail?.previewUrl, bump);
      packClusterTrailRef.current = loadImg(project.packArt?.cluster_trail?.previewUrl, bump);
      packClusterHomingTrailRef.current = loadImg(project.packArt?.cluster_homing_trail?.previewUrl, bump);
      stockMissileTrailRef.current = loadImg(
        stockSpritePreviewFor(recordField(project, 'missile.trail.sprite', ''))?.url,
        bump,
      );
      stockHomingTrailRef.current = loadImg(
        stockSpritePreviewFor(recordField(project, 'missile.homing.trail.sprite', ''))?.url,
        bump,
      );
      stockClusterTrailRef.current = loadImg(
        stockSpritePreviewFor(
          recordField(project, 'clusters.bit.trail.sprite', project.body.clustlet?.trail ?? ''),
        )?.url,
        bump,
      );
      stockClusterHomingTrailRef.current = loadImg(
        stockSpritePreviewFor(
          recordField(
            project,
            'clusters.bit.homing.trail.sprite',
            project.body.clustlet?.homing_trail_sprite ?? '',
          ),
        )?.url,
        bump,
      );
      bitTrailSheetRef.current = loadImg(project.bitFlight?.trail?.sheetPreview, bump);
      homingTrailSheetRef.current = loadImg(project.behaviorArt?.homing?.trail?.sheetPreview, bump);
      homingBitTrailSheetRef.current = loadImg(project.behaviorArt?.homing_bit?.trail?.sheetPreview, bump);
      roamTrailSheetRef.current = loadImg(project.behaviorArt?.roam?.trail?.sheetPreview, bump);
      digTrailSheetRef.current = loadImg(project.behaviorArt?.dig?.trail?.sheetPreview, bump);
    }, [project, carriedPreview?.primary?.previewUrl]);

    const {
      isBeam,
      isMelee,
      isAirstrike,
      isTeleport,
      isHitscan,
      isDrop,
      isFlame,
      isArmageddon,
      isSpecialTool,
      isThrownMine,
      isActorBase,
    } = resolveWeaponMode(project);

    const aimClamp = project.hold?.aimClamp;
    const effectiveAimDeg = aimClamp?.enabled
      ? Math.max(
          -Math.max(0, Math.min(90, Number(aimClamp.down) || 0)),
          Math.min(Math.max(0, Math.min(90, Number(aimClamp.up) || 0)), aimDeg),
        )
      : aimDeg;

    const seqCfg = useMemo(
      () =>
        project.fireSequence?.enabled && supportsFireSequence(project)
          ? mergeFireSequenceConfig(project.fireSequence)
          : null,
      [project],
    );

    const beamPlan = useMemo(
      () => (isBeam ? buildBeamSimPlan(project, effectiveAimDeg, facing, showWall, layout) : null),
      [isBeam, project, effectiveAimDeg, facing, showWall, layout],
    );

    const isSwingOnly = !isMelee && !!project.hold?.enabled && !!project.aimClip?.enabled;
    const isSwingStage = isMelee || isSwingOnly;

    const projPlan = useMemo(
      () =>
        !isBeam &&
        !isSwingStage &&
        !isAirstrike &&
        !isTeleport &&
        !isDrop &&
        !isFlame &&
        !isArmageddon &&
        !isSpecialTool
          ? simulateProjectilesPlan(effectiveAimDeg, facing, project, showWall, previewRole, layout)
          : null,
      [
        isBeam,
        isSwingStage,
        isAirstrike,
        isTeleport,
        isDrop,
        isFlame,
        isArmageddon,
        isSpecialTool,
        effectiveAimDeg,
        facing,
        project,
        showWall,
        previewRole,
        layout,
      ],
    );

    const airPlan = useMemo(
      () =>
        isAirstrike
          ? buildUnifiedAirstrikePlan(project, cursorTarget.x, cursorTarget.y, showWall, previewRole, layout)
          : null,
      [isAirstrike, project, cursorTarget.x, cursorTarget.y, showWall, previewRole, layout],
    );

    const hitscanRays = useMemo(
      () => (isHitscan ? buildHitscanRays(project, effectiveAimDeg, facing, showWall, layout) : []),
      [isHitscan, project, effectiveAimDeg, facing, showWall, layout],
    );

    const actorPlan = useMemo(
      () => (isActorBase ? simulateActorPlan(project, effectiveAimDeg, facing, showWall, layout) : null),
      [isActorBase, project, effectiveAimDeg, facing, showWall, layout],
    );

    const flamePuffs = useMemo(
      () => (isFlame ? buildFlameStream(effectiveAimDeg, facing, layout) : []),
      [isFlame, effectiveAimDeg, facing, layout],
    );

    const meteors = useMemo(
      () => (isArmageddon ? buildArmageddonMeteors(project, bundleWeapons, layout, showWall) : []),
      [isArmageddon, project, bundleWeapons, layout, showWall],
    );

    const cycleFrames = useMemo(() => {
      if (beamPlan) return beamPlan.totalFrames;
      if (airPlan) return airPlan.endFrame;
      if (isSwingStage) return Math.max(48, (project.aimClip?.ticks || 24) + 28);
      if (isActorBase && actorPlan) return actorPlan.totalFrames;
      // Let the throw arc, land, and sit before the loop restarts.
      if (isThrownMine) return 120;
      if (isHitscan) {
        const lastRay = hitscanRays.reduce((m, ray) => Math.max(m, ray.dispatchFrame), 0);
        return Math.max(76, lastRay + 24);
      }
      if (isFlame) return 80;
      if (isArmageddon) {
        if (meteors.length === 0) return 120;
        const last = meteors[meteors.length - 1];
        const tail = last.kind === 'beam'
          ? (last.beamPlan?.totalFrames ?? ((last.bufferFrames ?? 0) + (last.growFrames ?? 0) + (last.holdFrames ?? 8) + (last.fadeFrames ?? 6) + 20))
          : (last.impactFrame ?? 60) + 32;
        return Math.max(120, Math.min(600, last.spawnFrame + tail));
      }
      if (isSpecialTool) return 96;
      if (isDrop) return project.body?.fuse ? 96 : 84;
      if (isTeleport) return 60;
      const hasThrownSequence =
        (!project.hold?.enabled && stockWormPoseSubtype(project) === 2) ||
        (!!project.hold?.enabled && !!project.hold?.thrown);
      if (hasThrownSequence) {
        return Math.max(96, 6 + Math.max(projPlan?.endFrame ?? 90, thrownSequenceTotalTicks(effectiveAimDeg) + 12));
      }
      return Math.max(96, 6 + (projPlan?.endFrame ?? 90));
    }, [beamPlan, airPlan, isSwingStage, isActorBase, actorPlan, isHitscan, isFlame, isArmageddon, isSpecialTool, isDrop, isTeleport, isThrownMine, projPlan, project.aimClip?.ticks, project.body?.fuse, project.wormSprites?.enabled, project.hold?.enabled, project.hold?.thrown, project.fireType, project.specialSubtype, effectiveAimDeg, hitscanRays]);
 cycleFramesRef.current = cycleFrames;
 playingRef.current = playing;
 autoLoopRef.current = autoLoop;

    useEffect(() => {
      if (fireNonce !== lastFireNonceRef.current) {
        lastFireNonceRef.current = fireNonce;
        shotHoldRef.current = false;
        shotTickRef.current = 0;
 dirtyRef.current = true;
      }
    }, [fireNonce]);

    useEffect(() => {
      if (scrubFrame !== null && scrubFrame >= 0) {
        shotHoldRef.current = false;
        shotTickRef.current = Math.min(cycleFrames - 1, scrubFrame);
 dirtyRef.current = true;
      }
    }, [scrubFrame, cycleFrames]);

    

    const focusPreset = useCallback(
      (preset: CameraPreset) => {
        const center = presetCenter(layoutRef.current, preset);
        lastCenterRef.current = center;
        targetCamRef.current = {
          cx: center.cx + cameraPan.x,
          cy: center.cy + cameraPan.y,
          zoom: Math.max(0.25, Math.min(4.0, cameraZoom)),
        };
        dirtyRef.current = true;
      },
      [cameraPan.x, cameraPan.y, cameraZoom],
    );

    useImperativeHandle(
      ref,
      () => ({
        focusPreset,
        replayShot: () => {
 shotHoldRef.current = false;
 shotTickRef.current = 0;
 dirtyRef.current = true;
 },
 stepFrame: (delta: number) => {
 shotHoldRef.current = false;
 shotTickRef.current = Math.max(0, Math.min(cycleFrames - 1, Math.max(shotTickRef.current, 0) + delta));
 dirtyRef.current = true;
 },
 triggerExplosion: () => {
 standaloneBlastAgeRef.current = 0;
 standaloneBlastSeedRef.current += 97;
 dirtyRef.current = true;
 },
      }),
      [cycleFrames, focusPreset],
    );

    

    const reportStatus = useCallback((tick: number) => {
      if (!statusBus && !onStatusChange) return;
      let label = __t('Ready');
      if (posePreview !== 'auto') {
        label =
          posePreview === 'buffer'
            ? __t('Inspecting Buffer Pose')
            : posePreview === 'firing'
              ? __t('Inspecting Firing Pose')
              : __t('Inspecting Aim Pose');
      } else if (tick >= 0) {
        if (beamPlan) {
          const bf = tick - 6;
          label = bf < 0 ? __t('Aiming') : bf < beamPlan.firstWaitFrames ? __t('Pre-Buffer Charge') : __t('Beam Active');
        } else if (airPlan) {
          label = __t('Air Strike Flyover');
        } else if (isSwingStage) {
          label = isMelee ? __t('Melee Swing') : __t('Swing Clip');
        } else if (isTeleport) {
          label = __t('Teleport Target');
        } else if (isFlame) {
          label = __t('Flame Stream');
        } else if (isArmageddon) {
          label = __t('Armageddon Shower');
        } else if (isActorBase && actorPlan) {
          const s = actorPlan.samples[Math.min(actorPlan.samples.length - 1, Math.max(0, Math.floor(tick)))];
          if (s && s.explodeAge >= 0) label = __t('Actor Detonated');
          else if (s?.aiState === 'fly') label = __t('Actor Flying');
          else if (s?.aiState === 'orbit') label = __t('Actor Orbiting');
          else if (s?.aiState === 'chase') label = __t('Actor Chasing');
          else if (s?.aiState === 'jump') label = __t('Actor Jumping');
          else if (s?.aiState === 'walk') label = __t('Actor Walking');
          else label = __t('Actor Active');
        } else if (isDrop) {
          label = project.body?.fuse ? __t('Timed Fuse') : __t('Proximity Mine');
        } else if (projPlan) {
          const ff = tick - 6;
          if (ff < 0) label = __t('Aiming');
          else if (seqCfg && ff < projPlan.firstWaitFrames) label = __t('Wind-Up Buffer');
          else if (seqCfg && projPlan.dispatchFrames.length > 1) {
            const fired = projPlan.dispatchFrames.filter((df) => ff >= df).length;
            label =
              fired < projPlan.dispatchFrames.length
                ? __t('Sequence {done}/{total}', { done: fired, total: projPlan.dispatchFrames.length })
                : __t('Impact & FX');
          } else {
            label = ff < projPlan.guide.impactIdx ? __t('In Flight') : __t('Impact & FX');
          }
        }
      }
      const nextStatus: StageStatus = {
        label,
        frame: Math.max(0, tick),
        total: cycleFrames,
        firing: tick >= 0,
      };
      const key = `${label}|${nextStatus.frame}`;
 if (lastStatusRef.current === key) return;
 lastStatusRef.current = key;
 if (statusBus) statusBus.publish(nextStatus);
      else onStatusChange?.(nextStatus);
    }, [
      posePreview,
      previewRole,
           beamPlan,
      airPlan,
      isMelee,
      isTeleport,
      isFlame,
      isArmageddon,
      isDrop,
      projPlan,
      seqCfg,
      isActorBase,
      actorPlan,
      cycleFrames,
      project.body?.fuse,
      statusBus,
      onStatusChange,
      locale,
    ]);

    const clientToWorld = (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        const shooter = layoutRef.current.shooter;
        return { wx: shooter.x + 120, wy: shooter.y };
      }
      const rect = canvas.getBoundingClientRect();
      const viewW = rect.width || viewportSize.width;
      const viewH = rect.height || viewportSize.height;
      const sx = clientX - rect.left - Math.round(viewW / 2);
      const sy = clientY - rect.top - Math.round(viewH / 2);
      const cam = camRef.current;
      return {
        wx: sx / cam.zoom + cam.cx,
        wy: sy / cam.zoom + cam.cy,
      };
    };

    const updateAimOrCursorFromPointer = (clientX: number, clientY: number) => {
      const { wx, wy } = clientToWorld(clientX, clientY);
      if (isAirstrike || isTeleport) {
        setCursorTarget({
          x: Math.max(120, Math.min(WORLD_W - 120, Math.round(wx))),
          y: Math.max(120, Math.min(GROUND_Y, Math.round(wy))),
        });
        return;
      }
      const shooter = layoutRef.current.shooter;
      const dx = Math.max(8, (wx - shooter.x) * facing);
      const dy = shooter.y - wy;
      const deg = Math.round(Math.max(-60, Math.min(72, (Math.atan2(dy, dx) * 180) / Math.PI)));
      onAimChange(deg);
    };

    const setStageCursor = (cursor: 'crosshair' | 'grab' | 'grabbing') => {
      const canvas = canvasRef.current;
      if (canvas && canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    };

    const updateWormHover = (clientX: number, clientY: number) => {
      if (draggingRef.current || activePointersRef.current.size > 0) return;
      const { wx, wy } = clientToWorld(clientX, clientY);
      const hit = hitTestWorm(layoutRef.current, wx, wy);
      const previous = hoverWormRef.current;
      const same =
        (previous?.kind ?? null) === (hit?.kind ?? null) &&
        (previous?.id ?? null) === (hit?.id ?? null);
      hoverWormRef.current = hit;
      setStageCursor(hit ? 'grab' : 'crosshair');
      if (!same) dirtyRef.current = true;
    };

    const dragWormTo = (drag: WormDragState, clientX: number, clientY: number) => {
      if (!drag.moved) return;
      const { wx, wy } = clientToWorld(clientX, clientY);
      const next = moveWormTo(
        layoutRef.current,
        drag.kind,
        drag.id,
        wx - drag.grabDx,
        wy - drag.grabDy,
      );
      layoutRef.current = next;
      const moved =
        drag.kind === 'shooter'
          ? next.shooter
          : next.targets.find((target) => target.id === drag.id);
      if (moved) hoverWormRef.current = { kind: drag.kind, id: drag.id, x: moved.x, y: moved.y };
      setStageCursor('grabbing');
      dirtyRef.current = true;
    };

    const endWormDrag = (commit: boolean, refocus = true) => {
      const drag = draggingRef.current;
      if (!drag) return;
      draggingRef.current = null;
      shotHoldRef.current = false;
      try {
        containerRef.current?.releasePointerCapture(drag.pointerId);
      } catch {
        // The pointer may already be released by the browser.
      }
      if (commit && drag.moved && onLayoutChange) {
        const current = layoutRef.current;
        onLayoutChange({
          shooter: { ...current.shooter },
          targets: current.targets.map((target) => ({ ...target })),
        });
      }
      if (drag.moved && autoLoopRef.current && playingRef.current) {
        shotTickRef.current = 0;
      }
      if (refocus && drag.moved && cameraPreset) focusPreset(cameraPreset);
      setStageCursor(hoverWormRef.current ? 'grab' : 'crosshair');
      dirtyRef.current = true;
    };

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.14 : 0.88;
        const next = Math.max(0.25, Math.min(4.0, Number((targetCamRef.current.zoom * factor).toFixed(2))));
        onManualCameraChange?.();
        onCameraZoomChange(next);
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => el.removeEventListener('wheel', onWheel);
    }, [onCameraZoomChange, onManualCameraChange]);

    // =========================================================================
    // UNIFIED 50 Hz RENDER PASS
    // =========================================================================
    const drawStageFrame = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

 const shotTick = shotTickRef.current;
 const ambientTick = ambientTickRef.current;
 const camSnapshot = camSnapshotRef.current;

      if (!offRef.current) {
        offRef.current = document.createElement('canvas');
      }

      const fxAssets: FxAssetImages = {
        beam: beamSheetsRef.current,
        star: starImgRef.current,
        cloud: cloudImgRef.current,
        blob: blobImgRef.current,
        sparks: sparkImgsRef.current,
        muzzleSheet: muzzleSheetRef.current,
        flightTrailSheet: flightTrailSheetRef.current,
        stampSheet: stampImgRef.current,
      };

      const actorImages = {
        wormAim: wormAimRef.current,
        wormIdle: wormIdleRef.current,
        wormHurt: wormHurtRef.current,
        handMid: handMidRef.current,
        handLower: handLowerRef.current,
        handUpper: handUpperRef.current,
        defaultHold: defaultHoldRef.current,
        hold: holdImgRef.current,
        buffer: bufferImgRef.current,
        flash: flashImgRef.current,
        extraHand: extraHandRef.current,
        wormPoseAim: wormPoseAimRef.current,
        wormPoseThrow: wormPoseThrowRef.current,
        wormPoseFire: wormPoseFireRef.current,
        stockWormAim: stockWormAimRef.current,
        stockWormFire: stockWormFireRef.current,
        stockWormThrow: stockWormThrowRef.current,
        stockWormThrowBack: stockWormThrowBackRef.current,
        stockWormLink: stockWormLinkRef.current,
      };

      // Precompute craters for active impacts in this frame
      const stageLayout = layoutRef.current;
      const activeBeamPlan = isBeam
        ? draggingRef.current?.moved
          ? buildBeamSimPlan(project, effectiveAimDeg, facing, showWall, stageLayout)
          : beamPlan
        : null;
      const activeProjPlan = projPlan
        ? draggingRef.current?.moved
          ? simulateProjectilesPlan(effectiveAimDeg, facing, project, showWall, previewRole, stageLayout)
          : projPlan
        : null;
      const activeActorPlan = actorPlan
        ? draggingRef.current?.moved
          ? simulateActorPlan(project, effectiveAimDeg, facing, showWall, stageLayout)
          : actorPlan
        : null;
      const craters: CraterHole[] = [];
      const ff = shotTick >= 0 ? shotTick - 6 : -99;
      const blastRadius = Math.max(20, Math.min(120, (Number(project.body.damage) || 45) * 1.15));
      // Contact Aura hit beams: one zap per contact tick, drawn from the aura
      // source (round, cluster bit, air strike bomb) TO the struck worm.
      const contactAuraBeamCfg =
        project.contactAura?.enabled && supportsContactAura(project)
          ? mergeContactAuraConfig(project.contactAura).beam
          : undefined;
      const auraBeamCfg = contactAuraBeamCfg?.enabled ? contactAuraBeamCfg : null;
      const auraBeamGrow = auraBeamCfg
        ? Math.max(0, Math.min(20, Math.round(auraBeamCfg.growFrames)))
        : 0;
      const auraBeamLife = auraBeamCfg
        ? Math.max(1, auraBeamCfg.growFrames + auraBeamCfg.holdFrames + auraBeamCfg.fadeFrames)
        : 0;
      if (auraBeamCfg && ff >= 0) {
        auraBeamsRef.current = auraBeamsRef.current.filter(
          (b) => b.born <= ff && ff - b.born < auraBeamLife,
        );
        while (auraBeamsRef.current.length > 96) auraBeamsRef.current.shift();
      } else if (auraBeamsRef.current.length > 0) {
        auraBeamsRef.current.length = 0;
      }
      const pushAuraBeam = (
        sourceKey: string,
        targetKey: string,
        sx: number,
        sy: number,
        tx: number,
        ty: number,
        backfill?: { x: number; y: number }[],
      ) => {
        if (!auraBeamCfg || ff < 0) return;
        const list = auraBeamsRef.current;
        const steps = backfill ? Math.min(auraBeamGrow, backfill.length - 1) : 0;
        for (let k = steps; k >= 0; k -= 1) {
          const born = ff - k;
          if (born < 0) continue;
          const id = `${sourceKey}|${targetKey}|${born}`;
          if (list.some((b) => b.id === id)) continue;
          const p = backfill?.[k] ?? { x: sx, y: sy };
          list.push({
            id,
            x0: p.x,
            y0: p.y,
            x1: tx,
            y1: ty,
            born,
            seed: ((list.length + 1) * 977 + born * 131 + 1) % 65521 + 1,
          });
        }
        while (list.length > 96) list.shift();
      };

      if (activeBeamPlan && shotTick >= 0) {
        const { beam, dispatchFrames, beamLife, primaryRay } = activeBeamPlan;
        const cutShape = beam.cutShape ?? 'circle';
        if (primaryRay.hitTerrain && (cutShape !== 'circle' || beam.cutRadius > 0)) {
          for (const df of dispatchFrames) {
            const age = ff - df;
            if (age >= beam.growFrames && age < beamLife + 28) {
              craters.push({
                x: primaryRay.impactX,
                y: primaryRay.impactY,
                radius: Math.max(10, beam.cutRadius || 22),
                shape: cutShape,
                dx: primaryRay.dx,
                dy: primaryRay.dy,
              });
            }
          }
        }
      } else if (isActorBase && activeActorPlan && shotTick >= 0 && activeActorPlan.explodeTick >= 0 && shotTick >= activeActorPlan.explodeTick) {
        const bAge = shotTick - activeActorPlan.explodeTick;
        if (bAge < 50) {
          craters.push({ x: activeActorPlan.explodeX, y: activeActorPlan.explodeY, radius: blastRadius * 0.56 });
        }
      } else if (activeProjPlan && !isThrownMine && !isActorBase && shotTick >= 0 && !project.terrainStamp?.enabled) {
        const digLandCfg =
          project.digLand?.enabled && supportsDigLand(project)
            ? mergeDigLandConfig(project.digLand)
            : null;
        for (const r of activeProjPlan.rounds) {
          const lf = ff - r.dispatchFrame;
          // Carve digging tunnel segments while burrowing underground
          for (let dIdx = 0; dIdx <= Math.min(lf, r.impactIdx); dIdx += 3) {
            const pt = r.traj[dIdx];
            if (pt?.digging) {
              craters.push({ x: pt.x, y: pt.y, radius: 14 });
            }
          }
          if (digLandCfg && digLandCfg.target !== 'bit') {
            const maxIdx = Math.min(lf, r.impactIdx);
            for (let dIdx = digLandCfg.delay; dIdx <= maxIdx; dIdx += digLandCfg.every) {
              const pt = r.traj[dIdx];
              if (pt) craters.push({ x: pt.x, y: pt.y, radius: digLandCfg.radius });
            }
          }
          if (lf >= r.impactIdx && lf < r.impactIdx + 50) {
            const imp = r.traj[r.impactIdx] ?? r.traj[r.traj.length - 1];
            craters.push({ x: imp.x, y: imp.y, radius: blastRadius * 0.56 });
          }
          if (r.clusterBits) {
            for (const b of r.clusterBits) {
              const blf = ff - b.dispatchFrame;
              if (digLandCfg && digLandCfg.target !== 'main') {
                const maxBIdx = Math.min(blf, b.impactIdx);
                for (let dIdx = digLandCfg.delay; dIdx <= maxBIdx; dIdx += digLandCfg.every) {
                  const bpt = b.traj[dIdx];
                  if (bpt) craters.push({ x: bpt.x, y: bpt.y, radius: digLandCfg.radius });
                }
              }
              if (blf >= b.impactIdx && blf < b.impactIdx + 36) {
                const bImp = b.traj[b.impactIdx] ?? b.traj[b.traj.length - 1];
                craters.push({ x: bImp.x, y: bImp.y, radius: Math.max(14, blastRadius * 0.32) });
              }
            }
          }
        }
      } else if (airPlan && shotTick >= 0 && !project.terrainStamp?.enabled) {
        const digLandCfg =
          project.digLand?.enabled && supportsDigLand(project)
            ? mergeDigLandConfig(project.digLand)
            : null;
        for (const r of airPlan.bombRounds) {
          const lf = shotTick - r.dispatchFrame;
          if (digLandCfg && digLandCfg.target !== 'bit') {
            const maxIdx = Math.min(lf, r.impactIdx);
            for (let dIdx = digLandCfg.delay; dIdx <= maxIdx; dIdx += digLandCfg.every) {
              const pt = r.traj[dIdx];
              if (pt) craters.push({ x: pt.x, y: pt.y, radius: digLandCfg.radius });
            }
          }
          if (lf >= r.impactIdx && lf < r.impactIdx + 44) {
            const imp = r.traj[r.impactIdx] ?? r.traj[r.traj.length - 1];
            craters.push({ x: imp.x, y: imp.y, radius: blastRadius * 0.5 });
          }
        }
      }

      const { width: viewW, height: viewH, dpr } = viewportSize;
      const targetW = Math.max(1, Math.round(viewW * dpr));
      const targetH = Math.max(1, Math.round(viewH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, viewW, viewH);

      // 1. Backdrop + terrain + craters + water (full-viewport sky, zero letterboxing)
      renderStageBackdrop(ctx, theme, {
        showWall,
        ambientTick,
        craters,
        cam: camSnapshot,
        viewW,
        viewH,
      });

      // Begin WORLD CAMERA TRANSFORM for actors, guides, projectiles, FX
      const cam = camSnapshot;
      ctx.save();
      ctx.translate(Math.round(viewW / 2), Math.round(viewH / 2));
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.cx, -cam.cy);

      const liveShooter = stageLayout.shooter;
      const liveTargets = stageLayout.targets;

      // Thrown mines share one flight sampler across the drop and projectile
      // branches, so both draw the same arc and the same resting round.
      const throwCfg = isThrownMine ? mergeMineLaunchConfig(project.mineLaunch) : null;
      // The whole flight, sampled once: the dashed guide and the thrown round
      // share one trajectory so the sprite never drifts off its own arc.
      const mineFlight = (() => {
        if (!throwCfg) return null;
        const recordPower = Number(recordField(project, 'missile.power', 25));
        const speed =
          throwCfg.speed *
          (throwCfg.scaleByPower ? Math.max(0.1, recordPower / 25) : 1);
        const aimRad = (effectiveAimDeg * Math.PI) / 180;
        const dx = Math.cos(aimRad) * facing;
        const dy = -Math.sin(aimRad);
        // Match the inline `spawn_mine`: raw offset + standoff along the aim.
        const startX = liveShooter.x + throwCfg.offsetX + dx * throwCfg.standoff;
        const startY = liveShooter.y - 14 + throwCfg.offsetY + dy * throwCfg.standoff;
        const vx0 = dx * speed;
        const vy0 = dy * speed;
        const gravity = 0.35;
        const traj: FlightTrajectorySample[] = [];
        const pts: { x: number; y: number }[] = [];
        let landedIdx = 0;
        for (let f = 0; f <= 90; f += 1) {
          const px = startX + vx0 * f;
          const py = startY + vy0 * f + 0.5 * gravity * f * f;
          traj.push({ vx: vx0, vy: vy0 + gravity * f });
          pts.push({ x: px, y: py });
          landedIdx = f;
          if (py >= GROUND_Y - 5) break;
          if (px < -WORLD_W || px > WORLD_W * 2) break;
        }
        return { traj, pts, landedIdx, landedX: pts[pts.length - 1].x, landedY: pts[pts.length - 1].y };
      })();
      const drawThrownMineArc = () => {
        if (!throwCfg || !mineFlight || shotTick < 0) return;
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
        ctx.lineWidth = 1.5 / cam.zoom;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let f = 0; f < mineFlight.pts.length; f += 1) {
          const pt = mineFlight.pts[f];
          if (f === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        // The sensing ring belongs to the landed mine, so it only appears once
        // the throw has begun; at the worm's feet it would read as a second mine.
        if (shotTick > 0) {
          ctx.beginPath();
          ctx.arc(
            mineFlight.landedX,
            mineFlight.landedY,
            Math.max(6, throwCfg.proximity * 0.6),
            0,
            Math.PI * 2,
          );
          ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
          ctx.stroke();
        }
        ctx.restore();

        // The round itself: once thrown it spins along its arc (the builder's
        // flight pose), then holds still where it landed and senses.
        const tick = Math.max(0, Math.floor(shotTick));
        const flying = tick < mineFlight.landedIdx;
        const idx = Math.min(tick, mineFlight.landedIdx);
        const at = mineFlight.pts[idx];
        const dropCfg = project.missileSprite;
        const sprImg = missileImgRef.current ?? defaultHoldRef.current;
        const dropPrimaryFuseMs = (() => {
          const recFuse = Number(recordField(project, 'missile.fuse', project.body?.fuse ? project.body?.fuse_time_ms : 0));
          if (Number.isFinite(recFuse) && recFuse > 0) return recFuse;
          const cd = Number(recordField(project, 'missile.countdown', project.body?.countdown_ms ?? 0));
          return Number.isFinite(cd) && cd > 0 ? 3000 : 0;
        })();
        if (dropCfg?.enabled && dropCfg.mode === 'custom' && sprImg?.complete && sprImg.naturalWidth > 0) {
          const pose = flying
            ? evaluateFlightSpritePose(mineFlight.traj, idx, dropCfg, dropCfg, false, dropPrimaryFuseMs)
            // Frozen at the landing frame: a mine at rest must not keep spinning.
            : evaluateStationaryFlightSpritePose(0, facing, dropCfg, {
                size: dropCfg.size ?? 1,
                angle: dropCfg.angle ?? 0,
                offsetX: dropCfg.offsetX ?? 0,
                offsetY: dropCfg.offsetY ?? 0,
                roamTilt: dropCfg.roamTilt,
              }, dropPrimaryFuseMs);
          drawFlightSprite(ctx, sprImg, pose, at.x, at.y);
        } else {
          const stockMine = stockSpritePreviewFor('mine');
          const stockMineImg = stockMineImgRef.current;
          if (stockMine && stockMineImg?.complete && stockMineImg.naturalWidth > 0) {
            drawNativeStrip(ctx, stockMineImg, {
              x: at.x,
              y: at.y,
              tick,
              frames: stockMine.frames,
              fps: stockMine.fps,
              animate: flying && stockMine.frames > 1,
              facing,
            });
          } else {
            ctx.save();
            ctx.fillStyle = '#94a3b8';
            ctx.beginPath();
            ctx.arc(at.x, at.y, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      };

      if (Math.abs(liveShooter.y - (GROUND_Y - 13)) <= 6) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.55)';
        ctx.fillRect(liveShooter.x - 22, GROUND_Y, 44, 3);
      }

      if (showGrid) {
        renderCalibrationGrid(ctx, theme.gridColor, cam.zoom);
      }
      if (showGuides) {
        renderAimClampArc(ctx, project, facing, cam.zoom, liveShooter);
      }

      // Compute target states and shooter pose role
      const targetStates = new Map<number, TargetWormVisualState>();
      for (const w of liveTargets) {
        targetStates.set(w.id, { hurting: false, hurtAge: 0 });
      }

      let shooterRole: HoldPoseRole = 'aim';
      let shooterRoleFrame = ambientTick;
      let swingPoseOverride = undefined;
      let muzzleDispatchAbs: number[] = [];

      const emitterCfg = { ...DEFAULT_EMITTER, ...(project.emitter ?? {}) };
      const muzzleCfg = { ...DEFAULT_MUZZLE_FLASH, ...(project.muzzleFlash ?? {}) };
 const emitterSig = JSON.stringify(emitterCfg);
 const muzzleSig = JSON.stringify(muzzleCfg);
 const activeEmitterSimIds = new Set<string>();
      const expCfg = { ...DEFAULT_EXPLOSION_EFFECT, ...(project.explosionEffect ?? {}) };
      const expActive = !!expCfg.enabled;
      const expTarget = expCfg.target ?? 'all';
      const expOnMain = expActive && expTarget !== 'bit';
      const expOnBits = expActive && expTarget !== 'main';
      const ribbonTarget = project.ribbonTrail?.target ?? 'main';
      const ribbonOnMain = !!project.ribbonTrail?.enabled && ribbonTarget !== 'bit';
      const ribbonOnBits = !!project.ribbonTrail?.enabled && ribbonTarget !== 'main';
      const pxSheets = toPxExplosionSheets(fxAssets);
      const sharedAuraCfg =
        project.contactAura?.enabled && supportsContactAura(project)
          ? mergeContactAuraConfig(project.contactAura)
          : null;

      const applyActorTargetHits = () => {
        if (!isActorBase || !activeActorPlan || shotTick < 0) return;
        const aTick = Math.min(activeActorPlan.samples.length - 1, Math.max(0, Math.floor(shotTick)));
        const s = activeActorPlan.samples[aTick];
        if (!s) return;
        if (activeActorPlan.explodeTick >= 0 && shotTick >= activeActorPlan.explodeTick) {
          const bAge = shotTick - activeActorPlan.explodeTick;
          if (bAge < 24) {
            const actorBlastR = Math.max(24, (Number(activeActorPlan.cfg.deathDamage) || 35) * 1.15 + 24);
            for (const w of liveTargets) {
              if (Math.hypot(w.x - activeActorPlan.explodeX, w.y - activeActorPlan.explodeY) <= actorBlastR) {
                targetStates.set(w.id, {
                  hurting: true,
                  hurtAge: bAge,
                  damageText: `-${Math.round(Number(activeActorPlan.cfg.deathDamage) || 35)}`,
                  poisonDose: expOnMain ? expCfg.poisonPower : 0,
                  tazed: expOnMain && expCfg.damageType === 'electric',
                });
              }
            }
          }
          return;
        }
        if (!s.alive || !sharedAuraCfg || !sharedAuraCfg.worms) return;
        for (const w of liveTargets) {
          if (
            Math.abs(w.x - s.x) <= sharedAuraCfg.radius + 14 &&
            Math.abs(w.y - s.y) <= sharedAuraCfg.radius + 14
          ) {
            targetStates.set(w.id, {
              hurting: true,
              hurtAge: aTick % 14,
              damageText: sharedAuraCfg.damage > 0 ? `-${sharedAuraCfg.damage}` : undefined,
              tazed: sharedAuraCfg.kind === 'taze',
            });
            const backfill: { x: number; y: number }[] = [];
            for (let k = 0; k <= auraBeamGrow; k += 1) {
              const pt = activeActorPlan.samples[Math.max(0, aTick - k)] ?? s;
              backfill.push({ x: pt.x, y: pt.y });
            }
            pushAuraBeam(`actor:0`, `w:${w.id}`, s.x, s.y, w.x, w.y, backfill);
          }
        }
      };

      const drawActorPreview = () => {
        if (!isActorBase || !activeActorPlan || shotTick < 0) return;
        const cfg = activeActorPlan.cfg;
        const samples = activeActorPlan.samples;
        const aTick = Math.min(samples.length - 1, Math.max(0, Math.floor(shotTick)));
        const s = samples[aTick];
        if (!s) return;

        // Subtle dashed predicted path & detect radius guide
        if (showGuides) {
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.32)';
          ctx.lineWidth = 1.2 / cam.zoom;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          const pathLimit = activeActorPlan.explodeTick >= 0 ? activeActorPlan.explodeTick : samples.length - 1;
          for (let i = 0; i <= pathLimit; i += 2) {
            const pt = samples[i];
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.stroke();
          if (s.alive && activeActorPlan.detectRadius > 0) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
            ctx.beginPath();
            ctx.arc(s.x, s.y, activeActorPlan.detectRadius, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }

        if (s.alive) {
          if (sharedAuraCfg) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(s.x, s.y, sharedAuraCfg.radius + 6, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
            ctx.fill();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
            ctx.lineWidth = 1.2 / cam.zoom;
            ctx.stroke();
            ctx.restore();
          }

          if (ribbonOnMain && project.ribbonTrail) {
            renderRibbonTrail(
              ctx,
              samples,
              aTick,
              activeActorPlan.explodeTick >= 0 ? activeActorPlan.explodeTick : samples.length - 1,
              project.ribbonTrail,
              fxAssets,
              tintCacheRef.current,
            );
          }

          if (emitterCfg.enabled && emitterCfg.anchor === 'round') {
            const dirDeg = (Math.atan2(s.vy, s.vx) * 180) / Math.PI;
            const aSim = stepEmitterToTick(
              emitterSimsRef.current,
              'actor:0',
              aTick,
              emitterSig,
              () => createPxEmitterSim(emitterCfg, s.x, s.y, dirDeg, 7001),
              (sim, tIdx) => {
                const pt = samples[Math.min(samples.length - 1, tIdx)] ?? s;
                const d = (Math.atan2(pt.vy, pt.vx) * 180) / Math.PI;
                stepPxEmitterSim(sim, emitterCfg, pt.x, pt.y, pt.vx, pt.vy, d, true, true, 7001);
              },
            );
            activeEmitterSimIds.add('actor:0');
            renderEmitterState(ctx, aSim, emitterCfg, fxAssets, tintCacheRef.current);
          }

          // Resolve state sprite using wfws_actor.lua fallback chain
          const actorArt = mergeActorArtConfig(cfg.art);
          const states = actorArt.states;
          const mode = s.aiState;
          const customImg = cfg.spriteMode === 'custom' ? actorSpriteImgRef.current : null;
          const hasCustomMain = !!(customImg && customImg.complete && customImg.naturalWidth > 0);
          const pickStateKey = (): keyof typeof states | undefined => {
            if (mode in states && states[mode as keyof typeof states]) {
              return mode as keyof typeof states;
            }
            if (hasCustomMain) {
              if (mode === 'chase' || mode === 'orbit' || mode === 'dive' || mode === 'alert') {
                const isFly = cfg.ai?.mode === 'fly' || cfg.ai?.mode === 'walk_fly';
                const chain: (keyof typeof states)[] = isFly
                  ? ['chase', 'fly']
                  : ['chase', 'walk'];
                for (const k of chain) {
                  if (states[k]) return k;
                }
              }
              return undefined;
            }
            if (mode === 'chase' || mode === 'orbit' || mode === 'dive' || mode === 'alert') {
              for (const k of ['chase', 'fly', 'walk'] as const) {
                if (states[k]) return k;
              }
              return states.idle ? 'idle' : undefined;
            }
            if (mode === 'jump') {
              for (const k of ['jump', 'walk'] as const) {
                if (states[k]) return k;
              }
              return states.idle ? 'idle' : undefined;
            }
            return states.idle ? 'idle' : undefined;
          };
          const resolvedKey = pickStateKey();
          const stSpec = resolvedKey ? states[resolvedKey] : undefined;

          const stateImg = resolvedKey ? actorStateImgsRef.current.get(resolvedKey) ?? null : null;
          const chosenImg =
            stateImg && stateImg.complete && stateImg.naturalWidth > 0
              ? stateImg
              : hasCustomMain
                ? customImg
                : null;

          const actorHead = cfg.head?.enabled ? cfg.head : null;
          const drawHead = () => {
            if (!actorHead) return;
            const useFire = !!s.headFiring && !!(actorHeadFireImgRef.current && actorHeadFireImgRef.current.complete && actorHeadFireImgRef.current.naturalWidth > 0);
            const hImg = useFire ? actorHeadFireImgRef.current : actorHeadImgRef.current;
            const hox = (actorHead.mirrorOffsetWithFacing !== false ? actorHead.offsetX * s.facing : actorHead.offsetX);
            const aimDeg = s.headAngleDeg ?? (s.facing < 0 ? 180 : 0);
            const aimRad = (aimDeg * Math.PI) / 180;
            const pr = actorHead.pivotRadius || 0;
            const hx = s.x + actorArt.offsetX + hox + Math.cos(aimRad) * pr;
            const hy = s.y + actorArt.offsetY + actorHead.offsetY + Math.sin(aimRad) * pr;
            const flipY = actorHead.flipWithFacing !== false && Math.cos(aimRad) < 0;
            const artRad = ((actorHead.rotationDeg || 0) * Math.PI) / 180 * (flipY ? -1 : 1);
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            ctx.translate(hx, hy);
            ctx.rotate(aimRad + artRad);
            ctx.scale(1, flipY ? -1 : 1);
            if (hImg && hImg.complete && hImg.naturalWidth > 0) {
              const hf = useFire ? Math.max(1, actorHead.fireFrames || 1) : Math.max(1, actorHead.frames || 1);
              const hStrip = resolvePreviewSpriteStrip(hImg.naturalWidth, hImg.naturalHeight, hf, { columns: 1 });
              const hFrame = hStrip.frames > 1 ? Math.floor((Math.max(0, aTick) / 50) * (useFire ? actorHead.fireFps || 18 : actorHead.fps || 12)) % hStrip.frames : 0;
              let hSrc: HTMLImageElement | HTMLCanvasElement = hImg;
              if (actorHead.teamColorMod) {
                const key = `actor_head_tint0:${hImg.src}`;
                let cached = getCachedCanvas(tintCacheRef.current, key);
                if (!cached) {
                  cached = tintedAlphaSheet(hImg, '#ff6447');
                  setCachedCanvas(tintCacheRef.current, key, cached);
                }
                hSrc = cached;
              }
              const dw = hStrip.cellW * (actorHead.scale || 1);
              const dh = hStrip.cellH * (actorHead.scale || 1);
              const sx = hStrip.orientation === 'horizontal' ? hFrame * hStrip.cellW : 0;
              const sy = hStrip.orientation === 'vertical' ? hFrame * hStrip.cellH : 0;
              ctx.drawImage(hSrc, sx, sy, hStrip.cellW, hStrip.cellH, -dw / 2, -dh / 2, dw, dh);
            } else {
              ctx.fillStyle = actorHead.teamColorMod ? '#ff6447' : '#e7e5e4';
              ctx.strokeStyle = '#1c1917';
              ctx.lineWidth = 1;
              ctx.fillRect(-6, -4, 16, 8);
              ctx.strokeRect(-6, -4, 16, 8);
            }
            ctx.restore();
          };

          if (actorHead && actorHead.layer === 'back') drawHead();
          if (chosenImg) {
            const isStock =
              stateImg === chosenImg &&
              !stSpec?.previewUrl &&
              !stSpec?.file &&
              !!stSpec?.sprite &&
              !!stockSpritePreviewFor(stSpec.sprite);
            const stockMeta = isStock && stSpec?.sprite ? stockSpritePreviewFor(stSpec.sprite) : null;
            const hintFrames =
              stateImg === chosenImg
                ? stSpec?.frames ?? stockMeta?.frames ?? 1
                : cfg.spriteFrames;
            const fps =
              stateImg === chosenImg
                ? stSpec?.fps ?? stockMeta?.fps ?? 12
                : cfg.spriteFps;
            const scale = (stateImg === chosenImg ? stSpec?.scale ?? 1 : 1) * (cfg.scale || 1);
            const strip = resolvePreviewSpriteStrip(
              chosenImg.naturalWidth,
              chosenImg.naturalHeight,
              hintFrames,
              { columns: 1 },
            );
            const rawFrame =
              strip.frames > 1 ? Math.floor((Math.max(0, s.animAge) / 50) * Math.max(1, fps)) : 0;
            const frame =
              strip.frames > 1
                ? mode === 'jump'
                  ? Math.min(strip.frames - 1, rawFrame)
                  : rawFrame % strip.frames
                : 0;

            let srcSheet: HTMLImageElement | HTMLCanvasElement = chosenImg;
            if (cfg.teamColorMod) {
              const tintKey = `actor_alpha_team0:${chosenImg.src}`;
              let cached = getCachedCanvas(tintCacheRef.current, tintKey);
              if (!cached) {
                cached = tintedAlphaSheet(chosenImg, '#ff6447');
                setCachedCanvas(tintCacheRef.current, tintKey, cached);
              }
              srcSheet = cached;
            }

            const drawSign = isStock ? -s.facing : s.facing;
            let drawnDeg = s.angleDeg;
            if (actorArt.rot === 'roam' && s.facing < 0) drawnDeg = -drawnDeg;
            else if (actorArt.rot === 'direction' && s.facing < 0) drawnDeg = 180 - drawnDeg;
            const baseRot =
              (stateImg === chosenImg && stSpec?.rotationDeg !== undefined
                ? stSpec.rotationDeg
                : actorArt.rotationDeg) || 0;
            drawnDeg += baseRot * s.facing;

            const dw = strip.cellW * scale;
            const dh = strip.cellH * scale;
            const sx = strip.orientation === 'horizontal' ? frame * strip.cellW : 0;
            const sy = strip.orientation === 'vertical' ? frame * strip.cellH : 0;
            const feetPlatform =
              cfg.origin === 'bottom' && !isStock
                ? actorStripFeetPlatform(chosenImg, strip)
                : null;
            const anchorShift = actorSpriteAnchorShift(
              cfg.origin,
              isStock,
              strip.cellH,
              dh,
              feetPlatform,
            );
            const effOx =
              stateImg === chosenImg && stSpec?.offsetX !== undefined
                ? stSpec.offsetX
                : actorArt.offsetX;
            const effOy =
              stateImg === chosenImg && stSpec?.offsetY !== undefined
                ? stSpec.offsetY
                : actorArt.offsetY;
            const oy =
              effOy +
              (cfg.origin === 'bottom' && !isStock ? -(dh * 0.5) : 0) +
              anchorShift;

            ctx.save();
            ctx.imageSmoothingEnabled = false;
            ctx.translate(s.x + effOx, s.y + oy);
            if (drawnDeg !== 0) ctx.rotate((drawnDeg * Math.PI) / 180);
            ctx.scale(drawSign, 1);
            ctx.drawImage(srcSheet, sx, sy, strip.cellW, strip.cellH, -dw / 2, -dh / 2, dw, dh);
            ctx.restore();
          } else {
            ctx.save();
            ctx.translate(s.x, s.y);
            ctx.fillStyle = cfg.teamColorMod ? '#ff6447' : '#38bdf8';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(0, 0, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(s.facing * 12, 0);
            ctx.stroke();
            ctx.restore();
          }
          if (actorHead && actorHead.layer !== 'back') drawHead();

          // Fired shots & predicted arcs from Actor Firing
          for (const sh of activeActorPlan.shots) {
            const age = aTick - sh.startTick;
            if (age < 0) continue;
            if (sh.kind === 'beam') {
              if (age <= sh.durationTicks) {
                const alpha = Math.max(0, 1 - age / sh.durationTicks);
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.strokeStyle = sh.beamColor ?? '#38bdf8';
                ctx.lineWidth = 5;
                ctx.beginPath();
                ctx.moveTo(sh.x0, sh.y0);
                ctx.lineTo(sh.endX, sh.endY);
                ctx.stroke();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.restore();
              }
            } else if (age <= sh.durationTicks) {
              if (showGuides) {
                ctx.save();
                ctx.strokeStyle = 'rgba(249, 115, 22, 0.25)';
                ctx.setLineDash([3, 3]);
                ctx.lineWidth = 1;
                ctx.beginPath();
                for (let k = 0; k <= sh.durationTicks; k += 2) {
                  const ax = sh.x0 + sh.vx * k;
                  const ay = sh.y0 + sh.vy * k + 0.5 * sh.gravity * k * (k + 1);
                  if (k === 0) ctx.moveTo(ax, ay);
                  else ctx.lineTo(ax, ay);
                }
                ctx.stroke();
                ctx.restore();
              }
              const px = sh.x0 + sh.vx * age;
              const py = sh.y0 + sh.vy * age + 0.5 * sh.gravity * age * (age + 1);
              ctx.save();
              ctx.fillStyle = sh.kind === 'mine' ? '#ef4444' : sh.kind === 'flame' ? '#f97316' : '#fbbf24';
              ctx.strokeStyle = '#1c1917';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.arc(px, py, 3.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            } else if (age < sh.durationTicks + 14) {
              const p = (age - sh.durationTicks) / 14;
              ctx.save();
              ctx.globalAlpha = 1 - p;
              ctx.fillStyle = '#fb923c';
              ctx.beginPath();
              ctx.arc(sh.endX, sh.endY, 6 + p * 18, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          }
        } else if (s.explodeAge >= 0) {
          if (expActive) {
            renderExplosionBurst(
              ctx,
              activeActorPlan.explodeX,
              activeActorPlan.explodeY,
              s.explodeAge,
              expCfg,
              fxAssets,
              tintCacheRef.current,
            );
          } else if (s.explodeAge < 28) {
            const p = s.explodeAge / 28;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = Math.max(0, 1 - p);
            ctx.fillStyle = '#fb923c';
            ctx.beginPath();
            ctx.arc(activeActorPlan.explodeX, activeActorPlan.explodeY, 12 + p * 44, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      };

      // ---------------------------------------------------------------------
      // ARCHETYPE A: BEAM
      // ---------------------------------------------------------------------
      if (activeBeamPlan) {
        const bf = shotTick >= 0 ? shotTick - 6 : -99;
        const isBuffering = bf >= 0 && bf < activeBeamPlan.firstWaitFrames;
        let lastFire = -1;
        let lastShotIdx = -1;
        for (let si = 0; si < activeBeamPlan.dispatchFrames.length; si += 1) {
          const df = activeBeamPlan.dispatchFrames[si];
          if (bf >= df) {
            lastFire = df;
            lastShotIdx = si;
          }
        }
        const isFiring = lastFire >= 0 && bf - lastFire < Math.max(6, activeBeamPlan.beam.growFrames + 6);
        const autoRole: HoldPoseRole = isBuffering ? 'buffer' : isFiring ? 'firing' : 'aim';
        shooterRole = posePreview === 'auto' ? autoRole : posePreview;
        shooterRoleFrame =
          posePreview !== 'auto'
            ? ambientTick
            : Math.max(0, isBuffering ? bf : bf - Math.max(0, lastFire));
        const beamJitterDeg =
          shooterRole === 'firing' && lastShotIdx >= 0
            ? beamShotJitterDeg(lastShotIdx, activeBeamPlan.pellets, activeBeamPlan.spreadDeg)
            : 0;
        muzzleDispatchAbs = activeBeamPlan.dispatchFrames.map((df) => 6 + df);

        const anyBeamActive =
          shotTick >= 0 &&
          activeBeamPlan.dispatchFrames.some(
            (df) => bf >= df && bf - df < activeBeamPlan.beam.growFrames + activeBeamPlan.beam.holdFrames,
          );
        for (const id of activeBeamPlan.hitTargetIds) {
          if (anyBeamActive) {
            targetStates.set(id, {
              hurting: true,
              hurtAge: Math.max(0, lastFire >= 0 ? (bf - lastFire) % 14 : 0),
              damageText: `-${activeBeamPlan.beam.damageMin}`,
              poisonDose: expActive ? expCfg.poisonPower : 0,
              tazed: expActive && expCfg.damageType === 'electric',
            });
          }
        }

        if (showGuides) renderBeamHurtGuide(ctx, activeBeamPlan, facing, cam.zoom);

        for (const w of liveTargets) {
          renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
        }

        renderShooterWorm(ctx, offRef.current, project, {
          aimDeg: effectiveAimDeg + beamJitterDeg,
          facing,
          role: shooterRole,
          roleFrame: shooterRoleFrame,
          ambientTick,
          shooter: liveShooter,

          images: actorImages,
        });

        renderUnifiedBeam(ctx, project, activeBeamPlan, {
          shotTick,
          ambientTick,
          aimDeg: effectiveAimDeg,
          facing,
          showWall,
          inspectBufferPose: posePreview === 'buffer',
          sheets: beamSheetsRef.current,
          pxSheets,
          tintCache: tintCacheRef.current,
          layout: stageLayout,
        });
      }
      // ---------------------------------------------------------------------
      // ARCHETYPE B: MELEE / SWING CLIP
      // ---------------------------------------------------------------------
      else if (isSwingStage) {
        const swingFrame = shotTick >= 0 ? Math.max(0, shotTick - 4) : 0;
        const hasMeleeHit = isMelee || !!project.melee?.enabled;
        const snap = evaluateMeleeSnapshot(project, effectiveAimDeg, facing, swingFrame, layoutRef.current);
        shooterRole = posePreview === 'auto' ? 'aim' : posePreview;
        shooterRoleFrame = swingFrame;
        swingPoseOverride = shotTick >= 0 || posePreview === 'firing' ? snap.swingPose : null;
        muzzleDispatchAbs = [4];

        if (hasMeleeHit && snap.knockbackAge >= 0 && snap.knockbackAge < 26) {
          const t = snap.knockbackAge / 26;
          const kx = facing * snap.knockbackPush * 3.2 * t;
          const ky = -Math.sin(t * Math.PI) * snap.knockbackLift * 3.2;
          const hitStrike = snap.strikes[0];
          for (const id of hitStrike?.hitTargetIds ?? []) {
            targetStates.set(id, {
              hurting: true,
              hurtAge: snap.knockbackAge,
              offsetX: kx,
              offsetY: ky,
              damageText: `-${hitStrike?.damage ?? 30}`,
              poisonDose: hitStrike?.poison ?? 0,
              tazed: hitStrike?.taze ?? false,
            });
          }
        }

        if (showGuides && hasMeleeHit) renderMeleeScanGuide(ctx, snap, cam.zoom);

        for (const w of liveTargets) {
          renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
        }

        renderShooterWorm(ctx, offRef.current, project, {
          aimDeg: effectiveAimDeg,
          facing,
          role: shooterRole,
          roleFrame: shooterRoleFrame,
          ambientTick,
          swingPoseOverride,
          shooter: liveShooter,

          images: actorImages,
        });
      }
      // ---------------------------------------------------------------------
      // ARCHETYPE C: AIRSTRIKE
      // ---------------------------------------------------------------------
      else if (airPlan) {
        const air = project.airstrike?.enabled
          ? project.airstrike
          : nativeAirstrikeConfig(project);
        const packPlane = project.packArt?.strike_plane;
        const stockPlane = stockSpritePreviewFor(
          recordField(
            project,
            'strike.plane',
            project.airstrike?.enabled ? project.airstrike.plane.stockSprite : 'airjetg',
          ),
        );
        const planeArt = packPlane ?? stockPlane;
        const airWithPackPlane = planeArt
          ? {
              ...air,
              plane: {
                ...air.plane,
                frames: planeArt.frames,
                fps: planeArt.fps,
                play: packPlane?.play ?? air.plane.play,
              },
            }
          : air;

        if (shotTick >= 0) {
          const auraActive = !!project.contactAura?.enabled && supportsContactAura(project);
          const auraCfg = auraActive ? mergeContactAuraConfig(project.contactAura) : null;
          for (let brIdx = 0; brIdx < airPlan.bombRounds.length; brIdx += 1) {
            const r = airPlan.bombRounds[brIdx];
            const lf = shotTick - r.dispatchFrame;
            if (lf >= 0 && lf < r.impactIdx && auraCfg && auraCfg.worms && auraCfg.target !== 'bit') {
              const cur = r.traj[Math.min(r.traj.length - 1, lf)];
              if (cur) {
                const backfill: { x: number; y: number }[] = [];
                for (let k = 0; k <= auraBeamGrow; k += 1) {
                  const p = r.traj[Math.max(0, Math.min(r.traj.length - 1, lf - k))];
                  backfill.push(p ?? cur);
                }
                for (const w of liveTargets) {
                  if (
                    Math.abs(w.x - cur.x) <= auraCfg.radius + 14 &&
                    Math.abs(w.y - cur.y) <= auraCfg.radius + 14
                  ) {
                    targetStates.set(w.id, {
                      hurting: true,
                      hurtAge: lf % 14,
                      damageText: auraCfg.damage > 0 ? `-${auraCfg.damage}` : undefined,
                      tazed: auraCfg.kind === 'taze',
                    });
                    pushAuraBeam(
                      `air:${brIdx}:${r.dispatchFrame}`,
                      `w:${w.id}`,
                      cur.x,
                      cur.y,
                      w.x,
                      w.y,
                      backfill,
                    );
                  }
                }
              }
            }
            if (lf >= r.impactIdx && lf < r.impactIdx + 24) {
              const imp = r.traj[r.impactIdx] ?? r.traj[r.traj.length - 1];
              for (const w of liveTargets) {
                if (Math.hypot(w.x - imp.x, w.y - imp.y) <= blastRadius + 24) {
                  targetStates.set(w.id, {
                    hurting: true,
                    hurtAge: lf - r.impactIdx,
                    damageText: `-${Math.round(Number(project.body.damage) || 45)}`,
                  });
                }
              }
            }
          }
        }

        for (const w of liveTargets) {
          renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
        }

        renderShooterWorm(ctx, offRef.current, project, {
          aimDeg: effectiveAimDeg,
          facing,
          role: posePreview === 'auto' ? 'aim' : posePreview,
          roleFrame: ambientTick,
          ambientTick,
          shooter: liveShooter,

          images: actorImages,
        });

        renderUnifiedAirstrike(ctx, airPlan, airWithPackPlane, {
          shotTick,
          planeImg:
            planeImgRef.current ?? packPlaneImgRef.current ?? stockPlaneImgRef.current,
          planePartImgs: planePartImgsRef.current,
          cursorX: cursorTarget.x,
          cursorY: cursorTarget.y,
          showGuides,
          pxSheets,
          tintCache: tintCacheRef.current,
        });

        // Plane-anchored Emitter (`anchor === 'plane'`)
        if (emitterCfg.enabled && emitterCfg.anchor === 'plane' && shotTick >= 0) {
          const steps = Math.min(airPlan.sim.frames.length - 1, shotTick);
          const f0 = airPlan.sim.frames[0];
          if (f0) {
            const pSim = stepEmitterToTick(
 emitterSimsRef.current,
 'plane',
 steps,
 emitterSig,
 () => createPxEmitterSim(
 emitterCfg,
 f0.x + (emitterCfg.posX ?? 0) * airPlan.sim.dir,
 f0.y + (emitterCfg.posY ?? 0),
 airPlan.sim.dir > 0 ? 0 : 180,
 3031,
 ),
 (sim, t) => {
 const ft = airPlan.sim.frames[t];
 const fPrev = airPlan.sim.frames[t - 1];
 stepPxEmitterSim(
 sim,
 emitterCfg,
 ft.x + (emitterCfg.posX ?? 0) * airPlan.sim.dir,
 ft.y + (emitterCfg.posY ?? 0),
 ft.hasPlane && fPrev.hasPlane ? ft.x - fPrev.x : 0,
 ft.hasPlane && fPrev.hasPlane ? ft.y - fPrev.y : 0,
 airPlan.sim.dir > 0 ? 0 : 180,
 true,
 ft.hasPlane && ft.fadeAlpha > 2,
 3031,
 );
 },
 );
 activeEmitterSimIds.add('plane');
renderEmitterState(ctx, pSim, emitterCfg, fxAssets, tintCacheRef.current);
          }
        }

        // Bombs + Chutes + Trails + Round Emitters + Stamps + Explosions
        if (shotTick >= 0) {
          for (let rIdx = 0; rIdx < airPlan.bombRounds.length; rIdx += 1) {
            const r = airPlan.bombRounds[rIdx];
            const lf = shotTick - r.dispatchFrame;
            if (lf < 0) continue;
            const imp = r.traj[r.impactIdx] ?? r.traj[r.traj.length - 1];
            if (project.terrainStamp?.enabled && lf >= r.impactIdx) {
              renderTerrainStampAt(
                ctx,
                imp.x,
                imp.y,
                imp.vx,
                imp.vy,
                project.terrainStamp,
                stampImgRef.current,
                showGuides,
                cam.zoom,
                liveTargets,
              );
            }
            if (ribbonOnMain && project.ribbonTrail) {
              renderRibbonTrail(
                ctx,
                r.traj,
                lf,
                r.impactIdx,
                project.ribbonTrail,
                fxAssets,
                tintCacheRef.current,
              );
            }
            if (project.missileSprite?.trail?.enabled) {
              renderFlightParticles(
                ctx,
                r.traj,
                lf,
                r.impactIdx,
                { ...DEFAULT_FLIGHT_TRAIL, ...project.missileSprite.trail },
                fxAssets,
              );
            }
            if (
              emitterCfg.enabled &&
              (emitterCfg.anchor === 'round' || (emitterCfg.anchor === 'plane' && emitterCfg.carry))
            ) {
              const p0 = r.traj[0];
              if (p0) {
                const rSim = stepEmitterToTick(
 emitterSimsRef.current,
 `bomb:${rIdx}`,
 lf,
 emitterSig,
 () =>
 createPxEmitterSim(
 emitterCfg,
 p0.x,
 p0.y,
 (Math.atan2(p0.vy, p0.vx) * 180) / Math.PI,
 4100 + rIdx * 97,
 ),
 (sim, t) => {
 const pt = r.traj[Math.min(r.traj.length - 1, t)];
 stepPxEmitterSim(
 sim,
 emitterCfg,
 pt.x,
 pt.y,
 pt.vx,
 pt.vy,
 (Math.atan2(pt.vy, pt.vx) * 180) / Math.PI,
 true,
 t <= r.impactIdx,
 4100 + rIdx * 97,
 );
 },
 );
 activeEmitterSimIds.add(`bomb:${rIdx}`);
renderEmitterState(ctx, rSim, emitterCfg, fxAssets, tintCacheRef.current);
              }
            }
            if (lf <= r.impactIdx) {
              const cur = r.traj[Math.min(r.traj.length - 1, lf)];
              const isAirstrikeMinePayload = project.airstrike?.enabled
                ? air.payload.kind === 'mine'
                : Number(recordField(project, 'strike.munition', -1)) === 0;
              if (r.chute) {
                ctx.save();
                ctx.translate(cur.x, cur.y);
                ctx.strokeStyle = '#e2e8f0';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.arc(0, -9, 6, Math.PI, 0);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(-5, -9);
                ctx.lineTo(0, -2);
                ctx.moveTo(5, -9);
                ctx.lineTo(0, -2);
                ctx.stroke();
                ctx.fillStyle = '#f59e0b';
                ctx.fillRect(-3.5, -3.5, 7, 7);
                ctx.restore();
              } else if (project.missileSprite?.enabled && !isAirstrikeMinePayload) {
                const strikeRecFuse = Number(recordField(project, 'missile.fuse', project.body?.fuse ? project.body?.fuse_time_ms : 0));
                const strikeCd = Number(recordField(project, 'missile.countdown', project.body?.countdown_ms ?? 0));
                const strikeFuseMs = Number.isFinite(strikeRecFuse) && strikeRecFuse > 0 ? strikeRecFuse : Number.isFinite(strikeCd) && strikeCd > 0 ? 3000 : 0;
                const pose = evaluateFlightSpritePose(r.traj, lf, project.missileSprite, project.missileSprite, false, strikeFuseMs);
                const img = missileImgRef.current ?? defaultHoldRef.current;
                if (img && img.complete && img.naturalWidth > 0) {
                  drawFlightSprite(ctx, img, pose, cur.x, cur.y);
                }
              } else if (isAirstrikeMinePayload) {
                const stockMine = stockSpritePreviewFor('mine');
                const stockMineImg = stockMineImgRef.current;
                if (stockMine && stockMineImg && stockMineImg.complete && stockMineImg.naturalWidth > 0) {
                  drawNativeStrip(ctx, stockMineImg, {
                    x: cur.x,
                    y: cur.y,
                    tick: lf,
                    frames: stockMine.frames,
                    fps: stockMine.fps,
                    animate: stockMine.frames > 1,
                  });
                } else {
                  ctx.save();
                  ctx.translate(cur.x, cur.y);
                  ctx.fillStyle = '#64748b';
                  ctx.beginPath();
                  ctx.arc(0, 0, 5, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.fillStyle = '#ef4444';
                  ctx.beginPath();
                  ctx.arc(0, -2, 1.8, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.restore();
                }
              } else {
                const mImg = packMissileImgRef.current;
                const primaryAnim = Number(recordField(project, 'missile.animation', 0));
                const stockBody = stockSpritePreviewFor(
                  recordField(project, 'missile.sprite', project.body.sprite),
                );
                const stockBodyImg = stockMainImgRef.current;
                if (mImg && mImg.complete && mImg.naturalWidth > 0) {
                  drawPackArtProjectile(ctx, mImg, {
                    x: cur.x,
                    y: cur.y,
                    vx: cur.vx,
                    vy: cur.vy,
                    tick: lf,
                    traj: r.traj,
                    asset: project.packArt?.strike_sprite,
                    recordAnimation: primaryAnim,
                    columns: 8,
                  });
                } else if (
                  stockBody &&
                  stockBodyImg &&
                  stockBodyImg.complete &&
                  stockBodyImg.naturalWidth > 0
                ) {
                  drawPackArtProjectile(ctx, stockBodyImg, {
                    x: cur.x,
                    y: cur.y,
                    vx: cur.vx,
                    vy: cur.vy,
                    tick: lf,
                    traj: r.traj,
                    frames: stockBody.frames,
                    fps: stockBody.fps,
                    recordAnimation: primaryAnim,
                    columns: 1,
                  });
                } else {
                  const recRot = evaluateRecordAnimation(r.traj, lf, primaryAnim).rot - Math.PI / 2;
                  ctx.save();
                  ctx.translate(cur.x, cur.y);
                  ctx.rotate(recRot);
                  ctx.fillStyle = '#f8fafc';
                  ctx.beginPath();
                  ctx.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.fillStyle = '#fbbf24';
                  ctx.fillRect(-8, -2, 3.5, 4);
                  ctx.restore();
                }
                if (project.contactAura?.enabled && supportsContactAura(project)) {
                  const auraCfg = mergeContactAuraConfig(project.contactAura);
                  if (auraCfg.target !== 'bit') {
                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(cur.x, cur.y, auraCfg.radius + 6, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
                    ctx.fill();
                    ctx.setLineDash([4, 3]);
                    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
                    ctx.lineWidth = 1.2 / cam.zoom;
                    ctx.stroke();
                    ctx.restore();
                  }
                }
              }
            } else {
              const bAge = lf - r.impactIdx;
              if (expOnMain) {
                renderExplosionBurst(
                  ctx,
                  imp.x,
                  imp.y,
                  bAge,
                  expCfg,
                  fxAssets,
                  tintCacheRef.current,
                  1337 + rIdx * 7919,
                );
              } else if (bAge < 28) {
                const p = bAge / 28;
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = Math.max(0, 1 - p);
                ctx.fillStyle = '#f59e0b';
                ctx.beginPath();
                ctx.arc(imp.x, imp.y, 10 + p * 34, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }

              // Airstrike Cluster Bits & Homing Bits (`r.clusterBits`)
              if (r.clusterBits && r.clusterBits.length > 0) {
                const msCfg = project.missileSprite;
                const behaviorArt = project.behaviorArt ?? {};
                const bitFlight = project.bitFlight ?? DEFAULT_ROLE_ART;
                const homingBitRole =
                  behaviorArt.homing_bit ??
                  (msCfg?.enabled && bitFlight.mode !== 'native'
                    ? { ...DEFAULT_ROLE_ART, mode: 'inherit' as const }
                    : DEFAULT_ROLE_ART);
                for (let bIdx = 0; bIdx < r.clusterBits.length; bIdx += 1) {
                  const bit = r.clusterBits[bIdx];
                  const blf = shotTick - bit.dispatchFrame;
                  if (blf < 0) continue;
                  const bImp = bit.traj[bit.impactIdx] ?? bit.traj[bit.traj.length - 1];
                  const bitCur = bit.traj[Math.min(bit.traj.length - 1, blf)];

                  const bitTrailCfg =
                    bitCur?.homingActive && homingBitRole.mode === 'builder' && homingBitRole.trail?.enabled
                      ? { cfg: homingBitRole.trail, sheet: homingBitTrailSheetRef.current }
                      : bitFlight.mode === 'builder' && bitFlight.trail?.enabled
                        ? { cfg: bitFlight.trail, sheet: bitTrailSheetRef.current }
                        : null;
                  if (bitTrailCfg) {
                    renderFlightParticles(
                      ctx,
                      bit.traj,
                      blf,
                      bit.impactIdx,
                      { ...DEFAULT_FLIGHT_TRAIL, ...bitTrailCfg.cfg },
                      { ...fxAssets, flightTrailSheet: bitTrailCfg.sheet },
                    );
                  }
                  {
                    const hidesNativeBitTrail =
                      primaryBuilderOn(project) &&
                      bitFlight.mode !== 'native' &&
                      !!bitFlight.trail?.enabled &&
                      (bitFlight.trail.hideNativeTrail ?? true);
                    const hidesNativeBitHomingTrail =
                      primaryBuilderOn(project) &&
                      homingBitRole.mode === 'builder' &&
                      !!homingBitRole.trail?.enabled &&
                      (homingBitRole.trail.hideNativeTrail ?? true);
                    const stockBitHomingMeta = bitCur?.homingActive
                      ? stockSpritePreviewFor(
                          recordField(
                            project,
                            'clusters.bit.homing.trail.sprite',
                            project.body.clustlet?.homing_trail_sprite ?? '',
                          ),
                        )
                      : null;
                    const stockBitTrailMeta = stockSpritePreviewFor(
                      recordField(project, 'clusters.bit.trail.sprite', project.body.clustlet?.trail ?? ''),
                    );
                    const nativeBitTrail =
                      (bitCur?.homingActive && !hidesNativeBitHomingTrail
                        ? nativeRecordTrail(
                            project,
                            'clusters.bit.homing.trail',
                            project.packArt?.cluster_homing_trail ?? project.packArt?.cluster_trail,
                            stockBitHomingMeta,
                          )
                        : null) ??
                      (hidesNativeBitTrail
                        ? null
                        : nativeRecordTrail(
                            project,
                            'clusters.bit.trail',
                            project.packArt?.cluster_trail,
                            stockBitTrailMeta,
                          ));
                    if (nativeBitTrail) {
                      const trailImg =
                        (bitCur?.homingActive
                          ? packClusterHomingTrailRef.current ?? stockClusterHomingTrailRef.current
                          : null) ??
                        packClusterTrailRef.current ??
                        stockClusterTrailRef.current;
                      renderNativeTrailParticles(
                        ctx,
                        bit.traj,
                        blf,
                        bit.impactIdx,
                        nativeBitTrail,
                        trailImg,
                      );
                    }
                  }
                  if (ribbonOnBits && project.ribbonTrail) {
                    renderRibbonTrail(
                      ctx,
                      bit.traj,
                      blf,
                      bit.impactIdx,
                      {
                        ...project.ribbonTrail,
                        coreWidth: Math.max(2, project.ribbonTrail.coreWidth * 0.7),
                        glowWidth: Math.max(0, project.ribbonTrail.glowWidth * 0.7),
                      },
                      fxAssets,
                      tintCacheRef.current,
                    );
                  }
                  if (blf <= bit.impactIdx) {
                    const baseGlobal = {
                      size: msCfg?.size ?? 1,
                      angle: msCfg?.angle ?? 0,
                      offsetX: msCfg?.offsetX ?? 0,
                      offsetY: msCfg?.offsetY ?? 0,
                      roamTilt: msCfg?.roamTilt,
                    };
                    const drawBitWithRole = (
                      rCfg: Parameters<typeof evaluateFlightSpritePose>[2],
                      img: HTMLImageElement | null,
                    ) => {
                      const bitFuseMs = Math.max(0, Number(recordField(project, 'clusters.bit.fuse', project.body?.clustlet?.fuse ?? 0)) || 0);
                      const pose = evaluateFlightSpritePose(bit.traj, blf, rCfg, baseGlobal, false, bitFuseMs);
                      const finalImg =
                        img && img.complete && img.naturalWidth > 0 ? img : defaultHoldRef.current;
                      if (finalImg && finalImg.complete && finalImg.naturalWidth > 0) {
                        drawFlightSprite(ctx, finalImg, pose, bitCur.x, bitCur.y);
                      }
                    };
                    if (bitCur?.homingActive && homingBitRole.mode === 'builder') {
                      if (swapTriggeredAt(homingBitRole.swap, blf, bit.impactIdx, true) && homingBitRole.swap) {
                        drawBitWithRole(homingBitRole.swap, homingBitSwapImgRef.current);
                      } else {
                        drawBitWithRole(homingBitRole, homingBitImgRef.current);
                      }
                    } else if (bitFlight.mode === 'builder') {
                      if (swapTriggeredAt(bitFlight.swap, blf, bit.impactIdx, true) && bitFlight.swap) {
                        drawBitWithRole(bitFlight.swap, bitSwapImgRef.current);
                      } else {
                        drawBitWithRole(bitFlight, bitImgRef.current);
                      }
                    } else if (bitFlight.mode === 'inherit' && msCfg?.enabled) {
                      if (swapTriggeredAt(bitFlight.swap, blf, bit.impactIdx, true) && bitFlight.swap) {
                        drawBitWithRole(bitFlight.swap, bitSwapImgRef.current);
                      } else if (swapTriggeredAt(msCfg.swap, blf, bit.impactIdx, true) && msCfg.swap) {
                        drawBitWithRole(msCfg.swap, swapImgRef.current);
                      } else {
                        drawBitWithRole(msCfg, missileImgRef.current);
                      }
                    } else {
                      const bitAnim = Number(
                        recordField(
                          project,
                          'clusters.bit.animation',
                          project.body?.clustlet?.animation ??
                            project.donorBaseline?.body?.clustlet?.animation ??
                            0,
                        ),
                      );
                      const bitHomingAnim = Number(
                        recordField(
                          project,
                          'clusters.bit.homing.animation',
                          project.body?.clustlet?.homing_animation ??
                            project.donorBaseline?.body?.clustlet?.homing_animation ??
                            bitAnim,
                        ),
                      );
                      const homingBitActive = !!bitCur?.homingActive;
                      const bitImage = homingBitActive
                        ? (packClusterHomingImgRef.current ?? packClusterImgRef.current)
                        : packClusterImgRef.current;
                      const bitAsset = homingBitActive
                        ? (project.packArt?.cluster_homing_sprite ?? project.packArt?.cluster_sprite)
                        : project.packArt?.cluster_sprite;
                      const homingBitSpriteRaw = recordField(
                        project,
                        'clusters.bit.homing.sprite',
                        project.body.clustlet.homing_sprite ?? 0,
                      );
                      const normalBitSpriteRaw = recordField(
                        project,
                        'clusters.bit.sprite',
                        project.body.clustlet.sprite,
                      );
                      const stockHomingBit =
                        homingBitActive && homingBitSpriteRaw
                          ? stockSpritePreviewFor(homingBitSpriteRaw)
                          : null;
                      const stockBit = stockHomingBit ?? stockSpritePreviewFor(normalBitSpriteRaw);
                      const stockBitImg =
                        stockHomingBit && stockClusterHomingImgRef.current
                          ? stockClusterHomingImgRef.current
                          : stockClusterImgRef.current;
                      if (bitImage?.complete && bitImage.naturalWidth > 0) {
                        drawPackArtProjectile(ctx, bitImage, {
                          x: bitCur.x,
                          y: bitCur.y,
                          vx: bitCur.vx,
                          vy: bitCur.vy,
                          tick: blf,
                          traj: bit.traj,
                          asset: bitAsset,
                          recordAnimation: homingBitActive ? bitHomingAnim : bitAnim,
                          columns: 1,
                        });
                      } else if (
                        stockBit &&
                        stockBitImg &&
                        stockBitImg.complete &&
                        stockBitImg.naturalWidth > 0
                      ) {
                        drawPackArtProjectile(ctx, stockBitImg, {
                          x: bitCur.x,
                          y: bitCur.y,
                          vx: bitCur.vx,
                          vy: bitCur.vy,
                          tick: blf,
                          traj: bit.traj,
                          frames: stockBit.frames,
                          fps: stockBit.fps,
                          recordAnimation: homingBitActive ? bitHomingAnim : bitAnim,
                          columns: 1,
                        });
                      } else {
                        const recRot =
                          evaluateRecordAnimation(
                            bit.traj,
                            blf,
                            homingBitActive ? bitHomingAnim : bitAnim,
                          ).rot -
                          Math.PI / 2;
                        ctx.save();
                        ctx.translate(bitCur.x, bitCur.y);
                        ctx.rotate(recRot);
                        ctx.fillStyle = bitCur?.homingActive ? '#38bdf8' : '#fde047';
                        ctx.beginPath();
                        ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.fillStyle = '#0c0a09';
                        ctx.fillRect(0.8, -1, 2.8, 2);
                        ctx.restore();
                      }
                    }
                  } else {
                    const bitBlastAge = blf - bit.impactIdx;
                    if (expOnBits) {
                      renderExplosionBurst(
                        ctx,
                        bImp.x,
                        bImp.y,
                        bitBlastAge,
                        expCfg,
                        fxAssets,
                        tintCacheRef.current,
                        2700 + rIdx * 131 + bIdx * 41,
                      );
                    } else if (bitBlastAge < 20) {
                      const p = bitBlastAge / 20;
                      ctx.save();
                      ctx.globalCompositeOperation = 'lighter';
                      ctx.globalAlpha = Math.max(0, 1 - p);
                      ctx.fillStyle = bitCur?.homingActive ? '#38bdf8' : '#fbbf24';
                      ctx.beginPath();
                      ctx.arc(bImp.x, bImp.y, 4 + p * 18, 0, Math.PI * 2);
                      ctx.fill();
                      ctx.restore();
                    }
                  }
                }
              }
            }
          }
        }
      }
      // ---------------------------------------------------------------------
      // ARCHETYPE D: TELEPORT / DROP / FLAME / ARMAGEDDON / HITSCAN / PROJECTILE
      // ---------------------------------------------------------------------
      else {

        if (isTeleport) {
          for (const w of liveTargets) {
            renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
          }
          renderShooterWorm(ctx, offRef.current, project, {
            aimDeg: effectiveAimDeg,
            facing,
            role: posePreview === 'auto' ? 'aim' : posePreview,
            roleFrame: ambientTick,
            ambientTick,
            shooter: liveShooter,

            images: actorImages,
          });
          // Ghost destination reticle
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.6 / cam.zoom;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(cursorTarget.x, cursorTarget.y, 18, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
          ctx.fill();
          ctx.restore();
        } else if (isDrop) {
          // A thrown mine never detonates at the worm's feet: its round flies to
          // the landing point and its blast (and damage tag) belong there.
          const mineThrown = !!throwCfg;
          const mx = mineThrown && mineFlight ? mineFlight.landedX : liveShooter.x + facing * 18;
          const my = mineThrown && mineFlight ? mineFlight.landedY : GROUND_Y - 5;
          const isDyn = !!project.body?.fuse;
          const triggerAt = isDyn ? 55 : 42;
          const blastAge = shotTick >= triggerAt ? shotTick - triggerAt : -1;

          if (isActorBase) {
            applyActorTargetHits();
          } else if (!mineThrown && blastAge >= 0 && blastAge < 28) {
            targetStates.set(1, {
              hurting: true,
              hurtAge: blastAge,
              damageText: `-${Math.round(Number(project.body?.damage) || (isDyn ? 75 : 45))}`,
              poisonDose: expActive ? expCfg.poisonPower : 0,
            });
          }

          for (const w of liveTargets) {
            renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
          }
          renderShooterWorm(ctx, offRef.current, project, {
            aimDeg: effectiveAimDeg,
            facing,
            role: posePreview === 'auto' ? (isActorBase && shotTick >= 6 && shotTick < 14 ? 'firing' : 'aim') : posePreview,
            roleFrame: isActorBase && shotTick >= 6 ? shotTick - 6 : ambientTick,
            ambientTick,
            shooter: liveShooter,

            images: actorImages,
          });

          if (isActorBase) {
            drawActorPreview();
          } else if (mineThrown) drawThrownMineArc();
          if (blastAge < 0 && !mineThrown && !isActorBase) {
            if (emitterCfg.enabled && emitterCfg.anchor === 'round') {
              const mSim = stepEmitterToTick(
 emitterSimsRef.current,
 'mine:0',
 shotTick,
 emitterSig,
 () => createPxEmitterSim(emitterCfg, mx, my, facing > 0 ? 0 : 180, 5113),
 (sim) => {
 stepPxEmitterSim(sim, emitterCfg, mx, my, 0, 0, facing > 0 ? 0 : 180, false, true, 5113);
 },
 );
 activeEmitterSimIds.add('mine:0');
 renderEmitterState(ctx, mSim, emitterCfg, fxAssets, tintCacheRef.current);
            }
            const dropCfg = project.missileSprite;
            const swDrop = dropCfg?.swap;
            const swDropReady =
              shotTick >= 0 &&
              swapTriggeredAt(swDrop, shotTick, triggerAt, isDyn) &&
              !!swapImgRef.current &&
              swapImgRef.current.complete &&
              swapImgRef.current.naturalWidth > 0;
            const customDropImg = swDropReady ? swapImgRef.current : missileImgRef.current;
            const activeDropRole = swDropReady && swDrop ? swDrop : dropCfg;
            // Placed mines are MineEntities too, so they use the mine sheet
            // rather than whatever the weapon fires.
            const stockDrop = stockSpritePreviewFor('mine');
            const stockDropImg = stockMineImgRef.current;
            if (
              dropCfg?.enabled &&
              dropCfg.mode === 'custom' &&
              activeDropRole &&
              customDropImg &&
              customDropImg.complete &&
              customDropImg.naturalWidth > 0
            ) {
              // A timed fuse or mine at rest uses the builder's stationary pose
              // (no spin from dummy velocity) and keeps cycling sheet frames.
              const dropTick = Math.max(0, Math.floor(shotTick));
              const dropFuseMs = (() => {
                const recFuse = Number(recordField(project, 'missile.fuse', project.body?.fuse ? project.body?.fuse_time_ms : 0));
                if (Number.isFinite(recFuse) && recFuse > 0) return recFuse;
                const cd = Number(recordField(project, 'missile.countdown', project.body?.countdown_ms ?? 0));
                return Number.isFinite(cd) && cd > 0 ? 3000 : 0;
              })();
              const pose = evaluateStationaryFlightSpritePose(
                dropTick,
                facing,
                activeDropRole,
                {
                  size: dropCfg.size ?? 1,
                  angle: dropCfg.angle ?? 0,
                  offsetX: dropCfg.offsetX ?? 0,
                  offsetY: dropCfg.offsetY ?? 0,
                  roamTilt: dropCfg.roamTilt,
                },
                dropFuseMs,
              );
              drawFlightSprite(ctx, customDropImg, pose, mx, my);
            } else if (stockDrop && stockDropImg && stockDropImg.complete && stockDropImg.naturalWidth > 0) {
              drawNativeStrip(ctx, stockDropImg, {
                x: mx,
                y: my,
                tick: shotTick,
                frames: stockDrop.frames,
                fps: stockDrop.fps,
                animate: isDyn && stockDrop.frames > 1,
                facing,
              });
            } else {
              ctx.save();
              ctx.fillStyle = isDyn ? '#ef4444' : '#94a3b8';
              ctx.beginPath();
              ctx.arc(mx, my, isDyn ? 6 : 7, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
            if (!isDyn) {
              ctx.save();
              ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.arc(mx, my, Math.max(20, project.body?.proximity || 40), 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
              if (project.contactAura?.enabled && supportsContactAura(project)) {
                const auraCfg = mergeContactAuraConfig(project.contactAura);
                ctx.save();
                ctx.beginPath();
                ctx.arc(mx, my, auraCfg.radius + 6, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
                ctx.fill();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
                ctx.lineWidth = 1.2 / cam.zoom;
                ctx.stroke();
                ctx.restore();
              }
            }
          } else if (isActorBase || mineThrown) {
            // Actor and thrown mine handle their own detonation and blast.
          } else if (expActive) {
            renderExplosionBurst(ctx, mx, my, blastAge, expCfg, fxAssets, tintCacheRef.current);
          } else if (blastAge < 28) {
            const p = blastAge / 28;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = Math.max(0, 1 - p);
            ctx.fillStyle = '#fb923c';
            ctx.beginPath();
            ctx.arc(mx, my, 12 + p * 44, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        } else if (isFlame) {
          if (shotTick >= 10) {
            targetStates.set(1, {
              hurting: true,
              hurtAge: (shotTick - 10) % 14,
              damageText: `-${Math.round(Number(project.body?.damage ?? 6))}`,
            });
          }
          for (const w of liveTargets) {
            renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
          }
          renderShooterWorm(ctx, offRef.current, project, {
            aimDeg: effectiveAimDeg,
            facing,
            role: posePreview === 'auto' ? (shotTick >= 0 && shotTick < 44 ? 'firing' : 'aim') : posePreview,
            roleFrame: shotTick,
            ambientTick,
            shooter: liveShooter,

            images: actorImages,
          });
          if (shotTick >= 0) {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            for (const pf of flamePuffs) {
              const age = shotTick - pf.spawnFrame;
              if (age < 0 || age > 28) continue;
              const u = age / 28;
              const px = pf.x0 + pf.vx * age;
              const py = pf.y0 + pf.vy * age + 0.12 * age * age;
              ctx.globalAlpha = Math.max(0, 1 - u);
              ctx.fillStyle = u < 0.35 ? '#fde047' : u < 0.7 ? '#fb923c' : '#ef4444';
              ctx.beginPath();
              ctx.arc(px, py, 5 + u * 8, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
        } else if (isSpecialTool) {
          const specialSubtype = Number(project.specialSubtype ?? 1);
          const damagingSpecial =
            specialSubtype === 1 || specialSubtype === 2 || specialSubtype === 8;
          const canHit = damagingSpecial && shotTick >= 8 && shotTick <= 30;
          if (canHit) {
            const damageField =
              specialSubtype === 1
                ? 'fire_punch.damage'
                : specialSubtype === 2
                  ? 'baseball_bat.damage'
                  : 'drill.damage';
            const hitDamage = Math.round(
              Number(recordField(project, damageField, project.body?.damage ?? 30)),
            );
            targetStates.set(1, {
              hurting: true,
              hurtAge: (shotTick - 8) % 14,
              ...(hitDamage > 0 ? { damageText: `-${hitDamage}` } : {}),
            });
          }
          for (const w of liveTargets) {
            renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
          }
          renderShooterWorm(ctx, offRef.current, project, {
            aimDeg: effectiveAimDeg,
            facing,
            role:
              posePreview === 'auto'
                ? shotTick >= 0 && shotTick < 38
                  ? 'firing'
                  : 'aim'
                : posePreview,
            roleFrame: shotTick,
            ambientTick,
            shooter: liveShooter,

            images: actorImages,
          });
          if (shotTick >= 0) {
            renderSpecialToolPreview(
              ctx,
              project,
              shotTick,
              effectiveAimDeg,
              facing,
              liveShooter.x,
              liveShooter.y - 8,
            );
          }
        } else if (isArmageddon) {
          for (const w of liveTargets) {
            const hit = shotTick >= 40 && shotTick <= 70;
            if (hit) {
              targetStates.set(w.id, {
                hurting: true,
                hurtAge: (shotTick - 40) % 14,
                damageText: `-${Math.round(Number(project.body.damage) || 45)}`,
              });
            }
            renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
          }
          renderShooterWorm(ctx, offRef.current, project, {
            aimDeg: effectiveAimDeg,
            facing,
            role: posePreview === 'auto' ? 'aim' : posePreview,
            roleFrame: ambientTick,
            ambientTick,
            shooter: liveShooter,

            images: actorImages,
          });
          if (project.armageddon?.enabled) {
            const cx = WORLD_W * 0.5;
            const cy = 6;
            const r = 110;
            const lo = ((project.armageddon.angleFromDeg ?? -45) * Math.PI) / 180;
            const hi = ((project.armageddon.angleToDeg ?? 45) * Math.PI) / 180;
            ctx.save();
            ctx.fillStyle = 'rgba(249, 115, 22, 0.11)';
            ctx.strokeStyle = 'rgba(249, 115, 22, 0.42)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + Math.sin(lo) * r, cy + Math.cos(lo) * r);
            ctx.arc(cx, cy, r, Math.PI / 2 - lo, Math.PI / 2 - hi, true);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
          if (shotTick >= 0) {
            const stockMeteor = stockSpritePreviewFor(
              recordField(project, 'armageddon.meteor.sprite', 'meteor'),
            );
            const stockMeteorImg = stockMeteorImgRef.current;
            const meteorAnim = Number(recordField(project, 'armageddon.meteor.animation', 1));
            for (const m of meteors) {
              const age = shotTick - m.spawnFrame;
              if (age < 0) continue;

              if (m.kind === 'beam' && m.beamPlan) {
                if (age >= m.beamPlan.totalFrames) continue;
                renderUnifiedBeam(ctx, m.beamWeapon ?? project, m.beamPlan, {
                  shotTick: age,
                  ambientTick,
                  aimDeg: 0,
                  facing: (m.dx ?? 0) < 0 ? -1 : 1,
                  showWall,
                  inspectBufferPose: false,
                  sheets: beamSheetsRef.current,
                  pxSheets,
                  tintCache: tintCacheRef.current,
                  layout: stageLayout,
                  detached: true,
                });
                continue;
              }

              if (m.points && m.points.length > 0) {
                const impF = m.impactFrame ?? m.points.length;
                if (age < impF) {
                  const pt = m.points[Math.min(age, m.points.length - 1)];
                  const mx = pt.x;
                  const my = pt.y;
                  if (m.kind === 'mine') {
                    ctx.save();
                    ctx.fillStyle = '#3f3f46';
                    ctx.strokeStyle = '#f59e0b';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(mx, my, 6, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                    ctx.fillStyle = (Math.floor(age / 4) % 2 === 0) ? '#ef4444' : '#7f1d1d';
                    ctx.beginPath();
                    ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                  } else if (
                    m.slotIndex === 0 &&
                    stockMeteor &&
                    stockMeteorImg &&
                    stockMeteorImg.complete &&
                    stockMeteorImg.naturalWidth > 0
                  ) {
                    drawPackArtProjectile(ctx, stockMeteorImg, {
                      x: mx,
                      y: my,
                      vx: pt.vx,
                      vy: pt.vy,
                      tick: age,
                      traj: [{ vx: pt.vx, vy: pt.vy }],
                      frames: stockMeteor.frames,
                      fps: stockMeteor.fps,
                      recordAnimation: meteorAnim,
                      columns: 1,
                    });
                  } else {
                    ctx.save();
                    ctx.globalCompositeOperation = 'lighter';
                    ctx.strokeStyle = m.color || '#fb923c';
                    ctx.lineWidth = 4;
                    ctx.beginPath();
                    ctx.moveTo(mx - pt.vx * 2.5, my - pt.vy * 2.5);
                    ctx.lineTo(mx, my);
                    ctx.stroke();
                    ctx.fillStyle = '#fef08a';
                    ctx.beginPath();
                    ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                  }
                } else {
                  const bAge = age - impF;
                  const bx = m.impactX ?? m.points[m.points.length - 1].x;
                  const by = m.impactY;
                  if (expOnMain && m.slotIndex === 0) {
                    if (bAge >= 0 && bAge < 28) {
                      renderExplosionBurst(ctx, bx, by, bAge, expCfg, fxAssets, tintCacheRef.current);
                    }
                  } else if (bAge >= 0 && bAge < 24) {
                    const p = bAge / 24;
                    ctx.save();
                    ctx.globalCompositeOperation = 'lighter';
                    ctx.globalAlpha = Math.max(0, 1 - p);
                    const g = ctx.createRadialGradient(bx, by, 3, bx, by, 10 + p * 34);
                    g.addColorStop(0, '#ffffff');
                    g.addColorStop(0.45, m.color || '#f59e0b');
                    g.addColorStop(1, 'rgba(0,0,0,0)');
                    ctx.fillStyle = g;
                    ctx.beginPath();
                    ctx.arc(bx, by, 10 + p * 34, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                  }
                }
                continue;
              }

              const mx = m.x0 + m.vx * age;
              const my = m.y0 + m.vy * age;
              if (my < m.impactY) {
                if (
                  stockMeteor &&
                  stockMeteorImg &&
                  stockMeteorImg.complete &&
                  stockMeteorImg.naturalWidth > 0
                ) {
                  drawPackArtProjectile(ctx, stockMeteorImg, {
                    x: mx,
                    y: my,
                    vx: m.vx,
                    vy: m.vy,
                    tick: age,
                    traj: [{ vx: m.vx, vy: m.vy }],
                    frames: stockMeteor.frames,
                    fps: stockMeteor.fps,
                    recordAnimation: meteorAnim,
                    columns: 1,
                  });
                } else {
                  ctx.save();
                  ctx.globalCompositeOperation = 'lighter';
                  ctx.strokeStyle = '#fb923c';
                  ctx.lineWidth = 4;
                  ctx.beginPath();
                  ctx.moveTo(mx - m.vx * 3, my - m.vy * 3);
                  ctx.lineTo(mx, my);
                  ctx.stroke();
                  ctx.fillStyle = '#fde047';
                  ctx.beginPath();
                  ctx.arc(mx, my, 6, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.restore();
                }
              } else {
                const bAge = Math.round((my - m.impactY) / m.vy);
                if (expOnMain) {
                  if (bAge >= 0 && bAge < 28) {
                    renderExplosionBurst(
                      ctx,
                      mx,
                      m.impactY,
                      bAge,
                      expCfg,
                      fxAssets,
                      tintCacheRef.current,
                    );
                  }
                } else if (bAge >= 0 && bAge < 24) {
                  const p = bAge / 24;
                  ctx.save();
                  ctx.globalCompositeOperation = 'lighter';
                  ctx.globalAlpha = Math.max(0, 1 - p);
                  const g = ctx.createRadialGradient(mx, m.impactY, 3, mx, m.impactY, 10 + p * 34);
                  g.addColorStop(0, '#ffffff');
                  g.addColorStop(0.45, '#f59e0b');
                  g.addColorStop(1, 'rgba(0,0,0,0)');
                  ctx.fillStyle = g;
                  ctx.beginPath();
                  ctx.arc(mx, m.impactY, 10 + p * 34, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.restore();
                }
              }
            }
          }
        } else if (isHitscan && !seqCfg) {
          if (isActorBase) {
            applyActorTargetHits();
          } else if (shotTick >= 0 && !isThrownMine) {
            for (const ray of hitscanRays) {
              const age = ff - ray.dispatchFrame;
              if (age >= 0 && age < 14 && ray.hitWormId) {
                targetStates.set(ray.hitWormId, {
                  hurting: true,
                  hurtAge: age,
                  damageText: `-${Math.round(Number(recordField(project, 'gun.damage', 15)))}`,
                });
              }
            }
          }
          for (const w of liveTargets) {
            renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
          }
          const lastGun = hitscanRays.reduce(
            (acc, r) => (ff >= r.dispatchFrame ? Math.max(acc, r.dispatchFrame) : acc),
            -1,
          );
          const gunAge = lastGun >= 0 ? ff - lastGun : -1;
          muzzleDispatchAbs = hitscanRays.map((r) => 6 + r.dispatchFrame);
          shooterRole =
            posePreview === 'auto'
              ? gunAge >= 0 && gunAge < 6
                ? 'firing'
                : 'aim'
              : posePreview;
          renderShooterWorm(ctx, offRef.current, project, {
            aimDeg: effectiveAimDeg,
            facing,
            role: shooterRole,
            roleFrame: Math.max(0, gunAge),
            ambientTick,
            shooter: liveShooter,

            images: actorImages,
          });
          if (shotTick >= 0) {
            if (isActorBase) {
              drawActorPreview();
            } else if (throwCfg) {
              drawThrownMineArc();
            } else {
              ctx.save();
              ctx.globalCompositeOperation = 'lighter';
              for (const ray of hitscanRays) {
                const age = ff - ray.dispatchFrame;
                if (age < 0 || age > 8) continue;
                ctx.globalAlpha = Math.max(0, 1 - age / 8);
                ctx.strokeStyle = '#fde047';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(ray.x0, ray.y0);
                ctx.lineTo(ray.x1, ray.y1);
                ctx.stroke();
                // Native bullets leave a small impact spark at the end of the
                // trace: warm on terrain, red on a worm.
                const impactP = Math.max(0, 1 - age / 8);
                ctx.globalAlpha = impactP;
                ctx.fillStyle = ray.hitWormId ? '#fca5a5' : '#fff7cc';
                ctx.beginPath();
                ctx.arc(ray.x1, ray.y1, 1.5 + impactP * 2.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = ctx.fillStyle;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(ray.x1 - 4 * impactP, ray.y1);
                ctx.lineTo(ray.x1 + 4 * impactP, ray.y1);
                ctx.moveTo(ray.x1, ray.y1 - 4 * impactP);
                ctx.lineTo(ray.x1, ray.y1 + 4 * impactP);
                ctx.stroke();
              }
              ctx.restore();
            }
          }
        } else if (activeProjPlan) {
          // Projectile / Fire Sequential / Stamp
          const { guide, rounds, firstWaitFrames, dispatchFrames } = activeProjPlan;
          const stampEnabled = !!project.terrainStamp?.enabled;
          const stampPierce = stampEnabled && !!project.terrainStamp?.impact?.enabled;
          const auraCfg =
            project.contactAura?.enabled && supportsContactAura(project)
              ? mergeContactAuraConfig(project.contactAura)
              : null;

          const drawAuraEnvelope = (ax: number, ay: number) => {
            if (!auraCfg) return;
            ctx.save();
            ctx.beginPath();
            ctx.arc(ax, ay, auraCfg.radius + 6, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
            ctx.fill();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
            ctx.lineWidth = 1.2 / cam.zoom;
            ctx.stroke();
            ctx.restore();
          };

          // A thrown-mine or actor weapon draws its own path, so skip the bullet guide.
          if (showGuides && !isThrownMine && !isActorBase) {
            renderProjectileGuide(ctx, guide.traj, guide.impactIdx, blastRadius, stampEnabled, cam.zoom);
          }

          // Terrain stamps for landed rounds
          if (shotTick >= 0 && stampEnabled && !isThrownMine && !isActorBase) {
            for (const r of rounds) {
              const lf = ff - r.dispatchFrame;
              if (lf < r.impactIdx) continue;
              if (!stampPierce || r.impactSurface !== 'worm') {
                const imp = r.traj[r.impactIdx] ?? r.traj[r.traj.length - 1];
                renderTerrainStampAt(
                  ctx,
                  imp.x,
                  imp.y,
                  imp.vx,
                  imp.vy,
                  project.terrainStamp!,
                  stampImgRef.current,
                  showGuides,
                  cam.zoom,
                liveTargets,
                );
              }
            }
          }

          // Target worm hits. Thrown mines and Actor Base do not use the ballistic impact path.
          if (isActorBase) {
            applyActorTargetHits();
          } else if (shotTick >= 0 && !throwCfg) {
            for (const w of liveTargets) {
              let bestAge = -1;
              let dmgText: string | undefined;
              for (const r of rounds) {
                const lf = ff - r.dispatchFrame;
                if (lf < r.impactIdx) continue;
                const age = lf - r.impactIdx;
                if (age >= 24) continue;
                const imp = r.traj[r.impactIdx] ?? r.traj[r.traj.length - 1];
                if (stampPierce) {
                  const pr = Math.max(16, Number(project.terrainStamp?.impact?.radius) || 24);
                  if (r.hitWormId === w.id || Math.hypot(w.x - imp.x, w.y - imp.y) <= pr + 12) {
                    if (bestAge < 0 || age < bestAge) {
                      bestAge = age;
                      dmgText = `-${Math.round(Number(project.terrainStamp?.impact?.damage) || 20)}`;
                    }
                  }
                } else if (Math.hypot(w.x - imp.x, w.y - imp.y) <= blastRadius + 30) {
                  if (bestAge < 0 || age < bestAge) {
                    bestAge = age;
                    dmgText = `-${Math.round(Number(project.body.damage) || 45)}`;
                  }
                }
              }
              if (bestAge >= 0) {
                targetStates.set(w.id, {
                  hurting: true,
                  hurtAge: bestAge,
                  damageText: dmgText,
                  poisonDose: stampPierce
                    ? project.terrainStamp?.impact?.poisonPower
                    : expOnMain
                      ? expCfg.poisonPower
                      : 0,
                  tazed:
                    (stampPierce && project.terrainStamp?.impact?.kind === 'taze') ||
                    (expOnMain && expCfg.damageType === 'electric'),
                });
              } else if (auraCfg && auraCfg.worms) {
                let auraTouchAge = -1;
                let auraSrc: {
                  x: number;
                  y: number;
                  key: string;
                  backfill: { x: number; y: number }[];
                } | null = null;
                for (let rIdx = 0; rIdx < rounds.length && auraTouchAge < 0; rIdx += 1) {
                  const r = rounds[rIdx];
                  const lf = ff - r.dispatchFrame;
                  if (lf >= 0 && lf <= r.impactIdx && auraCfg.target !== 'bit') {
                    const pt = r.traj[Math.min(r.traj.length - 1, lf)];
                    if (
                      pt &&
                      Math.abs(w.x - pt.x) <= auraCfg.radius + 14 &&
                      Math.abs(w.y - pt.y) <= auraCfg.radius + 14
                    ) {
                      auraTouchAge = lf % 14;
                      const backfill: { x: number; y: number }[] = [];
                      for (let k = 0; k <= auraBeamGrow; k += 1) {
                        const src = r.traj[Math.max(0, Math.min(r.traj.length - 1, lf - k))];
                        backfill.push(src ?? pt);
                      }
                      auraSrc = {
                        x: pt.x,
                        y: pt.y,
                        key: `round:${rIdx}:${r.dispatchFrame}`,
                        backfill,
                      };
                    }
                  }
                  if (auraTouchAge < 0 && auraCfg.target !== 'main' && r.clusterBits) {
                    for (let bIdx = 0; bIdx < r.clusterBits.length; bIdx += 1) {
                      const bit = r.clusterBits[bIdx];
                      const blf = ff - bit.dispatchFrame;
                      if (blf >= 0 && blf <= bit.impactIdx) {
                        const bpt = bit.traj[Math.min(bit.traj.length - 1, blf)];
                        if (
                          bpt &&
                          Math.abs(w.x - bpt.x) <= auraCfg.radius + 14 &&
                          Math.abs(w.y - bpt.y) <= auraCfg.radius + 14
                        ) {
                          auraTouchAge = blf % 14;
                          const backfill: { x: number; y: number }[] = [];
                          for (let k = 0; k <= auraBeamGrow; k += 1) {
                            const src = bit.traj[Math.max(0, Math.min(bit.traj.length - 1, blf - k))];
                            backfill.push(src ?? bpt);
                          }
                          auraSrc = {
                            x: bpt.x,
                            y: bpt.y,
                            key: `bit:${rIdx}:${bIdx}:${bit.dispatchFrame}`,
                            backfill,
                          };
                          break;
                        }
                      }
                    }
                  }
                }
                if (auraTouchAge >= 0) {
                  targetStates.set(w.id, {
                    hurting: true,
                    hurtAge: auraTouchAge,
                    damageText: auraCfg.damage > 0 ? `-${auraCfg.damage}` : undefined,
                    tazed: auraCfg.kind === 'taze',
                  });
                  if (auraSrc) {
                    pushAuraBeam(
                      auraSrc.key,
                      `w:${w.id}`,
                      auraSrc.x,
                      auraSrc.y,
                      w.x,
                      w.y,
                      auraSrc.backfill,
                    );
                  }
                }
              }
            }
          }

          for (const w of liveTargets) {
            renderTargetWorm(ctx, w, targetStates.get(w.id)!, ambientTick, actorImages);
          }

          const isSeqBuf = shotTick >= 0 && seqCfg !== null && ff >= 0 && ff < firstWaitFrames;
          let lastShotDf = -1;
          for (const df of dispatchFrames) {
            if (ff >= df) lastShotDf = df;
          }
          // A thrown weapon (native or Sprite Builder `thrown = true`) plays a
          // lengthened throw pose, returns to center to play the pick animation,
          // and smoothly interpolates back to the aim angle.
          const isThrownAnim =
            (!project.hold?.enabled && stockWormPoseSubtype(project) === 2) ||
            (!!project.hold?.enabled && !!project.hold?.thrown);
          const fireWindow = isThrownAnim
            ? THROW_ANIM_TICKS
            : Math.max(1, Math.round(Number(project.hold?.fireTicks) || 8));
          const thrownSeq =
            posePreview === 'auto' && isThrownAnim && shotTick >= 0 && lastShotDf >= 0 && !isSeqBuf
              ? evalThrownFireSequence(ff - lastShotDf, effectiveAimDeg)
              : null;
          const isSeqFire = shotTick >= 0 && lastShotDf >= 0 && ff - lastShotDf < fireWindow;
          const autoRole: HoldPoseRole = isSeqBuf
            ? 'buffer'
            : thrownSeq
              ? thrownSeq.role
              : isSeqFire
                ? 'firing'
                : 'aim';
          shooterRole = posePreview === 'auto' ? autoRole : posePreview;
          shooterRoleFrame =
            posePreview !== 'auto'
              ? ambientTick
              : Math.max(0, isSeqBuf ? ff : ff - Math.max(0, lastShotDf));
          const shooterAimDeg = thrownSeq ? thrownSeq.aimDeg : effectiveAimDeg;
          const thrownPhase =
            thrownSeq && thrownSeq.phase !== 'done' ? thrownSeq.phase : null;
          const thrownBackTick = thrownSeq ? thrownSeq.throwBackTick : 0;
          const thrownPickTick = thrownSeq ? thrownSeq.pickTick : 0;
          const thrownPickProgress = thrownSeq ? thrownSeq.pickProgress : 0;
          const thrownPutAwayShrink = thrownSeq ? thrownSeq.putAwayShrink : 1;
          muzzleDispatchAbs = dispatchFrames.map((df) => 6 + df);

          const rideActive =
            posePreview === 'auto' &&
            !!project.ownerRide?.enabled &&
            supportsOwnerRide(project) &&
            shotTick >= 0 &&
            rounds.length > 0;
          const rideCfg = rideActive ? mergeOwnerRideConfig(project.ownerRide) : null;
          let hideShooterForRide = false;
          let shooterPosOverride = liveShooter;
          let shooterFacingOverride: 1 | -1 = facing;
          let teleportWarpAge = -1;
          let teleportArrival = liveShooter;

          if (rideCfg) {
            const r0 = rounds[0];
            const lf0 = ff - r0.dispatchFrame;
            const imp0 = r0.traj[r0.impactIdx] ?? r0.traj[r0.traj.length - 1];
            const ox = (rideCfg.offsetX ?? 0) * facing;
            const oy = rideCfg.offsetY ?? 0;

            if (rideCfg.mode === 'ride') {
              if (lf0 >= 0 && lf0 <= r0.impactIdx) {
                const cur0 = r0.traj[Math.min(r0.traj.length - 1, lf0)] ?? imp0;
                if (cur0 && Math.abs(cur0.vx) > 0.05) {
                  shooterFacingOverride = cur0.vx < 0 ? -1 : 1;
                }
                const mountOx = (rideCfg.offsetX ?? 0) * shooterFacingOverride;
                if (!rideCfg.visible) {
                  hideShooterForRide = true;
                } else if (cur0) {
                  shooterPosOverride = { x: cur0.x + mountOx, y: cur0.y + oy };
                }
              } else if (lf0 > r0.impactIdx && imp0) {
                shooterPosOverride = {
                  x: imp0.x + ox,
                  y: Math.min(GROUND_Y - 13, imp0.y + oy),
                };
              }
            } else if (rideCfg.mode === 'teleport' && lf0 > r0.impactIdx && imp0) {
              teleportArrival = {
                x: imp0.x + ox,
                y: Math.min(GROUND_Y - 13, imp0.y + oy),
              };
              shooterPosOverride = teleportArrival;
              const age = lf0 - r0.impactIdx;
              if (age >= 0 && age <= 15) {
                teleportWarpAge = age;
              }
            }
          }

          if (!hideShooterForRide) {
            renderShooterWorm(ctx, offRef.current, project, {
              aimDeg: shooterAimDeg,
              facing: shooterFacingOverride,
              role: shooterRole,
              roleFrame: shooterRoleFrame,
              ambientTick,
              thrownPhase,
              thrownBackTick,
              thrownPickTick,
              thrownPickProgress,
              putAwayShrink: thrownPutAwayShrink,
              shooter: shooterPosOverride,
              images: actorImages,
            });
          }

          if (teleportWarpAge >= 0) {
            const p = teleportWarpAge / 15;
            const alpha = Math.max(0, 1 - p);
            for (const spot of [liveShooter, teleportArrival]) {
              ctx.save();
              ctx.globalCompositeOperation = 'lighter';
              ctx.globalAlpha = alpha * 0.85;
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = Math.max(1, 2.5 * (1 - p * 0.6));
              ctx.beginPath();
              ctx.arc(spot.x, spot.y, 8 + p * 22, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
              ctx.beginPath();
              ctx.arc(spot.x, spot.y, Math.max(2, 10 * (1 - p)), 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          }

          // Active projectiles + Trails + Round Emitters + Explosions
          if (shotTick >= 0) {
            if (isActorBase) drawActorPreview();
            else if (throwCfg) drawThrownMineArc();
            if (!throwCfg && !isActorBase) for (let rIdx = 0; rIdx < rounds.length; rIdx += 1) {
              const r = rounds[rIdx];
              const lf = ff - r.dispatchFrame;
              if (lf < 0) continue;
              const imp = r.traj[r.impactIdx] ?? r.traj[r.traj.length - 1];

              if (ribbonOnMain && project.ribbonTrail) {
                renderRibbonTrail(
                  ctx,
                  r.traj,
                  lf,
                  r.impactIdx,
                  project.ribbonTrail,
                  fxAssets,
                  tintCacheRef.current,
                );
              }
              const msCfg = project.missileSprite;
              const behaviorArt = project.behaviorArt ?? {};
              const homingRole =
                behaviorArt.homing ??
                (msCfg?.enabled ? { ...DEFAULT_ROLE_ART, mode: 'inherit' as const } : DEFAULT_ROLE_ART);
              const roamRole = behaviorArt.roam ?? { ...DEFAULT_ROAM_ROLE_ART, mode: 'inherit' as const };
              const digRole = behaviorArt.dig ?? DEFAULT_DIG_ROLE_ART;
              const bitFlight = project.bitFlight ?? DEFAULT_ROLE_ART;
              const homingBitRole =
                behaviorArt.homing_bit ??
                (msCfg?.enabled && bitFlight.mode !== 'native'
                  ? { ...DEFAULT_ROLE_ART, mode: 'inherit' as const }
                  : DEFAULT_ROLE_ART);

              const isRoamStage = project.action === 'roam' || previewRole === 'roam';
              const curSample = r.traj[Math.min(r.traj.length - 1, lf)];
              const activePrimaryTrail =
                isRoamStage && curSample?.roamFlying && roamRole.mode === 'builder' && roamRole.trail?.enabled
                  ? { cfg: roamRole.trail, sheet: roamTrailSheetRef.current }
                  : curSample?.digging && digRole.mode !== 'native' && digRole.trail?.enabled
                    ? { cfg: digRole.trail, sheet: digTrailSheetRef.current }
                    : curSample?.homingActive && homingRole.mode === 'builder' && homingRole.trail?.enabled
                      ? { cfg: homingRole.trail, sheet: homingTrailSheetRef.current }
                      : msCfg?.enabled && msCfg.trail?.enabled
                        ? { cfg: msCfg.trail, sheet: flightTrailSheetRef.current }
                        : null;

              if (activePrimaryTrail) {
                renderFlightParticles(
                  ctx,
                  r.traj,
                  lf,
                  r.impactIdx,
                  { ...DEFAULT_FLIGHT_TRAIL, ...activePrimaryTrail.cfg },
                  { ...fxAssets, flightTrailSheet: activePrimaryTrail.sheet },
                );
              }
              // The record's own WA particle trail stays in the export unless a
              // builder trail owns this window and its Hide native trail option
              // is on. Draw it alongside any visible builder trail so the stage
              // matches the game.
              const hidesNativeMainTrail =
                primaryBuilderOn(project) &&
                !!msCfg?.trail?.enabled &&
                (msCfg.trail.hideNativeTrail ?? true);
              const hidesNativeHomingTrail =
                primaryBuilderOn(project) &&
                homingRole.mode === 'builder' &&
                !!homingRole.trail?.enabled &&
                (homingRole.trail.hideNativeTrail ?? true);
              {
                const homingPhase = !!curSample?.homingActive;
                const stockHomingMeta = homingPhase
                  ? stockSpritePreviewFor(recordField(project, 'missile.homing.trail.sprite', ''))
                  : null;
                const stockMainMeta = stockSpritePreviewFor(
                  recordField(project, 'missile.trail.sprite', ''),
                );
                const nativeTrail =
                  (homingPhase && !hidesNativeHomingTrail
                    ? nativeRecordTrail(
                        project,
                        'missile.homing.trail',
                        project.packArt?.missile_homing_trail ?? project.packArt?.missile_trail,
                        stockHomingMeta,
                      )
                    : null) ??
                  (hidesNativeMainTrail
                    ? null
                    : nativeRecordTrail(
                        project,
                        'missile.trail',
                        project.packArt?.missile_trail,
                        stockMainMeta,
                      ));
                if (nativeTrail) {
                  const trailImg =
                    (homingPhase
                      ? packHomingTrailRef.current ?? stockHomingTrailRef.current
                      : null) ??
                    packMissileTrailRef.current ??
                    stockMissileTrailRef.current;
                  renderNativeTrailParticles(
                    ctx,
                    r.traj,
                    lf,
                    r.impactIdx,
                    nativeTrail,
                    trailImg,
                  );
                }
              }

              if (
                emitterCfg.enabled &&
                (emitterCfg.anchor === 'round' || (emitterCfg.anchor === 'muzzle' && emitterCfg.carry)) &&
                lf <= r.impactIdx + Math.max(4, (emitterCfg.trail.max || 12) * 2 + 12)
              ) {
                const p0 = r.traj[0];
                if (p0) {
                  const rSim = stepEmitterToTick(
 emitterSimsRef.current,
 `round:${rIdx}`,
 lf,
 emitterSig,
 () =>
 createPxEmitterSim(
 emitterCfg,
 p0.x,
 p0.y,
 (Math.atan2(p0.vy, p0.vx) * 180) / Math.PI,
 2117 + rIdx * 97,
 ),
 (sim, t) => {
 const pt = r.traj[Math.min(r.traj.length - 1, t)];
 stepPxEmitterSim(
 sim,
 emitterCfg,
 pt.x,
 pt.y,
 pt.vx,
 pt.vy,
 (Math.atan2(pt.vy, pt.vx) * 180) / Math.PI,
 true,
 t <= r.impactIdx,
 2117 + rIdx * 97,
 );
 },
 );
 activeEmitterSimIds.add(`round:${rIdx}`);
renderEmitterState(ctx, rSim, emitterCfg, fxAssets, tintCacheRef.current);
                }
              }

              if (lf <= r.impactIdx) {
                const cur = r.traj[Math.min(r.traj.length - 1, lf)];
                const baseGlobal = {
                  size: msCfg?.size ?? 1,
                  angle: msCfg?.angle ?? 0,
                  offsetX: msCfg?.offsetX ?? 0,
                  offsetY: msCfg?.offsetY ?? 0,
                  roamTilt: msCfg?.roamTilt,
                };

                const builderActive = !!msCfg?.enabled;
                const primaryStageFuseMs = (() => {
                  const recFuse = Number(recordField(project, 'missile.fuse', project.body?.fuse ? project.body?.fuse_time_ms : 0));
                  if (Number.isFinite(recFuse) && recFuse > 0) return recFuse;
                  const cd = Number(recordField(project, 'missile.countdown', project.body?.countdown_ms ?? 0));
                  return Number.isFinite(cd) && cd > 0 ? 3000 : 0;
                })();
                const drawWithRole = (
                  roleCfg: Parameters<typeof evaluateFlightSpritePose>[2],
                  roleImg: HTMLImageElement | null,
                  isDig = false,
                ) => {
                  const pose = evaluateFlightSpritePose(r.traj, lf, roleCfg, baseGlobal, isDig, primaryStageFuseMs);
                  const img = roleImg && roleImg.complete && roleImg.naturalWidth > 0
                    ? roleImg
                    : defaultHoldRef.current;
                  if (img && img.complete && img.naturalWidth > 0) {
                    drawFlightSprite(ctx, img, pose, cur.x, cur.y);
                  }
                };

                if (isRoamStage) {
                  const flightSheet =
                    project.roamSheets?.flight1?.preview
                      ? project.roamSheets.flight1
                      : project.roamSheets?.flight2?.preview
                        ? project.roamSheets.flight2
                        : undefined;
                  const hasNativeRoamFlight =
                    !project.roamConfig?.grounded &&
                    (Number(project.roamConfig?.flight_1 || 0) > 0 ||
                      Number(project.roamConfig?.flight_2 || 0) > 0);
                  const stockFlightMeta = hasNativeRoamFlight
                    ? (stockSpritePreviewFor(project.roamConfig?.flight_1) ??
                      stockSpritePreviewFor(project.roamConfig?.flight_2))
                    : undefined;
                  const upload1 = project.roamSheets?.flight1?.preview
                    ? sheepARef.current
                    : null;
                  const upload2 = project.roamSheets?.flight2?.preview
                    ? sheepBRef.current
                    : null;
                  const sheepA = upload1 ?? upload2 ?? (hasNativeRoamFlight ? stockSheepARef.current : null);
                  const sheepB = upload1 && upload2 ? upload2 : null;
                  const isRoamFlying = !!cur.roamFlying;
                  const useSecondSheet = isRoamFlying && !!sheepB && Math.floor(lf / 4) % 2 === 1;
                  const sheepImg =
                    isRoamFlying && (sheepA || sheepB)
                      ? useSecondSheet
                        ? sheepB
                        : (sheepA ?? sheepB)
                      : null;
                  const activeFlightSheet = useSecondSheet
                    ? project.roamSheets?.flight2
                    : flightSheet;
                  const activeStockFlightMeta = useSecondSheet
                    ? (stockSpritePreviewFor(project.roamConfig?.flight_2) ?? stockFlightMeta)
                    : stockFlightMeta;
                  // Native sheep pick a cell from the heading and never rotate;
                  // builder art honors its own anim, including roam. Only switch
                  // to takeoff/flight art when `cur.roamFlying` is true so ground
                  // hops keep the walking body with roamTilt.
                  const bodyAsset = project.packArt?.strike_sprite;
                  const bodyFrames = Math.max(1, Math.round(bodyAsset?.frames ?? 1));
                  const stockRoamBody = stockSpritePreviewFor(
                    recordField(project, 'missile.sprite', project.body.sprite),
                  );
                  if (isRoamFlying && roamRole.mode === 'builder') {
                    if (swapTriggeredAt(roamRole.swap, lf, r.impactIdx, true) && roamRole.swap) {
                      drawWithRole(roamRole.swap, roamSwapImgRef.current);
                    } else {
                      drawWithRole(roamRole, roamImgRef.current);
                    }
                  } else if (isRoamFlying && roamRole.mode === 'inherit' && builderActive && msCfg) {
                    if (swapTriggeredAt(msCfg.swap, lf, r.impactIdx, true) && msCfg.swap) {
                      drawWithRole(msCfg.swap, swapImgRef.current);
                    } else {
                      drawWithRole(msCfg, missileImgRef.current);
                    }
                  } else if (isRoamFlying && sheepImg) {
                    drawNativeStrip(ctx, sheepImg, {
                      x: cur.x,
                      y: cur.y,
                      vx: cur.vx,
                      vy: cur.vy,
                      tick: lf,
                      frames: activeFlightSheet?.frames ?? activeStockFlightMeta?.frames,
                      directional: true,
                    });
                  } else if (builderActive && msCfg) {
                    if (swapTriggeredAt(msCfg.swap, lf, r.impactIdx, true) && msCfg.swap) {
                      drawWithRole(msCfg.swap, swapImgRef.current);
                    } else {
                      drawWithRole(msCfg, missileImgRef.current);
                    }
                  } else if (packMissileImgRef.current && packMissileImgRef.current.complete && packMissileImgRef.current.naturalWidth > 0) {
                    if (bodyFrames >= 8) {
                      // Native direction strips pick a cell from the heading.
                      drawNativeStrip(ctx, packMissileImgRef.current, {
                        x: cur.x,
                        y: cur.y,
                        vx: cur.vx,
                        vy: cur.vy,
                        tick: lf,
                        frames: bodyAsset?.frames,
                        directional: true,
                      });
                    } else if (bodyFrames > 1) {
                      // A short native strip follows the record animation
                      // number, but multi-cell art is never rotated as a
                      // whole bitmap. Animation 0 holds frame 0.
                      const bodyAnim = Number(recordField(project, 'missile.animation', 0));
                      if (bodyAnim === 0) {
                        drawNativeStrip(ctx, packMissileImgRef.current, {
                          x: cur.x,
                          y: cur.y,
                          tick: lf,
                          frames: bodyFrames,
                          animate: false,
                        });
                      } else {
                        drawPackArtProjectile(ctx, packMissileImgRef.current, {
                          x: cur.x,
                          y: cur.y,
                          vx: cur.vx,
                          vy: cur.vy,
                          tick: lf,
                          traj: r.traj,
                          asset: bodyAsset,
                          recordAnimation: bodyAnim,
                          columns: 1,
                        });
                      }
                    } else {
                      // A single native pose stays upright, exactly like the
                      // single-pose sheep sheet.
                      drawNativeStrip(ctx, packMissileImgRef.current, {
                        x: cur.x,
                        y: cur.y,
                        tick: lf,
                        frames: 1,
                        animate: false,
                      });
                    }
                  } else if (
                    stockRoamBody &&
                    stockMainImgRef.current &&
                    stockMainImgRef.current.complete &&
                    stockMainImgRef.current.naturalWidth > 0
                  ) {
                    if (stockRoamBody.frames >= 32) {
                      drawPackArtProjectile(ctx, stockMainImgRef.current, {
                        x: cur.x,
                        y: cur.y,
                        vx: cur.vx,
                        vy: cur.vy,
                        tick: lf,
                        traj: r.traj,
                        frames: stockRoamBody.frames,
                        fps: stockRoamBody.fps,
                        recordAnimation: Number(recordField(project, 'missile.animation', 0)),
                        columns: 1,
                      });
                    } else {
                      drawNativeStrip(ctx, stockMainImgRef.current, {
                        x: cur.x,
                        y: cur.y,
                        tick: lf,
                        frames: stockRoamBody.frames,
                        fps: stockRoamBody.fps,
                        animate: stockRoamBody.frames !== 0 && stockRoamBody.frames !== 1,
                        facing: cur.vx < 0 ? -1 : 1,
                      });
                    }
                  } else if (sheepA || sheepB) {
                    const fallbackSheet = sheepA ?? sheepB;
                    if (fallbackSheet) {
                      drawNativeStrip(ctx, fallbackSheet, {
                        x: cur.x,
                        y: cur.y,
                        tick: lf,
                        frames: flightSheet?.frames ?? stockFlightMeta?.frames,
                        animate: false,
                      });
                    }
                  } else if (
                    carriedPreview?.primary &&
                    carriedFlightImgRef.current &&
                    carriedFlightImgRef.current.complete &&
                    carriedFlightImgRef.current.naturalWidth > 0
                  ) {
                    drawNativeStrip(ctx, carriedFlightImgRef.current, {
                      x: cur.x,
                      y: cur.y,
                      tick: lf,
                      frames: carriedPreview.primary.frames,
                      fps: carriedPreview.primary.fps,
                      play: carriedPreview.primary.play,
                      animate: carriedPreview.primary.frames > 1,
                      facing: cur.vx < 0 ? -1 : 1,
                    });
                  } else if (builderActive && msCfg) {
                    drawWithRole(msCfg, missileImgRef.current);
                  } else {
                    drawWithRole({ ...DEFAULT_ROAM_ROLE_ART, anim: 'none' }, null);
                  }
                } else if (cur.digging && (digRole.mode === 'builder' || (digRole.mode === 'inherit' && builderActive))) {
                  if (swapTriggeredAt(digRole.swap, lf, r.impactIdx, true) && digRole.swap) {
                    drawWithRole(digRole.swap, digSwapImgRef.current ?? missileImgRef.current);
                  } else {
                    drawWithRole(
                      {
                        ...digRole,
                        frames:
                          digRole.frames > 1
                            ? digRole.frames
                            : (msCfg?.frames ?? 1),
                      },
                      digImgRef.current ?? missileImgRef.current,
                      true,
                    );
                  }
                } else if (cur.digging && digRole.mode === 'native') {
                  const firstDig = r.traj.findIndex((sample) => sample.digging);
                  const digTick = Math.max(0, lf - (firstDig >= 0 ? firstDig : lf));
                  const nativeDig = effectiveDigConfig(project);
                  const digSlotOrder = (['dig_dive', 'dig_1', 'dig_2', 'dig_3'] as const)
                    .map((slot) => ({ slot, asset: project.packArt?.[slot], img: packDigImgsRef.current[slot] }))
                    .filter((entry) => !!entry.asset?.previewUrl && !!entry.img?.complete && entry.img.naturalWidth > 0);
                  if (digSlotOrder.length > 0) {
                    const phaseLen = Math.max(3, Math.ceil(24 / digSlotOrder.length));
                    const chosen = digSlotOrder[Math.min(digSlotOrder.length - 1, Math.floor(digTick / phaseLen))];
                    drawPackArtProjectile(ctx, chosen.img!, {
                      x: cur.x,
                      y: cur.y,
                      vx: cur.vx,
                      vy: cur.vy,
                      tick: digTick,
                      traj: r.traj,
                      frames: Math.max(1, chosen.asset!.frames || 1),
                      fps: Math.max(1, chosen.asset!.fps || 15),
                      recordAnimation: 4,
                      animate: (chosen.asset!.frames || 1) > 1,
                      columns: 1,
                    });
                  } else {
                    const digId = digSpriteIdAt(nativeDig, digTick);
                    const stockDig = stockSpritePreviewFor(digId);
                    const stockDigImg =
                      (digId !== undefined ? stockDigImgsRef.current.get(digId) : null) ??
                      (stockDigImgRef.current?.complete && stockDigImgRef.current.naturalWidth > 0
                        ? stockDigImgRef.current
                        : stockMainImgRef.current);
                    if (stockDig && stockDigImg && stockDigImg.complete && stockDigImg.naturalWidth > 0) {
                      drawPackArtProjectile(ctx, stockDigImg, {
                        x: cur.x,
                        y: cur.y,
                        vx: cur.vx,
                        vy: cur.vy,
                        tick: digTick,
                        traj: r.traj,
                        frames: stockDig.frames,
                        fps: stockDig.fps,
                        recordAnimation: 4,
                        animate: true,
                        columns: 1,
                      });
                    } else {
                      drawWithRole(DEFAULT_DIG_ROLE_ART, null, true);
                    }
                  }
                } else if (cur.homingActive && homingRole.mode === 'builder') {
                  if (swapTriggeredAt(homingRole.swap, lf, r.impactIdx, true) && homingRole.swap) {
                    drawWithRole(homingRole.swap, homingSwapImgRef.current);
                  } else {
                    drawWithRole(homingRole, homingImgRef.current);
                  }
                } else if (
                  builderActive &&
                  msCfg &&
                  !(cur.digging && digRole.mode === 'native') &&
                  !(cur.homingActive && homingRole.mode === 'native')
                ) {
                  const sw = msCfg.swap;
                  if (swapTriggeredAt(sw, lf, r.impactIdx, true) && sw) {
                    drawWithRole(sw, swapImgRef.current);
                  } else {
                    drawWithRole(msCfg, missileImgRef.current);
                  }
                } else if (packMissileImgRef.current && packMissileImgRef.current.complete && packMissileImgRef.current.naturalWidth > 0) {
                  const primaryAnim = Number(recordField(project, 'missile.animation', 0));
                  const primaryHomingAnim = Number(recordField(project, 'missile.homing.animation', primaryAnim));
                  drawPackArtProjectile(ctx, packMissileImgRef.current, {
                    x: cur.x,
                    y: cur.y,
                    vx: cur.vx,
                    vy: cur.vy,
                    tick: lf,
                    traj: r.traj,
                    asset: project.packArt?.strike_sprite,
                    recordAnimation: cur.homingActive ? primaryHomingAnim : primaryAnim,
                    columns: 8,
                  });
                } else {
                  const primaryAnim =
                    project.fireType === 'arrow' &&
                    project.recordOverrides?.['missile.animation'] === undefined
                      ? 2
                      : Number(recordField(project, 'missile.animation', 0));
                  const primaryHomingAnim = Number(recordField(project, 'missile.homing.animation', primaryAnim));
                  const mainSpriteRaw =
                    project.fireType === 'arrow' &&
                    project.recordOverrides?.['missile.sprite'] === undefined
                      ? 'arrow'
                      : recordField(project, 'missile.sprite', project.body.sprite);
                  const stockHomingBody = cur.homingActive
                    ? stockSpritePreviewFor(recordField(project, 'missile.homing.sprite', ''))
                    : null;
                  const stockBody =
                    stockHomingBody ?? stockSpritePreviewFor(mainSpriteRaw);
                  const stockBodyImg =
                    stockHomingBody && stockMainHomingImgRef.current
                      ? stockMainHomingImgRef.current
                      : stockMainImgRef.current;
                  if (
                    stockBody &&
                    stockBodyImg &&
                    stockBodyImg.complete &&
                    stockBodyImg.naturalWidth > 0
                  ) {
                    drawPackArtProjectile(ctx, stockBodyImg, {
                      x: cur.x,
                      y: cur.y,
                      vx: cur.vx,
                      vy: cur.vy,
                      tick: lf,
                      traj: r.traj,
                      frames: stockBody.frames,
                      fps: stockBody.fps,
                      recordAnimation: cur.homingActive ? primaryHomingAnim : primaryAnim,
                      columns: 1,
                    });
                  } else if (
                    carriedPreview?.primary &&
                    carriedFlightImgRef.current &&
                    carriedFlightImgRef.current.complete &&
                    carriedFlightImgRef.current.naturalWidth > 0
                  ) {
                    drawNativeStrip(ctx, carriedFlightImgRef.current, {
                      x: cur.x,
                      y: cur.y,
                      tick: lf,
                      frames: carriedPreview.primary.frames,
                      fps: carriedPreview.primary.fps,
                      play: carriedPreview.primary.play,
                      animate: carriedPreview.primary.frames > 1,
                      facing: cur.vx < 0 ? -1 : 1,
                    });
                  } else {
                    const recRot =
                      evaluateRecordAnimation(
                        r.traj,
                        lf,
                        cur.homingActive ? primaryHomingAnim : primaryAnim,
                      ).rot -
                      Math.PI / 2;
                    ctx.save();
                    ctx.translate(cur.x, cur.y);
                    ctx.rotate(recRot);
                    ctx.fillStyle = '#f8fafc';
                    ctx.beginPath();
                    ctx.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = stampEnabled
                      ? '#38bdf8'
                      : project.action === 'homing'
                        ? '#38bdf8'
                        : '#fbbf24';
                    ctx.fillRect(-9, -2.5, 4, 5);
                    ctx.restore();
                  }
                }
                if (auraCfg && auraCfg.target !== 'bit') {
                  drawAuraEnvelope(cur.x, cur.y);
                }
              } else {
                const blastAge = lf - r.impactIdx;
                if (stampPierce) {
                  if (blastAge < 22) {
                    const p = blastAge / 22;
                    ctx.save();
                    ctx.globalCompositeOperation = 'lighter';
                    ctx.globalAlpha = Math.max(0, 1 - p);
                    ctx.strokeStyle = '#38bdf8';
                    ctx.lineWidth = 2.2 * (1 - p * 0.5);
                    ctx.beginPath();
                    ctx.arc(imp.x, imp.y, 6 + p * 26, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.restore();
                  }
                } else if (expOnMain) {
                  renderExplosionBurst(
                    ctx,
                    imp.x,
                    imp.y,
                    blastAge,
                    expCfg,
                    fxAssets,
                    tintCacheRef.current,
                    1337 + rIdx * 7919,
                  );
                } else if (blastAge < 32) {
                  const p = blastAge / 32;
                  const ringR = blastRadius * (0.3 + p * 0.85);
                  ctx.save();
                  ctx.globalCompositeOperation = 'lighter';
                  ctx.globalAlpha = Math.max(0, 1 - p);
                  const g = ctx.createRadialGradient(imp.x, imp.y, 4, imp.x, imp.y, ringR);
                  g.addColorStop(0, '#ffffff');
                  g.addColorStop(0.45, '#f59e0b');
                  g.addColorStop(1, 'rgba(0,0,0,0)');
                  ctx.fillStyle = g;
                  ctx.beginPath();
                  ctx.arc(imp.x, imp.y, ringR, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.restore();
                }

                // Cluster Bits & Homing Bits (`r.clusterBits`)
                if (r.clusterBits && r.clusterBits.length > 0) {
                  for (let bIdx = 0; bIdx < r.clusterBits.length; bIdx += 1) {
                    const bit = r.clusterBits[bIdx];
                    const blf = ff - bit.dispatchFrame;
                    if (blf < 0) continue;
                    const bImp = bit.traj[bit.impactIdx] ?? bit.traj[bit.traj.length - 1];
                    const bitCur = bit.traj[Math.min(bit.traj.length - 1, blf)];

                    const bitAction = bitActionOf(project);
                    const isDigBit = bitAction === 'dig' || previewRole === 'dig';
                    const digBitUsesBuilder =
                      isDigBit && (digRole.mode === 'builder' || (digRole.mode === 'inherit' && !!msCfg?.enabled));

                    const bitTrailCfg =
                      digBitUsesBuilder && digRole.trail?.enabled
                        ? { cfg: digRole.trail, sheet: digTrailSheetRef.current }
                        : bitCur?.homingActive && homingBitRole.mode === 'builder' && homingBitRole.trail?.enabled
                          ? { cfg: homingBitRole.trail, sheet: homingBitTrailSheetRef.current }
                          : bitFlight.mode === 'builder' && bitFlight.trail?.enabled
                            ? { cfg: bitFlight.trail, sheet: bitTrailSheetRef.current }
                            : null;
                    if (bitTrailCfg) {
                      renderFlightParticles(
                        ctx,
                        bit.traj,
                        blf,
                        bit.impactIdx,
                        { ...DEFAULT_FLIGHT_TRAIL, ...bitTrailCfg.cfg },
                        { ...fxAssets, flightTrailSheet: bitTrailCfg.sheet },
                      );
                    }
                    {
                      const hidesNativeBitTrail =
                        primaryBuilderOn(project) &&
                        bitFlight.mode !== 'native' &&
                        !!bitFlight.trail?.enabled &&
                        (bitFlight.trail.hideNativeTrail ?? true);
                      const hidesNativeBitHomingTrail =
                        primaryBuilderOn(project) &&
                        homingBitRole.mode === 'builder' &&
                        !!homingBitRole.trail?.enabled &&
                        (homingBitRole.trail.hideNativeTrail ?? true);
                      const stockBitHomingMeta = bitCur?.homingActive
                        ? stockSpritePreviewFor(
                            recordField(
                              project,
                              'clusters.bit.homing.trail.sprite',
                              project.body.clustlet?.homing_trail_sprite ?? '',
                            ),
                          )
                        : null;
                      const stockBitTrailMeta = stockSpritePreviewFor(
                        recordField(project, 'clusters.bit.trail.sprite', project.body.clustlet?.trail ?? ''),
                      );
                      const nativeBitTrail =
                        (bitCur?.homingActive && !hidesNativeBitHomingTrail
                          ? nativeRecordTrail(
                              project,
                              'clusters.bit.homing.trail',
                              project.packArt?.cluster_homing_trail ?? project.packArt?.cluster_trail,
                              stockBitHomingMeta,
                            )
                          : null) ??
                        (hidesNativeBitTrail
                          ? null
                          : nativeRecordTrail(
                              project,
                              'clusters.bit.trail',
                              project.packArt?.cluster_trail,
                              stockBitTrailMeta,
                            ));
                      if (nativeBitTrail) {
                        const trailImg =
                          (bitCur?.homingActive
                            ? packClusterHomingTrailRef.current ?? stockClusterHomingTrailRef.current
                            : null) ??
                          packClusterTrailRef.current ??
                          stockClusterTrailRef.current;
                        renderNativeTrailParticles(
                          ctx,
                          bit.traj,
                          blf,
                          bit.impactIdx,
                          nativeBitTrail,
                          trailImg,
                        );
                      }
                    }
                    if (ribbonOnBits && project.ribbonTrail) {
                      renderRibbonTrail(
                        ctx,
                        bit.traj,
                        blf,
                        bit.impactIdx,
                        {
                          ...project.ribbonTrail,
                          coreWidth: Math.max(2, project.ribbonTrail.coreWidth * 0.7),
                          glowWidth: Math.max(0, project.ribbonTrail.glowWidth * 0.7),
                        },
                        fxAssets,
                        tintCacheRef.current,
                      );
                    }

                    const digConfig = effectiveDigConfig(project);
                    const digIds = digSpriteIds(digConfig);
                    const bitDigSlotOrder = (['cluster_dig_dive', 'cluster_dig_1', 'cluster_dig_2', 'cluster_dig_3'] as const)
                      .map((slot) => ({ slot, asset: project.packArt?.[slot], img: packDigImgsRef.current[slot] }))
                      .filter((entry) => !!entry.asset?.previewUrl && !!entry.img?.complete && entry.img.naturalWidth > 0);
                    if (blf <= bit.impactIdx && isDigBit && !digBitUsesBuilder && (bitDigSlotOrder.length > 0 || digIds.length > 0)) {
                      const digTick = Math.max(0, blf);
                      if (bitDigSlotOrder.length > 0) {
                        const phaseLen = Math.max(3, Math.ceil(24 / bitDigSlotOrder.length));
                        const chosen = bitDigSlotOrder[Math.min(bitDigSlotOrder.length - 1, Math.floor(digTick / phaseLen))];
                        drawPackArtProjectile(ctx, chosen.img!, {
                          x: bitCur.x,
                          y: bitCur.y,
                          vx: bitCur.vx,
                          vy: bitCur.vy,
                          tick: digTick,
                          traj: bit.traj,
                          frames: Math.max(1, chosen.asset!.frames || 1),
                          fps: Math.max(1, chosen.asset!.fps || 15),
                          recordAnimation: 4,
                          animate: (chosen.asset!.frames || 1) > 1,
                          columns: 1,
                        });
                      } else {
                        // A native digging bit does not fly as the helmeted sheep stored in
                        // `clusters.bit.sprite`; it burrows with its own dig chain.
                        const digId = digSpriteIdAt(digConfig, digTick);
                        const stockDig = stockSpritePreviewFor(digId);
                        const stockDigImg = digId !== undefined
                          ? stockDigImgsRef.current.get(digId)
                          : null;
                        if (
                          stockDig &&
                          stockDigImg &&
                          stockDigImg.complete &&
                          stockDigImg.naturalWidth > 0
                        ) {
                          drawPackArtProjectile(ctx, stockDigImg, {
                            x: bitCur.x,
                            y: bitCur.y,
                            vx: bitCur.vx,
                            vy: bitCur.vy,
                            tick: digTick,
                            traj: bit.traj,
                            frames: stockDig.frames,
                            fps: stockDig.fps,
                            recordAnimation: 4,
                            animate: true,
                            columns: 1,
                          });
                        }
                      }
                    } else if (blf <= bit.impactIdx) {
                      const baseGlobal = {
                        size: msCfg?.size ?? 1,
                        angle: msCfg?.angle ?? 0,
                        offsetX: msCfg?.offsetX ?? 0,
                        offsetY: msCfg?.offsetY ?? 0,
                        roamTilt: msCfg?.roamTilt,
                      };
                      const bitStageFuseMs = Math.max(0, Number(recordField(project, 'clusters.bit.fuse', project.body?.clustlet?.fuse ?? 0)) || 0);
                      const drawBitWithRole = (
                        rCfg: Parameters<typeof evaluateFlightSpritePose>[2],
                        img: HTMLImageElement | null,
                        isDig = false,
                      ) => {
                        const pose = evaluateFlightSpritePose(bit.traj, blf, rCfg, baseGlobal, isDig, bitStageFuseMs);
                        const finalImg = img && img.complete && img.naturalWidth > 0
                          ? img
                          : defaultHoldRef.current;
                        if (finalImg && finalImg.complete && finalImg.naturalWidth > 0) {
                          drawFlightSprite(ctx, finalImg, pose, bitCur.x, bitCur.y);
                        }
                      };
                      if (digBitUsesBuilder) {
                        if (swapTriggeredAt(digRole.swap, blf, bit.impactIdx, true) && digRole.swap) {
                          drawBitWithRole(digRole.swap, digSwapImgRef.current ?? bitImgRef.current ?? missileImgRef.current, true);
                        } else {
                          drawBitWithRole(
                            {
                              ...digRole,
                              frames: digRole.frames > 1 ? digRole.frames : (bitFlight.frames > 1 ? bitFlight.frames : (msCfg?.frames ?? 1)),
                            },
                            digImgRef.current ?? bitImgRef.current ?? missileImgRef.current,
                            true,
                          );
                        }
                      } else if (bitCur?.homingActive && homingBitRole.mode === 'builder') {
                        if (swapTriggeredAt(homingBitRole.swap, blf, bit.impactIdx, true) && homingBitRole.swap) {
                          drawBitWithRole(homingBitRole.swap, homingBitSwapImgRef.current);
                        } else {
                          drawBitWithRole(homingBitRole, homingBitImgRef.current);
                        }
                      } else if (bitFlight.mode === 'builder') {
                        if (swapTriggeredAt(bitFlight.swap, blf, bit.impactIdx, true) && bitFlight.swap) {
                          drawBitWithRole(bitFlight.swap, bitSwapImgRef.current);
                        } else {
                          drawBitWithRole(bitFlight, bitImgRef.current);
                        }
                      } else if (bitFlight.mode === 'inherit' && msCfg?.enabled) {
                        if (swapTriggeredAt(bitFlight.swap, blf, bit.impactIdx, true) && bitFlight.swap) {
                          drawBitWithRole(bitFlight.swap, bitSwapImgRef.current);
                        } else if (swapTriggeredAt(msCfg.swap, blf, bit.impactIdx, true) && msCfg.swap) {
                          drawBitWithRole(msCfg.swap, swapImgRef.current);
                        } else {
                          drawBitWithRole(msCfg, missileImgRef.current);
                        }
                      } else {
                        const bitAnim = Number(
                          recordField(
                            project,
                            'clusters.bit.animation',
                            project.body?.clustlet?.animation ??
                              project.donorBaseline?.body?.clustlet?.animation ??
                              0,
                          ),
                        );
                        const bitHomingAnim = Number(
                          recordField(
                            project,
                            'clusters.bit.homing.animation',
                            project.body?.clustlet?.homing_animation ??
                              project.donorBaseline?.body?.clustlet?.homing_animation ??
                              bitAnim,
                          ),
                        );
                        // A homing bit follows its own animation number even
                        // when only the normal cluster PNG was uploaded; the
                        // old split used the normal number whenever the homing
                        // image was absent, which made the preview spin.
                        const homingBitActive = !!bitCur?.homingActive;
                        const bitImage = homingBitActive
                          ? (packClusterHomingImgRef.current ?? packClusterImgRef.current)
                          : packClusterImgRef.current;
                        const bitAsset = homingBitActive
                          ? (project.packArt?.cluster_homing_sprite ?? project.packArt?.cluster_sprite)
                          : project.packArt?.cluster_sprite;
                        const homingBitSpriteRaw = recordField(
                          project,
                          'clusters.bit.homing.sprite',
                          project.body.clustlet.homing_sprite ?? 0,
                        );
                        const normalBitSpriteRaw = recordField(
                          project,
                          'clusters.bit.sprite',
                          project.body.clustlet.sprite,
                        );
                        const stockHomingBit =
                          homingBitActive && homingBitSpriteRaw
                            ? stockSpritePreviewFor(homingBitSpriteRaw)
                            : null;
                        const stockBit = stockHomingBit ?? stockSpritePreviewFor(normalBitSpriteRaw);
                        const stockBitImg =
                          stockHomingBit && stockClusterHomingImgRef.current
                            ? stockClusterHomingImgRef.current
                            : stockClusterImgRef.current;
                        if (bitImage?.complete && bitImage.naturalWidth > 0) {
                          drawPackArtProjectile(ctx, bitImage, {
                            x: bitCur.x,
                            y: bitCur.y,
                            vx: bitCur.vx,
                            vy: bitCur.vy,
                            tick: blf,
                            traj: bit.traj,
                            asset: bitAsset,
                            recordAnimation: homingBitActive ? bitHomingAnim : bitAnim,
                            columns: 1,
                          });
                        } else if (
                          stockBit &&
                          stockBitImg &&
                          stockBitImg.complete &&
                          stockBitImg.naturalWidth > 0
                        ) {
                          drawPackArtProjectile(ctx, stockBitImg, {
                            x: bitCur.x,
                            y: bitCur.y,
                            vx: bitCur.vx,
                            vy: bitCur.vy,
                            tick: blf,
                            traj: bit.traj,
                            frames: stockBit.frames,
                            fps: stockBit.fps,
                            recordAnimation: homingBitActive ? bitHomingAnim : bitAnim,
                            columns: 1,
                          });
                        } else {
                          const recRot =
                            evaluateRecordAnimation(
                              bit.traj,
                              blf,
                              homingBitActive ? bitHomingAnim : bitAnim,
                            ).rot -
                            Math.PI / 2;
                        ctx.save();
                        ctx.translate(bitCur.x, bitCur.y);
                        ctx.rotate(recRot);
                        ctx.fillStyle = bitCur?.homingActive ? '#38bdf8' : '#fde047';
                        ctx.beginPath();
                        ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.fillStyle = '#0c0a09';
                        ctx.fillRect(0.8, -1, 2.8, 2);
                        ctx.restore();
                      }
                    }
                    if (auraCfg && auraCfg.target !== 'main') {
                      drawAuraEnvelope(bitCur.x, bitCur.y);
                    }
                  } else {
                      const bAge = blf - bit.impactIdx;
                      if (expOnBits) {
                        renderExplosionBurst(
                          ctx,
                          bImp.x,
                          bImp.y,
                          bAge,
                          expCfg,
                          fxAssets,
                          tintCacheRef.current,
                          2700 + rIdx * 131 + bIdx * 41,
                        );
                      } else if (bAge < 20) {
                        const p = bAge / 20;
                        ctx.save();
                        ctx.globalCompositeOperation = 'lighter';
                        ctx.globalAlpha = Math.max(0, 1 - p);
                        ctx.fillStyle = bitCur?.homingActive ? '#38bdf8' : '#fbbf24';
                        ctx.beginPath();
                        ctx.arc(bImp.x, bImp.y, 4 + p * 18, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.restore();
                      }
                      if (
                        project.fireConfig?.enabled &&
                        (project.fireConfig.target === 'bit' || project.fireConfig.target === 'all')
                      ) {
                        const fireGens = Math.max(1, Math.min(20, Math.round(Number(project.fireConfig?.spread_generations ?? 6))));
                        const fireBurnFrames = Math.max(24, Math.min(90, Math.round((Number(project.fireConfig?.burn_time_ms ?? 1500)) / 40)));
                        if (bAge >= 0 && bAge < fireBurnFrames) {
                          const flameCount = Math.max(6, Math.min(20, fireGens * 2));
                          const alpha = Math.max(0, 1 - Math.max(0, bAge - fireBurnFrames * 0.65) / (fireBurnFrames * 0.35));
                          ctx.save();
                          ctx.globalAlpha = alpha;
                          for (let f = 0; f < flameCount; f += 1) {
                            const spread = (f / Math.max(1, flameCount - 1) - 0.5) * 1.9;
                            const fx = bImp.x + spread * bAge * 2.0;
                            const fy = Math.min(
                              GROUND_Y - 2,
                              bImp.y - Math.abs(Math.cos(spread)) * bAge * 1.4 + 0.11 * bAge * bAge,
                            );
                            ctx.fillStyle = f % 3 === 0 ? '#fde047' : f % 2 === 0 ? '#fb923c' : '#ef4444';
                            ctx.beginPath();
                            ctx.arc(fx, fy, 2.2 + ((f + bAge) % 3) * 0.5, 0, Math.PI * 2);
                            ctx.fill();
                          }
                          ctx.restore();
                        }
                      }
                    }
                  }
                }
                if (
                  project.burst === 'fire' ||
                  (project.burst === 'clusters' &&
                    project.fireConfig?.enabled &&
                    (project.fireConfig.target ?? 'main') !== 'bit')
                ) {
                  const fireGens = Math.max(1, Math.min(20, Math.round(Number(project.fireConfig?.spread_generations ?? 6))));
                  const fireBurnFrames = Math.max(24, Math.min(90, Math.round((Number(project.fireConfig?.burn_time_ms ?? 1500)) / 40)));
                  if (blastAge < fireBurnFrames) {
                    const flameCount = Math.max(8, Math.min(24, fireGens * 2));
                    const alpha = Math.max(0, 1 - Math.max(0, blastAge - fireBurnFrames * 0.65) / (fireBurnFrames * 0.35));
                    ctx.save();
                    ctx.globalAlpha = alpha;
                    for (let f = 0; f < flameCount; f += 1) {
                      const spread = (f / Math.max(1, flameCount - 1) - 0.5) * 2.1;
                      const fx = imp.x + spread * blastAge * 2.3;
                      const fy = Math.min(
                        GROUND_Y - 2,
                        imp.y - Math.abs(Math.cos(spread)) * blastAge * 1.6 + 0.11 * blastAge * blastAge,
                      );
                      ctx.fillStyle = f % 3 === 0 ? '#fde047' : f % 2 === 0 ? '#fb923c' : '#ef4444';
                      ctx.beginPath();
                      ctx.arc(fx, fy, 2.5 + ((f + blastAge) % 3) * 0.6, 0, Math.PI * 2);
                      ctx.fill();
                    }
                    ctx.restore();
                  }
                }
              }
            }
          }
        }
      }

      // Contact Aura hit beams (source = weapon/round, target = struck worm)
      if (auraBeamCfg && auraBeamsRef.current.length > 0) {
        renderContactAuraBeams(ctx, auraBeamCfg, auraBeamsRef.current, {
          tick: ff,
          sheets: beamSheetsRef.current,
          tintCache: tintCacheRef.current,
        });
      }
      // Muzzle Emitter (`px_effects` exact 50 Hz sim anchored at muzzle)
      if (
        emitterCfg.enabled &&
        emitterCfg.anchor === 'muzzle' &&
        !emitterCfg.projectileExclusive
      ) {
        const aimT = Math.max(0, Math.min(1, 0.5 + effectiveAimDeg / 180));
        const radialA =
          aimT * Math.PI + ((Number(emitterCfg.radialAngle) || 0) * Math.PI) / 180;
        const s = Math.sin(radialA);
        const c = Math.cos(radialA);
        const emOffX = Number(emitterCfg.offsetX ?? 0);
        const emOffY = Number(emitterCfg.offsetY ?? 0);
        const mx =
          liveShooter.x +
          facing * s * emOffX +
          facing * c * emOffY +
          (Number(emitterCfg.posX) || 0) * facing;
        const my =
          liveShooter.y +
          c * emOffX -
          s * emOffY +
          (Number(emitterCfg.posY) || 0);
        const dirDeg = (Math.atan2(c, facing * s) * 180) / Math.PI;
        const phaseTick = ambientTick % 90;
        const mSim = stepEmitterToTick(
 emitterSimsRef.current,
 'muzzle',
 phaseTick,
 muzzleSig,
 () => createPxEmitterSim(emitterCfg, mx, my, dirDeg, 1337),
 (sim) => {
 stepPxEmitterSim(sim, emitterCfg, mx, my, 0, 0, dirDeg, false, true, 1337);
 },
 );
 activeEmitterSimIds.add('muzzle');
renderEmitterState(ctx, mSim, emitterCfg, fxAssets, tintCacheRef.current);
      }

      // Real Muzzle Flash overlay (`src/utils/muzzlePreview.ts`)
      if (muzzleCfg.enabled && shotTick >= 0 && muzzleDispatchAbs.length > 0) {
        const aimT = Math.max(0, Math.min(1, 0.5 + effectiveAimDeg / 180));
        const mp = computeMuzzlePoint(aimT, facing === 1, muzzleCfg.forward, muzzleCfg.side, muzzleCfg.lift);
        const ox = liveShooter.x + mp.x;
        const oy = liveShooter.y + mp.y;
 const dispatchSet = new Set(muzzleDispatchAbs);
 const maxT = Math.min(240, shotTick);
        const mState = stepMuzzleToTick(
 muzzleSimRef,
 maxT,
 muzzleSig,
 createMuzzleLiveState,
 dispatchSet,
 (state) => {
 if (muzzleCfg.mode === 'explosion') {
 spawnMuzzleBurst(state, muzzleCfg.burst, 0, 0);
 } else {
 spawnMuzzleParticles(state, muzzleCfg, 0, 0, mp.dirDeg, facing);
 }
 },
 (state) => stepMuzzleLiveState(state, muzzleCfg),
 );
 activeEmitterSimIds.add('muzzle');
 const muzzleBurstSheets: Record<string, HTMLImageElement> = {};
        if (beamSheetsRef.current.classic?.core) muzzleBurstSheets.beam = beamSheetsRef.current.classic.core;
        if (beamSheetsRef.current.classic?.glow) muzzleBurstSheets.glow = beamSheetsRef.current.classic.glow;
        if (starImgRef.current) muzzleBurstSheets.star = starImgRef.current;
        if (cloudImgRef.current) muzzleBurstSheets.cloud = cloudImgRef.current;
        if (blobImgRef.current) muzzleBurstSheets.orb = blobImgRef.current;

        drawMuzzleParticles(
          ctx,
          mState,
          muzzleCfg,
          muzzleSheetRef.current,
          sparkImgsRef.current,
          tintCacheRef.current,
          ox,
          oy,
        );
        drawMuzzleBursts(ctx, mState, muzzleBurstSheets, tintCacheRef.current, ox, oy);

      }

      // Drag affordance: a small amber ring around the grabbed or hovered
      // worm. It is canvas-only, so it adds no UI copy or translations.
      const ringWorm = draggingRef.current ?? hoverWormRef.current;
      if (ringWorm) {
        const point =
          ringWorm.kind === 'shooter'
            ? liveShooter
            : liveTargets.find((target) => target.id === ringWorm.id);
        if (point) {
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
          ctx.lineWidth = (draggingRef.current ? 1.8 : 1.3) / cam.zoom;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(point.x, point.y, 22, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Drop sims for entities that are no longer active so the cache cannot grow
 // without bound across a long editing session.
 for (const id of emitterSimsRef.current.keys()) {
 if (!activeEmitterSimIds.has(id)) emitterSimsRef.current.delete(id);
 }
 if (!activeEmitterSimIds.has('muzzle')) muzzleSimRef.current = null;
 if (standaloneBlastAgeRef.current >= 0) {
 // The manual Explode test plays where the weapon actually lands: a thrown
 // mine detonates at its landing point, not at the camera centre.
 const actorCurSample =
   isActorBase && activeActorPlan && shotTick >= 0
     ? activeActorPlan.samples[Math.min(activeActorPlan.samples.length - 1, Math.floor(shotTick))]
     : null;
 const blastX = actorCurSample
   ? Math.round(actorCurSample.x)
   : throwCfg && mineFlight
     ? mineFlight.landedX
     : Math.round(cam.cx);
 const blastY = actorCurSample
   ? Math.round(actorCurSample.y)
   : throwCfg && mineFlight
     ? mineFlight.landedY
     : Math.round(cam.cy);
 renderExplosionBurst(
 ctx,
 blastX,
 blastY,
 standaloneBlastAgeRef.current,
 { ...expCfg, enabled: true },
 fxAssets,
 tintCacheRef.current,
 standaloneBlastSeedRef.current,
 );
 }
 reportStatus(shotTick);
 ctx.restore();
    }, [
      project,
      theme,
      effectiveAimDeg,
      facing,
      showGrid,
      showGuides,
      showWall,
      posePreview,
      previewRole,
                 assetEpoch,
           viewportSize,
      beamPlan,
      projPlan,
      airPlan,
      hitscanRays,
      flamePuffs,
      meteors,
      isMelee,
      isSwingStage,
      isHitscan,
      isDrop,
      isFlame,
      isArmageddon,
      isTeleport,
      seqCfg,
      isActorBase,
      actorPlan,
      cursorTarget,
    ])
drawRef.current = drawStageFrame;

useEffect(() => {
 drawRef.current = drawStageFrame;
 dirtyRef.current = true;
}, [drawStageFrame]);

// Single imperative 50 Hz simulation and draw loop. React never re-renders
// because of playback, pan, zoom, or scrubbing.
useEffect(() => {
 let raf = 0;
 let last = performance.now();
 let acc = 0;
 const STEP_MS = 20;
 const tick = (now: number) => {
 const dt = Math.min(100, Math.max(0, now - last));
 last = now;
 const wantsTick = playingRef.current || standaloneBlastAgeRef.current >= 0;
 if (wantsTick) {
 acc += dt;
 let steps = 0;
 while (acc >= STEP_MS && steps < 3) {
 if (playingRef.current) {
 ambientTickRef.current += 1;
 const cur = shotTickRef.current;
 if (cur >= 0) {
 const next = cur + 1;
 shotTickRef.current = next >= cycleFramesRef.current ? (autoLoopRef.current ? 0 : -1) : next;
 } else if (autoLoopRef.current && !draggingRef.current && !shotHoldRef.current) {
 shotTickRef.current = 0;
 }
 }
 if (standaloneBlastAgeRef.current >= 0) {
 const nextAge = standaloneBlastAgeRef.current + 1;
 standaloneBlastAgeRef.current =
 nextAge >= standaloneBlastMaxFramesRef.current ? -1 : nextAge;
 }
 acc -= STEP_MS;
 steps += 1;
 dirtyRef.current = true;
 }
 if (steps >= 3) acc = 0;
 } else {
 acc = 0;
 }
 const c = camRef.current;
 const target = targetCamRef.current;
 const dx = target.cx - c.cx;
 const dy = target.cy - c.cy;
 const dz = target.zoom - c.zoom;
 if (Math.abs(dx) > 0.08 || Math.abs(dy) > 0.08 || Math.abs(dz) > 0.001) {
 c.cx += dx * 0.18;
 c.cy += dy * 0.18;
 c.zoom += dz * 0.18;
 camSnapshotRef.current = { cx: c.cx, cy: c.cy, zoom: c.zoom };
 dirtyRef.current = true;
 }
 if (dirtyRef.current) {
 dirtyRef.current = false;
 drawRef.current?.();
 }
 raf = window.requestAnimationFrame(tick);
 };
 raf = window.requestAnimationFrame(tick);
 return () => window.cancelAnimationFrame(raf);
}, []);
;

    return (
      <div
        ref={containerRef}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => {
          if (onDropThemeFiles && e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            setDragHover(true);
          }
        }}
        onDragLeave={() => setDragHover(false)}
        onDrop={(e) => {
          setDragHover(false);
          if (!onDropThemeFiles || !e.dataTransfer?.files?.length) return;
          e.preventDefault();
          onDropThemeFiles(Array.from(e.dataTransfer.files));
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button, input, select')) return;
          activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (activePointersRef.current.size === 2) {
            if (draggingRef.current) endWormDrag(true, false);
            const pts = Array.from(activePointersRef.current.values());
            const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
            const cx = (pts[0].x + pts[1].x) / 2;
            const cy = (pts[0].y + pts[1].y) / 2;
            pointerModeRef.current = 'pinch';
            gestureDirtyRef.current = { pan: false, zoom: false };
            pinchRef.current = {
              dist,
              cx,
              cy,
              origZoom: targetCamRef.current.zoom,
              origPanX: livePanRef.current.x,
              origPanY: livePanRef.current.y,
            };
            return;
          }
          const isPan = e.button === 1 || e.button === 2 || e.shiftKey;
          if (isPan) {
            pointerModeRef.current = 'pan';
            gestureDirtyRef.current = { pan: false, zoom: false };
            panStartRef.current = {
              clientX: e.clientX,
              clientY: e.clientY,
              origPanX: livePanRef.current.x,
              origPanY: livePanRef.current.y,
            };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            return;
          }
          const { wx, wy } = clientToWorld(e.clientX, e.clientY);
          const hit = hitTestWorm(layoutRef.current, wx, wy);
          if (hit) {
            pointerModeRef.current = 'worm';
            draggingRef.current = {
              ...hit,
              pointerId: e.pointerId,
              grabDx: wx - hit.x,
              grabDy: wy - hit.y,
              startClientX: e.clientX,
              startClientY: e.clientY,
              moved: false,
            };
            hoverWormRef.current = hit;
            setStageCursor('grabbing');
            try {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            } catch {
              // Synthetic pointers can reject capture; the drag still tracks moves.
            }
            dirtyRef.current = true;
            return;
          }
          pointerModeRef.current = isAirstrike || isTeleport ? 'cursor' : 'aim';
          updateAimOrCursorFromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (activePointersRef.current.has(e.pointerId)) {
            activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          }
          const drag = draggingRef.current;
          if (drag && drag.pointerId === e.pointerId) {
            if (!drag.moved) {
              const travel = Math.hypot(
                e.clientX - drag.startClientX,
                e.clientY - drag.startClientY,
              );
              if (travel < 3) return;
              drag.moved = true;
              shotTickRef.current = -1;
            }
            dragWormTo(drag, e.clientX, e.clientY);
            return;
          }
          if (pointerModeRef.current === 'pinch' && activePointersRef.current.size >= 2 && pinchRef.current) {
            const pts = Array.from(activePointersRef.current.values());
            const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
            const cx = (pts[0].x + pts[1].x) / 2;
            const cy = (pts[0].y + pts[1].y) / 2;
            const nextZoom = Math.max(
              0.25,
              Math.min(4.0, Number((pinchRef.current.origZoom * (dist / pinchRef.current.dist)).toFixed(2))),
            );
            const z = Math.max(0.25, pinchRef.current.origZoom);
            const dx = (cx - pinchRef.current.cx) / z;
            const dy = (cy - pinchRef.current.cy) / z;
            const nextPanX = Math.max(-480, Math.min(480, pinchRef.current.origPanX - dx));
            const nextPanY = Math.max(-280, Math.min(280, pinchRef.current.origPanY - dy));
            livePanRef.current = { x: nextPanX, y: nextPanY };
            const nextCx = lastCenterRef.current.cx + nextPanX;
            const nextCy = lastCenterRef.current.cy + nextPanY;
            targetCamRef.current = { cx: nextCx, cy: nextCy, zoom: nextZoom };
            camRef.current = { cx: nextCx, cy: nextCy, zoom: nextZoom };
            camSnapshotRef.current = { cx: nextCx, cy: nextCy, zoom: nextZoom };
            gestureDirtyRef.current = { pan: true, zoom: true };
            dirtyRef.current = true;
            return;
          }
          if (pointerModeRef.current === 'pan') {
            const z = Math.max(0.25, camRef.current.zoom);
            const dx = (e.clientX - panStartRef.current.clientX) / z;
            const dy = (e.clientY - panStartRef.current.clientY) / z;
            const nextPanX = Math.max(-480, Math.min(480, panStartRef.current.origPanX - dx));
            const nextPanY = Math.max(-280, Math.min(280, panStartRef.current.origPanY - dy));
            livePanRef.current = { x: nextPanX, y: nextPanY };
            const nextCx = lastCenterRef.current.cx + nextPanX;
            const nextCy = lastCenterRef.current.cy + nextPanY;
            targetCamRef.current = { cx: nextCx, cy: nextCy, zoom: targetCamRef.current.zoom };
            camRef.current = { cx: nextCx, cy: nextCy, zoom: camRef.current.zoom };
            camSnapshotRef.current = { cx: nextCx, cy: nextCy, zoom: camRef.current.zoom };
            gestureDirtyRef.current.pan = true;
            dirtyRef.current = true;
            return;
          }
          if (pointerModeRef.current === 'aim' || pointerModeRef.current === 'cursor') {
            updateAimOrCursorFromPointer(e.clientX, e.clientY);
          } else if (pointerModeRef.current === 'none' && activePointersRef.current.size === 0) {
            updateWormHover(e.clientX, e.clientY);
          }
        }}
        onPointerUp={(e) => {
          const drag = draggingRef.current;
          if (drag && drag.pointerId === e.pointerId) {
            dragWormTo(drag, e.clientX, e.clientY);
            endWormDrag(true, true);
          }
          if (gestureDirtyRef.current.pan || gestureDirtyRef.current.zoom) {
            const hadPan = gestureDirtyRef.current.pan;
            const hadZoom = gestureDirtyRef.current.zoom;
            gestureDirtyRef.current = { pan: false, zoom: false };
            onManualCameraChange?.();
            if (hadZoom) onCameraZoomChange(targetCamRef.current.zoom);
            if (hadPan) onCameraPanChange({ ...livePanRef.current });
          }
          activePointersRef.current.delete(e.pointerId);
          if (activePointersRef.current.size < 2) {
            pinchRef.current = null;
            if (pointerModeRef.current === 'pinch') pointerModeRef.current = 'none';
          }
          if (activePointersRef.current.size === 0) {
            pointerModeRef.current = 'none';
            updateWormHover(e.clientX, e.clientY);
          }
        }}
        onPointerCancel={(e) => {
          if (draggingRef.current && draggingRef.current.pointerId === e.pointerId) {
            endWormDrag(true, false);
          }
          if (gestureDirtyRef.current.pan || gestureDirtyRef.current.zoom) {
            const hadPan = gestureDirtyRef.current.pan;
            const hadZoom = gestureDirtyRef.current.zoom;
            gestureDirtyRef.current = { pan: false, zoom: false };
            onManualCameraChange?.();
            if (hadZoom) onCameraZoomChange(targetCamRef.current.zoom);
            if (hadPan) onCameraPanChange({ ...livePanRef.current });
          }
          activePointersRef.current.delete(e.pointerId);
          pinchRef.current = null;
          pointerModeRef.current = 'none';
        }}
        onPointerLeave={(e) => {
          if (
            pointerModeRef.current !== 'pan' &&
            pointerModeRef.current !== 'pinch' &&
            pointerModeRef.current !== 'worm'
          ) {
            activePointersRef.current.delete(e.pointerId);
            pointerModeRef.current = 'none';
            hoverWormRef.current = null;
            setStageCursor('crosshair');
            dirtyRef.current = true;
          }
        }}
        className={`relative select-none overflow-hidden touch-none ${className}`}
        style={{ backgroundColor: theme.skyTop ?? '#071222' }}
      >
        <canvas
          ref={canvasRef}
          style={{ imageRendering: 'pixelated' }}
          className="block h-full w-full cursor-crosshair touch-none"
        />

        {dragHover && (
          <div className="pointer-events-none absolute inset-4 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-amber-400 bg-stone-950/70 backdrop-blur-xs">
            <div className="rounded-xl bg-stone-900/95 px-5 py-3 text-center text-xs font-semibold text-amber-300 shadow-xl">{__t("Drop WA level.dir, theme folder, or PNG map to hot-swap stage backdrop")}</div>
          </div>
        )}
      </div>
    );
  },
));
UnifiedStageCanvas.displayName = 'UnifiedStageCanvas';
