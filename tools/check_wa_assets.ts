import { existsSync, readFileSync } from 'node:fs';
import { parseWaDir } from '../src/utils/waAssets/readDir';
import { decodeWaImg } from '../src/utils/waAssets/readImg';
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

// 5. Test 3-zone WA grass.img slicing (64 top, 64 bottom, side edge)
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
assert(synMetrics.topSolidOffset === 4, `expected topSolidOffset 4, got ${synMetrics.topSolidOffset}`);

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
  assert(am.topSolidOffset >= 2 && am.topSolidOffset <= 6, `Art topSolidOffset expected 2..6, got ${am.topSolidOffset}`);
}

console.log(`check_wa_assets: OK (synthetic DIR+IMG+grass passed; local Lowpoly: ${localSummary})`);
