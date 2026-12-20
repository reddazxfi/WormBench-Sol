import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { HoldConfig } from '../../types/weapon';
import {
  HAND_LOWER_SRC,
  HAND_MID_SRC,
  HAND_UPPER_SRC,
  WORM_AIM_SRC,
  drawHoldOverlay,
  type HoldPoseRole,
} from '../../utils/drawHoldLayer';
import { assetUrl } from '../../utils/assetUrl';
import { resolvePreviewSpriteStrip } from '../../utils/sheetFrames';
import { t as __t, tc as __tc } from '../../i18n';

interface SpriteHoldGizmoProps {
  hold: HoldConfig;
  basedOn?: string;
  onChangeHold: (patch: Partial<HoldConfig>) => void;
  /** Which hold role to preview and edit (defaults to 'aim'). */
  role?: HoldPoseRole;
  compact?: boolean;
}

type CornerIndex = 0 | 1 | 2 | 3;
type DragKind =
  | { type: 'move_weapon' }
  | { type: 'rotate_weapon' }
  | { type: 'scale_weapon'; corner: CornerIndex }
  | { type: 'move_hand' };

interface DragSession {
  kind: DragKind;
  startCanvasX: number;
  startCanvasY: number;
  origOffsetX: number;
  origOffsetY: number;
  origRotation: number;
  origScale: number;
  origHandOffsetX: number;
  origHandOffsetY: number;
  startAngle: number;
  startDist: number;
  scaleAxisX: number;
  scaleAxisY: number;
  weapCenterCanvasX: number;
  weapCenterCanvasY: number;
  localAngle: number;
  handAngle: number;
}

const CANVAS_SIZE = 240;
const CELL_SIZE = 60;
const ZOOM = 3.5; // 1 WA pixel = 3.5 canvas pixels
const HALF_CANVAS = CANVAS_SIZE / 2;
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

export function useLoadedImage(src?: string | null): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!src) {
      setImg(null);
      return;
    }
    let alive = true;
    const el = new Image();
    el.onload = () => {
      if (alive) setImg(el);
    };
    el.onerror = () => {
      if (alive) setImg(null);
    };
    el.src = src;
    return () => {
      alive = false;
    };
  }, [src]);
  return img;
}

/**
 * Measure the symmetric half-extents of non-transparent pixels in frame 0 of a
 * sprite strip (relative to the cell center). Keeps the selection box snug
 * around the drawn art instead of empty transparent canvas margins so corner
 * resizing tracks the cursor smoothly at every scale.
 */
export function measureVisualHalfExtents(
  img: HTMLImageElement | null,
  frames = 1,
): { halfW: number; halfH: number; cellW: number; cellH: number } | null {
  if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null;
  }
  const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, frames, {
    columns: 1,
  });
  const cw = Math.max(1, Math.round(strip.cellW));
  const ch = Math.max(1, Math.round(strip.cellH));
  const fallback = { halfW: cw / 2, halfH: ch / 2, cellW: cw, cellH: ch };
  try {
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;
    ctx.drawImage(img, 0, 0, cw, ch, 0, 0, cw, ch);
    const data = ctx.getImageData(0, 0, cw, ch).data;
    const cx = cw / 2;
    const cy = ch / 2;
    let maxDx = 0;
    let maxDy = 0;
    let found = false;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        if (data[(y * cw + x) * 4 + 3] > 16) {
          found = true;
          const dx = Math.abs(x + 0.5 - cx);
          const dy = Math.abs(y + 0.5 - cy);
          if (dx > maxDx) maxDx = dx;
          if (dy > maxDy) maxDy = dy;
        }
      }
    }
    if (!found) return fallback;
    return {
      halfW: clamp(Math.max(maxDx + 1.5, 5), 5, cw / 2),
      halfH: clamp(Math.max(maxDy + 1.5, 5), 5, ch / 2),
      cellW: cw,
      cellH: ch,
    };
  } catch {
    return fallback;
  }
}

function sameDragKind(a: DragKind | null, b: DragKind | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === 'scale_weapon' && b.type === 'scale_weapon') {
    return a.corner === b.corner;
  }
  return true;
}

/**
 * Interactive image-editor canvas for positioning, rotating, and scaling a
 * held weapon sprite (and worm hand) directly on top of the aiming worm.
 * Shared by both Simple Mode and Advanced Mode.
 */
