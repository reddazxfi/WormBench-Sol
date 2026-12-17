/**
 * WA `grass.img` terrain border atlas analysis.
 *
 * WA's `ApplyGrassFringe` (landgen.rs / WA 0x576A30) uses:
 * - columns 0..63: top fringe columns
 * - columns 64..127: underside / root columns
 * - columns 128..135: solid swatch used for carved object fill, not a side strip
 *
 * For every column 0..127 the first (`top`) and last (`bottom`) opaque rows are
 * measured. Top columns are normalised by the highest first-opaque row across
 * 0..63; root columns by the lowest last-opaque row across 64..127. A solid
 * terrain run gets its top rows replaced by the grass column from its start
 * up to half the run height, and its bottom rows replaced by the root column
 * from the end up to half the run height.
 */

export interface WaGrassMetrics {
  topWidth: number;
  bottomStart: number;
  bottomWidth: number;
  sideStart: number;
  sideWidth: number;
  /** Normalised first opaque row for top columns 0..63. */
  topFirst: number[];
  /** Normalised last opaque row for top columns 0..63. */
  topLast: number[];
  /** Normalised first opaque row for root columns 64..127. */
  bottomFirst: number[];
  /** Normalised last opaque row for root columns 64..127. */
  bottomLast: number[];
  /** Raw (un-normalised) first/last opaque rows for columns 0..127. */
  rawTop: [number, number][];
  /** Highest first-opaque row across columns 0..63. */
  minTop: number;
  /** Lowest last-opaque row across columns 64..127. */
  maxBot: number;
}

export interface SlicedWaGrass {
  /** 64 px top fringe canvas (columns 0..63). */
  top: HTMLCanvasElement;
  /** 64 px root / underside canvas (columns 64..127), null when narrower. */
  bottom: HTMLCanvasElement | null;
  /** 8 px solid fill swatch (columns 128..135), null when absent. */
  side: HTMLCanvasElement | null;
  /** Normalised top fringe start row offset for column 0. */
  topOffset: number;
  /** Height minus 1 minus last root row, used for underside anchoring. */
  bottomTrim: number;
  metrics: WaGrassMetrics;
}

const SLICE_CACHE = new WeakMap<HTMLCanvasElement, SlicedWaGrass>();

function opaqueAt(
  width: number,
  height: number,
  stride: number,
  pixels: Uint8Array,
  isRgba: boolean,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  if (isRgba) {
    return pixels[(y * stride + x) * 4 + 3] > 16;
  }
  return pixels[y * stride + x] !== 0;
}

/**
 * Computes WA `grass.img` zone boundaries and per-column first/last opaque
 * rows from raw palette-indexed pixels (index 0 = transparent) or RGBA alpha.
 */
export function analyzeWaGrassPixels(
  width: number,
  height: number,
  stride: number,
  pixels: Uint8Array,
  isRgba = false,
): WaGrassMetrics {
  const hasBottomAndSide = width >= 128;
  const topWidth = hasBottomAndSide ? 64 : width;
  const bottomStart = hasBottomAndSide ? 64 : 0;
  const bottomWidth = hasBottomAndSide ? Math.min(64, width - 64) : 0;
  const sideStart = width > 128 ? 128 : 0;
  const sideWidth = width > 128 ? width - 128 : 0;
  const gh = height;

  const rawTop: [number, number][] = [];
  let minTop = gh;
  let maxBot = -1;
  const hnorm = gh - 1;
  for (let x = 0; x < 128; x += 1) {
    let top = 0;
    while (top < gh && !opaqueAt(width, height, stride, pixels, isRgba, x, top)) top += 1;
    let bot = gh - 1;
    while (bot >= 0 && !opaqueAt(width, height, stride, pixels, isRgba, x, bot)) bot -= 1;
    rawTop.push([top, bot]);
    if (x < 64) {
      if (top < minTop) minTop = top;
    } else if (bot > maxBot) {
      maxBot = bot;
    }
  }
  if (topWidth < 64) {
    for (let x = topWidth; x < 128; x += 1) {
      rawTop[x] = [minTop, minTop - 1];
    }
  }
  if (minTop >= gh) minTop = 0;
  if (maxBot < 0) maxBot = gh - 1;

  const topFirst: number[] = [];
  const topLast: number[] = [];
  const bottomFirst: number[] = [];
  const bottomLast: number[] = [];
  for (let i = 0; i < 64; i += 1) {
    const t = rawTop[i] ?? [0, -1];
    topFirst.push(t[0] - minTop);
    topLast.push(t[1] - minTop);
    if (bottomWidth > 0) {
      const b = rawTop[i + 64] ?? [gh, gh - 1];
      const shift = gh - maxBot - 1;
      bottomFirst.push(b[0] + shift);
      bottomLast.push(b[1] + shift);
    } else {
      bottomFirst.push(gh);
      bottomLast.push(gh - 1);
    }
  }

  return {
    topWidth,
    bottomStart,
    bottomWidth,
    sideStart,
    sideWidth,
    topFirst,
    topLast,
    bottomFirst,
    bottomLast,
    rawTop,
    minTop,
    maxBot,
  };
}

function cropCanvas(
  src: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, sw);
  c.height = Math.max(1, sh);
  const ctx = c.getContext('2d');
  if (ctx && sw > 0 && sh > 0) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  return c;
}

/**
 * Extracts cached 64 px top fringe, 64 px underside fringe, and the 8 px solid
 * fill swatch from a WA `grass.img` canvas.
 */
export function sliceWaGrassCanvas(src: HTMLCanvasElement): SlicedWaGrass {
  const cached = SLICE_CACHE.get(src);
  if (cached) return cached;

  const w = src.width;
  const h = src.height;
  const ctx = src.getContext('2d');
  const metrics = ctx
    ? analyzeWaGrassPixels(w, h, w, new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer), true)
    : analyzeWaGrassPixels(w, h, w, new Uint8Array(w * h * 4), true);

  const top = cropCanvas(src, 0, 0, metrics.topWidth, h);
  const bottom =
    metrics.bottomWidth > 0
      ? cropCanvas(src, metrics.bottomStart, 0, metrics.bottomWidth, h)
      : null;
  const side =
    metrics.sideWidth > 0
      ? cropCanvas(src, metrics.sideStart, 0, Math.min(8, metrics.sideWidth), h)
      : null;

  const result: SlicedWaGrass = {
    top,
    bottom,
    side,
    topOffset: h - 1 - metrics.minTop,
    bottomTrim: Math.max(0, h - 1 - metrics.maxBot),
    metrics,
  };
  SLICE_CACHE.set(src, result);
  return result;
}
