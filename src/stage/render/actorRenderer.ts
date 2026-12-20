import type { WeaponProject } from '../../types/weapon';
import { DEFAULT_AIM_CLIP, DEFAULT_AIM_ECHO, evalClip, type ClipPose } from '../../data/aimClip';
import { drawHoldOverlay, type HoldPoseRole } from '../../utils/drawHoldLayer';
import { resolvePreviewSpriteStrip } from '../../utils/sheetFrames';
import { pickStripFrame } from '../../utils/thrownFireAnim';
import { SHOOTER_POS, type StageTargetWorm } from '../types';

export interface StageActorImages {
  wormAim: HTMLImageElement | null;
  wormIdle: HTMLImageElement | null;
  wormHurt: HTMLImageElement | null;
  handMid: HTMLImageElement | null;
  handLower: HTMLImageElement | null;
  handUpper: HTMLImageElement | null;
  defaultHold: HTMLImageElement | null;
  hold: HTMLImageElement | null;
  buffer: HTMLImageElement | null;
  flash: HTMLImageElement | null;
  extraHand: HTMLImageElement | null;
  wormPoseAim: HTMLImageElement | null;
  wormPoseThrow: HTMLImageElement | null;
  wormPoseFire: HTMLImageElement | null;
  /** Stock WA aim/fire/throw/link strips for the record firing subtype. */
  stockWormAim: HTMLImageElement | null;
  stockWormFire: HTMLImageElement | null;
  stockWormThrow?: HTMLImageElement | null;
  stockWormThrowBack?: HTMLImageElement | null;
  stockWormLink?: HTMLImageElement | null;
}

const OFF_SIZE = 160;
const OFF_CENTER = OFF_SIZE / 2;

