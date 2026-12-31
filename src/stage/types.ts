import type { HoldPoseRole } from '../utils/drawHoldLayer';

export type CameraPreset = 'stage' | 'worm' | 'targets' | 'sky' | 'pixel';
export type PosePreviewMode = 'auto' | HoldPoseRole;

export interface StageStatus {
  label: string;
  frame: number;
  total: number;
  firing: boolean;
}

export interface StageViewportMetrics {
  width: number;
  height: number;
  fitZoom: number;
}

export interface StageStatusBus {
  get: () => StageStatus;
  publish: (status: StageStatus) => void;
  subscribe: (fn: (status: StageStatus) => void) => () => void;
}

export function createStageStatusBus(initial: StageStatus): StageStatusBus {
  let current = initial;
  const listeners = new Set<(status: StageStatus) => void>();
  return {
    get: () => current,
    publish: (next) => {
      if (
        current.label === next.label &&
        current.frame === next.frame &&
        current.total === next.total &&
        current.firing === next.firing
      ) {
        return;
      }
      current = next;
      for (const fn of listeners) fn(next);
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

export interface StageHandle {
  focusPreset: (preset: CameraPreset) => void;
  replayShot: () => void;
  stepFrame: (delta: number) => void;
  triggerExplosion: () => void;
}

export interface StagePropAsset {
  name: string;
  canvas: HTMLCanvasElement;
  /**
   * WA object metadata from `<name>.inf`:
   * `[weight, in_front, soil, collision, no_stack, location]`.
   * `location` is 0 left, 1 right, 2 ceiling, 3 floor.
   */
  inf?: [number, number, number, number, number, number];
  /** Whether this prop is the horizontally mirrored copy WA loads. */
  mirrored?: boolean;
}

export interface StageSpriteFrame {
  /** Source rect inside the packed sheet. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Signed frame box inside the logical sprite cell. */
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
  /** Logical sprite cell dimensions. */
  cellW?: number;
  cellH?: number;
}

export interface StageWaterBubbleSprite {
  sheet: HTMLCanvasElement;
  frames: StageSpriteFrame[];
  fps?: number;
  flags?: number;
  cellW?: number;
  cellH?: number;
}

export interface StageTheme {
  id: string;
  name: string;
  source: 'builtin' | 'community' | 'user-wa-dir' | 'user-map-png';
  attribution?: string;
  skyTop?: string;
  skyMid?: string;
  skyBottom?: string;
  skyCanvas?: HTMLCanvasElement;
  /** Level background art (WA `back.spr`) packed into one horizontal strip. */
  backdropSheet?: HTMLCanvasElement;
  /** Source rects for each backdrop frame inside `backdropSheet`. */
  backdropFrames?: StageSpriteFrame[];
  backdropFps?: number;
  backdropFlags?: number;
  backdropCellW?: number;
  backdropCellH?: number;
  /** Animated rear layer (WA `back2.spr`) drawn behind the terrain. */
  back2Sheet?: HTMLCanvasElement;
  back2Frames?: StageSpriteFrame[];
  back2Fps?: number;
  back2Flags?: number;
  back2CellW?: number;
  back2CellH?: number;
  /** Animated foreground layer (WA `front.spr`) drawn in front of the terrain. */
  frontSheet?: HTMLCanvasElement;
  frontFrames?: StageSpriteFrame[];
  frontFps?: number;
  frontFlags?: number;
  frontCellW?: number;
  frontCellH?: number;
  /** Dropping particle art (WA `debris.spr`) packed into one horizontal strip. */
  debrisSheet?: HTMLCanvasElement;
  /** Source rects for each debris animation frame inside `debrisSheet`. */
  debrisFrames?: StageSpriteFrame[];
  debrisFps?: number;
  debrisFlags?: number;
  debrisCellW?: number;
  debrisCellH?: number;
  isNight?: boolean;
  terrainColor?: string;
  terrainCrustColor?: string;
  soilColor?: string;
  terrainTile?: HTMLCanvasElement;
  soilTile?: HTMLCanvasElement;
  grassStrip?: HTMLCanvasElement;
  bridgeLeft?: HTMLCanvasElement;
  bridgeMid?: HTMLCanvasElement;
  bridgeRight?: HTMLCanvasElement;
  props?: StagePropAsset[];
  mapCanvas?: HTMLCanvasElement;
  waterColor: string;
  /** Animated water wave strip from the level's `water.dir` (`layer\\layer.spr` or `layer.spr`). */
  waterSheet?: HTMLCanvasElement;
  waterFrames?: StageSpriteFrame[];
  waterFps?: number;
  waterFlags?: number;
  waterCellW?: number;
  waterCellH?: number;
  /** Optional `bubble1..3.spr` underwater particles from a classic WA `water.dir`. */
  waterBubbles?: (StageWaterBubbleSprite | null)[];
  gridColor: string;
}

export const WORLD_W = 1280;
export const WORLD_H = 640;

// Unified scenario layout in 1280 x 640 world units
export const GROUND_Y = 436;
export const WATER_Y = GROUND_Y + 26;
export const WALL_X = 1040;
export const WALL_TOP_Y = 188;
export const LEDGE = { x: 560, y: 364, w: 148, h: 20 };

export const SHOOTER_POS = { x: 248, y: GROUND_Y - 13 };

export interface StageTargetWorm {
  id: number;
  x: number;
  y: number;
  elevated: boolean;
  label: string;
}

export interface StageLayout {
  shooter: { x: number; y: number };
  targets: StageTargetWorm[];
}

// Target #1 sits within melee scan range (~58 px ahead of shooter)
// Target #2 sits on the elevated bridge/ledge
// Target #3 sits downrange on the main island
export const TARGET_WORMS: StageTargetWorm[] = [
  { id: 1, x: 306, y: GROUND_Y - 13, elevated: false, label: 'Close' },
  { id: 2, x: 634, y: LEDGE.y - 13, elevated: true, label: 'Ledge' },
  { id: 3, x: 842, y: GROUND_Y - 13, elevated: false, label: 'Far' },
];

export const DEFAULT_STAGE_LAYOUT: StageLayout = {
  shooter: { ...SHOOTER_POS },
  targets: TARGET_WORMS.map((target) => ({ ...target })),
};

export const CAMERA_PRESET_TARGETS: Record<
  CameraPreset,
  { cx: number; cy: number; zoom: number }
> = {
  stage: { cx: 610, cy: 332, zoom: 1.0 },
  worm: { cx: SHOOTER_POS.x + 36, cy: SHOOTER_POS.y - 16, zoom: 2.55 },
  targets: { cx: 650, cy: 374, zoom: 1.48 },
  sky: { cx: 610, cy: 256, zoom: 0.94 },
  pixel: { cx: SHOOTER_POS.x + 120, cy: SHOOTER_POS.y - 24, zoom: 1.0 },
};
