import { existsSync, readFileSync } from 'node:fs';
import { parseWaDir } from '../src/utils/waAssets/readDir';
import { decodeWaImg } from '../src/utils/waAssets/readImg';
import { decodeWaSpr } from '../src/utils/waAssets/readSpr';
import { parseWaObjectInf } from '../src/utils/waAssets/readLevelTheme';
import { analyzeWaGrassPixels } from '../src/utils/waAssets/sliceGrass';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`check_wa_assets failed: ${msg}`);
  }
}

function buildSyntheticImg(opts: {
  width: number;
  height: number;
  bpp: 1 | 8;
  pixels: number[];
  palette?: number[];
  rle?: boolean;
  embeddedName?: string;
}): Uint8Array {
  const pal = opts.palette ?? [];
  const hasPal = pal.length > 0;
  const flags = (hasPal ? 0x8000 : 0) | (opts.rle ? 0x4000 : 0) | opts.bpp;

  const chunks: number[] = [0x49, 0x4d, 0x47, 0x1a, 0, 0, 0, 0];
  if (opts.embeddedName) {
    for (let i = 0; i < opts.embeddedName.length; i += 1) {
      chunks.push(opts.embeddedName.charCodeAt(i));
    }
    chunks.push(0);
  }
  chunks.push(flags & 0xff, (flags >> 8) & 0xff);
  if (hasPal) {
    const count = pal.length / 3;
    chunks.push(count & 0xff, (count >> 8) & 0xff, ...pal);
  }
  chunks.push(
    opts.width & 0xff,
    (opts.width >> 8) & 0xff,
    opts.height & 0xff,
    (opts.height >> 8) & 0xff,
  );
  while ((chunks.length & 3) !== 0) chunks.push(0);

  if (opts.rle) {
    // Emit literal bytes (< 0x80) plus a back-reference run for repeated pixels
    for (const v of opts.pixels) {
      assert(v < 0x80, 'synthetic literal pixel must be < 0x80');
      chunks.push(v);
    }
    chunks.push(0x80, 0x00); // n=0, off=0 end-of-stream marker
  } else {
    chunks.push(...opts.pixels);
  }

  const out = new Uint8Array(chunks);
  const view = new DataView(out.buffer);
  view.setUint32(4, out.length, true);
  return out;
}

function buildSyntheticDir(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  // Layout: 12-byte header | payloads | dir (4-byte word + 1024*4 buckets + entries)
  let offset = 12;
  const payloads: { name: string; data: Uint8Array; offset: number }[] = [];
  for (const e of entries) {
    payloads.push({ name: e.name, data: e.data, offset });
    offset += e.data.length;
  }

  const dirOffset = offset;
  const bucketHeaderSize = 4 + 1024 * 4;
  const entryBytes: number[] = [];
  const buckets = new Uint32Array(1024);

  let rel = bucketHeaderSize;
  for (let i = 0; i < payloads.length; i += 1) {
    const p = payloads[i];
    const bucketIdx = i % 1024;
    buckets[bucketIdx] = rel;
    const recStart = entryBytes.length;
    // next(4), dataOffset(4), size(4)
    for (let k = 0; k < 12; k += 1) entryBytes.push(0);
    for (let c = 0; c < p.name.length; c += 1) entryBytes.push(p.name.charCodeAt(c));
    entryBytes.push(0);
    const dv = new DataView(new ArrayBuffer(12));
    dv.setUint32(0, 0, true);
    dv.setUint32(4, p.offset, true);
    dv.setUint32(8, p.data.length, true);
    for (let k = 0; k < 12; k += 1) entryBytes[recStart + k] = dv.getUint8(k);
    rel = bucketHeaderSize + entryBytes.length;
  }

  const totalLen = dirOffset + bucketHeaderSize + entryBytes.length;
  const out = new Uint8Array(totalLen);
  out[0] = 0x44;
  out[1] = 0x49;
  out[2] = 0x52;
  out[3] = 0x1a;
  const outView = new DataView(out.buffer);
  outView.setUint32(4, totalLen, true);
  outView.setUint32(8, dirOffset, true);

  for (const p of payloads) {
    out.set(p.data, p.offset);
  }
  for (let h = 0; h < 1024; h += 1) {
    outView.setUint32(dirOffset + 4 + h * 4, buckets[h], true);
  }
  out.set(entryBytes, dirOffset + bucketHeaderSize);
  return out;
}

// 1. Test synthetic RAW 8bpp named IMG with palette
const rawImgBytes = buildSyntheticImg({
  width: 3,
  height: 2,
  bpp: 8,
  embeddedName: 'tile.img',
  palette: [255, 0, 0, 0, 255, 0],
  pixels: [0, 1, 2, 2, 1, 0],
});
const rawDecoded = decodeWaImg(rawImgBytes);
assert(rawDecoded !== null, 'rawDecoded should not be null');
assert(rawDecoded!.width === 3 && rawDecoded!.height === 2, 'raw dimensions mismatch');
assert(rawDecoded!.stride === 4, `expected stride 4, got ${rawDecoded!.stride}`);
assert(rawDecoded!.pixels[0] === 0 && rawDecoded!.pixels[1] === 1 && rawDecoded!.pixels[4] === 2, 'raw pixel values mismatch');

