import type { BeamConfig, WeaponProject } from '../../types/weapon';
import { mergeBeamConfig, mergeBeamPreBufferConfig } from '../../data/beam';
import {
  computeBeamSequenceSchedule,
  mergeFireSequenceConfig,
  supportsFireSequence,
} from '../../data/fireSequence';
import {
  DEFAULT_STAGE_LAYOUT,
  GROUND_Y,
  WALL_TOP_Y,
  WALL_X,
  type StageLayout,
} from '../types';

export const JAG_N = 9;

export function beamHash01(x: number): number {
  let s = Math.floor(Math.abs(x) * 1000003) % 65521;
  s = (s * 48271) % 2147483647;
  s = (s * 48271) % 2147483647;
  return (s % 20001) / 10000 - 1;
}

export function beamKinks(seed: number, n: number): number[] {
  const vals: number[] = [];
  let prev = 0;
  for (let i = 1; i <= n; i += 1) {
    const r = beamHash01(seed + i * 0.6180339887);
    let v = r * 0.58 + prev * 0.42;
    if (v > 1) v = 1;
    else if (v < -1) v = -1;
    vals.push(v);
    prev = v;
  }
  vals[0] = 0;
  vals[n - 1] = 0;
  return vals;
}

export function beamKinkAt(vals: number[] | undefined, ta: number): number {
  if (!vals) return 0;
  const n = vals.length;
  if (n < 3) return 0;
  const x = ta * (n - 1);
  let i = Math.floor(x);
  if (i < 0) i = 0;
  if (i > n - 2) i = n - 2;
  const f = x - i;
  const a = vals[i] ?? 0;
  const c = vals[i + 1] ?? a;
  return a + (c - a) * f;
}

export function beamEaseGrow(t: number, mode: BeamConfig['growEase']): number {
  const c = Math.max(0, Math.min(1, t));
  if (mode === 'in') return c * c;
  if (mode === 'out') return 1 - (1 - c) * (1 - c);
  return c;
}

