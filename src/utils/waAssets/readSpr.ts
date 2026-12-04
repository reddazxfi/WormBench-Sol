/**
 * Clean-room decoder for WA `.spr` sprites (`SPR\x1A`).
 *
 * Format summary (verified against stock and custom level themes):
 * - 0x00: magic `SPR\x1A`
 * - 0x04: u32 payload size
 * - 0x08: u16 header flags (0x8000 = palette, 0x4000 = LZSS subframes)
 * - 0x0A: u16 palette entry count (3 RGB bytes per entry from 0x0C)
 * - compressed only: u32 stream count, 12-byte stream table, optional padding
 * - 12-byte main sprite header
 * - 12-byte frame entries: u32 bitmap offset, u16 left, u16 top, u16 right, u16 bottom
 * - bitmap data: raw palette indices or Team17 LZSS-compressed streams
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

interface CompressedStream {
  payload: Uint8Array;
  decodedLength: number;
  decoded: Uint8Array | null;
}

interface ParsedMainHeader {
  headerPos: number;
  fps: number;
  flags: number;
  width: number;
  height: number;
  frameCount: number;
  frameMetaOffset: number;
  bitmapOffset: number;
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

function decompressSpriteStream(src: Uint8Array, decodedLength: number): Uint8Array | null {
  if (decodedLength <= 0) return null;
  const out = new Uint8Array(decodedLength);
  let si = 0;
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
    const distance = (((b << 8) | src[si + 1]) & 0x7ff) >>> 0;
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

function frameAreaAt(bytes: Uint8Array, entry: number): number {
  if (entry + 12 > bytes.length) return 0;
  const left = readU16(bytes, entry + 4);
  const top = readU16(bytes, entry + 6);
  const right = readU16(bytes, entry + 8);
  const bottom = readU16(bytes, entry + 10);
  if (right <= left || bottom <= top) return 0;
  return (right - left) * (bottom - top);
}

function tryParseMainHeader(
  bytes: Uint8Array,
  pos: number,
  compressed: boolean,
): ParsedMainHeader | null {
  if (pos < 12 || pos + 12 > bytes.length) return null;
  const fps = readU16(bytes, pos + 2);
  const flags = readU16(bytes, pos + 4);
  const width = readU16(bytes, pos + 6);
  const height = readU16(bytes, pos + 8);
  const frameCountRaw = readU16(bytes, pos + 10);
  const frameCount = (frameCountRaw & 0x8000) !== 0 ? 1 : frameCountRaw;
  if (width <= 0 || width > 8192 || height <= 0 || height > 8192) return null;
  if (frameCount <= 0 || frameCount > 4096) return null;
  const frameMetaOffset = compressed ? pos + 12 : align4(pos + 12);
  const bitmapOffset = frameMetaOffset + frameCount * 12;
  if (bitmapOffset > bytes.length) return null;
  let goodFrames = 0;
  for (let i = 0; i < frameCount; i += 1) {
    if (frameAreaAt(bytes, frameMetaOffset + i * 12) > 0) goodFrames += 1;
  }
  if (goodFrames === 0 || goodFrames * 2 < frameCount) return null;
  return {
    headerPos: pos,
    fps,
    flags,
    width,
    height,
    frameCount,
    frameMetaOffset,
    bitmapOffset,
  };
}

function findMainHeader(
  bytes: Uint8Array,
  paletteEnd: number,
  paletteCount: number,
  streamCount: number,
  compressed: boolean,
): ParsedMainHeader | null {
  if (!compressed) return tryParseMainHeader(bytes, paletteEnd, false);
  const tableStart = paletteEnd + 4 + (paletteCount % 4);
  const tableEnd = tableStart + streamCount * 12;
  const variant = paletteCount % 4;
  const isVariantC = variant === 3 || (variant === 2 && streamCount > 2);
  const candidates =
    variant <= 1
      ? [tableEnd]
      : isVariantC
        ? [tableEnd - 4, tableEnd - 2, tableEnd]
        : [tableEnd - 2, tableEnd, tableEnd - 4];
  for (const candidate of candidates) {
    const header = tryParseMainHeader(bytes, candidate, true);
    if (header) return header;
  }
  return null;
}

function readCompressedStreams(
  bytes: Uint8Array,
  paletteEnd: number,
  paletteCount: number,
  streamCount: number,
  bitmapOffset: number,
  frameMetaOffset: number,
  frameCount: number,
): CompressedStream[] | null {
  if (streamCount <= 0 || streamCount > 128) return null;
  const tableStart = paletteEnd + 4 + (paletteCount % 4);
  const tableEnd = tableStart + streamCount * 12;
  if (tableEnd > bytes.length) return null;
  const totalCompressed = bytes.length - bitmapOffset;
  if (totalCompressed <= 0) return null;
  const streams: CompressedStream[] = [];
  const variant = paletteCount % 4;
  const isVariantB = variant === 2 && streamCount <= 2;
  const isVariantC = variant === 3 || (variant === 2 && streamCount > 2);

  const maxNeededByStream = new Array<number>(streamCount).fill(0);
  for (let i = 0; i < frameCount; i += 1) {
    const entry = frameMetaOffset + i * 12;
    if (entry + 12 > bytes.length) return null;
    const bitmapWord = readU32(bytes, entry);
    const streamIndex = (bitmapWord >>> 24) & 0xff;
    if (streamIndex >= streamCount) return null;
    const pixelOffset = bitmapWord & 0xffffff;
    const left = readU16(bytes, entry + 4);
    const top = readU16(bytes, entry + 6);
    const right = readU16(bytes, entry + 8);
    const bottom = readU16(bytes, entry + 10);
    if (right > left && bottom > top) {
      const end = pixelOffset + (right - left) * (bottom - top);
      if (end > maxNeededByStream[streamIndex]) maxNeededByStream[streamIndex] = end;
    }
  }

  if (variant <= 1) {
    for (let i = 0; i < streamCount; i += 1) {
      const entry = tableStart + i * 12;
      const offset = readU32(bytes, entry);
      const decodedLength = readU32(bytes, entry + 8);
      const nextOffset = i + 1 < streamCount ? readU32(bytes, tableStart + (i + 1) * 12) : totalCompressed;
      if (nextOffset <= offset || nextOffset > totalCompressed) return null;
      streams.push({
        payload: bytes.slice(bitmapOffset + offset, bitmapOffset + nextOffset),
        decodedLength: decodedLength > 0 ? decodedLength : maxNeededByStream[i],
        decoded: null,
      });
    }
    return streams;
  }

  if (isVariantB) {
    let offset = 0;
    for (let i = 0; i < streamCount; i += 1) {
      const entry = tableStart + i * 12;
      const decodedLength = readU32(bytes, entry + 4);
      // Some encoders put the compressed size in the high half of the third
      // word. A bogus span is harmless on the last stream because the
      // decompressor stops at decodedLength, so fall back to the remaining
      // bytes rather than rejecting a sprite that decodes cleanly.
      let size = readU32(bytes, entry + 8);
      if (size > totalCompressed && (size & 0xffff) === 0 && (size >>> 16) <= totalCompressed) {
        size >>>= 16;
      }
      if (size <= 0 || offset + size > totalCompressed) size = totalCompressed - offset;
      streams.push({
        // Hand the decompressor the rest of the blob. Slicing to a short
        // compressedSize truncates streams whose matches expand past it.
        payload: bytes.slice(bitmapOffset + offset),
        decodedLength: decodedLength > 0 ? decodedLength : maxNeededByStream[i],
        decoded: null,
      });
      offset += size;
    }
    return streams;
  }

  if (!isVariantC) return null;
  let offset = 0;
  for (let i = 0; i < streamCount; i += 1) {
    const entry = tableStart + i * 12;
    const decodedLength = readU32(bytes, entry + 4);
    const nextOffset = i + 1 < streamCount ? readU32(bytes, entry + 8) : totalCompressed;
    if (nextOffset <= offset || nextOffset > totalCompressed) return null;
    streams.push({
      payload: bytes.slice(bitmapOffset + offset, bitmapOffset + nextOffset),
      decodedLength: decodedLength > 0 ? decodedLength : maxNeededByStream[i],
      decoded: null,
    });
    offset = nextOffset;
  }
  return streams;
}

/**
 * Decode a WA `.spr` file into raw indexed bitmaps. Returns null for
 * malformed data.
 */
