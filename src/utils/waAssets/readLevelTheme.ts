import type { StagePropAsset, StageTheme, StageWaterBubbleSprite } from '../../stage/types';
import { parseWaDir } from './readDir';
import { decodeWaImg, imgToCanvas, type DecodedWaImg } from './readImg';
import { decodeWaSpr, sprToSheet, type DecodedWaSpr, type WaSprSheet } from './readSpr';

function decodeEntryImage(
  entries: Map<string, Uint8Array>,
  name: string,
): DecodedWaImg | undefined {
  const raw = entries.get(name.toLowerCase());
  if (!raw) return undefined;
  return decodeWaImg(raw) ?? undefined;
}

/** True when any index or 1bpp bit is set in the decoded image. */
export function waImgHasVisiblePixels(img: DecodedWaImg): boolean {
  if (img.bpp !== 8) {
    const rowBytes = Math.floor((img.width + 7) / 8);
    for (let y = 0; y < img.height; y += 1) {
      const row = y * img.stride;
      for (let x = 0; x < rowBytes; x += 1) {
        if (img.pixels[row + x] !== 0) return true;
      }
    }
    return false;
  }
  for (let y = 0; y < img.height; y += 1) {
    const row = y * img.stride;
    for (let x = 0; x < img.width; x += 1) {
      if (img.pixels[row + x] !== 0) return true;
    }
  }
  return false;
}

/**
 * True when grass.img has any opaque pixel in its 0..127 top/root fringe
 * columns. A strip with only the 128..135 fill swatch is a placeholder.
 */
export function waGrassHasFringe(img: DecodedWaImg): boolean {
  if (img.bpp !== 8) return waImgHasVisiblePixels(img);
  const fringeCols = Math.min(128, img.width);
  for (let y = 0; y < img.height; y += 1) {
    const row = y * img.stride;
    for (let x = 0; x < fringeCols; x += 1) {
      if (img.pixels[row + x] !== 0) return true;
    }
  }
  return false;
}

/** Reads the first solid colour from grass.img columns 128..135. */
export function sampleWaGrassFillColor(img: DecodedWaImg): string | undefined {
  if (img.bpp !== 8 || img.width <= 128) return undefined;
  const last = Math.min(img.width, 136);
  for (let y = 0; y < img.height; y += 1) {
    const row = y * img.stride;
    for (let x = 128; x < last; x += 1) {
      const index = img.pixels[row + x];
      if (index === 0) continue;
      const palette = img.palette;
      if (palette && index * 3 <= palette.length) {
        const offset = (index - 1) * 3;
        return `rgb(${palette[offset]}, ${palette[offset + 1]}, ${palette[offset + 2]})`;
      }
      return `rgb(${index}, ${index}, ${index})`;
    }
  }
  return undefined;
}

function decodeEntryCanvas(
  entries: Map<string, Uint8Array>,
  name: string,
): HTMLCanvasElement | undefined {
  const decoded = decodeEntryImage(entries, name);
  if (!decoded) return undefined;
  return imgToCanvas(decoded);
}

function decodeVisibleEntryCanvas(
  entries: Map<string, Uint8Array>,
  name: string,
): HTMLCanvasElement | undefined {
  const decoded = decodeEntryImage(entries, name);
  if (!decoded || !waImgHasVisiblePixels(decoded)) return undefined;
  return imgToCanvas(decoded);
}

function decodeEntrySpriteSheet(
  entries: Map<string, Uint8Array>,
  name: string,
): WaSprSheet | undefined {
  const raw = entries.get(name.toLowerCase());
  if (!raw) return undefined;
  const decoded = decodeWaSpr(raw);
  if (!decoded) return undefined;
  return sprToSheet(decoded);
}

/** Reads the solid water colour from a WA `water.dir` `fill.img`. */
export function sampleWaWaterFillColor(img: DecodedWaImg | null | undefined): string | undefined {
  if (!img || img.width <= 0 || img.height <= 0) return undefined;
  const palette = img.palette;
  const entries = palette ? Math.floor(palette.length / 3) : 0;
  const readIndex = (x: number, y: number): number => {
    if (img.bpp === 8) return img.pixels[y * img.stride + x];
    const byte = img.pixels[y * img.stride + (x >> 3)];
    return (byte >> (7 - (x & 7))) & 1;
  };
  // The game samples (0, 0); scan for the first visible pixel if it is blank.
  let index = readIndex(0, 0);
  if (index === 0) {
    scan: for (let y = 0; y < img.height; y += 1) {
      for (let x = 0; x < img.width; x += 1) {
        const current = readIndex(x, y);
        if (current !== 0) {
          index = current;
          break scan;
        }
      }
    }
  }
  if (index === 0) return undefined;
  if (palette && index <= entries) {
    const p = (index - 1) * 3;
    return `rgb(${palette[p]}, ${palette[p + 1]}, ${palette[p + 2]})`;
  }
  const gray = index;
  return `rgb(${gray}, ${gray}, ${gray})`;
}

