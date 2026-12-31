import {
  analyzeWaGrassPixels,
  sliceWaGrassCanvas,
  type SlicedWaGrass,
  type WaGrassMetrics,
} from '../../utils/waAssets/sliceGrass';
import {
  GROUND_Y,
  LEDGE,
  WALL_TOP_Y,
  WALL_X,
  WATER_Y,
  WORLD_H,
  WORLD_W,
  type StagePropAsset,
  type StageSpriteFrame,
  type StageTheme,
} from '../types';

export interface CraterHole {
  x: number;
  y: number;
  radius: number;
  shape?: 'circle' | 'drill' | 'torch';
  dx?: number;
  dy?: number;
}

function hash01(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/**
 * Paints the level sky. WA stores its vertical gradient as an 8 px wide,
 * palette-indexed strip: one source column per screen pixel, repeated
 * horizontally. Drawing it through a transformed pattern reproduces that
 * dithered gradient instead of stretching each column into a fat band.
 */
export function paintThemeSky(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  viewportW: number,
  viewportH: number,
): void {
  const sky = theme.skyCanvas;
  if (sky && sky.width > 0 && sky.height > 0) {
    if (sky.width <= 16) {
      const pattern = getCachedPattern(ctx, sky);
      if (pattern) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        const xScale = Math.max(1, Math.round(viewportW / 640));
        const yScale = viewportH / sky.height;
        try {
          pattern.setTransform(new DOMMatrix([xScale, 0, 0, yScale, 0, 0]));
        } catch {
          // Very old canvas implementations reject pattern transforms; the
          // stretched fallback below still shows the gradient.
          ctx.restore();
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(sky, 0, 0, viewportW, viewportH);
          ctx.restore();
          return;
        }
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, viewportW, viewportH);
        ctx.restore();
        return;
      }
    }
    ctx.save();
    ctx.imageSmoothingEnabled = sky.width > 16;
    const scale = Math.max(viewportW / sky.width, viewportH / sky.height);
    const dw = sky.width * scale;
    const dh = sky.height * scale;
    ctx.drawImage(sky, (viewportW - dw) / 2, (viewportH - dh) / 2, dw, dh);
    ctx.restore();
    return;
  }
  const grad = ctx.createLinearGradient(0, 0, 0, viewportH);
  grad.addColorStop(0, theme.skyTop ?? '#071222');
  grad.addColorStop(0.55, theme.skyMid ?? '#0d1e36');
  grad.addColorStop(1, theme.skyBottom ?? '#152c4e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewportW, viewportH);
}

/**
 * Resolves which frame of a WA sprite plays for a 50 Hz ambient tick.
 *
 * `fps` is the sprite's own frame rate (0 means the stock ~20 Hz default).
 * Playback flags follow WA: 0 play once, 1 loop, 2 forwards then backwards
 * once, 3 ping-pong forever.
 */
export function waSpriteFrameIndex(
  frameCount: number,
  tick: number,
  fps: number | undefined,
  flags: number | undefined,
): number {
  if (frameCount <= 1) return 0;
  const rate = fps && fps > 0 ? fps : 20;
  const raw = Math.floor((Math.max(0, tick) * rate) / 50);
  const mode = flags ?? 1;
  if (mode === 0) return Math.min(frameCount - 1, raw);
  if (mode === 2) {
    // WA mode 2: forwards then backwards over the sequence once, then hold the last frame.
    if (raw <= frameCount - 1) return raw;
    const back = raw - (frameCount - 1);
    if (back < frameCount) return frameCount - 1 - back;
    return 0;
  }
  if (mode === 3) {
    // WA mode 3: ping-pong forever.
    const period = frameCount * 2 - 2;
    const pos = raw % period;
    return pos < frameCount ? pos : period - pos;
  }
  return raw % frameCount;
}

/**
 * WA draws `back.spr` / `back2.spr` centered at `height - 124` (the map
 * bottom), so a stock 160 px backdrop has its bottom 44 px above the water.
 */
const WA_BACKDROP_CENTER_ABOVE_WATER = 124;
const BUILTIN_BACKDROP_HEIGHT = 160;
const WA_BACKDROP_ANIMATION_FPS = 25;

interface LayerSpec {
  sheet?: HTMLCanvasElement;
  frames?: StageSpriteFrame[];
  fps?: number;
  flags?: number;
  cellW?: number;
  cellH?: number;
}

function layerCell(spec: LayerSpec, frame: StageSpriteFrame): { w: number; h: number } {
  const cellW = Math.max(1, spec.cellW ?? frame.cellW ?? frame.w ?? 1);
  const cellH = Math.max(1, spec.cellH ?? frame.cellH ?? frame.h ?? 1);
  return { w: cellW, h: cellH };
}

/**
 * Draws a WA backdrop layer at native 1:1 pixel size, tiled horizontally by
 * its logical sprite cell width. Frame boxes are placed inside the cell using
 * their signed `left/top` offsets, so cropped animation frames stay registered
 * to the same cell origin and the tiling period never jitters. Layers either
 * hang from a fixed bottom edge or center on a vertical anchor (WA
 * `BackgroundSurface::tile`).
 */
function paintTiledLayer(
  ctx: CanvasRenderingContext2D,
  spec: LayerSpec,
  ambientTick: number,
  bottomY: number,
  alpha: number,
  viewLeft = -WORLD_W,
  viewRight = WORLD_W * 2,
  centerY: number | null = null,
): void {
  const { sheet, frames } = spec;
  if (!sheet || !frames || frames.length === 0) return;
  const frameIndex = waSpriteFrameIndex(
    frames.length,
    ambientTick,
    WA_BACKDROP_ANIMATION_FPS,
    spec.flags,
  );
  const frame = frames[frameIndex];
  const cell = layerCell(spec, frame);
  const tileW = cell.w;
  if (tileW <= 0 || cell.h <= 0) return;
  const cellTop =
    centerY !== null
      ? centerY - Math.floor(cell.h / 2)
      : bottomY - cell.h;
  const startTile = Math.floor(viewLeft / tileW) - 1;
  const endTile = Math.ceil(viewRight / tileW) + 1;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = alpha;
  for (let t = startTile; t <= endTile; t += 1) {
    const originX = t * tileW;
    if (frame.w > 0 && frame.h > 0) {
      ctx.drawImage(
        sheet,
        frame.x,
        frame.y,
        frame.w,
        frame.h,
        originX + (frame.left ?? 0),
        cellTop + (frame.top ?? 0),
        frame.w,
        frame.h,
      );
    }
  }
  ctx.restore();
}

interface CanvasInkInfo {
  hasAny: boolean;
  hasFringe: boolean;
  swatchColor?: string;
}

const canvasInkCache = new WeakMap<HTMLCanvasElement, CanvasInkInfo>();

/**
 * Inspects a small theme canvas (terrain, grass, bridge) for real pixels.
 * World Party Aqua level.dir archives carry blank text/soil/bridge images and
 * a grass strip whose only colour is the 128..135 fill swatch, so callers need
 * to distinguish placeholders from usable art.
 */
function inspectThemeCanvas(canvas: HTMLCanvasElement): CanvasInkInfo {
  const cached = canvasInkCache.get(canvas);
  if (cached) return cached;
  const info: CanvasInkInfo = { hasAny: false, hasFringe: false };
  try {
    const ctx = canvas.getContext('2d');
    if (ctx && canvas.width > 0 && canvas.height > 0) {
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const fringeLimit = Math.min(128, canvas.width);
      scan: for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          const d = (y * canvas.width + x) * 4;
          if (data[d + 3] <= 16) continue;
          info.hasAny = true;
          if (x < fringeLimit) {
            info.hasFringe = true;
          } else if (!info.swatchColor && x >= 128 && x < 136) {
            info.swatchColor = `rgb(${data[d]}, ${data[d + 1]}, ${data[d + 2]})`;
          }
          if (info.hasFringe && info.swatchColor) break scan;
        }
      }
    }
  } catch {
    // Unreadable canvases fall through as empty.
  }
  canvasInkCache.set(canvas, info);
  return info;
}

const degenerateBackdropCache = new WeakMap<HTMLCanvasElement, boolean>();

