import type { FlightRoleArt, MissileAnimType, MissileSpriteConfig, PackArtAsset } from '../../types/weapon';
import { DEFAULT_ROAM_TILT } from '../../data/spriteBuilder';
import { resolvePreviewSpriteStrip } from '../../utils/sheetFrames';

export interface FlightTrajectorySample {
  vx: number;
  vy: number;
  grounded?: boolean;
}

export interface EvaluatedFlightSpritePose {
  rot: number;
  drawRot: number;
  angleOffset: number;
  facing: 1 | -1;
  frame: number;
  frames: number;
  scaleMult: number;
  offsetX: number;
  offsetY: number;
}

const ANIM_SPEED_TABLE: Record<string, number> = {
  slow: 0.5,
  medium: 0.8,
  fast: 1.35,
};

function stepSheetFrame(
  phase: number,
  numFrames: number,
  userAnimSpeed: number,
  pingpong?: boolean,
): { phase: number; frame: number } {
  if (numFrames <= 1) return { phase, frame: 0 };
  let nextPhase = phase + (userAnimSpeed * 30) / 1000;
  if (nextPhase > 0.99) nextPhase = 0;
  if (pingpong) {
    const span = 2 * numFrames - 2;
    const idx = Math.floor(nextPhase * span) % span;
    return { phase: nextPhase, frame: idx < numFrames ? idx : span - idx };
  }
  return { phase: nextPhase, frame: Math.floor(nextPhase * numFrames) % numFrames };
}

/**
 * Computes the frame index when `playToCompletion` spreads a strip cleanly across
 * the projectile's fuse duration (Dynamite style). Mirrors `wfws_sprite_builder.completion_frame`.
 */
export function completionFrame(
  elapsedMs: number,
  fuseMs: number,
  numFrames: number,
  pingpong?: boolean,
): number {
  if (numFrames <= 1 || fuseMs <= 0) return 0;
  const t = Math.max(0, Math.min(1, elapsedMs / fuseMs));
  if (pingpong) {
    const span = 2 * numFrames - 2;
    const i = Math.floor(t * span);
    if (i >= span) return 0;
    return i < numFrames ? i : span - i;
  }
  const frame = Math.floor(t * numFrames);
  return frame >= numFrames ? numFrames - 1 : frame;
}

/**
 * Evaluates cumulative rotation, pingpong/loop sprite-sheet frame, horizontal
 * mirror, and `roam` tilt deterministically from tick `0..frameIdx`, matching
 * `HoldPreview.tsx` & `wfws_sprite_builder.lua`.
 */
