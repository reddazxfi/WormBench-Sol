import type {
  StagePropAsset,
  StageSpriteFrame,
  StageTheme,
  StageWaterBubbleSprite,
} from '../../stage/types';
import { assetUrl } from '../assetUrl';
import { loadWaLevelTheme } from './readLevelTheme';
import { loadWaMapPng } from './readMapPng';
import { chromaKeyImageFile } from './chromaKey';

const DB_NAME = 'wf_stage_themes_v1';
const STORE_NAME = 'themes';
const ICON_STORE = 'wa_icons';
const ACTIVE_THEME_KEY = 'wf_active_stage_theme';

export const SOL_COSMOS_THEME: StageTheme = {
  id: 'builtin:sol_cosmos',
  name: 'Sol Cosmos',
  source: 'builtin',
  attribution: 'Midnight cosmos backdrop',
  skyTop: '#071222',
  skyMid: '#0d1e36',
  skyBottom: '#152c4e',
  isNight: true,
  terrainColor: '#162844',
  terrainCrustColor: '#38bdf8',
  soilColor: '#0c192d',
  waterColor: '#0e294b',
  gridColor: 'rgba(125, 211, 252, 0.08)',
};

export const SOL_DAYLIGHT_THEME: StageTheme = {
  id: 'builtin:sol_daylight',
  name: 'Sol Daylight',
  source: 'builtin',
  attribution: 'Daylight high-contrast backdrop',
  skyTop: '#bae6fd',
  skyMid: '#e0f2fe',
  skyBottom: '#f0f9ff',
  isNight: false,
  terrainColor: '#44403c',
  terrainCrustColor: '#65a30d',
  soilColor: '#292524',
  waterColor: '#0284c7',
  gridColor: 'rgba(2, 119, 189, 0.09)',
};

export const BUILTIN_STAGE_THEMES: StageTheme[] = [
  SOL_COSMOS_THEME,
  SOL_DAYLIGHT_THEME,
];

interface SerializedThemeRecord {
  id: string;
  name: string;
  source: 'user-wa-dir' | 'user-map-png';
  attribution?: string;
  waterColor: string;
  waterPng?: Blob;
  waterFrames?: StageSpriteFrame[];
  waterFps?: number;
  waterFlags?: number;
  waterCellW?: number;
  waterCellH?: number;
  waterBubbles?: ({
    png: Blob;
    frames: StageSpriteFrame[];
    fps?: number;
    flags?: number;
    cellW?: number;
    cellH?: number;
  } | null)[];
  gridColor: string;
  isNight?: boolean;
  skyPng?: Blob;
  backdropPng?: Blob;
  backdropFrames?: StageSpriteFrame[];
  backdropFps?: number;
  backdropFlags?: number;
  backdropCellW?: number;
  backdropCellH?: number;
  back2Png?: Blob;
  back2Frames?: StageSpriteFrame[];
  back2Fps?: number;
  back2Flags?: number;
  back2CellW?: number;
  back2CellH?: number;
  frontPng?: Blob;
  frontFrames?: StageSpriteFrame[];
  frontFps?: number;
  frontFlags?: number;
  frontCellW?: number;
  frontCellH?: number;
  debrisPng?: Blob;
  debrisFrames?: StageSpriteFrame[];
  debrisFps?: number;
  debrisFlags?: number;
  debrisCellW?: number;
  debrisCellH?: number;
  terrainPng?: Blob;
  soilPng?: Blob;
  grassPng?: Blob;
  bridgeLeftPng?: Blob;
  bridgeMidPng?: Blob;
  bridgeRightPng?: Blob;
  mapPng?: Blob;
  props?: {
    name: string;
    png: Blob;
    inf?: [number, number, number, number, number, number];
    mirrored?: boolean;
  }[];
}

function openThemeDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(ICON_STORE)) {
        db.createObjectStore(ICON_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function canvasToBlob(canvas?: HTMLCanvasElement): Promise<Blob | undefined> {
  if (!canvas) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? undefined), 'image/png');
  });
}

async function blobToCanvas(blob?: Blob): Promise<HTMLCanvasElement | undefined> {
  if (!blob) return undefined;
  const bitmap = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  const ctx = c.getContext('2d');
  if (ctx) ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return c;
}

async function loadImageUrlToCanvas(url: string): Promise<HTMLCanvasElement | undefined> {
  try {
    const res = await fetch(url);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return await blobToCanvas(blob);
  } catch {
    return undefined;
  }
}

