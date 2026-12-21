/**
 * Sprite strip frame-splitting check against WormForgeNew's `crates/gfx` rules.
 *
 * Run: `bun run tools/check_sprite_splitting.ts` (exits 1 on a failure).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  MAX_SHEET_FRAMES,
  frameFit,
  resolveEngineSpriteStrip,
  resolvePreviewSpriteStrip,
} from '../src/utils/sheetFrames';
import { readBundles, readWeapons, type ModFile } from '../src/utils/modLib/scan';
import { importBundleWeapon } from '../src/utils/modLib/importWeapon';
import { importBundlePack } from '../src/utils/modLib/importPack';
import { simulateProjectilesPlan } from '../src/stage/sim/projectileSim';
import { evaluateRecordAnimation } from '../src/stage/render/flightSpriteRenderer';

let failures = 0;
let checks = 0;

function ok(what: string, condition: boolean, detail = ''): void {
  checks += 1;
  if (!condition) {
    failures += 1;
    console.error(`FAIL  ${what}${detail ? `: ${detail}` : ''}`);
  }
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// 1. WormForgeNew crates/gfx/src/lib.rs & sheet_settings.rs parity cases.
{
  // tall_glyph_png_is_one_frame_not_a_strip (20x28, columns=8)
  const glyph = resolveEngineSpriteStrip(20, 28, { columns: 8 });
  ok('20x28 glyph (columns=8) -> 1 frame', glyph.frames === 1 && glyph.cellW === 20 && glyph.cellH === 28);

  // slices_one_row_eight_columns (16x2, columns=8)
  const horiz = resolveEngineSpriteStrip(16, 2, { columns: 8 });
  ok(
    '16x2 strip (columns=8) -> 8 horizontal 2x2 frames',
    horiz.orientation === 'horizontal' && horiz.frames === 8 && horiz.cellW === 2 && horiz.cellH === 2,
  );

  // slices_ten_square_rows (2x20, columns=1)
  const vert = resolveEngineSpriteStrip(2, 20, { columns: 1 });
  ok(
    '2x20 strip (columns=1) -> 10 vertical 2x2 frames',
    vert.orientation === 'vertical' && vert.frames === 10 && vert.cellW === 2 && vert.cellH === 2,
  );

  // Undeclared Trollface strip (48x2400)
  const troll = resolveEngineSpriteStrip(48, 2400, { columns: 1 });
  ok(
    '48x2400 strip (columns=1) -> 50 vertical 48x48 frames',
    troll.orientation === 'vertical' && troll.frames === 50 && troll.cellW === 48 && troll.cellH === 48,
  );

  // A 60x7500 rotation sheet is 125 frames, which is why the builder cap is 128.
  const longStrip = resolveEngineSpriteStrip(60, 7500, { columns: 1 });
  ok(
    '60x7500 strip (columns=1) -> 125 vertical 60x60 frames',
    longStrip.orientation === 'vertical' &&
      longStrip.frames === 125 &&
      longStrip.cellW === 60 &&
      longStrip.cellH === 60,
  );
  const longFit = frameFit(60, 7500, 125);
  ok(
    '60x7500 frameFit accepts 125 and suggests it within the 128 cap',
    longFit?.ok === true &&
      longFit.divisors.includes(125) &&
      longFit.divisors.every((n) => n <= MAX_SHEET_FRAMES),
  );

  // Explicit frames = 1 keeps a strip unsliced (like WormForgeNew slice_rows(_, _, 1))
  const forcedOne = resolveEngineSpriteStrip(48, 2400, { declaredFrames: 1, columns: 8 });
  ok(
    '48x2400 with declaredFrames=1 -> 1 frame',
    forcedOne.frames === 1 && forcedOne.cellW === 48 && forcedOne.cellH === 2400,
  );

  // Explicit non-square frames = 8 (60x240 -> 8 rows of 60x30)
  const forcedEight = resolveEngineSpriteStrip(60, 240, { declaredFrames: 8, columns: 1 });
  ok(
    '60x240 with declaredFrames=8 -> 8 vertical 60x30 frames',
    forcedEight.orientation === 'vertical' &&
      forcedEight.frames === 8 &&
      forcedEight.cellW === 60 &&
      forcedEight.cellH === 30,
  );

  // GIF uses native frames, ignores strip slicing
  const gif = resolveEngineSpriteStrip(48, 2400, { declaredFrames: 50, columns: 8, isGif: true });
  ok('GIF keeps frames=1 regardless of dimensions', gif.frames === 1 && gif.cellW === 48 && gif.cellH === 2400);

  // Preview helper treats configuredFrames=1 on undeclared sheet via WormForgeNew fallback
  const prevTroll = resolvePreviewSpriteStrip(48, 2400, 1, { columns: 8 });
  ok(
    'preview fallback for 48x2400 with frames=1 -> 50 vertical 48x48 frames',
    prevTroll.orientation === 'vertical' && prevTroll.frames === 50 && prevTroll.cellW === 48 && prevTroll.cellH === 48,
  );
  const prevHoriz = resolvePreviewSpriteStrip(256, 32, 1, { columns: 8 });
  ok(
    'preview fallback for 256x32 with frames=1, columns=8 -> 8 horizontal 32x32 frames',
    prevHoriz.orientation === 'horizontal' &&
      prevHoriz.frames === 8 &&
      prevHoriz.cellW === 32 &&
      prevHoriz.cellH === 32,
  );
}

// 2. Real installed Trollface mod check (if present on disk).
const TROLLFACE_DIR = 'D:/Worms Armageddon/WormBench/Mods/trollface';
if (existsSync(TROLLFACE_DIR)) {
  const baseFiles: ModFile[] = walk(TROLLFACE_DIR).map((full) => {
    const path = `trollface/${relative(TROLLFACE_DIR, full).split(sep).join('/')}`;
    if (/\.(lua|toml)$/i.test(full)) return { path, text: readFileSync(full, 'utf8') };
    return { path, text: '', bytes: new Uint8Array(readFileSync(full)) };
  });

  // (a) Original mod.toml with [sprites."sprites/trollface/body.png"] frames = 50
  const bundlesA = readBundles(baseFiles);
  const weaponsA = readWeapons(bundlesA, baseFiles);
  ok('trollface: found 1 weapon', weaponsA.length === 1, `${weaponsA.length}`);
  if (weaponsA[0]) {
    const resA = await importBundleWeapon(weaponsA[0], baseFiles);
    ok(
      'trollface (declared frames=50): packArt.strike_sprite.frames === 50',
      resA.project.packArt?.strike_sprite?.frames === 50,
      `got ${resA.project.packArt?.strike_sprite?.frames}`,
    );
    const packA = await importBundlePack(bundlesA[0], weaponsA, baseFiles);
    const fullWeapon = packA.pack.weapons[0];
    const simPlan = fullWeapon ? simulateProjectilesPlan(45, 1, fullWeapon, true, 'auto') : null;
    ok(
      'trollface (count=1): simulateProjectilesPlan produces 1 cluster bit',
      simPlan?.rounds[0]?.clusterBits?.length === 1,
      `got ${simPlan?.rounds[0]?.clusterBits?.length}`,
    );
  }

  // (b) Stripped mod.toml with [sprites."sprites/trollface/body.png"] omitted
  const strippedFiles: ModFile[] = baseFiles.map((f) =>
    f.path.endsWith('/mod.toml')
      ? {
          ...f,
          text: f.text.replace(/\[sprites\."sprites\/trollface\/body\.png"\][\s\S]*$/m, ''),
        }
      : f,
  );
  const bundlesB = readBundles(strippedFiles);
  const weaponsB = readWeapons(bundlesB, strippedFiles);
  if (weaponsB[0]) {
    const resB = await importBundleWeapon(weaponsB[0], strippedFiles);
    ok(
      'trollface (undeclared mod.toml): packArt.strike_sprite.frames === 50',
      resB.project.packArt?.strike_sprite?.frames === 50,
      `got ${resB.project.packArt?.strike_sprite?.frames}`,
    );
  }
} else {
  console.log('note: D:/Worms Armageddon/WormBench/Mods/trollface not found, skipping disk mod check');
}

console.log(`check_sprite_splitting (strip+import): ${checks - failures}/${checks} checks passed`);

// 3. WA record animation modes (0..6) for non-builder missiles and cluster bits.
{
  const traj = Array.from({ length: 12 }, (_, i) => ({
    vx: 6,
    vy: i < 6 ? -3 : 3,
  }));
  const stationary = Array.from({ length: 6 }, () => ({ vx: 0, vy: 0 }));
  const leftTraj = Array.from({ length: 6 }, () => ({ vx: -5, vy: 1 }));

  // Mode 2 (track): follows velocity vector atan2(vy, vx) + PI/2
  const m2Up = evaluateRecordAnimation(traj, 2, 2, { frames: 50 });
  const m2Down = evaluateRecordAnimation(traj, 9, 2, { frames: 50 });
  const expUp = Math.atan2(-3, 6) + Math.PI / 2;
  const expDown = Math.atan2(3, 6) + Math.PI / 2;
  ok(
    'record animation 2 (track) follows velocity angle',
    Math.abs(m2Up.rot - expUp) < 1e-6 &&
      Math.abs(m2Down.rot - expDown) < 1e-6 &&
      m2Up.frameIdx !== m2Down.frameIdx,
  );

  // Mode 1 (continuous spin): advances steadily across ticks even at constant velocity (unlike track)
  const constTraj = Array.from({ length: 12 }, () => ({ vx: 6, vy: -3 }));
  const m1a = evaluateRecordAnimation(constTraj, 2, 1, { frames: 50, fps: 15 });
  const m1b = evaluateRecordAnimation(constTraj, 11, 1, { frames: 50, fps: 15 });
  const m2a = evaluateRecordAnimation(constTraj, 2, 2, { frames: 50, fps: 15 });
  const m2b = evaluateRecordAnimation(constTraj, 11, 2, { frames: 50, fps: 15 });
  ok(
    'record animation 1 (spin) advances steadily across ticks and differs from track',
    m1b.rot > m1a.rot && m1b.frameIdx !== m1a.frameIdx && m2a.frameIdx === m2b.frameIdx,
  );

  // Mode 0 (horizontal speed): reverses for vx < 0 and stops when vx === 0
  const m0Right = evaluateRecordAnimation(traj, 5, 0, { frames: 50 });
  const m0Left = evaluateRecordAnimation(leftTraj, 5, 0, { frames: 50 });
  const m0Stop = evaluateRecordAnimation(stationary, 5, 0, { frames: 50 });
  ok(
    'record animation 0 (horiz speed) spins right > 0, left < 0, stationary === 0',
    m0Right.rot > 0 && m0Left.rot < 0 && m0Stop.rot === 0,
  );

  // Mode 3 (speed-tracked rotation): scales with speed
  const fastTraj = Array.from({ length: 6 }, () => ({ vx: 12, vy: 2 }));
  const m3Slow = evaluateRecordAnimation(traj, 5, 3, { frames: 1 });
  const m3Fast = evaluateRecordAnimation(fastTraj, 5, 3, { frames: 1 });
  ok(
    'record animation 3 (speed rotation) scales faster with higher speed',
    m3Fast.rot > m3Slow.rot && m3Slow.rot > 0,
  );

  // Mode 4 is upright (rot === 0, side-flipped only); modes 5 and 6 spin medium < fast.
  const m4 = evaluateRecordAnimation(traj, 5, 4, { frames: 1 }).rot;
  const m5 = evaluateRecordAnimation(traj, 5, 5, { frames: 1 }).rot;
  const m6 = evaluateRecordAnimation(traj, 5, 6, { frames: 1 }).rot;
  ok(
    'record animation 4 stays upright (0) while 5 < 6 spin strictly faster',
    m4 === 0 && m5 > 0 && m6 > m5,
    `m4=${m4.toFixed(3)}, m5=${m5.toFixed(3)}, m6=${m6.toFixed(3)}`,
  );
}

console.log(`check_sprite_splitting: ${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
