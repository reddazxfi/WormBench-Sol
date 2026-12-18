import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t as __t } from '../i18n';
import type { FlightTrailConfig, MissileAnimType } from '../types/weapon';
import { hexToRgb, rgbToHex } from '../data/flightTrail';
import { DEFAULT_ROAM_TILT } from '../data/spriteBuilder';
import { completionFrame, nativeDirectionFrame, recordAnimationFrameIdx, stepRecordAnimationRot } from '../stage/render/flightSpriteRenderer';
import { resolvePreviewSpriteStrip } from '../utils/sheetFrames';
import { getCachedCanvas, quantizeTintHex, setCachedCanvas } from '../utils/sheetTint';
import {
  drawNativeTrail,
  emptyNativeTrailPool,
  resetNativeTrailPool,
  stepNativeTrail,
  type NativeRecordTrail,
  type NativeTrailPool,
} from '../utils/nativeTrail';

export type CloseInPreviewRole = 'primary' | 'clusters' | 'homing' | 'homing_bit' | 'roam' | 'dig';

export interface CloseInFlightPreviewProps {
  /** Active animation mode, or null when the role uses a native WA record strip. */
  anim: MissileAnimType | null;
  frames: number;
  pingpong: boolean;
  playToCompletion?: boolean;
  fuseMs?: number;
  animSpeed: number;
  spinRate: number;
  scale: number;
  mirror: boolean;
  sheetUrl?: string;
  /** Native record strips use WA animation modes 0..6 instead of builder curves. */
  nativeRecordAnim?: number;
  nativeStockStrip?: boolean;
  nativeUpright?: boolean;
  nativeRoamDirection?: boolean;
  nativeDirectionFrames?: number;
  /** Default pixel art when there is no uploaded sheet yet. */
  defaultArtUrl?: string;
  role: CloseInPreviewRole;
  roleLabel: string;
  angleOffset?: number;
  offsetX: number;
  offsetY: number;
  globalSize: number;
  roamTilt?: { up?: number; down?: number; rest?: number };
  trail?: FlightTrailConfig | null;
  nativeTrail?: NativeRecordTrail | null;
  trailSheetUrl?: string;
  nativeTrailSheetUrl?: string;
}

const STEP = 1 / 50;

interface Pool {
  n: number;
  x: number[];
  y: number[];
  vx: number[];
  vy: number[];
  age: number[];
  life: number[];
  rot: number[];
  spin: number[];
  frame0: number[];
  acc: number;
  now: number;
  seed: number;
}

const emptyPool = (): Pool => ({
  n: 0,
  x: [],
  y: [],
  vx: [],
  vy: [],
  age: [],
  life: [],
  rot: [],
  spin: [],
  frame0: [],
  acc: 0,
  now: 0,
  seed: 0x9e3779b9,
});

/** A short, looping flight loop sized to keep the sprite on screen at 1:1. */
const HALF_W = 35;
const HALF_H = 28;

const PATH_PERIOD = 6;

function pathVelocity(t: number): { x: number; y: number; vx: number; vy: number } {
  const w = (Math.PI * 2) / PATH_PERIOD;
  const x = Math.sin(t * w) * HALF_W;
  const y = Math.sin(t * w * 2) * HALF_H;
  const vx = Math.cos(t * w) * HALF_W * w;
  const vy = Math.cos(t * w * 2) * HALF_H * 2 * w;
  return { x, y, vx, vy };
}