export interface BundledWaWater {
  color: string;
  canvas: HTMLCanvasElement;
  frames: StageSpriteFrame[];
  fps: number;
  flags: number;
  cellW: number;
  cellH: number;
  bubbles: (StageWaterBubbleSprite | null)[];
}

const BUNDLED_WATER_BASE = 'assets/wa-water/';
const BUNDLED_WATER_WAVE_W = 256;
const BUNDLED_WATER_WAVE_H = 48;
const BUNDLED_WATER_WAVE_FRAMES = 12;
const BUNDLED_WATER_BUBBLE_CELL = 60;
const BUNDLED_WATER_BUBBLE_FRAMES = 16;

let bundledWaWater: BundledWaWater | null = null;
let bundledWaWaterPromise: Promise<BundledWaWater | null> | null = null;

function verticalStripFrames(
  width: number,
  height: number,
  frameCount: number,
): StageSpriteFrame[] {
  const frames: StageSpriteFrame[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    frames.push({
      x: 0,
      y: i * height,
      w: width,
      h: height,
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      cellW: width,
      cellH: height,
    });
  }
  return frames;
}

async function loadBundledBubble(file: string): Promise<StageWaterBubbleSprite | null> {
  const sheet = await loadImageUrlToCanvas(assetUrl(`${BUNDLED_WATER_BASE}${file}`));
  if (
    !sheet ||
    sheet.width !== BUNDLED_WATER_BUBBLE_CELL ||
    sheet.height < BUNDLED_WATER_BUBBLE_CELL * BUNDLED_WATER_BUBBLE_FRAMES
  ) {
    return null;
  }
  return {
    sheet,
    frames: verticalStripFrames(
      BUNDLED_WATER_BUBBLE_CELL,
      BUNDLED_WATER_BUBBLE_CELL,
      BUNDLED_WATER_BUBBLE_FRAMES,
    ),
    fps: 25,
    flags: 1,
    cellW: BUNDLED_WATER_BUBBLE_CELL,
    cellH: BUNDLED_WATER_BUBBLE_CELL,
  };
}

