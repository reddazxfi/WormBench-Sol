/**
 * Clean-room decoder for Worms Armageddon `.spr` sprites (`SPR\x1A`).
 *
 * Matches the reference `wa-spritetool` SpriteFile semantics:
 * - optional NUL-terminated description before flags when `u16(8) & 0x8000` is clear
 * - compressed (0x4000) stream table layouts A / B / C, up to 4096 streams
 * - compressed streams try Team17 LZ77 first, then the World Party Aqua
 *   fallback encoder used by its backdrops and gradients
 * - uncompressed frames use full 32-bit offset `selector * 65536 + data_pos`
 * - signed frame boxes (a frame may hang off the left/top of its cell)
 * - cell height 0 inferred from max frame bottom
 * - zero-area frames allowed
 * - compressed frame start = `data_pos`, stream index = `selector >> 8`
 * - pixel columns outside the logical cell are clipped, not wrapped
 */

export interface DecodedWaSprFrame {
  /** Left edge inside the logical sprite cell. May be negative. */
  left: number;
  /** Top edge inside the logical sprite cell. May be negative. */
  top: number;
  /** Right edge inside the logical sprite cell. */
  right: number;
  /** Bottom edge inside the logical sprite cell. */
  bottom: number;
  /** Visible width of the frame bitmap (right - left). */
  width: number;
  /** Visible height of the frame bitmap (bottom - top). */
  height: number;
  /** Palette-indexed bitmap, row-major, length = width * height. */
  pixels: Uint8Array;
}

export interface DecodedWaSpr {
  /** Logical sprite cell width from the header. */
  width: number;
  /** Logical sprite cell height from the header (or inferred when header height is 0). */
  height: number;
  fps: number;
  /** Sprite playback mode flags: 0 once, 1 loop, 2 forwards-backwards, 3 ping-pong. */
  flags: number;
  headerFlags: number;
  description: string;
  compressed: boolean;
  palette: Uint8Array | null;
  frames: DecodedWaSprFrame[];
}

interface StreamSpan {
  pos: number;
  decodedLength: number;
}

const MAX_DIM = 4096;
const MAX_STREAMS = 4096;

function isSprMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x53 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x52 &&
    bytes[3] === 0x1a
  );
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readI16(bytes: Uint8Array, offset: number): number {
  const v = readU16(bytes, offset);
  return v >= 0x8000 ? v - 0x10000 : v;
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function decompressTeam17SpriteStream(
  src: Uint8Array,
  start: number,
  decodedLength: number,
): Uint8Array | null {
  if (decodedLength <= 0) return new Uint8Array(0);
  const out = new Uint8Array(decodedLength);
  let si = start;
  let di = 0;
  while (di < decodedLength) {
    if (si >= src.length) return null;
    const b = src[si];
    if ((b & 0x80) === 0) {
      out[di] = b;
      di += 1;
      si += 1;
      continue;
    }
    if (si + 1 >= src.length) return null;
    const distance = ((b << 8) | src[si + 1]) & 0x7ff;
    const nibble = (b >> 3) & 0xf;
    if (nibble !== 0) {
      const copyOffset = distance + 1;
      const total = nibble + 2;
      if (copyOffset > di || di + total > decodedLength) return null;
      for (let i = 0; i < total; i += 1) {
        out[di] = out[di - copyOffset];
        di += 1;
      }
      si += 2;
      continue;
    }
    if (distance === 0) break;
    if (si + 2 >= src.length) return null;
    const total = src[si + 2] + 18;
    if (distance > di || di + total > decodedLength) return null;
    for (let i = 0; i < total; i += 1) {
      out[di] = out[di - distance];
      di += 1;
    }
    si += 3;
  }
  return di === decodedLength ? out : null;
}

/**
 * Worms World Party Aqua's second per-stream compression (used by its level
 * backdrops, gradients and loading images). The header does not distinguish
 * it from Team17 compression, so callers try Team17 first and fall back here.
 *
 * 0xFF distHi distLo length  copy `length` bytes from `dist` back
 * 0xFF 0 0 0                 end of stream
 * n, then n bytes            emit n literal bytes unchanged
 */
function decompressAquaSpriteStream(
  src: Uint8Array,
  start: number,
  decodedLength: number,
): Uint8Array | null {
  if (decodedLength <= 0) return new Uint8Array(0);
  const out = new Uint8Array(decodedLength);
  let si = start;
  let di = 0;
  while (si < src.length && di < decodedLength) {
    const b = src[si];
    if (b !== 0xff) {
      si += 1;
      if (si + b > src.length) return null;
      if (di + b > decodedLength) return null;
      out.set(src.subarray(si, si + b), di);
      di += b;
      si += b;
      continue;
    }
    if (si + 3 >= src.length) return null;
    const distance = (src[si + 1] << 8) | src[si + 2];
    const length = src[si + 3];
    si += 4;
    if (distance === 0 && length === 0) break;
    if (distance === 0 || distance > di) return null;
    if (di + length > decodedLength) return null;
    for (let i = 0; i < length; i += 1) {
      out[di] = out[di - distance];
      di += 1;
    }
  }
  return di === decodedLength ? out : null;
}

function decompressSpriteStream(
  src: Uint8Array,
  start: number,
  decodedLength: number,
): Uint8Array | null {
  return (
    decompressTeam17SpriteStream(src, start, decodedLength) ??
    decompressAquaSpriteStream(src, start, decodedLength)
  );
}

interface FrameHeader {
  rate: number;
  flags: number;
  width: number;
  height: number;
  frameCount: number;
  frameMetaOffset: number;
}

interface FrameBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function readFrameBox(bytes: Uint8Array, offset: number): FrameBox | null {
  if (offset + 12 > bytes.length) return null;
  return {
    left: readI16(bytes, offset + 4),
    top: readI16(bytes, offset + 6),
    right: readI16(bytes, offset + 8),
    bottom: readI16(bytes, offset + 10),
  };
}

function parseFrameHeader(
  bytes: Uint8Array,
  rec: number,
  ft: number,
): FrameHeader | null {
  if (rec < 0 || rec + 10 > bytes.length || ft < 0) return null;
  const rate = readU16(bytes, rec);
  const flags = readU16(bytes, rec + 2);
  let width = readU16(bytes, rec + 4);
  let height = readU16(bytes, rec + 6);
  const frameCount = readU16(bytes, rec + 8);
  if (!(width > 0 && width <= 8192 && height <= 8192 && frameCount > 0 && frameCount <= 4096)) {
    return null;
  }
  if (ft + frameCount * 12 > bytes.length) return null;
  if (height === 0) {
    let maxBottom = 0;
    for (let i = 0; i < frameCount; i += 1) {
      const box = readFrameBox(bytes, ft + i * 12);
      if (box && box.bottom > maxBottom) maxBottom = box.bottom;
    }
    height = maxBottom;
    if (!(height > 0 && height <= 8192)) return null;
  }
  return {
    rate,
    flags,
    width,
    height,
    frameCount,
    frameMetaOffset: ft,
  };
}

function decodeFrames(
  bytes: Uint8Array,
  header: FrameHeader,
  compressed: boolean,
  streams: Uint8Array[] | null,
  rawStart: number,
): DecodedWaSprFrame[] {
  const frames: DecodedWaSprFrame[] = [];
  const raw = streams && streams.length > 0 ? streams[0] : bytes;
  for (let i = 0; i < header.frameCount; i += 1) {
    const entry = header.frameMetaOffset + i * 12;
    const box = readFrameBox(bytes, entry);
    if (!box) continue;
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    if (width < 0 || height < 0) continue; // invalid box
    if (width === 0 || height === 0) {
      // Zero-area box is a legitimate empty frame.
      frames.push({
        left: box.left,
        top: box.top,
        right: box.right,
        bottom: box.bottom,
        width: 0,
        height: 0,
        pixels: new Uint8Array(0),
      });
      continue;
    }
    const dpos = readU16(bytes, entry);
    const selector = readU16(bytes, entry + 2);
    let pixels: Uint8Array | null = null;
    if (compressed) {
      if (!streams) continue;
      const streamIndex = selector >> 8;
      if (streamIndex >= streams.length) continue;
      const stream = streams[streamIndex];
      const size = width * height;
      if (dpos + size > stream.length) continue;
      pixels = stream.slice(dpos, dpos + size);
    } else {
      const start = rawStart + selector * 65536 + dpos;
      const size = width * height;
      if (start < 0 || start + size > raw.length) continue;
      pixels = raw.slice(start, start + size);
    }
    frames.push({
      left: box.left,
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      width,
      height,
      pixels,
    });
  }
  return frames;
}

/**
 * Decode a WA `.spr` file into raw indexed frame bitmaps. Returns null for
 * malformed data.
 */
export function decodeWaSpr(bytes: Uint8Array): DecodedWaSpr | null {
  if (!isSprMagic(bytes) || bytes.length < 12) return null;

  let base = 8;
  let description = '';
  if ((readU16(bytes, 8) & 0x8000) === 0) {
    let end = -1;
    for (let i = 8; i < bytes.length; i += 1) {
      if (bytes[i] === 0) {
        end = i;
        break;
      }
    }
    if (end < 0) return null;
    description = new TextDecoder('latin1').decode(bytes.subarray(8, end));
    base = end + 1;
    if (base + 4 > bytes.length) return null;
  }

  const headerFlags = readU16(bytes, base);
  const compressed = (headerFlags & 0x4000) !== 0;
  const paletteCount = readU16(bytes, base + 2);
  const paletteStart = base + 4;
  const paletteEnd = paletteStart + paletteCount * 3;
  if (paletteEnd > bytes.length) return null;
  const palette = paletteCount > 0 ? bytes.slice(paletteStart, paletteEnd) : null;

  if (!compressed) {
    const rec = paletteEnd + 2;
    const header = parseFrameHeader(bytes, rec, rec + 10 + (description ? 0 : paletteCount % 4));
    if (!header) return null;
    const frameTableEnd = header.frameMetaOffset + header.frameCount * 12;
    if (frameTableEnd > bytes.length) return null;
    const frames = decodeFrames(bytes, header, false, [bytes], frameTableEnd);
    if (frames.length === 0) return null;
    return {
      width: header.width,
      height: header.height,
      fps: header.rate,
      flags: header.flags,
      headerFlags,
      description,
      compressed: false,
      palette,
      frames,
    };
  }

  if (paletteEnd + 4 > bytes.length) return null;
  const streamCount = readU32(bytes, paletteEnd);
  if (!(streamCount > 0 && streamCount <= MAX_STREAMS)) return null;
  const p = paletteEnd;

  interface Layout {
    q: number;
    positional: boolean;
    align: boolean;
  }
  const layouts: Layout[] = description
    ? [{ q: p + 6, positional: false, align: false }]
    : [
        { q: p + 4 + (paletteCount % 4), positional: paletteCount % 4 === 0 || paletteCount % 4 === 1, align: false },
        { q: p + 6, positional: false, align: true },
      ];

  for (const layout of layouts) {
    const q = layout.q;
    const rec = q + streamCount * 12 + (layout.positional ? 2 : -2);
    if (rec < 0 || rec + 10 > bytes.length) continue;
    let ft = rec + 10;
    if (layout.align) ft += (4 - (ft % 4)) % 4;
    const header = parseFrameHeader(bytes, rec, ft);
    if (!header) continue;
    const frameTableEnd = ft + header.frameCount * 12;
    if (frameTableEnd > bytes.length) continue;
    if (q < 0 || q + streamCount * 12 > bytes.length) continue;
    const streamDataStart = frameTableEnd;
    if (streamDataStart > bytes.length) continue;

    const spans: StreamSpan[] = [];
    const recs: { a: number; b: number; c: number }[] = [];
    for (let k = 0; k < streamCount; k += 1) {
      const off = q + k * 12;
      recs.push({
        a: readU32(bytes, off),
        b: readU32(bytes, off + 4),
        c: readU32(bytes, off + 8),
      });
    }
    if (layout.positional) {
      for (const r of recs) spans.push({ pos: r.a, decodedLength: r.c });
    } else {
      for (let k = 0; k < streamCount; k += 1) {
        spans.push({
          pos: k === 0 ? 0 : recs[k - 1].c,
          decodedLength: recs[k].b,
        });
      }
    }

    const blobs: Uint8Array[] = [];
    let ok = true;
    for (const span of spans) {
      if (span.decodedLength === 0) {
        blobs.push(new Uint8Array(0));
        continue;
      }
      if (span.pos < 0 || streamDataStart + span.pos > bytes.length) {
        ok = false;
        break;
      }
      const decoded = decompressSpriteStream(bytes, streamDataStart + span.pos, span.decodedLength);
      if (!decoded) {
        ok = false;
        break;
      }
      blobs.push(decoded);
    }
    if (!ok) continue;

    const frames = decodeFrames(bytes, header, true, blobs, 0);
    if (frames.length === 0) continue;
    return {
      width: header.width,
      height: header.height,
      fps: header.rate,
      flags: header.flags,
      headerFlags,
      description,
      compressed: true,
      palette,
      frames,
    };
  }

  return null;
}

/**
 * A packed sheet made from every decoded frame next to the logical sprite
 * cell dimensions and each frame's placement inside that cell.
 *
 * `frames` keeps the old `{x, y, w, h}` source-rect fields for compatibility.
 * `left/top` are the signed frame box positions inside the logical cell,
 * `right/bottom` its far edges, `cellW/cellH` the logical cell size.
 */
export interface WaSprSheet {
  canvas: HTMLCanvasElement;
  frames: {
    x: number;
    y: number;
    w: number;
    h: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
    cellW: number;
    cellH: number;
  }[];
  fps: number;
  flags: number;
  cellW: number;
  cellH: number;
  frameCount: number;
  description: string;
  compressed: boolean;
  hasZeroAreaFrame: boolean;
}

const MAX_SHEET_WIDTH = 8192;
const MAX_SHEET_HEIGHT = 8192;

function colorForIndex(
  palette: Uint8Array | null,
  entryCount: number,
  index: number,
): [number, number, number, number] {
  if (index === 0) return [0, 0, 0, 0];
  if (palette && index <= entryCount) {
    const p = (index - 1) * 3;
    return [palette[p], palette[p + 1], palette[p + 2], 255];
  }
  return [index, index, index, 255];
}

interface PackedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function packRects(sizes: { w: number; h: number }[]): PackedRect[] {
  // Simple shelf packing. Frames smaller than a full cell (most sprite art) are
  // placed by their cropped box; logical cell placement is carried separately.
  const rects: PackedRect[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const size of sizes) {
    const w = Math.max(1, size.w);
    const h = Math.max(1, size.h);
    if (x > 0 && x + w > MAX_SHEET_WIDTH) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    rects.push({ x, y, w, h });
    x += w;
    rowHeight = Math.max(rowHeight, h);
  }
  return rects;
}

export function sprToSheet(spr: DecodedWaSpr): WaSprSheet {
  const sizes = spr.frames.map((f) => ({
    w: Math.max(1, f.width),
    h: Math.max(1, f.height),
  }));
  const rects = packRects(sizes);
  const width = Math.max(
    1,
    Math.min(
      MAX_SHEET_WIDTH,
      rects.reduce((max, r) => Math.max(max, r.x + r.w), 0),
    ),
  );
  const height = Math.max(
    1,
    Math.min(
      MAX_SHEET_HEIGHT,
      rects.reduce((max, r) => Math.max(max, r.y + r.h), 0),
    ),
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const frames: WaSprSheet['frames'] = [];
  if (!ctx) {
    return {
      canvas,
      frames,
      fps: spr.fps,
      flags: spr.flags,
      cellW: spr.width,
      cellH: spr.height,
      frameCount: spr.frames.length,
      description: spr.description,
      compressed: spr.compressed,
      hasZeroAreaFrame: false,
    };
  }

  const entries = spr.palette ? Math.floor(spr.palette.length / 3) : 0;
  let hasZeroAreaFrame = false;
  for (let i = 0; i < spr.frames.length; i += 1) {
    const source = spr.frames[i];
    const rect = rects[i];
    if (rect.x + rect.w > width || rect.y + rect.h > height) continue;
    if (source.width > 0 && source.height > 0) {
      const imageData = ctx.createImageData(source.width, source.height);
      const out = imageData.data;
      for (let p = 0; p < source.pixels.length; p += 1) {
        const color = colorForIndex(spr.palette, entries, source.pixels[p]);
        const d = p * 4;
        out[d] = color[0];
        out[d + 1] = color[1];
        out[d + 2] = color[2];
        out[d + 3] = color[3];
      }
      ctx.putImageData(imageData, rect.x, rect.y);
    } else {
      hasZeroAreaFrame = true;
    }
    frames.push({
      x: rect.x,
      y: rect.y,
      w: source.width,
      h: source.height,
      left: source.left,
      top: source.top,
      right: source.right,
      bottom: source.bottom,
      cellW: spr.width,
      cellH: spr.height,
    });
  }
  return {
    canvas,
    frames,
    fps: spr.fps,
    flags: spr.flags,
    cellW: spr.width,
    cellH: spr.height,
    frameCount: spr.frames.length,
    description: spr.description,
    compressed: spr.compressed,
    hasZeroAreaFrame,
  };
}
