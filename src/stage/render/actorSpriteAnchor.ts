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

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([copy]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/**
 * Headless PNG decoder for `measureSpriteFeetPlatform` in Bun/Node CLI runs
 * where DOM canvas and `Image` are unavailable. Supports non-interlaced 8-bit
 * PNGs (color types 0, 2, 3, 4, 6) with optional `tRNS`.
 */
async function measurePngFeetHeadless(
  blob: Blob,
  hintFrames: number,
): Promise<{ feetY: number; cellH: number } | null> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length < 33) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== sig[i]) return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let trns: Uint8Array | null = null;
  const idatParts: Uint8Array[] = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const len = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) return null;
    if (type === 'IHDR') {
      if (len < 13) return null;
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = bytes[dataStart + 8];
      colorType = bytes[dataStart + 9];
      interlace = bytes[dataStart + 12];
    } else if (type === 'tRNS') {
      trns = bytes.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatParts.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }
  if (!width || !height || bitDepth !== 8 || interlace !== 0 || idatParts.length === 0) {
    return null;
  }
  const bpp =
    colorType === 6 ? 4 : colorType === 4 ? 2 : colorType === 2 ? 3 : colorType === 3 || colorType === 0 ? 1 : 0;
  if (bpp === 0) return null;

  let totalIdat = 0;
  for (const part of idatParts) totalIdat += part.length;
  const compressed = new Uint8Array(totalIdat);
  let pos = 0;
  for (const part of idatParts) {
    compressed.set(part, pos);
    pos += part.length;
  }
  const raw = await inflateZlib(compressed);
  if (!raw) return null;

  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) return null;
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const rowIn = y * (stride + 1);
    const filter = raw[rowIn];
    const rowOut = y * stride;
    const prevOut = (y - 1) * stride;
    for (let x = 0; x < stride; x += 1) {
      const val = raw[rowIn + 1 + x];
      const a = x >= bpp ? pixels[rowOut + x - bpp] : 0;
      const b = y > 0 ? pixels[prevOut + x] : 0;
      const c = y > 0 && x >= bpp ? pixels[prevOut + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
      else if (filter !== 0) return null;
      pixels[rowOut + x] = recon;
    }
  }

  const alphaAt = (px: number, py: number): number => {
    const i = py * stride + px * bpp;
    if (colorType === 6) return pixels[i + 3];
    if (colorType === 4) return pixels[i + 1];
    if (colorType === 3) {
      const idx = pixels[i];
      return trns && idx < trns.length ? trns[idx] : 255;
    }
    if (colorType === 2) {
      if (trns && trns.length >= 6) {
        const r = trns[1];
        const g = trns[3];
        const b = trns[5];
        if (pixels[i] === r && pixels[i + 1] === g && pixels[i + 2] === b) return 0;
      }
      return 255;
    }
    // colorType === 0 (grayscale)
    if (trns && trns.length >= 2 && pixels[i] === trns[1]) return 0;
    return 255;
  };

  const strip = resolvePreviewSpriteStrip(width, height, hintFrames, { columns: 1 });
  const w = Math.max(1, Math.round(strip.cellW));
  const h = Math.max(1, Math.round(strip.cellH));
  const frameCount = Math.max(1, Math.round(strip.frames));
  let lowestY = -1;
  for (let f = 0; f < frameCount; f += 1) {
    const sx = strip.orientation === 'horizontal' ? Math.round(f * strip.cellW) : 0;
    const sy = strip.orientation === 'vertical' ? Math.round(f * strip.cellH) : 0;
    for (let py = h - 1; py >= 0; py -= 1) {
      const imgY = sy + py;
      if (imgY < 0 || imgY >= height) continue;
      let found = false;
      for (let px = 0; px < w; px += 1) {
        const imgX = sx + px;
        if (imgX < 0 || imgX >= width) continue;
        if (alphaAt(imgX, imgY) > 0) {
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
  return lowestY >= 0 ? { feetY: lowestY, cellH: h } : null;
}

/**
 * Measure the strip-wide lowest opaque row (`feetY`) and cell height (`cellH`)
 * of a custom sprite sheet Blob or image URL in a browser environment, with a
 * Web Streams PNG alpha fallback for headless CLI runs (Bun/Node).
 */
export async function measureSpriteFeetPlatform(
  source: Blob | string,
  hintFrames = 1,
): Promise<{ feetY: number; cellH: number } | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    if (typeof source !== 'string') {
      return measurePngFeetHeadless(source, hintFrames);
    }
    return null;
  }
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
    return lowestY >= 0 ? { feetY: lowestY, cellH: h } : null;
  } catch {
    return null;
  } finally {
    if (isBlob) URL.revokeObjectURL(url);
  }
}