export function decodeWaSpr(bytes: Uint8Array): DecodedWaSpr | null {
  if (!isSprMagic(bytes) || bytes.length < 12) return null;

  const headerFlags = readU16(bytes, 8);
  const compressed = (headerFlags & 0x4000) !== 0;
  const paletteCount = readU16(bytes, 10);
  const paletteOffset = 12;
  const paletteEnd = paletteOffset + paletteCount * 3;
  if (bytes.length < paletteEnd) return null;
  const palette = paletteCount > 0 ? bytes.slice(paletteOffset, paletteEnd) : null;

  let streamCount = 0;
  if (compressed) {
    if (paletteEnd + 4 > bytes.length) return null;
    streamCount = readU32(bytes, paletteEnd);
  }

  const header = findMainHeader(bytes, paletteEnd, paletteCount, streamCount, compressed);
  if (!header) return null;

  let streams: CompressedStream[] | null = null;
  if (compressed) {
    streams = readCompressedStreams(
      bytes,
      paletteEnd,
      paletteCount,
      streamCount,
      header.bitmapOffset,
      header.frameMetaOffset,
      header.frameCount,
    );
    if (!streams) return null;
  }

  const getStream = (index: number): Uint8Array | null => {
    if (!streams || index < 0 || index >= streams.length) return null;
    const stream = streams[index];
    if (stream.decoded) return stream.decoded;
    const decoded = decompressSpriteStream(
      stream.payload,
      stream.decodedLength > 0 ? stream.decodedLength : stream.payload.length * 16,
    );
    if (!decoded) return null;
    stream.decoded = decoded;
    return decoded;
  };

  const frames: DecodedWaSprFrame[] = [];
  for (let i = 0; i < header.frameCount; i += 1) {
    const entry = header.frameMetaOffset + i * 12;
    if (entry + 12 > bytes.length) continue;
    const bitmapWord = readU32(bytes, entry);
    const left = readU16(bytes, entry + 4);
    const top = readU16(bytes, entry + 6);
    const right = readU16(bytes, entry + 8);
    const bottom = readU16(bytes, entry + 10);
    const frameWidth = right - left;
    const frameHeight = bottom - top;
    if (frameWidth <= 0 || frameHeight <= 0) continue;

    let pixels: Uint8Array | null = null;
    if (compressed) {
      const streamIndex = (bitmapWord >>> 24) & 0xff;
      const pixelOffset = bitmapWord & 0xffffff;
      const stream = getStream(streamIndex);
      const size = frameWidth * frameHeight;
      if (stream && pixelOffset + size <= stream.length) {
        pixels = stream.slice(pixelOffset, pixelOffset + size);
      }
    } else {
      pixels = decodeFramePixels(bytes, header.bitmapOffset, bitmapWord, frameWidth, frameHeight);
    }
    if (!pixels) continue;
    frames.push({ left, top, width: frameWidth, height: frameHeight, pixels });
  }

  if (frames.length === 0) return null;
  return {
    width: header.width,
    height: header.height,
    fps: header.fps,
    flags: header.flags,
    headerFlags,
    palette,
    frames,
  };
}

