import type { WeaponProject } from '../../types/weapon';
import { DEFAULT_AIM_CLIP, evalClip, type ClipPose } from '../../data/aimClip';
import { DEFAULT_MELEE, MELEE_SLACK, meleeHits, meleeScan, meleeStrikes } from '../../data/melee';
import { DEFAULT_STAGE_LAYOUT, type StageLayout } from '../types';

export interface MeleeHitResult {
  tick: number;
  damage: number;
  poison: number;
  taze: boolean;
  boxCenterX: number;
  boxCenterY: number;
  halfW: number;
  halfH: number;
  originX: number;
  originY: number;
  scanAngle: number;
  scanVx: number;
  scanVy: number;
  radius: number;
  width: number;
  slack: number;
  hitTargetIds: number[];
}

export interface MeleeSimSnapshot {
  swingFrame: number;
  totalFrames: number;
  swingPose: ClipPose | null;
  scanCenterX: number;
  scanCenterY: number;
  halfW: number;
  halfH: number;
  originX: number;
  originY: number;
  scanAngle: number;
  scanVx: number;
  scanVy: number;
  radius: number;
  width: number;
  slack: number;
  strikes: MeleeHitResult[];
  activeHit: MeleeHitResult | null;
  knockbackAge: number;
  knockbackLift: number;
  knockbackPush: number;
}

export function evaluateMeleeSnapshot(
  project: WeaponProject,
  aimDeg: number,
  facing: 1 | -1,
  swingTick: number,
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): MeleeSimSnapshot {
  const shooter = layout.shooter;
  const clip = project.aimClip ?? DEFAULT_AIM_CLIP;
  const melee = { ...DEFAULT_MELEE, ...(project.melee ?? {}) };
  const totalFrames = Math.max(24, Math.round(clip.ticks || 24));
  const frame = Math.max(0, swingTick);
  const swingPose = evalClip(clip, frame);

  const aimT = Math.max(0, Math.min(1, 0.5 + aimDeg / 180));
  const swingDeg = melee.followSwing ? (swingPose?.angle ?? 0) : 0;
  const scan = meleeScan(aimT, facing, swingDeg);

  const radius = Math.max(1, melee.radius ?? 34);
  const width = Math.max(0, melee.width ?? 16);
  const slack = MELEE_SLACK;
  const dist = radius;
  const halfW = (radius + slack) * 0.5;
  const halfH = width;
  const mid = (radius - slack) * 0.5;
  const scanCenterX = shooter.x + scan.vx * mid;
  const scanCenterY = shooter.y + scan.vy * mid;

  const strikesList = meleeStrikes(melee);
  const strikes: MeleeHitResult[] = strikesList.map((s) => {
    const strikeTick = Math.max(0, Math.round(s.frame));
    const strikePose = evalClip(clip, strikeTick);
    const strikeSwingDeg = melee.followSwing ? (strikePose?.angle ?? 0) : 0;
    const strikeScan = meleeScan(aimT, facing, strikeSwingDeg);
    const strikeCenterX = shooter.x + strikeScan.vx * mid;
    const strikeCenterY = shooter.y + strikeScan.vy * mid;
    const hitTargets = layout.targets
      .filter((w) => meleeHits(w, shooter, strikeScan, dist, width, slack))
      .map((w) => w.id);
    return {
      tick: strikeTick,
      damage: s.damage,
      poison: melee.poisonPower ?? 0,
      taze: !!project.electricTazeMines && melee.kind === 'taze',
      boxCenterX: strikeCenterX,
      boxCenterY: strikeCenterY,
      halfW,
      halfH,
      originX: shooter.x,
      originY: shooter.y,
      scanAngle: strikeScan.angle,
      scanVx: strikeScan.vx,
      scanVy: strikeScan.vy,
      radius: dist,
      width,
      slack,
      hitTargetIds: hitTargets,
    };
  });

  let activeHit: MeleeHitResult | null = null;
  let lastLanded: MeleeHitResult | null = null;
  for (const st of strikes) {
    if (frame >= st.tick && frame < st.tick + 12) {
      activeHit = st;
    }
    if (frame >= st.tick && st.hitTargetIds.length > 0) {
      lastLanded = st;
    }
  }

  const knockbackAge = lastLanded ? Math.max(0, frame - lastLanded.tick) : -1;
  return {
    swingFrame: frame,
    totalFrames,
    swingPose,
    scanCenterX,
    scanCenterY,
    halfW,
    halfH,
    originX: shooter.x,
    originY: shooter.y,
    scanAngle: scan.angle,
    scanVx: scan.vx,
    scanVy: scan.vy,
    radius: dist,
    width,
    slack,
    strikes,
    activeHit,
    knockbackAge,
    knockbackLift: melee.lift ?? 8,
    knockbackPush: melee.pushPower ?? 6,
  };
}
