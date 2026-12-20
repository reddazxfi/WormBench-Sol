/**
 * Sequence timing, scale curves, and pose state for weapon pick/draw-out,
 * put-away, and thrown fire animations in the 50 Hz preview loop.
 *
 * Formulas match the WormBench engine ground truth directly:
 * - `holdGrowScale`: `worm_hold.rs::grow(counter)` (21 ticks, 0..=20: blank
 *   frame 0, spring overshoot pop to 1.215 at tick 9, settle through 1.015,
 *   dip 0.90/0.95, and full 1.0 at tick 20).
 * - `holdPutAwayPose`: `worm_hold.rs::put_pose(last_aim, counter)` (20 ticks:
 *   swings aim to 0.5 at full scale, then to 0.2 while shrinking to 0.0).
 * - `pickStripFrame` / `putAwayStripFrame`: `worm_sprite.rs` (`HOLD = 2`,
 *   25 Hz = 2 game ticks per frame, clamped at the last frame; reversed via
 *   `SPRITE_REVERSE` in `sprite.rs::draw_phase` for put-away).
 * - Thrown sequence: `wthrow` follow-through -> `wthrbak` arm return (10
 *   frames @ 25 Hz = 20 ticks, `worm_sprite.rs` line 316) -> `pick` (`w*lnk`
 *   at 2 ticks/frame and/or `holdGrowScale` over 21 ticks) -> smooth aim
 *   return back to `targetAimDeg`.
 */

export const THROW_ANIM_TICKS = 9;
/** `wthrbak`: 10 frames at 25 Hz (`HOLD = 2` ticks per frame). */
export const THROW_BACK_TICKS = 20;
/** `worm_hold.rs::grow`: 21 ticks (`counter` 0..=20, blank tick 0, 1.0 at tick 20). */
export const THROW_PICK_TICKS = 21;
/** `worm_sprite.rs::HOLD`: 2 50 Hz ticks per animation frame (25 Hz). */
export const WORM_SPRITE_HOLD_TICKS = 2;

export type ThrownFirePhase = 'throw' | 'throw_back' | 'pick' | 'aim_return' | 'done';

export interface ThrownFireState {
  phase: ThrownFirePhase;
  aimDeg: number;
  /** 0-based tick inside the active `throw_back` phase (0..THROW_BACK_TICKS-1). */
  throwBackTick: number;
  /** 0-based tick inside the active `pick` phase (0..THROW_PICK_TICKS-1). */
  pickTick: number;
  /** Normalized progress across `pick` (0..1). */
  pickProgress: number;
  role: 'firing' | 'aim';
  /** Engine `grow(counter)` scale during `pick`, `0` during `throw_back`, `1` otherwise. */
  putAwayShrink: number;
}

/**
 * Exact port of `worm_hold.rs::grow(counter: u8)` (also mirrored by
 * `wfws_sprite_builder.lua::hold_grow`).
 *
 * - `counter = 0`: `0.0` (first aim frame is blank)
 * - `counter = 1..=9`: `2.7 * c / 20` (`0.135 .. 1.215`, fast overshoot pop)
 * - `counter = 10..=17`: `size - 0.025` per tick (`1.190 .. 1.015`)
 * - `counter = 18`: `0.90`, `counter = 19`: `0.95`, `counter >= 20`: `1.0`
 */
export function holdGrowScale(counter: number): number {
  const maxC = Math.min(20, Math.max(0, Math.floor(counter)));
  let size = 0;
  for (let c = 0; c <= maxC; c += 1) {
    if (c >= 20) {
      size = 1.0;
    } else if (c > 17) {
      size = c / 20;
    } else if (c > 9) {
      size -= 0.025;
    } else {
      size = (2.7 * c) / 20;
    }
  }
  return size;
}

/**
 * Exact port of `worm_hold.rs::put_pose(last_aim: f32, counter: u8)`:
 * counter starts at 20 and counts down to 0 at 50 Hz.
 */