export function evaluateFlightSpritePose(
  traj: FlightTrajectorySample[],
  frameIdx: number,
  roleCfg: Pick<
    FlightRoleArt,
    'anim' | 'frames' | 'pingpong' | 'playToCompletion' | 'animSpeed' | 'spinRate' | 'scale' | 'mirror'
  >,
  missileGlobal: Pick<MissileSpriteConfig, 'size' | 'angle' | 'offsetX' | 'offsetY' | 'roamTilt'>,
  isDigRole = false,
  fuseMs = 0,
): EvaluatedFlightSpritePose {
  const anim: MissileAnimType = roleCfg.anim || 'rotation';
  const numFrames = Math.max(1, Math.round(roleCfg.frames || 1));
  const userAnimSpeed = roleCfg.animSpeed || 1.0;
  const spinMult = roleCfg.spinRate || 1.0;
  const mirrorOn = roleCfg.mirror !== false;

  const tilt = {
    up: Math.abs(missileGlobal.roamTilt?.up ?? DEFAULT_ROAM_TILT.up),
    down: Math.abs(missileGlobal.roamTilt?.down ?? DEFAULT_ROAM_TILT.down),
    rest: missileGlobal.roamTilt?.rest ?? DEFAULT_ROAM_TILT.rest,
  };
  const restRad = (tilt.rest * Math.PI) / 180;
  const upRad = (tilt.up * Math.PI) / 180;
  const downRad = (tilt.down * Math.PI) / 180;

  let rot = 0;
  let phase = 0;
  let frame = 0;
  let roamLeft = false;

  const limit = Math.max(0, Math.min(traj.length - 1, frameIdx));
  for (let i = 0; i <= limit; i += 1) {
    const pt = traj[i];
    const vx = pt?.vx ?? 1;
    const vy = pt?.vy ?? 0;

    if (anim === 'roam') {
      const speed = Math.hypot(vx, vy);
      if (mirrorOn) {
        if (vx < -0.001) roamLeft = true;
        else if (vx > 0.001) roamLeft = false;
      }
      const hx = mirrorOn ? Math.abs(vx) : vx;
      if (!pt?.grounded) {
        if (speed >= 0.05) rot = Math.atan2(vy, hx) + Math.PI / 2;
      } else if (speed < 0.05) {
        rot = restRad;
      } else {
        const want = Math.atan2(vy, hx) + Math.PI / 2;
        let delta = want - restRad;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        rot = restRad + Math.min(downRad, Math.max(-upRad, delta));
      }
    } else if (anim === 'track') {
      rot = Math.atan2(vy, vx) + Math.PI / 2;
    } else {
      const signVx = vx > 0 ? 1 : vx < 0 ? -1 : 0;
      const effSignVx = signVx || (isDigRole ? 1 : 0);
      if (anim === 'rotation') {
        rot += spinMult * 0.5 * (vx * 0.15 + Math.abs(vy) * 0.01 * effSignVx);
      } else if (anim === 'slow' || anim === 'medium' || anim === 'fast') {
        rot += (ANIM_SPEED_TABLE[anim] || 0.5) * spinMult * 0.5 * effSignVx;
      } else {
        rot = 0;
      }
    }

    if (roleCfg.playToCompletion && numFrames > 1 && fuseMs > 0) {
      frame = completionFrame(i * 20, fuseMs, numFrames, roleCfg.pingpong);
    } else {
      ({ phase, frame } = stepSheetFrame(phase, numFrames, userAnimSpeed, roleCfg.pingpong));
    }
  }

  const lastVx = traj[limit]?.vx ?? 1;
  const roamAnim = anim === 'roam';
  const roamMirror = roamAnim && mirrorOn && roamLeft;
  const facing: 1 | -1 = roamAnim
    ? roamMirror
      ? -1
      : 1
    : mirrorOn && lastVx < 0
      ? -1
      : 1;
  const angleOffset =
    (((missileGlobal.angle ?? 0) * Math.PI) / 180) * (roamMirror || facing < 0 ? -1 : 1);
  const drawRot = roamMirror ? -rot : rot;
  const scaleMult = (roleCfg.scale || 1.0) * (missileGlobal.size ?? 1);

  return {
    rot,
    drawRot,
    angleOffset,
    facing,
    frame,
    frames: numFrames,
    scaleMult,
    offsetX: missileGlobal.offsetX ?? 0,
    offsetY: missileGlobal.offsetY ?? 0,
  };
}

/**
 * Evaluates a dropped round sitting at rest (`vx = 0, vy = 0`) without
 * spinning, while still advancing sheet animation and applying rest tilt.
 */
export function evaluateStationaryFlightSpritePose(
  tick: number,
  wormFacing: 1 | -1,
  roleCfg: Pick<
    FlightRoleArt,
    'anim' | 'frames' | 'pingpong' | 'playToCompletion' | 'animSpeed' | 'scale' | 'mirror'
  >,
  missileGlobal: Pick<MissileSpriteConfig, 'size' | 'angle' | 'offsetX' | 'offsetY' | 'roamTilt'>,
  fuseMs = 0,
): EvaluatedFlightSpritePose {
  const anim: MissileAnimType = roleCfg.anim || 'rotation';
  const numFrames = Math.max(1, Math.round(roleCfg.frames || 1));
  const userAnimSpeed = roleCfg.animSpeed || 1.0;
  const mirrorOn = roleCfg.mirror !== false;
  const restRad = ((missileGlobal.roamTilt?.rest ?? DEFAULT_ROAM_TILT.rest) * Math.PI) / 180;

  let phase = 0;
  let frame = 0;
  const limit = Math.max(0, Math.floor(tick));
  if (roleCfg.playToCompletion && numFrames > 1 && fuseMs > 0) {
    frame = completionFrame(limit * 20, fuseMs, numFrames, roleCfg.pingpong);
  } else {
    for (let i = 0; i <= limit; i += 1) {
      ({ phase, frame } = stepSheetFrame(phase, numFrames, userAnimSpeed, roleCfg.pingpong));
    }
  }

  const facing: 1 | -1 = mirrorOn && wormFacing < 0 ? -1 : 1;
  const rot = anim === 'roam' ? restRad : 0;
  const drawRot = anim === 'roam' && facing < 0 ? -rot : rot;
  const angleOffset = (((missileGlobal.angle ?? 0) * Math.PI) / 180) * (facing < 0 ? -1 : 1);
  const scaleMult = (roleCfg.scale || 1.0) * (missileGlobal.size ?? 1);

  return {
    rot,
    drawRot,
    angleOffset,
    facing,
    frame,
    frames: numFrames,
    scaleMult,
    offsetX: missileGlobal.offsetX ?? 0,
    offsetY: missileGlobal.offsetY ?? 0,
  };
}