export function renderShooterWorm(
  ctx: CanvasRenderingContext2D,
  offCanvas: HTMLCanvasElement,
  project: WeaponProject,
  opts: {
    aimDeg: number;
    facing: 1 | -1;
    role: HoldPoseRole;
    roleFrame: number;
    ambientTick: number;
    swingPoseOverride?: ClipPose | null;
    thrownPhase?: 'throw' | 'throw_back' | 'pick' | 'aim_return' | null;
    thrownBackTick?: number;
    thrownPickTick?: number;
    thrownPickProgress?: number;
    putAwayShrink?: number;
    shooter?: { x: number; y: number };
    images: StageActorImages;
  },
): void {
  const {
    aimDeg,
    facing,
    role,
    roleFrame,
    ambientTick,
    swingPoseOverride,
    thrownPhase = null,
    thrownBackTick = 0,
    thrownPickTick = 0,
    putAwayShrink = 1,
    shooter = SHOOTER_POS,
    images,
  } = opts;

  if (offCanvas.width !== OFF_SIZE || offCanvas.height !== OFF_SIZE) {
    offCanvas.width = OFF_SIZE;
    offCanvas.height = OFF_SIZE;
  }
  const octx = offCanvas.getContext('2d');
  if (!octx) return;
  octx.clearRect(0, 0, OFF_SIZE, OFF_SIZE);

  const aimT = Math.max(0, Math.min(1, 0.5 + aimDeg / 180));
  const wormSpritesEnabled = !!project.wormSprites?.enabled;
  const usesBuilderHold = !!project.hold?.enabled || project.fireType === 'melee';
  const stockWormThrowSheet =
    !wormSpritesEnabled && thrownPhase === 'throw'
      ? (images.stockWormThrow ?? images.stockWormFire ?? images.wormAim)
      : null;
  const stockWormThrowBackSheet =
    !wormSpritesEnabled && thrownPhase === 'throw_back'
      ? (images.stockWormThrowBack ?? images.wormAim)
      : null;
  const stockWormLinkSheet =
    !wormSpritesEnabled && !usesBuilderHold && thrownPhase === 'pick'
      ? images.stockWormLink ?? null
      : null;
  const stockWormFireSheet =
    !wormSpritesEnabled && !usesBuilderHold && role === 'firing' ? images.stockWormFire : null;
  const stockWormSheet =
    stockWormThrowSheet ??
    stockWormThrowBackSheet ??
    stockWormLinkSheet ??
    stockWormFireSheet ??
    (!wormSpritesEnabled && !usesBuilderHold ? images.stockWormAim : null);
  const customWormPickSheet =
    wormSpritesEnabled && thrownPhase === 'pick' && images.wormPoseThrow
      ? images.wormPoseThrow
      : null;
  const activeWormSheet =
    wormSpritesEnabled && role === 'firing' && images.wormPoseFire
      ? images.wormPoseFire
      : wormSpritesEnabled && (role === 'buffer' || thrownPhase === 'pick') && images.wormPoseThrow
        ? images.wormPoseThrow
        : wormSpritesEnabled && thrownPhase === 'throw_back' && images.stockWormThrowBack
          ? images.stockWormThrowBack
          : wormSpritesEnabled && images.wormPoseAim
            ? images.wormPoseAim
            : stockWormSheet ?? images.wormAim;

  if (activeWormSheet && activeWormSheet.complete && activeWormSheet.naturalWidth > 0) {
    const poseKey =
      wormSpritesEnabled && role === 'firing' && images.wormPoseFire
        ? 'weaponfire'
        : wormSpritesEnabled && (role === 'buffer' || thrownPhase === 'pick') && images.wormPoseThrow
          ? 'wthrow'
          : 'weaponlnk';
    const isThrowBackActive =
      (stockWormThrowBackSheet !== null && activeWormSheet === images.stockWormThrowBack) ||
      (wormSpritesEnabled && thrownPhase === 'throw_back' && activeWormSheet === images.stockWormThrowBack);
    const configuredFrames =
      wormSpritesEnabled && !isThrowBackActive
        ? project.wormSprites?.poses?.[poseKey]?.frames
        : undefined;
    const strip = resolvePreviewSpriteStrip(
      activeWormSheet.naturalWidth,
      activeWormSheet.naturalHeight,
      configuredFrames,
      { columns: 1 },
    );
    const frames = Math.max(1, strip.frames);
    // `animate = true` loops `weaponlnk*` at 25 Hz instead of using the aim
    // angle as a frame index. Other pose strips still index from the aim.
    const animateAim = wormSpritesEnabled && !!project.wormSprites?.animate && role === 'aim';
    // Stock aim and fire sheets are 32-direction strips: each cell is the worm
    // at one aim angle, not one frame of a firing animation. The firing role
    // uses the same cell number as the aim role so a shot never snaps to a
    // different direction for the length of its firing window.
    const directionalFrame =
      frames >= 32 ? Math.min(31, Math.max(0, Math.round(aimT * 31))) : -1;
    const aimFrame = isThrowBackActive
      ? pickStripFrame(thrownBackTick, frames)
      : stockWormLinkSheet || customWormPickSheet
        ? pickStripFrame(thrownPickTick, frames)
        : stockWormThrowSheet || stockWormFireSheet
          ? directionalFrame >= 0
            ? directionalFrame
            : Math.min(frames - 1, Math.floor(ambientTick / 6) % frames)
          : animateAim
            ? Math.min(frames - 1, Math.floor(ambientTick / 2) % frames)
            : directionalFrame >= 0
              ? directionalFrame
              : Math.min(frames - 1, Math.floor((ambientTick / 6) % frames));
    const sx = strip.orientation === 'horizontal' ? aimFrame * strip.cellW : 0;
    const sy = strip.orientation === 'vertical' ? aimFrame * strip.cellH : 0;

    octx.save();
    octx.translate(OFF_CENTER, OFF_CENTER);
    octx.scale(-1, 1);
    octx.imageSmoothingEnabled = false;
    octx.drawImage(
      activeWormSheet,
      sx,
      sy,
      strip.cellW,
      strip.cellH,
      -strip.cellW / 2,
      -strip.cellH / 2,
      strip.cellW,
      strip.cellH,
    );
    octx.restore();
  }

  // Draw Hold Layer when custom hold art is enabled (or in Melee mode)
  if (project.hold?.enabled || project.fireType === 'melee') {
    const effectiveHold = project.hold?.enabled
      ? project.hold
      : { ...project.hold, enabled: true };
    const holdFrames = Math.max(1, Math.round(effectiveHold.frames || 1));
    const holdFps = Math.max(1, Number(effectiveHold.fps) || 15);
    const currentHoldFrame =
      holdFrames > 1 ? Math.floor(((ambientTick / 50) * holdFps) % holdFrames) : 0;
    const bufFrames = Math.max(1, Math.round(effectiveHold.bufferFrames || 1));
    const bufFps = Math.max(1, Number(effectiveHold.bufferFps) || 15);
    const fireFrames = Math.max(1, Math.round(effectiveHold.fireFrames || 1));
    const fireFps = Math.max(1, Number(effectiveHold.fireFps) || 15);
    const clip = project.aimClip ?? DEFAULT_AIM_CLIP;
    const swingPose =
      swingPoseOverride !== undefined
        ? swingPoseOverride
        : clip.enabled && role !== 'aim'
          ? evalClip(clip, Math.max(0, roleFrame))
          : null;
    const clipEcho = clip.echo ?? DEFAULT_AIM_ECHO;
    const echoPoses: { pose: ClipPose; alpha: number; additive: boolean }[] = [];
    if (clip.enabled && clipEcho.enabled && swingPose) {
      const tick = Math.min(Math.max(0, roleFrame), Math.max(1, Math.round(clip.ticks || 1)));
      const count = Math.max(1, Math.round(clipEcho.count));
      const every = Math.max(1, Math.round(clipEcho.every));
      for (let k = count; k >= 1; k -= 1) {
        const ghostTick = tick - k * every;
        if (ghostTick < 0) continue;
        const pose = evalClip(clip, ghostTick);
        if (!pose) continue;
        echoPoses.push({
          pose,
          alpha: Math.pow(clipEcho.fade, k),
          additive: clipEcho.blend === 'add',
        });
      }
    }

    drawHoldOverlay(octx, {
      hold: effectiveHold,
      cx: OFF_CENTER,
      cy: OFF_CENTER,
      aimT,
      putAwayShrink,
      poseRole: role,
      firingView: role === 'firing',
      currentFrame: currentHoldFrame,
      bufferPreviewFrame:
        role === 'buffer' && bufFrames > 1
          ? Math.floor(((roleFrame / 50) * bufFps) % bufFrames)
          : 0,
      bufferStripFrames: bufFrames,
      firePreviewFrame:
        role === 'firing' && fireFrames > 1
          ? Math.floor(((roleFrame / 50) * fireFps) % fireFrames)
          : 0,
      fireStripFrames: fireFrames,
      swingPose,
      echoPoses,
      weaponImg: images.hold,
      defaultHoldImg: images.defaultHold,
      bufferImg: images.buffer,
      flashImg: images.flash,
      handMidImg: images.handMid,
      handLowerImg: images.handLower,
      handUpperImg: images.handUpper,
      extraHandImg: images.extraHand,
    });
  }

  const actorScale = 1.0;
  ctx.save();
  ctx.translate(shooter.x, shooter.y);
  ctx.scale(facing, 1);
  ctx.imageSmoothingEnabled = false;
  const drawW = OFF_SIZE * actorScale;
  const drawH = OFF_SIZE * actorScale;
  ctx.drawImage(offCanvas, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

export interface TargetWormVisualState {
  hurting: boolean;
  hurtAge: number;
  offsetX?: number;
  offsetY?: number;
  damageText?: string;
  poisonDose?: number;
  tazed?: boolean;
}

/**
 * Maps an integer frame step to a ping-pong index (0..frames-1..1..0) so
 * multi-frame idle strips reverse smoothly instead of snapping back to frame 0.
 */
export function pingPongFrame(step: number, frames: number): number {
  const count = Math.max(1, Math.round(frames));
  if (count <= 2) return count <= 1 ? 0 : ((step % 2) + 2) % 2;
  const span = 2 * count - 2;
  const m = ((step % span) + span) % span;
  return m >= count ? span - m : m;
}

export function renderTargetWorm(
  ctx: CanvasRenderingContext2D,
  target: StageTargetWorm,
  state: TargetWormVisualState,
  ambientTick: number,
  images: { wormIdle: HTMLImageElement | null; wormHurt: HTMLImageElement | null },
): void {
  const sheet =
    state.hurting && images.wormHurt?.complete && images.wormHurt.naturalWidth > 0
      ? images.wormHurt
      : images.wormIdle?.complete && images.wormIdle.naturalWidth > 0
        ? images.wormIdle
        : null;

  const recoil = state.hurting ? Math.sin(Math.min(1, state.hurtAge / 14) * Math.PI) * 5 : 0;
  const wx = target.x + recoil + (state.offsetX ?? 0);
  const wy = target.y + (state.offsetY ?? 0);

  if (sheet) {
    const strip = resolvePreviewSpriteStrip(sheet.naturalWidth, sheet.naturalHeight, undefined, {
      columns: 1,
    });
    const frames = Math.max(1, strip.frames);
    const fIdx = state.hurting
      ? Math.min(frames - 1, Math.floor((state.hurtAge / 14) * frames))
      : pingPongFrame(Math.floor(ambientTick / 4 + target.id * 7), frames);
    const sx = strip.orientation === 'horizontal' ? fIdx * strip.cellW : 0;
    const sy = strip.orientation === 'vertical' ? fIdx * strip.cellH : 0;

    ctx.save();
    ctx.translate(wx, wy);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      sheet,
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
  }

  // Electric taze visual spark ring
  if (state.tazed) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + ambientTick * 0.4;
      const r = 12 + (i % 2 === 0 ? 5 : -3);
      const px = wx + Math.cos(a) * r;
      const py = wy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Damage & Poison badge
  if (state.damageText || (state.poisonDose && state.poisonDose > 0)) {
    const label = state.poisonDose && state.poisonDose > 0
      ? `${state.damageText ?? ''} +P${state.poisonDose}`.trim()
      : state.damageText!;
    ctx.save();
    ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
    const textW = Math.max(46, ctx.measureText(label).width + 12);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(7, 18, 34, 0.9)';
    ctx.strokeStyle = state.poisonDose ? 'rgba(168, 85, 247, 0.7)' : 'rgba(251, 113, 133, 0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(wx - textW / 2, wy - 36, textW, 18, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = state.poisonDose ? '#d8b4fe' : '#fda4af';
    ctx.fillText(label, wx, wy - 23);
    ctx.restore();
  }
}