/**
 * Some stock level archives carry a degenerate `back.spr` (for example the
 * Candy archive is a solid opaque black 640x160 rectangle). Drawing it as a
 * backdrop shows a black bar across the sky, so treat blank sheets and solid
 * black sheets as corrupt and omit them.
 */
function isDegenerateBackdrop(sheet: HTMLCanvasElement): boolean {
  const cached = degenerateBackdropCache.get(sheet);
  if (cached !== undefined) return cached;
  let degenerate = false;
  try {
    const context = sheet.getContext('2d');
    if (context && sheet.width > 0 && sheet.height > 0) {
      const data = context.getImageData(0, 0, sheet.width, sheet.height).data;
      let sawOpaque = false;
      let allOpaqueBlack = true;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        sawOpaque = true;
        if (data[i] !== 0 || data[i + 1] !== 0 || data[i + 2] !== 0) {
          allOpaqueBlack = false;
          break;
        }
      }
      degenerate = !sawOpaque || allOpaqueBlack;
    }
  } catch {
    degenerate = false;
  }
  degenerateBackdropCache.set(sheet, degenerate);
  return degenerate;
}

/**
 * Built-in themes have no `back.spr`, so they use a 160 px low-poly silhouette
 * in the same rear background pass: centered 124 px above the waterline, which
 * puts its bottom 44 px above the water like stock WA backdrops. It is drawn
 * before the rear water band and wave rows so the water stays in front.
 */
function paintBuiltInBackdrop(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  viewLeft: number,
  viewRight: number,
): void {
  const bottom = WATER_Y - (WA_BACKDROP_CENTER_ABOVE_WATER - BUILTIN_BACKDROP_HEIGHT / 2);
  const left = Math.min(-1600, viewLeft - 512);
  const right = Math.max(2800, viewRight + 512);
  // Heights above the silhouette baseline, scaled from the original 220 px
  // ridge to a stock 160 px backdrop.
  const ridge: [number, number][] = [
    [-400, 114],
    [120, 132],
    [310, 89],
    [540, 160],
    [750, 97],
    [980, 145],
    [1480, 95],
  ];
  ctx.save();
  ctx.fillStyle = theme.isNight ? 'rgba(19, 39, 71, 0.72)' : 'rgba(125, 211, 252, 0.38)';
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  for (const [x, height] of ridge) {
    ctx.lineTo(x, bottom - height);
  }
  ctx.lineTo(right, bottom);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws the rear level art into the world. WA has two distinct layers here:
 * the static `_back.spr` / `back.spr` base, then when the level goes above
 * water the animated `back2.spr` layer. Both center at `waterline - 124`
 * like WA `BackgroundSurface::tile`, so a 160 px backdrop sits 44 px above
 * the water. Built-in themes without a level backdrop draw their low-poly
 * ridge in this same pass.
 */
function paintThemeBackdrop(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
  viewLeft: number,
  viewRight: number,
): void {
  const backdropY = WATER_Y - WA_BACKDROP_CENTER_ABOVE_WATER;
  const hasBackdrop = !!(
    theme.backdropSheet && !isDegenerateBackdrop(theme.backdropSheet)
  );
  const hasBack2 = !!(theme.back2Sheet && !isDegenerateBackdrop(theme.back2Sheet));
  if (hasBackdrop) {
    paintTiledLayer(
      ctx,
      {
        sheet: theme.backdropSheet,
        frames: theme.backdropFrames,
        fps: theme.backdropFps,
        flags: theme.backdropFlags,
        cellW: theme.backdropCellW,
        cellH: theme.backdropCellH,
      },
      ambientTick,
      WATER_Y,
      1,
      viewLeft,
      viewRight,
      backdropY,
    );
  }
  if (hasBack2) {
    paintTiledLayer(
      ctx,
      {
        sheet: theme.back2Sheet,
        frames: theme.back2Frames,
        fps: theme.back2Fps,
        flags: theme.back2Flags,
        cellW: theme.back2CellW,
        cellH: theme.back2CellH,
      },
      ambientTick,
      WATER_Y,
      1,
      viewLeft,
      viewRight,
      backdropY,
    );
  }
  if (!hasBackdrop && !hasBack2 && !theme.mapCanvas) {
    paintBuiltInBackdrop(ctx, theme, viewLeft, viewRight);
  }
}

/**
 * Animated foreground layer (`front.spr`) drawn over terrain and props, before
 * the water strip covers its lower edge.
 */
function paintThemeFront(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
  viewLeft: number,
  viewRight: number,
): void {
  paintTiledLayer(
    ctx,
    {
      sheet: theme.frontSheet,
      frames: theme.frontFrames,
      fps: theme.frontFps,
      flags: theme.frontFlags,
      cellW: theme.frontCellW,
      cellH: theme.frontCellH,
    },
    ambientTick,
    WATER_Y,
    1,
    viewLeft,
    viewRight,
  );
}

/**
 * WA `debris.spr` is the ambient background debris animation: many instances
 * fall continuously from top to bottom and loop their frames on their own
 * clock. Explosions can deflect existing particles, but never spawn them.
 * Each instance picks an animation rate between frames/5 and frames*9/20 per
 * the WA terrain guide instead of using the sprite's stored framerate.
 */
function paintThemeDebris(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
  craters: CraterHole[],
  viewLeft: number,
  viewRight: number,
): void {
  const sheet = theme.debrisSheet;
  const frames = theme.debrisFrames;
  if (!sheet || !frames || frames.length === 0) return;
  const frameCount = frames.length;
  const cellW = Math.max(1, theme.debrisCellW ?? frames[0].cellW ?? frames[0].w);
  const cellH = Math.max(1, theme.debrisCellH ?? frames[0].cellH ?? frames[0].h);
  const flags = theme.debrisFlags ?? 1;
  const minFps = frameCount > 1 ? frameCount / 5 : 20;
  const maxFps = frameCount > 1 ? (frameCount * 9) / 20 : 20;
  const tick = Math.max(0, ambientTick);
  const spanW = WORLD_W + cellW * 2;
  const topY = -cellH;
  const travel = WORLD_H + cellH * 2;
  const count = 32;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i < count; i += 1) {
    const speed = 0.45 + hash01(i * 97 + 5) * 0.85;
    const start = hash01(i * 53 + 19) * travel;
    const distance = (start + tick * speed) % travel;
    let px = -cellW + hash01(i * 31 + 7) * spanW;
    let py = topY + distance;
    // Explosions shove particles that pass near the blast, without creating any.
    const centerX = px + cellW / 2;
    const centerY = py + cellH / 2;
    let pushX = 0;
    let pushY = 0;
    for (let c = 0; c < craters.length; c += 1) {
      const hole = craters[c];
      const dx = centerX - hole.x;
      const dy = centerY - hole.y;
      const dist = Math.hypot(dx, dy);
      const reach = Math.max(28, hole.radius * 2.1);
      if (dist >= reach) continue;
      const falloff = 1 - dist / reach;
      const dirX = dist > 0.001 ? dx / dist : (hash01(i * 17 + c) - 0.5) * 2;
      const dirY = dist > 0.001 ? dy / dist : -1;
      const push = falloff * Math.min(reach * 0.45, 64);
      pushX += dirX * push;
      pushY += dirY * push - falloff * 12;
    }
    px += pushX;
    py += pushY;
    if (px < viewLeft - cellW || px > viewRight + cellW) continue;
    const particleFps =
      frameCount > 1
        ? minFps + hash01(i * 73 + 11) * (maxFps - minFps)
        : 20;
    const frameIndex = waSpriteFrameIndex(
      frameCount,
      tick + Math.floor(hash01(i * 41 + 3) * 2000),
      particleFps,
      flags,
    );
    const frame = frames[frameIndex];
    if (!frame || frame.w <= 0 || frame.h <= 0) continue;
    ctx.drawImage(
      sheet,
      frame.x,
      frame.y,
      frame.w,
      frame.h,
      Math.round(px + (frame.left ?? 0)),
      Math.round(py + (frame.top ?? 0)),
      frame.w,
      frame.h,
    );
  }
  ctx.restore();
}

interface MapMaskEntry {
  key: string;
  mask: Uint8Array;
}

const mapMaskCache = new WeakMap<HTMLCanvasElement, MapMaskEntry>();