// 2. Test synthetic RLE 8bpp IMG
const rleImgBytes = buildSyntheticImg({
  width: 4,
  height: 1,
  bpp: 8,
  rle: true,
  palette: [10, 20, 30, 40, 50, 60],
  pixels: [1, 2, 1, 0],
});
const rleDecoded = decodeWaImg(rleImgBytes);
assert(rleDecoded !== null, 'rleDecoded should not be null');
assert(rleDecoded!.pixels[0] === 1 && rleDecoded!.pixels[1] === 2 && rleDecoded!.pixels[2] === 1 && rleDecoded!.pixels[3] === 0, 'rle pixels mismatch');

// 3. Test synthetic 1bpp IMG
const monoBytes = buildSyntheticImg({
  width: 8,
  height: 1,
  bpp: 1,
  pixels: [0b10100001],
});
const monoDecoded = decodeWaImg(monoBytes);
assert(monoDecoded !== null && monoDecoded.bpp === 1 && monoDecoded.pixels[0] === 0b10100001, '1bpp mismatch');

// 4. Test synthetic DIR\x1A archive containing the two images
const dirBytes = buildSyntheticDir([
  { name: 'TEXT.IMG', data: rawImgBytes },
  { name: 'SOIL.IMG', data: rleImgBytes },
]);
const parsedDir = parseWaDir(dirBytes);
assert(parsedDir.size === 2, `expected 2 DIR entries, got ${parsedDir.size}`);
assert(parsedDir.has('text.img') && parsedDir.has('soil.img'), 'DIR entry names mismatch');
const extracted = decodeWaImg(parsedDir.get('text.img')!);
assert(extracted?.width === 3 && extracted?.height === 2, 'DIR extracted IMG mismatch');

// 5. Test WA grass.img per-column analysis (64 top, 64 roots, 8 px fill swatch)
const synGrassW = 136;
const synGrassH = 16;
const synGrass = new Uint8Array(synGrassW * synGrassH);
for (let y = 4; y < 12; y += 1) {
  for (let x = 0; x < 128; x += 1) synGrass[y * synGrassW + x] = 1;
}
for (let y = 0; y < synGrassH; y += 1) {
  for (let x = 128; x < 136; x += 1) synGrass[y * synGrassW + x] = 2;
}
const synMetrics = analyzeWaGrassPixels(synGrassW, synGrassH, synGrassW, synGrass);
assert(synMetrics.topWidth === 64, 'synthetic grass topWidth === 64');
assert(synMetrics.bottomStart === 64 && synMetrics.bottomWidth === 64, 'synthetic grass bottomZone === 64..127');
assert(synMetrics.sideStart === 128 && synMetrics.sideWidth === 8, 'synthetic grass sideWidth === 8');
assert(synMetrics.minTop === 4, `expected synthetic minTop 4, got ${synMetrics.minTop}`);
assert(synMetrics.maxBot === 11, `expected synthetic maxBot 11, got ${synMetrics.maxBot}`);
assert(synMetrics.topFirst[0] === 0 && synMetrics.topLast[0] === 7, 'synthetic top column normalised');
assert(synMetrics.bottomFirst[0] === 8 && synMetrics.bottomLast[0] === 15, 'synthetic root column normalised');

// 6. Optional check against local WA Lowpoly & Art/Forest themes if installed on this machine
const localLowpoly = 'D:\\Worms Armageddon\\DATA\\Level\\Lowpoly #7c5719\\level.dir';
let localSummary = 'skipped (not present)';
if (existsSync(localLowpoly)) {
  const bytes = new Uint8Array(readFileSync(localLowpoly));
  const map = parseWaDir(bytes);
  const text = decodeWaImg(map.get('text.img')!);
  const soil = decodeWaImg(map.get('soil.img')!);
  const grad = decodeWaImg(map.get('gradient.img')!);
  const grass = map.get('grass.img') ? decodeWaImg(map.get('grass.img')!) : null;
  assert(text && text.width === 256 && text.height === 256, 'Lowpoly text.img 256x256');
  assert(soil && soil.width === 256 && soil.height === 256, 'Lowpoly soil.img 256x256');
  assert(grad && grad.width === 8 && grad.height === 916, 'Lowpoly gradient.img 8x916');
  if (grass) {
    const gm = analyzeWaGrassPixels(grass.width, grass.height, grass.stride, grass.pixels);
    assert(gm.topWidth === 64 && gm.bottomWidth === 64, 'Lowpoly grass 64/64 split');
  }
  localSummary = `verified ${map.size} entries (text=${text!.width}x${text!.height}, grad=${grad!.width}x${grad!.height})`;
}
const localArt = 'D:\\Worms Armageddon\\DATA\\Level\\Art\\level.dir';
if (existsSync(localArt)) {
  const artGrass = decodeWaImg(parseWaDir(new Uint8Array(readFileSync(localArt))).get('grass.img')!);
  assert(artGrass !== null, 'Art grass.img decoded');
  const am = analyzeWaGrassPixels(artGrass!.width, artGrass!.height, artGrass!.stride, artGrass!.pixels);
  assert(am.topWidth === 64 && am.bottomWidth === 64 && am.sideWidth === 8, 'Art 136px 3-zone split');
  assert(am.minTop >= 1 && am.minTop <= 3, `Art minTop expected 1..3, got ${am.minTop}`);
}

