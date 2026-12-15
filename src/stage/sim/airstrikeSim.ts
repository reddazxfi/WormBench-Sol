import type { WeaponProject } from '../../types/weapon';
import { nativeAirstrikeConfig } from '../../data/airstrike';
import { simulateAirstrikePreview, type AirstrikeSimResult } from '../../utils/airstrikeSim';
import { DEFAULT_STAGE_LAYOUT, GROUND_Y, LEDGE, WALL_TOP_Y, WALL_X, type StageLayout } from '../types';
import {
  attachClustersIfNeeded,
  type FlightRoleMode,
  type SimulatedRound,
  type TrajPoint,
} from './projectileSim';

export interface UnifiedAirstrikeRound extends SimulatedRound {
  chute?: boolean;
}

export interface UnifiedAirstrikePlan {
  sim: AirstrikeSimResult;
  bombRounds: UnifiedAirstrikeRound[];
  endFrame: number;
}

/**
 * Adapts `src/utils/airstrikeSim.ts` directly into the Unified Stage sky corridor
 * and builds full visual bomb drop trajectories for Trails, Sprites, Explosions,
 * Emitters, and Terrain Stamps.
 */
export function buildUnifiedAirstrikePlan(
  project: WeaponProject,
  cursorX: number,
  cursorY: number,
  showWall: boolean,
  previewRole: FlightRoleMode = 'auto',
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): UnifiedAirstrikePlan {
  const air = project.airstrike?.enabled
    ? project.airstrike
    : nativeAirstrikeConfig(project);
  const canBurstClusters =
    !project.airstrike?.enabled || project.airstrike.payload.kind === 'missile';

  const sim = simulateAirstrikePreview(air, {
    targetX: cursorX,
    targetY: cursorY,
    gravityPct: Number(project.body.gravity_pct) || 100,
  });

  const bombRounds: UnifiedAirstrikeRound[] = [];
  let maxEnd = Math.max(96, sim.frames.length + 20);

  for (const sample of sim.demoProjectiles) {
    if (sample.isStrafe) continue;
    const traj: TrajPoint[] = [];
    let px = sample.x0;
    let py = sample.y0;
    let vx = sample.vx;
    let vy = sample.vy;
    let impactIdx = -1;
    let impactSurface: SimulatedRound['impactSurface'] = 'ground';

    for (let f = 0; f < 110; f += 1) {
      traj.push({ x: px, y: py, vx, vy });
      if (sample.chute && f > 12) {
        vy = Math.min(vy + 0.08, 2.2);
        vx *= 0.96;
      } else {
        vy += sample.gravity;
      }
      const prevY = py;
      px += vx;
      py += vy;

      const overLedge = px >= LEDGE.x - 4 && px <= LEDGE.x + LEDGE.w + 4;
      if (overLedge && prevY <= LEDGE.y && py >= LEDGE.y - 3) {
        py = LEDGE.y - 3;
        traj.push({ x: px, y: py, vx, vy });
        impactIdx = f;
        impactSurface = 'ledge';
        break;
      }
      if (showWall && px >= WALL_X - 4 && py >= WALL_TOP_Y) {
        px = WALL_X - 4;
        traj.push({ x: px, y: py, vx, vy });
        impactIdx = f;
        impactSurface = 'wall';
        break;
      }
      if (py >= GROUND_Y - 4) {
        py = GROUND_Y - 4;
        traj.push({ x: px, y: py, vx, vy });
        impactIdx = f;
        impactSurface = 'ground';
        break;
      }
    }

    if (impactIdx < 0) impactIdx = traj.length - 1;
    const baseRound: UnifiedAirstrikeRound = {
      dispatchFrame: sample.spawnFrame,
      traj,
      impactIdx,
      impactSurface,
      chute: sample.chute,
    };
    const round: UnifiedAirstrikeRound =
      !sample.chute && canBurstClusters
        ? {
            ...attachClustersIfNeeded(baseRound, project, showWall, previewRole, layout),
            chute: sample.chute,
          }
        : baseRound;
    bombRounds.push(round);
    const bitEnd =
      round.clusterBits?.reduce(
        (m, b) => Math.max(m, b.dispatchFrame + b.impactIdx + 36),
        0,
      ) ?? 0;
    maxEnd = Math.max(maxEnd, sample.spawnFrame + impactIdx + 44, bitEnd);
  }

  return { sim, bombRounds, endFrame: maxEnd };
}