/** Geometry of a custom PNG image map inside the world, uniform and centred. */
function mapPlacement(map: HTMLCanvasElement): {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
} {
  const fit = Math.min((WORLD_W - 80) / Math.max(1, map.width), (WATER_Y - 30) / Math.max(1, map.height));
  const w = map.width * fit;
  const h = map.height * fit;
  return { x: (WORLD_W - w) / 2, y: WATER_Y - h, w, h, scale: fit };
}

/**
 * Solid mask for a custom PNG image map. WA image maps use black (palette
 * index 0) for empty sky, so every non-transparent texel becomes solid. The
 * map keeps its native parse rate inside the preview world, and the far cliff
 * band below the waterline is completed from the bottom opaque row so the map
 * never leaves an empty strip under its own lowest terrain.
 */
function buildMapMask(map: HTMLCanvasElement): Uint8Array {
  const cached = mapMaskCache.get(map);
  const key = `${map.width}x${map.height}:${assetStamp(map)}`;
  if (cached && cached.key === key) return cached.mask;
  const mask = new Uint8Array(WORLD_W * WORLD_H);
  const ctx = map.getContext('2d');
  if (ctx) {
    const place = mapPlacement(map);
    const data = ctx.getImageData(0, 0, map.width, map.height).data;
    const lastRowByCol = new Int32Array(map.width).fill(-1);
    for (let sy = 0; sy < map.height; sy += 1) {
      for (let sx = 0; sx < map.width; sx += 1) {
        if (data[(sy * map.width + sx) * 4 + 3] <= 16) continue;
        const wx = Math.floor(place.x + sx * place.scale);
        const wy = Math.floor(place.y + sy * place.scale);
        if (wx < 0 || wx >= WORLD_W || wy < 0 || wy >= WORLD_H) continue;
        mask[wy * WORLD_W + wx] = 1;
        if (sy > lastRowByCol[sx]) lastRowByCol[sx] = sy;
      }
    }
    for (let sx = 0; sx < map.width; sx += 1) {
      const sy = lastRowByCol[sx];
      if (sy < 0) continue;
      const wx = Math.floor(place.x + sx * place.scale);
      if (wx < 0 || wx >= WORLD_W) continue;
      const startY = Math.max(0, Math.floor(place.y + sy * place.scale));
      for (let wy = startY; wy < WORLD_H; wy += 1) mask[wy * WORLD_W + wx] = 1;
    }
  }
  mapMaskCache.set(map, { key, mask });
  return mask;
}

interface StaticTerrainEntry {
  key: string;
  canvas: HTMLCanvasElement;
}

const staticTerrainCache = new WeakMap<CanvasRenderingContext2D, StaticTerrainEntry>();
const patternCache = new WeakMap<CanvasRenderingContext2D, WeakMap<HTMLCanvasElement, CanvasPattern | null>>();
const assetStamps = new WeakMap<object, number>();
let nextAssetStamp = 1;

function assetStamp(asset: object | null | undefined): number {
  if (!asset) return 0;
  let stamp = assetStamps.get(asset);
  if (stamp === undefined) {
    stamp = nextAssetStamp;
    nextAssetStamp += 1;
    assetStamps.set(asset, stamp);
  }
  return stamp;
}

function getCachedPattern(ctx: CanvasRenderingContext2D, tile: HTMLCanvasElement): CanvasPattern | null {
  let perCtx = patternCache.get(ctx);
  if (!perCtx) {
    perCtx = new WeakMap<HTMLCanvasElement, CanvasPattern | null>();
    patternCache.set(ctx, perCtx);
  }
  if (perCtx.has(tile)) return perCtx.get(tile) ?? null;
  const pattern = ctx.createPattern(tile, 'repeat');
  perCtx.set(tile, pattern);
  return pattern;
}

function craterSignature(craters: CraterHole[]): string {
  let sig = String(craters.length);
  for (const hole of craters) {
    sig += `|${hole.x},${hole.y},${hole.radius},${hole.shape ?? ''},${hole.dx ?? ''},${hole.dy ?? ''}`;
  }
  return sig;
}

function getStaticTerrain(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  showWall: boolean,
  craters: CraterHole[],
): HTMLCanvasElement {
  const key = [
    WORLD_W,
    WORLD_H,
    theme.id,
    showWall ? 1 : 0,
    assetStamp(theme.mapCanvas),
    assetStamp(theme.grassStrip),
    assetStamp(theme.terrainTile),
    assetStamp(theme.soilTile),
    assetStamp(theme.bridgeLeft),
    assetStamp(theme.bridgeMid),
    assetStamp(theme.bridgeRight),
    theme.props?.length ?? 0,
    craterSignature(craters),
  ].join('|');
  const cached = staticTerrainCache.get(ctx);
  if (cached && cached.key === key) return cached.canvas;
  const canvas = cached?.canvas ?? document.createElement('canvas');
  if (canvas.width !== WORLD_W) canvas.width = WORLD_W;
  if (canvas.height !== WORLD_H) canvas.height = WORLD_H;
  const off = canvas.getContext('2d');
  if (!off) return canvas;
  off.setTransform(1, 0, 0, 1, 0, 0);
  off.clearRect(0, 0, WORLD_W, WORLD_H);
  off.imageSmoothingEnabled = false;
  paintStaticTerrain(off, theme, showWall, craters);
  staticTerrainCache.set(ctx, { key, canvas });
  return canvas;
}

interface GrassPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  metrics: WaGrassMetrics;
}

const grassPixelCache = new WeakMap<HTMLCanvasElement, GrassPixels>();

function getGrassPixels(grass: HTMLCanvasElement): GrassPixels | null {
  const cached = grassPixelCache.get(grass);
  if (cached) return cached;
  const ctx = grass.getContext('2d');
  if (!ctx) return null;
  const w = grass.width;
  const h = grass.height;
  const image = ctx.getImageData(0, 0, w, h);
  const data = image.data;
  const metrics = analyzeWaGrassPixels(w, h, w, new Uint8Array(data.buffer.slice(0)), true);
  const result = { width: w, height: h, data, metrics };
  grassPixelCache.set(grass, result);
  return result;
}

/**
 * WA `ApplyGrassFringe` (0x576A30 over the combined solid mask): for each map
 * column and each solid run, replace up to half the run from the top with the
 * top grass column (0..63) and up to half from the bottom with the root
 * column (64..127). Empty pixels below a top fringe are cleared so blades
 * keep their transparent gaps.
 */
function applyWaGrassFringe(
  pixels: Uint8ClampedArray,
  mask: Uint8Array,
  grass: GrassPixels,
): void {
  const { data: grassData, metrics, width: gw } = grass;
  const gh = grass.height;
  const { topFirst, topLast, bottomFirst, bottomLast } = metrics;
  const width = WORLD_W;
  const height = WORLD_H;
  const copyGrass = (toX: number, toY: number, gx: number, gy: number) => {
    if (gx < 0 || gx >= gw || gy < 0 || gy >= gh) return;
    const s = (gy * gw + gx) * 4;
    const d = (toY * width + toX) * 4;
    pixels[d] = grassData[s];
    pixels[d + 1] = grassData[s + 1];
    pixels[d + 2] = grassData[s + 2];
    pixels[d + 3] = grassData[s + 3];
  };
  const clear = (x: number, y: number) => {
    const d = (y * width + x) * 4;
    pixels[d + 3] = 0;
  };
  for (let x = 0; x < width; x += 1) {
    let y = height - 1;
    while (y > 0) {
      if (mask[y * width + x] === 0) {
        while (y > 0) {
          y -= 1;
          if (mask[y * width + x] !== 0) break;
        }
      }
      const bottom = y;
      let topDone = false;
      if (mask[y * width + x] !== 0) {
        for (;;) {
          if (y <= 0) {
            topDone = true;
            break;
          }
          y -= 1;
          if (mask[y * width + x] === 0) break;
        }
      }
      if (!topDone && y > 0 && gh > 0) {
        const half = Math.floor((bottom - y + 1) / 2);
        for (let i = 0; i < half && i < gh; i += 1) {
          const c = x & 0x3f;
          const dy = y + 1 + i;
          if (dy < 0 || dy >= height) continue;
          if (i < topFirst[c]) {
            clear(x, dy);
          } else if (i < topLast[c]) {
            copyGrass(x, dy, c, metrics.minTop + i);
          }
        }
      }
      if (bottom < height - 1 && gh > 0) {
        const half = Math.floor((bottom - y) / 2);
        let ig = 0;
        let j = gh - 1;
        let e = bottom;
        for (; ig < half && ig < gh; ig += 1, j -= 1, e -= 1) {
          const c = x & 0x3f;
          if (e < 0 || e >= height) continue;
          if (j > bottomLast[c]) {
            clear(x, e);
          } else if (j > bottomFirst[c]) {
            copyGrass(x, e, c + 64, metrics.maxBot - ig);
          }
        }
      }
    }
  }
}