/**
 * Draws a sprite strip frame in world space using `evaluateFlightSpritePose`,
 * preserving pixel-art sharpness (`imageSmoothingEnabled = false`) and sheet offsets.
 */
export function drawFlightSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  pose: EvaluatedFlightSpritePose,
  x: number,
  y: number,
): void {
  if (!img.complete || img.naturalWidth <= 0) return;
  const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, pose.frames, {
    columns: 1,
  });
  const frames = Math.max(1, strip.frames);
  const safeFrame = Math.min(frames - 1, Math.max(0, pose.frame));
  const sx = strip.orientation === 'horizontal' ? safeFrame * strip.cellW : 0;
  const sy = strip.orientation === 'vertical' ? safeFrame * strip.cellH : 0;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(x, y);
  ctx.rotate(pose.drawRot + pose.angleOffset);
  ctx.scale(pose.facing * pose.scaleMult, pose.scaleMult);
  if (pose.offsetX || pose.offsetY) {
    ctx.translate(pose.offsetX, pose.offsetY);
  }
  ctx.drawImage(img, sx, sy, strip.cellW, strip.cellH, -strip.cellW / 2, -strip.cellH / 2, strip.cellW, strip.cellH);
  ctx.restore();
}

const TAU = Math.PI * 2;

/**
 * Advances a record-driven rotation angle by one 50 Hz tick using WA's native
 * animation mode (`0..6`):
 * `0` horizontal speed, `1` continuous spin, `2` face flight direction,
 * `3` speed-tracked rotation, `4` upright with a horizontal side flip, and
 * `5..6` medium/fast fixed spin. Mode 4 must not rotate: WA keeps that sprite
 * upright and only mirrors it when the projectile travels left.
 */
export function stepRecordAnimationRot(
  rot: number,
  vx: number,
  vy: number,
  recordAnimation: number,
  fps = 15,
): number {
  const mode = Number.isFinite(recordAnimation) ? Math.round(recordAnimation) : 0;
  const safeFps = Math.max(1, fps);
  const dir = vx > 0 ? 1 : vx < 0 ? -1 : 0;
  if (mode === 0) return rot + vx * 0.06;
  if (mode === 2) return Math.atan2(vy, vx) + Math.PI / 2;
  if (mode === 3) return rot + 0.5 * (vx * 0.15 + Math.abs(vy) * 0.01 * dir);
  if (mode === 4) return rot;
  if (mode === 5) return rot + 0.8 * 0.5 * (dir || 1);
  if (mode === 6) return rot + 1.35 * 0.5 * (dir || 1);
  return rot + 0.22 * (safeFps / 15) * (dir || 1);
}

/**
 * Resolves the strip frame index for a record-driven projectile given its
 * accumulated `rot`, 50 Hz `tick`, and `recordAnimation` mode (`0..6`).
 */
