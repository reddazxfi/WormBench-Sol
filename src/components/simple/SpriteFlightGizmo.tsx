import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type { MissileAnimType } from '../../types/weapon';
import { assetUrl } from '../../utils/assetUrl';
import { resolvePreviewSpriteStrip } from '../../utils/sheetFrames';
import { measureVisualHalfExtents, useLoadedImage } from './SpriteHoldGizmo';
import { t as __t, tc as __tc } from '../../i18n';

export interface SpriteFlightGizmoProps {
  sheetPreview?: string;
  fallbackSrc?: string;
  frames: number;
  anim: MissileAnimType;
  spinRate?: number;
  scale: number;
  globalSize?: number;
  angle: number;
  offsetX: number;
  offsetY: number;
  disabled?: boolean;
  offsetDisabled?: boolean;
  compact?: boolean;
  roleLabel?: string;
  onChangeTransform: (patch: {
    scale?: number;
    angle?: number;
    offsetX?: number;
    offsetY?: number;
  }) => void;
}

type CornerIndex = 0 | 1 | 2 | 3;
type DragKind =
  | { type: 'move' }
  | { type: 'rotate' }
  | { type: 'scale'; corner: CornerIndex };

interface DragSession {
  kind: DragKind;
  startCanvasX: number;
  startCanvasY: number;
  origOffsetX: number;
  origOffsetY: number;
  origAngle: number;
  origScale: number;
  startAngle: number;
  startDist: number;
  scaleAxisX: number;
  scaleAxisY: number;
  spriteCenterCanvasX: number;
  spriteCenterCanvasY: number;
  totalRot: number;
  totalScale: number;
}

const CANVAS_SIZE = 240;
const HALF_CANVAS = CANVAS_SIZE / 2;
const ZOOM = 3.5;
const CORNER_SIGNS: readonly [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function normalizeDeg(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d <= -180) d += 360;
  return Math.round(d);
}

function isSpinAnim(anim: MissileAnimType): boolean {
  return anim === 'rotation' || anim === 'slow' || anim === 'medium' || anim === 'fast';
}

function sameDragKind(a: DragKind | null, b: DragKind | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === 'scale' && b.type === 'scale') return a.corner === b.corner;
  return true;
}

/**
 * Interactive image-editor canvas for positioning (pivot offset), rotating
 * (angle offset), and resizing (scale) a flying projectile sprite.
 * Shared by both Simple Mode and Advanced Mode.
 */