export function holdPutAwayPose(
  lastAimT: number,
  counter: number,
): { aimT: number; scale: number } {
  const clamped = Math.max(0, Math.min(20, counter));
  const t = 1.0 - clamped / 20.0;
  if (t < 0.5) {
    return {
      aimT: lastAimT + (0.5 - lastAimT) * (t * 2.0),
      scale: 1.0,
    };
  }
  return {
    aimT: 0.5 + (0.2 - 0.5) * ((t - 0.5) * 2.0),
    scale: Math.max(0, 1.0 - (t - 0.5) * 2.0),
  };
}

/**
 * One-shot 25 Hz (`HOLD = 2` ticks per frame) frame index for stock `w*lnk`,
 * `wthrbak`, and custom `wthrow*` draw strips (`worm_sprite.rs::drive_phase`).
 */
export function pickStripFrame(tick: number, frames: number): number {
  const count = Math.max(1, Math.floor(frames));
  const idx = Math.floor(Math.max(0, tick) / WORM_SPRITE_HOLD_TICKS);
  return Math.min(count - 1, idx);
}

/**
 * Reversed one-shot 25 Hz frame index for put-away (`SPRITE_REVERSE` in
 * `sprite.rs::draw_phase` + `HOLD = 2` in `worm_sprite.rs::drive_phase`).
 */
export function putAwayStripFrame(tick: number, frames: number): number {
  const count = Math.max(1, Math.floor(frames));
  return Math.max(0, count - 1 - pickStripFrame(tick, count));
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
  return (
    THROW_ANIM_TICKS +
    THROW_BACK_TICKS +
    THROW_PICK_TICKS +
    aimTransitionTicks(targetAimDeg)
  );
}

export function evalThrownFireSequence(sinceShot: number, targetAimDeg: number): ThrownFireState {
  if (sinceShot < 0) {
    return {
      phase: 'done',
      aimDeg: targetAimDeg,
      throwBackTick: 0,
      pickTick: THROW_PICK_TICKS - 1,
      pickProgress: 1,
      role: 'aim',
      putAwayShrink: 1,
    };
  }
  if (sinceShot < THROW_ANIM_TICKS) {
    return {
      phase: 'throw',
      aimDeg: targetAimDeg,
      throwBackTick: 0,
      pickTick: 0,
      pickProgress: 0,
      role: 'firing',
      putAwayShrink: 1,
    };
  }
  const backStart = THROW_ANIM_TICKS;
  const pickStart = backStart + THROW_BACK_TICKS;
  if (sinceShot < pickStart) {
    return {
      phase: 'throw_back',
      aimDeg: 0,
      throwBackTick: sinceShot - backStart,
      pickTick: 0,
      pickProgress: 0,
      role: 'aim',
      putAwayShrink: 0,
    };
  }
  const returnStart = pickStart + THROW_PICK_TICKS;
  if (sinceShot < returnStart) {
    const pickTick = sinceShot - pickStart;
    const pickProgress = Math.min(1, pickTick / Math.max(1, THROW_PICK_TICKS - 1));
    return {
      phase: 'pick',
      aimDeg: 0,
      throwBackTick: THROW_BACK_TICKS - 1,
      pickTick,
      pickProgress,
      role: 'aim',
      putAwayShrink: holdGrowScale(pickTick),
    };
  }
  const transTicks = aimTransitionTicks(targetAimDeg);
  if (transTicks > 0 && sinceShot < returnStart + transTicks) {
    const transTick = sinceShot - returnStart;
    const frac = Math.min(1, (transTick + 1) / transTicks);
    return {
      phase: 'aim_return',
      aimDeg: targetAimDeg * frac,
      throwBackTick: THROW_BACK_TICKS - 1,
      pickTick: THROW_PICK_TICKS - 1,
      pickProgress: 1,
      role: 'aim',
      putAwayShrink: 1,
    };
  }
  return {
    phase: 'done',
    aimDeg: targetAimDeg,
    throwBackTick: THROW_BACK_TICKS - 1,
    pickTick: THROW_PICK_TICKS - 1,
    pickProgress: 1,
    role: 'aim',
    putAwayShrink: 1,
  };
}
