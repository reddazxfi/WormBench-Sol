import { sliceWaGrassCanvas, type SlicedWaGrass } from '../../utils/waAssets/sliceGrass';
import {
  GROUND_Y,
  LEDGE,
  WALL_TOP_Y,
  WALL_X,
  WATER_Y,
  WORLD_H,
  WORLD_W,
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

function paintTiledLayer(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLCanvasElement | undefined,
  frames: StageTheme['backdropFrames'],
  ambientTick: number,
  fps: number | undefined,
  bottomY: number,
  alpha: number,
): void {
  if (!sheet || !frames || frames.length === 0) return;
  const delay = Math.max(1, fps ?? 6);
  const frameIndex = frames.length > 1 ? Math.floor(ambientTick / delay) % frames.length : 0;
  const frame = frames[frameIndex];
  const scale = frame.w >= 900 ? 1 : 2;
  const dw = frame.w * scale;
  const dh = frame.h * scale;
  if (dw <= 0 || dh <= 0) return;
  const top = bottomY - dh;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = alpha;
  for (let x = -2000; x < WORLD_W + 2000; x += dw) {
    ctx.drawImage(sheet, frame.x, frame.y, frame.w, frame.h, x, top, dw, dh);
  }
  ctx.restore();
}

/**
 * Draws the rear level art into the world: `_back.spr` or `back.spr` first,
 * then the animated `back2.spr` layer. Both sit on the waterline like the
 * game does.
 */
function paintThemeBackdrop(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
): void {
  paintTiledLayer(ctx, theme.backdropSheet, theme.backdropFrames, ambientTick, theme.backdropFps, WATER_Y, 1);
  paintTiledLayer(ctx, theme.back2Sheet, theme.back2Frames, ambientTick, theme.back2Fps, WATER_Y, 1);
}

/**
 * Draws the animated front layer (`front.spr`) over the terrain, before the
 * water strip covers its lower edge.
 */
function paintThemeFront(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
): void {
  paintTiledLayer(ctx, theme.frontSheet, theme.frontFrames, ambientTick, theme.frontFps, WATER_Y, 1);
}

/**
 * Animates the level's dropping particle art (`debris.spr`). The game
 * spawns these behind the terrain, so they drift down over the backdrop and
 * disappear into the water line.
 */
function paintThemeDebris(
  ctx: CanvasRenderingContext2D,
  theme: StageTheme,
  ambientTick: number,
): void {
  const sheet = theme.debrisSheet;
  const frames = theme.debrisFrames;
  if (!sheet || !frames || frames.length === 0) return;
  const count = 20;
  const scale = 2;
  const span = WATER_Y + 160;
  const delay = theme.debrisFps && theme.debrisFps > 0 ? theme.debrisFps : 6;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i < count; i += 1) {
    const speed = 0.45 + hash01(i * 31 + 7) * 0.85;
    const phase = hash01(i * 61 + 5) * span;
    const y = -140 + ((phase + ambientTick * speed) % span);
    const sway = Math.sin(ambientTick * 0.03 + i * 1.7) * 22 + Math.sin(ambientTick * 0.011 + i * 3.1) * 12;
    const baseX = -400 + hash01(i * 97 + 11) * (WORLD_W + 800);
    const frame = frames[(Math.floor(ambientTick / delay) + i * 5) % frames.length];
    ctx.globalAlpha = 0.5 + hash01(i * 17 + 3) * 0.4;
    ctx.drawImage(
      sheet,
      frame.x,
      frame.y,
      frame.w,
      frame.h,
      baseX + sway - (frame.w * scale) / 2,
      y,
      frame.w * scale,
      frame.h * scale,
    );
  }
  ctx.restore();
}
function fillTiled(
  ctx: CanvasRenderingContext2D,
  tile: HTMLCanvasElement,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const pat = getCachedPattern(ctx, tile);
  if (!pat) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = pat;
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function drawGrassTop(
  ctx: CanvasRenderingContext2D,
  grass: SlicedWaGrass,
  x: number,
  y: number,
  w: number,
): void {
  const tile = grass.top;
  const startX = Math.floor(x);
  const endX = Math.ceil(x + w);
  const drawY = Math.round(y - grass.topOffset);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (let gx = startX; gx < endX; gx += tile.width) {
    const drawW = Math.min(tile.width, endX - gx);
    ctx.drawImage(tile, 0, 0, drawW, tile.height, gx, drawY, drawW, tile.height);
  }
  ctx.restore();
}

function drawGrassBottom(
  ctx: CanvasRenderingContext2D,
  grass: SlicedWaGrass,
  x: number,
  bottomY: number,
  w: number,
): void {
  const tile = grass.bottom;
  if (!tile) return;
  const startX = Math.floor(x);
  const endX = Math.ceil(x + w);
  const drawY = Math.round(bottomY - tile.height + grass.bottomTrim);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (let gx = startX; gx < endX; gx += tile.width) {
    const drawW = Math.min(tile.width, endX - gx);
    ctx.drawImage(tile, 0, 0, drawW, tile.height, gx, drawY, drawW, tile.height);
  }
  ctx.restore();
}

function drawGrassSide(
  ctx: CanvasRenderingContext2D,
  grass: SlicedWaGrass,
  x: number,
  y: number,
  h: number,
  mirrorX = false,
): void {
  const side = grass.side;
  if (!side || h <= 0) return;
  const sw = side.width;
  const startY = Math.floor(y);
  const endY = Math.ceil(y + h);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (mirrorX) {
    ctx.translate(x + sw, 0);
    ctx.scale(-1, 1);
    for (let gy = startY; gy < endY; gy += side.height) {
      const drawH = Math.min(side.height, endY - gy);
      ctx.drawImage(side, 0, 0, sw, drawH, 0, gy, sw, drawH);
    }
  } else {
    for (let gy = startY; gy < endY; gy += side.height) {
      const drawH = Math.min(side.height, endY - gy);
      ctx.drawImage(side, 0, 0, sw, drawH, Math.round(x), gy, sw, drawH);
    }
  }
  ctx.restore();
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

function paintStaticTerrain(
 ctx: CanvasRenderingContext2D,
 theme: StageTheme,
 showWall: boolean,
 craters: CraterHole[],
): void {
 // If this is a custom WA PNG image map, render the map canvas directly
  if (theme.mapCanvas) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const mw = theme.mapCanvas.width;
    const mh = theme.mapCanvas.height;
    const fit = Math.min((WORLD_W - 80) / mw, (WATER_Y - 30) / mh);
    const dw = mw * fit;
    const dh = mh * fit;
    ctx.drawImage(theme.mapCanvas, (WORLD_W - dw) / 2, WATER_Y - dh, dw, dh);
    ctx.restore();
    // Low-poly distant silhouettes for built-in themes. WA object art from
    // index.txt has no placement data in the archive, so it is never spread
    // arbitrarily; the real layer art comes from back2.spr and front.spr.
    ctx.save();
    ctx.fillStyle = theme.isNight ? 'rgba(19, 39, 71, 0.72)' : 'rgba(125, 211, 252, 0.38)';
    ctx.beginPath();
    ctx.moveTo(-1600, GROUND_Y + 40);
    ctx.lineTo(-400, 320);
    ctx.lineTo(120, 294);
    ctx.lineTo(310, 354);
    ctx.lineTo(540, 256);
    ctx.lineTo(750, 342);
    ctx.lineTo(980, 276);
    ctx.lineTo(1480, 346);
    ctx.lineTo(2800, GROUND_Y + 40);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Main ground island body
    const slicedGrass = theme.grassStrip ? sliceWaGrassCanvas(theme.grassStrip) : null;
    const islandLeft = 64;
    const islandWidth = 1152;
    const islandHeight = WATER_Y - GROUND_Y + 32;
    if (theme.terrainTile) {
      fillTiled(ctx, theme.terrainTile, islandLeft, GROUND_Y, islandWidth, islandHeight);
    } else {
      ctx.fillStyle = theme.terrainColor ?? '#162844';
      ctx.fillRect(islandLeft, GROUND_Y, islandWidth, islandHeight);
      // Low-poly facets on built-in ground
      ctx.fillStyle = theme.isNight ? 'rgba(56, 189, 248, 0.05)' : 'rgba(0, 0, 0, 0.06)';
      for (let fx = islandLeft; fx < islandLeft + islandWidth; fx += 96) {
        ctx.beginPath();
        ctx.moveTo(fx, GROUND_Y);
        ctx.lineTo(fx + 48, GROUND_Y + 56);
        ctx.lineTo(fx + 96, GROUND_Y);
        ctx.closePath();
        ctx.fill();
      }
    }

    if (slicedGrass) {
      drawGrassSide(ctx, slicedGrass, islandLeft, GROUND_Y, islandHeight, false);
      drawGrassSide(
        ctx,
        slicedGrass,
        islandLeft + islandWidth - (slicedGrass.side?.width ?? 0),
        GROUND_Y,
        islandHeight,
        true,
      );
      drawGrassTop(ctx, slicedGrass, islandLeft, GROUND_Y, islandWidth);
    } else {
      ctx.fillStyle = theme.terrainCrustColor ?? '#38bdf8';
      ctx.fillRect(islandLeft, GROUND_Y, islandWidth, 4);
    }

    // Elevated Bridge / Ledge for Target #2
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
    } else if (theme.terrainTile && slicedGrass) {
      fillTiled(ctx, theme.terrainTile, LEDGE.x, LEDGE.y, LEDGE.w, LEDGE.h);
      drawGrassSide(ctx, slicedGrass, LEDGE.x, LEDGE.y, LEDGE.h, false);
      drawGrassSide(
        ctx,
        slicedGrass,
        LEDGE.x + LEDGE.w - (slicedGrass.side?.width ?? 0),
        LEDGE.y,
        LEDGE.h,
        true,
      );
      drawGrassBottom(ctx, slicedGrass, LEDGE.x, LEDGE.y + LEDGE.h, LEDGE.w);
      drawGrassTop(ctx, slicedGrass, LEDGE.x, LEDGE.y, LEDGE.w);
    } else {
      ctx.fillStyle = theme.isNight ? '#1f375c' : '#57534e';
      ctx.beginPath();
      ctx.roundRect(LEDGE.x, LEDGE.y, LEDGE.w, LEDGE.h, [4, 4, 8, 8]);
      ctx.fill();
      ctx.fillStyle = theme.terrainCrustColor ?? '#38bdf8';
      ctx.fillRect(LEDGE.x + 2, LEDGE.y, LEDGE.w - 4, 3.5);
    }

    // Destructible right test wall
    if (showWall) {
      const wallW = 240;
      const wallH = GROUND_Y - WALL_TOP_Y;
      if (theme.terrainTile) {
        fillTiled(ctx, theme.terrainTile, WALL_X, WALL_TOP_Y, wallW, wallH);
      } else {
        ctx.fillStyle = theme.isNight ? '#1b3154' : '#57534e';
        ctx.fillRect(WALL_X, WALL_TOP_Y, wallW, wallH);
      }
      if (slicedGrass) {
        drawGrassSide(ctx, slicedGrass, WALL_X, WALL_TOP_Y, wallH, false);
        drawGrassTop(ctx, slicedGrass, WALL_X, WALL_TOP_Y, wallW);
      } else {
        ctx.fillStyle = theme.terrainCrustColor ?? '#38bdf8';
        ctx.fillRect(WALL_X, WALL_TOP_Y, 4, wallH);
      }
    }
  }

  // Carved craters (soil texture or darkened pit)
  for (const hole of craters) {
    ctx.save();
    ctx.beginPath();
    if (hole.shape === 'torch' && hole.dx !== undefined && hole.dy !== undefined) {
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(8, hole.radius * 2);
      ctx.strokeStyle = theme.soilColor ?? '#081222';
      ctx.moveTo(hole.x, hole.y);
      ctx.lineTo(hole.x + hole.dx * hole.radius * 1.4, hole.y + hole.dy * hole.radius * 1.4);
      ctx.stroke();
    } else if (hole.shape === 'drill') {
      ctx.ellipse(hole.x, hole.y + 8, Math.max(6, hole.radius * 0.72), Math.max(12, hole.radius * 1.45), 0, 0, Math.PI * 2);
    } else {
      ctx.arc(hole.x, hole.y, Math.max(6, hole.radius), 0, Math.PI * 2);
    }
    if (hole.shape !== 'torch') {
      if (theme.soilTile) {
        ctx.clip();
        fillTiled(
          ctx,
          theme.soilTile,
          hole.x - hole.radius - 8,
          hole.y - hole.radius - 8,
          hole.radius * 2 + 16,
          hole.radius * 2 + 24,
        );
      } else {
        ctx.fillStyle = theme.soilColor ?? '#081222';
        ctx.fill();
      }
    }
    ctx.restore();
  }

 
}
/**
 * Renders the active `StageTheme` sky, parallax props, ground terrain, bridge
 * ledge, test wall, destructible craters, and bottom water strip.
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

  paintThemeBackdrop(ctx, theme, ambientTick);
  paintThemeDebris(ctx, theme, ambientTick);
  ctx.drawImage(getStaticTerrain(ctx, theme, showWall, craters), 0, 0);

 // Water strip at bottom of arena (extends generously below and sideways for tall/zoomed viewports)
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

  ctx.restore();
}