function fillTiledMask(
  ctx: CanvasRenderingContext2D,
  tile: HTMLCanvasElement,
  mask: Uint8Array,
): void {
  const img = ctx.getImageData(0, 0, WORLD_W, WORLD_H);
  const tex = tile.getContext('2d')?.getImageData(0, 0, tile.width, tile.height);
  if (!tex) return;
  const out = img.data;
  const tw = tile.width;
  const th = tile.height;
  const td = tex.data;
  for (let y = 0; y < WORLD_H; y += 1) {
    for (let x = 0; x < WORLD_W; x += 1) {
      if (mask[y * WORLD_W + x] === 0) continue;
      const s = ((y % th) * tw + (x % tw)) * 4;
      const d = (y * WORLD_W + x) * 4;
      out[d] = td[s];
      out[d + 1] = td[s + 1];
      out[d + 2] = td[s + 2];
      out[d + 3] = td[s + 3];
    }
  }
  ctx.putImageData(img, 0, 0);
}

function fillMask(ctx: CanvasRenderingContext2D, mask: Uint8Array, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  const img = ctx.getImageData(0, 0, WORLD_W, WORLD_H);
  const out = img.data;
  const parsed = /^#([0-9a-f]{6})$/i.exec(color);
  const r = parsed ? parseInt(parsed[1].slice(0, 2), 16) : 120;
  const g = parsed ? parseInt(parsed[1].slice(2, 4), 16) : 113;
  const b = parsed ? parseInt(parsed[1].slice(4, 6), 16) : 108;
  for (let y = 0; y < WORLD_H; y += 1) {
    for (let x = 0; x < WORLD_W; x += 1) {
      if (mask[y * WORLD_W + x] === 0) continue;
      const d = (y * WORLD_W + x) * 4;
      out[d] = r;
      out[d + 1] = g;
      out[d + 2] = b;
      out[d + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.restore();
}

interface PropPlacement {
  prop: StagePropAsset;
  x: number;
  y: number;
}

function propLocation(prop: StagePropAsset): number {
  return prop.inf?.[5] ?? 3;
}

function propInFront(prop: StagePropAsset): boolean {
  return (prop.inf?.[1] ?? 0) !== 0;
}

function propWeight(prop: StagePropAsset): number {
  const w = prop.inf?.[0] ?? 5;
  return w > 0 ? w : 1;
}

function pickProp(
  props: StagePropAsset[],
  location: number,
  seed: number,
  exclude: Set<StagePropAsset>,
): StagePropAsset | null {
  const candidates = props.filter((p) => propLocation(p) === location && !exclude.has(p));
  if (candidates.length === 0) return null;
  let total = 0;
  for (const p of candidates) total += propWeight(p);
  let r = hash01(seed) * total;
  for (const p of candidates) {
    r -= propWeight(p);
    if (r <= 0) return p;
  }
  return candidates[candidates.length - 1];
}

interface PropOpaqueBounds {
  top: number;
  bottom: number;
}

const propBoundsCache = new WeakMap<HTMLCanvasElement, PropOpaqueBounds>();

/** Finds the first and last rows with visible pixels in an object image. */
function propOpaqueBounds(canvas: HTMLCanvasElement): PropOpaqueBounds {
  const cached = propBoundsCache.get(canvas);
  if (cached) return cached;
  let top = 0;
  let bottom = Math.max(0, canvas.height - 1);
  try {
    const ctx = canvas.getContext('2d');
    if (ctx && canvas.width > 0 && canvas.height > 0) {
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let first = -1;
      let last = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        const row = y * canvas.width * 4;
        let opaque = false;
        for (let x = 0; x < canvas.width; x += 1) {
          if (data[row + x * 4 + 3] > 16) {
            opaque = true;
            break;
          }
        }
        if (opaque) {
          if (first < 0) first = y;
          last = y;
        }
      }
      if (first >= 0) {
        top = first;
        bottom = last;
      }
    }
  } catch {
    // Fall back to the full canvas rect when pixel readback is unavailable.
  }
  const bounds = { top, bottom };
  propBoundsCache.set(canvas, bounds);
  return bounds;
}

/**
 * Draws a floor object tucked slightly into the ground line, matching WA's
 * `fit_mask` solid band (`max((cellsW + cellsH) / 16, 1) * 8` px) and the
 * website Jungle scene so floor props root into the grass instead of sitting
 * on top of it.
 */
function floorPropY(canvas: HTMLCanvasElement): number {
  const bounds = propOpaqueBounds(canvas);
  const artHeight = Math.max(1, bounds.bottom - bounds.top + 1);
  const cellsW = Math.ceil(canvas.width / 8);
  const cellsH = Math.ceil(canvas.height / 8);
  const solidBandPx = Math.max(1, Math.floor((cellsW + cellsH) / 16)) * 8;
  const sink = Math.min(Math.round(artHeight * 0.24), Math.max(12, solidBandPx + 4));
  return GROUND_Y + sink - (bounds.bottom + 1);
}

/** Keeps a grounded side object tucked slightly into the ground by its art. */
function sidePropGroundY(canvas: HTMLCanvasElement): number {
  const bounds = propOpaqueBounds(canvas);
  const artHeight = Math.max(1, bounds.bottom - bounds.top + 1);
  return GROUND_Y + artHeight * 0.22 - (bounds.bottom + 1);
}

/**
 * Picks a compact floor prop (<= 120px opaque height and <= 160px wide, matching
 * the website's Jungle floor pool) so oversized 220px+ scenery props don't tower
 * over the worms on the 1280x640 preview stage. Falls back to the smallest
 * available floor props if a theme has no compact ones.
 */
function pickFloorProp(
  props: StagePropAsset[],
  seed: number,
  exclude: Set<StagePropAsset>,
): StagePropAsset | null {
  const allFloor = props.filter((p) => propLocation(p) === 3 && !exclude.has(p));
  if (allFloor.length === 0) return null;
  const compact = allFloor.filter((p) => {
    const b = propOpaqueBounds(p.canvas);
    const artH = Math.max(1, b.bottom - b.top + 1);
    return artH <= 120 && p.canvas.width <= 160;
  });
  const pool =
    compact.length > 0
      ? compact
      : [...allFloor].sort(
          (a, b) => a.canvas.width * a.canvas.height - b.canvas.width * b.canvas.height,
        ).slice(0, Math.min(4, allFloor.length));
  let total = 0;
  for (const p of pool) total += propWeight(p);
  let r = hash01(seed) * total;
  for (const p of pool) {
    r -= propWeight(p);
    if (r <= 0) return p;
  }
  return pool[pool.length - 1];
}

/**
 * Deterministic display placement for WA theme objects at native 1:1 pixel
 * scale (matching WA landgen and the website). Floor props are kept sparse,
 * filtered to compact art (<= 120px tall), sunk into the grass fringe, and
 * placed in open gaps away from the shooter and target worms with non-overlap
 * guards. Ceiling objects hang from the top/ceiling cavity, and side objects
 * hug the left and right edges.
 */
function buildPropPlacements(theme: StageTheme, showWall: boolean): PropPlacement[] {
  const props = theme.props;
  if (!props || props.length === 0) return [];
  const out: PropPlacement[] = [];
  const used = new Set<StagePropAsset>();
  const hasLocation = (loc: number) => props.some((p) => propLocation(p) === loc);
  const add = (prop: StagePropAsset | null, x: number, y: number) => {
    if (!prop) return;
    out.push({ prop, x: Math.round(x), y: Math.round(y) });
    used.add(prop);
  };

  // Floor objects: sparse, compact, non-overlapping props in open gaps away
  // from the shooter (x=248), Target #1 (306), Ledge (560..708), and Target #3 (842).
  if (hasLocation(3)) {
    const anchors = showWall ? [86, 446, 956] : [86, 446, 956, 1164];
    const maxRight = showWall ? WALL_X - 8 : WORLD_W - 16;
    let lastRight = -9999;
    for (let i = 0; i < anchors.length; i += 1) {
      const seedBase = 0x1000 + i * 97 + Math.round(hash01(i * 41 + 3) * 1000);
      const prop = pickFloorProp(props, seedBase, used);
      if (!prop) break;
      const w = prop.canvas.width;
      let x = anchors[i] - w / 2;
      if (x < 16) x = 16;
      if (x + w > maxRight) x = maxRight - w;
      if (x < lastRight + 32) continue;
      add(prop, x, floorPropY(prop.canvas));
      lastRight = x + w;
    }
  }

  // Ceiling / roof objects hang downward from the top edge.
  if (hasLocation(2)) {
    const anchors = [118, 356, 592, 816, 1040, 1188];
    for (let i = 0; i < anchors.length; i += 1) {
      const seedBase = 0x2000 + i * 131 + 17;
      const prop = pickProp(props, 2, seedBase, used);
      if (!prop) break;
      const w = prop.canvas.width;
      add(prop, anchors[i] - w / 2, -8);
    }
  }

  // Side objects hug the edges facing into the arena.
  if (hasLocation(0)) {
    const prop = pickProp(props, 0, 0x3001, used);
    if (prop) {
      add(prop, -prop.canvas.width * 0.36, sidePropGroundY(prop.canvas));
    }
    for (let i = 0; i < 2; i += 1) {
      const extra = pickProp(props, 0, 0x3100 + i * 67, used);
      if (!extra) break;
      add(extra, -extra.canvas.width * 0.45, 160 + i * 220);
    }
  }
  if (hasLocation(1)) {
    const prop = pickProp(props, 1, 0x4001, used);
    if (prop) {
      add(prop, WORLD_W - prop.canvas.width * 0.64, sidePropGroundY(prop.canvas));
    }
    const second = pickProp(props, 1, 0x4101, used);
    if (second) {
      add(second, WORLD_W - second.canvas.width * 0.55, 140);
    }
  }

  return out;
}

function paintPropLayer(
  ctx: CanvasRenderingContext2D,
  placements: PropPlacement[],
  front: boolean,
): void {
  for (const placement of placements) {
    if (propInFront(placement.prop) !== front) continue;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(placement.prop.canvas, placement.x, placement.y);
    ctx.restore();
  }
}

/**
 * Builds the solid terrain mask for the fixed preview geometry plus a
 * deterministic organic ceiling cavity for themes that provide roof/ceiling
 * objects. The playable top stays flat at GROUND_Y so every simulation keeps
 * its existing coordinates.
 */
function buildTerrainMask(
  theme: StageTheme,
  showWall: boolean,
  craters: CraterHole[],
): Uint8Array {
  const mask = new Uint8Array(WORLD_W * WORLD_H);
  const set = (x: number, y: number) => {
    if (x >= 0 && x < WORLD_W && y >= 0 && y < WORLD_H) mask[y * WORLD_W + x] = 1;
  };
  const rect = (x: number, y: number, w: number, h: number) => {
    const x0 = Math.max(0, Math.floor(x));
    const x1 = Math.min(WORLD_W, Math.ceil(x + w));
    const y0 = Math.max(0, Math.floor(y));
    const y1 = Math.min(WORLD_H, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy += 1) {
      const row = yy * WORLD_W;
      for (let xx = x0; xx < x1; xx += 1) mask[row + xx] = 1;
    }
  };

  // Main island below the flat playable ground line.
  const islandBottom = WATER_Y + 32;
  rect(0, GROUND_Y, WORLD_W, islandBottom - GROUND_Y);

  // Elevated ledge for target #2.
  rect(LEDGE.x, LEDGE.y, LEDGE.w, LEDGE.h);

  // Destructible right test wall.
  if (showWall) {
    rect(WALL_X, WALL_TOP_Y, 240, GROUND_Y - WALL_TOP_Y);
  }

  // Organic ceiling cavity when the theme has ceiling/roof objects.
  const hasCeilingObjects = (theme.props ?? []).some((p) => propLocation(p) === 2);
  if (hasCeilingObjects) {
    for (let x = -400; x < WORLD_W + 400; x += 1) {
      // Deterministic rolling ceiling: shallow near the playable middle,
      // hanging lower on the outer flanks like a cave mouth.
      const fx = x / 120;
      const wave =
        Math.sin(fx * 0.9) * 12 +
        Math.sin(fx * 0.37 + 1.7) * 20 +
        Math.sin(fx * 2.1 + 0.3) * 5;
      const edge = Math.max(0, Math.abs(x - 640) - 380) * 0.085;
      const ceilY = Math.round(58 + wave + edge);
      const y0 = Math.max(0, ceilY);
      for (let y = 0; y < y0; y += 1) set(x, y);
    }
  }

  for (const hole of craters) {
    const r = Math.max(6, hole.radius);
    const cx = Math.round(hole.x);
    const cy = Math.round(hole.y);
    if (hole.shape === 'torch' && hole.dx !== undefined && hole.dy !== undefined) {
      const len = Math.hypot(hole.dx, hole.dy) || 1;
      const steps = Math.ceil(len * r * 1.4);
      for (let i = 0; i <= steps; i += 1) {
        const px = Math.round(cx + hole.dx * (i / len));
        const py = Math.round(cy + hole.dy * (i / len));
        const rr = Math.max(4, r * 0.42);
        for (let dy = -rr; dy <= rr; dy += 1) {
          for (let dx = -rr; dx <= rr; dx += 1) {
            if (dx * dx + dy * dy <= rr * rr) {
              const qx = px + dx;
              const qy = py + dy;
              if (qx >= 0 && qx < WORLD_W && qy >= 0 && qy < WORLD_H) {
                mask[qy * WORLD_W + qx] = 0;
              }
            }
          }
        }
      }
      continue;
    }
    const rx = hole.shape === 'drill' ? Math.max(6, r * 0.72) : r;
    const ry = hole.shape === 'drill' ? Math.max(12, r * 1.45) : r;
    const oy = hole.shape === 'drill' ? 8 : 0;
    for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy += 1) {
      for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx += 1) {
        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) {
          const qx = cx + dx;
          const qy = cy + oy + dy;
          if (qx >= 0 && qx < WORLD_W && qy >= 0 && qy < WORLD_H) {
            mask[qy * WORLD_W + qx] = 0;
          }
        }
      }
    }
  }
  return mask;
}