const spawnParticles = (
  pool: Pool,
  trail: FlightTrailConfig,
  x: number,
  y: number,
  vx: number,
  vy: number,
  headingDeg: number,
  facing: number,
  zoom: number,
) => {
  const rng = () => {
    pool.seed = (Math.imul(pool.seed, 1664525) + 1013904223) >>> 0;
    return pool.seed / 4294967296;
  };
  const r = rng();
  const r2 = rng();
  const r3 = rng();
  let ox = trail.offsetX;
  const oy = trail.offsetY;
  if (facing < 0) ox = -ox;
  const heading = (headingDeg * Math.PI) / 180;
  const hc = Math.cos(heading);
  const hs = Math.sin(heading);
  let sx = x + (ox * hc - oy * hs) * zoom;
  let sy = y + (ox * hs + oy * hc) * zoom;
  if (trail.jitterPx > 0) {
    const ja = r2 * Math.PI * 2;
    const jr = r3 * trail.jitterPx * zoom;
    sx += Math.cos(ja) * jr;
    sy += Math.sin(ja) * jr;
  }
  const speed2 = vx * vx + vy * vy;
  const baseAng = speed2 > 0.000001 ? Math.atan2(-vy, -vx) : heading + Math.PI;
  const spread = (trail.spreadDeg * Math.PI) / 180;
  const ang = baseAng + (r - 0.5) * spread;
  const mag = (trail.speed / 100) * (0.7 + 0.6 * r2) * zoom;
  const pvx = vx * trail.inheritVel * zoom + Math.cos(ang) * mag;
  const pvy = vy * trail.inheritVel * zoom + Math.sin(ang) * mag;
  let prot = 0;
  if (trail.rotateMode === 'random') prot = r * Math.PI * 2;
  else if (trail.rotateMode === 'align') prot = ang;
  else if (trail.rotateMode === 'missile') prot = heading;
  const spin = (trail.spinMin + (trail.spinMax - trail.spinMin) * r3) * (Math.PI / 180);
  let life = Math.round(trail.lifeFrames * (1 + (r2 * 2 - 1) * trail.lifeJitter));
  if (life < 2) life = 2;
  if (life > 180) life = 180;
  const i = pool.n < trail.maxParticles ? pool.n++ : 0;
  pool.x[i] = sx;
  pool.y[i] = sy;
  pool.vx[i] = pvx;
  pool.vy[i] = pvy;
  pool.age[i] = 0;
  pool.life[i] = life;
  pool.rot[i] = prot;
  pool.spin[i] = spin;
  const startFrame = Math.max(0, Math.min(trail.frames - 1, Math.round(trail.startFrame ?? 0)));
  const usableFrames = Math.max(1, trail.frames - startFrame);
  pool.frame0[i] = usableFrames > 1 ? Math.floor(rng() * usableFrames) : 0;
};

function stepStoryTrail(
  pool: Pool,
  trail: FlightTrailConfig,
  x: number,
  y: number,
  vx: number,
  vy: number,
  headingDeg: number,
  facing: number,
  zoom: number,
  emit: boolean,
) {
  pool.now += 1;
  let i = 0;
  while (i < pool.n) {
    const age = pool.age[i] + 1;
    if (age >= pool.life[i]) {
      const last = pool.n - 1;
      if (i !== last) {
        pool.x[i] = pool.x[last];
        pool.y[i] = pool.y[last];
        pool.vx[i] = pool.vx[last];
        pool.vy[i] = pool.vy[last];
        pool.age[i] = pool.age[last];
        pool.life[i] = pool.life[last];
        pool.rot[i] = pool.rot[last];
        pool.spin[i] = pool.spin[last];
        pool.frame0[i] = pool.frame0[last];
      }
      pool.n = last;
    } else {
      pool.age[i] = age;
      pool.vx[i] *= trail.drag;
      pool.vy[i] = pool.vy[i] * trail.drag + trail.gravity * zoom;
      pool.x[i] += pool.vx[i];
      pool.y[i] += pool.vy[i];
      pool.rot[i] += pool.spin[i];
      i += 1;
    }
  }
  if (!emit) return;
  const rate = trail.power / 25;
  if (rate <= 0) return;
  const acc = pool.acc + rate;
  const count = Math.floor(acc);
  pool.acc = acc - count;
  for (let k = 0; k < count && k < 32; k += 1) {
    spawnParticles(pool, trail, x, y, vx, vy, headingDeg, facing, zoom);
  }
}

