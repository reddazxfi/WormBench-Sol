import type { ActorAiConfig, ActorArtConfig, ActorBaseConfig, WeaponProject } from '../../types/weapon';
import {
  mergeActorAiConfig,
  mergeActorArtConfig,
  mergeActorBaseConfig,
  mergeActorFiringConfig,
  mergeActorHeadConfig,
} from '../../data/actorBase';
import { recordField } from '../../utils/recordField';
import {
  GROUND_Y,
  LEDGE,
  WALL_TOP_Y,
  WALL_X,
  WORLD_W,
  type StageLayout,
} from '../types';

export type ActorSimState =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'fly'
  | 'chase'
  | 'orbit'
  | 'dive'
  | 'alert'
  | 'fire';

export interface ActorFiredShot {
  kind: 'projectile' | 'beam' | 'mine' | 'flame';
  startTick: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  endX: number;
  endY: number;
  gravity: number;
  durationTicks: number;
  beamColor?: string;
}

export interface ActorSimSample {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  aiState: ActorSimState;
  animAge: number;
  angleDeg: number;
  headAngleDeg?: number;
  headFiring?: boolean;
  alive: boolean;
  explodeAge: number;
  targetId: number | null;
  grounded: boolean;
}

export interface ActorSimPlan {
  samples: ActorSimSample[];
  shots: ActorFiredShot[];
  totalFrames: number;
  explodeTick: number;
  explodeX: number;
  explodeY: number;
  detectRadius: number;
  spawnX: number;
  spawnY: number;
  cfg: ActorBaseConfig;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function shortArc(curDeg: number, targetDeg: number): number {
  return ((((targetDeg - curDeg + 180) % 360) + 360) % 360) - 180;
}

/**
 * Resting height of an actor's physics origin (a.y) above solid ground.
 * Mirrors WormBench collision shape hotspots (crates/game/src/offsets.rs):
 * - worm (shape 3): 9x16 block, hotspot (4, 9) -> bottom row 15 is 6 px below y.
 * - missile (shape 2): 7x5 block, hotspot (3, 2) -> bottom row 4 is 2 px below y.
 * - sprite (bottom origin) / none: anchored at bottom row / point.
 */
export function actorFloorOffset(cfg: Pick<ActorBaseConfig, 'bodyShape' | 'origin'>): number {
  switch (cfg.bodyShape) {
    case 'worm':
      return 7;
    case 'missile':
      return 3;
    case 'sprite':
      return cfg.origin === 'bottom' ? 1 : 7;
    case 'none':
      return 1;
    default:
      return 7;
  }
}

function sampleSolidAt(x: number, y: number, showWall: boolean, restOff: number): boolean {
  if (y >= GROUND_Y - restOff) return true;
  if (
    x >= LEDGE.x &&
    x <= LEDGE.x + LEDGE.w &&
    y >= LEDGE.y - restOff &&
    y <= LEDGE.y + LEDGE.h
  ) {
    return true;
  }
  if (showWall && Math.abs(x - WALL_X) <= 14 && y >= WALL_TOP_Y) {
    return true;
  }
  if (x <= 48 || x >= WORLD_W - 48) return true;
  return false;
}

/**
 * Deterministic 50 Hz simulator for Actor Base weapons on the preview stage.
 * Mirrors launch velocity, gravity, grounded walk/jump patrol, flying steering,
 * target lock/orbit/detonation, and `turnRate` visual tilt from `wfws_actor.lua`.
 */
export function simulateActorPlan(
  project: WeaponProject,
  aimDeg: number,
  facing: 1 | -1,
  showWall: boolean,
  layout: StageLayout,
): ActorSimPlan {
  const cfg = mergeActorBaseConfig(project.actorBase);
  const ai: ActorAiConfig = mergeActorAiConfig(cfg.ai);
  const art: ActorArtConfig = mergeActorArtConfig(cfg.art);
  const head = cfg.head?.enabled ? mergeActorHeadConfig(cfg.head) : null;
  const firing = cfg.firing?.enabled ? mergeActorFiringConfig(cfg.firing) : null;
  const power = Number(recordField(project, 'missile.power', 25));
  const launchSpeed =
    cfg.speed * (cfg.scaleByPower ? Math.max(0.1, power / 25) : 1);

  const aimRad = (aimDeg * Math.PI) / 180;
  const dx = Math.cos(aimRad) * facing;
  const dy = -Math.sin(aimRad);

  let x = layout.shooter.x + cfg.offsetX + dx * cfg.standoff;
  let y = layout.shooter.y - 14 + cfg.offsetY + dy * cfg.standoff;
  const spawnX = x;
  const spawnY = y;

  let vx = dx * launchSpeed;
  let vy = dy * launchSpeed;
  let curFacing: 1 | -1 = facing;

  const grav = (cfg.physics === 'flying' ? 0 : cfg.gravity) * 0.24;
  const rightBound = showWall ? WALL_X - 18 : WORLD_W - 48;
  const leftBound = 48;
  const restOff = actorFloorOffset(cfg);
  const floorY = GROUND_Y - restOff;
  const ledgeY = LEDGE.y - restOff;
  const flyFloorY = GROUND_Y - Math.max(24, ai.waterClearance || 28);
  const ceilingY = 48;

  const patrolWalkDur = Math.min(
    55,
    Math.max(20, Math.round((ai.walkDurationMin + ai.walkDurationMax) / 2)),
  );
  const patrolWalkPause = Math.min(
    26,
    Math.max(10, Math.round((ai.walkEveryMin + ai.walkEveryMax) / 2)),
  );
  const patrolFlyDur = Math.min(
    70,
    Math.max(25, Math.round((ai.moveDurationMin + ai.moveDurationMax) / 2)),
  );
  const patrolFlyPause = Math.min(
    24,
    Math.max(8, Math.round((ai.moveEveryMin + ai.moveEveryMax) / 2)),
  );

  const pickPatrolDir = (burstIndex: number): 1 | -1 => {
    if (ai.direction === 'left') return -1;
    if (ai.direction === 'right') return 1;
    if (ai.direction === 'random') return burstIndex % 2 === 0 ? 1 : -1;
    const rightShare = clamp(ai.rightBias ?? 50, 0, 100);
    if (rightShare >= 100) return 1;
    if (rightShare <= 0) return -1;
    return ((burstIndex * 37) % 100) < rightShare ? 1 : -1;
  };

  let aiState: ActorSimState =
    ai.mode === 'fly'
      ? 'fly'
      : (ai.mode === 'walk' || ai.mode === 'walk_fly') && grav > 0
        ? 'jump'
        : Math.abs(vx) > 0.15 || Math.abs(vy) > 0.15
          ? grav > 0
            ? 'jump'
            : 'fly'
          : 'idle';
  let stateStartTick = 0;
  let angleDeg = 0;

  let patrolPhase: 'active' | 'pause' = 'active';
  let patrolLeft = ai.mode === 'fly' ? patrolFlyDur : patrolWalkDur;
  let burstCounter = 0;
  let jumpCd = 0;
  let groundedTicks = 0;
  let showcaseJumpDone = false;
  let targetId: number | null = null;
  let aggroFlying = false;
  let orbitTicksLeft = 0;
  let orbitAngle = 0;
  let explodeTick = -1;
  let explodeX = x;
  let explodeY = y;

  const totalFrames = 220;
  const samples: ActorSimSample[] = [];
  const shots: ActorFiredShot[] = [];

  const normDeg = (d: number) => {
    let r = ((d + 180) % 360 + 360) % 360 - 180;
    if (r <= -180) r += 360;
    return r;
  };
  const clampHeadDeg = (worldDeg: number, f: 1 | -1): number => {
    const d = normDeg(worldDeg);
    if (!head) return d;
    const upLim = Math.abs(head.clampUpDeg);
    const dnLim = Math.abs(head.clampDownDeg);
    if (f < 0) {
      const elev = d >= 0 ? 180 - d : -180 - d;
      const ce = clamp(elev, -upLim, dnLim);
      return ce >= 0 ? normDeg(180 - ce) : normDeg(-180 - ce);
    }
    return clamp(d, -upLim, dnLim);
  };
  const muzzleAt = (ax: number, ay: number, f: 1 | -1, hDeg: number) => {
    if (head) {
      const hox = head.mirrorOffsetWithFacing ? head.offsetX * f : head.offsetX;
      const px = ax + art.offsetX + hox;
      const py = ay + art.offsetY + head.offsetY;
      const rad = (hDeg * Math.PI) / 180;
      const reach = head.pivotRadius + head.muzzleLength;
      return { x: px + Math.cos(rad) * reach, y: py + Math.sin(rad) * reach };
    }
    return {
      x: ax + (firing?.muzzleOffsetX ?? 0) * f,
      y: ay + (firing?.muzzleOffsetY ?? -8),
    };
  };
  const stageSegmentBlocked = (x0: number, y0: number, x1: number, y1: number): boolean => {
    const steps = 6;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const sx = x0 + (x1 - x0) * t;
      const sy = y0 + (y1 - y0) * t;
      if (sampleSolidAt(sx, sy, showWall, 0)) return true;
    }
    return false;
  };
  const solvePreviewShot = (
    mx: number,
    my: number,
    tx: number,
    ty: number,
  ): { vx: number; vy: number; T: number; angleDeg: number; kind: ActorFiredShot['kind']; grav: number } | null => {
    if (!firing || firing.payloads.length === 0) return null;
    const slot = firing.payloads[0];
    const kind: ActorFiredShot['kind'] =
      slot.source === 'mine'
        ? 'mine'
        : slot.source === 'flame'
          ? 'flame'
          : slot.source === 'bundle' && firing.aimMode === 'direct'
            ? 'beam'
            : 'projectile';
    if (firing.aimMode === 'direct' || kind === 'beam') {
      const dx0 = tx - mx;
      const dy0 = ty - my;
      const dist = Math.hypot(dx0, dy0);
      if (dist < 1) return null;
      if (firing.los && stageSegmentBlocked(mx, my, tx, ty)) return null;
      const spd = Math.max(1, slot.maxSpeed || 20);
      return {
        vx: (dx0 / dist) * spd,
        vy: (dy0 / dist) * spd,
        T: Math.max(1, Math.round(dist / spd)),
        angleDeg: (Math.atan2(dy0, dx0) * 180) / Math.PI,
        kind,
        grav: 0,
      };
    }
    const g = 0.24 * (slot.gravityFactor ?? 1);
    const tStart = firing.arcPref === 'high' ? 140 : 12;
    const tEnd = firing.arcPref === 'high' ? 12 : 140;
    const tStep = firing.arcPref === 'high' ? -4 : 4;
    for (let T = tStart; firing.arcPref === 'high' ? T >= tEnd : T <= tEnd; T += tStep) {
      const half = 0.5 * T * (T + 1);
      const svx = (tx - mx) / T;
      const svy = (ty - my - g * half) / T;
      const spd = Math.hypot(svx, svy);
      if (spd < slot.minSpeed || spd > slot.maxSpeed) continue;
      if (firing.checkTerrainArc) {
        let blocked = false;
        const segs = 6;
        let px = mx + svx * 2;
        let py = my + svy * 2 + g * 3;
        for (let s = 1; s <= segs; s += 1) {
          const t = 2 + ((T - 4) * s) / segs;
          const nx = mx + svx * t;
          const ny = my + svy * t + 0.5 * g * t * (t + 1);
          if (stageSegmentBlocked(px, py, nx, ny)) {
            blocked = true;
            break;
          }
          px = nx;
          py = ny;
        }
        if (blocked) continue;
      }
      return {
        vx: svx,
        vy: svy,
        T,
        angleDeg: (Math.atan2(svy, svx) * 180) / Math.PI,
        kind,
        grav: g,
      };
    }
    return null;
  };

