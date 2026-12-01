import type { WeaponProject } from '../../types/weapon';
import {
  GROUND_Y,
  LEDGE,
  SHOOTER_POS,
  TARGET_WORMS,
  WALL_TOP_Y,
  WALL_X,
  WORLD_W,
} from '../types';

export interface HitscanRaySample {
  dispatchFrame: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  hitWormId?: number;
}

export interface FlamePuffSample {
  spawnFrame: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
}

export interface MeteorSample {
  spawnFrame: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  impactY: number;
}

function hash01(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function buildHitscanRays(
  project: WeaponProject,
  aimDeg: number,
  facing: 1 | -1,
  showWall: boolean,
): HitscanRaySample[] {
  const rays: HitscanRaySample[] = [];
  const shots = Math.max(1, Math.min(12, Number(project.recordOverrides?.['gun.shots'] ?? 4)));
  const pellets = Math.max(1, Math.min(8, Number(project.recordOverrides?.['gun.pellets'] ?? 1)));
  const spreadDeg = Math.max(2, Number(project.recordOverrides?.['gun.spread_deg'] ?? 8));
  const intervalFrames = Math.max(
    2,
    Math.round(Number(project.recordOverrides?.['gun.shot_interval_ms'] ?? 120) / 20),
  );

  for (let s = 0; s < shots; s += 1) {
    const df = s * intervalFrames;
    for (let p = 0; p < pellets; p += 1) {
      const jitter = (hash01(s * 31 + p * 17 + 7) - 0.5) * spreadDeg;
      const rad = (-(aimDeg + jitter) * Math.PI) / 180;
      const dx = Math.cos(rad) * facing;
      const dy = Math.sin(rad);
      const x0 = SHOOTER_POS.x + dx * 22;
      const y0 = SHOOTER_POS.y + dy * 22;

      let maxDist = 720;
      if (showWall && dx > 0.05) {
        const wd = (WALL_X - x0) / dx;
        const wy = y0 + dy * wd;
        if (wd > 0 && wy >= WALL_TOP_Y && wy <= GROUND_Y) {
          maxDist = Math.min(maxDist, wd);
        }
      }
      if (dy > 0.05) {
        const gd = (GROUND_Y - y0) / dy;
        if (gd > 0) maxDist = Math.min(maxDist, gd);
      }

      let hitWormId: number | undefined;
      for (const w of TARGET_WORMS) {
        const along = (w.x - x0) * dx + (w.y - y0) * dy;
        const perp = Math.abs((w.x - x0) * -dy + (w.y - y0) * dx);
        if (along > 0 && along < maxDist && perp <= 15) {
          maxDist = along;
          hitWormId = w.id;
        }
      }

      rays.push({
        dispatchFrame: df,
        x0,
        y0,
        x1: x0 + dx * maxDist,
        y1: y0 + dy * maxDist,
        hitWormId,
      });
    }
  }
  return rays;
}

export function buildFlameStream(
  aimDeg: number,
  facing: 1 | -1,
): FlamePuffSample[] {
  const puffs: FlamePuffSample[] = [];
  const rad = (-aimDeg * Math.PI) / 180;
  const dx = Math.cos(rad) * facing;
  const dy = Math.sin(rad);
  for (let i = 0; i < 40; i += 1) {
    const jitter = (hash01(i * 43 + 9) - 0.5) * 0.22;
    const speed = 7.4 + hash01(i * 19 + 3) * 2.2;
    puffs.push({
      spawnFrame: i,
      x0: SHOOTER_POS.x + dx * 22,
      y0: SHOOTER_POS.y + dy * 22,
      vx: (dx + jitter) * speed,
      vy: (dy + jitter * 0.7) * speed,
    });
  }
  return puffs;
}

export function buildArmageddonMeteors(): MeteorSample[] {
  const meteors: MeteorSample[] = [];
  for (let i = 0; i < 12; i += 1) {
    const x0 = 180 + hash01(i * 53 + 11) * (WORLD_W - 360);
    const vx = -1.6 + (hash01(i * 71 + 5) - 0.5) * 2.4;
    const vy = 7.2 + hash01(i * 29 + 17) * 2.8;
    const impactY = x0 >= LEDGE.x && x0 <= LEDGE.x + LEDGE.w ? LEDGE.y : GROUND_Y;
    meteors.push({
      spawnFrame: i * 5,
      x0,
      y0: -20,
      vx,
      vy,
      impactY,
    });
  }
  return meteors;
}
