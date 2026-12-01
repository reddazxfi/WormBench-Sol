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
    'anim' | 'frames' | 'pingpong' | 'animSpeed' | 'spinRate' | 'scale' | 'mirror'
  >,
  missileGlobal: Pick<MissileSpriteConfig, 'size' | 'angle' | 'offsetX' | 'offsetY' | 'roamTilt'>,
  isDigRole = false,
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

    if (numFrames > 1) {
      phase += (userAnimSpeed * 30) / 1000;
      if (phase > 0.99) phase = 0;
      if (roleCfg.pingpong) {
        const span = 2 * numFrames - 2;
        const idx = Math.floor(phase * span) % span;
        frame = idx < numFrames ? idx : span - idx;
      } else {
        frame = Math.floor(phase * numFrames) % numFrames;
      }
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
  const TAU = Math.PI * 2;
  const limit = Math.max(0, Math.min(traj.length - 1, Math.round(tick)));

  let rot = 0;
  for (let i = 0; i <= limit; i += 1) {
    const pt = traj[i];
    const vx = pt?.vx ?? 1;
    const vy = pt?.vy ?? 0;
    const dir = vx > 0 ? 1 : vx < 0 ? -1 : 0;

    if (mode === 0) {
      rot += vx * 0.06;
    } else if (mode === 2) {
      rot = Math.atan2(vy, vx) + Math.PI / 2;
    } else if (mode === 3) {
      rot += 0.5 * (vx * 0.15 + Math.abs(vy) * 0.01 * dir);
    } else if (mode === 4) {
      rot += 0.5 * 0.5 * (dir || 1);
    } else if (mode === 5) {
      rot += 0.8 * 0.5 * (dir || 1);
    } else if (mode === 6) {
      rot += 1.35 * 0.5 * (dir || 1);
    } else {
      // Mode 1 (Continuous spin) and unknown fallback values spin steadily.
      rot += 0.22 * (fps / 15) * (dir || 1);
    }
  }

  let frameIdx = 0;
  if (frames > 1) {
    if ((mode === 1 || (mode < 0 || mode > 6)) && (play === 'once' || play === 'pingpong' || frames < 16)) {
      const raw = Math.max(0, Math.floor((Math.max(0, tick) * fps) / 50));
      if (play === 'once') {
        frameIdx = Math.min(frames - 1, raw);
      } else if (play === 'pingpong' && frames >= 3) {
        const span = 2 * frames - 2;
        const m = raw % span;
        frameIdx = m >= frames ? span - m : m;
      } else {
        frameIdx = raw % frames;
      }
    } else {
      const norm = ((rot % TAU) + TAU) % TAU;
      frameIdx = Math.floor((norm / TAU) * frames) % frames;
    }
  }

  return { rot, frameIdx };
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
    recordAnimation?: number;
    columns?: number;
  },
): void {
  if (!img.complete || img.naturalWidth <= 0) return;
  const fileName = opts.asset?.fileName || opts.asset?.file?.name || '';
  const isGif = /\.gif$/i.test(fileName);
  const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, opts.asset?.frames, {
    columns: opts.columns ?? 1,
    isGif,
  });
  const traj = opts.traj && opts.traj.length > 0 ? opts.traj : [{ vx: opts.vx, vy: opts.vy }];
  const { rot, frameIdx } = evaluateRecordAnimation(
    traj,
    opts.tick,
    opts.recordAnimation ?? 0,
    {
      frames: strip.frames,
      fps: opts.asset?.fps ?? 15,
      play: opts.asset?.play ?? 'loop',
    },
  );

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(opts.x, opts.y);

  if (strip.frames > 1) {
    const sx = strip.orientation === 'horizontal' ? frameIdx * strip.cellW : 0;
    const sy = strip.orientation === 'vertical' ? frameIdx * strip.cellH : 0;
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
    ctx.rotate(rot);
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