export const SpriteFlightGizmo: React.FC<SpriteFlightGizmoProps> = ({
  sheetPreview,
  fallbackSrc,
  frames,
  anim,
  spinRate = 1,
  scale,
  globalSize = 1,
  angle,
  offsetX,
  offsetY,
  disabled = false,
  offsetDisabled = false,
  compact = false,
  roleLabel,
  onChangeTransform,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  // Test flight heading in degrees (0 = flying horizontally right, negative = angled up)
  const [headingDeg, setHeadingDeg] = useState(0);
  // Keep stationary by default so grabbing rotate/resize handles is effortless;
  // user can click Play to preview the spin rate live.
  const [spinPlaying, setSpinPlaying] = useState(false);
  const [hoveringCanvas, setHoveringCanvas] = useState(false);
  const [spinAngleRad, setSpinAngleRad] = useState(0);
  const [hoverTarget, setHoverTarget] = useState<DragKind | null>(null);
  const [activeDrag, setActiveDrag] = useState<DragKind | null>(null);

  const customImg = useLoadedImage(sheetPreview);
  const defaultImg = useLoadedImage(
    fallbackSrc ?? assetUrl('assets/defaults/default_hand_grenade.png'),
  );
  const activeImg = customImg ?? defaultImg;
  const safeFrames = Math.max(1, frames || 1);

  const visualExtents = useMemo(
    () => measureVisualHalfExtents(activeImg, customImg ? safeFrames : 1),
    [activeImg, customImg, safeFrames],
  );

  const spins = isSpinAnim(anim);
  const safeScale = Math.max(0.2, Number(scale) || 1);
  const safeGlobal = Math.max(0.25, Number(globalSize) || 1);
  const totalScale = safeScale * safeGlobal;

  // Live 50 Hz spin preview only when user clicks Play and is not hovering/dragging the canvas
  useEffect(() => {
    if (!spins || !spinPlaying || hoveringCanvas || activeDrag !== null) return;
    const baseSpeed =
      anim === 'slow'
        ? 0.04
        : anim === 'medium'
          ? 0.08
          : anim === 'fast'
            ? 0.16
            : Math.max(0.05, Number(spinRate) || 1) * 0.18;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setSpinAngleRad((prev) => (prev + baseSpeed * (dt * 50)) % (Math.PI * 2));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [spins, spinPlaying, hoveringCanvas, activeDrag, anim, spinRate]);

  // Reset spin preview angle cleanly when leaving spin mode or pausing
  useEffect(() => {
    if (!spins || !spinPlaying) setSpinAngleRad(0);
  }, [spins, spinPlaying]);

  const computeGeometry = () => {
    // Match drawFlightSprite rotation math:
    // - track: atan2(vy, vx) + PI/2 (so artwork drawn pointing UP points along flight heading)
    // - spin modes: live spin angle (or 0 when paused/editing)
    // - none / roam / dig: 0 base rotation
    const headingRad = (headingDeg * Math.PI) / 180;
    const baseRot =
      anim === 'track'
        ? headingRad + Math.PI / 2
        : spins
          ? spinAngleRad
          : 0;
    const angleRad = (angle * Math.PI) / 180;
    const totalRot = baseRot + angleRad;

    // Exact match to drawFlightSprite: rotate(totalRot) -> scale(totalScale) -> translate(offsetX, offsetY)
    const oxScaled = offsetX * totalScale * ZOOM;
    const oyScaled = offsetY * totalScale * ZOOM;
    const cosR = Math.cos(totalRot);
    const sinR = Math.sin(totalRot);
    const spriteCanvasX = HALF_CANVAS + oxScaled * cosR - oyScaled * sinR;
    const spriteCanvasY = HALF_CANVAS + oxScaled * sinR + oyScaled * cosR;

    const baseHalfW = visualExtents?.halfW ?? 10;
    const baseHalfH = visualExtents?.halfH ?? 10;
    const boxHalfW = clamp(baseHalfW * totalScale * ZOOM, 10, 108);
    const boxHalfH = clamp(baseHalfH * totalScale * ZOOM, 10, 108);

    // Rotate lollipop handle extends from top-center of rotated sprite box
    const rotArm = boxHalfH + 18;
    const rotHandleX = spriteCanvasX + Math.sin(totalRot) * rotArm;
    const rotHandleY = spriteCanvasY - Math.cos(totalRot) * rotArm;

    const corners = CORNER_SIGNS.map(([sx, sy]) => {
      const lx = sx * boxHalfW;
      const ly = sy * boxHalfH;
      return {
        x: spriteCanvasX + lx * cosR - ly * sinR,
        y: spriteCanvasY + lx * sinR + ly * cosR,
      };
    });

    return {
      headingRad,
      totalRot,
      spriteCanvasX,
      spriteCanvasY,
      boxHalfW,
      boxHalfH,
      rotHandleX,
      rotHandleY,
      corners,
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    if (
      canvas.width !== Math.round(CANVAS_SIZE * dpr) ||
      canvas.height !== Math.round(CANVAS_SIZE * dpr)
    ) {
      canvas.width = Math.round(CANVAS_SIZE * dpr);
      canvas.height = Math.round(CANVAS_SIZE * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Subtle checkerboard backdrop
    const tile = 12;
    for (let y = 0; y < CANVAS_SIZE; y += tile) {
      for (let x = 0; x < CANVAS_SIZE; x += tile) {
        const even = ((x / tile + y / tile) & 1) === 0;
        ctx.fillStyle = even ? 'rgba(120, 113, 108, 0.12)' : 'rgba(120, 113, 108, 0.05)';
        ctx.fillRect(x, y, tile, tile);
      }
    }

    const g = computeGeometry();

    // Dashed flight direction arrow passing through the physics pivot center
    ctx.save();
    ctx.translate(HALF_CANVAS, HALF_CANVAS);
    ctx.rotate(anim === 'track' ? g.headingRad : 0);
    ctx.strokeStyle = 'rgba(234, 88, 12, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(-92, 0);
    ctx.lineTo(84, 0);
    ctx.stroke();
    ctx.setLineDash([]);
    // Arrowhead on the right (direction of travel)
    ctx.fillStyle = 'rgba(234, 88, 12, 0.5)';
    ctx.beginPath();
    ctx.moveTo(92, 0);
    ctx.lineTo(80, -5);
    ctx.lineTo(80, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Physics pivot crosshair (collision center)
    ctx.strokeStyle = 'rgba(120, 113, 108, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(HALF_CANVAS - 8, HALF_CANVAS);
    ctx.lineTo(HALF_CANVAS + 8, HALF_CANVAS);
    ctx.moveTo(HALF_CANVAS, HALF_CANVAS - 8);
    ctx.lineTo(HALF_CANVAS, HALF_CANVAS + 8);
    ctx.stroke();

    // Draw the sprite with exact drawFlightSprite transform and crisp nearest-neighbor pixels
    if (activeImg && activeImg.complete && activeImg.naturalWidth > 0) {
      const strip = resolvePreviewSpriteStrip(
        activeImg.naturalWidth,
        activeImg.naturalHeight,
        customImg ? safeFrames : 1,
        { columns: 1 },
      );
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(HALF_CANVAS, HALF_CANVAS);
      ctx.rotate(g.totalRot);
      ctx.scale(totalScale * ZOOM, totalScale * ZOOM);
      if (offsetX || offsetY) {
        ctx.translate(offsetX, offsetY);
      }
      ctx.drawImage(
        activeImg,
        0,
        0,
        strip.cellW,
        strip.cellH,
        -strip.cellW / 2,
        -strip.cellH / 2,
        strip.cellW,
        strip.cellH,
      );
      ctx.restore();
    }

    // Small center pivot dot so the user can see offset distance clearly
    ctx.beginPath();
    ctx.arc(HALF_CANVAS, HALF_CANVAS, 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(234, 88, 12, 0.85)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Interactive handles (only when editable)
    if (!disabled) {
      const active = activeDrag ?? hoverTarget;
      const isMoving = active?.type === 'move';
      const isRotating = active?.type === 'rotate';

      ctx.save();
      ctx.translate(g.spriteCanvasX, g.spriteCanvasY);
      ctx.rotate(g.totalRot);
      ctx.strokeStyle = isMoving ? '#ea580c' : 'rgba(234, 88, 12, 0.72)';
      ctx.lineWidth = isMoving ? 1.8 : 1.25;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(-g.boxHalfW, -g.boxHalfH, g.boxHalfW * 2, g.boxHalfH * 2);
      ctx.setLineDash([]);

      // Rotation stem line
      ctx.strokeStyle = isRotating ? '#0284c7' : 'rgba(2, 132, 199, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -g.boxHalfH);
      ctx.lineTo(0, -(g.boxHalfH + 18));
      ctx.stroke();
      ctx.restore();

      // Rotate handle circle
      ctx.beginPath();
      ctx.arc(g.rotHandleX, g.rotHandleY, isRotating ? 7.5 : 6, 0, Math.PI * 2);
      ctx.fillStyle = isRotating ? '#0284c7' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0284c7';
      ctx.stroke();

      // 4 Amber corner resize handles
      g.corners.forEach((corner, idx) => {
        const isThisCorner = active?.type === 'scale' && active.corner === idx;
        ctx.save();
        ctx.translate(corner.x, corner.y);
        ctx.rotate(g.totalRot);
        const hs = isThisCorner ? 6 : 4.5;
        ctx.fillStyle = isThisCorner ? '#d97706' : '#ffffff';
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = isThisCorner ? 2.2 : 1.8;
        ctx.fillRect(-hs, -hs, hs * 2, hs * 2);
        ctx.strokeRect(-hs, -hs, hs * 2, hs * 2);
        ctx.restore();
      });
    }

    ctx.restore();
  }, [
    activeImg,
    customImg,
    safeFrames,
    anim,
    headingDeg,
    spinAngleRad,
    totalScale,
    angle,
    offsetX,
    offsetY,
    visualExtents,
    disabled,
    hoverTarget,
    activeDrag,
  ]);

  const canvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE,
    };
  };

  const hitTest = (x: number, y: number): DragKind | null => {
    if (disabled) return null;
    const g = computeGeometry();
    const dist = (ax: number, ay: number, bx: number, by: number) =>
      Math.hypot(ax - bx, ay - by);

    if (dist(x, y, g.rotHandleX, g.rotHandleY) <= 13) return { type: 'rotate' };

    let bestCorner: CornerIndex | null = null;
    let bestCornerDist = 12;
    g.corners.forEach((c, idx) => {
      const d = dist(x, y, c.x, c.y);
      if (d <= bestCornerDist) {
        bestCornerDist = d;
        bestCorner = idx as CornerIndex;
      }
    });
    if (bestCorner !== null) return { type: 'scale', corner: bestCorner };
    if (offsetDisabled) return null;
    return { type: 'move' };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = canvasPoint(e);
    const kind = hitTest(pt.x, pt.y);
    if (!kind) return;
    const g = computeGeometry();
    const vx = pt.x - g.spriteCanvasX;
    const vy = pt.y - g.spriteCanvasY;
    const startDist = Math.max(10, Math.hypot(vx, vy));
    dragRef.current = {
      kind,
      startCanvasX: pt.x,
      startCanvasY: pt.y,
      origOffsetX: offsetX,
      origOffsetY: offsetY,
      origAngle: angle,
      origScale: safeScale,
      startAngle: Math.atan2(vy, vx),
      startDist,
      scaleAxisX: vx / startDist,
      scaleAxisY: vy / startDist,
      spriteCenterCanvasX: g.spriteCanvasX,
      spriteCenterCanvasY: g.spriteCanvasY,
      totalRot: g.totalRot,
      totalScale,
    };
    setActiveDrag(kind);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = canvasPoint(e);
    const drag = dragRef.current;
    if (!drag) {
      const hit = hitTest(pt.x, pt.y);
      setHoverTarget((prev) => (sameDragKind(prev, hit) ? prev : hit));
      return;
    }

    if (drag.kind.type === 'move') {
      const dxSheet = (pt.x - drag.startCanvasX) / (ZOOM * drag.totalScale);
      const dySheet = (pt.y - drag.startCanvasY) / (ZOOM * drag.totalScale);
      const cosR = Math.cos(-drag.totalRot);
      const sinR = Math.sin(-drag.totalRot);
      const dLocalX = dxSheet * cosR - dySheet * sinR;
      const dLocalY = dxSheet * sinR + dySheet * cosR;
      onChangeTransform({
        offsetX: clamp(Math.round(drag.origOffsetX + dLocalX), -32, 32),
        offsetY: clamp(Math.round(drag.origOffsetY + dLocalY), -32, 32),
      });
    } else if (drag.kind.type === 'rotate') {
      const nowAngle = Math.atan2(
        pt.y - drag.spriteCenterCanvasY,
        pt.x - drag.spriteCenterCanvasX,
      );
      const deltaDeg = ((nowAngle - drag.startAngle) * 180) / Math.PI;
      let nextDeg = normalizeDeg(drag.origAngle + deltaDeg);
      if (e.shiftKey) {
        nextDeg = normalizeDeg(Math.round(nextDeg / 15) * 15);
      }
      onChangeTransform({ angle: nextDeg });
    } else if (drag.kind.type === 'scale') {
      const proj =
        (pt.x - drag.spriteCenterCanvasX) * drag.scaleAxisX +
        (pt.y - drag.spriteCenterCanvasY) * drag.scaleAxisY;
      const ratio = proj / drag.startDist;
      const nextScale = clamp(Math.round(drag.origScale * ratio * 20) / 20, 0.25, 2.5);
      const patch: { scale: number; offsetX?: number; offsetY?: number } = {
        scale: nextScale,
      };
      if (!offsetDisabled && (drag.origOffsetX !== 0 || drag.origOffsetY !== 0)) {
        patch.offsetX = clamp(
          Math.round(((drag.origOffsetX * drag.origScale) / nextScale) * 2) / 2,
          -32,
          32,
        );
        patch.offsetY = clamp(
          Math.round(((drag.origOffsetY * drag.origScale) / nextScale) * 2) / 2,
          -32,
          32,
        );
      }
      onChangeTransform(patch);
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setActiveDrag(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const currentCursorTarget = activeDrag ?? hoverTarget;
  const cursorClass = disabled
    ? 'cursor-not-allowed'
    : currentCursorTarget?.type === 'rotate'
      ? 'cursor-grab'
      : currentCursorTarget?.type === 'scale'
        ? currentCursorTarget.corner === 0 || currentCursorTarget.corner === 2
          ? 'cursor-nwse-resize'
          : 'cursor-nesw-resize'
        : currentCursorTarget?.type === 'move'
          ? 'cursor-move'
          : 'cursor-default';

  return (
    <div
      className={`space-y-3 ${
        compact
          ? ''
          : 'rounded-xl border border-stone-200/90 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/60'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
          {roleLabel
            ? __t('{role}: Drag to Offset, Blue Dot to Rotate, Amber Corners to Resize', {
                role: roleLabel,
              })
            : __t('Drag to Offset, Blue Dot to Rotate, Amber Corners to Resize')}
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onChangeTransform({
              scale: 1,
              angle: 0,
              ...(offsetDisabled ? {} : { offsetX: 0, offsetY: 0 }),
            })
          }
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-stone-600 transition-colors hover:bg-stone-200/80 hover:text-stone-900 disabled:opacity-40 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>{__t('Reset')}</span>
        </button>
      </div>

      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerEnter={() => setHoveringCanvas(true)}
          onPointerLeave={() => {
            setHoveringCanvas(false);
            if (!dragRef.current) setHoverTarget(null);
          }}
          style={{ width: CANVAS_SIZE, height: CANVAS_SIZE, touchAction: 'none' }}
          aria-label={__t('Interactive flight projectile sprite editor canvas')}
          className={`shrink-0 rounded-lg border border-stone-300/90 bg-white shadow-inner dark:border-stone-700 dark:bg-stone-900 ${cursorClass} ${
            disabled ? 'opacity-65' : ''
          }`}
        />

        <div className="min-w-0 flex-1 space-y-3 text-xs">
          {/* Context-sensitive preview control: flight heading sweep for Point Forward, or live spin play/pause */}
          {anim === 'track' ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="flight-gizmo-heading"
                  className="font-semibold text-stone-700 dark:text-stone-300"
                >
                  {__t('Test Flight Angle')}
                </label>
                <span className="font-mono text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
                  {-headingDeg}°
                </span>
              </div>
              <input
                id="flight-gizmo-heading"
                type="range"
                min={-75}
                max={75}
                step={5}
                value={-headingDeg}
                onChange={(e) => setHeadingDeg(-Number(e.target.value))}
                className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-stone-200 accent-sky-600 dark:bg-stone-700 dark:accent-sky-400"
              />
            </div>
          ) : spins ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white/80 px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-900/70">
              <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">
                {__t('Spin Preview')} ({Number(spinRate).toFixed(1)}x)
              </span>
              <button
                type="button"
                onClick={() => setSpinPlaying((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 cursor-pointer"
              >
                {spinPlaying ? (
                  <>
                    <Pause className="h-3 w-3" aria-hidden="true" />
                    <span>{__tc('gizmo.play', 'Pause')}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3" aria-hidden="true" />
                    <span>{__tc('gizmo.play', 'Play')}</span>
                  </>
                )}
              </button>
            </div>
          ) : null}

          {/* Live coordinates readout */}
          <div className="space-y-1 text-[11px] text-stone-500 dark:text-stone-400">
            <div className="font-mono tabular-nums">
              {__t('Offset')}: {offsetX}, {offsetY} px · {__tc('gizmo.angle', 'Angle')}: {angle}° ·{' '}
              {__tc('gizmo.size', 'Size')}: {safeScale.toFixed(2)}x
              {safeGlobal !== 1 ? ` (${totalScale.toFixed(2)}x)` : ''}
            </div>
            <div>
              {disabled
                ? __t('Switch this role to Builder mode or upload a PNG to edit its visual transform.')
                : __t('Orange dot marks the hitbox center. Hold Shift while rotating to snap every 15 degrees.')}
            </div>
          </div>

          {/* Quick rotation buttons */}
          <div className="flex flex-wrap gap-1.5">
            {[-90, 0, 90, 180].map((deg) => (
              <button
                key={deg}
                type="button"
                disabled={disabled}
                onClick={() => onChangeTransform({ angle: deg })}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors disabled:opacity-40 cursor-pointer ${
                  angle === deg
                    ? 'bg-sky-600 text-white dark:bg-sky-500'
                    : 'bg-stone-200/80 text-stone-700 hover:bg-stone-300 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
                }`}
              >
                {deg}°
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