const drawStoryTrail = (
  ctx: CanvasRenderingContext2D,
  pool: Pool,
  trail: FlightTrailConfig,
  source: HTMLImageElement | null,
  sourceKey: string,
  tintCache: Map<string, HTMLCanvasElement>,
  puff: HTMLCanvasElement,
  zoom: number,
) => {
  if (pool.n === 0) return;
  const img = source || puff;
  const srcW =
    source && source.naturalWidth > 0 ? source.naturalWidth : source ? source.width : 16;
  const srcH =
    source && source.naturalHeight > 0 ? source.naturalHeight : source ? source.height : 16;
  const cellW = Math.max(1, Math.min(trail.cellW, srcW));
  const cellH = Math.max(1, Math.min(trail.cellH, Math.floor(srcH / trail.frames) || 1));
  const frames = Math.max(1, Math.min(trail.frames, Math.floor(srcH / cellH) || 1));
  const startFrame = Math.max(0, Math.min(frames - 1, Math.round(trail.startFrame ?? 0)));
  const usableFrames = Math.max(1, frames - startFrame);
  const c0 = hexToRgb(trail.color);
  const c1 = trail.colorEnd ? hexToRgb(trail.colorEnd) : c0;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = trail.blend === 'add' ? 'lighter' : 'source-over';
  for (let i = 0; i < pool.n; i += 1) {
    const age = pool.age[i];
    const t = Math.max(0, Math.min(1, age / pool.life[i]));
    const scale = trail.scaleStart + (trail.scaleEnd - trail.scaleStart) * t;
    const w = cellW * scale * zoom;
    const h = cellH * scale * zoom;
    const alpha = Math.max(0, Math.min(1, trail.alphaStart + (trail.alphaEnd - trail.alphaStart) * t));
    if (alpha <= 0 || w < 0.5 || h < 0.5) continue;
    const q = Math.round(t * 8) / 8;
    const color = trail.rainbow
      ? hueHex((Math.floor((pool.now * 0.04 + i * 0.02) * 24) / 24) % 1)
      : rgbToHex(
          c0.r + (c1.r - c0.r) * q,
          c0.g + (c1.g - c0.g) * q,
          c0.b + (c1.b - c0.b) * q,
        );
    let frameIndex = startFrame;
    if (usableFrames > 1) {
      if (trail.playMode === 'loop') {
        frameIndex = startFrame + (Math.floor((age / 50) * trail.fps) % usableFrames);
      } else if (trail.playMode === 'pingpong') {
        const span = 2 * usableFrames - 2;
        const k = Math.floor(t * span) % span;
        frameIndex = startFrame + (k < usableFrames ? k : span - k);
      } else if (trail.playMode === 'random') {
        frameIndex = Math.min(frames - 1, startFrame + (pool.frame0[i] % usableFrames));
      } else {
        frameIndex = startFrame + Math.min(usableFrames - 1, Math.floor(t * usableFrames));
      }
    }
    let sprite: HTMLCanvasElement | null = null;
    if (color !== '#ffffff') {
      const norm = quantizeTintHex(color);
      const id = `${sourceKey}|${norm}|${cellW}x${cellH}|${frameIndex}`;
      const cached = getCachedCanvas(tintCache, id);
      if (cached) {
        sprite = cached as HTMLCanvasElement;
      } else {
        const c = document.createElement('canvas');
        c.width = cellW;
        c.height = cellH;
        const cctx = c.getContext('2d');
        if (cctx) {
          cctx.drawImage(img, 0, frameIndex * cellH, cellW, cellH, 0, 0, cellW, cellH);
          cctx.globalCompositeOperation = 'multiply';
          cctx.fillStyle = norm;
          cctx.fillRect(0, 0, cellW, cellH);
        }
        sprite = setCachedCanvas(tintCache, id, c) as HTMLCanvasElement;
      }
    }
    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(pool.x[i], pool.y[i]);
    ctx.rotate(pool.rot[i]);
    if (sprite) {
      ctx.drawImage(sprite, 0, 0, cellW, cellH, -w / 2, -h / 2, w, h);
    } else {
      ctx.drawImage(img, 0, frameIndex * cellH, cellW, cellH, -w / 2, -h / 2, w, h);
    }
    ctx.restore();
  }
  ctx.restore();
};

const hueHex = (h: number) => {
  const x = (h - Math.floor(h)) * 6;
  const sector = Math.floor(x);
  const f = x - sector;
  if (sector < 1) return rgbToHex(255, Math.floor(f * 255), 0);
  if (sector < 2) return rgbToHex(Math.floor((1 - f) * 255), 255, 0);
  if (sector < 3) return rgbToHex(0, 255, Math.floor(f * 255));
  if (sector < 4) return rgbToHex(0, Math.floor((1 - f) * 255), 255);
  if (sector < 5) return rgbToHex(Math.floor(f * 255), 0, 255);
  return rgbToHex(255, 0, Math.floor((1 - f) * 255));
};

const useLoadedImage = (url: string | undefined) => {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) {
      setImg(null);
      return;
    }
    let cancelled = false;
    const next = new Image();
    next.onload = () => {
      if (!cancelled) setImg(next);
    };
    next.onerror = () => {
      if (!cancelled) setImg(null);
    };
    next.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);
  return img;
};

