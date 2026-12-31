import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parseWaDir } from '../src/utils/waAssets/readDir';
import { decodeWaImg } from '../src/utils/waAssets/readImg';
import { decodeWaSpr } from '../src/utils/waAssets/readSpr';
import {
  decodeWaWaterDir,
  parseWaObjectInf,
  sampleWaGrassFillColor,
  waGrassHasFringe,
  waImgHasVisiblePixels,
} from '../src/utils/waAssets/readLevelTheme';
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

function buildSyntheticAquaSpr(): Uint8Array {
  // Compressed 2x2 SPR with one stream using Aqua's literal + back-reference
  // commands: pixels [1, 2, 1, 2].
  const out = new Uint8Array(75);
  const view = new DataView(out.buffer);
  out.set([0x53, 0x50, 0x52, 0x1a], 0);
  view.setUint32(4, out.length, true);
  view.setUint16(8, 0xc008, true);
  view.setUint16(10, 4, true);
  out.set([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0], 12);
  view.setUint32(24, 1, true);
  // Layout A stream table: position, unused, decompressed length, then 2 pad.
  view.setUint32(28, 0, true);
  view.setUint32(32, 0, true);
  view.setUint32(36, 4, true);
  view.setUint16(42, 0, true);
  view.setUint16(44, 1, true);
  view.setUint16(46, 2, true);
  view.setUint16(48, 2, true);
  view.setUint16(50, 1, true);
  // Frame 0: data_pos 0, stream selector 0, box 0,0..2,2.
  view.setUint16(52, 0, true);
  view.setUint16(54, 0, true);
  view.setUint16(56, 0, true);
  view.setUint16(58, 0, true);
  view.setUint16(60, 2, true);
  view.setUint16(62, 2, true);
  out.set([0x02, 0x01, 0x02, 0xff, 0x00, 0x02, 0x02, 0xff, 0x00, 0x00, 0x00], 64);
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

// 2b. Blank terrain detection and grass fill swatch fallback (WWPA level.dir)
const blankImg = decodeWaImg(
  buildSyntheticImg({
    width: 2,
    height: 2,
    bpp: 8,
    palette: [1, 2, 3],
    pixels: [0, 0, 0, 0],
  }),
);
assert(blankImg !== null && !waImgHasVisiblePixels(blankImg!), 'blank IMG should have no visible pixels');
const filledImg = decodeWaImg(
  buildSyntheticImg({
    width: 2,
    height: 2,
    bpp: 8,
    palette: [1, 2, 3],
    pixels: [0, 1, 0, 0],
  }),
);
assert(filledImg !== null && waImgHasVisiblePixels(filledImg!), 'filled IMG should have visible pixels');
const swatchGrass = decodeWaImg(
  buildSyntheticImg({
    width: 136,
    height: 1,
    bpp: 8,
    palette: [192, 142, 82],
    pixels: [...new Array(128).fill(0), ...new Array(8).fill(1)],
  }),
);
assert(swatchGrass !== null, 'synthetic grass should decode');
assert(!waGrassHasFringe(swatchGrass!), 'swatch-only grass has no fringe');
assert(sampleWaGrassFillColor(swatchGrass!) === 'rgb(192, 142, 82)', 'grass fill swatch colour');
const fringedGrass = decodeWaImg(
  buildSyntheticImg({
    width: 136,
    height: 1,
    bpp: 8,
    palette: [192, 142, 82],
    pixels: [1, ...new Array(127).fill(0), ...new Array(8).fill(0)],
  }),
);
assert(fringedGrass !== null && waGrassHasFringe(fringedGrass!), 'fringed grass detected');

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

// 5b. Test World Party Aqua compressed SPR fallback (Team17 first, Aqua second).
const aquaDecoded = decodeWaSpr(buildSyntheticAquaSpr());
assert(aquaDecoded !== null, 'Aqua compressed SPR should decode');
assert(aquaDecoded!.compressed, 'Aqua sprite should report compressed');
assert(
  aquaDecoded!.width === 2 &&
    aquaDecoded!.height === 2 &&
    aquaDecoded!.frames.length === 1 &&
    aquaDecoded!.frames[0].pixels[0] === 1 &&
    aquaDecoded!.frames[0].pixels[1] === 2 &&
    aquaDecoded!.frames[0].pixels[2] === 1 &&
    aquaDecoded!.frames[0].pixels[3] === 2,
  'Aqua compressed SPR pixels mismatch',
);

// 5c. Test WA water.dir parsing: fill.img colour and layer\\layer.spr / layer.spr wave strip.
const syntheticWaterFill = buildSyntheticImg({
  width: 1,
  height: 1,
  bpp: 8,
  palette: [47, 55, 123],
  pixels: [1],
});
const syntheticWaterDir = buildSyntheticDir([
  { name: 'fill.img', data: syntheticWaterFill },
  { name: 'layer\\layer.spr', data: buildSyntheticAquaSpr() },
  { name: 'bubble2.spr', data: buildSyntheticAquaSpr() },
]);
const decodedWater = decodeWaWaterDir(syntheticWaterDir);
assert(decodedWater.color === 'rgb(47, 55, 123)', `water fill colour mismatch: ${decodedWater.color}`);
assert(
  decodedWater.layer &&
    decodedWater.layer.width === 2 &&
    decodedWater.layer.height === 2 &&
    decodedWater.layer.frames.length === 1,
  'water layer\\layer.spr should decode',
);
assert(
  decodedWater.bubbles?.length === 3 && decodedWater.bubbles[0] === null && decodedWater.bubbles[1] !== null,
  'water bubble2.spr should occupy slot 2 while preserving missing bubble1/bubble3 slots',
);
const syntheticRemasteredWaterDir = buildSyntheticDir([
  { name: 'fill.img', data: syntheticWaterFill },
  { name: 'layer.spr', data: buildSyntheticAquaSpr() },
]);
const decodedRemasteredWater = decodeWaWaterDir(syntheticRemasteredWaterDir);
assert(
  decodedRemasteredWater.color === 'rgb(47, 55, 123)' && decodedRemasteredWater.layer?.frames.length === 1,
  'Remastered layer.spr water dir should decode',
);
assert(decodeWaWaterDir(undefined).layer === undefined, 'missing water dir should stay empty');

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

// Optional World Party Aqua fixture sweep: every level.dir sprite must decode,
// including compressed Aqua backdrops and gradients.
let wwpaSummary = 'skipped (not present)';
const wwpaFixtureRoots = [
  process.env.WWPA_FIXTURE_ROOT,
  'C:\\Users\\lucia\\Documents\\GitHub\\WormKit Extreme\\tmp\\Worms-master\\src\\test\\Syroot.Worms.Test\\Files\\Archives\\WWPA',
].filter((p): p is string => Boolean(p));
for (const root of wwpaFixtureRoots) {
  if (!existsSync(root)) continue;
  let maps = 0;
  let sprites = 0;
  let compressedBacks = 0;
  for (const dirName of readdirSync(root)) {
    const levelPath = [`${root}\\${dirName}\\level.dir`, `${root}\\${dirName}\\Level.dir`].find((p) =>
      existsSync(p),
    );
    if (!levelPath) continue;
    const map = parseWaDir(new Uint8Array(readFileSync(levelPath)));
    maps += 1;
    for (const [entryName, raw] of map) {
      if (!entryName.endsWith('.spr')) continue;
      const spr = decodeWaSpr(raw);
      assert(spr !== null, `WWPA ${dirName} ${entryName} should decode`);
      assert(spr!.frames.length > 0, `WWPA ${dirName} ${entryName} should have frames`);
      sprites += 1;
      if (entryName === 'back.spr' && spr!.compressed) compressedBacks += 1;
    }
    if (dirName.toLowerCase() === 'tmap01') {
      const back = decodeWaSpr(map.get('back.spr')!);
      assert(back !== null && back.compressed, 'WWPA Tmap01 back.spr compressed');
      assert(back!.width === 1920 && back!.height === 681, 'WWPA Tmap01 back.spr 1920x681');
      const debris = decodeWaSpr(map.get('debris.spr')!);
      assert(debris !== null && debris.width === 100 && debris.frames.length === 32, 'WWPA Tmap01 debris 100x100/32');
      const textImg = decodeWaImg(map.get('text.img')!);
      const soilImg = decodeWaImg(map.get('soil.img')!);
      const grassImg = decodeWaImg(map.get('grass.img')!);
      assert(textImg !== null && !waImgHasVisiblePixels(textImg!), 'WWPA Tmap01 text.img is a blank placeholder');
      assert(soilImg !== null && !waImgHasVisiblePixels(soilImg!), 'WWPA Tmap01 soil.img is a blank placeholder');
      assert(grassImg !== null && !waGrassHasFringe(grassImg!), 'WWPA Tmap01 grass.img has no fringe');
      assert(
        sampleWaGrassFillColor(grassImg!) === 'rgb(192, 142, 82)',
        'WWPA Tmap01 grass fill swatch colour',
      );
    }
  }
  wwpaSummary = `WWPA fixtures maps=${maps} sprites=${sprites} compressedBacks=${compressedBacks}`;
  break;
}

// 5d. Bundled stock WA Blue water graphics converted from water.dir to PNG.
const bundledWaterFiles: [string, number, number][] = [
  ['blue_layer.png', 256, 576],
  ['blue_fill.png', 16, 16],
  ['blue_bubble1.png', 60, 960],
  ['blue_bubble2.png', 60, 960],
  ['blue_bubble3.png', 60, 960],
];
for (const [file, width, height] of bundledWaterFiles) {
  const path = `public/assets/wa-water/${file}`;
  assert(existsSync(path), `bundled WA water asset ${file} is missing`);
  const png = readFileSync(path);
  assert(
    png.length > 24 &&
      png[0] === 0x89 &&
      png[1] === 0x50 &&
      png[2] === 0x4e &&
      png[3] === 0x47,
    `${file} should be a PNG`,
  );
  const actualW = png.readUInt32BE(16);
  const actualH = png.readUInt32BE(20);
  assert(
    actualW === width && actualH === height,
    `${file} should be ${width}x${height}, got ${actualW}x${actualH}`,
  );
}

// Optional water.dir sweep: Remastered colour water folders and classic WA /
// Aqua water archives carrying layer\\layer.spr.
let waterSummary = 'skipped (not present)';
const waterDirs: { label: string; path: string; expectLayer: string }[] = [];
const remasteredWaterRoot = 'I:\\Games\\Worms World Party Remastered\\data\\Water';
if (existsSync(remasteredWaterRoot)) {
  for (const name of readdirSync(remasteredWaterRoot)) {
    const p = `${remasteredWaterRoot}\\${name}\\Water.dir`;
    if (existsSync(p)) waterDirs.push({ label: `Remastered/${name}`, path: p, expectLayer: 'layer.spr' });
  }
}
const classicWaterRoot =
  'C:\\Users\\lucia\\Documents\\GitHub\\WormKit Extreme\\tmp\\Worms-master\\src\\test\\Syroot.Worms.Test\\Files\\Archives';
for (const [folder, label, expectLayer] of [
  ['WA\\Blue', 'WA/Blue', 'layer\\layer.spr'],
  ['WWPA\\Blue', 'WWPA/Blue', 'layer.spr'],
  ['WWPA\\sand', 'WWPA/sand', 'layer.spr'],
] as const) {
  const p = `${classicWaterRoot}\\${folder}\\Water.dir`;
  if (existsSync(p)) waterDirs.push({ label, path: p, expectLayer });
}
if (waterDirs.length > 0) {
  let colorCount = 0;
  let layerCount = 0;
  let bubbleDirCount = 0;
  for (const entry of waterDirs) {
    const decoded = decodeWaWaterDir(new Uint8Array(readFileSync(entry.path)));
    assert(!!decoded.color, `${entry.label} water fill colour`);
    colorCount += 1;
    const entries = parseWaDir(new Uint8Array(readFileSync(entry.path)));
    assert(entries.has(entry.expectLayer), `${entry.label} ${entry.expectLayer} entry`);
    assert(
      decoded.layer && decoded.layer.width > 0 && decoded.layer.height > 0 && decoded.layer.frames.length > 0,
      `${entry.label} ${entry.expectLayer} should decode`,
    );
    layerCount += 1;
    if (entries.has('bubble1.spr')) {
      assert(
        decoded.bubbles?.length === 3 && decoded.bubbles.every((b) => !!b && b.frames.length > 0),
        `${entry.label} bubble1..3.spr should decode`,
      );
      bubbleDirCount += 1;
    }
  }
  waterSummary = `water dirs=${waterDirs.length} colors=${colorCount} layers=${layerCount} bubbleDirs=${bubbleDirCount}`;
}

console.log(
  `check_wa_assets: OK (synthetic DIR+IMG+grass+Aqua+water+bundledWaWater passed; local Lowpoly: ${localSummary}; ${stockSummaries.join('; ')}; ${waterSummary}; ${wwpaSummary})`,
);