function paintStaticTerrain(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  showWall: boolean,
  craters: CraterHole[],
): void {
  if (theme.mapCanvas) {
    paintMapTerrain(ctx, theme, showWall, craters);
    return;
  }

  const mask = buildTerrainMask(theme, showWall, craters);
  const placements = buildPropPlacements(theme, showWall);

  // Back props (in_front = 0) are drawn before terrain. Terrain texture
  // overwrites their pixels where the terrain is solid, matching WA mode 3.
  paintPropLayer(ctx, placements, false);

  const terrainTile = theme.terrainTile;
  const terrainInk = terrainTile ? inspectThemeCanvas(terrainTile) : null;
  const grassInk = theme.grassStrip ? inspectThemeCanvas(theme.grassStrip) : null;
  const fallbackTerrainColor =
    theme.terrainColor ?? grassInk?.swatchColor ?? '#162844';
  const fallbackCrustColor =
    theme.terrainCrustColor ?? grassInk?.swatchColor ?? '#38bdf8';

  if (terrainTile && terrainInk?.hasAny) {
    fillTiledMask(ctx, terrainTile, mask);
  } else {
    fillMask(ctx, mask, fallbackTerrainColor);
    // Low-poly facets on built-in ground
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = theme.isNight ? 'rgba(56, 189, 248, 0.05)' : 'rgba(0, 0, 0, 0.06)';
    for (let fx = 0; fx < WORLD_W; fx += 96) {
      ctx.beginPath();
      ctx.moveTo(fx, GROUND_Y);
      ctx.lineTo(fx + 48, GROUND_Y + 56);
      ctx.lineTo(fx + 96, GROUND_Y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Bridge piece for the playable ledge when the theme supplies WA bridges.
  if (theme.bridgeMid) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const midW = theme.bridgeMid.width;
    const midH = theme.bridgeMid.height;
    const startX = LEDGE.x + (theme.bridgeLeft ? 18 : 0);
    const endX = LEDGE.x + LEDGE.w - (theme.bridgeRight ? 18 : 0);
    for (let bx = startX; bx < endX; bx += midW) {
      const w = Math.min(midW, endX - bx);
      ctx.drawImage(theme.bridgeMid, 0, 0, w, midH, bx, LEDGE.y, w, midH);
    }
    if (theme.bridgeLeft) {
      ctx.drawImage(theme.bridgeLeft, LEDGE.x - 10, LEDGE.y - 4);
    }
    if (theme.bridgeRight) {
      ctx.drawImage(
        theme.bridgeRight,
        LEDGE.x + LEDGE.w - theme.bridgeRight.width + 10,
        LEDGE.y - 4,
      );
    }
    ctx.restore();
  }

  // WA grass fringe over the combined solid mask.
  if (theme.grassStrip && grassInk?.hasFringe) {
    const grassPixels = getGrassPixels(theme.grassStrip);
    if (grassPixels) {
      const img = ctx.getImageData(0, 0, WORLD_W, WORLD_H);
      applyWaGrassFringe(img.data, mask, grassPixels);
      ctx.putImageData(img, 0, 0);
    } else {
      const sliced = sliceWaGrassCanvas(theme.grassStrip);
      drawSimpleGrassTop(ctx, sliced, GROUND_Y);
    }
  } else {
    // Flat crust line for built-in themes / themes without grass art.
    ctx.fillStyle = fallbackCrustColor;
    ctx.fillRect(0, GROUND_Y, WORLD_W, 4);
    ctx.fillRect(LEDGE.x, LEDGE.y, LEDGE.w, 3);
    if (showWall) {
      ctx.fillRect(WALL_X, WALL_TOP_Y, 240, 3);
      ctx.fillRect(WALL_X, WALL_TOP_Y, 4, GROUND_Y - WALL_TOP_Y);
    }
  }

  // Front props (in_front = 1) are drawn over terrain.
  paintPropLayer(ctx, placements, true);
}

/**
 * Renders a custom WA PNG image map as terrain. The map texture is drawn at
 * its authored aspect inside the world at native source resolution, so the
 * curves round-trip. The map's own solid texels win across the playfield; the
 * fixed wall and the far cliff below the waterline are filled from the theme
 * tile or color so the preview floor never breaks apart.
 */
function paintMapTerrain(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  showWall: boolean,
  craters: CraterHole[],
): void {
  const map = theme.mapCanvas;
  if (!map || map.width <= 0 || map.height <= 0) return;
  const place = mapPlacement(map);
  const mapMask = buildMapMask(map);

  // Map texels form the visible terrain; craters cut them out on top.
  const mask = new Uint8Array(mapMask);
  for (const hole of craters) {
    const r = Math.max(6, hole.radius);
    const cx = Math.round(hole.x);
    const cy = Math.round(hole.y);
    if (hole.shape === 'torch' && hole.dx !== undefined && hole.dy !== undefined) {
      const rr = Math.max(4, r * 0.42);
      const len = Math.hypot(hole.dx, hole.dy) || 1;
      const steps = Math.ceil(len * 1.4);
      for (let i = 0; i <= steps; i += 1) {
        const px = Math.round(cx + hole.dx * (i / len));
        const py = Math.round(cy + hole.dy * (i / len));
        for (let dy = -rr; dy <= rr; dy += 1) {
          for (let dx = -rr; dx <= rr; dx += 1) {
            if (dx * dx + dy * dy <= rr * rr) {
              const qx = px + dx;
              const qy = py + dy;
              if (qx >= 0 && qx < WORLD_W && qy >= 0 && qy < WORLD_H) mask[qy * WORLD_W + qx] = 0;
            }
          }
        }
      }
      continue;
    }
    const rx = hole.shape === 'drill' ? Math.max(6, r * 0.72) : r;
    const ry = hole.shape === 'drill' ? Math.max(12, r * 1.45) : r;
    const oy = hole.shape === 'drill' ? 8 : 0;
    for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy += 1) {
      for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx += 1) {
        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) {
          const qx = Math.round(cx + dx);
          const qy = Math.round(cy + oy + dy);
          if (qx >= 0 && qx < WORLD_W && qy >= 0 && qy < WORLD_H) mask[qy * WORLD_W + qx] = 0;
        }
      }
    }
  }
  // The far cliff and the fixed test wall stay solid below the authored map's
  // visible area.
  const extra = buildTerrainMask(theme, showWall, craters);
  for (let i = 0; i < mask.length; i += 1) {
    if (extra[i] && mask[i] === 0) {
      const y = Math.floor(i / WORLD_W);
      if (y >= Math.floor(WATER_Y)) mask[i] = 1;
    }
  }

  const placements = buildPropPlacements(theme, showWall);
  paintPropLayer(ctx, placements, false);

  // Map texture rendered to its own layer so clearing non-solid texels never
  // touches back props drawn underneath.
  const mapLayer = document.createElement('canvas');
  mapLayer.width = WORLD_W;
  mapLayer.height = WORLD_H;
  const mapCtx = mapLayer.getContext('2d');
  if (mapCtx) {
    mapCtx.imageSmoothingEnabled = false;
    const dstX = place.x;
    const dstW = place.w;
    const dstY = place.y;
    const dstH = place.h;
    mapCtx.beginPath();
    mapCtx.rect(dstX, 0, dstW, Math.max(0, Math.floor(WATER_Y) - dstY));
    mapCtx.clip();
    mapCtx.drawImage(map, dstX, dstY, dstW, dstH);
    mapCtx.setTransform(1, 0, 0, 1, 0, 0);
    const img = mapCtx.getImageData(0, 0, WORLD_W, WORLD_H);
    const out = img.data;
    for (let i = 0; i < mask.length; i += 1) {
      if (mask[i] === 0) out[i * 4 + 3] = 0;
    }
    mapCtx.putImageData(img, 0, 0);
    ctx.drawImage(mapLayer, 0, 0);
  }

  // If the map does not fill the fixed floor beneath the waterline, paint the
  // theme tile/color into the remaining solid rows with the exact mask.
  const fallbackMask = new Uint8Array(mask);
  for (let y = Math.floor(WATER_Y); y < WORLD_H; y += 1) {
    for (let x = 0; x < WORLD_W; x += 1) {
      const idx = y * WORLD_W + x;
      if (mapMask[idx]) fallbackMask[idx] = 0;
    }
  }
  const mapTerrainTile = theme.terrainTile;
  const mapTerrainInk = mapTerrainTile ? inspectThemeCanvas(mapTerrainTile) : null;
  const mapGrassInk = theme.grassStrip ? inspectThemeCanvas(theme.grassStrip) : null;
  if (mapTerrainTile && mapTerrainInk?.hasAny) {
    fillTiledMask(ctx, mapTerrainTile, fallbackMask);
  } else {
    fillMask(
      ctx,
      fallbackMask,
      theme.terrainColor ?? mapGrassInk?.swatchColor ?? '#081222',
    );
  }

  if (theme.grassStrip && mapGrassInk?.hasFringe) {
    const grassPixels = getGrassPixels(theme.grassStrip);
    if (grassPixels) {
      const img = ctx.getImageData(0, 0, WORLD_W, WORLD_H);
      applyWaGrassFringe(img.data, mask, grassPixels);
      ctx.putImageData(img, 0, 0);
    }
  }
  paintPropLayer(ctx, placements, true);
}