export function recordAnimationFrameIdx(
  rot: number,
  tick: number,
  recordAnimation: number,
  frames: number,
  fps = 15,
  play: 'loop' | 'once' | 'pingpong' = 'loop',
): number {
  const count = Math.max(1, Math.round(frames));
  if (count <= 1) return 0;
  const mode = Number.isFinite(recordAnimation) ? Math.round(recordAnimation) : 0;
  const safeFps = Math.max(1, fps);
  // Mode 4 is upright, not frozen: its strip is a phase animation, so advance
  // it by time while `stepRecordAnimationRot` keeps the sprite from spinning.
  if (mode === 4 || ((mode === 1 || mode < 0 || mode > 6) && (play === 'once' || play === 'pingpong' || count < 16))) {
    const raw = Math.max(0, Math.floor((Math.max(0, tick) * safeFps) / 50));
    if (play === 'once') return Math.min(count - 1, raw);
    if (play === 'pingpong' && count >= 3) {
      const span = 2 * count - 2;
      const m = raw % span;
      return m >= count ? span - m : m;
    }
    return raw % count;
  }
  const norm = ((rot % TAU) + TAU) % TAU;
  if (mode === 2) {
    return Math.round((norm / TAU) * count) % count;
  }
  return Math.floor((norm / TAU) * count) % count;
}

/**
 * Evaluates WA's native record animation modes (`0..6`: `missile.animation`,
 * `missile.homing.animation`, `clusters.bit.animation`,
 * `clusters.bit.homing.animation`) deterministically from tick `0..tick`.
 */
export function evaluateRecordAnimation(
  traj: FlightTrajectorySample[],
  tick: number,
  recordAnimation: number,
  opts?: { frames?: number; fps?: number; play?: 'loop' | 'once' | 'pingpong' },
): { rot: number; frameIdx: number } {
  const frames = Math.max(1, Math.round(opts?.frames ?? 1));
  const fps = Math.max(1, opts?.fps ?? 15);
  const play = opts?.play ?? 'loop';
  const mode = Number.isFinite(recordAnimation) ? Math.round(recordAnimation) : 0;
  const limit = Math.max(0, Math.min(traj.length - 1, Math.round(tick)));

  let rot = 0;
  for (let i = 0; i <= limit; i += 1) {
    const pt = traj[i];
    rot = stepRecordAnimationRot(rot, pt?.vx ?? 1, pt?.vy ?? 0, mode, fps);
  }

  const frameIdx = recordAnimationFrameIdx(rot, tick, mode, frames, fps, play);
  return { rot, frameIdx };
}

/**
 * WA's direction strips index frame 0 pointing up and turn clockwise. A sheep
 * chooses the cell from its flight heading, the same arithmetic PX's
 * orientation(vx, vy) uses, and never rotates the whole sprite.
 */
export function nativeDirectionFrame(vx: number, vy: number, frames: number): number {
  const count = Math.max(1, Math.round(frames));
  if (count <= 1) return 0;
  if (Math.hypot(vx, vy) < 0.001) return 0;
  const deg = (Math.atan2(vx, -vy) * 180) / Math.PI;
  const step = Math.round(deg / (360 / count));
  return ((step % count) + count) % count;
}

/**
 * Draws native pack art without the builder's bitmap rotation. Direction strips
 * slice the cell from the velocity; animation strips advance by tick; a single
 * pose stays upright. This is the sheep and walking-pose path, not sb.flight.
 */
export function drawNativeStrip(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  opts: {
    x: number;
    y: number;
    vx?: number;
    vy?: number;
    tick?: number;
    frames?: number;
    fps?: number;
    play?: 'loop' | 'once' | 'pingpong';
    directional?: boolean;
    animate?: boolean;
    facing?: 1 | -1;
    scale?: number;
    alpha?: number;
  },
): boolean {
  if (!img.complete || img.naturalWidth <= 0) return false;
  const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, opts.frames, {
    columns: 1,
  });
  const frames = Math.max(1, strip.frames);
  let frameIdx = 0;
  if (frames > 1 && opts.directional) {
    frameIdx = nativeDirectionFrame(opts.vx ?? 0, opts.vy ?? 0, frames);
  } else if (frames > 1 && opts.animate) {
    const fps = Math.max(1, opts.fps ?? 15);
    const raw = Math.max(0, Math.floor(((opts.tick ?? 0) * fps) / 50));
    if (opts.play === 'once') {
      frameIdx = Math.min(frames - 1, raw);
    } else if (opts.play === 'pingpong' && frames >= 3) {
      const span = 2 * frames - 2;
      const m = raw % span;
      frameIdx = m >= frames ? span - m : m;
    } else {
      frameIdx = raw % frames;
    }
  }
  const sx = strip.orientation === 'horizontal' ? frameIdx * strip.cellW : 0;
  const sy = strip.orientation === 'vertical' ? frameIdx * strip.cellH : 0;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (opts.alpha !== undefined) ctx.globalAlpha = Math.max(0, Math.min(1, opts.alpha));
  ctx.translate(opts.x, opts.y);
  const scale = opts.scale ?? 1;
  const facing = opts.facing ?? 1;
  if (facing !== 1 || scale !== 1) ctx.scale(facing * scale, scale);
  ctx.drawImage(
    img,
    sx,
    sy,
    strip.cellW,
    strip.cellH,
    -strip.cellW / 2,
    -strip.cellH / 2,
    strip.cellW,
    strip.cellH,
  );
  ctx.restore();
  return true;
}
/**
 * Renders native/packArt projectiles (`strike_sprite`, `cluster_sprite`,
 * `cluster_homing_sprite`) sliced using WormForgeNew's strip rules and animated
 * according to the weapon record's animation mode (`0..6`).
 */
