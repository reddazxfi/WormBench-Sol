/**
 * Preview-only worm layout helpers. Positions live on the stage canvas and are
 * never written to the project, the Lua output, or the bundle manifest.
 */
import {
  CAMERA_PRESET_TARGETS,
  DEFAULT_STAGE_LAYOUT,
  GROUND_Y,
  LEDGE,
  WORLD_W,
  type CameraPreset,
  type StageLayout,
  type StageTargetWorm,
} from './types';

export const STAGE_LAYOUT_STORAGE_KEY = 'wf_stage_layout_v1';
const MIN_X = 32;
const MAX_X = WORLD_W - 32;
const MIN_Y = 40;
const MAX_Y = GROUND_Y - 6;
const SURFACE_SNAP = 24;
export const WORM_HIT_RADIUS = 22;

export type StageWormKind = 'shooter' | 'target';

export interface StageWormHit {
  kind: StageWormKind;
  id?: number;
  x: number;
  y: number;
}

export interface SnappedWormPosition {
  x: number;
  y: number;
  elevated: boolean;
}

export function defaultStageLayout(): StageLayout {
  return {
    shooter: { ...DEFAULT_STAGE_LAYOUT.shooter },
    targets: DEFAULT_STAGE_LAYOUT.targets.map((target) => ({ ...target })),
  };
}

export function clampWormPosition(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.max(MIN_X, Math.min(MAX_X, Math.round(x))),
    y: Math.max(MIN_Y, Math.min(MAX_Y, Math.round(y))),
  };
}

export function snapWormToSurface(x: number, y: number): SnappedWormPosition {
  const clamped = clampWormPosition(x, y);
  const onLedge = clamped.x >= LEDGE.x && clamped.x <= LEDGE.x + LEDGE.w;
  const ledgeY = LEDGE.y - 13;
  const groundY = GROUND_Y - 13;
  if (onLedge && Math.abs(clamped.y - ledgeY) <= SURFACE_SNAP) {
    return { x: clamped.x, y: ledgeY, elevated: true };
  }
  if (Math.abs(clamped.y - groundY) <= SURFACE_SNAP) {
    return { x: clamped.x, y: groundY, elevated: false };
  }
  return { x: clamped.x, y: clamped.y, elevated: false };
}

export function moveWormTo(
  layout: StageLayout,
  kind: StageWormKind,
  id: number | undefined,
  x: number,
  y: number,
): StageLayout {
  const snapped = snapWormToSurface(x, y);
  if (kind === 'shooter') {
    return {
      shooter: { x: snapped.x, y: snapped.y },
      targets: layout.targets,
    };
  }
  return {
    shooter: layout.shooter,
    targets: layout.targets.map((target) =>
      target.id === id
        ? { ...target, x: snapped.x, y: snapped.y, elevated: snapped.elevated }
        : target,
    ),
  };
}

export function hitTestWorm(
  layout: StageLayout,
  x: number,
  y: number,
  radius = WORM_HIT_RADIUS,
): StageWormHit | null {
  if (Math.hypot(layout.shooter.x - x, layout.shooter.y - y) <= radius) {
    return { kind: 'shooter', x: layout.shooter.x, y: layout.shooter.y };
  }
  for (const target of layout.targets) {
    if (Math.hypot(target.x - x, target.y - y) <= radius) {
      return { kind: 'target', id: target.id, x: target.x, y: target.y };
    }
  }
  return null;
}

export function presetCenter(
  layout: StageLayout,
  preset: CameraPreset,
): { cx: number; cy: number } {
  if (preset === 'worm') {
    return { cx: layout.shooter.x + 36, cy: layout.shooter.y - 16 };
  }
  if (preset === 'pixel') {
    return { cx: layout.shooter.x + 120, cy: layout.shooter.y - 24 };
  }
  if (preset === 'targets' && layout.targets.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let sumY = 0;
    for (const target of layout.targets) {
      minX = Math.min(minX, target.x);
      maxX = Math.max(maxX, target.x);
      sumY += target.y;
    }
    return { cx: (minX + maxX) / 2, cy: sumY / layout.targets.length };
  }
  return {
    cx: CAMERA_PRESET_TARGETS[preset].cx,
    cy: CAMERA_PRESET_TARGETS[preset].cy,
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidWormPoint(value: unknown): value is { x: number; y: number } {
  if (!value || typeof value !== 'object') return false;
  const point = value as { x?: unknown; y?: unknown };
  return (
    isFiniteNumber(point.x) &&
    isFiniteNumber(point.y) &&
    point.x >= MIN_X &&
    point.x <= MAX_X &&
    point.y >= MIN_Y &&
    point.y <= MAX_Y
  );
}

export function loadStageLayout(): StageLayout {
  const fallback = defaultStageLayout();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STAGE_LAYOUT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as {
      shooter?: unknown;
      targets?: unknown;
    };
    if (!isValidWormPoint(parsed.shooter) || !Array.isArray(parsed.targets)) {
      return fallback;
    }
    const targets: StageTargetWorm[] = [];
    for (const fallbackTarget of fallback.targets) {
      const stored = parsed.targets.find((candidate) => {
        if (!candidate || typeof candidate !== 'object') return false;
        return (candidate as { id?: unknown }).id === fallbackTarget.id;
      }) as { x?: unknown; y?: unknown } | undefined;
      if (!isValidWormPoint(stored)) return fallback;
      targets.push({
        ...fallbackTarget,
        x: stored.x,
        y: stored.y,
        elevated: stored.y < GROUND_Y - 60,
      });
    }
    if (targets.length !== fallback.targets.length) return fallback;
    return {
      shooter: { x: parsed.shooter.x, y: parsed.shooter.y },
      targets,
    };
  } catch {
    return fallback;
  }
}

export function saveStageLayout(layout: StageLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STAGE_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // A full or blocked storage quota must never break the preview.
  }
}
