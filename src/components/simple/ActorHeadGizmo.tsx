import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlipHorizontal2, RotateCcw } from 'lucide-react';
import type { ActorArtConfig, ActorBaseConfig, ActorHeadConfig, ActorStateKey } from '../../types/weapon';
import { DEFAULT_ACTOR_HEAD, mergeActorArtConfig, mergeActorHeadConfig } from '../../data/actorBase';
import { resolvePreviewSpriteStrip } from '../../utils/sheetFrames';
import { stockSpritePreviewFor } from '../../utils/stockSpritePreview';
import { tintedAlphaSheet } from '../../utils/sheetTint';
import { measureVisualHalfExtents, useLoadedImage } from './SpriteHoldGizmo';
import { t as __t } from '../../i18n';

export type ActorGizmoStateKey = 'main' | ActorStateKey;
type EditTarget = 'base' | 'head';

interface ActorHeadGizmoProps {
  actorBase: ActorBaseConfig;
  selectedState: ActorGizmoStateKey;
  onChangeBase: (patch: { offsetX?: number; offsetY?: number; scale?: number; rotationDeg?: number }) => void;
  onChangeHead: (patch: Partial<ActorHeadConfig>) => void;
}

const TEAM_COLORS: { id: string; label: string; hex: string | null }[] = [
  { id: 'neutral', label: 'None', hex: null },
  { id: 'red', label: 'Red', hex: '#FF6447' },
  { id: 'blue', label: 'Blue', hex: '#4764FF' },
  { id: 'green', label: 'Green', hex: '#47FF64' },
  { id: 'yellow', label: 'Yellow', hex: '#E6E647' },
  { id: 'purple', label: 'Purple', hex: '#E647E6' },
  { id: 'cyan', label: 'Cyan', hex: '#47E6E6' },
];

type DragKind =
  | { type: 'move_head' }
  | { type: 'rotate_head' }
  | { type: 'scale_head'; corner: 0 | 1 | 2 | 3 }
  | { type: 'move_muzzle' }
  | { type: 'move_base' }
  | { type: 'rotate_base' }
  | { type: 'scale_base'; corner: 0 | 1 | 2 | 3 };

interface DragSession {
  kind: DragKind;
  startX: number;
  startY: number;
  origOffsetX: number;
  origOffsetY: number;
  origRotDeg: number;
  origScale: number;
  origMuzzle: number;
  centerX: number;
  centerY: number;
  startAngle: number;
  startDist: number;
  aimRad: number;
  pivotX: number;
  pivotY: number;
  facing: 1 | -1;
  mirrorOffset: boolean;
  flipY: boolean;
}

const CANVAS_SIZE = 240;
const HALF = CANVAS_SIZE / 2;
const ZOOM = 3.2;
const CORNER_SIGNS: readonly [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function normDeg(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d <= -180) d += 360;
  return Math.round(d);
}

