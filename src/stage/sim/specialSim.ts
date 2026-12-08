import type { WeaponProject } from '../../types/weapon';
import { recordField } from '../../utils/recordField';
import {
  DEFAULT_STAGE_LAYOUT,
  GROUND_Y,
  LEDGE,
  WALL_TOP_Y,
  WALL_X,
  WORLD_W,
  type StageLayout,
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
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): HitscanRaySample[] {
  const shooter = layout.shooter;
  const rays: HitscanRaySample[] = [];
  // Native gun fields. gun.bullets is the number of sequential shots per
  // trigger, gun.burst_size the pellets per shot, and the two spread fields
  // are total cones in degrees. The old preview read invented gun.shots and
  // gun.pellets keys, so every imported firearm showed four generic rays.
  const bullets = Math.max(1, Math.min(50, Math.round(Number(recordField(project, 'gun.bullets', 1)))));
  const pellets = Math.max(1, Math.min(40, Math.round(Number(recordField(project, 'gun.burst_size', 1)))));
  const spreadDeg = Math.max(0, Number(recordField(project, 'gun.spread_deg', 0)));
  const pelletSpreadDeg = Math.max(0, Number(recordField(project, 'gun.burst_spread_deg', 0)));
  // Match WA 3.8.1's gun state machine (`setup_PreFiring` 0x517850 ->
  // `handle_PreFiring` 0x517C04 -> `handle_PostFiring` 0x5182B1): 1 tick in
  // state 0x69 to fire, then at least 1 tick in state 0x6A subtracting 20 ms
  // per tick from `gun.shot_interval_ms` until `<= 0` before returning to 0x69.
  // So 0 ms (Uzi/Minigun) = 2 ticks (40 ms), 63 ms (Burst Rifle) = 5 ticks
  // (100 ms), and 500 ms (Handgun) = 26 ticks (520 ms).
  const shotIntervalMs = Math.max(0, Number(recordField(project, 'gun.shot_interval_ms', 0)));
  const intervalFrames = 1 + (shotIntervalMs <= 0 ? 1 : Math.ceil(shotIntervalMs / 20));

  const hits = recordField(project, 'gun.hits', undefined) as
    | Record<string, boolean>
    | undefined;
  const hitsTerrain = hits ? hits.land !== false : true;
  const hitsWorms = hits
    ? Object.entries(hits).some(([key, value]) => value && key.startsWith('worms'))
    : true;

  for (let s = 0; s < bullets; s += 1) {
    const df = s * intervalFrames;
    for (let p = 0; p < pellets; p += 1) {
      const shotSpread = (hash01(s * 31 + 7) - 0.5) * spreadDeg;
      const pelletAngle =
        pellets > 1
          ? (p / (pellets - 1) - 0.5) * pelletSpreadDeg +
            (hash01(s * 131 + p * 17 + 11) - 0.5) * Math.min(2, pelletSpreadDeg)
          : 0;
      const rad = (-(aimDeg + shotSpread + pelletAngle) * Math.PI) / 180;
      const dx = Math.cos(rad) * facing;
      const dy = Math.sin(rad);
      const x0 = shooter.x + dx * 12;
      const y0 = shooter.y + dy * 12;

      let maxDist = 720;
      if (hitsTerrain && showWall && dx > 0.05) {
        const wd = (WALL_X - x0) / dx;
        const wy = y0 + dy * wd;
        if (wd > 0 && wy >= WALL_TOP_Y && wy <= GROUND_Y) {
          maxDist = Math.min(maxDist, wd);
        }
      }
      if (hitsTerrain && dy > 0.05) {
        const gd = (GROUND_Y - y0) / dy;
        if (gd > 0) maxDist = Math.min(maxDist, gd);
      }

      let hitWormId: number | undefined;
      if (hitsWorms) {
        for (const w of layout.targets) {
          const along = (w.x - x0) * dx + (w.y - y0) * dy;
          const perp = Math.abs((w.x - x0) * -dy + (w.y - y0) * dx);
          if (along > 0 && along < maxDist && perp <= 15) {
            maxDist = along;
            hitWormId = w.id;
          }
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
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): FlamePuffSample[] {
  const shooter = layout.shooter;
  const puffs: FlamePuffSample[] = [];
  const rad = (-aimDeg * Math.PI) / 180;
  const dx = Math.cos(rad) * facing;
  const dy = Math.sin(rad);
  for (let i = 0; i < 40; i += 1) {
    const jitter = (hash01(i * 43 + 9) - 0.5) * 0.22;
    const speed = 7.4 + hash01(i * 19 + 3) * 2.2;
    puffs.push({
      spawnFrame: i,
      x0: shooter.x + dx * 12,
      y0: shooter.y + dy * 12,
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