export interface DecodedWaWaterDir {
  color?: string;
  layer?: DecodedWaSpr;
  /** `bubble1..3.spr`, with `null` for missing sizes; present only when any exist. */
  bubbles?: (DecodedWaSpr | null)[];
}

/**
 * Reads the colour, wave loop and optional bubble particles from a WA
 * `water.dir` archive. The game ships either `layer\\layer.spr` (classic
 * Water.dir) or `layer.spr` (Remastered and World Party Aqua water folders).
 */
export function decodeWaWaterDir(waterBytes: Uint8Array | undefined): DecodedWaWaterDir {
  if (!waterBytes) return {};
  try {
    const entries = parseWaDir(waterBytes);
    const fillRaw = entries.get('fill.img');
    const fill = fillRaw ? decodeWaImg(fillRaw) : null;
    const color = sampleWaWaterFillColor(fill);
    const layerRaw =
      entries.get('layer\\layer.spr') ??
      entries.get('layer/layer.spr') ??
      entries.get('layer.spr');
    const layer = layerRaw ? decodeWaSpr(layerRaw) ?? undefined : undefined;
    const bubbleSprites = ['bubble1.spr', 'bubble2.spr', 'bubble3.spr'].map((name) => {
      const raw = entries.get(name);
      return raw ? decodeWaSpr(raw) : null;
    });
    const bubbles = bubbleSprites.some(Boolean) ? bubbleSprites : undefined;
    return { color, layer, bubbles };
  } catch {
    return {};
  }
}

function loadWaterAssets(waterBytes?: Uint8Array): {
  color: string;
  sheet?: WaSprSheet;
  bubbles?: (StageWaterBubbleSprite | null)[];
} {
  const decoded = decodeWaWaterDir(waterBytes);
  const bubbles = decoded.bubbles?.map((spr) => {
    if (!spr) return null;
    const sheet = sprToSheet(spr);
    return {
      sheet: sheet.canvas,
      frames: sheet.frames,
      fps: sheet.fps,
      flags: sheet.flags,
      cellW: sheet.cellW,
      cellH: sheet.cellH,
    };
  });
  return {
    color: decoded.color ?? '#16355b',
    sheet: decoded.layer ? sprToSheet(decoded.layer) : undefined,
    bubbles,
  };
}

/**
 * Parses a WA `<name>.inf` file the same way the game's `File__read_int`
 * does: six decimal integers with blanks skipped, missing values reading as 0.
 */
export function parseWaObjectInf(
  bytes: Uint8Array | undefined,
): [number, number, number, number, number, number] {
  const out = [0, 0, 0, 0, 0, 0];
  if (!bytes) return [out[0], out[1], out[2], out[3], out[4], out[5]];
  let i = 0;
  let count = 0;
  while (i < bytes.length && count < 6) {
    while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0d || bytes[i] === 0x0a)) {
      i += 1;
    }
    if (i >= bytes.length) break;
    let value = 0;
    let digits = 0;
    while (i < bytes.length && bytes[i] >= 0x30 && bytes[i] <= 0x39) {
      value = value * 10 + (bytes[i] - 0x30);
      i += 1;
      digits += 1;
    }
    out[count] = value;
    count += 1;
    if (digits === 0) break;
  }
  return [out[0], out[1], out[2], out[3], out[4], out[5]];
}

function readIndexObjectNames(entries: Map<string, Uint8Array>): string[] {
  const raw = entries.get('index.txt');
  if (!raw) return [];
  const text = new TextDecoder('latin1').decode(raw);
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const names: string[] = [];
  for (const word of words) {
    if (word === '!') break;
    names.push(word);
    if (names.length >= 32) break;
  }
  return names;
}

