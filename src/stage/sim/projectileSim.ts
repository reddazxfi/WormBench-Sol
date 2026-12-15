import type { WeaponProject } from '../../types/weapon';
import { bitActionOf } from '../../data/spriteBuilder';
import {
  computeBeamSequenceSchedule,
  mergeFireSequenceConfig,
  supportsFireSequence,
} from '../../data/fireSequence';
import {
  DEFAULT_STAGE_LAYOUT,
  GROUND_Y,
  LEDGE,
  WALL_TOP_Y,
  WALL_X,
  type StageLayout,
} from '../types';
import { recordField } from '../../utils/recordField';

export type FlightRoleMode =
  | 'auto'
  | 'primary'
  | 'homing'
  | 'clusters'
  | 'homing_bit'
  | 'roam'
  | 'dig';

export interface TrajPoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rebounded?: boolean;
  digging?: boolean;
  homingActive?: boolean;
  grounded?: boolean;
  roamFlying?: boolean;
}

export interface SimulatedClusterBit {
  dispatchFrame: number;
  traj: TrajPoint[];
  impactIdx: number;
  impactSurface: 'ground' | 'ledge' | 'wall' | 'worm' | 'air';
  hitWormId?: number;
}

export interface SimulatedRound {
  dispatchFrame: number;
  traj: TrajPoint[];
  impactIdx: number;
  impactSurface: 'ground' | 'ledge' | 'wall' | 'worm' | 'air';
  hitWormId?: number;
  clusterBits?: SimulatedClusterBit[];
}

export interface ProjectileSimPlan {
  guide: {
    traj: TrajPoint[];
    impactIdx: number;
    impactSurface: 'ground' | 'ledge' | 'wall' | 'worm' | 'air';
    hitWormId?: number;
  };
  firstWaitFrames: number;
  dispatchFrames: number[];
  rounds: SimulatedRound[];
  endFrame: number;
}

