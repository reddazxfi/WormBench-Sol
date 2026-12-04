/**
 * Clean-room decoder for WA `.spr` sprites (`SPR\x1A`).
 *
 * Format summary (verified against the game's Ocean theme):
 * - 0x00: magic `SPR\x1A`
 * - 0x04: u32 payload size
 * - 0x08: u16 header flags (0x8000 = palette, 0x4000 = LZSS subframes)
 * - 0x0A: u16 palette entry count (3 RGB bytes per entry from 0x0C)
 * - optional secondary frame table, then a 12-byte main sprite header
 * - main header: u16 unknown, u16 fps, u16 flags, u16 width, u16 height, u16 frame count
 * - 12-byte frame entries: u32 bitmap offset, u16 left, u16 top, u16 right, u16 bottom
 * - bitmap data: one raw palette-index buffer per frame
 */

export interface DecodedWaSprFrame {
  /** Left edge inside the logical sprite canvas. */
  left: number;
  /** Top edge inside the logical sprite canvas. */
  top: number;
  /** Visible width of the frame bitmap. */
  width: number;
  /** Visible height of the frame bitmap. */
  height: number;
  /** Palette-indexed bitmap, row-major, length = width * height. */
  pixels: Uint8Array;
}

export interface DecodedWaSpr {
  /** Logical sprite canvas width from the main header. */
  width: number;
  /** Logical sprite canvas height from the main header. */
  height: number;
  fps: number;
  flags: number;
  headerFlags: number;
  palette: Uint8Array | null;
  frames: DecodedWaSprFrame[];
}

function align4(value: number): number {
  return (value + 3) & ~3;
}

function isSprMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x53 && bytes[1] === 0x50 && bytes[2] === 0x52 && bytes[3] === 0x1a;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function decodeFramePixels(
  bytes: Uint8Array,
  bitmapOffset: number,
  frameOffset: number,
  width: number,
  height: number,
): Uint8Array | null {
  const start = bitmapOffset + frameOffset;
  const size = width * height;
  if (width <= 0 || height <= 0 || start < 0 || start + size > bytes.length) return null;
  return bytes.slice(start, start + size);
}

/**
 * Decode a WA `.spr` file into raw indexed bitmaps. Returns null for
 * malformed data or LZSS-compressed sprites (the Ocean theme and every
 * stock background used by this editor are uncompressed).
 */
export function decodeWaSpr(bytes: Uint8Array): DecodedWaSpr | null {
  if (!isSprMagic(bytes) || bytes.length < 12) return null;

  const headerFlags = readU16(bytes, 8);
  const paletteCount = readU16(bytes, 10);
  const paletteOffset = 12;
  const paletteEnd = paletteOffset + paletteCount * 3;
  if (bytes.length < paletteEnd) return null;
  const palette = paletteCount > 0 ? bytes.slice(paletteOffset, paletteEnd) : null;

  let cursor = paletteEnd;
  if ((headerFlags & 0x4000) !== 0) {
    // LZSS subframe table. Decoding it needs WA's runtime palette LUT,
    // which is not stored in the asset, so leave those sprites unread.
    return null;
  }

  if (bytes.length < cursor + 12) return null;
  const fps = readU16(bytes, cursor + 2);
  const flags = readU16(bytes, cursor + 4);
  const width = readU16(bytes, cursor + 6);
  const height = readU16(bytes, cursor + 8);
  const frameCountRaw = readU16(bytes, cursor + 10);
  cursor += 12;

  const isScaled = (frameCountRaw & 0x8000) !== 0;
  const frameCount = isScaled ? 1 : frameCountRaw;
  if (width <= 0 || height <= 0 || frameCount <= 0 || frameCount > 4096) return null;

  const frameMetaOffset = align4(cursor);
  const bitmapOffset = frameMetaOffset + frameCount * 12;
  if (bytes.length < bitmapOffset) return null;

  const frames: DecodedWaSprFrame[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    const entry = frameMetaOffset + i * 12;
    const offset = readU32(bytes, entry);
    const left = readU16(bytes, entry + 4);
    const top = readU16(bytes, entry + 6);
    const right = readU16(bytes, entry + 8);
    const bottom = readU16(bytes, entry + 10);
    const frameWidth = right - left;
    const frameHeight = bottom - top;
    if (frameWidth <= 0 || frameHeight <= 0) continue;
    const pixels = decodeFramePixels(bytes, bitmapOffset, offset, frameWidth, frameHeight);
    if (!pixels) continue;
    frames.push({ left, top, width: frameWidth, height: frameHeight, pixels });
  }

  if (frames.length === 0) return null;
  return { width, height, fps, flags, headerFlags, palette, frames };
}

/**
 * A horizontal strip packed from every decoded frame plus the source rect for
 * each cell. The UI can blit any frame with a single drawImage call.
 */
export interface WaSprSheet {
  canvas: HTMLCanvasElement;
  frames: { x: number; y: number; w: number; h: number }[];
}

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

export function sprToSheet(spr: DecodedWaSpr): WaSprSheet {
  const totalWidth = spr.frames.reduce((sum, frame) => sum + frame.width, 0);
  const maxHeight = spr.frames.reduce((max, frame) => Math.max(max, frame.height), 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, totalWidth);
  canvas.height = maxHeight;
  const ctx = canvas.getContext('2d');
  const frames: WaSprSheet['frames'] = [];
  if (!ctx) return { canvas, frames };

  const entries = spr.palette ? Math.floor(spr.palette.length / 3) : 0;
  let x = 0;
  for (const frame of spr.frames) {
    const imageData = ctx.createImageData(frame.width, frame.height);
    const out = imageData.data;
    for (let i = 0; i < frame.pixels.length; i += 1) {
      const color = colorForIndex(spr.palette, entries, frame.pixels[i]);
      const d = i * 4;
      out[d] = color[0];
      out[d + 1] = color[1];
      out[d + 2] = color[2];
      out[d + 3] = color[3];
    }
    ctx.putImageData(imageData, x, 0);
    frames.push({ x, y: 0, w: frame.width, h: frame.height });
    x += frame.width;
  }
  return { canvas, frames };
}
