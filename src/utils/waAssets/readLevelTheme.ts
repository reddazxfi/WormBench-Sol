import type { StagePropAsset, StageTheme } from '../../stage/types';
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
  const backdrop = decodeEntrySpriteSheet(entries, 'back.spr');
  const debris = decodeEntrySpriteSheet(entries, 'debris.spr');
  const terrainTile = decodeEntryCanvas(entries, 'text.img');
  const soilTile = decodeEntryCanvas(entries, 'soil.img');
  const grassStrip = decodeEntryCanvas(entries, 'grass.img');
  const bridgeLeft = decodeEntryCanvas(entries, 'bridge-l.img');
  const bridgeMid = decodeEntryCanvas(entries, 'bridge.img');
  const bridgeRight = decodeEntryCanvas(entries, 'bridge-r.img');

  const props: StagePropAsset[] = [];
  const indexBytes = entries.get('index.txt');
  if (indexBytes) {
    const text = new TextDecoder('latin1').decode(indexBytes);
    const names = text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    // Pick a balanced spread of up to 5 scenic background props
    const step = Math.max(1, Math.floor(names.length / 5));
    for (let i = 0; i < names.length && props.length < 5; i += step) {
      const propName = names[i];
      const propCanvas = decodeEntryCanvas(entries, `${propName}.img`);
      if (propCanvas) {
        props.push({ name: propName, canvas: propCanvas });
      }
    }
  }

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
    debrisSheet: debris?.canvas,
    debrisFrames: debris?.frames,
    terrainTile,
    soilTile,
    grassStrip,
    bridgeLeft,
    bridgeMid,
    bridgeRight,
    props,
    waterColor: sampleWaterColor(waterDirBytes),
    gridColor: 'rgba(148, 163, 184, 0.08)',
  };
}
