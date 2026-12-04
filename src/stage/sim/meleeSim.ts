import type { WeaponProject } from '../../types/weapon';
import { DEFAULT_AIM_CLIP, evalClip, type ClipPose } from '../../data/aimClip';
import { DEFAULT_MELEE, meleeScan, meleeStrikes } from '../../data/melee';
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

  const dist = Math.max(12, melee.radius || 34);
  const halfW = Math.max(8, (melee.radius || 34) * 0.5);
  const halfH = Math.max(8, melee.width || 16);
  const scanCenterX = shooter.x + scan.vx * (dist * 0.5);
  const scanCenterY = shooter.y + scan.vy * (dist * 0.5);

  const strikesList = meleeStrikes(melee);
  const strikes: MeleeHitResult[] = strikesList.map((s) => {
    const hitTargets = layout.targets.filter(
      (w) =>
        Math.abs(w.x - scanCenterX) <= halfW + 14 &&
        Math.abs(w.y - scanCenterY) <= halfH + 14,
    ).map((w) => w.id);
    return {
      tick: Math.max(1, Math.round(s.frame)),
      damage: s.damage,
      poison: melee.poisonPower ?? 0,
      taze: !!project.electricTazeMines && melee.kind === 'taze',
      boxCenterX: scanCenterX,
      boxCenterY: scanCenterY,
      halfW,
      halfH,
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
    strikes,
    activeHit,
    knockbackAge,
    knockbackLift: melee.lift ?? 8,
    knockbackPush: melee.pushPower ?? 6,
  };
}
