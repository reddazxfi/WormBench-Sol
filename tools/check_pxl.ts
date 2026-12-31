/**
 * `.pxl` container, `.wep` manifest, sprite-script scanner, and Python oracle
 * parity check.
 *
 * Run: `bun run tools/check_pxl.ts` (exits 1 on failure).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { missingLibraryRequires, parsePxlLibrary, resolvePxlArt } from '../src/utils/pxl/loadPxl';
import { PxlReadError, readPxl } from '../src/utils/pxl/readPxl';
import { importPxlWeapon } from '../src/utils/pxl/importPxlWeapon';
import { readSpriteScripts } from '../src/utils/pxl/readSpriteScripts';
import { holdFireModeForSubtype, wepWeaponSpriteToStockDonor } from '../src/data/fireSubtypes';
import { emitPackFiles, type PackLibraries } from '../src/utils/packExporter';
import { generateLuaCode, singleWeaponPack } from '../src/utils/luaGenerator';
import { readBundles, readWeapons, type ModFile } from '../src/utils/modLib/scan';
import { importBundleWeapon } from '../src/utils/modLib/importWeapon';
import { DEFAULT_BODY, DEFAULT_DIG, DEFAULT_FIRE, DEFAULT_ROAM } from '../src/data/defaults';
import { DEFAULT_EXPLOSION_EFFECT } from '../src/data/explosionPresets';
import { DEFAULT_CUSTOM_SOUNDS } from '../src/data/soundPresets';
import { DEFAULT_ROLE_ART } from '../src/data/spriteBuilder';
import { DEFAULT_TERRAIN_STAMP } from '../src/data/terrainStamp';
import { stockDonor, stockDonorBaseline } from '../src/data/stockDonors';
import type { WeaponProject } from '../src/types/weapon';

const failures: string[] = [];
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
};

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return ab;
}

function digestOf(buffer: ArrayBuffer, fileName: string): string {
  const raw = readPxl(buffer, fileName);
  return raw.items.map((it) => `${it.name}:${it.length}`).join('\n');
}

const HAS_PYTHON = (() => {
  try {
    execFileSync('python', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

function pythonDigest(filePath: string): string {
  const out = execFileSync('python', [resolve('spec/PX/pxl_extract.py'), '--digest', filePath], {
    encoding: 'utf8',
  });
  return out.replace(/\r\n/g, '\n').trim();
}

// 1. Committed spec/PX/*.pxl script fixtures
{
  const psbPath = resolve('spec/PX/p_sprite_builder.pxl');
  const redPath = resolve('spec/PX/red_sprite_builder.pxl');
  const psbBuf = toArrayBuffer(readFileSync(psbPath));
  const redBuf = toArrayBuffer(readFileSync(redPath));

  const psb = parsePxlLibrary(psbBuf, 'p_sprite_builder.pxl');
  const red = parsePxlLibrary(redBuf, 'red_sprite_builder.pxl');

  check('p_sprite_builder item count', psb.items.length === 3, `got ${psb.items.length}`);
  check('p_sprite_builder scripts count', psb.scripts.length === 3, `got ${psb.scripts.length}`);
  check('red_sprite_builder item count', red.items.length === 1, `got ${red.items.length}`);
  check('red_sprite_builder scripts count', red.scripts.length === 1, `got ${red.scripts.length}`);

  check(
    'p_sprite_builder frameCounts hand_rad.png === 1',
    psb.parsedScripts.frameCounts.get('hand_rad.png') === 1,
    `got ${psb.parsedScripts.frameCounts.get('hand_rad.png')}`,
  );
  check(
    'p_sprite_builder frameCounts def_shot_aim_p.png === 32',
    psb.parsedScripts.frameCounts.get('def_shot_aim_p.png') === 32,
    `got ${psb.parsedScripts.frameCounts.get('def_shot_aim_p.png')}`,
  );
  check(
    'p_sprite_builder frameCounts fg_par.png === 3',
    psb.parsedScripts.frameCounts.get('fg_par.png') === 3,
    `got ${psb.parsedScripts.frameCounts.get('fg_par.png')}`,
  );

  if (HAS_PYTHON) {
    check(
      'python oracle digest matches p_sprite_builder.pxl',
      digestOf(psbBuf, 'p_sprite_builder.pxl') === pythonDigest(psbPath),
    );
    check(
      'python oracle digest matches red_sprite_builder.pxl',
      digestOf(redBuf, 'red_sprite_builder.pxl') === pythonDigest(redPath),
    );
  } else {
    console.log('SKIP  python oracle digest cross-check: python not runnable');
  }
}

// 2. Comment stripping & script scanner edge cases
{
  const parsed = readSpriteScripts([
    `
    // f = GetAttachment("commented_out.png");
    // commented = LoadSprite(f, 99, 0);
    /*
       f = GetAttachment("block_comment.png");
       block_c = LoadSprite(f, 88, 0);
    */
    local s = LoadSprite(GetAttachment("direct.png"), 7, 0);
    f = GetAttachment("first.png"); a = LoadSprite(f, 4, 0);
    f = GetAttachment("first.png"); b = LoadSprite(f, 9, 0); // first wins
    `,
  ]);
  check('commented GetAttachment ignored', !parsed.frameCounts.has('commented_out.png'));
  check('block-comment GetAttachment ignored', !parsed.frameCounts.has('block_comment.png'));
  check('direct LoadSprite(GetAttachment) parsed', parsed.frameCounts.get('direct.png') === 7);
  check('duplicate attachment keeps first', parsed.frameCounts.get('first.png') === 4);
}

// 3. Error codes on malformed inputs
{
  let code = '';
  try {
    readPxl(new ArrayBuffer(4), 'tiny.pxl');
  } catch (err) {
    code = (err as PxlReadError).code;
  }
  check('truncated buffer raises pxl-truncated', code === 'pxl-truncated', code);

  code = '';
  try {
    readPxl(new Uint8Array(16).buffer, 'badmagic.pxl');
  } catch (err) {
    code = (err as PxlReadError).code;
  }
  check('bad magic raises pxl-magic', code === 'pxl-magic', code);

  code = '';
  try {
    const buf = new ArrayBuffer(16);
    const bytes = new Uint8Array(buf);
    bytes.set([0x02, 0x01, 0xcd, 0x1b, 0x00]);
    new DataView(buf).setUint32(5, 99999, true);
    readPxl(buf, 'toomany.pxl');
  } catch (err) {
    code = (err as PxlReadError).code;
  }
  check('excess item count raises pxl-count', code === 'pxl-count', code);

  code = '';
  try {
    const buf = new ArrayBuffer(20);
    const bytes = new Uint8Array(buf);
    bytes.set([0x02, 0x01, 0xcd, 0x1b, 0x00]);
    new DataView(buf).setUint32(5, 2, true);
    readPxl(buf, 'badresync.pxl');
  } catch (err) {
    code = (err as PxlReadError).code;
  }
  check('unparseable payload raises pxl-resync', code === 'pxl-resync', code);
}

// 4. Installed Project X Libs corpus (skipped explicitly if I: is unmounted)
const LIBS_DIR = 'I:\\Games\\WA 3.6.31.0 + Project X by 0rang3\\Libs';
if (!existsSync(LIBS_DIR)) {
  console.log(`SKIP  PX Libs corpus check: ${LIBS_DIR} is not mounted`);
} else {
  const cases: { file: string; expectedItems: number }[] = [
    { file: 'weapon_tazer.pxl', expectedItems: 9 },
    { file: 'weapon_javelin_sb.pxl', expectedItems: 7 },
    { file: 'cweps.pxl', expectedItems: 132 },
    { file: 'cweps_gfx.pxl', expectedItems: 271 },
  ];

  const libs: Record<string, ReturnType<typeof parsePxlLibrary>> = {};

  for (const c of cases) {
    const p = resolve(LIBS_DIR, c.file);
    const buf = toArrayBuffer(readFileSync(p));
    const lib = parsePxlLibrary(buf, c.file);
    libs[c.file] = lib;

    check(`${c.file}: item count === ${c.expectedItems}`, lib.items.length === c.expectedItems, `got ${lib.items.length}`);
    check(
      `${c.file}: every weapon block starts with 06 DD BB 5A`,
      lib.weapons.every((w) => {
        const b = w.bytesOf();
        return b[0] === 0x06 && b[1] === 0xdd && b[2] === 0xbb && b[3] === 0x5a;
      }),
    );
    if (HAS_PYTHON) {
      check(`${c.file}: Python --digest matches`, digestOf(buf, c.file) === pythonDigest(p));
    }
  }

  // Tazer manifest check
  const tazerLib = libs['weapon_tazer.pxl'];
  const tazerWep = tazerLib.weapons[0];
  check('Tazer manifest name === "Tazer"', tazerWep?.name === 'Tazer', tazerWep?.name);
  check('Tazer manifest icon === "ico_tazer.png"', tazerWep?.icon === 'ico_tazer.png', tazerWep?.icon);
  check(
    'Tazer manifest 6+ hold art names present',
    ['wtazer.png', 'wtazeru.png', 'wtazerd.png', 'wtazlnk.png', 'wtazlnku.png', 'wtazlnkd.png'].every(
      (n) => tazerWep?.art.includes(n),
    ),
    JSON.stringify(tazerWep?.art),
  );

  // Javelin script & import check
  const javLib = libs['weapon_javelin_sb.pxl'];
  check(
    'javelin_script: spb_javelin.png -> 12',
    javLib.parsedScripts.frameCounts.get('spb_javelin.png') === 12,
    `got ${javLib.parsedScripts.frameCounts.get('spb_javelin.png')}`,
  );
  check(
    'javelin_script: javelinspb.png -> 12',
    javLib.parsedScripts.frameCounts.get('javelinspb.png') === 12,
    `got ${javLib.parsedScripts.frameCounts.get('javelinspb.png')}`,
  );
  const javImport = importPxlWeapon(javLib.weapons[0], javLib, [javLib]);
  check('Javelin import succeeds', javImport.success, javImport.error);
  check('Javelin hold frames === 12', javImport.project?.hold?.frames === 12);
  check(
    'Javelin hold weapRadius === -11.8',
    javImport.project?.hold?.weapRadius === -11.8,
    `got ${javImport.project?.hold?.weapRadius}`,
  );
  check('Javelin hold drawHand === false', javImport.project?.hold?.drawHand === false);
  check(
    'Javelin flight sprite frames === 12',
    javImport.project?.missileSprite?.frames === 12,
    `got ${javImport.project?.missileSprite?.frames}`,
  );
  check(
    'Javelin offers longbow_impact.wav',
    javImport.offeredSounds.includes('longbow_impact.wav'),
    JSON.stringify(javImport.offeredSounds),
  );

  // Tazer import check (direct worm_sprites pose sheets, not Sprite Builder hold)
  const tazerImport = importPxlWeapon(tazerWep, tazerLib, [tazerLib]);
  check('Tazer import succeeds', tazerImport.success, tazerImport.error);
  check('Tazer icon attached', !!tazerImport.project?.customIconFile);
  check('Tazer leaves Sprite Builder hold disabled', !tazerImport.project?.hold?.enabled);
  check('Tazer enables wormSprites', tazerImport.project?.wormSprites?.enabled === true);
  check(
    'Tazer weaponlnk is 32 frames, wthrow is 10 frames, weaponfire is 32 frames',
    tazerImport.project?.wormSprites?.poses?.weaponlnk?.frames === 32 &&
      tazerImport.project?.wormSprites?.poses?.wthrow?.frames === 10 &&
      tazerImport.project?.wormSprites?.poses?.weaponfire?.frames === 32,
    JSON.stringify({
      weaponlnk: tazerImport.project?.wormSprites?.poses?.weaponlnk?.frames,
      wthrow: tazerImport.project?.wormSprites?.poses?.wthrow?.frames,
      weaponfire: tazerImport.project?.wormSprites?.poses?.weaponfire?.frames,
    }),
  );

  // Tazer worm_sprites Lua, deduplicated export & bundle round trip
  const tazerBaseDonor = stockDonor(tazerImport.project?.based_on || 'grenade') ?? stockDonor('grenade')!;
  const tazerProject: WeaponProject = {
    ...(tazerBaseDonor as WeaponProject),
    donorBaseline: stockDonorBaseline(tazerBaseDonor.based_on || 'grenade'),
    body: {
      ...DEFAULT_BODY,
      ...(tazerBaseDonor.body ?? {}),
      clustlet: { ...DEFAULT_BODY.clustlet, ...(tazerBaseDonor.body?.clustlet ?? {}) },
    },
    action: tazerBaseDonor.action ?? 'none',
    burst: tazerBaseDonor.burst ?? 'nothing',
    recordOverrides: { ...(tazerBaseDonor.recordOverrides ?? {}) },
    fireType: tazerImport.project?.fireType ?? 'power',
    specialSubtype: tazerImport.project?.specialSubtype ?? 0,
    teleport: !!tazerImport.project?.teleport,
    id: 'wfws.tazer',
    name: 'Tazer',
    description: '',
    version: '0.1.0',
    author: 'test',
    slot: 'grenade',
    based_on: tazerBaseDonor.based_on || 'grenade',
    panel_icon: 'grenade',
    defaults: { ammo: 3, delay: 0, crateChance: 15, crateType: 'weapon', afterUse: 'retreat' },
    roamConfig: { ...DEFAULT_ROAM },
    digConfig: { ...DEFAULT_DIG },
    fireConfig: { ...DEFAULT_FIRE },
    missileSprite: {
      enabled: false, mode: 'stock', stockSprite: 'grenade', sheet: '', anim: 'rotation',
      frames: 1, fps: 15, animSpeed: 1, spinRate: 1, scale: 1, mirror: true, z: 5,
      animate: false, spin: true, hideStock: true,
    },
    bitFlight: { ...DEFAULT_ROLE_ART },
    behaviorArt: {},
    roamSheets: { flight1: {}, flight2: {} },
    ribbonTrail: { enabled: false, max: 12, every: 2, vanish: 2, coreWidth: 8, glowWidth: 13, noise: 0, rainbow: false, color: '#ffffff', target: 'main' },
    explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT },
    terrainStamp: { ...DEFAULT_TERRAIN_STAMP },
    customSounds: { ...DEFAULT_CUSTOM_SOUNDS },
    extraDependencies: [],
    hold: {
      enabled: false, sheet: '', handType: 'mid', handRadius: 10, weapRadius: -8,
      weapRotation: 0, scale: 1, handScale: 1, frames: 1, fps: 15, animate: false,
      drawHand: true, keepWhileFiring: false, thrown: true, putAway: false,
      handRad: 10, handRadLower: 0, handRadUpper: 0,
    },
    packArt: {},
    customSprites: {},
    enableCustomLua: false,
    customLuaSnippet: '',
    useWepFile: false,
    ...(tazerImport.project ?? {}),
  } as WeaponProject;

  const tazerLua = generateLuaCode(tazerProject);
  check(
    'Tazer Lua emits worm_sprites = { ... } and not PX_POSTURE',
    tazerLua.includes('worm_sprites = {') && !tazerLua.includes('PX_POSTURE'),
  );
  const tazerLibs: PackLibraries = {
    wfws: {
      modToml: readFileSync(resolve('spec/lua_sdk/wfws_sdk/mod.toml'), 'utf8'),
      spriteBuilderLua: readFileSync(resolve('spec/lua_sdk/wfws_sdk/lib/wfws_sprite_builder.lua'), 'utf8'),
    },
  };
  const tazerEmitted = await emitPackFiles(singleWeaponPack(tazerProject), tazerLibs, async () => null);
  const tazerPaths = [...tazerEmitted.keys()];
  check(
    'Tazer export writes deduplicated worm_weaponlnk.png and worm_wthrow.png',
    tazerPaths.some((p) => p.endsWith('/worm_weaponlnk.png')) &&
      tazerPaths.some((p) => p.endsWith('/worm_wthrow.png')) &&
      !tazerPaths.some((p) => p.endsWith('/worm_weaponfire.png')),
    JSON.stringify(tazerPaths.filter((p) => p.includes('worm_'))),
  );
  const tazerModFiles: ModFile[] = [...tazerEmitted.entries()].map(([path, content]) => ({
    path,
    text: typeof content === 'string' ? content : '',
    bytes: content instanceof Uint8Array ? content : undefined,
  }));
  const tazerBundles = readBundles(tazerModFiles);
  const tazerModWeapons = readWeapons(tazerBundles, tazerModFiles);
  const tazerReimported = tazerModWeapons[0]
    ? await importBundleWeapon(tazerModWeapons[0], tazerModFiles)
    : undefined;
  check(
    'Tazer bundle round-trips wormSprites back cleanly',
    tazerReimported?.project.wormSprites?.enabled === true &&
      !tazerReimported?.project.hold?.enabled &&
      tazerReimported?.project.wormSprites?.poses?.weaponlnk?.frames === 32 &&
      tazerReimported?.project.wormSprites?.poses?.wthrow?.frames === 10 &&
      tazerReimported?.project.wormSprites?.poses?.weaponfire?.frames === 32,
    JSON.stringify({
      enabled: tazerReimported?.project.wormSprites?.enabled,
      holdEnabled: tazerReimported?.project.hold?.enabled,
      lnk: tazerReimported?.project.wormSprites?.poses?.weaponlnk?.frames,
      wthrow: tazerReimported?.project.wormSprites?.poses?.wthrow?.frames,
      fire: tazerReimported?.project.wormSprites?.poses?.weaponfire?.frames,
    }),
  );

  // Cross-library resolution: cweps -> cweps_gfx
  const cwepsLib = libs['cweps.pxl'];
  const cwepsGfxLib = libs['cweps_gfx.pxl'];
  const headings = cwepsLib.weapons.filter((w) => w.isSectionHeading);
  check('cweps section headings flagged (9)', headings.length === 9, `got ${headings.length}`);
  const gravler = cwepsLib.weapons.find((w) => w.name === 'Gravler');
  const gravlerIcon = resolvePxlArt(gravler?.icon, [cwepsLib, cwepsGfxLib], cwepsLib.key);
  check(
    'cweps Gravler icon resolves from cweps_gfx',
    gravlerIcon?.lib.fileName === 'cweps_gfx.pxl' && gravlerIcon.art.name === 'ico_grvlr.png',
    gravlerIcon ? `${gravlerIcon.lib.fileName}:${gravlerIcon.art.name}` : 'missing',
  );

  // Non-SPB native projectile sprite check (Ion Bomb has no scriptFlight -> packArt.strike_sprite, not Sprite Builder)
  const ionBomb = cwepsLib.weapons.find((w) => w.name === 'Ion Bomb');
  const ionImport = ionBomb ? importPxlWeapon(ionBomb, cwepsLib, [cwepsLib, cwepsGfxLib]) : undefined;
  check(
    'Ion Bomb (non-SPB) attaches ionba.png to packArt.strike_sprite instead of Sprite Builder',
    ionImport?.project?.packArt?.strike_sprite?.fileName === 'ionba.png' &&
      !ionImport?.project?.missileSprite?.enabled,
    JSON.stringify({
      strikeSprite: ionImport?.project?.packArt?.strike_sprite?.fileName,
      frames: ionImport?.project?.packArt?.strike_sprite?.frames,
      builderEnabled: ionImport?.project?.missileSprite?.enabled,
    }),
  );

  // Javelin bundle export + re-import round trip
  const donor = stockDonor('grenade')!;
  const javProject: WeaponProject = {
    ...(donor as WeaponProject),
    donorBaseline: stockDonorBaseline('grenade'),
    body: { ...DEFAULT_BODY, ...(donor.body ?? {}), clustlet: { ...DEFAULT_BODY.clustlet, ...(donor.body?.clustlet ?? {}) } },
    action: donor.action ?? 'none',
    burst: donor.burst ?? 'nothing',
    recordOverrides: { ...(donor.recordOverrides ?? {}) },
    fireType: 'power',
    specialSubtype: donor.specialSubtype ?? 0,
    teleport: false,
    id: 'wfws.grenade',
    name: 'Grenade',
    description: '',
    version: '0.1.0',
    author: 'test',
    slot: 'grenade',
    based_on: 'grenade',
    panel_icon: 'grenade',
    defaults: { ammo: 3, delay: 0, crateChance: 15, crateType: 'weapon', afterUse: 'retreat' },
    roamConfig: { ...DEFAULT_ROAM },
    digConfig: { ...DEFAULT_DIG },
    fireConfig: { ...DEFAULT_FIRE },
    missileSprite: {
      enabled: false, mode: 'stock', stockSprite: 'grenade', sheet: '', anim: 'rotation',
      frames: 1, fps: 15, animSpeed: 1, spinRate: 1, scale: 1, mirror: true, z: 5,
      animate: false, spin: true, hideStock: true,
    },
    bitFlight: { ...DEFAULT_ROLE_ART },
    behaviorArt: {},
    roamSheets: { flight1: {}, flight2: {} },
    ribbonTrail: { enabled: false, max: 12, every: 2, vanish: 2, coreWidth: 8, glowWidth: 13, noise: 0, rainbow: false, color: '#ffffff', target: 'main' },
    explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT },
    terrainStamp: { ...DEFAULT_TERRAIN_STAMP },
    customSounds: { ...DEFAULT_CUSTOM_SOUNDS },
    extraDependencies: [],
    hold: {
      enabled: false, sheet: '', handType: 'mid', handRadius: 10, weapRadius: -8,
      weapRotation: 0, scale: 1, handScale: 1, frames: 1, fps: 15, animate: false,
      drawHand: true, keepWhileFiring: false, thrown: true, putAway: false,
      handRad: 10, handRadLower: 0, handRadUpper: 0,
    },
    packArt: {},
    customSprites: {},
    enableCustomLua: false,
    customLuaSnippet: '',
    useWepFile: false,
    ...(javImport.project ?? {}),
  } as WeaponProject;

  const libsForExport: PackLibraries = {
    wfws: {
      modToml: readFileSync(resolve('spec/lua_sdk/wfws_sdk/mod.toml'), 'utf8'),
      spriteBuilderLua: readFileSync(resolve('spec/lua_sdk/wfws_sdk/lib/wfws_sprite_builder.lua'), 'utf8'),
    },
  };
  const emitted = await emitPackFiles(singleWeaponPack(javProject), libsForExport, async () => null);
  const holdPngEntry = [...emitted.entries()].find(([k]) => k.endsWith('/hold.png'));
  const libHoldArt = javLib.art.find((a) => a.name === 'spb_javelin.png');
  const holdBytesMatch =
    !!holdPngEntry &&
    !!libHoldArt &&
    holdPngEntry[1] instanceof Uint8Array &&
    Buffer.from(holdPngEntry[1]).equals(Buffer.from(libHoldArt.bytesOf()));
  check('Javelin exported hold.png matches library spb_javelin.png bytes', holdBytesMatch);

  const modTomlEntry = [...emitted.entries()].find(
    ([k]) => k === 'javelin/mod.toml' || k.endsWith('/javelin/mod.toml'),
  );
  const modTomlText = typeof modTomlEntry?.[1] === 'string' ? modTomlEntry[1] : '';
  check('Javelin mod.toml declares frames = 12', /frames\s*=\s*12/.test(modTomlText));

  const modFiles: ModFile[] = [...emitted.entries()].map(([path, content]) => ({
    path,
    text: typeof content === 'string' ? content : '',
    bytes: content instanceof Uint8Array ? content : undefined,
  }));
  const bundles = readBundles(modFiles);
  const modWeapons = readWeapons(bundles, modFiles);
  const reimported = modWeapons[0] ? await importBundleWeapon(modWeapons[0], modFiles) : undefined;
  check(
    'Javelin bundle re-imports with hold.frames === 12 and weapRadius === -11.8',
    reimported?.project.hold?.frames === 12 && reimported?.project.hold?.weapRadius === -11.8,
  );

  // Combined Sprite Builder (`hold.enabled`) + `worm_sprites` round trip
  const combinedProject: WeaponProject = {
    ...javProject,
    id: 'wfws.combined_posture',
    name: 'Combined Posture',
    wormSprites: {
      enabled: true,
      poses: {
        weaponlnk: tazerImport.project?.wormSprites?.poses?.weaponlnk,
        weaponfire: tazerImport.project?.wormSprites?.poses?.weaponfire,
      },
    },
  };
  const combinedLua = generateLuaCode(combinedProject);
  check(
    'Combined Lua emits hold + merged worm_sprites (custom weaponlnk/weaponfire + holds.PX_POSTURE.wthrow)',
    combinedLua.includes('hold = {') &&
      combinedLua.includes('worm_sprites = {') &&
      combinedLua.includes('wthrow = holds.PX_POSTURE.wthrow') &&
      !combinedLua.includes('holds.PX_POSTURE.weaponlnku') &&
      combinedLua.includes('weaponfire = '),
  );
  const combinedEmitted = await emitPackFiles(singleWeaponPack(combinedProject), libsForExport, async () => null);
  const combinedPaths = [...combinedEmitted.keys()];
  check(
    'Combined export writes both hold.png and deduplicated worm_weaponlnk.png',
    combinedPaths.some((p) => p.endsWith('/hold.png')) &&
      combinedPaths.some((p) => p.endsWith('/worm_weaponlnk.png')),
  );
  const combinedModFiles: ModFile[] = [...combinedEmitted.entries()].map(([path, content]) => ({
    path,
    text: typeof content === 'string' ? content : '',
    bytes: content instanceof Uint8Array ? content : undefined,
  }));
  const combinedBundles = readBundles(combinedModFiles);
  const combinedWeapons = readWeapons(combinedBundles, combinedModFiles);
  const combinedReimported = combinedWeapons[0]
    ? await importBundleWeapon(combinedWeapons[0], combinedModFiles)
    : undefined;
  check(
    'Combined bundle round-trips both hold and wormSprites cleanly',
    combinedReimported?.project.hold?.enabled === true &&
      combinedReimported?.project.wormSprites?.enabled === true &&
      combinedReimported?.project.wormSprites?.poses?.weaponlnk?.frames === 32 &&
      combinedReimported?.project.wormSprites?.poses?.weaponfire?.frames === 32,
  );

  // Air strike direct trailer PNGs + SetSpriteOverride + require dependency resolution
  const bowsBuf = toArrayBuffer(readFileSync(resolve(LIBS_DIR, 'weapon_bows_curtis_sb.pxl')));
  const bowsLib = parsePxlLibrary(bowsBuf, 'weapon_bows_curtis_sb.pxl');
  const missingWithoutDeps = missingLibraryRequires(bowsLib, [bowsLib]);
  check(
    'weapon_bows_curtis_sb reports unloaded sprite_curtis_* requires',
    ['sprite_curtis_259', 'sprite_curtis_261', 'sprite_curtis_451'].every((r) =>
      missingWithoutDeps.includes(r),
    ),
    JSON.stringify(missingWithoutDeps),
  );

  const cur259 = parsePxlLibrary(
    toArrayBuffer(readFileSync(resolve(LIBS_DIR, 'sprite_curtis_259.pxl'))),
    'sprite_curtis_259.pxl',
  );
  const cur261 = parsePxlLibrary(
    toArrayBuffer(readFileSync(resolve(LIBS_DIR, 'sprite_curtis_261.pxl'))),
    'sprite_curtis_261.pxl',
  );
  const cur451 = parsePxlLibrary(
    toArrayBuffer(readFileSync(resolve(LIBS_DIR, 'sprite_curtis_451.pxl'))),
    'sprite_curtis_451.pxl',
  );
  const bowsGroup = [bowsLib, cur259, cur261, cur451];

  const expArrowStrike = bowsLib.weapons.find((w) => w.name.includes('Exp. Arrow Strike'));
  check('Exp. Arrow Strike manifest missileSprite === multibc.png', expArrowStrike?.missileSprite === 'multibc.png');
  const expStrikeImport = expArrowStrike
    ? importPxlWeapon(expArrowStrike, bowsLib, bowsGroup)
    : undefined;
  check('Exp. Arrow Strike attaches packArt.strike_sprite (32 frames)', expStrikeImport?.project?.packArt?.strike_sprite?.frames === 32 && expStrikeImport.project.packArt.strike_sprite.fileName === 'multibc.png');
  check(
    'Exp. Arrow Strike resolves trail override 259 -> explosiveat.png (8f)',
    expStrikeImport?.project?.packArt?.missile_trail?.fileName === 'explosiveat.png' &&
      expStrikeImport?.project?.packArt?.missile_trail?.frames === 8,
  );

  const multiBoltStrike = bowsLib.weapons.find((w) => w.name.includes('Multi-Bolt Strike'));
  const mbStrikeImport = multiBoltStrike
    ? importPxlWeapon(multiBoltStrike, bowsLib, bowsGroup)
    : undefined;
  check('Multi-Bolt Strike attaches strike_sprite + cluster_sprite (multibc.png)', mbStrikeImport?.project?.packArt?.strike_sprite?.fileName === 'multibc.png' && mbStrikeImport?.project?.packArt?.cluster_sprite?.fileName === 'multibc.png');
  check('Multi-Bolt Strike resolves trail 451 (multibt.png) and bit trail 261 (reboundert.png)', mbStrikeImport?.project?.packArt?.missile_trail?.fileName === 'multibt.png' && mbStrikeImport?.project?.packArt?.cluster_trail?.fileName === 'reboundert.png');

  const alienBuf = toArrayBuffer(readFileSync(resolve(LIBS_DIR, 'weapon_air_alien_invasion.pxl')));
  const alienLib = parsePxlLibrary(alienBuf, 'weapon_air_alien_invasion.pxl');
  const alienImport = importPxlWeapon(alienLib.weapons[0], alienLib, [alienLib]);
  check(
    'Alien Invasion resolves SetSpriteOverride 703 -> energy ball b.png on cluster_sprite',
    alienImport.project?.packArt?.cluster_sprite?.fileName === 'energy ball b.png',
    alienImport.project?.packArt?.cluster_sprite?.fileName,
  );
  check(
    'Alien Invasion resolves SetSpriteOverride 701 -> ufo.png on packArt.strike_plane',
    alienImport.project?.packArt?.strike_plane?.fileName === 'ufo.png',
    alienImport.project?.packArt?.strike_plane?.fileName,
  );

  // Banana Express: SetSpriteOverride 704 -> packArt.strike_plane -> plane = "..." -> modLib round-trip
  const bananaBuf = toArrayBuffer(readFileSync(resolve(LIBS_DIR, 'weapon_air_banana_express.pxl')));
  const bananaLib = parsePxlLibrary(bananaBuf, 'weapon_air_banana_express.pxl');
  const bananaImport = importPxlWeapon(bananaLib.weapons[0], bananaLib, [bananaLib]);
  check(
    'Banana Express resolves SetSpriteOverride 704 -> banana plane.png on packArt.strike_plane',
    bananaImport.project?.packArt?.strike_plane?.fileName === 'banana plane.png' &&
      bananaImport.project?.packArt?.strike_plane?.frames === 1,
    JSON.stringify(bananaImport.project?.packArt?.strike_plane),
  );
  if (bananaImport.project) {
    const bananaProject: WeaponProject = {
      ...javProject,
      ...bananaImport.project,
    } as WeaponProject;
    const bananaLua = generateLuaCode(bananaProject);
    check(
      'Banana Express Lua emits top-level plane = "sprites/banana_express/plane.png"',
      bananaLua.includes('plane = "sprites/banana_express/plane.png",'),
    );
    const bananaEmitted = await emitPackFiles(
      singleWeaponPack(bananaProject),
      libsForExport,
      async () => null,
    );
    const bananaModFiles: ModFile[] = [...bananaEmitted.entries()].map(([path, content]) => ({
      path,
      text: typeof content === 'string' ? content : '',
      bytes: content instanceof Uint8Array ? content : undefined,
    }));
    check(
      'Banana Express export writes sprites/banana_express/plane.png',
      bananaModFiles.some((f) => f.path.endsWith('/sprites/banana_express/plane.png')),
    );
    const bananaBundles = readBundles(bananaModFiles);
    const bananaWeapons = readWeapons(bananaBundles, bananaModFiles);
    const bananaReimported = bananaWeapons[0]
      ? await importBundleWeapon(bananaWeapons[0], bananaModFiles)
      : undefined;
    check(
      'Banana Express bundle round-trips packArt.strike_plane back from plane = "..."',
      bananaReimported?.project.packArt?.strike_plane?.frames === 1 &&
        !!bananaReimported?.project.packArt?.strike_plane?.file,
    );
  }

  // PX SPB main-only rule: homing/roam/dig inherit main missile; clusters stay native unless explicit
  const homingArrow = bowsLib.weapons.find((w) => w.name.includes('Homing Arrow'));
  const homingImport = homingArrow ? importPxlWeapon(homingArrow, bowsLib, bowsGroup) : undefined;
  check(
    'Homing Arrow SPB resolves homing sprite override onto behaviorArt.homing (builder) instead of dropping it',
    homingImport?.project?.missileSprite?.enabled === true &&
      homingImport?.project?.behaviorArt?.homing?.mode === 'builder' &&
      homingImport?.project?.behaviorArt?.homing?.sheetFile?.name === 'multibt.png',
  );
  check(
    'Homing Arrow resolves homing trail #259 onto packArt.missile_homing_trail',
    homingImport?.project?.packArt?.missile_homing_trail?.fileName === 'explosiveat.png' &&
      homingImport?.project?.packArt?.missile_homing_trail?.frames === 8,
  );
  if (homingImport?.project) {
    const homingLua = generateLuaCode({
      ...javProject,
      ...homingImport.project,
      body: {
        ...DEFAULT_BODY,
        ...homingImport.project.body,
        clustlet: {
          ...DEFAULT_BODY.clustlet,
          ...homingImport.project.body?.clustlet,
        },
      },
    } as WeaponProject);
    check(
      'Homing Arrow Lua diffs against stock.homing_missile, zeroes homing.sprite (builder owns homing), and never leaks #259',
      homingImport.project.useWepFile === false &&
        !homingImport.project.wepFile &&
        homingLua.includes('copy_from = "stock.homing_missile",') &&
        homingLua.includes('          sprite = 0,') &&
        !homingLua.includes('259'),
    );
  }
  const homingBlind = homingArrow ? importPxlWeapon(homingArrow, bowsLib, [bowsLib]) : undefined;
  check(
    'Blind Homing Arrow (no sprite_curtis_259) falls back missile.homing.trail.sprite -> 131',
    homingBlind?.project?.recordOverrides?.['missile.homing.trail.sprite'] === '131' &&
      !homingBlind?.project?.packArt?.missile_homing_trail,
  );
  const explosiveArrow = bowsLib.weapons.find((w) => w.name.includes('Explosive Arrow'));
  const explosiveBlind = explosiveArrow ? importPxlWeapon(explosiveArrow, bowsLib, [bowsLib]) : undefined;
  check(
    'Blind Explosive Arrow (no sprite_curtis_259) falls back missile.trail.sprite -> 131',
    explosiveBlind?.project?.recordOverrides?.['missile.trail.sprite'] === '131',
  );
  const multiBolt = bowsLib.weapons.find((w) => w.name === 'Multi-Bolt');
  const multiBoltBlind = multiBolt ? importPxlWeapon(multiBolt, bowsLib, [bowsLib]) : undefined;
  check(
    'Blind Multi-Bolt falls back both missile.trail.sprite (451->131) and clustlet.trail (261->131)',
    multiBoltBlind?.project?.recordOverrides?.['missile.trail.sprite'] === '131' &&
      multiBoltBlind?.project?.body?.clustlet?.trail === '131',
  );
  const smartBomb = cwepsLib.weapons.find((w) => w.name.trim() === 'S.M.A.R.T Bomb');
  const smartImport = smartBomb ? importPxlWeapon(smartBomb, cwepsLib, [cwepsLib, cwepsGfxLib]) : undefined;
  check(
    'S.M.A.R.T Bomb resolves clustlet homing_trail_sprite #246 onto packArt.cluster_homing_trail',
    smartImport?.project?.packArt?.cluster_homing_trail?.fileName === 'smrtbt.png' &&
      smartImport?.project?.packArt?.cluster_homing_trail?.frames === 8,
  );
  const smartBlind = smartBomb ? importPxlWeapon(smartBomb, cwepsLib, [cwepsLib]) : undefined;
  check(
    'Blind S.M.A.R.T Bomb falls back clustlet homing_trail_sprite #246 -> 131',
    smartBlind?.project?.body?.clustlet?.homing_trail_sprite === 131 &&
      !smartBlind?.project?.packArt?.cluster_homing_trail,
  );
  const beesPath = resolve(LIBS_DIR, 'weapon_bees_sb.pxl');
  if (existsSync(beesPath)) {
    const beesLib = parsePxlLibrary(toArrayBuffer(readFileSync(beesPath)), 'weapon_bees_sb.pxl');
    const queenBee = beesLib.weapons.find((w) => w.name === 'Queen Bee');
    const queenImport = queenBee ? importPxlWeapon(queenBee, beesLib, [beesLib]) : undefined;
    check(
      'Queen Bee resolves clustlet homing_trail_sprite #712 onto packArt.cluster_homing_trail',
      queenImport?.project?.packArt?.cluster_homing_trail?.fileName === 'beect.png' &&
        queenImport?.project?.packArt?.cluster_homing_trail?.frames === 9,
    );
  }
  const expArrowImport = explosiveArrow
    ? importPxlWeapon(explosiveArrow, bowsLib, bowsGroup)
    : undefined;
  check(
    'Explosive Arrow SPB leaves bitFlight unset/native (SPB is main-only)',
    expArrowImport?.project?.missileSprite?.enabled === true && !expArrowImport?.project?.bitFlight,
  );

  // cweps multi-variable Params1..54 + weapName1..72 + sprite1..48 SPB resolution + sbthr* blank pose guard
  const cwepsReal = cwepsLib.weapons.filter((w) => !w.isSectionHeading);
  const cwepsRazor = cwepsReal.find((w) => w.name === 'Razor Storm');
  const cwepsRazorImport = cwepsRazor
    ? importPxlWeapon(cwepsRazor, cwepsLib, [cwepsLib, cwepsGfxLib])
    : undefined;
  const cwepsRazorProject = cwepsRazorImport?.project;
  check(
    'Razor Storm (Armageddon Special subtype 24) imports the meteor body',
    cwepsRazorImport?.success === true &&
      cwepsRazorProject?.fireType === 'special' &&
      cwepsRazorProject?.specialSubtype === 24 &&
      Object.keys(cwepsRazorProject?.recordOverrides ?? {}).some((key) =>
        key.startsWith('armageddon.meteor.'),
      ),
    cwepsRazorImport?.error ??
      `${cwepsRazorProject?.fireType}/${cwepsRazorProject?.specialSubtype} ${Object.keys(cwepsRazorProject?.recordOverrides ?? {}).length} overrides`,
  );
  const cwepsMissingHold = cwepsReal.filter((w) => {
    const hasSb = w.holdSlots.some((s) => /^sb/i.test(s));
    if (!hasSb) return false;
    const res = importPxlWeapon(w, cwepsLib, [cwepsLib, cwepsGfxLib]);
    return !res.project?.hold?.enabled || !res.project?.hold?.sheetFile;
  });
  check(
    'cweps multi-var CWormAnimParams resolves hold SPB sheet for every sb* weapon',
    cwepsMissingHold.length === 0,
    cwepsMissingHold.map((w) => w.name).join(', '),
  );
  const cwepsFrag = cwepsReal.find((w) => w.name === 'Frag Grenade');
  const cwepsFragImport = cwepsFrag ? importPxlWeapon(cwepsFrag, cwepsLib, [cwepsLib, cwepsGfxLib]) : undefined;
  check(
    'cweps Frag Grenade uses SPB hold fraga.png and filters blank sbthr* wormSprites',
    cwepsFragImport?.project?.hold?.enabled === true &&
      cwepsFragImport?.project?.hold?.sheetFile?.name === 'fraga.png' &&
      !cwepsFragImport?.project?.wormSprites?.enabled,
  );
  const cwepsBurstRifle = cwepsReal.find((w) => w.name === 'Burst Rifle');
  const cwepsBurstImport = cwepsBurstRifle
    ? importPxlWeapon(cwepsBurstRifle, cwepsLib, [cwepsLib, cwepsGfxLib])
    : undefined;
  check(
    'cweps Burst Rifle retains direct 9-slot wormSprites (abrsp/pbrsp/fbrsp)',
    cwepsBurstImport?.project?.wormSprites?.enabled === true &&
      Object.keys(cwepsBurstImport?.project?.wormSprites?.poses ?? {}).length === 9,
  );

  // Fire subtype -> SPB hold mode & PX Weapon Sprite (+0x2C) fallback checks
  const cwepsSkipper = cwepsReal.find((w) => w.name === 'Skipper');
  const cwepsSkipperImport = cwepsSkipper ? importPxlWeapon(cwepsSkipper, cwepsLib, [cwepsLib, cwepsGfxLib]) : undefined;
  check(
    'cweps Skipper (subtype 1) sets SPB keepWhileFiring=true, putAway=true, thrown=false',
    cwepsSkipperImport?.project?.hold?.keepWhileFiring === true &&
      cwepsSkipperImport?.project?.hold?.putAway === true &&
      cwepsSkipperImport?.project?.hold?.thrown === false,
  );
  const cwepsGravlerFd = cwepsReal.find((w) => w.name === 'Gravler FD');
  const cwepsGravlerFdImport = cwepsGravlerFd
    ? importPxlWeapon(cwepsGravlerFd, cwepsLib, [cwepsLib, cwepsGfxLib])
    : undefined;
  check(
    'cweps Frag Grenade (subtype 0) and Gravler FD (subtype 2) set SPB thrown=true only',
    cwepsFragImport?.project?.hold?.thrown === true &&
      cwepsFragImport?.project?.hold?.keepWhileFiring === false &&
      cwepsFragImport?.project?.hold?.putAway === false &&
      cwepsGravlerFdImport?.project?.hold?.thrown === true &&
      cwepsGravlerFdImport?.project?.hold?.keepWhileFiring === false &&
      cwepsGravlerFdImport?.project?.hold?.putAway === false,
  );
  const cwepsPetrolRocket = cwepsReal.find((w) => w.name === 'Petrol Rocket');
  const cwepsPetrolImport = cwepsPetrolRocket
    ? importPxlWeapon(cwepsPetrolRocket, cwepsLib, [cwepsLib, cwepsGfxLib])
    : undefined;
  const cwepsPetrolLua = cwepsPetrolImport?.project ? generateLuaCode(cwepsPetrolImport.project as WeaponProject) : '';
  check(
    'cweps Petrol Rocket (subtype 3, 0x2c=7) infers bazooka donor without fruit hold_as',
    cwepsPetrolImport?.project?.based_on === 'bazooka' && !/\bhold_as\s*=/.test(cwepsPetrolLua),
    cwepsPetrolImport?.project?.based_on,
  );
  const cwepsHomingMortar = cwepsReal.find((w) => w.name === 'Homing Mortar');
  const cwepsMortarImport = cwepsHomingMortar
    ? importPxlWeapon(cwepsHomingMortar, cwepsLib, [cwepsLib, cwepsGfxLib])
    : undefined;
  const cwepsMortarLua = cwepsMortarImport?.project ? generateLuaCode(cwepsMortarImport.project as WeaponProject) : '';
  check(
    'cweps Homing Mortar (subtype 2, 0x2c=11, zero sprite) falls back hold_as = "stock.homing_missile"',
    /hold_as = "stock\.homing_missile"/.test(cwepsMortarLua),
  );
}

// Always verify subtype -> hold mode & +0x2C mapping independently of external PXL mount
{
  const fireSubtypes = [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 18];
  const throwSubtypes = [0, 2];
  const otherSubtypes = [13, 19, 24, 70, 200];
  check(
    'holdFireModeForSubtype maps fire subtypes (1,3..12,18) to keepWhileFiring + putAway',
    fireSubtypes.every((s) => {
      const m = holdFireModeForSubtype(s);
      return m.keepWhileFiring && m.putAway && !m.thrown;
    }),
  );
  check(
    'holdFireModeForSubtype maps throw subtypes (0,2) to thrown=true only',
    throwSubtypes.every((s) => {
      const m = holdFireModeForSubtype(s);
      return m.thrown && !m.keepWhileFiring && !m.putAway;
    }),
  );
  check(
    'holdFireModeForSubtype leaves strike/utility/special subtypes false',
    otherSubtypes.every((s) => {
      const m = holdFireModeForSubtype(s);
      return !m.thrown && !m.keepWhileFiring && !m.putAway;
    }),
  );
  check(
    'wepWeaponSpriteToStockDonor maps PX Weapon Sprite ids (2,3,4,7,11,12)',
    wepWeaponSpriteToStockDonor(7) === 'bazooka' &&
      wepWeaponSpriteToStockDonor(11) === 'homing_missile' &&
      wepWeaponSpriteToStockDonor(12) === 'sheep_launcher' &&
      wepWeaponSpriteToStockDonor(2) === 'grenade' &&
      wepWeaponSpriteToStockDonor(4) === 'cluster_bomb' &&
      wepWeaponSpriteToStockDonor(3) === 'banana_bomb' &&
      wepWeaponSpriteToStockDonor(0) === undefined,
  );
}

// 5. Synthetic self-contained SetSpriteOverride & scoped pack-art round-trip tests
{
  // 5a. Script scanner: inline LoadSprite + simple variable alias
  const scanned = readSpriteScripts([
    `
    SetSpriteOverride(260, LoadSprite(GetAttachment("inline_ov.png"), 6, 0));
    base_file = GetAttachment("alias_ov.png");
    base_spr = LoadSprite(base_file, 4, 0);
    alias_spr = base_spr;
    SetSpriteOverride(261, alias_spr);
    var_file = GetAttachment("inline_var.png");
    SetSpriteOverride(262, LoadSprite(var_file, 5, 0));
    `,
  ]);
  check(
    'readSpriteScripts parses inline SetSpriteOverride(id, LoadSprite(GetAttachment(...)))',
    scanned.spriteOverrides.get(260) === 'inline_ov.png' &&
      scanned.frameCounts.get('inline_ov.png') === 6,
    JSON.stringify([...scanned.spriteOverrides.entries()]),
  );
  check(
    'readSpriteScripts parses simple sprite variable alias (alias_spr = base_spr)',
    scanned.spriteOverrides.get(261) === 'alias_ov.png' &&
      scanned.frameCounts.get('alias_ov.png') === 4,
  );
  check(
    'readSpriteScripts parses inline SetSpriteOverride(id, LoadSprite(fileVar, frames))',
    scanned.spriteOverrides.get(262) === 'inline_var.png' &&
      scanned.frameCounts.get('inline_var.png') === 5,
  );

  // 5b. Full PXL -> Lua -> pack export -> modLib round-trip for homing trails,
  //     bit homing sprite, main dig sprites, and cluster bit dig sprites.
  const tinyPng = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54,
    0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
    0x0d, 0x0a, 0x2d, 0xb4,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
  ]);
  const makeWepBytes = (opts: {
    name: string;
    action: number;
    burst: number;
    homingSprite?: number;
    homingTrail?: number;
    digDive?: number;
    dig1?: number;
    dig2?: number;
    dig3?: number;
    bitAction?: number;
    bitHomingSprite?: number;
    bitHomingTrail?: number;
    bitDigDive?: number;
    bitDig1?: number;
    bitDig2?: number;
    bitDig3?: number;
  }): Uint8Array => {
    const out = new Uint8Array(0x1e4 + 64);
    const dv = new DataView(out.buffer);
    out.set([0x06, 0xdd, 0xbb, 0x5a], 0);
    // Missile fire type 1, method 3 (offsets relative to slab start 0x04)
    dv.setInt32(0x04 + 0x30, 1, true);
    dv.setInt32(0x04 + 0x38, 3, true);
    dv.setInt32(0x04 + 0x60, 50, true); // missile.sprite = grenade
    dv.setInt32(0x04 + 0xa4, opts.action, true);
    dv.setInt32(0x04 + 0xf0, opts.burst, true);
    if (opts.action === 1) {
      dv.setInt32(0x04 + 0xc4, 1, true); // homing kind lock
      dv.setInt32(0x04 + 0xac, opts.homingSprite ?? 0, true);
      dv.setInt32(0x04 + 0xb4, opts.homingTrail ?? 0, true);
      dv.setInt32(0x04 + 0xb8, 25, true); // trail power
      dv.setInt32(0x04 + 0xbc, 100, true); // trail speed
    } else if (opts.action === 4) {
      dv.setInt32(0x04 + 0xb0, 90, true); // dig sound
      dv.setInt32(0x04 + 0xb4, opts.digDive ?? 0, true);
      dv.setInt32(0x04 + 0xb8, opts.dig1 ?? 0, true);
      dv.setInt32(0x04 + 0xbc, opts.dig2 ?? 0, true);
      dv.setInt32(0x04 + 0xc0, opts.dig3 ?? 0, true);
    }
    if (opts.burst === 1) {
      dv.setInt32(0x04 + 0x104, 3, true); // cluster count
      dv.setInt32(0x04 + 0x168, opts.bitAction ?? 0, true);
      if (opts.bitAction === 1) {
        dv.setInt32(0x04 + 0x188, 1, true); // bit homing kind lock
        dv.setInt32(0x04 + 0x170, opts.bitHomingSprite ?? 0, true);
        dv.setInt32(0x04 + 0x178, opts.bitHomingTrail ?? 0, true);
        dv.setInt32(0x04 + 0x17c, 20, true);
        dv.setInt32(0x04 + 0x180, 90, true);
      } else if (opts.bitAction === 4) {
        dv.setInt32(0x04 + 0x174, 90, true); // bit dig sound
        dv.setInt32(0x04 + 0x178, opts.bitDigDive ?? 0, true);
        dv.setInt32(0x04 + 0x17c, opts.bitDig1 ?? 0, true);
        dv.setInt32(0x04 + 0x180, opts.bitDig2 ?? 0, true);
        dv.setInt32(0x04 + 0x184, opts.bitDig3 ?? 0, true);
      }
    }
    for (let i = 0; i < opts.name.length && i < 31; i++) {
      out[0x1e4 + i] = opts.name.charCodeAt(i);
    }
    return out;
  };
  const makeFakeLib = (
    key: string,
    weapons: { name: string; bytes: Uint8Array }[],
    images: Record<string, number>,
    overrides: Record<number, string>,
    requires: string[] = [],
  ): ReturnType<typeof parsePxlLibrary> => ({
    key,
    fileName: `${key}.pxl`,
    version: 1,
    items: [],
    weapons: weapons.map((w) => ({
      itemName: `${w.name}.wep`,
      name: w.name,
      id: w.name.toLowerCase().replace(/\s+/g, '_'),
      isSectionHeading: false,
      icon: '',
      art: [],
      holdSlots: [],
      poseSlots: {},
      offset: 0,
      length: w.bytes.byteLength,
      bytesOf: () => w.bytes,
    })),
    art: Object.keys(images).map((name) => ({
      name,
      kind: 'image' as const,
      mime: 'image/png',
      offset: 0,
      length: tinyPng.byteLength,
      bytesOf: () => tinyPng,
    })),
    scripts: [],
    parsedScripts: {
      frameCounts: new Map(Object.entries(images)),
      frameCountsRaw: new Map(Object.entries(images)),
      holdParams: [],
      flightParams: [],
      sounds: [],
      requires,
      spriteOverrides: new Map(Object.entries(overrides).map(([k, v]) => [Number(k), v])),
    },
    buffer: new ArrayBuffer(0),
  });

  const makeBase = (id: string, name: string): WeaponProject => {
    const donor = stockDonor('grenade') as Partial<WeaponProject>;
    return {
      ...(donor as WeaponProject),
      id,
      name,
      based_on: 'stock.grenade',
      donorBaseline: stockDonorBaseline('grenade') as WeaponProject['donorBaseline'],
      defaults: { ammo: 1, delay: 0, crateChance: 0, crateType: 'weapon', afterUse: 'end' },
      fireType: 'power',
      body: { ...DEFAULT_BODY, ...(donor.body ?? {}) },
      roamConfig: { ...DEFAULT_ROAM },
      digConfig: { ...DEFAULT_DIG },
      fireConfig: { ...DEFAULT_FIRE },
      recordOverrides: { ...(donor.recordOverrides ?? {}) },
      customSprites: {},
      customSounds: { ...DEFAULT_CUSTOM_SOUNDS },
      explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT },
      terrainStamp: { ...DEFAULT_TERRAIN_STAMP },
      packArt: {},
    } as WeaponProject;
  };
  const emptyLibs: PackLibraries = {};

  // 5b-i. Homing main + homing cluster bit (no misrouting of missile.homing.sprite!)
  const homingWepBytes = makeWepBytes({
    name: 'Synth Homing Cluster',
    action: 1,
    burst: 1,
    homingSprite: 705,
    homingTrail: 706,
    bitAction: 1,
    bitHomingSprite: 707,
    bitHomingTrail: 708,
  });
  const synthHomingLib = makeFakeLib(
    'synth_homing',
    [{ name: 'Synth Homing Cluster', bytes: homingWepBytes }],
    {
      'main_homing.png': 1,
      'main_homing_trail.png': 4,
      'bit_homing.png': 1,
      'bit_homing_trail.png': 3,
    },
    {
      705: 'main_homing.png',
      706: 'main_homing_trail.png',
      707: 'bit_homing.png',
      708: 'bit_homing_trail.png',
    },
    ['missing_dep'],
  );
  const synHomingImp = importPxlWeapon(synthHomingLib.weapons[0], synthHomingLib, [synthHomingLib]);
  check(
    'synthetic homing cluster: routes missile.homing.sprite -> behaviorArt.homing, bit homing -> cluster_homing_sprite, and both trails -> packArt',
    synHomingImp.project?.behaviorArt?.homing?.sheetFile?.name === 'main_homing.png' &&
      synHomingImp.project?.packArt?.missile_homing_trail?.fileName === 'main_homing_trail.png' &&
      synHomingImp.project?.packArt?.cluster_homing_sprite?.fileName === 'bit_homing.png' &&
      synHomingImp.project?.packArt?.cluster_homing_trail?.fileName === 'bit_homing_trail.png',
    JSON.stringify({
      homing: synHomingImp.project?.behaviorArt?.homing?.sheetFile?.name,
      packArt: Object.keys(synHomingImp.project?.packArt ?? {}),
    }),
  );
  if (synHomingImp.project) {
    const proj = { ...makeBase('wfws.test.syn_homing', 'Synth Homing Cluster'), ...synHomingImp.project } as WeaponProject;
    delete (proj as Partial<WeaponProject>).behaviorArt;
    const lua = generateLuaCode(proj);
    check(
      'synthetic homing cluster Lua emits string pack paths for both homing trails and bit homing sprite',
      lua.includes('sprites/synth_homing_cluster/homing_trail.png') &&
        lua.includes('sprites/synth_homing_cluster/bit_homing_trail.png') &&
        lua.includes('cluster_homing_sprite = "sprites/synth_homing_cluster/bit_homing.png"'),
      lua,
    );
    const emitted = await emitPackFiles(singleWeaponPack(proj), emptyLibs, async () => null);
    const modFiles: ModFile[] = [...emitted.entries()].map(([path, content]) => ({
      path,
      text: typeof content === 'string' ? content : '',
      bytes: content instanceof Uint8Array ? content : undefined,
    }));
    const reimp = await importBundleWeapon(readWeapons(readBundles(modFiles), modFiles)[0], modFiles);
    check(
      'synthetic homing cluster round-trips missile_homing_trail and cluster_homing_trail through modLib',
      !!reimp.project.packArt?.missile_homing_trail?.file &&
        !!reimp.project.packArt?.cluster_homing_trail?.file &&
        reimp.project.packArt?.missile_homing_trail?.frames === 4 &&
        reimp.project.packArt?.cluster_homing_trail?.frames === 3,
      JSON.stringify(Object.keys(reimp.project.packArt ?? {})),
    );
  }

  // 5b-ii. Dig main + dig cluster bit
  const digMainBytes = makeWepBytes({
    name: 'Synth Main Dig',
    action: 4,
    burst: 0,
    digDive: 710,
    dig1: 711,
    dig2: 712,
    dig3: 713,
  });
  const digBitBytes = makeWepBytes({
    name: 'Synth Bit Dig',
    action: 0,
    burst: 1,
    bitAction: 4,
    bitDigDive: 714,
    bitDig1: 715,
    bitDig2: 716,
    bitDig3: 717,
  });
  const synthDigLib = makeFakeLib(
    'synth_dig',
    [
      { name: 'Synth Main Dig', bytes: digMainBytes },
      { name: 'Synth Bit Dig', bytes: digBitBytes },
    ],
    {
      'mdive.png': 2, 'mdig1.png': 2, 'mdig2.png': 2, 'mdig3.png': 2,
      'bdive.png': 3, 'bdig1.png': 3, 'bdig2.png': 3, 'bdig3.png': 3,
    },
    {
      710: 'mdive.png', 711: 'mdig1.png', 712: 'mdig2.png', 713: 'mdig3.png',
      714: 'bdive.png', 715: 'bdig1.png', 716: 'bdig2.png', 717: 'bdig3.png',
    },
    ['missing_dig_lib'],
  );
  const synMainDigImp = importPxlWeapon(synthDigLib.weapons[0], synthDigLib, [synthDigLib]);
  const synBitDigImp = importPxlWeapon(synthDigLib.weapons[1], synthDigLib, [synthDigLib]);
  if (synMainDigImp.project && synBitDigImp.project) {
    const mdProj = { ...makeBase('wfws.test.syn_mdig', 'Synth Main Dig'), ...synMainDigImp.project } as WeaponProject;
    const mdEmitted = await emitPackFiles(singleWeaponPack(mdProj), emptyLibs, async () => null);
    const mdFiles: ModFile[] = [...mdEmitted.entries()].map(([path, content]) => ({
      path,
      text: typeof content === 'string' ? content : '',
      bytes: content instanceof Uint8Array ? content : undefined,
    }));
    const mdReimp = await importBundleWeapon(readWeapons(readBundles(mdFiles), mdFiles)[0], mdFiles);
    check(
      'synthetic main dig sprites resolve, export, and round-trip dig_dive/dig_1..3',
      !!mdReimp.project.packArt?.dig_dive?.file &&
        !!mdReimp.project.packArt?.dig_1?.file &&
        !!mdReimp.project.packArt?.dig_2?.file &&
        !!mdReimp.project.packArt?.dig_3?.file,
      JSON.stringify(Object.keys(mdReimp.project.packArt ?? {})),
    );

    const bdProj = { ...makeBase('wfws.test.syn_bdig', 'Synth Bit Dig'), ...synBitDigImp.project } as WeaponProject;
    const bdEmitted = await emitPackFiles(singleWeaponPack(bdProj), emptyLibs, async () => null);
    const bdFiles: ModFile[] = [...bdEmitted.entries()].map(([path, content]) => ({
      path,
      text: typeof content === 'string' ? content : '',
      bytes: content instanceof Uint8Array ? content : undefined,
    }));
    const bdReimp = await importBundleWeapon(readWeapons(readBundles(bdFiles), bdFiles)[0], bdFiles);
    check(
      'synthetic cluster bit dig sprites resolve, export, and round-trip cluster_dig_dive/cluster_dig_1..3',
      !!bdReimp.project.packArt?.cluster_dig_dive?.file &&
        !!bdReimp.project.packArt?.cluster_dig_1?.file &&
        !!bdReimp.project.packArt?.cluster_dig_2?.file &&
        !!bdReimp.project.packArt?.cluster_dig_3?.file,
      JSON.stringify(Object.keys(bdReimp.project.packArt ?? {})),
    );
  }

  // 5c. Unresolved fallback tests (libraries not loaded)
  const emptyLib = makeFakeLib('empty_overrides', [], {}, {});
  const blindDigMain = importPxlWeapon(synthDigLib.weapons[0], makeFakeLib(
    'blind_dig',
    [{ name: 'Synth Main Dig', bytes: digMainBytes }],
    {},
    {},
    ['missing_dig_lib'],
  ), [emptyLib]);
  check(
    'unresolved main dig PX overrides fall back to stock Mole IDs (158, 159, 160, 160) and report missing require',
    blindDigMain.project?.digConfig?.dive_sprite === 158 &&
      blindDigMain.project?.digConfig?.sprite_1 === 159 &&
      blindDigMain.project?.digConfig?.sprite_2 === 160 &&
      blindDigMain.project?.digConfig?.sprite_3 === 160 &&
      blindDigMain.summary.some((s) => s.includes('missing_dig_lib')),
    JSON.stringify(blindDigMain.project?.digConfig),
  );
  const blindDigBit = importPxlWeapon(synthDigLib.weapons[1], makeFakeLib(
    'blind_bdig',
    [{ name: 'Synth Bit Dig', bytes: digBitBytes }],
    {},
    {},
    ['missing_bdig_lib'],
  ), [emptyLib]);
  check(
    'unresolved cluster bit dig PX overrides fall back to stock Mole IDs (158, 159, 160, 160) and report missing require',
    blindDigBit.project?.body?.clustlet?.dig?.dive_sprite === 158 &&
      blindDigBit.project?.body?.clustlet?.dig?.sprite_1 === 159 &&
      blindDigBit.project?.body?.clustlet?.dig?.sprite_2 === 160 &&
      blindDigBit.project?.body?.clustlet?.dig?.sprite_3 === 160 &&
      blindDigBit.summary.some((s) => s.includes('missing_bdig_lib')),
    JSON.stringify(blindDigBit.project?.body?.clustlet?.dig),
  );
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll PXL checks passed.');
