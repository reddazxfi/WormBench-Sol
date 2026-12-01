export interface DecodedWaImg {
  width: number;
  height: number;
  bpp: 1 | 8;
  stride: number;
  /** Raw palette-indexed pixel buffer (`stride * height`). Index 0 is transparent. */
  pixels: Uint8Array;
  /** Optional RGB palette triplets for indices `1..n` (`[r, g, b]` flat bytes). */
  palette: Uint8Array | null;
}

function decompressRle(
  src: Uint8Array,
  startOffset: number,
  dst: Uint8Array,
  colorMap: Uint8Array,
): boolean {
  let s = startOffset;
  let d = 0;
  while (d <= dst.length && s < src.length) {
    const a = src[s];
    if (a < 0x80) {
      if (d >= dst.length) return true;
      dst[d] = colorMap[a];
      s += 1;
      d += 1;
      continue;
    }
    if (s + 1 >= src.length) break;
    const b = src[s + 1];
    const off = ((a << 8) | b) & 0x7ff;
    const n = (a >> 3) & 0x0f;
    let back: number;
    let count: number;
    let step: number;
    if (n !== 0) {
      back = off + 1;
      count = n + 2;
      step = 2;
    } else if (off === 0) {
      return true;
    } else {
      if (s + 2 >= src.length) break;
      back = off;
      count = src[s + 2] + 0x12;
      step = 3;
    }
    for (let k = 0; k < count; k += 1) {
      if (d >= dst.length || d < back) return false;
      dst[d] = dst[d - back];
      d += 1;
    }
    s += step;
  }
  return true;
}

/**
 * Clean-room decoder for WA `.img` files (`IMG\x1A`).
 * Supports 1 bpp and 8 bpp, optional embedded name headers, RGB palettes,
 * and WA's RLE back-reference stream (`0x4000`).
 */
export function decodeWaImg(bytes: Uint8Array): DecodedWaImg | null {
  if (bytes.length < 16) return null;
  if (
    bytes[0] !== 0x49 || // I
    bytes[1] !== 0x4d || // M
    bytes[2] !== 0x47 || // G
    bytes[3] !== 0x1a
  ) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 8;
  let flags = view.getUint16(p, true);
  p += 2;

  // Some .img files embed a null-terminated ASCII name before the flags word.
  if ((flags & 0x3ff6) !== 0) {
    p -= 2;
    while (p < bytes.length && bytes[p] !== 0) {
      p += 1;
    }
    p += 1;
    if (p + 2 > bytes.length) return null;
    flags = view.getUint16(p, true);
    p += 2;
  }

  const colorMap = new Uint8Array(256);
  let palette: Uint8Array | null = null;
  if ((flags & 0x8000) !== 0) {
    if (p + 2 > bytes.length) return null;
    const palCount = view.getUint16(p, true);
    p += 2;
    if (p + palCount * 3 > bytes.length) return null;
    palette = bytes.slice(p, p + palCount * 3);
    p += palCount * 3;
    const limit = Math.min(255, palCount);
    for (let i = 1; i <= limit; i += 1) {
      colorMap[i] = i;
    }
  } else {
    for (let i = 0; i < 256; i += 1) {
      colorMap[i] = i;
    }
  }

  if (p + 4 > bytes.length) return null;
  const width = view.getUint16(p, true);
  const height = view.getUint16(p + 2, true);
  p += 4;
  if (width === 0 || height === 0 || width > 4096 || height > 4096) return null;

  const rawBpp = flags & 0xff;
  if (rawBpp !== 1 && rawBpp !== 8) return null;
  const bpp: 1 | 8 = rawBpp;

  const rowBytes = Math.floor((width * bpp + 7) / 8);
  const stride = (rowBytes + 3) & ~3;
  while ((p & 3) !== 0) {
    p += 1;
  }

  const pixels = new Uint8Array(stride * height);
  if ((flags & 0x4000) !== 0) {
    if (!decompressRle(bytes, p, pixels, colorMap)) {
      return null;
    }
  } else {
    for (let y = 0; y < height; y += 1) {
      const srcRow = p + y * rowBytes;
      if (srcRow + rowBytes > bytes.length) return null;
      pixels.set(bytes.subarray(srcRow, srcRow + rowBytes), y * stride);
    }
    if ((flags & 0x8000) !== 0 && bpp === 8) {
      for (let i = 0; i < pixels.length; i += 1) {
        pixels[i] = colorMap[pixels[i]];
      }
    }
  }

  return { width, height, bpp, stride, pixels, palette };
}

/**
 * Convert a decoded WA `.img` into an RGBA `HTMLCanvasElement` with index 0 transparent.
 */
export function imgToCanvas(img: DecodedWaImg): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const imageData = ctx.createImageData(img.width, img.height);
  const out = imageData.data;
  const pal = img.palette;
  const palEntries = pal ? Math.floor(pal.length / 3) : 0;

  if (img.bpp === 8) {
    for (let y = 0; y < img.height; y += 1) {
      const rowOff = y * img.stride;
      for (let x = 0; x < img.width; x += 1) {
        const idx = img.pixels[rowOff + x];
        const dst = (y * img.width + x) * 4;
        if (idx === 0) {
          out[dst + 3] = 0;
          continue;
        }
        if (pal && idx <= palEntries) {
          const po = (idx - 1) * 3;
          out[dst] = pal[po];
          out[dst + 1] = pal[po + 1];
          out[dst + 2] = pal[po + 2];
          out[dst + 3] = 255;
        } else {
          out[dst] = idx;
          out[dst + 1] = idx;
          out[dst + 2] = idx;
          out[dst + 3] = 255;
        }
      }
    }
  } else {
    const r1 = pal && palEntries >= 1 ? pal[0] : 255;
    const g1 = pal && palEntries >= 1 ? pal[1] : 255;
    const b1 = pal && palEntries >= 1 ? pal[2] : 255;
    for (let y = 0; y < img.height; y += 1) {
      const rowOff = y * img.stride;
      for (let x = 0; x < img.width; x += 1) {
        const byteVal = img.pixels[rowOff + (x >> 3)];
        const bit = (byteVal >> (7 - (x & 7))) & 1;
        const dst = (y * img.width + x) * 4;
        if (bit === 0) {
          out[dst + 3] = 0;
        } else {
          out[dst] = r1;
          out[dst + 1] = g1;
          out[dst + 2] = b1;
          out[dst + 3] = 255;
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}