function drawSimpleGrassTop(
  ctx: CanvasRenderingContext2D,
  grass: SlicedWaGrass,
  groundY: number,
): void {
  const tile = grass.top;
  const drawY = Math.round(groundY - grass.topOffset);
  for (let gx = 0; gx < WORLD_W; gx += tile.width) {
    const drawW = Math.min(tile.width, WORLD_W - gx);
    ctx.drawImage(tile, 0, 0, drawW, tile.height, gx, drawY, drawW, tile.height);
  }
}

function hasWaWaterLayer(theme: StageTheme): boolean {
  return !!(theme.waterSheet && theme.waterFrames && theme.waterFrames.length > 0);
}

/** WA `BackgroundSurface::surface_frame`: phase advances with the 50 Hz frame. */
function waWaterFrameIndex(frameCount: number, playback: number, phase: number): number {
  if (frameCount <= 1) return 0;
  const pingPong = (playback & 2) !== 0;
  const span = pingPong ? frameCount * 2 - 1 : frameCount;
  let frame = Math.floor((span * (phase & 0xffff)) / 65536);
  if (frame >= frameCount) frame = span - frame;
  return Math.max(0, Math.min(frameCount - 1, frame));
}

function projectWaterDepth(position: number, center: number, depth: number): number {
  return center + Math.floor(((position - center) * 256) / (256 + depth));
}