export const ActorHeadGizmo: React.FC<ActorHeadGizmoProps> = ({
  actorBase,
  selectedState,
  onChangeBase,
  onChangeHead,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const [aimElevDeg, setAimElevDeg] = useState(0); // +up, -down
  const [facing, setFacing] = useState<1 | -1>(1);
  const [teamId, setTeamId] = useState('red');
  const [previewFire, setPreviewFire] = useState(false);
  const [editTarget, setEditTarget] = useState<EditTarget>(actorBase.head?.enabled ? 'head' : 'base');
  const [tick, setTick] = useState(0);

  const head = useMemo(() => mergeActorHeadConfig(actorBase.head ?? DEFAULT_ACTOR_HEAD), [actorBase.head]);
  const art: ActorArtConfig = useMemo(() => mergeActorArtConfig(actorBase.art), [actorBase.art]);

  const activeTarget: EditTarget = head.enabled ? editTarget : 'base';

  // Resolve base sprite source for 'main' or the selected state pill.
  const stateSpec = selectedState === 'main' ? undefined : art.states[selectedState];
  const hasCustomState = !!(stateSpec && (stateSpec.sprite || stateSpec.file || stateSpec.previewUrl));
  const stateStock = stateSpec?.sprite ? stockSpritePreviewFor(stateSpec.sprite.trim()) : null;
  const baseSrc =
    stateSpec?.previewUrl ??
    stateStock?.url ??
    (actorBase.spriteMode === 'custom' ? actorBase.spritePreviewUrl : undefined);
  const baseFrames = stateSpec?.frames ?? stateStock?.frames ?? actorBase.spriteFrames ?? 1;
  const baseFps = stateSpec?.fps ?? stateStock?.fps ?? actorBase.spriteFps ?? 10;
  const editingStateScale = hasCustomState ? (stateSpec?.scale ?? 1) : (actorBase.scale ?? 1);
  const baseScale = hasCustomState ? (stateSpec?.scale ?? 1) * (actorBase.scale ?? 1) : (actorBase.scale ?? 1);
  const baseOffsetX = hasCustomState && stateSpec?.offsetX !== undefined ? stateSpec.offsetX : art.offsetX;
  const baseOffsetY = hasCustomState && stateSpec?.offsetY !== undefined ? stateSpec.offsetY : art.offsetY;
  const baseRotDeg = hasCustomState && stateSpec?.rotationDeg !== undefined ? stateSpec.rotationDeg : art.rotationDeg;

  // Resolve head sprite source (idle or fire strip when toggled).
  const headStock = head.spriteMode === 'stock' && head.stockSprite ? stockSpritePreviewFor(head.stockSprite) : null;
  const headFireStock = head.fireSprite ? stockSpritePreviewFor(head.fireSprite) : null;
  const showFireStrip = previewFire && !!(head.fireSpritePreviewUrl || headFireStock?.url);
  const headSrc = showFireStrip
    ? (head.fireSpritePreviewUrl ?? headFireStock?.url)
    : (head.spriteMode === 'stock' ? headStock?.url : head.spritePreviewUrl);
  const headFrames = showFireStrip
    ? Math.max(1, head.fireFrames || 1)
    : Math.max(1, head.frames || headStock?.frames || 1);
  const headFps = showFireStrip
    ? Math.max(1, head.fireFps || 18)
    : Math.max(1, head.fps || headStock?.fps || 12);

  const baseImg = useLoadedImage(baseSrc);
  const headImg = useLoadedImage(headSrc);
  const baseExt = useMemo(() => measureVisualHalfExtents(baseImg, baseFrames), [baseImg, baseFrames]);
  const headExt = useMemo(() => measureVisualHalfExtents(headImg, headFrames), [headImg, headFrames]);

  const teamHex = TEAM_COLORS.find((c) => c.id === teamId)?.hex ?? null;

  useEffect(() => {
    if (baseFrames <= 1 && headFrames <= 1) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 80);
    return () => window.clearInterval(id);
  }, [baseFrames, headFrames]);

  const makeBox = (cx: number, cy: number, hw: number, hh: number, angleRad: number) => {
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const corners = CORNER_SIGNS.map(([sx, sy]) => ({
      x: cx + sx * hw * cos - sy * hh * sin,
      y: cy + sx * hw * sin + sy * hh * cos,
    }));
    const rotDist = Math.max(20, hh + 18);
    const rotHandle = {
      x: cx + Math.sin(angleRad) * rotDist,
      y: cy - Math.cos(angleRad) * rotDist,
    };
    return { corners, rotHandle };
  };

  const computeGeometry = () => {
    const toCanvas = (wx: number, wy: number) => ({
      x: HALF + wx * ZOOM,
      y: HALF + wy * ZOOM,
    });

    // Base geometry (matches wfws_actor.lua: drawn_deg = base_rot * facing)
    const baseCenterC = toCanvas(baseOffsetX, baseOffsetY);
    const baseDrawAngle = ((baseRotDeg * facing) * Math.PI) / 180;
    const baseHw = (baseExt?.halfW ?? 14) * baseScale * ZOOM;
    const baseHh = (baseExt?.halfH ?? 16) * baseScale * ZOOM;
    const baseBox = makeBox(baseCenterC.x, baseCenterC.y, baseHw, baseHh, baseDrawAngle);

    // Head geometry
    const clampedElev = clamp(aimElevDeg, -Math.abs(head.clampDownDeg), Math.abs(head.clampUpDeg));
    const aimDeg = facing < 0 ? normDeg(180 + clampedElev) : -clampedElev;
    const aimRad = (aimDeg * Math.PI) / 180;
    const hox = head.mirrorOffsetWithFacing ? head.offsetX * facing : head.offsetX;
    const pivotWx = art.offsetX + hox;
    const pivotWy = art.offsetY + head.offsetY;
    const headWx = pivotWx + Math.cos(aimRad) * head.pivotRadius;
    const headWy = pivotWy + Math.sin(aimRad) * head.pivotRadius;
    const flipY = head.flipWithFacing && Math.cos(aimRad) < 0;
    const drawAngle = aimRad + ((head.rotationDeg * Math.PI) / 180) * (flipY ? -1 : 1);
    const muzzleReach = head.pivotRadius + head.muzzleLength;
    const muzzleWx = pivotWx + Math.cos(aimRad) * muzzleReach;
    const muzzleWy = pivotWy + Math.sin(aimRad) * muzzleReach;

    const pivotC = toCanvas(pivotWx, pivotWy);
    const headC = toCanvas(headWx, headWy);
    const muzzleC = toCanvas(muzzleWx, muzzleWy);

    const hw = (headExt?.halfW ?? 14) * head.scale * ZOOM;
    const hh = (headExt?.halfH ?? 10) * head.scale * ZOOM;
    const headBox = makeBox(headC.x, headC.y, hw, hh, drawAngle);

    return {
      baseCenterC,
      baseDrawAngle,
      baseHw,
      baseHh,
      baseCorners: baseBox.corners,
      baseRotHandle: baseBox.rotHandle,
      aimRad,
      drawAngle,
      flipY,
      pivotC,
      headC,
      muzzleC,
      corners: headBox.corners,
      rotHandle: headBox.rotHandle,
      hw,
      hh,
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    const tile = 12;
    for (let y = 0; y < CANVAS_SIZE; y += tile) {
      for (let x = 0; x < CANVAS_SIZE; x += tile) {
        const odd = ((x / tile + y / tile) & 1) === 1;
        ctx.fillStyle = odd ? 'rgba(120,113,108,0.14)' : 'rgba(120,113,108,0.06)';
        ctx.fillRect(x, y, tile, tile);
      }
    }
    ctx.strokeStyle = 'rgba(168,162,158,0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(HALF, 0);
    ctx.lineTo(HALF, CANVAS_SIZE);
    ctx.moveTo(0, HALF);
    ctx.lineTo(CANVAS_SIZE, HALF);
    ctx.stroke();
    ctx.setLineDash([]);

    const geom = computeGeometry();

    const drawStrip = (
      img: HTMLImageElement | null,
      frames: number,
      fps: number,
      cx: number,
      cy: number,
      scale: number,
      angleRad: number,
      flipX: boolean,
      flipY: boolean,
      tintHex: string | null,
    ) => {
      if (!img || !img.complete || img.naturalWidth <= 0) return;
      const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, frames, { columns: 1 });
      const idx = frames > 1 ? Math.floor((tick * 0.08 * fps) % frames) : 0;
      const sx = strip.orientation === 'horizontal' ? idx * strip.cellW : 0;
      const sy = strip.orientation === 'vertical' ? idx * strip.cellH : 0;
      const drawW = strip.cellW * scale * ZOOM;
      const drawH = strip.cellH * scale * ZOOM;
      const tinted = tintHex ? tintedAlphaSheet(img, tintHex) : null;
      const source = tinted ?? img;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angleRad);
      ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, sx, sy, strip.cellW, strip.cellH, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      ctx.restore();
    };

    const drawBase = () => {
      const baseTint = actorBase.teamColorMod ? teamHex : null;
      const baseFacesLeft = !!stateStock;
      const baseFlipX = baseFacesLeft ? facing > 0 : facing < 0;
      if (baseImg) {
        drawStrip(
          baseImg,
          baseFrames,
          baseFps,
          geom.baseCenterC.x,
          geom.baseCenterC.y,
          baseScale,
          geom.baseDrawAngle,
          baseFlipX,
          false,
          baseTint,
        );
      } else if (actorBase.spriteMode !== 'none') {
        ctx.save();
        ctx.translate(geom.baseCenterC.x, geom.baseCenterC.y);
        ctx.rotate(geom.baseDrawAngle);
        ctx.fillStyle = baseTint ?? 'rgba(120,113,108,0.5)';
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.fillRect(-geom.baseHw, -geom.baseHh, geom.baseHw * 2, geom.baseHh * 2);
        ctx.strokeRect(-geom.baseHw, -geom.baseHh, geom.baseHw * 2, geom.baseHh * 2);
        ctx.restore();
      }
    };

    const drawHead = () => {
      if (!head.enabled) return;
      const headTint = head.teamColorMod ? teamHex : null;
      if (headImg) {
        drawStrip(
          headImg,
          headFrames,
          headFps,
          geom.headC.x,
          geom.headC.y,
          head.scale,
          geom.drawAngle,
          false,
          geom.flipY,
          headTint,
        );
      } else {
        ctx.save();
        ctx.translate(geom.headC.x, geom.headC.y);
        ctx.rotate(geom.drawAngle);
        ctx.fillStyle = headTint ?? 'rgba(249,115,22,0.55)';
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-16, -9, 32, 18);
        ctx.strokeRect(-16, -9, 32, 18);
        ctx.fillRect(10, -4, 18, 8);
        ctx.restore();
      }
    };

    if (head.enabled && head.layer === 'back') {
      drawHead();
      drawBase();
    } else {
      drawBase();
      drawHead();
    }

    const drawHandles = (
      center: { x: number; y: number },
      corners: { x: number; y: number }[],
      rotHandle: { x: number; y: number },
      stroke: string,
      accent: string,
    ) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      for (let i = 1; i < 4; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      for (const c of corners) {
        ctx.fillRect(c.x - 3.5, c.y - 3.5, 7, 7);
        ctx.strokeRect(c.x - 3.5, c.y - 3.5, 7, 7);
      }

      ctx.strokeStyle = stroke;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(rotHandle.x, rotHandle.y);
      ctx.stroke();
      ctx.fillStyle = stroke;
      ctx.beginPath();
      ctx.arc(rotHandle.x, rotHandle.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.stroke();
    };

    if (activeTarget === 'base') {
      drawHandles(
        geom.baseCenterC,
        geom.baseCorners,
        geom.baseRotHandle,
        'rgba(245,158,11,0.9)',
        '#b45309',
      );
    } else if (head.enabled) {
      drawHandles(geom.headC, geom.corners, geom.rotHandle, 'rgba(56,189,248,0.9)', '#0284c7');
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(geom.pivotC.x, geom.pivotC.y, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(249,115,22,0.85)';
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(geom.pivotC.x, geom.pivotC.y);
      ctx.lineTo(geom.muzzleC.x, geom.muzzleC.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(geom.muzzleC.x, geom.muzzleC.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  });

  const canvasPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE,
    };
  };

  const hitTest = (px: number, py: number): DragKind | null => {
    const geom = computeGeometry();
    const d = (a: { x: number; y: number }) => Math.hypot(px - a.x, py - a.y);
    if (activeTarget === 'base') {
      if (d(geom.baseRotHandle) <= 9) return { type: 'rotate_base' };
      for (let i = 0; i < 4; i += 1) {
        if (d(geom.baseCorners[i]) <= 8) return { type: 'scale_base', corner: i as 0 | 1 | 2 | 3 };
      }
      if (d(geom.baseCenterC) <= Math.max(18, Math.max(geom.baseHw, geom.baseHh))) return { type: 'move_base' };
      return null;
    }
    if (!head.enabled) return null;
    if (d(geom.muzzleC) <= 9) return { type: 'move_muzzle' };
    if (d(geom.rotHandle) <= 9) return { type: 'rotate_head' };
    for (let i = 0; i < 4; i += 1) {
      if (d(geom.corners[i]) <= 8) return { type: 'scale_head', corner: i as 0 | 1 | 2 | 3 };
    }
    if (d(geom.headC) <= Math.max(18, Math.max(geom.hw, geom.hh))) return { type: 'move_head' };
    return null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = canvasPt(e);
    const kind = hitTest(pt.x, pt.y);
    if (!kind) return;
    const geom = computeGeometry();
    e.currentTarget.setPointerCapture(e.pointerId);
    const isBase = kind.type === 'move_base' || kind.type === 'rotate_base' || kind.type === 'scale_base';
    const center = isBase ? geom.baseCenterC : geom.headC;
    dragRef.current = {
      kind,
      startX: pt.x,
      startY: pt.y,
      origOffsetX: isBase ? baseOffsetX : head.offsetX,
      origOffsetY: isBase ? baseOffsetY : head.offsetY,
      origRotDeg: isBase ? baseRotDeg : head.rotationDeg,
      origScale: isBase ? editingStateScale : head.scale,
      origMuzzle: head.muzzleLength,
      centerX: center.x,
      centerY: center.y,
      startAngle: Math.atan2(pt.y - center.y, pt.x - center.x),
      startDist: Math.max(6, Math.hypot(pt.x - center.x, pt.y - center.y)),
      aimRad: geom.aimRad,
      pivotX: geom.pivotC.x,
      pivotY: geom.pivotC.y,
      facing,
      mirrorOffset: head.mirrorOffsetWithFacing,
      flipY: geom.flipY,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const sess = dragRef.current;
    if (!sess) return;
    const pt = canvasPt(e);
    if (sess.kind.type === 'move_base') {
      const dxW = (pt.x - sess.startX) / ZOOM;
      const dyW = (pt.y - sess.startY) / ZOOM;
      onChangeBase({
        offsetX: Math.round(clamp(sess.origOffsetX + dxW, -120, 120)),
        offsetY: Math.round(clamp(sess.origOffsetY + dyW, -120, 120)),
      });
    } else if (sess.kind.type === 'rotate_base') {
      const ang = Math.atan2(pt.y - sess.centerY, pt.x - sess.centerX);
      const deltaDeg = ((ang - sess.startAngle) * 180) / Math.PI;
      const next = normDeg(sess.origRotDeg + deltaDeg * sess.facing);
      onChangeBase({ rotationDeg: clamp(next, -180, 180) });
    } else if (sess.kind.type === 'scale_base') {
      const dist = Math.max(4, Math.hypot(pt.x - sess.centerX, pt.y - sess.centerY));
      const ratio = dist / sess.startDist;
      const next = Math.round(clamp(sess.origScale * ratio, 0.1, 8) * 20) / 20;
      onChangeBase({ scale: next });
    } else if (sess.kind.type === 'move_head') {
      const dxW = (pt.x - sess.startX) / ZOOM;
      const dyW = (pt.y - sess.startY) / ZOOM;
      const ox = sess.origOffsetX + (sess.mirrorOffset ? dxW * sess.facing : dxW);
      const oy = sess.origOffsetY + dyW;
      onChangeHead({
        offsetX: Math.round(clamp(ox, -120, 120)),
        offsetY: Math.round(clamp(oy, -120, 120)),
      });
    } else if (sess.kind.type === 'rotate_head') {
      const ang = Math.atan2(pt.y - sess.centerY, pt.x - sess.centerX);
      const deltaDeg = ((ang - sess.startAngle) * 180) / Math.PI;
      const next = normDeg(sess.origRotDeg + deltaDeg * (sess.flipY ? -1 : 1));
      onChangeHead({ rotationDeg: clamp(next, -180, 180) });
    } else if (sess.kind.type === 'scale_head') {
      const dist = Math.max(4, Math.hypot(pt.x - sess.centerX, pt.y - sess.centerY));
      const ratio = dist / sess.startDist;
      const next = Math.round(clamp(sess.origScale * ratio, 0.1, 8) * 20) / 20;
      onChangeHead({ scale: next });
    } else if (sess.kind.type === 'move_muzzle') {
      const ux = Math.cos(sess.aimRad);
      const uy = Math.sin(sess.aimRad);
      const projPx = (pt.x - sess.pivotX) * ux + (pt.y - sess.pivotY) * uy;
      const len = clamp(projPx / ZOOM - head.pivotRadius, 0, 120);
      onChangeHead({ muzzleLength: Math.round(len) });
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
      dragRef.current = null;
    }
  };

  const handleResetActive = () => {
    if (activeTarget === 'base') {
      onChangeBase({ offsetX: 0, offsetY: 0, scale: 1, rotationDeg: 0 });
    } else {
      onChangeHead({ offsetX: 0, offsetY: -8, pivotRadius: 0, scale: 1, rotationDeg: 0, muzzleLength: 14 });
    }
  };

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <div className="relative shrink-0 overflow-hidden rounded-xl border border-stone-200 bg-stone-100/80 dark:border-stone-700 dark:bg-stone-950">
        <canvas
          ref={canvasRef}
          width={CANVAS_SIZE}
          height={CANVAS_SIZE}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="block h-60 w-60 touch-none cursor-move"
        />
        <span className="pointer-events-none absolute top-1.5 left-2 rounded bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white">
          {selectedState === 'main' ? __t('main') : selectedState}
        </span>
        <span
          className={`pointer-events-none absolute top-1.5 right-2 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
            activeTarget === 'base' ? 'bg-amber-500/85 text-stone-950' : 'bg-sky-500/85 text-stone-950'
          }`}
        >
          {activeTarget === 'base' ? __t('BASE') : __t('HEAD')}
        </span>
        {activeTarget === 'head' && head.enabled && (
          <span className="pointer-events-none absolute right-2 bottom-1.5 rounded bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-orange-300">
            {__t('Muzzle {len}px', { len: head.muzzleLength })}
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
            {__t('Edit Target')}:
          </span>
          <button
            type="button"
            onClick={() => setEditTarget('base')}
            className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              activeTarget === 'base'
                ? 'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-500 dark:bg-amber-950/50 dark:text-amber-100'
                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300'
            }`}
          >
            {__t('Base / Body')}
          </button>
          <button
            type="button"
            disabled={!head.enabled}
            onClick={() => setEditTarget('head')}
            className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              activeTarget === 'head'
                ? 'border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-100'
                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300'
            }`}
          >
            {__t('Head / Gun')}
          </button>
        </div>

        <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
          {activeTarget === 'base'
            ? hasCustomState
              ? __t('Editing "{state}" override: drag body to move offset, corners to scale, top dot to rotate.', { state: selectedState })
              : __t('Editing Main Base: drag body to move offset, corners to scale, top dot to rotate.')
            : __t('Editing Head / Gun: drag head to move offset, corners to scale, top dot to rotate art, and orange dot to set muzzle tip.')}
        </p>

        <div className="font-mono text-[10px] text-stone-600 dark:text-stone-400">
          {activeTarget === 'base'
            ? `X: ${baseOffsetX}px  Y: ${baseOffsetY}px  Scale: ${editingStateScale}x  Angle: ${baseRotDeg}°`
            : `X: ${head.offsetX}px  Y: ${head.offsetY}px  Scale: ${head.scale}x  Angle: ${head.rotationDeg}°`}
        </div>

        {head.enabled && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-stone-700 dark:text-stone-300">
              <span>{__t('Preview Aim Angle')}</span>
              <span className="font-mono">{aimElevDeg}°</span>
            </div>
            <input
              type="range"
              min={-Math.abs(head.clampDownDeg)}
              max={Math.abs(head.clampUpDeg)}
              value={clamp(aimElevDeg, -Math.abs(head.clampDownDeg), Math.abs(head.clampUpDeg))}
              onChange={(e) => setAimElevDeg(Number(e.target.value))}
              className="w-full accent-forge-500"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFacing((f) => (f === 1 ? -1 : 1))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
          >
            <FlipHorizontal2 className="h-3 w-3" aria-hidden="true" />
            <span>{facing === 1 ? __t('Facing Right') : __t('Facing Left')}</span>
          </button>
          {head.enabled && (head.fireSpritePreviewUrl || head.fireSprite) && (
            <button
              type="button"
              onClick={() => setPreviewFire((v) => !v)}
              className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                previewFire
                  ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200'
              }`}
            >
              {previewFire ? __t('Showing Fire Strip') : __t('Preview Fire Strip')}
            </button>
          )}
          <button
            type="button"
            onClick={handleResetActive}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300"
            title={activeTarget === 'base' ? __t('Reset base transform') : __t('Reset head transform')}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>{activeTarget === 'base' ? __t('Reset Base') : __t('Reset Head')}</span>
          </button>
        </div>

        <div className="space-y-1">
          <div className="text-[11px] font-semibold text-stone-700 dark:text-stone-300">
            {__t('Team Tint Preview')}{' '}
            <span className="font-normal text-stone-500 dark:text-stone-400">
              ({__t('Base')}: {actorBase.teamColorMod ? __t('on') : __t('off')} / {__t('Head')}: {head.teamColorMod ? __t('on') : __t('off')})
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {TEAM_COLORS.map((tc) => (
              <button
                key={tc.id}
                type="button"
                title={__t(tc.label)}
                onClick={() => setTeamId(tc.id)}
                className={`h-5 w-5 cursor-pointer rounded-full border-2 transition-transform ${
                  teamId === tc.id ? 'scale-110 border-stone-900 dark:border-white' : 'border-stone-300 dark:border-stone-600'
                }`}
                style={{ backgroundColor: tc.hex ?? 'transparent' }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
