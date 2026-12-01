import type { BeamConfig, WeaponProject } from '../../types/weapon';
import { mergeBeamConfig, mergeBeamPreBufferConfig } from '../../data/beam';
import {
  computeBeamSequenceSchedule,
  mergeFireSequenceConfig,
  supportsFireSequence,
} from '../../data/fireSequence';
import { GROUND_Y, SHOOTER_POS, TARGET_WORMS, WALL_TOP_Y, WALL_X } from '../types';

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
}

export function traceBeamRay(
  beam: BeamConfig,
  aimDeg: number,
  facing: 1 | -1,
  showWall: boolean,
  rangeOverride?: number,
): BeamRayCast {
  const rad = (-aimDeg * Math.PI) / 180;
  const dx = Math.cos(rad) * facing;
  const dy = Math.sin(rad);
  const ox = SHOOTER_POS.x + beam.offsetX * facing + dx * (beam.standoff + 14);
  const oy = SHOOTER_POS.y + beam.offsetY + dy * (beam.standoff + 14);

  const range = Math.min(rangeOverride ?? beam.range, 780);
  let maxDist = range;
  let hitTerrain = false;

  if (beam.stopOnTerrain) {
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

  return {
    ox,
    oy,
    dx,
    dy,
    maxDist: Math.max(8, maxDist),
    impactX: ox + dx * maxDist,
    impactY: oy + dy * maxDist,
    hitTerrain,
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
}

export function buildBeamSimPlan(
  project: WeaponProject,
  aimDeg: number,
  facing: 1 | -1,
  showWall: boolean,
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

  const primaryRay = traceBeamRay(beam, aimDeg, facing, showWall);
  const tanHalf = Math.tan((beam.coneAngleDeg * Math.PI) / 180);
  const hitTargetIds: number[] = [];
  if (beam.hurtMode !== 'none') {
    for (const w of TARGET_WORMS) {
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
  const pbRay = traceBeamRay(beam, aimDeg, facing, showWall, pbRange);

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
  };
}
