import type { PackArtAsset, WeaponProject } from '../types/weapon';
import { recordField } from './recordField';

/**
 * Convert a WA record's native particle trail (`missile.trail.*`,
 * `clusters.bit.trail.*`, ...) into the WA puff parameters the previews
 * simulate. Returns null when the record has no visible trail (disabled, no
 * sprite, or zero density).
 *
 * WA's native trail is not the builder's brush particle: each 50 Hz frame the
 * emit accumulator grows by `power / 25` and spawns that many puffs at the
 * missile's centre. A puff drifts with a random velocity of up to +/- 0.5 px a
 * frame and plays its vertical strip once at `speed * 0x147A / 100 / 65536`
 * progress a frame. It never inherits the missile's velocity, never turns
 * along the trajectory and never rotates.
 */
export interface NativeRecordTrail {
  /** Raw record power: puffs emitted per 50 Hz frame = power / 25. */
  power: number;
  /** Raw record speed: scales the puff animation progress. */
  speed: number;
  /** Vertical strip frame count. */
  frames: number;
}

/** WA's 16.16 animation step scale (`0x50BAB4`). */
const WA_TRAIL_ANIM_SCALE = 0x147a;
/** WA clamps a zero-speed trail animation to 1/500 progress a frame. */
const MIN_TRAIL_ANIM_RATE = 1 / 500;
const NATIVE_TRAIL_CAP = 512;

export function nativeTrailAnimRate(speed: number): number {
  const s = Number.isFinite(speed) ? speed : 0;
  return Math.max((s * WA_TRAIL_ANIM_SCALE) / 100 / 65536, MIN_TRAIL_ANIM_RATE);
}

export function nativeRecordTrail(
  project: WeaponProject,
  prefix: string,
  asset: PackArtAsset | undefined,
  stockMeta?: { frames: number; fps: number } | null,
): NativeRecordTrail | null {
  const hasPack = !!asset?.previewUrl;
  const hasStock = !!stockMeta;
  if (!hasPack && !hasStock) return null;
  // The main trail has an explicit editor switch. A cluster trail is driven
  // by the record's trail block, so a sheet or stock sprite with power > 0 is enough.
  const enabled = recordField(project, `${prefix}.enabled`, undefined);
  if (enabled === false) return null;
  const clustlet = project.body?.clustlet;
  const fallbackPower =
    prefix === 'clusters.bit.trail'
      ? Number(clustlet?.trail_power ?? 0)
      : prefix === 'clusters.bit.homing.trail'
        ? Number(clustlet?.homing_trail_power ?? 0)
        : prefix.startsWith('clusters.')
          ? 0
          : 25;
  const fallbackSpeed =
    prefix === 'clusters.bit.trail'
      ? Number(clustlet?.trail_speed ?? 250)
      : prefix === 'clusters.bit.homing.trail'
        ? Number(clustlet?.homing_trail_speed ?? 250)
        : 250;
  const power = Number(recordField(project, `${prefix}.power`, fallbackPower));
  const speed = Number(recordField(project, `${prefix}.speed`, fallbackSpeed));
  if (!(power > 0)) return null;
  const frames = hasPack ? (asset?.frames ?? 1) : (stockMeta?.frames ?? 1);
  return {
    power: Number.isFinite(power) ? power : 25,
    speed: Number.isFinite(speed) ? speed : 250,
    frames: Math.max(1, Math.round(frames)),
  };
}

export interface NativeTrailPool {
  n: number;
  x: number[];
  y: number[];
  vx: number[];
  vy: number[];
  phase: number[];
  acc: number;
  now: number;
  seed: number;
  head: number;
}

export function emptyNativeTrailPool(): NativeTrailPool {
  return {
    n: 0,
    x: [],
    y: [],
    vx: [],
    vy: [],
    phase: [],
    acc: 0,
    now: 0,
    seed: 0x9e3779b9,
    head: 0,
  };
}

export function resetNativeTrailPool(pool: NativeTrailPool): void {
  pool.n = 0;
  pool.acc = 0;
  pool.now = 0;
  pool.seed = 0x9e3779b9;
  pool.head = 0;
}

function poolRandom(pool: NativeTrailPool): number {
  pool.seed = (Math.imul(pool.seed, 1664525) + 1013904223) >>> 0;
  return pool.seed / 4294967296;
}

function spawnNativePuff(pool: NativeTrailPool, x: number, y: number, zoom: number): void {
  const i = pool.n < NATIVE_TRAIL_CAP ? pool.n++ : pool.head;
  if (i === pool.head && pool.n >= NATIVE_TRAIL_CAP) {
    pool.head = (pool.head + 1) % NATIVE_TRAIL_CAP;
  }
  // WA gives each puff a drift of up to half a pixel a frame each way.
  pool.x[i] = x;
  pool.y[i] = y;
  pool.vx[i] = (poolRandom(pool) - 0.5) * zoom;
  pool.vy[i] = (poolRandom(pool) - 0.5) * zoom;
  pool.phase[i] = 0;
}

/**
 * Advance one 50 Hz frame: existing puffs drift and age out at phase 1, then
 * new puffs spawn at the missile position for this frame's accumulator.
 */