export function rainbowHexAt(hueDeg: number): string {
  const h = ((hueDeg % 360) + 360) % 360;
  const s = 0.9;
  const l = 0.62;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const hex = (v: number) =>
    Math.max(0, Math.min(255, Math.round((v + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export interface BeamRayCast {
  ox: number;
  oy: number;
  dx: number;
  dy: number;
  maxDist: number;
  impactX: number;
  impactY: number;
  hitTerrain: boolean;
  hitWormId?: number;
}

export function traceBeamRay(
  beam: BeamConfig,
  aimDeg: number,
  facing: 1 | -1,
  showWall: boolean,
  rangeOverride?: number,
  stopOnFirstWorm = false,
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): BeamRayCast {
  const shooter = layout.shooter;
  const rad = (-aimDeg * Math.PI) / 180;
  const dx = Math.cos(rad) * facing;
  const dy = Math.sin(rad);
  const so = beam.standoff > 0 ? beam.standoff : 4;
  let ox = shooter.x + beam.offsetX + dx * so;
  let oy = shooter.y + beam.offsetY + dy * so;

  const range = Math.min(rangeOverride ?? beam.range, 780);
  let maxDist = range;
  let hitTerrain = false;
  let hitWormId: number | undefined;
  let blockedBySafety = false;

  if (beam.stopOnTerrain) {
    // Safety trace from worm center to muzzle edge so terrain inside standoff
    // or offset cannot be bypassed.
    const sx = ox - shooter.x;
    const sy = oy - shooter.y;
    let blockT: number | null = null;
    if (showWall && Math.abs(sx) > 1e-6) {
      const tw = (WALL_X - shooter.x) / sx;
      if (tw >= 0 && tw <= 1) {
        const wy = shooter.y + sy * tw;
        if (wy >= WALL_TOP_Y && wy <= GROUND_Y) {
          blockT = tw;
        }
      }
    }
    if (Math.abs(sy) > 1e-6 && sy > 0) {
      const tg = (GROUND_Y - shooter.y) / sy;
      if (tg >= 0 && tg <= 1 && (blockT === null || tg < blockT)) {
        blockT = tg;
      }
    }
    if (blockT !== null) {
      ox = shooter.x + sx * blockT;
      oy = shooter.y + sy * blockT;
      maxDist = 0;
      hitTerrain = true;
      blockedBySafety = true;
    }
  }

  if (!blockedBySafety && beam.stopOnTerrain) {
    if (showWall && dx > 0.04) {
      const dw = (WALL_X - ox) / dx;
      const wy = oy + dy * dw;
      if (dw > 0 && dw < maxDist && wy >= WALL_TOP_Y && wy <= GROUND_Y) {
        maxDist = dw;
        hitTerrain = true;
      }
    }
    if (dy > 0.04) {
      const dg = (GROUND_Y - oy) / dy;
      if (dg > 0 && dg < maxDist) {
        maxDist = dg;
        hitTerrain = true;
      }
    }
  }

  if (!blockedBySafety && stopOnFirstWorm && beam.hurtMode !== 'none') {
    const traceR = Math.min(64, Math.max(0, beam.width));
    const tanHalf = Math.tan((beam.coneAngleDeg * Math.PI) / 180);
    let bestAlong = maxDist;
    for (const w of layout.targets) {
      const along = (w.x - ox) * dx + (w.y - oy) * dy;
      const perp = Math.abs((w.x - ox) * -dy + (w.y - oy) * dx);
      const halfW =
        beam.hurtMode === 'cone'
          ? beam.muzzleWidth + Math.max(0, along) * tanHalf
          : traceR;
      if (along > 0 && along < bestAlong && perp <= halfW + 12) {
        bestAlong = along;
        hitWormId = w.id;
      }
    }
    if (hitWormId !== undefined) {
      maxDist = bestAlong;
      hitTerrain = false;
    }
  }

  return {
    ox,
    oy,
    dx,
    dy,
    maxDist: Math.max(0, maxDist),
    impactX: ox + dx * maxDist,
    impactY: oy + dy * maxDist,
    hitTerrain,
    hitWormId,
  };
}

export interface BeamSimPlan {
  beam: BeamConfig;
  firstWaitFrames: number;
  dispatchFrames: number[];
  pellets: number;
  spreadDeg: number;
  beamLife: number;
  totalFrames: number;
  primaryRay: BeamRayCast;
  hitTargetIds: number[];
  preBufferDist: number;
  preBufferRay: BeamRayCast;
}

export function buildBeamSimPlan(
  project: WeaponProject,
  aimDeg: number,
  facing: 1 | -1,
  showWall: boolean,
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): BeamSimPlan {
  const beam = mergeBeamConfig(project.beam);
  const seq =
    project.fireSequence?.enabled && supportsFireSequence(project)
      ? mergeFireSequenceConfig(project.fireSequence)
      : null;
  const sched = seq
    ? computeBeamSequenceSchedule(beam, seq)
    : { dispatchFrames: [beam.bufferFrames], firstWaitFrames: beam.bufferFrames };

  const pellets = seq ? Math.max(1, Math.round(seq.burstSize)) : 1;
  const spreadDeg = seq ? Math.max(0, Number(seq.spreadDeg) || 0) : 0;
  const beamLife = Math.max(1, beam.growFrames + beam.holdFrames + beam.fadeFrames);
  const lastDf = sched.dispatchFrames[sched.dispatchFrames.length - 1] ?? sched.firstWaitFrames;
  const totalFrames = Math.max(84, 6 + lastDf + beamLife + 28);

  const primaryRay = traceBeamRay(
    beam,
    aimDeg,
    facing,
    showWall,
    undefined,
    beam.hurtMode === 'first',
    layout,
  );
  const tanHalf = Math.tan((beam.coneAngleDeg * Math.PI) / 180);
  const hitTargetIds: number[] = [];
  if (beam.hurtMode === 'first') {
    if (primaryRay.hitWormId !== undefined) {
      hitTargetIds.push(primaryRay.hitWormId);
    }
  } else if (beam.hurtMode !== 'none') {
    for (const w of layout.targets) {
      const along = (w.x - primaryRay.ox) * primaryRay.dx + (w.y - primaryRay.oy) * primaryRay.dy;
      const perp = Math.abs(
        (w.x - primaryRay.ox) * -primaryRay.dy + (w.y - primaryRay.oy) * primaryRay.dx,
      );
      const halfW =
        beam.hurtMode === 'cone'
          ? beam.muzzleWidth + Math.max(0, along) * tanHalf
          : beam.width;
      if (along > 0 && along <= primaryRay.maxDist && perp <= halfW + 14) {
        hitTargetIds.push(w.id);
      }
    }
  }

  const pbCfg = mergeBeamPreBufferConfig(beam.preBuffer);
  const pbRange = pbCfg.range > 0 ? pbCfg.range : beam.range;
  const pbRay = traceBeamRay(
    { ...beam, stopOnTerrain: pbCfg.stopOnTerrain },
    aimDeg,
    facing,
    showWall,
    pbRange,
    false,
    layout,
  );

  return {
    beam,
    firstWaitFrames: sched.firstWaitFrames,
    dispatchFrames: sched.dispatchFrames,
    pellets,
    spreadDeg,
    beamLife,
    totalFrames,
    primaryRay,
    hitTargetIds,
    preBufferDist: pbRay.maxDist,
    preBufferRay: pbRay,
  };
}