function waterFillRange(viewLeft: number, viewRight: number): { left: number; width: number } {
  const left = Math.min(viewLeft, -WORLD_W) - 256;
  const right = Math.max(viewRight, WORLD_W * 2) + 256;
  return { left, width: right - left };
}

interface SeamlessWaterEntry {
  frames: StageSpriteFrame[];
  sheet: HTMLCanvasElement;
}

const seamlessWaterCache = new WeakMap<HTMLCanvasElement, SeamlessWaterEntry>();

/**
 * WA water wave strips tile horizontally, but palette dithering can leave the
 * first and last columns one shade apart, which shows as a 1 px vertical seam
 * at every repeat. Match each frame's last column to its first column once per
 * sheet so the tiled edges are continuous.
 */
function seamlessWaterSheet(theme: StageTheme): HTMLCanvasElement | undefined {
  const sheet = theme.waterSheet;
  const frames = theme.waterFrames;
  if (!sheet || !frames || frames.length === 0) return sheet;
  const cached = seamlessWaterCache.get(sheet);
  if (cached && cached.frames === frames) return cached.sheet;
  try {
    const ctx = sheet.getContext('2d');
    if (!ctx) return sheet;
    const frameImages: { frame: StageSpriteFrame; image: ImageData }[] = [];
    let differs = false;
    for (const frame of frames) {
      if (frame.w <= 1 || frame.h <= 0) continue;
      const image = ctx.getImageData(frame.x, frame.y, frame.w, frame.h);
      const data = image.data;
      for (let y = 0; y < frame.h && !differs; y += 1) {
        const row = y * frame.w * 4;
        const first = row;
        const last = row + (frame.w - 1) * 4;
        if (
          data[first] !== data[last] ||
          data[first + 1] !== data[last + 1] ||
          data[first + 2] !== data[last + 2] ||
          data[first + 3] !== data[last + 3]
        ) {
          differs = true;
        }
      }
      frameImages.push({ frame, image });
    }
    if (!differs) {
      seamlessWaterCache.set(sheet, { frames, sheet });
      return sheet;
    }
    const seamless = document.createElement('canvas');
    seamless.width = sheet.width;
    seamless.height = sheet.height;
    const out = seamless.getContext('2d');
    if (!out) return sheet;
    out.drawImage(sheet, 0, 0);
    for (const { frame, image } of frameImages) {
      const data = image.data;
      for (let y = 0; y < frame.h; y += 1) {
        const row = y * frame.w * 4;
        const first = row;
        const last = row + (frame.w - 1) * 4;
        data[last] = data[first];
        data[last + 1] = data[first + 1];
        data[last + 2] = data[first + 2];
        data[last + 3] = data[first + 3];
      }
      out.putImageData(image, frame.x, frame.y);
    }
    seamlessWaterCache.set(sheet, { frames, sheet: seamless });
    return seamless;
  } catch {
    return sheet;
  }
}

/**
 * Draws one WA water wave strip row. Rows above the surface sit behind the
 * terrain (`2`, `1`) and rows at or below it sit in front of everything
 * (`0`, `-1`, `-2`), matching `terrain.rs`'s `water_wave_rows`.
 */
function paintWaterWaveRow(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
  camCx: number,
  camZoom: number,
  row: number,
  viewLeft: number,
  viewRight: number,
): void {
  const sheet = seamlessWaterSheet(theme);
  const frames = theme.waterFrames;
  if (!sheet || !frames || frames.length === 0) return;
  // WA phase: frame * 0x7ae plus a different row offset per wave strip.
  const phase = (Math.floor(Math.max(0, ambientTick)) * 0x7ae + row * 0x3333) & 0xffff;
  const frameIndex = waWaterFrameIndex(frames.length, theme.waterFlags ?? 0, phase);
  const frame = frames[frameIndex];
  if (!frame || frame.w <= 0 || frame.h <= 0) return;
  const cellW = Math.max(1, theme.waterCellW ?? frame.cellW ?? frame.w);
  const cellH = Math.max(1, theme.waterCellH ?? frame.cellH ?? frame.h);
  const depth = 20 * row - 10;
  const anchorX =
    projectWaterDepth(WORLD_W / 2, camCx, depth) + (frame.left ?? 0) - cellW / 2;
  const top = WATER_Y - 20 * row - 4 + (frame.top ?? 0) - cellH / 2;
  const period = Math.max(1, frame.w);
  const startTile = Math.floor((viewLeft - period - anchorX) / period);
  const endTile = Math.ceil((viewRight + period - anchorX) / period);
  // Adjacent wave tiles can leave a sub-pixel seam once the camera zoom is
  // applied. Bleed the edge column into the next tile; the following tile
  // paints over the overlap except in that fractional gap.
  const seamOverlap = 2 / Math.max(0.01, camZoom);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (let tile = startTile; tile <= endTile; tile += 1) {
    const tileX = anchorX + tile * period;
    ctx.drawImage(
      sheet,
      frame.x,
      frame.y,
      frame.w,
      frame.h,
      tileX,
      top,
      frame.w,
      frame.h,
    );
    ctx.drawImage(
      sheet,
      frame.x + frame.w - 1,
      frame.y,
      1,
      frame.h,
      tileX + frame.w - 1,
      top,
      1 + seamOverlap * 2,
      frame.h,
    );
  }
  ctx.restore();
}

function paintThemeRearWater(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
  camCx: number,
  camZoom: number,
  viewLeft: number,
  viewRight: number,
): void {
  if (!hasWaWaterLayer(theme)) return;
  const range = waterFillRange(viewLeft, viewRight);
  ctx.save();
  ctx.fillStyle = theme.waterColor;
  ctx.fillRect(range.left, WATER_Y - 44, range.width, 44);
  ctx.restore();
  for (const row of [2, 1]) {
    paintWaterWaveRow(ctx, theme, ambientTick, camCx, camZoom, row, viewLeft, viewRight);
  }
}

/** WA `SpriteAnimation::select` with truncating frame rounding. */
function waBubbleFrameIndex(frameCount: number, flags: number, phase: number): number {
  if (frameCount <= 1) return 0;
  let p = (flags & 1) !== 0 ? phase & 0xffff : Math.max(0, Math.min(0xffff, phase));
  if ((flags & 2) !== 0) p = Math.min(2 * p, 131070 - 2 * p);
  const frame = Math.floor((frameCount * p) / 65536);
  return frame === frameCount ? 0 : Math.max(0, Math.min(frameCount - 1, frame));
}

function advanceLcg(state: number): number {
  return (Math.imul(state, 1664525) + 1013904223) >>> 0;
}

/** Advances the WA particle LCG by `steps` without mutating intermediate states. */
function lcgAhead(state: number, steps: number): number {
  let current = state >>> 0;
  let mul = 1664525;
  let add = 1013904223;
  let n = steps;
  while (n > 0) {
    if (n % 2 === 1) current = (Math.imul(current, mul) + add) >>> 0;
    add = Math.imul(add, (mul + 1) >>> 0) >>> 0;
    mul = Math.imul(mul, mul) >>> 0;
    n = Math.floor(n / 2);
  }
  return current;
}

/**
 * WA `bubble_motion`: integrates the bubble's buoyant drift for `age` ticks.
 * Positions are 16.16 fixed point, matching the game's LCG particle model.
 */
function bubbleMotion(random: number, size: number, age: number): [number, number] {
  const lift = Math.floor((((size + 1) * 0x9999 + 0x6667) * 0x4ccc) / 65536);
  const damp = (value: number) => Math.floor((value * 0xcccc) / 65536);
  let x = 0;
  let y = 0;
  let vx = 0;
  let vy = 0;
  let r = random >>> 0;
  for (let i = 0; i < age; i += 1) {
    x += vx;
    y += vy;
    r = advanceLcg(r);
    vx = damp(vx + (r >>> 16) - 0x8000);
    vy = damp(vy - lift + (r & 0xffff) - 0x8000);
  }
  return [Math.floor(x / 65536), Math.floor(y / 65536)];
}