export const SpriteHoldGizmo: React.FC<SpriteHoldGizmoProps> = ({
  hold,
  onChangeHold,
  role = 'aim',
  compact = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const [aimT, setAimT] = useState(0.5);
  const [hoverTarget, setHoverTarget] = useState<DragKind | null>(null);
  const [activeDrag, setActiveDrag] = useState<DragKind | null>(null);

  const wormImg = useLoadedImage(WORM_AIM_SRC);
  const handMidImg = useLoadedImage(HAND_MID_SRC);
  const handLowerImg = useLoadedImage(HAND_LOWER_SRC);
  const handUpperImg = useLoadedImage(HAND_UPPER_SRC);
  const weaponImg = useLoadedImage(hold.sheetPreview);
  const bufferImg = useLoadedImage(hold.bufferPreview);
  const flashImg = useLoadedImage(hold.flashPreview);
  const defaultHoldImg = useLoadedImage(assetUrl('assets/defaults/default_hand_grenade.png'));

  const isBuffer = role === 'buffer';
  const isFiring = role === 'firing';

  const activeImg = isFiring
    ? flashImg ?? weaponImg ?? defaultHoldImg
    : isBuffer
      ? bufferImg ?? weaponImg ?? defaultHoldImg
      : weaponImg ?? defaultHoldImg;

  const activeFrames = isFiring
    ? Math.max(1, hold.fireFrames ?? 1)
    : isBuffer
      ? Math.max(1, hold.bufferFrames ?? 1)
      : Math.max(1, hold.sheetFrames ?? hold.frames ?? 1);

  const visualExtents = useMemo(
    () => measureVisualHalfExtents(activeImg, activeFrames),
    [activeImg, activeFrames],
  );

  // Active role values (falling back to Aim placement when role inherits)
  const roleWeapRadius = isFiring
    ? Number(hold.fireWeapRadius ?? hold.weapRadius ?? 6)
    : isBuffer
      ? Number(hold.bufferWeapRadius ?? hold.weapRadius ?? 6)
      : Number(hold.weapRadius ?? 6);
  const roleWeapRotation = isFiring
    ? Number(hold.fireWeapRotation ?? hold.weapRotation ?? 0)
    : isBuffer
      ? Number(hold.bufferWeapRotation ?? hold.weapRotation ?? 0)
      : Number(hold.weapRotation ?? 0);
  const roleScale = isFiring
    ? Number(hold.fireScale ?? hold.scale ?? 1) || 1
    : isBuffer
      ? Number(hold.bufferScale ?? hold.scale ?? 1) || 1
      : Number(hold.scale ?? 1) || 1;
  const roleOffsetX = isFiring
    ? Number(hold.fireOffsetX ?? hold.offsetX ?? 0)
    : isBuffer
      ? Number(hold.bufferOffsetX ?? hold.offsetX ?? 0)
      : Number(hold.offsetX ?? 0);
  const roleOffsetY = isFiring
    ? Number(hold.fireOffsetY ?? hold.offsetY ?? 0)
    : isBuffer
      ? Number(hold.bufferOffsetY ?? hold.offsetY ?? 0)
      : Number(hold.offsetY ?? 0);
  const roleDrawHand = isFiring
    ? (hold.fireDrawHand ?? hold.drawHand) !== false
    : isBuffer
      ? (hold.bufferDrawHand ?? hold.drawHand) !== false
      : hold.drawHand !== false;
  const roleHandRadius = isFiring
    ? Number(hold.fireHandRadius ?? hold.handRadius ?? 10)
    : isBuffer
      ? Number(hold.bufferHandRadius ?? hold.handRadius ?? 10)
      : Number(hold.handRadius ?? 10);
  const roleHandRotation = isFiring
    ? Number(hold.fireHandRotation ?? hold.handRotation ?? 0)
    : isBuffer
      ? Number(hold.bufferHandRotation ?? hold.handRotation ?? 0)
      : Number(hold.handRotation ?? 0);
  const roleHandScale = isFiring
    ? Number(hold.fireHandScale ?? hold.handScale ?? 1) || 1
    : isBuffer
      ? Number(hold.bufferHandScale ?? hold.handScale ?? 1) || 1
      : Number(hold.handScale ?? 1) || 1;
  const roleHandOffsetX = isFiring
    ? Number(hold.fireHandOffsetX ?? hold.handOffsetX ?? 0)
    : isBuffer
      ? Number(hold.bufferHandOffsetX ?? hold.handOffsetX ?? 0)
      : Number(hold.handOffsetX ?? 0);
  const roleHandOffsetY = isFiring
    ? Number(hold.fireHandOffsetY ?? hold.handOffsetY ?? 0)
    : isBuffer
      ? Number(hold.bufferHandOffsetY ?? hold.handOffsetY ?? 0)
      : Number(hold.handOffsetY ?? 0);

  const patchRole = (p: {
    offsetX?: number;
    offsetY?: number;
    weapRotation?: number;
    scale?: number;
    handOffsetX?: number;
    handOffsetY?: number;
    drawHand?: boolean;
  }) => {
    const out: Partial<HoldConfig> = { enabled: true };
    if (isFiring) {
      if (p.offsetX !== undefined) out.fireOffsetX = p.offsetX;
      if (p.offsetY !== undefined) out.fireOffsetY = p.offsetY;
      if (p.weapRotation !== undefined) out.fireWeapRotation = p.weapRotation;
      if (p.scale !== undefined) out.fireScale = p.scale;
      if (p.handOffsetX !== undefined) out.fireHandOffsetX = p.handOffsetX;
      if (p.handOffsetY !== undefined) out.fireHandOffsetY = p.handOffsetY;
      if (p.drawHand !== undefined) out.fireDrawHand = p.drawHand;
    } else if (isBuffer) {
      if (p.offsetX !== undefined) out.bufferOffsetX = p.offsetX;
      if (p.offsetY !== undefined) out.bufferOffsetY = p.offsetY;
      if (p.weapRotation !== undefined) out.bufferWeapRotation = p.weapRotation;
      if (p.scale !== undefined) out.bufferScale = p.scale;
      if (p.handOffsetX !== undefined) out.bufferHandOffsetX = p.handOffsetX;
      if (p.handOffsetY !== undefined) out.bufferHandOffsetY = p.handOffsetY;
      if (p.drawHand !== undefined) out.bufferDrawHand = p.drawHand;
    } else {
      if (p.offsetX !== undefined) out.offsetX = p.offsetX;
      if (p.offsetY !== undefined) out.offsetY = p.offsetY;
      if (p.weapRotation !== undefined) out.weapRotation = p.weapRotation;
      if (p.scale !== undefined) out.scale = p.scale;
      if (p.handOffsetX !== undefined) out.handOffsetX = p.handOffsetX;
      if (p.handOffsetY !== undefined) out.handOffsetY = p.handOffsetY;
      if (p.drawHand !== undefined) out.drawHand = p.drawHand;
    }
    onChangeHold(out);
  };

  // Compute exact canvas-space positions of the weapon center, handles, and hand
  const computeGeometry = () => {
    const cx = CELL_SIZE / 2;
    const cy = CELL_SIZE / 2;
    const clampCfg = hold.aimClamp;
    const aimDrawn = clampCfg?.enabled
      ? clamp(
          aimT,
          0.5 - clamp(Number(clampCfg.down) || 0, 0, 90) / 180,
          0.5 + clamp(Number(clampCfg.up) || 0, 0, 90) / 180,
        )
      : aimT;
    const rot = (1 - aimDrawn) * Math.PI;
    const radialRot = Number(hold.weapRadialRotation ?? 1);
    const rotW = rot + Math.PI * radialRot;
    const baseX = cx + Math.sin(rotW) * roleWeapRadius;
    const baseY = cy - Math.cos(rotW) * roleWeapRadius;
    const localAngle = rot + (roleWeapRotation * Math.PI) / 180;

    // Weapon center in WA 60x60 cell coordinates
    const oxScaled = roleOffsetX * roleScale;
    const oyScaled = roleOffsetY * roleScale;
    const weapCellX = baseX + oxScaled * Math.cos(localAngle) - oyScaled * Math.sin(localAngle);
    const weapCellY = baseY + oxScaled * Math.sin(localAngle) + oyScaled * Math.cos(localAngle);

    const toCanvasX = (cellX: number) => HALF_CANVAS + (cellX - cx) * ZOOM;
    const toCanvasY = (cellY: number) => HALF_CANVAS + (cellY - cy) * ZOOM;

    const weapCanvasX = toCanvasX(weapCellX);
    const weapCanvasY = toCanvasY(weapCellY);

    // Visual half-size of the sprite in canvas pixels (tracks scale 1-to-1)
    const baseHalfW = visualExtents?.halfW ?? 10;
    const baseHalfH = visualExtents?.halfH ?? 10;
    const boxHalfW = clamp(baseHalfW * roleScale * ZOOM, 10, 108);
    const boxHalfH = clamp(baseHalfH * roleScale * ZOOM, 10, 108);

    // Rotate handle sticks out from top-center of rotated sprite box
    const rotArm = boxHalfH + 18;
    const rotHandleX = weapCanvasX + Math.sin(localAngle) * rotArm;
    const rotHandleY = weapCanvasY - Math.cos(localAngle) * rotArm;

    // All 4 corner scale handles
    const cosL = Math.cos(localAngle);
    const sinL = Math.sin(localAngle);
    const corners = CORNER_SIGNS.map(([sx, sy]) => {
      const lx = sx * boxHalfW;
      const ly = sy * boxHalfH;
      return {
        x: weapCanvasX + lx * cosL - ly * sinL,
        y: weapCanvasY + lx * sinL + ly * cosL,
      };
    });

    // Primary hand position in canvas coordinates
    const rotH = rot - Math.PI * Number(hold.handRadialRotation ?? 1);
    let handCellX = cx + Math.sin(rotH) * roleHandRadius;
    let handCellY = cy - Math.cos(rotH) * roleHandRadius;
    const handAngle = rot + Math.PI * (1 + roleHandRotation / 180);
    const hox = roleHandOffsetX * roleHandScale;
    const hoy = roleHandOffsetY * roleHandScale;
    if (hox || hoy) {
      handCellX += hox * Math.cos(handAngle) - hoy * Math.sin(handAngle);
      handCellY += hox * Math.sin(handAngle) + hoy * Math.cos(handAngle);
    }
    const handCanvasX = toCanvasX(handCellX);
    const handCanvasY = toCanvasY(handCellY);

    return {
      aimDrawn,
      localAngle,
      handAngle,
      weapCanvasX,
      weapCanvasY,
      boxHalfW,
      boxHalfH,
      rotHandleX,
      rotHandleY,
      corners,
      handCanvasX,
      handCanvasY,
    };
  };

  // Paint the zoomed worm + hold overlay + interactive gizmo handles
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

    // Subtle checkerboard backdrop so transparent PNGs are easy to read
    const tile = 12;
    for (let y = 0; y < CANVAS_SIZE; y += tile) {
      for (let x = 0; x < CANVAS_SIZE; x += tile) {
        const even = ((x / tile + y / tile) & 1) === 0;
        ctx.fillStyle = even ? 'rgba(120, 113, 108, 0.12)' : 'rgba(120, 113, 108, 0.05)';
        ctx.fillRect(x, y, tile, tile);
      }
    }

    // Subtle center crosshair on worm pivot
    ctx.strokeStyle = 'rgba(120, 113, 108, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(HALF_CANVAS, 12);
    ctx.lineTo(HALF_CANVAS, CANVAS_SIZE - 12);
    ctx.moveTo(12, HALF_CANVAS);
    ctx.lineTo(CANVAS_SIZE - 12, HALF_CANVAS);
    ctx.stroke();

    // Render authentic 60x60 WA worm + hold layer into an offscreen buffer, then scale nearest-neighbor
    const off = document.createElement('canvas');
    off.width = CELL_SIZE;
    off.height = CELL_SIZE;
    const octx = off.getContext('2d');
    const g = computeGeometry();
    if (octx) {
      octx.imageSmoothingEnabled = false;
      if (wormImg && wormImg.complete && wormImg.naturalWidth > 0) {
        const totalAimFrames = Math.max(1, Math.round(wormImg.naturalHeight / CELL_SIZE));
        const frameIdx = Math.min(
          totalAimFrames - 1,
          Math.max(0, Math.round((1 - g.aimDrawn) * (totalAimFrames - 1))),
        );
        // Flip horizontally so the worm faces right
        octx.save();
        octx.translate(CELL_SIZE / 2, CELL_SIZE / 2);
        octx.scale(-1, 1);
        octx.drawImage(
          wormImg,
          0,
          frameIdx * CELL_SIZE,
          CELL_SIZE,
          CELL_SIZE,
          -CELL_SIZE / 2,
          -CELL_SIZE / 2,
          CELL_SIZE,
          CELL_SIZE,
        );
        octx.restore();
      }

      drawHoldOverlay(octx, {
        hold,
        cx: CELL_SIZE / 2,
        cy: CELL_SIZE / 2,
        aimT,
        firingView: isFiring,
        poseRole: role,
        currentFrame: 0,
        firePreviewFrame: 0,
        fireStripFrames: Math.max(1, hold.fireFrames ?? 1),
        bufferPreviewFrame: 0,
        bufferStripFrames: Math.max(1, hold.bufferFrames ?? 1),
        weaponImg,
        bufferImg,
        flashImg,
        defaultHoldImg,
        handMidImg,
        handLowerImg,
        handUpperImg,
      });

      ctx.imageSmoothingEnabled = false;
      const drawSize = CELL_SIZE * ZOOM;
      ctx.drawImage(
        off,
        HALF_CANVAS - drawSize / 2,
        HALF_CANVAS - drawSize / 2,
        drawSize,
        drawSize,
      );
    }

    // Draw interactive selection box + rotate lollipop + 4 amber corner scale handles + hand grip dot
    const active = activeDrag ?? hoverTarget;
    const isMoving = active?.type === 'move_weapon';
    const isRotating = active?.type === 'rotate_weapon';
    const isHand = active?.type === 'move_hand';

    // Selection bounding box around held weapon
    ctx.save();
    ctx.translate(g.weapCanvasX, g.weapCanvasY);
    ctx.rotate(g.localAngle);
    ctx.strokeStyle = isMoving ? '#ea580c' : 'rgba(234, 88, 12, 0.72)';
    ctx.lineWidth = isMoving ? 1.8 : 1.25;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(-g.boxHalfW, -g.boxHalfH, g.boxHalfW * 2, g.boxHalfH * 2);
    ctx.setLineDash([]);

    // Rotation stem line from top edge to rotation handle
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

    // 4 Corner scale square handles
    g.corners.forEach((corner, idx) => {
      const isThisCorner = active?.type === 'scale_weapon' && active.corner === idx;
      ctx.save();
      ctx.translate(corner.x, corner.y);
      ctx.rotate(g.localAngle);
      const hs = isThisCorner ? 6 : 4.5;
      ctx.fillStyle = isThisCorner ? '#d97706' : '#ffffff';
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = isThisCorner ? 2.2 : 1.8;
      ctx.fillRect(-hs, -hs, hs * 2, hs * 2);
      ctx.strokeRect(-hs, -hs, hs * 2, hs * 2);
      ctx.restore();
    });

    // Hand drag dot (if hand is visible)
    if (roleDrawHand) {
      ctx.beginPath();
      ctx.arc(g.handCanvasX, g.handCanvasY, isHand ? 7 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = isHand ? '#e11d48' : 'rgba(244, 63, 94, 0.88)';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    ctx.restore();
  }, [
    hold,
    role,
    aimT,
    wormImg,
    weaponImg,
    bufferImg,
    flashImg,
    defaultHoldImg,
    handMidImg,
    handLowerImg,
    handUpperImg,
    visualExtents,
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

  const hitTest = (x: number, y: number): DragKind => {
    const g = computeGeometry();
    const dist = (ax: number, ay: number, bx: number, by: number) =>
      Math.hypot(ax - bx, ay - by);

    if (dist(x, y, g.rotHandleX, g.rotHandleY) <= 13) return { type: 'rotate_weapon' };

    // Check closest corner handle first
    let bestCorner: CornerIndex | null = null;
    let bestCornerDist = 12;
    g.corners.forEach((c, idx) => {
      const d = dist(x, y, c.x, c.y);
      if (d <= bestCornerDist) {
        bestCornerDist = d;
        bestCorner = idx as CornerIndex;
      }
    });
    if (bestCorner !== null) return { type: 'scale_weapon', corner: bestCorner };

    if (roleDrawHand && dist(x, y, g.handCanvasX, g.handCanvasY) <= 12) {
      return { type: 'move_hand' };
    }
    return { type: 'move_weapon' };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = canvasPoint(e);
    const kind = hitTest(pt.x, pt.y);
    const g = computeGeometry();
    const vx = pt.x - g.weapCanvasX;
    const vy = pt.y - g.weapCanvasY;
    const startDist = Math.max(10, Math.hypot(vx, vy));
    dragRef.current = {
      kind,
      startCanvasX: pt.x,
      startCanvasY: pt.y,
      origOffsetX: roleOffsetX,
      origOffsetY: roleOffsetY,
      origRotation: roleWeapRotation,
      origScale: roleScale,
      origHandOffsetX: roleHandOffsetX,
      origHandOffsetY: roleHandOffsetY,
      startAngle: Math.atan2(vy, vx),
      startDist,
      scaleAxisX: vx / startDist,
      scaleAxisY: vy / startDist,
      weapCenterCanvasX: g.weapCanvasX,
      weapCenterCanvasY: g.weapCanvasY,
      localAngle: g.localAngle,
      handAngle: g.handAngle,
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

    if (drag.kind.type === 'move_weapon') {
      const dxCell = (pt.x - drag.startCanvasX) / (ZOOM * drag.origScale);
      const dyCell = (pt.y - drag.startCanvasY) / (ZOOM * drag.origScale);
      const cosA = Math.cos(-drag.localAngle);
      const sinA = Math.sin(-drag.localAngle);
      const dLocalX = dxCell * cosA - dyCell * sinA;
      const dLocalY = dxCell * sinA + dyCell * cosA;
      patchRole({
        offsetX: clamp(Math.round(drag.origOffsetX + dLocalX), -32, 32),
        offsetY: clamp(Math.round(drag.origOffsetY + dLocalY), -32, 32),
      });
    } else if (drag.kind.type === 'rotate_weapon') {
      const nowAngle = Math.atan2(
        pt.y - drag.weapCenterCanvasY,
        pt.x - drag.weapCenterCanvasX,
      );
      const deltaDeg = ((nowAngle - drag.startAngle) * 180) / Math.PI;
      let nextDeg = normalizeDeg(drag.origRotation + deltaDeg);
      if (e.shiftKey) {
        nextDeg = normalizeDeg(Math.round(nextDeg / 15) * 15);
      }
      patchRole({ weapRotation: nextDeg });
    } else if (drag.kind.type === 'scale_weapon') {
      // Signed projection along the grabbed corner's radial axis: strictly
      // monotonic (dragging inward past center clamps cleanly to min scale).
      const proj =
        (pt.x - drag.weapCenterCanvasX) * drag.scaleAxisX +
        (pt.y - drag.weapCenterCanvasY) * drag.scaleAxisY;
      const ratio = proj / drag.startDist;
      const nextScale = clamp(Math.round(drag.origScale * ratio * 20) / 20, 0.25, 2.5);
      const nextPatch: { scale: number; offsetX?: number; offsetY?: number } = {
        scale: nextScale,
      };
      // Compensate offsetX/offsetY so the visual sprite center stays locked while resizing
      if (drag.origOffsetX !== 0 || drag.origOffsetY !== 0) {
        nextPatch.offsetX = clamp(
          Math.round(((drag.origOffsetX * drag.origScale) / nextScale) * 2) / 2,
          -32,
          32,
        );
        nextPatch.offsetY = clamp(
          Math.round(((drag.origOffsetY * drag.origScale) / nextScale) * 2) / 2,
          -32,
          32,
        );
      }
      patchRole(nextPatch);
    } else if (drag.kind.type === 'move_hand') {
      const dxCell = (pt.x - drag.startCanvasX) / (ZOOM * roleHandScale);
      const dyCell = (pt.y - drag.startCanvasY) / (ZOOM * roleHandScale);
      const cosH = Math.cos(-drag.handAngle);
      const sinH = Math.sin(-drag.handAngle);
      const dLocalX = dxCell * cosH - dyCell * sinH;
      const dLocalY = dxCell * sinH + dyCell * cosH;
      patchRole({
        handOffsetX: clamp(Math.round(drag.origHandOffsetX + dLocalX), -24, 24),
        handOffsetY: clamp(Math.round(drag.origHandOffsetY + dLocalY), -24, 24),
      });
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
  const cursorClass =
    currentCursorTarget?.type === 'rotate_weapon'
      ? 'cursor-grab'
      : currentCursorTarget?.type === 'scale_weapon'
        ? currentCursorTarget.corner === 0 || currentCursorTarget.corner === 2
          ? 'cursor-nwse-resize'
          : 'cursor-nesw-resize'
        : 'cursor-move';

  const handleReset = () => {
    if (isFiring) {
      onChangeHold({
        fireWeapRadius: undefined,
        fireWeapRotation: undefined,
        fireOffsetX: undefined,
        fireOffsetY: undefined,
        fireScale: undefined,
        fireHandOffsetX: undefined,
        fireHandOffsetY: undefined,
      });
    } else if (isBuffer) {
      onChangeHold({
        bufferWeapRadius: undefined,
        bufferWeapRotation: undefined,
        bufferOffsetX: undefined,
        bufferOffsetY: undefined,
        bufferScale: undefined,
        bufferHandOffsetX: undefined,
        bufferHandOffsetY: undefined,
      });
    } else {
      onChangeHold({
        weapRadius: 6,
        weapRotation: 0,
        weapRadialRotation: 1,
        offsetX: 0,
        offsetY: 0,
        scale: 1,
        handRadius: 10,
        handOffsetX: 0,
        handOffsetY: 0,
      });
    }
  };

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
          {__t('Drag to Move, Blue Dot to Rotate, Amber Corners to Resize')}
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-stone-600 transition-colors hover:bg-stone-200/80 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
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
          onPointerLeave={() => {
            if (!dragRef.current) setHoverTarget(null);
          }}
          style={{ width: CANVAS_SIZE, height: CANVAS_SIZE, touchAction: 'none' }}
          aria-label={__t('Interactive worm hold sprite editor canvas')}
          className={`shrink-0 rounded-lg border border-stone-300/90 bg-white shadow-inner dark:border-stone-700 dark:bg-stone-900 ${cursorClass}`}
        />

        <div className="min-w-0 flex-1 space-y-3 text-xs">
          {/* Aim test sweep */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label
                htmlFor="gizmo-aim-sweep"
                className="font-semibold text-stone-700 dark:text-stone-300"
              >
                {__t('Test Aim Angle')}
              </label>
              <span className="font-mono text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
                {Math.round((aimT - 0.5) * 180)}°
              </span>
            </div>
            <input
              id="gizmo-aim-sweep"
              type="range"
              min={0.05}
              max={0.95}
              step={0.01}
              value={aimT}
              onChange={(e) => setAimT(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-stone-200 accent-sky-600 dark:bg-stone-700 dark:accent-sky-400"
            />
          </div>

          {/* Live coordinates readout */}
          <div className="space-y-1 text-[11px] text-stone-500 dark:text-stone-400">
            <div className="font-mono tabular-nums">
              {__t('Offset')}: {roleOffsetX}, {roleOffsetY} px · {__tc('gizmo.angle', 'Angle')}:{' '}
              {roleWeapRotation}° · {__tc('gizmo.size', 'Size')}: {roleScale.toFixed(2)}x
            </div>
            <div>
              {__t('Hold Shift while rotating to snap every 15 degrees. Drag the red dot to move the worm hand.')}
            </div>
          </div>

          {/* Quick rotation buttons */}
          <div className="flex flex-wrap gap-1.5">
            {[-90, 0, 90, 180].map((deg) => (
              <button
                key={deg}
                type="button"
                onClick={() => patchRole({ weapRotation: deg })}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                  roleWeapRotation === deg
                    ? 'bg-sky-600 text-white dark:bg-sky-500'
                    : 'bg-stone-200/80 text-stone-700 hover:bg-stone-300 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
                }`}
              >
                {deg}°
              </button>
            ))}
          </div>

          {/* Hand visibility toggle */}
          <label className="flex items-center gap-2 pt-1 text-xs font-medium text-stone-700 dark:text-stone-300 cursor-pointer">
            <input
              type="checkbox"
              checked={roleDrawHand}
              onChange={(e) => patchRole({ drawHand: e.target.checked })}
              className="h-4 w-4 rounded border-stone-300 accent-forge-600"
            />
            <span>{__t('Show worm hand (drag red dot to place grip)')}</span>
          </label>
        </div>
      </div>
    </div>
  );
};