function loadObjects(entries: Map<string, Uint8Array>): StagePropAsset[] {
  const names = readIndexObjectNames(entries);
  if (names.length === 0) return [];
  const props: StagePropAsset[] = [];
  for (const name of names) {
    const imgBytes = entries.get(`${name.toLowerCase()}.img`);
    if (!imgBytes) continue;
    const decoded = decodeWaImg(imgBytes);
    if (!decoded) continue;
    const infBytes = entries.get(`${name.toLowerCase()}.inf`);
    const inf = parseWaObjectInf(infBytes);
    const canvas = imgToCanvas(decoded);
    props.push({ name, canvas, inf, mirrored: false });
    // WA loads each object plus its horizontally mirrored copy, swapping the
    // side location for side objects. This lets scatter/placement use both
    // orientations exactly like the game's theme object list.
    const mirroredInf: [number, number, number, number, number, number] = [
      inf[0],
      inf[1],
      inf[2],
      inf[3],
      inf[4],
      inf[5] < 2 ? inf[5] ^ 1 : inf[5],
    ];
    const mirrored = mirrorCanvas(canvas);
    props.push({ name: `${name} (mirrored)`, canvas: mirrored, inf: mirroredInf, mirrored: true });
  }
  return props;
}

function mirrorCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.translate(src.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(src, 0, 0);
  }
  return out;
}

/**
 * Clean-room loader turning a WA `level.dir` (and optional `water.dir`) into a
 * hot-swappable `StageTheme`.
 */
export function loadWaLevelTheme(
  name: string,
  levelDirBytes: Uint8Array,
  waterDirBytes?: Uint8Array,
): StageTheme {
  const entries = parseWaDir(levelDirBytes);
  const skyCanvas = decodeEntryCanvas(entries, 'gradient.img');
  // _back.spr overrides back.spr when both are present: it goes through the
  // sprite loader and may be compressed, while back.spr is loaded raw.
  const backdrop =
    decodeEntrySpriteSheet(entries, '_back.spr') ??
    decodeEntrySpriteSheet(entries, 'back.spr');
  const back2 = decodeEntrySpriteSheet(entries, 'back2.spr');
  const front = decodeEntrySpriteSheet(entries, 'front.spr');
  const debris = decodeEntrySpriteSheet(entries, 'debris.spr');
  const grassImage = decodeEntryImage(entries, 'grass.img');
  const grassFillColor = grassImage ? sampleWaGrassFillColor(grassImage) : undefined;
  const grassStrip =
    grassImage && waGrassHasFringe(grassImage) ? imgToCanvas(grassImage) : undefined;
  const terrainTile = decodeVisibleEntryCanvas(entries, 'text.img');
  const soilTile = decodeVisibleEntryCanvas(entries, 'soil.img');
  const bridgeLeft = decodeVisibleEntryCanvas(entries, 'bridge-l.img');
  const bridgeMid = decodeVisibleEntryCanvas(entries, 'bridge.img');
  const bridgeRight = decodeVisibleEntryCanvas(entries, 'bridge-r.img');
  const props = loadObjects(entries);
  const water = loadWaterAssets(waterDirBytes);

  const slug = name
    .toLowerCase()
    .replace(/#[0-9a-f]+/gi, '')
    .trim()
    .replace(/[^a-z0-9_-]+/g, '_');

  return {
    id: `wa:${slug || 'custom'}`,
    name: name.replace(/\s+#[0-9a-f]+$/i, '').trim() || name,
    source: 'user-wa-dir',
    skyCanvas,
    backdropSheet: backdrop?.canvas,
    backdropFrames: backdrop?.frames,
    backdropFps: backdrop?.fps,
    backdropFlags: backdrop?.flags,
    backdropCellW: backdrop?.cellW,
    backdropCellH: backdrop?.cellH,
    back2Sheet: back2?.canvas,
    back2Frames: back2?.frames,
    back2Fps: back2?.fps,
    back2Flags: back2?.flags,
    back2CellW: back2?.cellW,
    back2CellH: back2?.cellH,
    frontSheet: front?.canvas,
    frontFrames: front?.frames,
    frontFps: front?.fps,
    frontFlags: front?.flags,
    frontCellW: front?.cellW,
    frontCellH: front?.cellH,
    debrisSheet: debris?.canvas,
    debrisFrames: debris?.frames,
    debrisFps: debris?.fps,
    debrisFlags: debris?.flags,
    debrisCellW: debris?.cellW,
    debrisCellH: debris?.cellH,
    terrainTile,
    terrainColor: terrainTile ? undefined : grassFillColor,
    terrainCrustColor: grassStrip ? undefined : grassFillColor,
    soilTile,
    soilColor: grassFillColor,
    grassStrip,
    bridgeLeft,
    bridgeMid,
    bridgeRight,
    props: props.length > 0 ? props : undefined,
    waterColor: water.color,
    waterSheet: water.sheet?.canvas,
    waterFrames: water.sheet?.frames,
    waterFps: water.sheet?.fps,
    waterFlags: water.sheet?.flags,
    waterCellW: water.sheet?.cellW,
    waterCellH: water.sheet?.cellH,
    waterBubbles: water.bubbles,
    gridColor: 'rgba(148, 163, 184, 0.08)',
  };
}