function drawWaterBubble(
  ctx: CanvasRenderingContext2D,
  sprite: NonNullable<StageTheme['waterBubbles']>[number],
  px: number,
  py: number,
  phase: number,
  viewLeft: number,
  viewRight: number,
): void {
  if (!sprite) return;
  const frames = sprite.frames;
  if (frames.length === 0) return;
  const index = waBubbleFrameIndex(frames.length, sprite.flags ?? 0, phase);
  const frame = frames[index];
  if (!frame || frame.w <= 0 || frame.h <= 0) return;
  const cellW = Math.max(1, sprite.cellW ?? frame.cellW ?? frame.w);
  const cellH = Math.max(1, sprite.cellH ?? frame.cellH ?? frame.h);
  const x = px + (frame.left ?? 0) - Math.floor(cellW / 2);
  const y = py + (frame.top ?? 0) - Math.floor(cellH / 2);
  if (x + frame.w < viewLeft || x > viewRight) return;
  ctx.drawImage(sprite.sheet, frame.x, frame.y, frame.w, frame.h, x, y, frame.w, frame.h);
}

/**
 * Classic WA `UnderwaterBubbles`: deterministic rising bubble particles from
 * `bubble1..3.spr`, spawned in the open-water band below the wave strips.
 */
function paintWaterBubbles(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
  viewLeft: number,
  viewRight: number,
  viewBottom: number,
): void {
  const bubbles = theme.waterBubbles;
  if (!bubbles || bubbles.length === 0 || ambientTick <= 0) return;
  if (viewBottom <= WATER_Y + 40) return;
  // Open-map WA water draws 200 background particles; the foreground pass uses
  // a stride of 3 after each spawn, matching `UnderwaterBubbles::draw`.
  const particles = 200;
  const spawnY = WATER_Y + 200;
  const last = Math.floor((ambientTick - 1) / 8);
  const count = Math.min(96, Math.max(0, Math.floor((spawnY - WATER_Y) / 8) + 4));
  const first = Math.max(0, last - count);
  let random = lcgAhead(0x87654321, 2 * particles + 3 * first);
  ctx.save();
  ctx.beginPath();
  // The front-water band above surface + 40 covers bubbles in the game's
  // FrontWater pass; waves draw over bubbles but below-surface fill stays behind.
  ctx.rect(
    viewLeft - 64,
    WATER_Y + 40,
    viewRight - viewLeft + 128,
    Math.max(0, viewBottom - (WATER_Y + 40) + 64),
  );
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  for (let n = first; n <= last; n += 1) {
    const x = ((random & 0xffff) % (WORLD_W + 512)) - 256;
    const size = (lcgAhead(random, 1) >>> 16) % 3;
    const age = ambientTick - n * 8;
    const sprite = bubbles[size] ?? null;
    if (sprite) {
      const [dx, dy] = bubbleMotion(random, size, age);
      const y = spawnY + dy;
      if (y > WATER_Y) {
        drawWaterBubble(ctx, sprite, x + dx, y, age * 0x189, viewLeft, viewRight);
      }
    }
    random = lcgAhead(random, 3);
  }
  ctx.restore();
}

function paintThemeFrontWater(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
  camCx: number,
  camZoom: number,
  viewLeft: number,
  viewRight: number,
  viewBottom: number,
): void {
  if (!hasWaWaterLayer(theme)) return;
  const range = waterFillRange(viewLeft, viewRight);
  ctx.save();
  ctx.fillStyle = theme.waterColor;
  ctx.fillRect(range.left, WATER_Y - 4, range.width, WORLD_H + 4000);
  ctx.restore();
  paintWaterBubbles(ctx, theme, ambientTick, viewLeft, viewRight, viewBottom);
  for (const row of [0, -1, -2]) {
    paintWaterWaveRow(ctx, theme, ambientTick, camCx, camZoom, row, viewLeft, viewRight);
  }
}

/**
 * Renders the active `StageTheme` sky, parallax props, ground terrain, bridge
 * ledge, test wall, destructible craters, and water surface.
 */
export function renderStageBackdrop(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  opts: {
    showWall: boolean;
    ambientTick: number;
    craters: CraterHole[];
    cam: { cx: number; cy: number; zoom: number };
    viewW?: number;
    viewH?: number;
  },
): void {
  const { showWall, ambientTick, craters, cam } = opts;
  const vw = Math.max(1, opts.viewW ?? WORLD_W);
  const vh = Math.max(1, opts.viewH ?? WORLD_H);

  // 1. Sky fill across full CSS viewport (screen space behind camera transform, zero letterboxing)
  paintThemeSky(ctx, theme, vw, vh);

  // Sol Cosmos pixel starfield & solar eclipse silhouette
  if (theme.isNight) {
    ctx.save();
    for (let i = 0; i < 64; i += 1) {
      const sx = Math.floor(hash01(i * 19 + 3) * vw);
      const sy = Math.floor(hash01(i * 37 + 11) * (vh * 0.68));
      const twinkle = 0.45 + 0.55 * Math.sin(ambientTick * 0.05 + i * 1.3);
      ctx.globalAlpha = twinkle * 0.85;
      const color = i % 7 === 0 ? '#a855f7' : i % 3 === 0 ? '#7dd3fc' : '#f8fafc';
      ctx.fillStyle = color;
      if (i % 11 === 0) {
        // Cross pixel star matching wormbench-sol-icon.png
        ctx.fillRect(sx - 2, sy, 5, 1);
        ctx.fillRect(sx, sy - 2, 1, 5);
      } else {
        ctx.fillRect(sx, sy, 2, 2);
      }
    }
    // Distant crescent Sol emblem low on the horizon
    const sunX = Math.round(vw * 0.75);
    const sunY = Math.round(vh * 0.28);
    ctx.globalAlpha = 0.22;
    const glow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 84);
    glow.addColorStop(0, '#fde047');
    glow.addColorStop(0.45, '#f59e0b');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 84, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.34;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = theme.skyMid ?? '#0d1e36';
    ctx.beginPath();
    ctx.arc(sunX + 9, sunY - 2, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Begin WORLD CAMERA TRANSFORM centered on live canvas viewport
  ctx.save();
  ctx.translate(Math.round(vw / 2), Math.round(vh / 2));
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.cx, -cam.cy);

  const halfViewW = vw / 2 / Math.max(0.01, cam.zoom);
  const halfViewH = vh / 2 / Math.max(0.01, cam.zoom);
  const viewLeft = cam.cx - halfViewW;
  const viewRight = cam.cx + halfViewW;
  const viewBottom = cam.cy + halfViewH;

  paintThemeBackdrop(ctx, theme, ambientTick, viewLeft, viewRight);
  paintThemeRearWater(ctx, theme, ambientTick, cam.cx, cam.zoom, viewLeft, viewRight);
  paintThemeDebris(ctx, theme, ambientTick, craters, viewLeft, viewRight);
  ctx.drawImage(getStaticTerrain(ctx, theme, showWall, craters), 0, 0);
  paintThemeFront(ctx, theme, ambientTick, viewLeft, viewRight);

  if (hasWaWaterLayer(theme)) {
    paintThemeFrontWater(ctx, theme, ambientTick, cam.cx, cam.zoom, viewLeft, viewRight, viewBottom);
  } else {
    // Fallback water strip for built-in themes, PNG maps and old saved themes.
    ctx.save();
    ctx.fillStyle = theme.waterColor;
    ctx.globalAlpha = 0.86;
    ctx.fillRect(-2000, WATER_Y, WORLD_W + 4000, 2000);
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = theme.isNight ? '#38bdf8' : '#e0f2fe';
    ctx.lineWidth = 1.8 / cam.zoom;
    ctx.beginPath();
    for (let wx = -1600; wx <= WORLD_W + 1600; wx += 18) {
      const wy = WATER_Y + Math.sin(wx * 0.04 + ambientTick * 0.09) * 2.2;
      if (wx === -1600) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}