function hash01(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function simulateClusterBitArc(
  startX: number,
  startY: number,
  vx0: number,
  vy0: number,
  targetIdx: number,
  isHomingBit: boolean,
  showWall: boolean,
  layout: StageLayout,
): Omit<SimulatedClusterBit, 'dispatchFrame'> {
  const traj: TrajPoint[] = [];
  let px = startX;
  let py = startY - 4;
  let vx = vx0;
  let vy = vy0;
  let impactIdx = -1;
  let impactSurface: SimulatedClusterBit['impactSurface'] = 'ground';
  let hitWormId: number | undefined;
  const homingTarget = layout.targets[targetIdx % layout.targets.length];

  for (let i = 0; i < 64; i += 1) {
    const homingActive = isHomingBit && i >= 9;
    traj.push({ x: px, y: py, vx, vy, homingActive });

    if (homingActive) {
      const toX = homingTarget.x - px;
      const toY = homingTarget.y - py;
      const d = Math.max(1, Math.hypot(toX, toY));
      vx = vx * 0.82 + (toX / d) * 9.8 * 0.18;
      vy = vy * 0.82 + (toY / d) * 9.8 * 0.18;
    } else {
      vy += 0.24;
    }

    const prevY = py;
    px += vx;
    py += vy;

    const overLedge = px >= LEDGE.x - 3 && px <= LEDGE.x + LEDGE.w + 3;
    if (!homingActive && overLedge && prevY <= LEDGE.y && py >= LEDGE.y - 3) {
      py = LEDGE.y - 3;
      traj.push({ x: px, y: py, vx, vy, homingActive });
      impactIdx = i;
      impactSurface = 'ledge';
      break;
    }

    if (py >= GROUND_Y - 3) {
      py = GROUND_Y - 3;
      traj.push({ x: px, y: py, vx, vy, homingActive });
      impactIdx = i;
      impactSurface = 'ground';
      break;
    }

    if (showWall && px >= WALL_X - 4 && py >= WALL_TOP_Y) {
      px = WALL_X - 4;
      traj.push({ x: px, y: py, vx, vy, homingActive });
      impactIdx = i;
      impactSurface = 'wall';
      break;
    }

    if (i > 6) {
      const hit = layout.targets.find((w) => Math.hypot(w.x - px, w.y - py) < 18);
      if (hit) {
        traj.push({ x: px, y: py, vx, vy, homingActive });
        impactIdx = i;
        impactSurface = 'worm';
        hitWormId = hit.id;
        break;
      }
    }
  }

  if (impactIdx < 0) impactIdx = traj.length - 1;
  return { traj, impactIdx, impactSurface, hitWormId };
}

/**
 * Generates an illustrative visual trajectory for inspecting all 6 flight roles,
 * trails, emitters, clusters, roaming, digging, and stamps. Does NOT implement
 * WA's proprietary physics or exact bounce solvers.
 */
function simulateIllustrativeArc(
  angleDeg: number,
  facing: 1 | -1,
  project: WeaponProject,
  showWall: boolean,
  opts?: {
    speedOverride?: number;
    muzzleOverride?: { standoff: number; offsetX: number; offsetY: number };
    vxJitter?: number;
    vyJitter?: number;
    previewRole?: FlightRoleMode;
    layout?: StageLayout;
  },
): {
  traj: TrajPoint[];
  impactIdx: number;
  impactSurface: 'ground' | 'ledge' | 'wall' | 'worm' | 'air';
  hitWormId?: number;
} {
  const layout = opts?.layout ?? DEFAULT_STAGE_LAYOUT;
  const shooter = layout.shooter;
  const rad = (-angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad) * facing;
  const dy = Math.sin(rad);

  const speedPct = Number(project.recordOverrides?.['missile.speed_pct'] ?? 100);
  const configuredSpeed = opts?.speedOverride;
  const power =
    configuredSpeed !== undefined
      ? Math.max(0, Math.min(80, configuredSpeed))
      : Math.max(4, Math.min(26, (speedPct / 100) * 13.5));
  const speedScale = configuredSpeed !== undefined ? 1 : 0.9;
  const grav = Math.max(
    0.04,
    Math.min(0.55, ((Number(project.body.gravity_pct) || 100) / 100) * 0.21),
  );
  const wind = ((Number(project.body.wind_pct) || 0) / 100) * 0.025;
  const reboundEase = Math.max(
    0.25,
    Math.min(0.85, ((Number(project.body.bounce_pct) || 60) / 100) * 0.8),
  );

  const previewRole = opts?.previewRole ?? 'auto';
  const isBounce = previewRole === 'auto' && project.action === 'bounce';
  const isHoming = project.action === 'homing' || previewRole === 'homing';
  const isRoam = project.action === 'roam' || previewRole === 'roam';
  const isDig = project.action === 'dig' || previewRole === 'dig';

  const standoff = opts?.muzzleOverride ? opts.muzzleOverride.standoff : 10;
  const offX = opts?.muzzleOverride ? opts.muzzleOverride.offsetX : 0;
  const offY = opts?.muzzleOverride ? opts.muzzleOverride.offsetY : 0;
  const walkSpeed = Math.max(2.6, Math.min(6, (project.roamConfig?.walk_speed || 3) * 1.1));
  let vx = isRoam ? facing * walkSpeed : dx * power * speedScale + (opts?.vxJitter ?? 0);
  let vy = isRoam ? 0 : dy * power * speedScale + (opts?.vyJitter ?? 0);
  const velocityLength = Math.hypot(vx, vy);
  const standoffDx = velocityLength > 0.0001 ? vx / velocityLength : dx;
  const standoffDy = velocityLength > 0.0001 ? vy / velocityLength : dy;
  const ox = isRoam
    ? shooter.x + facing * 12
    : shooter.x + standoffDx * standoff + offX;
  const oy = isRoam
    ? GROUND_Y - 5
    : shooter.y + standoffDy * standoff + offY;
  const traj: TrajPoint[] = [];

  let px = ox;
  let py = oy;
  let impactIdx = -1;
  let impactSurface: 'ground' | 'ledge' | 'wall' | 'worm' | 'air' = 'air';
  let hitWormId: number | undefined;
  let digTicks = 0;

  const homingTarget = layout.targets[1];
  const armFrame = isHoming
    ? Math.max(8, Math.min(22, Math.round((Number(project.body.homing_arm_ms) || 300) / 20)))
    : 999;

  for (let i = 0; i < 96; i += 1) {
    if (isRoam) {
      const hasFlightTakeoff =
        !project.roamConfig?.grounded &&
        (Number(project.roamConfig?.flight_1 || 0) > 0 ||
          Number(project.roamConfig?.flight_2 || 0) > 0 ||
          !!project.roamSheets?.flight1?.preview ||
          !!project.roamSheets?.flight2?.preview ||
          project.behaviorArt?.roam?.mode === 'builder');
      const roamGrounded = !hasFlightTakeoff;
      if (roamGrounded) {
        const hopping = i % 24 >= 14 && i % 24 <= 22;
        if (i % 24 === 14) vy = -Math.max(4.5, (project.roamConfig?.jump_speed || 6) * 0.78);
        if (hopping) {
          vy += 0.36;
          py += vy;
          if (py >= GROUND_Y - 5) {
            py = GROUND_Y - 5;
            vy = 0;
          }
        } else {
          py = GROUND_Y - 5;
          vy = 0;
        }
        px += vx;
        if (showWall && px >= WALL_X - 18) {
          px = WALL_X - 18;
          vx = -Math.abs(vx);
        } else if (px <= 110) {
          px = 110;
          vx = Math.abs(vx);
        }
        traj.push({ x: px, y: py, vx, vy, grounded: true, roamFlying: false });
        if (i > 16) {
          const wormHit = layout.targets.find((w) => Math.hypot(w.x - px, w.y - py) < 20);
          if (wormHit && i > 52) {
            impactIdx = i;
            impactSurface = 'worm';
            hitWormId = wormHit.id;
            break;
          }
        }
        continue;
      }

      // Flying Super Sheep: short walk on ground (0..13), then swoops into air
      const launched = i >= 14;
      traj.push({ x: px, y: py, vx, vy, grounded: !launched, roamFlying: launched });
      if (!launched) {
        px += vx;
        py = GROUND_Y - 5;
        vy = 0;
      } else {
        const flyAngle = Math.sin((i - 14) * 0.085) * 0.45 - 0.12;
        const flySpd = Math.max(5.5, (project.roamConfig?.jump_speed || 6) * 1.15);
        vx = facing * Math.cos(flyAngle) * flySpd;
        vy = Math.sin(flyAngle) * flySpd;
        px += vx;
        py = Math.max(120, Math.min(GROUND_Y - 8, py + vy));
        if (i > 24) {
          const wormHit = layout.targets.find((w) => Math.hypot(w.x - px, w.y - py) < 22);
          if (wormHit) {
            traj.push({ x: px, y: py, vx, vy, grounded: false, roamFlying: true });
            impactIdx = i;
            impactSurface = 'worm';
            hitWormId = wormHit.id;
            break;
          }
        }
        if (showWall && px >= WALL_X - 10) {
          px = WALL_X - 10;
          traj.push({ x: px, y: py, vx, vy, grounded: false, roamFlying: true });
          impactIdx = i;
          impactSurface = 'wall';
          break;
        }
      }
      continue;
    }

    const homingActive = isHoming && i >= armFrame;
    traj.push({ x: px, y: py, vx, vy, digging: digTicks > 0, homingActive });

    if (homingActive) {
      const toX = homingTarget.x - px;
      const toY = homingTarget.y - py;
      const d = Math.max(1, Math.hypot(toX, toY));
      vx = vx * 0.85 + (toX / d) * 11.8 * 0.15;
      vy = vy * 0.85 + (toY / d) * 11.8 * 0.15;
    } else {
      vx += wind;
      vy += isDig && digTicks > 0 ? grav * 0.2 : grav;
    }

    const prevY = py;
    px += vx;
    py += vy;

    const overLedge = px >= LEDGE.x - 3 && px <= LEDGE.x + LEDGE.w + 3;
    if (overLedge && prevY <= LEDGE.y && py >= LEDGE.y - 3) {
      if (isBounce && i < 66) {
        py = LEDGE.y - 3;
        vy = -Math.abs(vy) * reboundEase;
        vx *= 0.86;
        traj[traj.length - 1].rebounded = true;
      } else if (isDig && digTicks < 18) {
        digTicks += 1;
        vx *= 0.95;
        vy = Math.min(Math.max(vy, 1.4), 2.8);
      } else if (!isDig) {
        py = LEDGE.y - 3;
        traj.push({ x: px, y: py, vx, vy, homingActive });
        impactIdx = i;
        impactSurface = 'ledge';
        break;
      }
    }

    if (py >= GROUND_Y - 4) {
      if (isBounce && i < 66) {
        py = GROUND_Y - 4;
        vy = -Math.abs(vy) * reboundEase;
        vx *= 0.82;
        traj[traj.length - 1].rebounded = true;
      } else if (isDig && digTicks < 26) {
        digTicks += 1;
        vx *= 0.94;
        vy = Math.min(Math.max(vy, 1.5), 2.4);
        if (py > GROUND_Y + 54) {
          traj.push({ x: px, y: py, vx, vy, digging: true });
          impactIdx = i;
          impactSurface = 'ground';
          break;
        }
      } else {
        py = GROUND_Y - 4;
        traj.push({ x: px, y: py, vx, vy, homingActive, digging: digTicks > 0 });
        impactIdx = i;
        impactSurface = 'ground';
        break;
      }
    }

    if (showWall && px >= WALL_X - 4 && py >= WALL_TOP_Y) {
      if (isBounce && i < 66) {
        px = WALL_X - 4;
        vx = -Math.abs(vx) * reboundEase;
        traj[traj.length - 1].rebounded = true;
      } else if (isDig && digTicks < 22) {
        digTicks += 1;
        vx = Math.max(1.2, vx * 0.72);
      } else {
        px = WALL_X - 4;
        traj.push({ x: px, y: py, vx, vy, homingActive, digging: digTicks > 0 });
        impactIdx = i;
        impactSurface = 'wall';
        break;
      }
    }

    if (!isBounce && !isDig && i > 8) {
      const wormHit = layout.targets.find((w) => Math.hypot(w.x - px, w.y - py) < 18);
      if (wormHit) {
        traj.push({ x: px, y: py, vx, vy, homingActive });
        impactIdx = i;
        impactSurface = 'worm';
        hitWormId = wormHit.id;
        break;
      }
    }
  }

  if (impactIdx < 0) impactIdx = traj.length - 1;
  return { traj, impactIdx, impactSurface, hitWormId };
}

export function attachClustersIfNeeded(
  round: SimulatedRound,
  project: WeaponProject,
  showWall: boolean,
  previewRole: FlightRoleMode,
  layout: StageLayout,
): SimulatedRound {
  const showClusters =
    project.burst === 'clusters' ||
    (project.burst !== 'fire' && (previewRole === 'clusters' || previewRole === 'homing_bit'));
  if (!showClusters) return round;

  const isHomingBit = bitActionOf(project) === 'homing' || previewRole === 'homing_bit';
  const rawCount = project.body.clustlet?.count;
  const parsedCount =
    rawCount !== undefined && Number.isFinite(Number(rawCount))
      ? Math.round(Number(rawCount))
      : undefined;
  const forcedPreview = previewRole === 'clusters' || previewRole === 'homing_bit';
  const count =
    parsedCount !== undefined
      ? parsedCount > 0
        ? Math.min(10, parsedCount)
        : forcedPreview
          ? 5
          : 0
      : 5;
  if (count <= 0) return round;
  const imp = round.traj[round.impactIdx] ?? round.traj[round.traj.length - 1];
  const bitDispatch = round.dispatchFrame + round.impactIdx;
  const clusterBits: SimulatedClusterBit[] = [];

  for (let c = 0; c < count; c += 1) {
    const spread = (count > 1 ? c / (count - 1) - 0.5 : 0) * 1.55;
    const vx0 = Math.sin(spread) * 4.8 + (isHomingBit ? 1.2 : 0);
    const vy0 = -Math.cos(spread) * 5.2 - 1.5;
    const bitSim = simulateClusterBitArc(imp.x, imp.y, vx0, vy0, c, isHomingBit, showWall, layout);
    clusterBits.push({ dispatchFrame: bitDispatch, ...bitSim });
  }

  return { ...round, clusterBits };
}

export function simulateProjectilesPlan(
  aimDeg: number,
  facing: 1 | -1,
  project: WeaponProject,
  showWall: boolean,
  previewRole: FlightRoleMode = 'auto',
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): ProjectileSimPlan {
  const seqCfg =
    project.fireSequence?.enabled && supportsFireSequence(project)
      ? mergeFireSequenceConfig(project.fireSequence)
      : null;

  const baseGuide = simulateIllustrativeArc(aimDeg, facing, project, showWall, {
    previewRole,
    layout,
    ...(seqCfg
      ? {
          speedOverride: seqCfg.speed,
          muzzleOverride: {
            standoff: seqCfg.standoff,
            offsetX: seqCfg.offsetX,
            offsetY: seqCfg.offsetY,
          },
        }
      : {}),
  });

  if (!seqCfg || project.fireType === 'beam') {
    const round = attachClustersIfNeeded(
      { dispatchFrame: 0, ...baseGuide },
      project,
      showWall,
      previewRole,
      layout,
    );
    const bitEnd =
      round.clusterBits?.reduce(
        (m, b) => Math.max(m, b.dispatchFrame + b.impactIdx + 36),
        0,
      ) ?? 0;
    return {
      guide: baseGuide,
      firstWaitFrames: 0,
      dispatchFrames: [0],
      rounds: [round],
      endFrame: Math.max(baseGuide.impactIdx + 54, bitEnd),
    };
  }

  const sched = computeBeamSequenceSchedule(
    { bufferFrames: Math.round(seqCfg.firstDelayMs / 20), growFrames: 0, holdFrames: 0 },
    { ...seqCfg, beamSequenceAnchor: 'on_dispatch' },
  );
  const pellets = Math.max(1, Math.min(8, Math.round(seqCfg.burstSize)));
  // Native WA gun spread comes from the record, not the sequence spec. The
  // editor mirrors gun.bullets / burst_size / spread_deg into the sequence
  // fields, but the per-pellet burst cone is separate (gun.burst_spread_deg)
  // and used to be dropped here, so every pellet flew down the exact aim.
  const nativeGunSequence =
    seqCfg.engine === 'native' && project.fireType === 'hitscan';
  const pelletSpreadDeg = nativeGunSequence
    ? Math.max(0, Number(recordField(project, 'gun.burst_spread_deg', 0)))
    : 0;
  const spreadDeg = Math.max(0, Number(seqCfg.spreadDeg ?? 0)) + pelletSpreadDeg;
  // Cartesian jitter is a firing.sequence (timed) spec field. Native WA gun
  // spread is owned by the record's gun spread and burst spread instead.
  const spreadX = seqCfg.engine === 'timed' ? Math.max(0, Number(seqCfg.spreadX ?? 0)) : 0;
  const spreadY = seqCfg.engine === 'timed' ? Math.max(0, Number(seqCfg.spreadY ?? 0)) : 0;
  // Native WA gun cadence still launches through firing.launch/PAYLOAD, and the
  // shared payload spec carries speed, standoff and muzzle offsets for both
  // engines. Do not fall back to the record muzzle geometry for native bursts.
  const speedOverride = seqCfg.speed;
  const muzzleOverride = {
    standoff: seqCfg.standoff,
    offsetX: seqCfg.offsetX,
    offsetY: seqCfg.offsetY,
  };

  const rounds: SimulatedRound[] = [];
  let maxEnd = 64;
  const shotCount = Math.min(48, sched.dispatchFrames.length);
  for (let s = 0; s < shotCount; s += 1) {
    const df = sched.dispatchFrames[s];
    for (let p = 0; p < pellets; p += 1) {
      // SDK launch/actor pellets each re-roll the spread cone and Cartesian
      // jitter. A fan is only correct for fire_fn users such as beams, which
      // beamSim handles separately. Keeping a stable seed makes the preview
      // loop reproducible while still showing real shot-to-shot variation.
      const seed = s * 131 + p * 17 + 7;
      const angOff = spreadDeg > 0 ? (hash01(seed) * 2 - 1) * (spreadDeg * 0.5) : 0;
      const vxJitter = spreadX > 0 ? (hash01(seed + 4099) * 2 - 1) * spreadX : 0;
      const vyJitter = spreadY > 0 ? (hash01(seed + 8209) * 2 - 1) * spreadY : 0;
      const sim = simulateIllustrativeArc(aimDeg + angOff, facing, project, showWall, {
        speedOverride,
        muzzleOverride,
        vxJitter,
        vyJitter,
        previewRole,
        layout,
      });
      const round = attachClustersIfNeeded(
        { dispatchFrame: df, ...sim },
        project,
        showWall,
        previewRole,
        layout,
      );
      const bitEnd =
        round.clusterBits?.reduce(
          (m, b) => Math.max(m, b.dispatchFrame + b.impactIdx + 36),
          0,
        ) ?? 0;
      rounds.push(round);
      maxEnd = Math.max(maxEnd, df + sim.impactIdx + 48, bitEnd);
    }
  }

  return {
    guide: baseGuide,
    firstWaitFrames: sched.firstWaitFrames,
    dispatchFrames: sched.dispatchFrames.slice(0, shotCount),
    rounds,
    endFrame: maxEnd,
  };
}