  let headAngleDeg = head
    ? (facing < 0 ? normDeg(180 - head.restAngleDeg) : head.restAngleDeg)
    : 0;
  let aimTargetDeg: number | null = null;
  let firePhase: 'idle' | 'windup' | 'burst' | 'cooldown' = 'idle';
  let fireTimer = 0;
  let burstLeft = 0;
  let fireAnimUntil = -1;
  let fireTargetId: number | null = null;
  let fireSol: ReturnType<typeof solvePreviewShot> = null;

  const setState = (next: ActorSimState, tick: number) => {
    if (aiState !== next) {
      aiState = next;
      stateStartTick = tick;
    }
  };

  const applyJump = (
    dir: 1 | -1,
    isEdge: boolean,
    tick: number,
    speedMult = 1,
    nextState: ActorSimState = 'jump',
  ) => {
    const spd = isEdge && ai.edgeJumpSpeed > 0 ? ai.edgeJumpSpeed : ai.jumpSpeed;
    const deg = isEdge && ai.edgeJumpSpeed > 0 ? ai.edgeJumpAngleDeg : ai.jumpAngleDeg;
    if (spd > 0) {
      const rad = (deg * Math.PI) / 180;
      vx = Math.sin(rad) * spd * speedMult * dir;
      vy = -Math.cos(rad) * spd * speedMult;
    } else {
      vx = 2.0 * speedMult * dir;
      vy = -4.8 * speedMult;
    }
    curFacing = dir;
    jumpCd = 12;
    setState(nextState, tick);
  };

