/**
 * Slices a Worms Armageddon `grass.img` terrain border atlas into its 3 standard zones:
 * - `x = 0..63`: Top surface crust (64 px seamless horizontal tile; tufts extend above topSolidOffset)
 * - `x = 64..127`: Underside / ceiling crust (64 px seamless horizontal tile)
 * - `x = 128..width-1`: Side / vertical cliff edge strip (8-26 px wide depending on level pack)
 *
 * Themes narrower than 128 px are treated as single-zone top strips.
 */
export interface WaGrassMetrics {
  topWidth: number;
  bottomStart: number;
  bottomWidth: number;
  sideStart: number;
  sideWidth: number;
  topSolidOffset: number;
  bottomSolidEnd: number;
}

export interface SlicedWaGrass {
  top: HTMLCanvasElement;
  bottom: HTMLCanvasElement | null;
  side: HTMLCanvasElement | null;
  topOffset: number;
  bottomTrim: number;
}

const SLICE_CACHE = new WeakMap<HTMLCanvasElement, SlicedWaGrass>();

/**
 * Computes WA `grass.img` zone boundaries and crust baseline row from raw palette-indexed pixels
 * (index 0 = transparent) or alpha values (`isRgba = true`).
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

  const isOpaque = (x: number, y: number): boolean => {
    if (isRgba) {
      return pixels[(y * stride + x) * 4 + 3] > 16;
    }
    return pixels[y * stride + x] > 0;
  };

  // Top zone: find first row near the top where >= 70% of the 64 columns are opaque
  // so grass blades/tufts extend naturally above GROUND_Y without leaving air gaps below.
  let topSolidOffset = 0;
  const maxTopScan = Math.max(1, Math.min(height - 1, Math.floor(height * 0.65)));
  const threshold = Math.max(1, Math.floor(topWidth * 0.7));
  for (let y = 0; y <= maxTopScan; y += 1) {
    let count = 0;
    for (let x = 0; x < topWidth; x += 1) {
      if (isOpaque(x, y)) count += 1;
    }
    if (count >= threshold) {
      topSolidOffset = y;
      break;
    }
  }

  // Bottom zone: find last row near the bottom where >= 70% of the 64 columns are opaque.
  let bottomSolidEnd = height - 1;
  if (bottomWidth > 0) {
    const bThresh = Math.max(1, Math.floor(bottomWidth * 0.7));
    for (let y = height - 1; y >= Math.floor(height * 0.35); y -= 1) {
      let count = 0;
      for (let x = bottomStart; x < bottomStart + bottomWidth; x += 1) {
        if (isOpaque(x, y)) count += 1;
      }
      if (count >= bThresh) {
        bottomSolidEnd = y;
        break;
      }
    }
  }

  return {
    topWidth,
    bottomStart,
    bottomWidth,
    sideStart,
    sideWidth,
    topSolidOffset,
    bottomSolidEnd,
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
 * Extracts cached 64 px top crust, 64 px underside crust, and vertical cliff swatch
 * from a WA `grass.img` canvas.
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

  // WA `grass.img` columns 128+ provide the solid border edge color/texture.
  // Slice a vertical swatch strip matching the border thickness (`height` pixels tall if opaque,
  // or first clean opaque run).
  let side: HTMLCanvasElement | null = null;
  if (metrics.sideWidth > 0) {
    const sw = Math.min(6, metrics.sideWidth);
    side = cropCanvas(src, metrics.sideStart, 0, sw, h);
  }

  const result: SlicedWaGrass = {
    top,
    bottom,
    side,
    topOffset: metrics.topSolidOffset,
    bottomTrim: Math.max(0, h - 1 - metrics.bottomSolidEnd),
  };
  SLICE_CACHE.set(src, result);
  return result;
}