const drawRoleFallback = (
  ctx: CanvasRenderingContext2D,
  role: CloseInPreviewRole,
  frame: number,
) => {
  if (role === 'clusters' || role === 'homing_bit' || role === 'dig') {
    const color =
      role === 'clusters' ? '#9333ea' : role === 'homing_bit' ? '#4f46e5' : '#ea580c';
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, 6, 8, Math.PI / 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = frame % 2 === 0 ? '#f43f5e' : '#fbbf24';
    ctx.beginPath();
    ctx.arc(-2, -3, 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (role === 'roam') {
    ctx.fillStyle = '#f5f5f4';
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5f5f4';
    ctx.beginPath();
    ctx.ellipse(12, 0, 5, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3f3f46';
    ctx.beginPath();
    ctx.arc(-2, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const color = role === 'homing' ? '#2563eb' : '#d97706';
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(6, 8);
  ctx.lineTo(0, 5);
  ctx.lineTo(-6, 8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#1c1917';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = frame % 2 === 0 ? '#fde68a' : '#f59e0b';
  ctx.beginPath();
  ctx.arc(0, 9, 2.5, 0, Math.PI * 2);
  ctx.fill();
};

/**
 * 128x128 real-pixel close-in view at the middle of the Flight builder. It
 * plays continuously at 50 Hz with a fixed close camera, independent of the
 * big simulator's pause state and frame scrubber, so offset, rotation and
 * animation read at a glance. Track slowly sweeps a cone at a fixed angle,
 * spin spins, and roam shows the aim clamp by walking flat then tilting
 * through its clamp limit inside the frame.
 */
export const CloseInFlightPreview: React.FC<CloseInFlightPreviewProps> = ({
  anim,
  frames,
  pingpong,
  playToCompletion,
  fuseMs,
  animSpeed,
  spinRate,
  scale,
  mirror,
  sheetUrl,
  nativeRecordAnim = 0,
  nativeStockStrip = false,
  nativeUpright = false,
  nativeRoamDirection = false,
  nativeDirectionFrames,
  defaultArtUrl,
  role,
  roleLabel,
  angleOffset = 0,
  offsetX,
  offsetY,
  globalSize,
  roamTilt,
  trail,
  nativeTrail,
  trailSheetUrl,
  nativeTrailSheetUrl,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sheetImg = useLoadedImage(sheetUrl);
  const defaultImg = useLoadedImage(defaultArtUrl);
  const customTrailImg = useLoadedImage(trailSheetUrl);
  const nativeTrailImg = useLoadedImage(nativeTrailSheetUrl);
  const customPoolRef = useRef<Pool>(emptyPool());
  const nativePoolRef = useRef<NativeTrailPool>(emptyNativeTrailPool());
  const tintCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());

  const numFrames = Math.max(1, Math.round(frames || 1));
  const sheet = sheetImg ?? defaultImg;
  const animKey = JSON.stringify({
    anim,
    numFrames,
    pingpong,
    playToCompletion,
    fuseMs,
    animSpeed,
    spinRate,
    scale,
    mirror,
    nativeRecordAnim,
    nativeStockStrip,
    nativeUpright,
    nativeRoamDirection,
    nativeDirectionFrames,
    role,
    angleOffset,
    offsetX,
    offsetY,
    globalSize,
    roamTilt,
    trail,
    nativeTrail,
    sheetUrl,
    defaultArtUrl,
    trailSheetUrl,
    nativeTrailSheetUrl,
  });
  const animKeyRef = useRef(animKey);
  animKeyRef.current = animKey;

  const stable = useMemo(
    () => ({
      anim,
      numFrames,
      pingpong,
      playToCompletion,
      fuseMs,
      animSpeed,
      spinRate,
      scale,
      mirror,
      nativeRecordAnim,
      nativeStockStrip,
      nativeUpright,
      nativeRoamDirection,
      nativeDirectionFrames,
      role,
      angleOffset,
      offsetX,
      offsetY,
      globalSize,
      roamTilt,
      trail,
      nativeTrail,
    }),
    [
      anim,
      numFrames,
      pingpong,
      playToCompletion,
      fuseMs,
      animSpeed,
      spinRate,
      scale,
      mirror,
      nativeRecordAnim,
      nativeStockStrip,
      nativeUpright,
      nativeRoamDirection,
      nativeDirectionFrames,
      role,
      angleOffset,
      offsetX,
      offsetY,
      globalSize,
      roamTilt,
      trail,
      nativeTrail,
    ],
  );
  const stableRef = useRef(stable);
  stableRef.current = stable;
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const customTrailSheetRef = useRef(customTrailImg);
  customTrailSheetRef.current = customTrailImg;
  const nativeTrailSheetRef = useRef(nativeTrailImg);
  nativeTrailSheetRef.current = nativeTrailImg;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    // Story clock for the continuous looping view.
    let storyT = 0;
    let rot = 0;
    let phase = 0;
    let frame = 0;
    let stockTick = 0;
    let roamLeft = false;
    let puff: HTMLCanvasElement | null = null;
    const customPool = customPoolRef.current;
    const nativePool = nativePoolRef.current;

    const makePuff = () => {
      if (puff) return puff;
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      const pctx = c.getContext('2d');
      if (pctx) {
        const grad = pctx.createRadialGradient(8, 8, 0, 8, 8, 8);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(0.45, 'rgba(255,255,255,0.75)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        pctx.fillStyle = grad;
        pctx.fillRect(0, 0, 16, 16);
      }
      puff = c;
      return c;
    };

    const resetForNewKey = () => {
      rot = 0;
      phase = 0;
      frame = 0;
      stockTick = 0;
      roamLeft = false;
      customPool.n = 0;
      customPool.acc = 0;
      customPool.now = 0;
      customPool.seed = 0x9e3779b9;
      resetNativeTrailPool(nativePool);
    };

    let currentKey = animKeyRef.current;
    resetForNewKey();

    const step = () => {
      const s = stableRef.current;
      const anim = s.anim;
      stockTick += 1;
      let x = 0;
      let y = 0;
      let vx = 0;
      let vy = 0;
      let rotThisTick = 0;
      let facing = 1;
      const roamOn = anim === 'roam';
      const nativeAnim = nativeStockStrip;

      if (roamOn) {
        // Aim clamp showcase: flat rest, then a short bounded lean to the clamp
        // and back, without walking off screen.
        const tilt = {
          up: Math.abs(s.roamTilt?.up ?? DEFAULT_ROAM_TILT.up),
          down: Math.abs(s.roamTilt?.down ?? DEFAULT_ROAM_TILT.down),
          rest: s.roamTilt?.rest ?? DEFAULT_ROAM_TILT.rest,
        };
        const restRad = (tilt.rest * Math.PI) / 180;
        const up = (tilt.up * Math.PI) / 180;
        const down = (tilt.down * Math.PI) / 180;
        const cycle = 4;
        const u = (storyT % cycle) / cycle;
        // 0..0.25 rest and ground sway, 0.25..0.5 lean up to clamp,
        // 0.5..0.75 lean down, 0.75..1 settle back.
        if (u < 0.25) {
          const sway = Math.sin((u / 0.25) * Math.PI * 2) * 0.04;
          rot = restRad + sway;
        } else if (u < 0.5) {
          const k = Math.sin(((u - 0.25) / 0.25) * Math.PI);
          rot = restRad - Math.min(up, Math.PI * 0.5) * k;
        } else if (u < 0.75) {
          const k = Math.sin(((u - 0.5) / 0.25) * Math.PI);
          rot = restRad + Math.min(down, Math.PI * 0.5) * k;
        } else {
          const k = Math.sin(((u - 0.75) / 0.25) * Math.PI);
          rot = restRad - Math.min(up, Math.PI * 0.1) * k;
        }
        vx = 18;
        vy = 0;
        // Straight walk across the frame, wrapping at the ends without leaving
        // the box, so the flat rest pose and ground lean read continuously.
        x = ((storyT * 18) % 112) - 56;
        y = 22;
        rotThisTick = rot;
        facing = s.mirror && roamLeft ? -1 : 1;
      } else if (s.anim === 'rotation' || s.anim === 'slow' || s.anim === 'medium' || s.anim === 'fast') {
        // Spin in the middle of the frame. Speed Tumble varies with velocity;
        // the fixed-speed cycles use the same per-tick steps as the builder.
        const motion = pathVelocity(storyT);
        x = motion.x * 0.35;
        y = motion.y * 0.35;
        vx = motion.vx * 0.35;
        vy = motion.vy * 0.35;
        if (nativeAnim) {
          rot = stepRecordAnimationRot(rot, vx, vy, s.nativeRecordAnim, 15);
          rotThisTick = rot;
        } else if (s.anim === 'rotation') {
          rot += s.spinRate * 0.5 * (vx * 0.15 + Math.abs(vy) * 0.01 * (vx >= 0 ? 1 : -1));
          rotThisTick = rot;
        } else {
          const table: Record<string, number> = { slow: 0.5, medium: 0.8, fast: 1.35 };
          rot += (table[s.anim] || 0.5) * s.spinRate * 0.5 * (vx >= 0 ? 1 : -1);
          rotThisTick = rot;
        }
      } else if (s.anim === 'track' || nativeAnim) {
        // Track: hold each fixed 45 degree heading briefly, easing between
        // them, or follow WA's native strip rule for stock art.
        if (nativeAnim) {
          rot = stepRecordAnimationRot(rot, 1, Math.cos(storyT * 1.2), s.nativeRecordAnim, 15);
          rotThisTick = rot;
        } else {
          const hold = 1.6;
          const fixed = Math.floor(storyT / hold) * (Math.PI / 4);
          const local = (storyT % hold) / hold;
          const eased = local < 0.3 ? local / 0.3 : 1;
          const smooth = eased * eased * (3 - 2 * eased);
          rot = fixed + smooth * (Math.PI / 4);
          rotThisTick = rot;
        }
        const heading = rot - Math.PI / 2;
        vx = Math.cos(heading) * 8;
        vy = Math.sin(heading) * 8;
        x = Math.sin(storyT * 0.8) * 14;
        y = Math.sin(storyT * 0.8 * 2) * 8;
      } else {
        const motion = pathVelocity(storyT);
        x = motion.x * 0.35;
        y = motion.y * 0.35;
        vx = motion.vx * 0.35;
        vy = motion.vy * 0.35;
        rot = 0;
        rotThisTick = 0;
      }

      storyT += STEP;
      if (storyT > 100000) storyT -= 100000;

      const sheetAlpha = s.role === 'clusters' && s.anim === 'roam' ? 1 : 1;
      void sheetAlpha;

      // Sheet animation.
      if (nativeAnim) {
        if (s.nativeRoamDirection && (s.nativeDirectionFrames ?? 1) > 1) {
          if (s.nativeStockStrip && s.anim !== 'roam') {
            frame = nativeDirectionFrame(vx, vy, s.nativeDirectionFrames ?? 1);
          }
        } else {
          frame = recordAnimationFrameIdx(
            rotThisTick,
            stockTick,
            s.nativeRecordAnim,
            s.numFrames,
            15,
          );
        }
      } else if (s.numFrames > 1) {
        if (s.playToCompletion && (s.fuseMs ?? 0) > 0) {
          const cycleMs = s.fuseMs! + 400;
          const elapsedMs = (storyT * 1000) % cycleMs;
          frame = completionFrame(elapsedMs, s.fuseMs!, s.numFrames, s.pingpong);
          phase = 0;
        } else {
          phase += (s.animSpeed * 30) / 1000;
          if (phase > 0.99) phase = 0;
          if (s.pingpong) {
            const span = 2 * s.numFrames - 2;
            const idx = Math.floor(phase * span) % span;
            frame = idx < s.numFrames ? idx : span - idx;
          } else {
            frame = Math.floor(phase * s.numFrames) % s.numFrames;
          }
        }
      } else {
        phase = 0;
        frame = 0;
      }

      const roamMirror = roamOn && s.mirror && roamLeft;
      const nativeFacing = nativeUpright && vx < 0 ? -1 : 1;
      if (nativeAnim) {
        facing = nativeRoamDirection ? 1 : nativeUpright ? nativeFacing : s.mirror && vx < 0 ? -1 : 1;
      } else if (s.mirror && roamOn) {
        facing = roamMirror ? -1 : 1;
      } else if (s.mirror && vx < 0) {
        facing = -1;
      } else {
        facing = 1;
      }
      if (roamOn && !s.mirror) facing = 1;

      const scaleMult = (s.scale || 1) * (s.globalSize || 1);
      const zoom = 4;
      const artOx = (s.offsetX ?? 0) * scaleMult;
      const artOy = (s.offsetY ?? 0) * scaleMult;
      const finalFacing = facing;
      const ox = finalFacing < 0 ? -artOx : artOx;
      // Trails are emitted in canvas-local units at 1:1 WA pixels.
      const headingDeg = (rotThisTick * 180) / Math.PI;
      const emitterX =
        x + (ox * Math.cos(rotThisTick) - artOy * Math.sin(rotThisTick)) * 1;
      const emitterY =
        y + (ox * Math.sin(rotThisTick) + artOy * Math.cos(rotThisTick)) * 1;
      const emit = true;
      if (s.trail) {
        stepStoryTrail(customPool, s.trail, emitterX, emitterY, vx, vy, headingDeg, finalFacing, 1, emit);
      }
      if (s.nativeTrail) {
        stepNativeTrail(nativePool, s.nativeTrail, x, y, 1, emit);
      } else {
        resetNativeTrailPool(nativePool);
      }
      void zoom;

      // Clear and paint the 128x128 real-pixel view.
      ctx.clearRect(0, 0, 128, 128);
      const bgGrad = ctx.createLinearGradient(0, 0, 0, 128);
      bgGrad.addColorStop(0, '#0c1220');
      bgGrad.addColorStop(1, '#111827');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, 128, 128);
      // Faint 8 px pixel grid to make offsets and scale readable.
      ctx.strokeStyle = 'rgba(255,255,255,0.045)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let g = 8; g < 128; g += 8) {
        ctx.moveTo(g + 0.5, 0);
        ctx.lineTo(g + 0.5, 128);
        ctx.moveTo(0, g + 0.5);
        ctx.lineTo(128, g + 0.5);
      }
      ctx.stroke();

      const drawAt = (cx: number, cy: number) => {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(cx, cy);
        const drawRot =
          nativeAnim || s.nativeRoamDirection
            ? 0
            : roamMirror
              ? -rotThisTick
              : rotThisTick;
        const angleRad = ((s.angleOffset ?? 0) * Math.PI) / 180;
        const angle =
          nativeAnim || s.nativeRoamDirection || nativeUpright
            ? 0
            : angleRad * (roamMirror || facing < 0 ? -1 : 1);
        ctx.rotate(drawRot + angle);
        ctx.scale(facing * scaleMult, scaleMult);
        if (s.offsetX || s.offsetY) ctx.translate(s.offsetX, s.offsetY);
        const img = sheetRef.current;
        if (img && img.complete && img.naturalWidth > 0) {
          const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, s.numFrames, {
            columns: 1,
          });
          const safe = Math.min(Math.max(1, strip.frames) - 1, Math.max(0, frame));
          const sx = strip.orientation === 'horizontal' ? safe * strip.cellW : 0;
          const sy = strip.orientation === 'vertical' ? safe * strip.cellH : 0;
          ctx.drawImage(img, sx, sy, strip.cellW, strip.cellH, -strip.cellW / 2, -strip.cellH / 2, strip.cellW, strip.cellH);
        } else {
          drawRoleFallback(ctx, s.role, frame);
        }
        ctx.restore();
      };

      const drawTrails = (front: boolean) => {
        const zoom2 = 1;
        if (s.trail && (s.trail.depth === 'FRONT') === front) {
          drawStoryTrail(
            ctx,
            customPool,
            s.trail,
            customTrailSheetRef.current,
            customTrailSheetRef.current?.src ?? 'custom',
            tintCacheRef.current,
            makePuff(),
            zoom2,
          );
        }
        if (!front && s.nativeTrail) {
          drawNativeTrail(ctx, nativePool, s.nativeTrail, nativeTrailSheetRef.current, zoom2);
        }
      };
      drawTrails(false);
      // Keep the action centred in the 128x128 view; the motion is small.
      drawAt(x, y);
      drawTrails(true);
      void sheetAlpha;
      void vx;
      void vy;
    };

    const render = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (animKeyRef.current !== currentKey) {
        currentKey = animKeyRef.current;
        resetForNewKey();
        acc = 0;
      }
      acc += dt;
      let steps = 0;
      while (acc >= STEP && steps < 8) {
        step();
        acc -= STEP;
        steps += 1;
      }
      if (steps === 8) acc = 0;
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className="relative rounded-xl border-2 border-stone-800 bg-stone-950 overflow-hidden shadow-lg"
        style={{ width: 128, height: 128 }}
        title={__t('{role} close-in preview', { role: roleLabel })}
      >
        <canvas
          ref={canvasRef}
          width={128}
          height={128}
          style={{ width: 128, height: 128, imageRendering: 'pixelated', display: 'block' }}
        />
      </div>
      <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400">
        {__t("128 x 128 close-in")}
      </span>
    </div>
  );
};
