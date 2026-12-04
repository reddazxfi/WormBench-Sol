import type { StageTheme } from '../../stage/types';
import { parseWaDir } from './readDir';
import { decodeWaImg, imgToCanvas } from './readImg';
import { decodeWaSpr, sprToSheet } from './readSpr';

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
): ReturnType<typeof sprToSheet> | undefined {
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
    back2Sheet: back2?.canvas,
    back2Frames: back2?.frames,
    back2Fps: back2?.fps,
    frontSheet: front?.canvas,
    frontFrames: front?.frames,
    frontFps: front?.fps,
    debrisSheet: debris?.canvas,
    debrisFrames: debris?.frames,
    debrisFps: debris?.fps,
    terrainTile,
    soilTile,
    grassStrip,
    bridgeLeft,
    bridgeMid,
    bridgeRight,
    waterColor: sampleWaterColor(waterDirBytes),
    gridColor: 'rgba(148, 163, 184, 0.08)',
  };
}
