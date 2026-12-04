import type {
  BeamArtStyle,
  EmitterConfig,
  ExplosionEffectConfig,
  FlightTrailConfig,
  RibbonTrailConfig,
  TerrainStampConfig,
} from '../../types/weapon';
import { hexToRgb, mergeFlightTrailConfig, rgbToHex } from '../../data/flightTrail';
import {
  drawPxExplosionBurst,
  pxRainbowHex,
  type PxExplosionSheets,
} from '../../utils/previewRenderers/pxExplosionRenderer';
import {
  drawPxRibbonTrail,
  type PxTrailSheets,
} from '../../utils/previewRenderers/pxRibbonTrailRenderer';
import {
  drawPxEmitterState,
  type PxEmitterSim,
} from '../../utils/previewRenderers/pxEmitterEngine';
import { normalizeTintHex, quantizeTintHex } from '../../utils/sheetTint';
import { GROUND_Y, TARGET_WORMS, type StageTargetWorm } from '../types';
import type { TrajPoint } from '../sim/projectileSim';

const DEFAULT_MERGED_FLIGHT_TRAIL = mergeFlightTrailConfig();
const mergedFlightTrailCache = new WeakMap<object, FlightTrailConfig>();

function resolveFlightTrail(rawCfg: FlightTrailConfig | undefined): FlightTrailConfig {
 if (!rawCfg) return DEFAULT_MERGED_FLIGHT_TRAIL;
 const hit = mergedFlightTrailCache.get(rawCfg);
 if (hit) return hit;
 const cfg = resolveFlightTrail(rawCfg);
 mergedFlightTrailCache.set(rawCfg, cfg);
 return cfg;
}

export interface FxAssetImages {
  beam: Partial<Record<BeamArtStyle, { core?: HTMLImageElement; glow?: HTMLImageElement }>>;
  star?: HTMLImageElement | null;
  cloud?: HTMLImageElement | null;
  blob?: HTMLImageElement | null;
  sparks: HTMLImageElement[];
  muzzleSheet?: HTMLImageElement | null;
  flightTrailSheet?: HTMLImageElement | null;
  stampSheet?: HTMLImageElement | null;
}

export function toPxExplosionSheets(assets: FxAssetImages): PxExplosionSheets {
  return {
    beam: assets.beam.classic?.core,
    glow: assets.beam.classic?.glow,
    beam_soft: assets.beam.soft?.core,
    glow_soft: assets.beam.soft?.glow,
    beam_plasma: assets.beam.plasma?.core,
    glow_plasma: assets.beam.plasma?.glow,
    orb: assets.blob,
    star: assets.star,
    cloud: assets.cloud,
  };
}

function toPxTrailSheets(assets: FxAssetImages): PxTrailSheets {
  return {
    beam: assets.beam.classic?.core,
    glow: assets.beam.classic?.glow,
    beam_soft: assets.beam.soft?.core,
    glow_soft: assets.beam.soft?.glow,
    beam_plasma: assets.beam.plasma?.core,
    glow_plasma: assets.beam.plasma?.glow,
  };
}