/**
 * A packed sheet made from every decoded frame plus the source rect for each
 * cell. Frames are laid out left to right and wrapped into rows so a long
 * animation never exceeds the browser's maximum canvas dimension.
 */
export interface WaSprSheet {
  canvas: HTMLCanvasElement;
  frames: { x: number; y: number; w: number; h: number }[];
  fps: number;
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

function packFrames(frames: DecodedWaSprFrame[]): { x: number; y: number; w: number; h: number }[] {
  const cells: { x: number; y: number; w: number; h: number }[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const frame of frames) {
    if (x > 0 && x + frame.width > MAX_SHEET_WIDTH) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    cells.push({ x, y, w: frame.width, h: frame.height });
    x += frame.width;
    rowHeight = Math.max(rowHeight, frame.height);
  }
  return cells;
}

export function sprToSheet(spr: DecodedWaSpr): WaSprSheet {
  const cells = packFrames(spr.frames);
  const width = Math.max(1, Math.min(MAX_SHEET_WIDTH, cells.reduce((max, cell) => Math.max(max, cell.x + cell.w), 0)));
  const height = Math.max(1, Math.min(MAX_SHEET_HEIGHT, cells.reduce((max, cell) => Math.max(max, cell.y + cell.h), 0)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const frames: WaSprSheet['frames'] = [];
  if (!ctx) return { canvas, frames, fps: spr.fps };

  const entries = spr.palette ? Math.floor(spr.palette.length / 3) : 0;
  for (let i = 0; i < spr.frames.length; i += 1) {
    const source = spr.frames[i];
    const cell = cells[i];
    if (cell.x + cell.w > width || cell.y + cell.h > height) continue;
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
    ctx.putImageData(imageData, cell.x, cell.y);
    frames.push({ x: cell.x, y: cell.y, w: cell.w, h: cell.h });
  }
  return { canvas, frames, fps: spr.fps };
}