  for (let tick = 0; tick < totalFrames; tick += 1) {
    if (explodeTick >= 0) {
      samples.push({
        x: explodeX,
        y: explodeY,
        vx: 0,
        vy: 0,
        facing: curFacing,
        aiState,
        animAge: tick - stateStartTick,
        angleDeg,
        alive: false,
        explodeAge: tick - explodeTick,
        targetId,
        grounded: false,
      });
      continue;
    }

    if (jumpCd > 0) jumpCd -= 1;

    // 1. Lifetime expiry
    if (cfg.lifetimeTicks > 0 && tick >= cfg.lifetimeTicks) {
      explodeTick = tick;
      explodeX = x;
      explodeY = y;
      samples.push({
        x,
        y,
        vx: 0,
        vy: 0,
        facing: curFacing,
        aiState,
        animAge: tick - stateStartTick,
        angleDeg,
        alive: false,
        explodeAge: 0,
        targetId,
        grounded: false,
      });
      continue;
    }

    // 2. Grounding & basic physics integration
    const currentlyFlying = ai.mode === 'fly' || (ai.mode === 'walk_fly' && aggroFlying);
    if (!currentlyFlying && grav > 0) {
      vy += grav;
    }

    let nextX = x + vx;
    let nextY = y + vy;

    // Check ledge / wall / floor
    let grounded = false;
    if (!currentlyFlying) {
      if (nextX <= leftBound) {
        nextX = leftBound;
        if (ai.mode === 'none') vx = cfg.physics === 'mine' ? -vx * 0.45 : 0;
      } else if (nextX >= rightBound) {
        nextX = rightBound;
        if (ai.mode === 'none') vx = cfg.physics === 'mine' ? -vx * 0.45 : 0;
      }
      let supported = false;
      if (
        nextX >= LEDGE.x &&
        nextX <= LEDGE.x + LEDGE.w &&
        y <= ledgeY &&
        nextY >= ledgeY &&
        vy >= 0
      ) {
        nextY = ledgeY;
        vy = cfg.physics === 'mine' && Math.abs(vy) > 2.2 && ai.mode === 'none' ? -vy * 0.35 : 0;
        if (vy === 0) {
          supported = true;
        }
      } else if (nextY >= floorY) {
        nextY = floorY;
        vy = cfg.physics === 'mine' && Math.abs(vy) > 2.2 && ai.mode === 'none' ? -vy * 0.35 : 0;
        if (vy === 0) {
          supported = true;
        }
      }
      if (
        Math.abs(vy) <= 0.5 &&
        (nextY >= floorY - 1 ||
          (nextX >= LEDGE.x &&
            nextX <= LEDGE.x + LEDGE.w &&
            Math.abs(nextY - ledgeY) <= 2))
      ) {
        supported = true;
      }
      if (supported) {
        if (ai.mode === 'none') {
          vx *= 0.8;
          grounded = true;
        } else if (Math.abs(vx) > 0.35) {
          // Wait for landing/knockback slide to settle before resuming walk steps
          vx *= 0.72;
          grounded = false;
        } else {
          vx = 0;
          grounded = true;
        }
      }
    } else {
      nextX = clamp(nextX, leftBound, rightBound);
      nextY = clamp(nextY, ceilingY, flyFloorY);
    }

    x = nextX;
    y = nextY;

    // 3. Target acquisition (for "walk", showcase walk -> pause -> walk -> jump first)
    if (ai.mode === 'walk' && grounded) {
      groundedTicks += 1;
    }
    const showcaseReady = ai.mode !== 'walk' || (groundedTicks >= 82 && showcaseJumpDone);
    const allowDetect =
      ai.mode !== 'none' &&
      ai.detectRadius > 0 &&
      showcaseReady &&
      (ai.aggroOn === 'always' || ai.aggroOn === 'turn_owner' || tick >= 58);
    if (allowDetect) {
      let bestId: number | null = null;
      let bestDist = Infinity;
      for (const t of layout.targets) {
        const d = Math.hypot(t.x - x, t.y - y);
        if (d <= ai.detectRadius && d < bestDist) {
          bestDist = d;
          bestId = t.id;
        }
      }
      if (bestId !== null && targetId !== bestId) {
        targetId = bestId;
        orbitTicksLeft = 0;
      } else if (bestId === null) {
        targetId = null;
      }
    }

    const lockedTarget =
      targetId !== null ? layout.targets.find((t) => t.id === targetId) ?? null : null;

    // 4. AI behavior step
    if (ai.mode === 'none') {
      if (Math.hypot(vx, vy) > 0.2) {
        if (vx > 0.12) curFacing = 1;
        else if (vx < -0.12) curFacing = -1;
      }
      setState('idle', tick);
    } else if (ai.mode === 'walk' || (ai.mode === 'walk_fly' && !lockedTarget)) {
      if (ai.mode === 'walk_fly') aggroFlying = false;
      const onLedge =
        x >= LEDGE.x && x <= LEDGE.x + LEDGE.w && Math.abs(y - ledgeY) <= 2;
      if (!grounded) {
        setState(lockedTarget && ai.engageMode === 'dive' ? 'dive' : 'jump', tick);
      } else if (lockedTarget) {
        const tdx = lockedTarget.x - x;
        const tdy = lockedTarget.y - y;
        const dist = Math.hypot(tdx, tdy);
        if (
          (ai.engageMode === 'explode' || ai.engageMode === 'dive') &&
          dist <= Math.max(12, ai.triggerRadius)
        ) {
          explodeTick = tick;
          explodeX = x;
          explodeY = y;
        } else {
          const dir: 1 | -1 = tdx >= 0 ? 1 : -1;
          curFacing = dir;
          if (ai.engageMode === 'standoff' && dist <= (ai.standoffMax || 160)) {
            // Stand still inside standoff band (never backpedal off a ledge).
            vx = 0;
            setState(firePhase === 'windup' || firePhase === 'burst' ? 'fire' : 'idle', tick);
          } else if (ai.engageMode === 'dive' && dist <= 160 && jumpCd <= 0 && ai.jumpSpeed > 0) {
            applyJump(dir, false, tick, 1.2, 'dive');
          } else if (tdy < -26 && Math.abs(tdx) <= 140 && jumpCd <= 0 && ai.jumpSpeed > 0) {
            applyJump(dir, false, tick);
          } else {
            const spd =
              ai.chaseSpeed > 0
                ? ai.chaseSpeed
                : ai.walkSpeed * (ai.engageMode === 'dive' ? 1.55 : 1.35);
            const probeX = x + dir * clamp(spd, 0.4, 6);
            const steppedOffLedge = onLedge && (probeX < LEDGE.x || probeX > LEDGE.x + LEDGE.w);
            const hitWall =
              probeX <= leftBound || probeX >= rightBound || (showWall && Math.abs(probeX - WALL_X) <= 18);
            if (steppedOffLedge) {
              const shouldEdgeJump =
                ai.edgeJumpSpeed > 0 || (tdy <= 12 && ai.jumpSpeed > 0);
              if (shouldEdgeJump && jumpCd <= 0) {
                x = probeX;
                applyJump(dir, ai.edgeJumpSpeed > 0, tick);
              } else {
                x = probeX;
                vx = dir * clamp(spd, 0.4, 6);
                vy = 0.25;
                setState('jump', tick);
              }
            } else if (hitWall) {
              const wallClearable = !sampleSolidAt(probeX + dir * 20, y - 22, showWall, restOff);
              if (jumpCd <= 0 && ai.jumpSpeed > 0 && wallClearable) {
                applyJump(dir, false, tick);
              } else if (jumpCd <= 0 && ai.jumpSpeed > 0 && ai.onWall === 'jump') {
                applyJump((dir === 1 ? -1 : 1) as 1 | -1, false, tick);
              } else {
                curFacing = (dir === 1 ? -1 : 1) as 1 | -1;
                vx = 0;
                setState('idle', tick);
              }
            } else {
              x = probeX;
              vx = 0;
              setState(ai.engageMode === 'dive' ? 'dive' : 'chase', tick);
            }
          }
        }
      } else if (!showcaseJumpDone) {
        const gt = groundedTicks - 1;
        if (gt < 28 || (gt >= 42 && gt < 70)) {
          const spd = clamp(ai.walkSpeed, 0.25, 6);
          const probeX = x + curFacing * spd;
          const hitBound =
            probeX <= leftBound ||
            probeX >= rightBound ||
            (showWall && curFacing > 0 && probeX >= WALL_X - 18);
          if (hitBound) {
            curFacing = (curFacing === 1 ? -1 : 1) as 1 | -1;
          } else {
            x = probeX;
          }
          vx = 0;
          setState('walk', tick);
        } else if (gt >= 28 && gt < 42) {
          vx = 0;
          setState('idle', tick);
        } else {
          showcaseJumpDone = true;
          applyJump(curFacing, false, tick);
        }
      } else {
        patrolLeft -= 1;
        if (patrolPhase === 'active') {
          if (patrolLeft <= 0) {
            patrolPhase = 'pause';
            patrolLeft = patrolWalkPause;
            vx = 0;
            setState('idle', tick);
          } else {
            const spd = clamp(ai.walkSpeed, 0.25, 6);
            const probeX = x + curFacing * spd;
            const steppedOffLedge = onLedge && (probeX < LEDGE.x || probeX > LEDGE.x + LEDGE.w);
            const hitBound =
              probeX <= leftBound ||
              probeX >= rightBound ||
              (showWall && curFacing > 0 && probeX >= WALL_X - 18);
            const wallProbeY = y - Math.max(6, (ai.stepHeight || 4) + 2);
            const ledgeAhead =
              sampleSolidAt(probeX + curFacing * 18, wallProbeY, showWall, restOff) &&
              !sampleSolidAt(probeX + curFacing * 18, wallProbeY - 22, showWall, restOff);
            if (steppedOffLedge) {
              // Edge jump only when edgeJumpSpeed > 0 (not forced by onWall === 'jump')
              if (ai.edgeJumpSpeed > 0 && jumpCd <= 0) {
                x = probeX;
                applyJump(curFacing, true, tick);
              } else {
                x = probeX;
                vx = curFacing * spd;
                vy = 0.25;
                setState('jump', tick);
              }
            } else if (hitBound || (ledgeAhead && ai.onWall === 'jump')) {
              const wallClearable = !sampleSolidAt(probeX + curFacing * 20, y - 22, showWall, restOff);
              if (ai.onWall === 'jump' && jumpCd <= 0 && ai.jumpSpeed > 0) {
                if (wallClearable) {
                  applyJump(curFacing, false, tick);
                } else {
                  // Tall wall: reverse and hop away like WA Sheep
                  applyJump((curFacing === 1 ? -1 : 1) as 1 | -1, false, tick);
                }
              } else if (ai.onWall === 'stop') {
                patrolPhase = 'pause';
                patrolLeft = patrolWalkPause;
                vx = 0;
                setState('idle', tick);
              } else {
                curFacing = (curFacing === 1 ? -1 : 1) as 1 | -1;
                vx = 0;
                setState('walk', tick);
              }
            } else {
              x = probeX;
              vx = 0;
              setState('walk', tick);
            }
          }
        } else {
          vx = 0;
          setState('idle', tick);
          if (patrolLeft <= 0) {
            burstCounter += 1;
            patrolPhase = 'active';
            patrolLeft = patrolWalkDur;
            curFacing = pickPatrolDir(burstCounter);
            setState('walk', tick);
          }
        }
      }
    } else if (ai.mode === 'fly' || (ai.mode === 'walk_fly' && lockedTarget)) {
      if (ai.mode === 'walk_fly' && !aggroFlying) {
        aggroFlying = true;
        vy = Math.min(vy, -2.5);
      }
      const upW = ai.upWeight || 0.72;
      const dnW = ai.downWeight || 1.15;
      const damp = clamp(ai.damping || 0.94, 0.5, 0.99);

      if (lockedTarget) {
        const tdx = lockedTarget.x - x;
        const tdy = lockedTarget.y - y;
        const dist = Math.hypot(tdx, tdy);
        if (
          (ai.engageMode === 'explode' || ai.engageMode === 'dive') &&
          dist <= Math.max(12, ai.triggerRadius)
        ) {
          explodeTick = tick;
          explodeX = x;
          explodeY = y;
        } else if (ai.engageMode === 'orbit') {
          const orbR = Math.max(14, ai.orbitRadius || 42);
          if (orbitTicksLeft <= 0 && dist <= orbR + 18) {
            orbitTicksLeft = Math.min(70, Math.max(20, ai.orbitTicks || 55));
            orbitAngle = Math.atan2(y - lockedTarget.y, x - lockedTarget.x);
          }
          if (orbitTicksLeft > 0) {
            setState('orbit', tick);
            const orbSpd = ai.orbitSpeed || 3.4;
            orbitAngle += orbSpd / orbR;
            const aimX = lockedTarget.x + Math.cos(orbitAngle) * orbR;
            const aimY = lockedTarget.y + Math.sin(orbitAngle) * orbR;
            const wantVx = (aimX - x) * 0.35;
            const wantVy = (aimY - y) * 0.35;
            vx = vx * 0.75 + wantVx;
            vy = vy * 0.75 + wantVy;
            orbitTicksLeft -= 1;
            if (orbitTicksLeft === 0 && ai.thenExplode) {
              explodeTick = tick;
              explodeX = x;
              explodeY = y;
            }
          } else {
            setState('chase', tick);
            const spx = ai.chaseSpeed > 0 ? ai.chaseSpeed : ai.speedX * 1.35;
            const spy = ai.chaseSpeed > 0 ? ai.chaseSpeed : ai.speedY * 1.35;
            const gain = ai.chaseGain > 0 ? ai.chaseGain : 1.6;
            const inv = dist > 0.001 ? 1 / dist : 0;
            const wantVx = tdx * inv * spx;
            const wantVy = tdy * inv * spy;
            const yW = wantVy < 0 ? upW : dnW;
            vx = vx * damp + wantVx * (1 - damp) * gain;
            vy = vy * damp + wantVy * (1 - damp) * gain * yW;
          }
        } else if (ai.engageMode === 'standoff') {
          setState('chase', tick);
          const smin = ai.standoffMin || 90;
          const smax = ai.standoffMax || 160;
          if (dist >= smin && dist <= smax) {
            vx *= 0.88;
            vy *= 0.88;
          } else {
            const sign = dist < smin ? -1 : 1;
            const spx = ai.chaseSpeed > 0 ? ai.chaseSpeed : ai.speedX * 1.2;
            const spy = ai.chaseSpeed > 0 ? ai.chaseSpeed : ai.speedY * 1.2;
            const gain = ai.chaseGain > 0 ? ai.chaseGain : 1.6;
            const inv = dist > 0.001 ? 1 / dist : 0;
            const wantVx = tdx * sign * inv * spx;
            const wantVy = tdy * sign * inv * spy;
            const yW = wantVy < 0 ? upW : dnW;
            vx = vx * damp + wantVx * (1 - damp) * gain;
            vy = vy * damp + wantVy * (1 - damp) * gain * yW;
          }
        } else if (ai.engageMode === 'dive') {
          setState('dive', tick);
          const spx = ai.chaseSpeed > 0 ? ai.chaseSpeed : ai.speedX * 1.85;
          const spy = ai.chaseSpeed > 0 ? ai.chaseSpeed : ai.speedY * 1.85;
          const gain = ai.chaseGain > 0 ? ai.chaseGain : 2.2;
          const inv = dist > 0.001 ? 1 / dist : 0;
          const wantVx = tdx * inv * spx;
          const wantVy = tdy * inv * spy;
          const yW = wantVy > 0 ? Math.max(1.25, dnW) : upW;
          vx = vx * damp + wantVx * (1 - damp) * gain;
          vy = vy * damp + wantVy * (1 - damp) * gain * yW;
        } else {
          setState('chase', tick);
          const spx = ai.chaseSpeed > 0 ? ai.chaseSpeed : ai.speedX * 1.35;
          const spy = ai.chaseSpeed > 0 ? ai.chaseSpeed : ai.speedY * 1.35;
          const gain = ai.chaseGain > 0 ? ai.chaseGain : 1.6;
          const inv = dist > 0.001 ? 1 / dist : 0;
          const wantVx = tdx * inv * spx;
          const wantVy = tdy * inv * spy;
          const yW = wantVy < 0 ? upW : dnW;
          vx = vx * damp + wantVx * (1 - damp) * gain;
          vy = vy * damp + wantVy * (1 - damp) * gain * yW;
        }
      } else {
        patrolLeft -= 1;
        if (patrolPhase === 'active') {
          setState('fly', tick);
          if (patrolLeft <= 0) {
            patrolPhase = 'pause';
            patrolLeft = patrolFlyPause;
          } else {
            if (x <= leftBound + 18) curFacing = 1;
            else if (x >= rightBound - 18) curFacing = -1;
            const hoverY = clamp(spawnY - 40 + Math.sin(tick * 0.09) * 34, ceilingY + 24, flyFloorY - 24);
            const wantVx = curFacing * (ai.speedX || 2.6);
            const wantVy = clamp((hoverY - y) * 0.12, -(ai.speedY || 2.0), ai.speedY || 2.0);
            const yW = wantVy < 0 ? upW : dnW;
            vx = vx * damp + wantVx * (1 - damp) * 1.35;
            vy = vy * damp + wantVy * (1 - damp) * 1.45 * yW;
          }
        } else {
          setState('idle', tick);
          vx *= 0.86;
          vy *= 0.86;
          if (y > flyFloorY - 8) vy -= 0.15;
          if (patrolLeft <= 0) {
            burstCounter += 1;
            patrolPhase = 'active';
            patrolLeft = patrolFlyDur;
            curFacing = pickPatrolDir(burstCounter);
          }
        }
      }
    }
    if (ai.mode === 'none') {
      const moving = Math.abs(vx) > 0.15 || Math.abs(vy) > 0.15;
      if (grav > 0) {
        setState(!grounded || moving ? 'jump' : 'idle', tick);
      } else {
        setState(moving ? 'fly' : 'idle', tick);
      }
    }

    // 4b. Actor Firing preview state machine
    if (firing && explodeTick < 0) {
      const canShoot = !firing.requireGrounded || currentlyFlying || grounded;
      const pickFireTarget = () => {
        let best = null;
        let bestDist = Infinity;
        for (const t of layout.targets) {
          const d = Math.hypot(t.x - x, t.y - y);
          if (d >= firing.minRange && d <= firing.maxRange && d < bestDist) {
            bestDist = d;
            best = t;
          }
        }
        return best;
      };
      if (firePhase === 'cooldown') {
        if (tick >= fireTimer) firePhase = 'idle';
      } else if (firePhase === 'idle' && canShoot) {
        const ft = pickFireTarget();
        if (ft) {
          const m = muzzleAt(x, y, curFacing, headAngleDeg);
          const sol = solvePreviewShot(m.x, m.y, ft.x, ft.y - 6);
          if (sol) {
            fireTargetId = ft.id;
            fireSol = sol;
            aimTargetDeg = sol.angleDeg;
            curFacing = ft.x >= x ? 1 : -1;
            burstLeft = Math.max(1, firing.burstCount);
            firePhase = firing.windupTicks > 0 ? 'windup' : 'burst';
            fireTimer = tick + Math.max(0, firing.windupTicks);
          }
        } else {
          aimTargetDeg = null;
        }
      } else if (firePhase === 'windup') {
        const ft = layout.targets.find((t) => t.id === fireTargetId);
        if (ft) {
          const m = muzzleAt(x, y, curFacing, headAngleDeg);
          const sol = solvePreviewShot(m.x, m.y, ft.x, ft.y - 6);
          if (sol) {
            fireSol = sol;
            aimTargetDeg = sol.angleDeg;
            curFacing = ft.x >= x ? 1 : -1;
          }
        }
        if (tick >= fireTimer) {
          firePhase = 'burst';
          fireTimer = tick;
        }
      } else if (firePhase === 'burst' && tick >= fireTimer) {
        const ft = layout.targets.find((t) => t.id === fireTargetId);
        const m = muzzleAt(x, y, curFacing, headAngleDeg);
        const sol = (ft && firing.reaimEachShot ? solvePreviewShot(m.x, m.y, ft.x, ft.y - 6) : null) ?? fireSol;
        const intTicks = Math.max(1, Math.round(firing.burstIntervalMs / 20));
        if (sol) {
          const endX = sol.kind === 'beam' && ft ? ft.x : m.x + sol.vx * sol.T;
          const endY =
            sol.kind === 'beam' && ft
              ? ft.y - 6
              : m.y + sol.vy * sol.T + 0.5 * sol.grav * sol.T * (sol.T + 1);
          shots.push({
            kind: sol.kind,
            startTick: tick,
            x0: m.x,
            y0: m.y,
            vx: sol.vx,
            vy: sol.vy,
            endX,
            endY,
            gravity: sol.grav,
            durationTicks: sol.kind === 'beam' ? 14 : Math.max(8, sol.T),
          });
          fireAnimUntil = tick + Math.max(8, intTicks);
        }
        burstLeft -= 1;
        if (burstLeft <= 0) {
          firePhase = 'cooldown';
          fireTimer = tick + Math.max(0, firing.cooldownTicks);
        } else {
          fireTimer = tick + intTicks;
        }
      }
      if (firing.moveWhileFiring === 'pause' && (firePhase === 'windup' || firePhase === 'burst')) {
        if (currentlyFlying) {
          vx *= 0.82;
          vy *= 0.82;
        } else if (grounded) {
          vx = 0;
        }
        if (art.states.fire) setState('fire', tick);
      }
    }

    // 5. Visual orientation & turn_rate smoothing matching wfws_actor.lua
    if (vx > 0.12) curFacing = 1;
    else if (vx < -0.12) curFacing = -1;

    let targetDeg = 0;
    if (art.rot === 'direction') {
      if (vx !== 0 || vy !== 0) {
        targetDeg = (Math.atan2(vy, Math.abs(vx) + 0.001) * 180) / Math.PI;
      }
    } else if (art.rot === 'roam') {
      if (aiState === 'idle' || (ai.mode === 'walk' && aiState !== 'jump')) {
        targetDeg = 0;
      } else if (vx !== 0 || vy !== 0) {
        const rawDeg = (Math.atan2(vy, Math.abs(vx) + 0.001) * 180) / Math.PI;
        targetDeg = clamp(rawDeg, -Math.abs(art.tiltUp || 25), Math.abs(art.tiltDown || 25));
      }
    }
    const turnRate = clamp(art.turnRate ?? 1.0, 0.05, 1.0);
    angleDeg += shortArc(angleDeg, targetDeg) * turnRate;

    if (head) {
      const restWorld = curFacing < 0 ? normDeg(180 - head.restAngleDeg) : head.restAngleDeg;
      let desired = restWorld;
      if (head.aimMode === 'firing' && aimTargetDeg !== null) {
        desired = aimTargetDeg;
      } else if (head.aimMode === 'target') {
        const tid = fireTargetId ?? targetId;
        const t = tid !== null ? layout.targets.find((wt) => wt.id === tid) : null;
        if (t) {
          if (Math.abs(t.x - x) > 1) curFacing = t.x >= x ? 1 : -1;
          desired = (Math.atan2(t.y - y, t.x - x) * 180) / Math.PI;
        }
      }
      desired = clampHeadDeg(desired, curFacing);
      headAngleDeg = normDeg(headAngleDeg + shortArc(headAngleDeg, desired) * clamp(head.turnRate, 0.05, 1.0));
    }

    samples.push({
      x,
      y,
      vx,
      vy,
      facing: curFacing,
      aiState,
      animAge: tick - stateStartTick,
      angleDeg,
      headAngleDeg,
      headFiring: tick < fireAnimUntil,
      alive: explodeTick < 0,
      explodeAge: explodeTick >= 0 ? 0 : -1,
      targetId,
      grounded,
    });
  }

  return {
    samples,
    shots,
    totalFrames,
    explodeTick,
    explodeX,
    explodeY,
    detectRadius: ai.detectRadius,
    spawnX,
    spawnY,
    cfg,
  };
}
