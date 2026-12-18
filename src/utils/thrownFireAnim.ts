/**
 * Sequence timing and pose state for thrown weapons (`hold.thrown = true` or
 * stock thrown weapons) in the 50 Hz preview loop.
 *
 * After firing, WA plays the empty-hand throw pose (`wthrow`, 3x lengthened
 * from 3 ticks to 9 ticks so the throw reads cleanly), returns the worm head
 * to the center (`0` deg) for the weapon pick/draw animation (`hold_grow` /
 * `w*lnk`, 20 ticks), and then sweeps smoothly through every in-between angle
 * frame back to the current aim angle.
 */

export const THROW_ANIM_TICKS = 9;
export const THROW_PICK_TICKS = 20;

export type ThrownFirePhase = 'throw' | 'pick' | 'aim_return' | 'done';

export interface ThrownFireState {
  phase: ThrownFirePhase;
  aimDeg: number;
  pickProgress: number;
  role: 'firing' | 'aim';
  putAwayShrink: number;
}

/**
 * Number of 50 Hz frames needed to step smoothly across the 32-cell directional
 * aim strip from `0` deg center back to `targetAimDeg`.
 */
export function aimTransitionTicks(targetAimDeg: number): number {
  const absDeg = Math.abs(targetAimDeg);
  if (absDeg < 0.5) return 0;
  return Math.max(1, Math.round(absDeg / (180 / 31)));
}

export function thrownSequenceTotalTicks(targetAimDeg: number): number {
  return THROW_ANIM_TICKS + THROW_PICK_TICKS + aimTransitionTicks(targetAimDeg);
}

export function evalThrownFireSequence(sinceShot: number, targetAimDeg: number): ThrownFireState {
  if (sinceShot < 0) {
    return {
      phase: 'done',
      aimDeg: targetAimDeg,
      pickProgress: 1,
      role: 'aim',
      putAwayShrink: 1,
    };
  }
  if (sinceShot < THROW_ANIM_TICKS) {
    return {
      phase: 'throw',
      aimDeg: targetAimDeg,
      pickProgress: 0,
      role: 'firing',
      putAwayShrink: 1,
    };
  }
  if (sinceShot < THROW_ANIM_TICKS + THROW_PICK_TICKS) {
    const pickTick = sinceShot - THROW_ANIM_TICKS;
    const pickProgress = Math.min(1, (pickTick + 1) / THROW_PICK_TICKS);
    return {
      phase: 'pick',
      aimDeg: 0,
      pickProgress,
      role: 'aim',
      putAwayShrink: pickProgress,
    };
  }
  const transTicks = aimTransitionTicks(targetAimDeg);
  if (transTicks > 0 && sinceShot < THROW_ANIM_TICKS + THROW_PICK_TICKS + transTicks) {
    const transTick = sinceShot - THROW_ANIM_TICKS - THROW_PICK_TICKS;
    const frac = Math.min(1, (transTick + 1) / transTicks);
    return {
      phase: 'aim_return',
      aimDeg: targetAimDeg * frac,
      pickProgress: 1,
      role: 'aim',
      putAwayShrink: 1,
    };
  }
  return {
    phase: 'done',
    aimDeg: targetAimDeg,
    pickProgress: 1,
    role: 'aim',
    putAwayShrink: 1,
  };
}