export function stepNativeTrail(
  pool: NativeTrailPool,
  trail: NativeRecordTrail,
  x: number,
  y: number,
  zoom: number,
  emit = true,
): void {
  pool.now += 1;
  const animRate = nativeTrailAnimRate(trail.speed);
  let i = 0;
  while (i < pool.n) {
    const phase = pool.phase[i] + animRate;
    if (phase >= 1) {
      const last = pool.n - 1;
      if (i !== last) {
        pool.x[i] = pool.x[last];
        pool.y[i] = pool.y[last];
        pool.vx[i] = pool.vx[last];
        pool.vy[i] = pool.vy[last];
        pool.phase[i] = pool.phase[last];
      }
      pool.n = last;
    } else {
      pool.phase[i] = phase;
      pool.x[i] += pool.vx[i];
      pool.y[i] += pool.vy[i];
      i += 1;
    }
  }
  if (!emit) return;
  const rate = trail.power / 25;
  if (!(rate > 0)) return;
  const acc = pool.acc + rate;
  const count = Math.floor(acc);
  pool.acc = acc - count;
  for (let k = 0; k < count && k < 32; k += 1) {
    spawnNativePuff(pool, x, y, zoom);
  }
}

export function nativeTrailFrameIndex(phase: number, frames: number): number {
  const count = Math.max(1, Math.round(frames || 1));
  const clamped = Math.max(0, Math.min(0.999999, phase));
  return Math.max(0, Math.min(count - 1, Math.floor(clamped * count)));
}

function sheetDims(source: HTMLImageElement | null | undefined): {
  w: number;
  h: number;
} {
  if (!source) return { w: 0, h: 0 };
  const w = source.naturalWidth > 0 ? source.naturalWidth : source.width;
  const h = source.naturalHeight > 0 ? source.naturalHeight : source.height;
  return w > 0 && h > 0 ? { w, h } : { w: 0, h: 0 };
}

function drawNativePuff(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  phase: number,
  frames: number,
  source: HTMLImageElement | null | undefined,
  dims: { w: number; h: number },
  zoom: number,
): void {
  if (dims.w > 0 && dims.h > 0) {
    const cellH = Math.max(1, dims.h / frames);
    const frame = nativeTrailFrameIndex(phase, frames);
    const w = dims.w * zoom;
    const h = cellH * zoom;
    ctx.drawImage(source!, 0, frame * cellH, dims.w, cellH, px - w / 2, py - h / 2, w, h);
    return;
  }
  const alpha = Math.max(0, 1 - phase);
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.arc(px, py, 3 * zoom, 0, Math.PI * 2);
  ctx.fill();
}

export function drawNativeTrail(
  ctx: CanvasRenderingContext2D,
  pool: NativeTrailPool,
  trail: NativeRecordTrail,
  source: HTMLImageElement | null | undefined,
  zoom: number,
): void {
  if (pool.n === 0) return;
  const frames = Math.max(1, Math.round(trail.frames || 1));
  const dims = sheetDims(source);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  for (let i = 0; i < pool.n; i += 1) {
    const phase = Math.max(0, Math.min(0.999999, pool.phase[i]));
    drawNativePuff(ctx, pool.x[i], pool.y[i], phase, frames, source, dims, zoom);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function hash01(seed: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Stateless native trail for the stage trajectory: re-simulates the puffs
 * emitted on frames `localFrame - age` from the stored path points. Only
 * positions are used, so the trail cannot inherit the curve's tangent.
 */
export function renderNativeTrailParticles(
  ctx: CanvasRenderingContext2D,
  traj: ReadonlyArray<{ x: number; y: number }>,
  localFrame: number,
  impactIdx: number,
  trail: NativeRecordTrail,
  source: HTMLImageElement | null | undefined,
  zoom = 1,
): void {
  if (localFrame < 0 || traj.length === 0) return;
  const rate = trail.power / 25;
  if (!(rate > 0)) return;
  const animRate = nativeTrailAnimRate(trail.speed);
  const maxAge = Math.max(1, Math.ceil(1 / animRate));
  const lastSpawn = Math.min(localFrame, Math.floor(impactIdx));
  const firstSpawn = Math.max(0, localFrame - (maxAge - 1));
  if (lastSpawn < firstSpawn) return;
  const frames = Math.max(1, Math.round(trail.frames || 1));
  const dims = sheetDims(source);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  for (let sf = firstSpawn; sf <= lastSpawn; sf += 1) {
    const origin = traj[Math.min(traj.length - 1, sf)];
    if (!origin) continue;
    const count = Math.floor((sf + 1) * rate) - Math.floor(sf * rate);
    if (count <= 0) continue;
    const age = localFrame - sf;
    const phase = age * animRate;
    if (phase >= 1) continue;
    for (let j = 0; j < count; j += 1) {
      const seed = sf * 131 + j * 37 + 17;
      const vx = (hash01(seed) - 0.5) * zoom;
      const vy = (hash01(seed + 101) - 0.5) * zoom;
      const px = origin.x + vx * age;
      const py = origin.y + vy * age;
      drawNativePuff(ctx, px, py, phase, frames, source, dims, zoom);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}
