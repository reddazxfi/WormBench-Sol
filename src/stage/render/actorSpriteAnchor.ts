/**
 * Vertical anchor correction for an actor preview sprite.
 *
 * Mirrors WormBench runtime anchoring:
 * - `origin === 'center'`: both native (`crates/engine/src/actor.rs`) and Lua
 *   draw (`wfws_actor.lua`) draw the cell center at `(a.x, a.y)` with no
 *   opaque-pixel shift.
 * - `origin === 'bottom'` via native draw (`actor.rs`) and Lua draw with
 *   `feet_y`/`cell_h` (`wfws_actor.lua`): reads the strip-wide `feet_platform()`
 *   (`crates/gfx/src/lib.rs`) and aligns row `feet_y` to `a.y` via
 *   `blit_y = y - (feet_y - h / 2)`.
 */
import { resolvePreviewSpriteStrip } from '../../utils/sheetFrames';

export interface ActorSpriteFeetPlatform {
  width: number;
  height: number;
  /** Lowest opaque row across all frames in the strip, 0-based inside a cell. */
  y: number;
  /** Leftmost opaque pixel on each frame's lowest opaque row. */
  x0: number;
  /** Rightmost opaque pixel on each frame's lowest opaque row. */
  x1: number;
}

/**
 * Pixels to move the rendered cell down (from `-renderedHeight / 2` for bottom
 * origin, or `0` for center origin) to match WormBench's anchor point.
 */
export function actorSpriteAnchorShift(
  origin: 'bottom' | 'center',
  isStock: boolean,
  cellHeight: number,
  renderedHeight: number,
  feet: Pick<ActorSpriteFeetPlatform, 'y'> | null,
): number {
  if (origin !== 'bottom') return 0;
  if (isStock) return 0;
  if (!feet || cellHeight <= 0 || renderedHeight <= 0) return 0;
  const feetY = Math.max(0, Math.min(cellHeight - 1, feet.y));
  // Matches actor.rs: blit_y = y - (feet_y - h / 2) = y - h / 2 + (h - feet_y)
  return ((cellHeight - feetY) / cellHeight) * renderedHeight;
}

/**
 * Measure the strip-wide lowest opaque row (`feetY`) and cell height (`cellH`)
 * of a custom sprite sheet Blob or image URL in a browser environment.
 * Returns `null` when DOM canvas/Image decoding is unavailable (e.g. Node CLI).
 */
export async function measureSpriteFeetPlatform(
  source: Blob | string,
  hintFrames = 1,
): Promise<{ feetY: number; cellW: number; cellH: number } | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  const isBlob = typeof source !== 'string';
  const url: string = isBlob ? URL.createObjectURL(source) : source;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const strip = resolvePreviewSpriteStrip(
      img.naturalWidth,
      img.naturalHeight,
      hintFrames,
      { columns: 1 },
    );
    const w = Math.max(1, Math.round(strip.cellW));
    const h = Math.max(1, Math.round(strip.cellH));
    const frameCount = Math.max(1, Math.round(strip.frames));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx2d) return null;
    let lowestY = -1;
    for (let f = 0; f < frameCount; f += 1) {
      const sx = strip.orientation === 'horizontal' ? f * strip.cellW : 0;
      const sy = strip.orientation === 'vertical' ? f * strip.cellH : 0;
      ctx2d.clearRect(0, 0, w, h);
      ctx2d.drawImage(img, sx, sy, strip.cellW, strip.cellH, 0, 0, w, h);
      const data = ctx2d.getImageData(0, 0, w, h).data;
      for (let py = h - 1; py >= 0; py -= 1) {
        let found = false;
        for (let px = 0; px < w; px += 1) {
          if (data[(py * w + px) * 4 + 3] > 0) {
            found = true;
            break;
          }
        }
        if (found) {
          if (py > lowestY) lowestY = py;
          break;
        }
      }
    }
    return lowestY >= 0 ? { feetY: lowestY, cellW: w, cellH: h } : null;
  } catch {
    return null;
  } finally {
    if (isBlob) URL.revokeObjectURL(url);
  }
}