// 7. Optional checks against installed stock WA themes: `.spr` decoding across
// compressed A/B/C layouts, cell/bbox metadata, per-column grass analysis, and
// index.txt object metadata including mirrored copies.
const junction = 'D:\\Worms Armageddon\\DATA\\Level';
function checkThemeSprites(themeDir: string, name: string): string {
  const lp = `${junction}\\${themeDir}\\level.dir`;
  if (!existsSync(lp)) return `${name}: skipped`;
  const map = parseWaDir(new Uint8Array(readFileSync(lp)));
  const parts: string[] = [];
  for (const entryName of ['back.spr', '_back.spr', 'back2.spr', 'front.spr', 'debris.spr']) {
    const raw = map.get(entryName);
    if (!raw) continue;
    const spr = decodeWaSpr(raw);
    assert(spr !== null, `${name} ${entryName} should decode`);
    assert(spr!.width > 0 && spr!.height > 0 && spr!.frames.length > 0, `${name} ${entryName} has frames`);
    assert(spr!.palette !== null, `${name} ${entryName} has palette`);
    const f = spr!.frames[0];
    assert(f.right > f.left || f.right === f.left, `${name} ${entryName} frame box valid`);
    parts.push(`${entryName}=${spr!.width}x${spr!.height}/${spr!.frames.length}`);
  }
  const grassRaw = map.get('grass.img');
  if (grassRaw) {
    const grass = decodeWaImg(grassRaw);
    assert(grass !== null, `${name} grass.img decodes`);
    const gm = analyzeWaGrassPixels(grass!.width, grass!.height, grass!.stride, grass!.pixels);
    assert(gm.topWidth === 64 && gm.bottomWidth === 64 && gm.sideWidth === 8, `${name} grass 64/64/8`);
    assert(gm.minTop >= 0 && gm.minTop < grass!.height, `${name} grass minTop valid`);
    assert(gm.maxBot >= 0 && gm.maxBot < grass!.height, `${name} grass maxBot valid`);
  }
  const indexRaw = map.get('index.txt');
  if (indexRaw) {
    const words = new TextDecoder('latin1')
      .decode(indexRaw)
      .split(/\s+/)
      .filter(Boolean);
    let count = 0;
    for (const word of words) {
      if (word === '!') break;
      const imgRaw = map.get(`${word.toLowerCase()}.img`);
      if (!imgRaw) continue;
      const img = decodeWaImg(imgRaw);
      assert(img !== null, `${name} object ${word} image decodes`);
      const inf = map.get(`${word.toLowerCase()}.inf`);
      const parsed = parseWaObjectInf(inf);
      assert(parsed.length === 6 && parsed.every((v) => Number.isFinite(v)), `${name} object ${word} inf parsed`);
      count += 1;
      if (count >= 4) break;
    }
    parts.push(`objects=${count}`);
  }
  return `${name}: ${parts.join(' ')}`;
}
const stockSummaries: string[] = [];
stockSummaries.push(checkThemeSprites('Jungle', 'Jungle'));
stockSummaries.push(checkThemeSprites('CoralReef #af0a85', 'CoralReef'));
stockSummaries.push(checkThemeSprites('Art', 'Art'));
stockSummaries.push(checkThemeSprites('Lowpoly #7c5719', 'Lowpoly'));

// Explicit uncompressed sprite check: Gfx0.dir sprites have no compression and
// use the full 32-bit frame offset. Only decode if the stock file exists and
// the first entry is a valid sprite.
const gfx0 = 'D:\\Worms Armageddon\\DATA\\Gfx0.dir';
if (existsSync(gfx0)) {
  const gfx0Map = parseWaDir(new Uint8Array(readFileSync(gfx0)));
  let checked = 0;
  for (const [entryName, raw] of gfx0Map.entries()) {
    if (!entryName.endsWith('.spr')) continue;
    const spr = decodeWaSpr(raw);
    if (spr) {
      assert(spr.compressed === false, `Gfx0 ${entryName} uncompressed`);
      assert(spr.frames.length > 0, `Gfx0 ${entryName} frames`);
      checked += 1;
      if (checked >= 5) break;
    }
  }
  if (checked > 0) stockSummaries.push(`Gfx0 uncompressed=${checked}`);
}

console.log(
  `check_wa_assets: OK (synthetic DIR+IMG+grass passed; local Lowpoly: ${localSummary}; ${stockSummaries.join('; ')})`,
);