async function loadBundledFillColor(): Promise<string> {
  const fill = await loadImageUrlToCanvas(assetUrl(`${BUNDLED_WATER_BASE}blue_fill.png`));
  if (fill) {
    const ctx = fill.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      const px = ctx.getImageData(0, 0, 1, 1).data;
      if (px[3] > 0) return `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
    }
  }
  return 'rgb(50, 59, 126)';
}

/**
 * Loads the stock Worms Armageddon Blue water graphics converted from
 * `water.dir` (classic WA `layer\layer.spr`, `bubble1..3.spr`, `fill.img`)
 * into vertical-strip PNGs. Used only when a theme has no own `water.dir`.
 */
export function loadBundledWaWater(): Promise<BundledWaWater | null> {
  if (!bundledWaWaterPromise) {
    bundledWaWaterPromise = (async () => {
      const [wave, color, bubble1, bubble2, bubble3] = await Promise.all([
        loadImageUrlToCanvas(assetUrl(`${BUNDLED_WATER_BASE}blue_layer.png`)),
        loadBundledFillColor(),
        loadBundledBubble('blue_bubble1.png'),
        loadBundledBubble('blue_bubble2.png'),
        loadBundledBubble('blue_bubble3.png'),
      ]);
      if (
        !wave ||
        wave.width !== BUNDLED_WATER_WAVE_W ||
        wave.height < BUNDLED_WATER_WAVE_H * BUNDLED_WATER_WAVE_FRAMES
      ) {
        return null;
      }
      return {
        color,
        canvas: wave,
        frames: verticalStripFrames(
          BUNDLED_WATER_WAVE_W,
          BUNDLED_WATER_WAVE_H,
          BUNDLED_WATER_WAVE_FRAMES,
        ),
        fps: 0,
        flags: 0,
        cellW: BUNDLED_WATER_WAVE_W,
        cellH: BUNDLED_WATER_WAVE_H,
        bubbles: [bubble1, bubble2, bubble3],
      };
    })()
      .then((water) => {
        bundledWaWater = water;
        return water;
      })
      .catch(() => {
        bundledWaWater = null;
        return null;
      });
  }
  return bundledWaWaterPromise;
}

/**
 * Attaches the stock WA Blue water graphics only when the theme has no real
 * `water.dir` sheet, covering built-ins, PNG maps, and levels without water.
 */
export function applyBundledWaWater(theme: StageTheme): StageTheme {
  const water = bundledWaWater;
  if (!water || (theme.waterSheet && theme.waterFrames && theme.waterFrames.length > 0)) {
    return theme;
  }
  return {
    ...theme,
    waterColor: water.color,
    waterSheet: water.canvas,
    waterFrames: water.frames,
    waterFps: water.fps,
    waterFlags: water.flags,
    waterCellW: water.cellW,
    waterCellH: water.cellH,
    waterBubbles: water.bubbles.some(Boolean) ? water.bubbles : undefined,
  };
}

export async function probeCommunityLowpolyTheme(): Promise<StageTheme | null> {
  try {
    const base = assetUrl('assets/stage-themes/lowpoly/');
    const res = await fetch(`${base}theme.json`);
    if (!res.ok) return null;
    const meta = (await res.json()) as {
      name?: string;
      attribution?: string;
      waterColor?: string;
      files?: Record<string, string>;
    };
    const files = meta.files ?? {};
    const [skyCanvas, terrainTile, soilTile, grassStrip, bridgeLeft, bridgeMid, bridgeRight] =
      await Promise.all([
        files.sky ? loadImageUrlToCanvas(`${base}${files.sky}`) : Promise.resolve(undefined),
        files.terrain ? loadImageUrlToCanvas(`${base}${files.terrain}`) : Promise.resolve(undefined),
        files.soil ? loadImageUrlToCanvas(`${base}${files.soil}`) : Promise.resolve(undefined),
        files.grass ? loadImageUrlToCanvas(`${base}${files.grass}`) : Promise.resolve(undefined),
        files.bridgeLeft ? loadImageUrlToCanvas(`${base}${files.bridgeLeft}`) : Promise.resolve(undefined),
        files.bridgeMid ? loadImageUrlToCanvas(`${base}${files.bridgeMid}`) : Promise.resolve(undefined),
        files.bridgeRight ? loadImageUrlToCanvas(`${base}${files.bridgeRight}`) : Promise.resolve(undefined),
      ]);
    await loadBundledWaWater();
    return applyBundledWaWater({
      id: 'community:lowpoly',
      name: meta.name || 'Lowpoly',
      source: 'community',
      attribution: meta.attribution,
      skyCanvas,
      terrainTile,
      soilTile,
      grassStrip,
      bridgeLeft,
      bridgeMid,
      bridgeRight,
      waterColor: meta.waterColor || '#1e3a5f',
      gridColor: 'rgba(148, 163, 184, 0.08)',
    });
  } catch {
    return null;
  }
}

export async function saveUserStageTheme(theme: StageTheme): Promise<void> {
  if (theme.source !== 'user-wa-dir' && theme.source !== 'user-map-png') return;
  try {
    const db = await openThemeDb();
    const record: SerializedThemeRecord = {
      id: theme.id,
      name: theme.name,
      source: theme.source,
      attribution: theme.attribution,
      waterColor: theme.waterColor,
      waterPng: await canvasToBlob(theme.waterSheet),
      waterFrames: theme.waterFrames,
      waterFps: theme.waterFps,
      waterFlags: theme.waterFlags,
      waterCellW: theme.waterCellW,
      waterCellH: theme.waterCellH,
      waterBubbles: theme.waterBubbles
        ? await Promise.all(
            theme.waterBubbles.map(async (bubble) => {
              if (!bubble) return null;
              const png = await canvasToBlob(bubble.sheet);
              return png
                ? {
                    png,
                    frames: bubble.frames,
                    fps: bubble.fps,
                    flags: bubble.flags,
                    cellW: bubble.cellW,
                    cellH: bubble.cellH,
                  }
                : null;
            }),
          )
        : undefined,
      gridColor: theme.gridColor,
      isNight: theme.isNight,
      skyPng: await canvasToBlob(theme.skyCanvas),
      backdropPng: await canvasToBlob(theme.backdropSheet),
      backdropFrames: theme.backdropFrames,
      backdropFps: theme.backdropFps,
      backdropFlags: theme.backdropFlags,
      backdropCellW: theme.backdropCellW,
      backdropCellH: theme.backdropCellH,
      back2Png: await canvasToBlob(theme.back2Sheet),
      back2Frames: theme.back2Frames,
      back2Fps: theme.back2Fps,
      back2Flags: theme.back2Flags,
      back2CellW: theme.back2CellW,
      back2CellH: theme.back2CellH,
      frontPng: await canvasToBlob(theme.frontSheet),
      frontFrames: theme.frontFrames,
      frontFps: theme.frontFps,
      frontFlags: theme.frontFlags,
      frontCellW: theme.frontCellW,
      frontCellH: theme.frontCellH,
      debrisPng: await canvasToBlob(theme.debrisSheet),
      debrisFrames: theme.debrisFrames,
      debrisFps: theme.debrisFps,
      debrisFlags: theme.debrisFlags,
      debrisCellW: theme.debrisCellW,
      debrisCellH: theme.debrisCellH,
      terrainPng: await canvasToBlob(theme.terrainTile),
      soilPng: await canvasToBlob(theme.soilTile),
      grassPng: await canvasToBlob(theme.grassStrip),
      bridgeLeftPng: await canvasToBlob(theme.bridgeLeft),
      bridgeMidPng: await canvasToBlob(theme.bridgeMid),
      bridgeRightPng: await canvasToBlob(theme.bridgeRight),
      mapPng: await canvasToBlob(theme.mapCanvas),
      props: await (async () => {
        const props = theme.props;
        if (!props) return undefined;
        const out: {
          name: string;
          png: Blob;
          inf?: [number, number, number, number, number, number];
          mirrored?: boolean;
        }[] = [];
        for (const p of props) {
          const png = await canvasToBlob(p.canvas);
          if (png) out.push({ name: p.name, png, inf: p.inf, mirrored: p.mirrored });
        }
        return out;
      })(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    // Non-fatal: theme still works for current session
    console.warn('Failed to persist stage theme', err);
  }
}

export async function loadSavedUserStageThemes(): Promise<StageTheme[]> {
  try {
    const db = await openThemeDb();
    const rows = await new Promise<SerializedThemeRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as SerializedThemeRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    const themes = await Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        name: r.name,
        source: r.source,
        attribution: r.attribution,
        waterColor: r.waterColor,
        waterSheet: await blobToCanvas(r.waterPng),
        waterFrames: r.waterFrames,
        waterFps: r.waterFps,
        waterFlags: r.waterFlags,
        waterCellW: r.waterCellW,
        waterCellH: r.waterCellH,
        waterBubbles: r.waterBubbles
          ? await Promise.all(
              r.waterBubbles.map(async (bubble) => {
                if (!bubble) return null;
                const sheet = await blobToCanvas(bubble.png);
                return sheet
                  ? {
                      sheet,
                      frames: bubble.frames,
                      fps: bubble.fps,
                      flags: bubble.flags,
                      cellW: bubble.cellW,
                      cellH: bubble.cellH,
                    }
                  : null;
              }),
            )
          : undefined,
        gridColor: r.gridColor,
        isNight: r.isNight,
        skyCanvas: await blobToCanvas(r.skyPng),
        backdropSheet: await blobToCanvas(r.backdropPng),
        backdropFrames: r.backdropFrames,
        backdropFps: r.backdropFps,
        backdropFlags: r.backdropFlags,
        backdropCellW: r.backdropCellW,
        backdropCellH: r.backdropCellH,
        back2Sheet: await blobToCanvas(r.back2Png),
        back2Frames: r.back2Frames,
        back2Fps: r.back2Fps,
        back2Flags: r.back2Flags,
        back2CellW: r.back2CellW,
        back2CellH: r.back2CellH,
        frontSheet: await blobToCanvas(r.frontPng),
        frontFrames: r.frontFrames,
        frontFps: r.frontFps,
        frontFlags: r.frontFlags,
        frontCellW: r.frontCellW,
        frontCellH: r.frontCellH,
        debrisSheet: await blobToCanvas(r.debrisPng),
        debrisFrames: r.debrisFrames,
        debrisFps: r.debrisFps,
        debrisFlags: r.debrisFlags,
        debrisCellW: r.debrisCellW,
        debrisCellH: r.debrisCellH,
        terrainTile: await blobToCanvas(r.terrainPng),
        soilTile: await blobToCanvas(r.soilPng),
        grassStrip: await blobToCanvas(r.grassPng),
        bridgeLeft: await blobToCanvas(r.bridgeLeftPng),
        bridgeMid: await blobToCanvas(r.bridgeMidPng),
        bridgeRight: await blobToCanvas(r.bridgeRightPng),
        mapCanvas: await blobToCanvas(r.mapPng),
        props: await (async () => {
          const props = r.props;
          if (!props) return undefined;
          const out: StagePropAsset[] = [];
          for (const p of props) {
            const canvas = await blobToCanvas(p.png);
            if (canvas) out.push({ name: p.name, canvas, inf: p.inf, mirrored: p.mirrored });
          }
          return out;
        })(),
      })),
    );
    await loadBundledWaWater();
    return themes.map(applyBundledWaWater);
  } catch {
    return [];
  }
}

export async function deleteUserStageTheme(id: string): Promise<void> {
  try {
    const db = await openThemeDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export function getSavedActiveThemeId(isDark: boolean): string {
  try {
    const saved = localStorage.getItem(ACTIVE_THEME_KEY);
    if (saved) return saved;
  } catch {
    // ignore
  }
  return isDark ? SOL_COSMOS_THEME.id : SOL_DAYLIGHT_THEME.id;
}

export function setSavedActiveThemeId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_THEME_KEY, id);
  } catch {
    // ignore
  }
}

async function disambiguateThemeIds(incoming: StageTheme[]): Promise<StageTheme[]> {
  if (incoming.length === 0) return incoming;
  const existing = await loadSavedUserStageThemes();
  const usedIds = new Set(existing.map((t) => t.id));
  return incoming.map((theme) => {
    if (!usedIds.has(theme.id)) {
      usedIds.add(theme.id);
      return theme;
    }
    let idx = 2;
    while (usedIds.has(`${theme.id}-${idx}`)) idx += 1;
    const nextId = `${theme.id}-${idx}`;
    const nextName = `${theme.name} (${idx})`;
    usedIds.add(nextId);
    return { ...theme, id: nextId, name: nextName };
  });
}

/**
 * Ingest a list of dropped/picked files (a WA theme folder with `level.dir` +
 * optional `water.dir`, a standalone `level.dir`, or a WA PNG image map).
 */
export async function importStageThemeFiles(files: File[]): Promise<StageTheme[]> {
  const results: StageTheme[] = [];
  const dirGroups = new Map<string, { level?: File; water?: File; label: string }>();
  const relPath = (file: File): string =>
    ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, '/');
  const standardWaterFile =
    files.find((f) => /(?:^|\/)gfx\/water\.dir$/i.test(relPath(f))) ??
    files.find((f) => /(?:^|\/)water\/blue\/water\.dir$/i.test(relPath(f))) ??
    files.find((f) => /(?:^|\/)water\/blue2\/water\.dir$/i.test(relPath(f)));

  for (const file of files) {
    const rel = relPath(file);
    const lower = rel.toLowerCase();

    if (lower.endsWith('level.dir') || lower.endsWith('water.dir')) {
      const parts = rel.split(/[\\/]/);
      const folder = parts.length >= 2 ? parts[parts.length - 2] : file.name.replace(/\.dir$/i, '');
      const groupKey = parts.slice(0, -1).join('/') || 'root';
      const cur = dirGroups.get(groupKey) ?? { label: folder || 'WA Level' };
      if (lower.endsWith('level.dir')) cur.level = file;
      else cur.water = file;
      dirGroups.set(groupKey, cur);
    } else if (/\.png$/i.test(file.name)) {
      results.push(await loadWaMapPng(file));
    }
  }

  const standardWaterBytes = standardWaterFile
    ? new Uint8Array(await standardWaterFile.arrayBuffer())
    : undefined;
  for (const group of dirGroups.values()) {
    if (!group.level) continue;
    const levelBytes = new Uint8Array(await group.level.arrayBuffer());
    const waterBytes = group.water
      ? new Uint8Array(await group.water.arrayBuffer())
      : standardWaterBytes;
    const label = group.label === 'root' || group.label.toLowerCase() === 'level' ? 'WA Level' : group.label;
    results.push(loadWaLevelTheme(label, levelBytes, waterBytes));
  }

  const unique = await disambiguateThemeIds(results);
  for (const theme of unique) {
    await saveUserStageTheme(theme);
  }
  await loadBundledWaWater();
  return unique.map(applyBundledWaWater);
}

/**
 * Import local preview-only WA weapon icon PNGs (e.g. `Weapon Icons/*.png`),
 * stripping the solid background key color so stock icons display transparently.
 */
export async function importLocalWaIcons(files: File[]): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const file of files) {
    if (!/\.png$/i.test(file.name)) continue;
    const base = file.name.replace(/\.png$/i, '').toLowerCase();
    const url = await chromaKeyImageFile(file);
    if (url) map[base] = url;
  }
  try {
    const db = await openThemeDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ICON_STORE, 'readwrite');
      const store = tx.objectStore(ICON_STORE);
      for (const [key, url] of Object.entries(map)) {
        store.put({ key, url });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
  return map;
}

export async function loadSavedWaIcons(): Promise<Record<string, string>> {
  try {
    const db = await openThemeDb();
    const rows = await new Promise<{ key: string; url: string }[]>((resolve, reject) => {
      const tx = db.transaction(ICON_STORE, 'readonly');
      const req = tx.objectStore(ICON_STORE).getAll();
      req.onsuccess = () => resolve((req.result as { key: string; url: string }[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    const map: Record<string, string> = {};
    for (const r of rows) {
      map[r.key] = r.url;
    }
    return map;
  } catch {
    return {};
  }
}

export interface DesktopWaLevelEntry {
  name: string;
  levelPath: string;
  waterPath?: string;
}

/**
 * Tauri desktop helper: lets the user pick `D:\Worms Armageddon\DATA\Level`
 * and lists all level folders containing a `level.dir` file.
 */
function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function browseDesktopWaLevelFolder(): Promise<DesktopWaLevelEntry[]> {
  if (!isTauriRuntime()) return [];
  const [{ open: openDialog }, { readDir: tauriReadDir }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs'),
  ]);
  const chosen = await openDialog({
    directory: true,
    multiple: false,
    title: 'Select Worms Armageddon DATA/Level folder',
  });
  if (!chosen || typeof chosen !== 'string') return [];

  const entries = await tauriReadDir(chosen);
  const out: DesktopWaLevelEntry[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory || !entry.name) continue;
    const subPath = `${chosen}\\${entry.name}`;
    try {
      const children = await tauriReadDir(subPath);
      const levelEntry = children.find((c) => c.name?.toLowerCase() === 'level.dir');
      if (!levelEntry || !levelEntry.name) continue;
      const waterEntry = children.find((c) => c.name?.toLowerCase() === 'water.dir');
      out.push({
        name: entry.name,
        levelPath: `${subPath}\\${levelEntry.name}`,
        waterPath: waterEntry?.name ? `${subPath}\\${waterEntry.name}` : undefined,
      });
    } catch {
      // Skip unreadable subfolders
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

function desktopDirName(path: string): string {
  const idx = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return idx >= 0 ? path.slice(0, idx) : '';
}

/**
 * Standard WA water fallbacks when a level folder has no `water.dir`: classic
 * WA keeps it at `DATA/Gfx/Water.dir`, while Remastered keeps the colour
 * variants under `DATA/Water/<name>/Water.dir`.
 */
function desktopStandardWaterCandidates(levelPath: string): string[] {
  const levelDir = desktopDirName(levelPath);
  const levelRoot = desktopDirName(levelDir);
  const dataRoot = desktopDirName(levelRoot);
  if (!dataRoot) return [];
  const sep = levelPath.includes('\\') ? '\\' : '/';
  return [
    [dataRoot, 'Gfx', 'Water.dir'].join(sep),
    [dataRoot, 'Water', 'Blue', 'Water.dir'].join(sep),
    [dataRoot, 'Water', 'Blue2', 'Water.dir'].join(sep),
  ];
}

export async function loadDesktopWaLevel(entry: DesktopWaLevelEntry): Promise<StageTheme> {
  const { readFile: tauriReadFile } = await import('@tauri-apps/plugin-fs');
  const levelBytes = await tauriReadFile(entry.levelPath);
  let waterBytes: Uint8Array | undefined;
  if (entry.waterPath) {
    try {
      waterBytes = await tauriReadFile(entry.waterPath);
    } catch {
      waterBytes = undefined;
    }
  }
  if (!waterBytes) {
    for (const candidate of desktopStandardWaterCandidates(entry.levelPath)) {
      try {
        waterBytes = await tauriReadFile(candidate);
        break;
      } catch {
        // Try the next standard water location.
      }
    }
  }
  const theme = loadWaLevelTheme(entry.name, levelBytes, waterBytes);
  const [unique] = await disambiguateThemeIds([theme]);
  await saveUserStageTheme(unique);
  await loadBundledWaWater();
  return applyBundledWaWater(unique);
}
