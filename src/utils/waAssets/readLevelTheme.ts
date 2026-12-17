import type { StagePropAsset, StageTheme } from '../../stage/types';
import { parseWaDir } from './readDir';
import { decodeWaImg, imgToCanvas } from './readImg';
import { decodeWaSpr, sprToSheet, type WaSprSheet } from './readSpr';

function decodeEntryCanvas(
  entries: Map<string, Uint8Array>,
  name: string,
): HTMLCanvasElement | undefined {
  const raw = entries.get(name.toLowerCase());
  if (!raw) return undefined;
  const decoded = decodeWaImg(raw);
  if (!decoded) return undefined;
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

function sampleWaterColor(waterBytes?: Uint8Array): string {
  if (!waterBytes) return '#16355b';
  try {
    const entries = parseWaDir(waterBytes);
    const fill = entries.get('fill.img');
    if (!fill) return '#16355b';
    const decoded = decodeWaImg(fill);
    if (!decoded) return '#16355b';
    const c = imgToCanvas(decoded);
    const ctx = c.getContext('2d');
    if (!ctx) return '#16355b';
    const px = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    if (px[3] === 0) return '#16355b';
    return `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
  } catch {
    return '#16355b';
  }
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
  const terrainTile = decodeEntryCanvas(entries, 'text.img');
  const soilTile = decodeEntryCanvas(entries, 'soil.img');
  const grassStrip = decodeEntryCanvas(entries, 'grass.img');
  const bridgeLeft = decodeEntryCanvas(entries, 'bridge-l.img');
  const bridgeMid = decodeEntryCanvas(entries, 'bridge.img');
  const bridgeRight = decodeEntryCanvas(entries, 'bridge-r.img');
  const props = loadObjects(entries);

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
    soilTile,
    grassStrip,
    bridgeLeft,
    bridgeMid,
    bridgeRight,
    props: props.length > 0 ? props : undefined,
    waterColor: sampleWaterColor(waterDirBytes),
    gridColor: 'rgba(148, 163, 184, 0.08)',
  };
}