function hash01(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function lerpColorHex(hexA: string, hexB: string, t: number): string {
  if (!hexB.trim()) return hexA;
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const u = Math.max(0, Math.min(1, t));
  return quantizeTintHex(
    rgbToHex(
      a.r + (b.r - a.r) * u,
      a.g + (b.g - a.g) * u,
      a.b + (b.b - a.b) * u,
    ),
  );
}

/**
 * Renders the Ribbon Trail (`wf-lib/effects/trail`) along sampled trajectory
 * points using the exact `RibbonTrailPreview.tsx` algorithm (straight, electric,
 * wavy, dual-strand helix, seam-bleed quad strip, classic/soft/plasma sheets).
 */
export function renderRibbonTrail(
  ctx: CanvasRenderingContext2D,
  traj: TrajPoint[],
  localFrame: number,
  impactIdx: number,
  cfg: RibbonTrailConfig,
  assets: FxAssetImages,
  tintCache: Map<string, HTMLCanvasElement>,
): void {
  const maxPts = Math.max(2, Math.min(64, Math.round(cfg.max || 12)));
  const every = Math.max(1, Math.min(10, Math.round(cfg.every || 2)));
  const vanish = Math.max(1, Math.min(10, Math.round(cfg.vanish || 2)));

   const sampled: { x: number; y: number; idx: number }[] = [];
 const capFrame = Math.min(localFrame, impactIdx);
 for (let f = 1; f <= capFrame; f += 1) {
 if (f % every === 0) {
 const pt = traj[Math.min(traj.length - 1, f)];
 if (pt) sampled.push({ x: pt.x, y: pt.y, idx: f });
 }
 }
 if (localFrame <= impactIdx) {
 const head = traj[Math.min(traj.length - 1, localFrame)];
 if (head && (sampled.length === 0 || sampled[sampled.length - 1].idx !== localFrame)) {
 sampled.push({ x: head.x, y: head.y, idx: localFrame });
 }
 }
 const tailStart = Math.max(0, sampled.length - maxPts);
 let visible = tailStart > 0 ? sampled.slice(tailStart) : sampled;
 if (localFrame > impactIdx) {
 const shedCount = Math.floor((localFrame - impactIdx) / vanish);
 visible = visible.slice(shedCount);
 }
if (visible.length < 2) return;

  drawPxRibbonTrail(ctx, {
    points: visible,
    tick: localFrame,
    config: cfg,
    sheets: toPxTrailSheets(assets),
    tintCache,
  });
}

/**
 * Renders Flight Particle Trail (`wfws_trail`) deterministically along a trajectory.
 */
export function renderFlightParticles(
  ctx: CanvasRenderingContext2D,
  traj: TrajPoint[],
  localFrame: number,
  impactIdx: number,
  rawCfg: FlightTrailConfig | undefined,
  assets: FxAssetImages,
): void {
  const cfg = mergeFlightTrailConfig(rawCfg);
  if (!cfg.enabled) return;

  const every = Math.max(1, Math.round(40 / Math.max(4, cfg.power || 25)));
  const life = Math.max(2, Math.round(cfg.lifeFrames || 24));
  const burst = (cfg.power || 0) >= 40 ? 2 : 1;
  const maxSpawnFrame = Math.min(localFrame, impactIdx);
 const minSf = Math.max(0, localFrame - life);
 const firstSf = Math.ceil(minSf / every) * every;

  ctx.save();
  ctx.globalCompositeOperation = cfg.blend === 'add' ? 'lighter' : 'source-over';
  ctx.imageSmoothingEnabled = false;

  for (let sf = firstSf; sf <= maxSpawnFrame; sf += every) {
    const age = localFrame - sf;
    if (age < 0 || age >= life) continue;
    const origin = traj[Math.min(traj.length - 1, sf)];
    if (!origin) continue;

    const u = age / life;
    const scale = cfg.scaleStart + (cfg.scaleEnd - cfg.scaleStart) * u;
    const alpha = Math.max(0, Math.min(1, cfg.alphaStart + (cfg.alphaEnd - cfg.alphaStart) * u));
    if (alpha <= 0.01) continue;

    for (let b = 0; b < burst; b += 1) {
      const seed = sf * 131 + b * 37;
      const spread = ((hash01(seed) - 0.5) * 2 * (cfg.spreadDeg || 0) * Math.PI) / 180;
      const backAng = Math.atan2(-origin.vy, -origin.vx) + spread;
      const spd = ((cfg.speed || 0) / 36) * (0.7 + hash01(seed + 7) * 0.6);
      const jitter = cfg.jitterPx || 0;
      const px =
        origin.x +
        Math.cos(backAng) * spd * age +
        (hash01(seed + 19) - 0.5) * jitter * 2;
      const py =
        origin.y +
        Math.sin(backAng) * spd * age +
        0.5 * ((cfg.gravity || 0) * 0.04) * age * age +
        (hash01(seed + 29) - 0.5) * jitter * 2;

      const sheet = assets.flightTrailSheet;
      ctx.globalAlpha = alpha;
      if (sheet && sheet.complete && sheet.naturalWidth > 0) {
        const frames = Math.max(1, Math.round(cfg.frames || 1));
        const cw = sheet.naturalWidth;
        const ch = sheet.naturalHeight / frames;
        const fIdx = Math.min(frames - 1, (cfg.startFrame || 0) + Math.floor(u * Math.max(1, frames - (cfg.startFrame || 0))));
        const dw = cw * scale;
        const dh = ch * scale;
        ctx.drawImage(sheet, 0, fIdx * ch, cw, ch, px - dw / 2, py - dh / 2, dw, dh);
      } else {
        const col = cfg.rainbow
          ? pxRainbowHex(sf + age)
          : lerpColorHex(cfg.color, cfg.colorEnd, u);
        ctx.fillStyle = col;
        const r = Math.max(1.2, 4.5 * scale);
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

/**
 * Renders SDK-faithful `ExplosionEffectConfig` (`fx.burst` / `custom_explosion`)
 * at `(ix, iy)` using the exact `ExplosionPreview.tsx` algorithm.
 */
export function renderExplosionBurst(
  ctx: CanvasRenderingContext2D,
  ix: number,
  iy: number,
  age: number,
  cfg: ExplosionEffectConfig,
  assets: FxAssetImages,
  tintCache: Map<string, HTMLCanvasElement>,
  seed = 1337,
): void {
  drawPxExplosionBurst(ctx, {
    cx: ix,
    cy: iy,
    scale: 1,
    frame: age,
    seed,
    config: cfg,
    sheets: toPxExplosionSheets(assets),
    tintCache,
  });
}

/**
 * Renders live `PxEmitterSim` (`fx.emitter`) using the exact `EmitterPreview.tsx` engine.
 */
export function renderEmitterState(
  ctx: CanvasRenderingContext2D,
  sim: PxEmitterSim,
  cfg: EmitterConfig,
  assets: FxAssetImages,
  tintCache: Map<string, HTMLCanvasElement>,
): void {
  drawPxEmitterState(ctx, {
    sim,
    cfg,
    sheets: toPxExplosionSheets(assets),
    sparks: assets.sparks,
    tintCache,
  });
}

/**
 * Renders `wa.land.stamp` embedded at impact point `(ix, iy)`.
 */
export function renderTerrainStampAt(
  ctx: CanvasRenderingContext2D,
  ix: number,
  iy: number,
  vx: number,
  vy: number,
  stamp: TerrainStampConfig,
  stampImg: HTMLImageElement | null | undefined,
  showGuides: boolean,
  camZoom: number,
  targets: StageTargetWorm[] = TARGET_WORMS,
): void {
  if (!stamp.enabled) return;

  const clearance = Math.max(0, Number(stamp.wormClearance) || 0);
  if (clearance > 0) {
    const blocked = targets.some(
      (w) => Math.abs(w.x - ix) <= clearance && Math.abs(w.y - iy) <= clearance,
    );
    if (blocked) {
      if (showGuides) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.75)';
        ctx.lineWidth = 1.2 / camZoom;
        ctx.strokeRect(ix - clearance, iy - clearance, clearance * 2, clearance * 2);
        ctx.restore();
      }
      return;
    }
  }

  const angleRad = stamp.onImpact
    ? Math.atan2(vy, vx) + Math.PI / 2
    : ((stamp.fixedAngle || 0) * Math.PI) / 180;

  ctx.save();
  ctx.translate(ix, Math.min(GROUND_Y + 8, iy));

  const soften = Math.max(2, Math.min(32, Number(stamp.soften) || 6));
  ctx.fillStyle =
    stamp.blend === 'mix' ? 'rgba(56, 70, 96, 0.45)' : 'rgba(35, 45, 65, 0.55)';
  ctx.beginPath();
  ctx.arc(0, 0, 10 + soften * 0.45, 0, Math.PI * 2);
  ctx.fill();

  if (stampImg && stampImg.complete && stampImg.naturalWidth > 0) {
    const frames = Math.max(
      1,
      stamp.sheet?.frames || Math.round(stampImg.naturalHeight / Math.max(1, stampImg.naturalWidth)),
    );
    const cw = stampImg.naturalWidth;
    const ch = stampImg.naturalHeight / frames;
    const normDeg = (((angleRad * 180) / Math.PI) % 360 + 360) % 360;
    const frameIdx = frames > 1 ? Math.round((normDeg / 360) * frames) % frames : 0;
    if (frames === 1) ctx.rotate(angleRad);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = stamp.trueColour ? 1 : 0.88;
    ctx.drawImage(stampImg, 0, frameIdx * ch, cw, ch, -cw / 2, -ch / 2, cw, ch);
  } else {
    ctx.rotate(angleRad);
    ctx.fillStyle = stamp.trueColour ? '#e2e8f0' : '#94a3b8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-2.5, -24, 5, 36);
    ctx.strokeRect(-2.5, -24, 5, 36);
    ctx.beginPath();
    ctx.moveTo(0, -32);
    ctx.lineTo(6.5, -22);
    ctx.lineTo(-6.5, -22);
    ctx.closePath();
    ctx.fillStyle = stamp.trueColour ? '#fbbf24' : '#cbd5e1';
    ctx.fill();
    ctx.fillStyle = stamp.trueColour ? '#38bdf8' : '#64748b';
    ctx.fillRect(-8, 6, 16, 4);
  }
  ctx.restore();
}

export { normalizeTintHex };