export function drawPackArtProjectile(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  opts: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    tick: number;
    traj?: FlightTrajectorySample[];
    asset?: PackArtAsset;
    frames?: number;
    fps?: number;
    recordAnimation?: number;
    columns?: number;
    /** Play the strip by time even when the record mode freezes rotation. */
    animate?: boolean;
  },
): void {
  if (!img.complete || img.naturalWidth <= 0) return;
  const fileName = opts.asset?.fileName || opts.asset?.file?.name || '';
  const isGif = /\.gif$/i.test(fileName);
  const strip = resolvePreviewSpriteStrip(
    img.naturalWidth,
    img.naturalHeight,
    opts.frames ?? opts.asset?.frames,
    {
      columns: opts.columns ?? 1,
      isGif,
    },
  );
  const traj = opts.traj && opts.traj.length > 0 ? opts.traj : [{ vx: opts.vx, vy: opts.vy }];
  const { rot, frameIdx } = evaluateRecordAnimation(
    traj,
    opts.tick,
    opts.recordAnimation ?? 0,
    {
      frames: strip.frames,
      fps: opts.fps ?? opts.asset?.fps ?? 15,
      play: opts.asset?.play ?? 'loop',
    },
  );

  const mode = Math.round(opts.recordAnimation ?? 0);
  const sideX =
    opts.vx !== 0 ? opts.vx : (traj[traj.length - 1]?.vx ?? 0);
  const play = opts.asset?.play ?? 'loop';
  const fps = Math.max(1, opts.fps ?? opts.asset?.fps ?? 15);
  let drawnFrame = frameIdx;
  if (opts.animate && strip.frames > 1) {
    const raw = Math.max(0, Math.floor((Math.max(0, opts.tick) * fps) / 50));
    if (play === 'once') drawnFrame = Math.min(strip.frames - 1, raw);
    else if (play === 'pingpong' && strip.frames >= 3) {
      const span = 2 * strip.frames - 2;
      const m = raw % span;
      drawnFrame = m >= strip.frames ? span - m : m;
    } else drawnFrame = raw % strip.frames;
  }

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(opts.x, opts.y);
  if (mode === 4) {
    // AnimType 4 is WA's upright projectile animation: no spin, just the
    // horizontal mirror that keeps the sprite facing the way it travels.
    ctx.scale(sideX < 0 ? -1 : 1, 1);
  }

  if (strip.frames > 1) {
    const sx = strip.orientation === 'horizontal' ? drawnFrame * strip.cellW : 0;
    const sy = strip.orientation === 'vertical' ? drawnFrame * strip.cellH : 0;
    ctx.drawImage(
      img,
      sx,
      sy,
      strip.cellW,
      strip.cellH,
      -strip.cellW / 2,
      -strip.cellH / 2,
      strip.cellW,
      strip.cellH,
    );
  } else {
    if (mode !== 4) ctx.rotate(rot);
    ctx.drawImage(
      img,
      0,
      0,
      strip.cellW,
      strip.cellH,
      -strip.cellW / 2,
      -strip.cellH / 2,
      strip.cellW,
      strip.cellH,
    );
  }

  ctx.restore();
}
