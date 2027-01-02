/**
 * WFWS bundle import check.
 *
 * Imports every weapon in the generated test pack (`bun run
 * tools/gen_test_pack.ts`) and asserts that the features the editor can set
 * come back: held art and its scale, the sprite builder's roles and parameters,
 * the ribbon trail, the explosion burst (overlay and blast), the sequential-fire
 * burst, custom WAVs, pack sheets and roaming strips -- with their files.
 *
 * Run: `bun run tools/check_mod_import.ts` (exits 1 on a failure).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WeaponProject } from '../src/types/weapon';
import type { ModFile } from '../src/utils/modLib/scan';
import { readBundles, readWeapons } from '../src/utils/modLib/scan';
import { parseToml } from '../src/utils/modLib/modToml';
import { importBundleWeapon } from '../src/utils/modLib/importWeapon';
import {
  extraHandSheetPath,
  generateLuaCode,
  generateActorMapEntry,
  generateModToml,
  holdSheetPath,
} from '../src/utils/luaGenerator';
import {
  DEFAULT_IMPORT_HOLD,
  DEFAULT_IMPORT_MISSILE,
  readBundleFeatures,
  unmodelledClaimKeys,
} from '../src/utils/modLib/importFeatures';
import { scanLua } from '../src/utils/modLib/luaTable';
import { DEFAULT_ROLE_ART } from '../src/data/spriteBuilder';
import { DEFAULT_EXPLOSION_EFFECT } from '../src/data/explosionPresets';
import { DEFAULT_FLIGHT_TRAIL } from '../src/data/flightTrail';
import { DEFAULT_MUZZLE_FLASH } from '../src/data/muzzleFlash';
import { DEFAULT_FIRE_SEQUENCE } from '../src/data/fireSequence';
import {
  DEFAULT_CONTACT_AURA,
  DEFAULT_CONTACT_AURA_BEAM,
  DEFAULT_CONTACT_AURA_EXPLOSION,
} from '../src/data/contactAura';
import { DEFAULT_OWNER_RIDE } from '../src/data/ownerRide';
import { DEFAULT_ARMAGEDDON } from '../src/data/armageddon';
import {
  DEFAULT_ACTOR_BASE,
  DEFAULT_ACTOR_FIRING,
  DEFAULT_ACTOR_SOUNDS,
} from '../src/data/actorBase';
import { DEFAULT_CUSTOM_SOUNDS } from '../src/data/soundPresets';
import { DEFAULT_BODY, DEFAULT_DIG, DEFAULT_FIRE, DEFAULT_ROAM } from '../src/data/defaults';
import { DEFAULT_COLLISION_EFFECT, DEFAULT_COLLISION_IMPACT } from '../src/data/collisionEffects';
import { stockDonorBaseline } from '../src/data/stockDonors';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BUNDLE = join(ROOT, 'test_pack', 'wftest_pack');

const failures: string[] = [];
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
};

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files: ModFile[] = walk(BUNDLE).map((full) => {
  const path = relative(ROOT, full).split(sep).join('/');
  if (/\.(lua|toml)$/i.test(full)) return { path, text: readFileSync(full, 'utf8') };
  return { path, text: '', bytes: new Uint8Array(readFileSync(full)) };
});

const bundles = readBundles(files);
const weapons = readWeapons(bundles, files);
// Two bundles: the pack itself and the `wf-lib/wfws_sdk` library it ships (the
// reader finds nested bundles by their own mod.toml, and the editor's exports
// carry that library the same way).
check('test pack has two bundles', bundles.length === 2, String(bundles.length));
check(
  'test pack ships the wfws.sdk library',
  bundles.some((bundle) => bundle.id === 'wfws.sdk'),
  bundles.map((bundle) => bundle.id).join(', '),
);
// The canister pair only lands when the engine checkout has its `.wep`, so the
// count is a floor (the suite already needs every one of these) rather than an
// equality that would fail on a checkout without Team 17's record.
check('test pack has 88 or more weapons', weapons.length >= 88, String(weapons.length));

const byName = new Map(weapons.map((weapon) => [weapon.name, weapon]));
const projects = new Map<string, WeaponProject>();
const notesByName = new Map<string, string[]>();
for (const weapon of weapons) {
  if (!weapon.record) {
    check(`${weapon.name} has a record`, false, weapon.error ?? 'no record');
    continue;
  }
  const { project, notes } = await importBundleWeapon(weapon, files);
  projects.set(weapon.name, project as WeaponProject);
  notesByName.set(weapon.name, notes);
}

const project = (name: string): WeaponProject | undefined => projects.get(name);
const luaOf = (name: string): string => {
  const weapon = byName.get(name);
  return files.find((file) => file.path === weapon?.modulePath)?.text ?? '';
};
const near = (label: string, actual: unknown, expected: unknown) =>
  check(label, actual === expected, `got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
const hasFile = (label: string, asset: { file?: File; sheetFile?: File } | undefined) =>
  check(label, !!asset?.file || !!asset?.sheetFile, 'no file attached');

for (const weapon of weapons) {
  if (!weapon.record) continue;
  const text = files.find((file) => file.path === weapon.modulePath)?.text ?? '';
  const p = project(weapon.name)!;
  const name = weapon.name;

  if (text.includes('wf-lib/holds')) {
    check(`${name}: hold enabled`, p.hold.enabled);
    hasFile(`${name}: hold sheet`, p.hold);
  }
  if (text.includes('sb.flight')) {
    check(`${name}: builder enabled`, p.missileSprite.enabled);
    hasFile(`${name}: builder sheet`, p.missileSprite);
  }
  if (text.includes('local TRAIL =')) check(`${name}: ribbon trail enabled`, p.ribbonTrail.enabled);
  if (text.includes('fx.burst{') || text.includes('blast.explode{')) {
    if (text.includes('local function muzzle_burst(') && !text.includes('blast.explode{') && !text.includes('on_explode')) {
      check(`${name}: muzzle flash explosion burst enabled`, !!p.muzzleFlash?.enabled && p.muzzleFlash.mode === 'explosion');
    } else if (text.includes('firing.beam(') && text.includes('on_impact = function(') && !text.includes('blast.explode{')) {
      check(`${name}: beam impact burst enabled`, !!p.beam?.impactBurst?.enabled);
    } else {
      check(`${name}: explosion burst enabled`, !!p.explosionEffect?.enabled);
    }
  }
  if (text.includes('wf-lib/wfws_trail')) {
    check(`${name}: muzzle flash enabled`, !!p.muzzleFlash?.enabled);
  }
  if (
    text.includes('firing.launch(') ||
    text.includes('firing.actor(') ||
    text.includes('firing.sequence(') ||
    text.includes('seq.fire_seq_mis') ||
    text.includes('seq.fire_sequential_actor')
  ) {
    check(`${name}: fire sequence enabled`, !!p.fireSequence?.enabled);
  }
  if (text.includes('firing.beam(')) {
    check(`${name}: beam enabled`, p.fireType === 'beam' && !!p.beam?.enabled);
  }
  if (text.includes('air.install(ctx,')) {
    check(`${name}: airstrike enabled`, !!p.airstrike?.enabled);
  }
  if (text.includes('scripts.contact_aura{')) {
    check(`${name}: contact aura enabled`, !!p.contactAura?.enabled);
  }
  if (text.includes('sheep_sprites')) {
    hasFile(`${name}: roam sheet 1`, p.roamSheets?.flight1);
    hasFile(`${name}: roam sheet 2`, p.roamSheets?.flight2);
  }
  if (text.includes('sounds = {')) {
    const sounds = p.customSounds;
    const beamSounds = p.beam;
    const actorSounds = p.actorBase?.sounds;
    check(
      `${name}: a custom sound is enabled`,
      !!(
        sounds?.explosionEnabled ||
        sounds?.intervalEnabled ||
        sounds?.shotEnabled ||
        beamSounds?.chargeSound?.file ||
        beamSounds?.launchSound?.file ||
        beamSounds?.impactSound?.file ||
        actorSounds?.detect !== undefined ||
        actorSounds?.chase !== undefined ||
        actorSounds?.walk !== undefined ||
        actorSounds?.jump !== undefined ||
        actorSounds?.hurt !== undefined ||
        actorSounds?.die !== undefined ||
        p.armageddon?.enabled
      ),
    );
  }
}

// ---- Flame Thrower: its own record group (WF 77) -------------------------
{
  const p = project('WF 77 Flame Jet')!;
  near('WF 77: fire type is a spray', p.fireType, 'spray');
  near('WF 77: flames imported', p.recordOverrides['flame_thrower.flames'], 84);
  near('WF 77: spreading generations imported', p.recordOverrides['flame_thrower.spread_generations'], 2);
  near('WF 77: spread delay imported', p.recordOverrides['flame_thrower.spread_delay_ms'], 60);
  near('WF 77: burn time imported', p.recordOverrides['flame_thrower.burn_time_ms'], 3000);
  near('WF 77: decay mode imported', p.recordOverrides['flame_thrower.decay_mode'], 1);
  check(
    'WF 77: no gun field survives on a spray',
    !Object.keys(p.recordOverrides).some((key) => key.startsWith('gun.')),
    Object.keys(p.recordOverrides).join(', '),
  );
  check(
    'WF 77: re-export keeps the group and never a gun table',
    generateLuaCode(p).includes('flame_thrower = {') && !/^\s+gun = \{/m.test(generateLuaCode(p)),
  );
}

// ---- Armageddon: the meteor body (special subtype 24) --------------------
{
  const p = project('WF 78 Armageddon')!;
  near('WF 78: fire type is special', p.fireType, 'special');
  near('WF 78: subtype 24 imported', p.specialSubtype, 24);
  near('WF 78: meteor action imported', p.action, 'bounce');
  near('WF 78: meteor power imported', p.recordOverrides['armageddon.meteor.explosion.power'], 120);
  near('WF 78: meteor trail power imported', p.recordOverrides['armageddon.meteor.trail.power'], 80);
  near('WF 78: meteor sprite imported', p.recordOverrides['armageddon.meteor.sprite'], '66');
  near('WF 78: meteor fuse imported', p.recordOverrides['armageddon.meteor.fuse'], 9000);
  check(
    'WF 78: no missile field survives on an Armageddon',
    !Object.keys(p.recordOverrides).some((key) => key.startsWith('missile.')),
    Object.keys(p.recordOverrides).join(', '),
  );
  const lua = generateLuaCode(p);
  check(
    'WF 78: re-export keeps the nested meteor group and no missile table',
    lua.includes('armageddon = {') &&
      lua.includes('        meteor = {') &&
      !/^\s+missile = \{/m.test(lua),
    lua,
  );
}

// ---- Muzzle flash test pack weapons (WF 79..WF 82) -----------------------
{
  const p79 = project('WF 79 Muzzle Particles Custom PNG')!;
  check('WF 79: muzzle flash particles enabled', p79.muzzleFlash?.enabled === true);
  near('WF 79: mode is particles', p79.muzzleFlash?.mode, 'particles');
  near('WF 79: art is custom', p79.muzzleFlash?.art, 'custom');
  near('WF 79: custom PNG frames kept', p79.muzzleFlash?.frames, 4);
  near('WF 79: custom PNG fps kept', p79.muzzleFlash?.fps, 20);
  near('WF 79: count kept', p79.muzzleFlash?.count, 14);
  check('WF 79: custom PNG sheet file recovered', (p79.muzzleFlash?.sheetFile?.size ?? 0) > 0);
  check('WF 79: no carried Lua leak', (p79.carriedLua?.hooks?.length ?? 0) === 0);

  const p80 = project('WF 80 Muzzle Burst Effect')!;
  check('WF 80: muzzle burst enabled', p80.muzzleFlash?.enabled === true);
  near('WF 80: mode is explosion', p80.muzzleFlash?.mode, 'explosion');
  near('WF 80: burst radius kept', p80.muzzleFlash?.burst.radius, 14);
  near('WF 80: burst shape spin_star kept', p80.muzzleFlash?.burst.shape, 'spin_star');
  check('WF 80: smoke enabled on muzzle burst', p80.muzzleFlash?.burst.smoke === true);
  check('WF 80: explosionEffect remains off', !p80.explosionEffect?.enabled);

  const p81 = project('WF 81 Beam Muzzle Flash')!;
  check('WF 81: beam enabled', p81.beam?.enabled === true);
  check('WF 81: beam preBuffer enabled', p81.beam?.preBuffer?.enabled === true);
  check('WF 81: muzzle flash explosion enabled', p81.muzzleFlash?.enabled === true && p81.muzzleFlash.mode === 'explosion');
  near('WF 81: muzzle trigger auto recovered', p81.muzzleFlash?.trigger, 'auto');
  near('WF 81: forward offset kept', p81.muzzleFlash?.forward, 26);
  check(
    'WF 81: re-export keeps BEAM.on_discharge trigger without particle.on_fire',
    generateLuaCode(p81).includes('on_discharge = function(w)') &&
      generateLuaCode(p81).includes('particle.trigger(muzzle_burst, w, MUZZLE_OPTS)') &&
      !generateLuaCode(p81).includes('particle.on_fire('),
  );

  const p82 = project('WF 82 Sequenced Beam Muzzle')!;
  check('WF 82: beam + fireSequence enabled', p82.beam?.enabled === true && p82.fireSequence?.enabled === true);
  check('WF 82: muzzle particles spark enabled', p82.muzzleFlash?.enabled === true && p82.muzzleFlash.mode === 'particles');
  near('WF 82: spark art recovered', p82.muzzleFlash?.art, 'spark');
  near('WF 82: trigger auto recovered', p82.muzzleFlash?.trigger, 'auto');
  const lua82 = generateLuaCode(p82);
  check(
    'WF 82: re-export keeps SEQ.on_shot particle.trigger and omits BEAM.on_discharge trigger',
    lua82.includes('on_shot = function(_, w) particle.trigger(MUZZLE_POOL, w, MUZZLE_OPTS) end,') &&
      !/on_discharge\s*=.*particle\.trigger/.test(lua82) &&
      !lua82.includes('particle.on_fire('),
    lua82,
  );
}

// ---- Contact Aura test pack weapon (WF 83) --------------------------------
{
  const p83 = project('WF 83 Contact Aura')!;
  check('WF 83: contact aura enabled', p83.contactAura?.enabled === true);
  near('WF 83: target is main', p83.contactAura?.target, 'main');
  near('WF 83: radius is 14', p83.contactAura?.radius, 14);
  near('WF 83: damage is 2', p83.contactAura?.damage, 2);
  near('WF 83: push is 2.32', p83.contactAura?.push, 2.32);
  near('WF 83: lift is 1', p83.contactAura?.lift, 1);
  near('WF 83: hitCooldown is 2', p83.contactAura?.hitCooldown, 2);
  check('WF 83: actors enabled', p83.contactAura?.actors === true);
}

// ---- held art + sequential fire (WF 31) ----------------------------------
{
  const p = project('WF 31 Sequential Hold')!;
  near('WF 31: hold scale', p.hold.scale, 0.7);
  near('WF 31: hold frames', p.hold.frames, 1);
  near('WF 31: hold put away', p.hold.putAway, true);
  near('WF 31: hold hand type', p.hold.handType, 'mid');
  near('WF 31: hold rotation', p.hold.weapRotation, 0);
  // `spec/famas.png` is 90x90: the sheet's own cell, kept so `px_hold_art` draws
  // it at the right size.
  near('WF 31: hold sheet width kept', p.hold.sheetWidth, 90);
  near('WF 31: fire mode', p.fireSequence?.mode, 'missiles');
  near('WF 31: fire count', p.fireSequence?.count, 6);
  near('WF 31: fire delay', p.fireSequence?.delay, 4);
  near('WF 31: fire speed', p.fireSequence?.speed, 14);
  near('WF 31: fire standoff', p.fireSequence?.standoff, 20);
  near('WF 31: fire offset y', p.fireSequence?.offsetY, -3);
  near('WF 31: fire live aim', p.fireSequence?.liveAim, true);
  near('WF 31: fire cancel', p.fireSequence?.cancelOnWeaponChange, true);
  // The burst no longer forces the Minigun's subtype (4): the record's own
  // fire subtype (the Grenade's 2 here) is what the worm plays.
  near('WF 31: fire subtype kept', p.specialSubtype, 2);
}

// ---- builder parameters (WF 30) -----------------------------------------
{
  const p = project('WF 30 Builder Size Angle')!;
  near('WF 30: size', p.missileSprite.size, 1.6);
  near('WF 30: angle', p.missileSprite.angle, -90);
  near('WF 30: anim', p.missileSprite.anim, 'none');
}

// ---- builder bits and timed homing (WF 24, WF 25) -----------------------
{
  const bits = project('WF 24 Builder Bits')!;
  near('WF 24: bit mode', bits.bitFlight.mode, 'builder');
  near('WF 24: bit frames', bits.bitFlight.frames, 16);
  hasFile('WF 24: bit sheet', bits.bitFlight);
  check('WF 24: bit claim sheet skipped', !bits.packArt?.cluster_sprite, 'cluster_sprite still set');

  const homing = project('WF 25 Builder State')!;
  near('WF 25: homing role', homing.behaviorArt.homing?.mode, 'builder');
  near('WF 25: homing frames', homing.behaviorArt.homing?.frames, 32);
  hasFile('WF 25: homing sheet', homing.behaviorArt.homing);
  near('WF 25: homing animation', homing.missileSprite.anim, 'rotation');
}

// ---- dig and roam queued on the builder (WF 26, WF 28) ------------------
{
  const dig = project('WF 26 Builder Dig')!;
  near('WF 26: action', dig.action, 'dig');
  check('WF 26: dig is builder-owned', dig.behaviorArt.dig?.mode !== 'native');
  near('WF 26: dig spins', dig.behaviorArt.dig?.anim, 'rotation');
  near('WF 26: dig spin rate', dig.behaviorArt.dig?.spinRate, 2);

  const tilt = project('WF 34 Roam Tilt')!;
  near('WF 34: anim', tilt.missileSprite.anim, 'roam');
  near('WF 34: tilt up', tilt.missileSprite.roamTilt?.up, 35);
  near('WF 34: tilt down', tilt.missileSprite.roamTilt?.down, 25);
  near('WF 34: tilt rest (lays the walk flat)', tilt.missileSprite.roamTilt?.rest, 90);

  const roamRole = project('WF 35 Roam Own Sheet')!;
  near('WF 35: action', roamRole.action, 'roam');
  near('WF 35: roam role mode', roamRole.behaviorArt.roam?.mode, 'builder');
  near('WF 35: roam role anim', roamRole.behaviorArt.roam?.anim, 'roam');
  near('WF 35: roam role frames', roamRole.behaviorArt.roam?.frames, 4);
  near('WF 35: roam role scale', roamRole.behaviorArt.roam?.scale, 1.5);
  check(
    'WF 35: roam role sheet attached',
    !!roamRole.behaviorArt.roam?.sheetFile,
    'no sheet attached',
  );
  check(
    'WF 35: primary params untouched',
    roamRole.missileSprite.anim === 'track' && (roamRole.missileSprite.scale ?? 1) === 1,
    `${roamRole.missileSprite.anim}/${roamRole.missileSprite.scale}`,
  );

  const roam = project('WF 28 Roam Builder')!;
  near('WF 28: action', roam.action, 'roam');
  check(
    'WF 28: walk sprite kept',
    roam.body.sprite === '153' || roam.body.sprite === 'sheepwlk',
    String(roam.body.sprite),
  );
  near('WF 28: flight_1 sentinel 699', roam.roamConfig.flight_1, 699);
  near('WF 28: flight_2 sentinel 699', roam.roamConfig.flight_2, 699);
  near('WF 28: builder anim', roam.missileSprite.anim, 'track');
  near('WF 28: builder frames', roam.missileSprite.frames, 1);
  near('WF 28: builder angle (up-left sheet)', roam.missileSprite.angle, 45);
  check('WF 28: roam sheets dormant', !roam.roamSheets?.flight1?.file, 'sheep sheet attached');
}

// ---- roaming strips (WF 27) ---------------------------------------------
{
  const p = project('WF 27 Roam Sheets')!;
  near('WF 27: sheet 1 frames', p.roamSheets?.flight1.frames, 32);
  near('WF 27: sheet 2 frames', p.roamSheets?.flight2.frames, 16);
}

// ---- ribbon trail (WF 09, WF 18) ----------------------------------------
{
  const main = project('WF 09 Ribbon Main')!;
  near('WF 09: max', main.ribbonTrail.max, 10);
  near('WF 09: every', main.ribbonTrail.every, 1);
  near('WF 09: core', main.ribbonTrail.coreWidth, 3);
  near('WF 09: glow', main.ribbonTrail.glowWidth, 6);
  near('WF 09: colour', main.ribbonTrail.color, '#ffffff');
  near('WF 09: target', main.ribbonTrail.target, 'main');

  const all = project('WF 18 Burst Ribbon All')!;
  near('WF 18: target', all.ribbonTrail.target, 'all');

  // The builder identity decides bit vs round; the guard is what is read back.
  const bits = project('WF 51 Trail Bits Only')!;
  near('WF 51: target', bits.ribbonTrail.target, 'bit');
  check(
    'WF 51: the bit test reads the builder role',
    /sb\.role and sb\.role\(m\.id\)/.test(luaOf('WF 51 Trail Bits Only')),
  );
}

// ---- explosion burst (WF 21, WF 22) -------------------------------------
{
  const mainOnly = project('WF 52 Burst Main Only')!;
  near('WF 52: target', mainOnly.explosionEffect.target, 'main');
  near('WF 52: mode', mainOnly.explosionEffect.mode, 'effect');

  const blast = project('WF 21 Explosion Blast')!;
  near('WF 21: target', blast.explosionEffect.target, 'all');
  near('WF 21: mode', blast.explosionEffect.mode, 'blast');
  near('WF 21: damage', blast.explosionEffect.damage, 45);
  near('WF 21: push', blast.explosionEffect.push, 90);
  near('WF 21: hole', blast.explosionEffect.hole, 45);
  near('WF 21: sound', blast.explosionEffect.sound, 'default');
  near('WF 21: radius', blast.explosionEffect.radius, 94);
  near('WF 21: colour', blast.explosionEffect.color, '#6496dc');
  near('WF 21: smoke', blast.explosionEffect.smoke, true);
  near('WF 21: rebuffer', blast.explosionEffect.rebuffer, true);
  near('WF 21: preset', blast.explosionEffect.preset, 'electric');

  const overlay = project('WF 22 Explosion Overlay')!;
  near('WF 22: mode', overlay.explosionEffect.mode, 'effect');
  near('WF 22: radius', overlay.explosionEffect.radius, 30);
  near('WF 22: colour', overlay.explosionEffect.color, '#8282ff');
  near('WF 22: smoke', overlay.explosionEffect.smoke, false);
  near('WF 22: preset', overlay.explosionEffect.preset, 'pyro');
  near('WF 22: fireSpawn enabled + count', `${overlay.explosionEffect.fireSpawn?.enabled}/${overlay.explosionEffect.fireSpawn?.count}`, 'true/6');
}

// ---- custom WAVs (WF 23, WF 29) -----------------------------------------
{
  const p = project('WF 23 Custom Sounds')!;
  near('WF 23: blast sound', p.customSounds.explosionEnabled, true);
  hasFile('WF 23: blast WAV', p.customSounds.explosion);
  near('WF 23: interval sound', p.customSounds.intervalEnabled, true);
  near('WF 23: interval ms', p.customSounds.intervalMs, 500);
  near('WF 23: interval delay', p.customSounds.intervalDelayMs, 500);
  near('WF 23: interval limit', p.customSounds.intervalLimit, 4);
  near('WF 23: interval priority', p.customSounds.intervalPriority, 8);
  near('WF 23: blast priority', p.customSounds.explosionPriority, 10);

  const seq = project('WF 29 Sequential Fire')!;
  near('WF 29: fire count', seq.fireSequence?.count, 12);
  near('WF 29: fire delay', seq.fireSequence?.delay, 3);
  near('WF 29: fire spread x', seq.fireSequence?.spreadX, 0.3);
  near('WF 29: fire spread y', seq.fireSequence?.spreadY, 0.3);
  near('WF 29: shot sound', seq.customSounds.shotEnabled, true);
  hasFile('WF 29: shot WAV', seq.customSounds.shot);
  near('WF 29: shot every', seq.customSounds.shotEvery, 1);
  near('WF 29: shot priority', seq.customSounds.shotPriority, 8);
  near('WF 29: ammo', seq.defaults.ammo, -1);
  near('WF 29: crate chance', seq.defaults.crateChance, 0);
  near('WF 29: after use', seq.defaults.afterUse, '');
}

// ---- pack sheets (WF 04, WF 08, WF 11, WF 17) --------------------------
{
  const body = project('WF 04 Claim Track')!;
  hasFile('WF 04: body sheet', body.packArt?.strike_sprite);
  near('WF 04: body frames', body.packArt?.strike_sprite?.frames, 1);

  const trail = project('WF 08 Native Trail Art')!;
  hasFile('WF 08: native trail sheet', trail.packArt?.missile_trail);
  near('WF 08: native trail frames', trail.packArt?.missile_trail?.frames, 4);

  const strike = project('WF 11 Strike Direction')!;
  near('WF 11: body frames', strike.packArt?.strike_sprite?.frames, 32);

  const bitTrail = project('WF 17 Bit Trail Art')!;
  hasFile('WF 17: bit trail sheet', bitTrail.packArt?.cluster_trail);
  near('WF 17: bit trail frames', bitTrail.packArt?.cluster_trail?.frames, 4);
}

// ---- round trip: regenerating keeps the features ------------------------
const RIBBON_OFF = {
  enabled: false,
  max: 12,
  every: 2,
  vanish: 2,
  coreWidth: 8,
  glowWidth: 13,
  noise: 0,
  rainbow: false,
  color: '#ffffff',
  target: 'main' as const,
};

function fullProject(p: WeaponProject, name: string): WeaponProject {
  return {
    id: 'wfws.roundtrip',
    name,
    description: '',
    version: '0.1.0',
    author: 'check',
    slot: p.slot ?? 'grenade',
    based_on: p.based_on ?? 'grenade',
    fireType: p.fireType ?? 'power',
    specialSubtype: p.specialSubtype ?? 0,
    teleport: false,
    panel_icon: p.panel_icon ?? 'grenade',
    defaults: { ammo: 1, delay: 0, crateChance: 0, crateType: 'weapon', afterUse: '' },
    body: {
      ...DEFAULT_BODY,
      ...p.body,
      clustlet: { ...DEFAULT_BODY.clustlet, ...(p.body?.clustlet ?? {}) },
    },
    action: p.action ?? 'none',
    burst: p.burst ?? 'nothing',
    missileSprite: p.missileSprite ?? DEFAULT_IMPORT_MISSILE,
    bitFlight: p.bitFlight ?? DEFAULT_ROLE_ART,
    behaviorArt: p.behaviorArt ?? {},
    roamConfig: { ...DEFAULT_ROAM, ...(p.roamConfig ?? {}) },
    roamSheets: p.roamSheets ?? { flight1: {}, flight2: {} },
    digConfig: { ...DEFAULT_DIG, ...(p.digConfig ?? {}) },
    fireConfig: { ...DEFAULT_FIRE, ...(p.fireConfig ?? {}) },
    ribbonTrail: p.ribbonTrail ?? RIBBON_OFF,
    explosionEffect: p.explosionEffect ?? DEFAULT_EXPLOSION_EFFECT,
    terrainStamp: p.terrainStamp,
    emitter: p.emitter,
    beam: p.beam,
    airstrike: p.airstrike,
    muzzleFlash: p.muzzleFlash,
    fireSequence: p.fireSequence ?? DEFAULT_FIRE_SEQUENCE,
    customSounds: p.customSounds ?? DEFAULT_CUSTOM_SOUNDS,
    extraDependencies: p.extraDependencies ?? [],
    hold: p.hold ?? DEFAULT_IMPORT_HOLD,
    aimClip: p.aimClip,
    melee: p.melee,
    actorBase: p.actorBase,
    mineLaunch: p.mineLaunch,
    contactAura: p.contactAura,
    collisionEffect: p.collisionEffect,
    packArt: p.packArt ?? {},
    customSprites: {},
    recordOverrides: p.recordOverrides ?? {},
    recordExtra: p.recordExtra,
    carriedLua: p.carriedLua,
    enableCustomLua: p.enableCustomLua ?? false,
    customLuaSnippet: p.customLuaSnippet ?? '',
    useWepFile: false,
  };
}

// ---- the roam role's own sheet does not touch the primary (WF 35) --------
{
  const p = fullProject(project('WF 35 Roam Own Sheet')!, 'WF 35 Roam Own Sheet');
  const lua = generateLuaCode(p);
  check(
    'WF 35: roam role emitted with its own sheet',
    lua.includes('roam = {') &&
      lua.includes('state_roam.png') &&
      lua.includes('anim = "roam"') &&
      lua.includes('scale = 1.5'),
    'roam role table missing',
  );
  check(
    'WF 35: primary track stays top level',
    /\/missile\.png",\n\s+anim = "track",/.test(lua),
    'primary anim changed',
  );
  check(
    'WF 35: mod.toml declares the roam sheet',
    generateModToml(p).includes('state_roam.png'),
    'sheet not declared',
  );
}

for (const [name, p] of projects) {
  const original = files.find(
    (file) => file.path === weapons.find((weapon) => weapon.name === name)?.modulePath,
  )?.text ?? '';
  const lua = generateLuaCode(fullProject(p, name));
  generateModToml(fullProject(p, name));
  const markers: [string, string][] = [
    ['sb.flight', 'sb.flight(ctx, {'],
    ['local TRAIL =', 'local TRAIL = {'],
    ['fx.burst{', 'fx.burst{'],
    ['blast.explode{', 'blast.explode{'],
    ['air.install(ctx,', 'air.install(ctx, {'],
    ['firing.launch(ev, PAYLOAD)', 'firing.launch(ev, PAYLOAD)'],
    ['firing.sequence(ev, SEQ)', 'firing.sequence(ev, SEQ)'],
    ['seq.fire_seq_mis', 'firing.sequence(ev, SEQ)'],
    ['seq.fire_sequential_actor', 'firing.sequence(ev, SEQ)'],
    ['sheep_sprites', 'sheep_sprites = {'],
    ['flash = {', 'flash = {'],
  ];
  if (original.includes('wf-lib/holds')) {
    check(
      `${name}: regen keeps wf-lib/holds`,
      lua.includes('worm_sprites = holds.PX_POSTURE') ||
        (lua.includes('wdynlnk = holds.PX_LEVEL.weaponlnk') &&
          lua.includes('weaponlnk = holds.PX_LEVEL.weaponlnk')),
    );
  }
  for (const [from, to] of markers) {
    if (!original.includes(from)) continue;
    check(`${name}: regen keeps ${from}`, lua.includes(to));
  }
  if (original.includes('sounds = {') && !p.armageddon?.enabled) {
    check(`${name}: regen keeps sounds`, lua.includes('sounds = {'));
  }
  check(`${name}: regen is non-empty`, lua.includes('wa.weapons.replace'));
  // `wf-lib/electric/damage` reads `wa.depth` and loads its taze sheets while it
  // loads, and a component file is data: the engine has no `wa` until
  // `install(ctx)`. Required at module level it fails the whole bundle with
  // "a component's file only returns its data; use wa in install(ctx)".
  const damageRequire = lua.indexOf('require("wf-lib/electric/damage")');
  check(
    `${name}: the taze module is required inside install`,
    damageRequire === -1 || damageRequire > lua.indexOf('install = function(ctx)'),
    'a load-time require of a module that reads wa',
  );
}

// ---- custom on_explode survives, generated lines do not ------------------
{
  const sample = `
local fx = require("wf-lib/effects/px_effects")
return {
  install = function(ctx)
    fx.install{ trail = false }
    wa.weapons.replace{
      name = "Callback sample",
      copy_from = "stock.grenade",
      sounds = { "sounds/x/explosion.wav" },
      on_explode = { on = function(ev)
        blast.explode{
          x = ev.x, y = ev.y,
          damage = 20,
          effect = { radius = 30, smoke = false },
        }
        local x = ev.x
        if x then
          if ev.worm then wa.sound.play(ev.worm, "sounds/x/explosion.wav", 10) end
        end
      end },
    }
  end,
}
`;
  const scan = scanLua(sample);
  const source = scan.calls['wa.weapons.replace'];
  const features = await readBundleFeatures({
    weapon: {
      bundleId: 'x',
      bundleName: 'x',
      bundleDir: '',
      dependencies: [],
      spriteDecls: {},
      componentId: 'x',
      name: 'x',
      modulePath: '',
      source,
    },
    files: [],
    moduleText: sample,
    mappedPackArt: {},
    digging: false,
  });
  // M5: the bundle's hook is carried code, not the author's snippet. The snippet
  // box is the user's, so an import must leave it untouched.
  const carried = features.carriedHooks.find((hook) => hook.key === 'on_explode')?.text ?? '';
  check('custom on_explode is carried', carried.length > 0);
  check("custom on_explode is not the author's snippet", !features.project.customLuaSnippet);
  check('custom on_explode keeps its own lines', carried.includes('local x = ev.x'));
  check('custom on_explode drops the generated burst', !carried.includes('blast.explode'));
  check(
    'custom on_explode drops the generated WAV line',
    !carried.includes('wa.sound.play(ev.worm'),
  );
  check(
    'unmodelled callback is reported',
    unmodelledClaimKeys({ ...(source ?? {}), on_update: null }).includes('on_update'),
  );

  // The extracted body must survive the export merge next to the burst.
  const sampleProject = fullProject(
    {
      ...features.project,
      body: DEFAULT_BODY,
      action: 'none',
      burst: 'nothing',
      recordOverrides: {},
      carriedLua: {
        preamble: [],
        prologue: [],
        hooks: features.carriedHooks,
        unresolved: [],
      },
    } as WeaponProject,
    'Callback sample',
  );
  const lua = generateLuaCode(sampleProject);
  check(
    'custom on_explode is exported once',
    lua.split('local x = ev.x').length - 1 === 1,
    String(lua.split('local x = ev.x').length - 1),
  );
  check('custom on_explode keeps the burst beside it', lua.includes('blast.explode{'));
}

// ---- firing-state sprite (WF 32) ---------------------------------------
{
  const p = project('WF 32 Hold Flash')!;
  // The firing role is a `fire` table inside the `sb.hold` spec. PX's FAMAS
  // leaves its placement unset and inherits the gun's; this one owns every
  // number (including its own nudge channels), so the whole role has to survive
  // the round trip.
  check('WF 32: firing sheet attached', !!p.hold.flashFile, 'no file attached');
  near('WF 32: firing sheet width', p.hold.flashWidth, 100);
  near('WF 32: keep while firing', p.hold.keepWhileFiring, true);
  check('WF 32: old overlay geometry gone', p.hold.flashOut === undefined, 'flashOut set');
  near('WF 32: its own strip frames', p.hold.fireFrames, 2);
  near('WF 32: its own strip rate', p.hold.fireFps, 12);
  near('WF 32: its own radius', p.hold.fireWeapRadius, -4);
  near('WF 32: its own rotation', p.hold.fireWeapRotation, 15);
  near('WF 32: its own scale', p.hold.fireScale, 1.2);
  near('WF 32: its own hand radius', p.hold.fireHandRadius, 14);
  near('WF 32: its own hand rotation', p.hold.fireHandRotation, -10);
  near('WF 32: its own hand scale', p.hold.fireHandScale, 0.9);
  near('WF 32: its own offset x', p.hold.fireOffsetX, 6);
  near('WF 32: its own offset y', p.hold.fireOffsetY, -4);
  near('WF 32: its own hand offset x', p.hold.fireHandOffsetX, -2);
  near('WF 32: its own hand offset y', p.hold.fireHandOffsetY, 3);
  const lua = generateLuaCode(fullProject(p, 'WF 32 Hold Flash'));
  check(
    'WF 32: the firing role is emitted with its own numbers',
    lua.includes('weap_radius = -4,') &&
      lua.includes('frames = 2,') &&
      lua.includes('anim_speed = 4,') &&
      lua.includes('hand_radius = 14,') &&
      lua.includes('hand_scale = 0.9,') &&
      lua.includes('offset = { x = 6, y = -4 },') &&
      lua.includes('hand_offset = { x = -2, y = 3 },'),
    'the firing table fell back to the aiming numbers',
  );
}

// ---- burst + firing sheet (WF 36) ---------------------------------------
{
  const p = project('WF 36 Sequential Flash')!;
  check(
    'WF 36: hold and firing sheets both attached',
    !!p.hold.sheetFile && !!p.hold.flashFile,
    `hold ${!!p.hold.sheetFile}, flash ${!!p.hold.flashFile}`,
  );
  check('WF 36: burst came back', !!p.fireSequence?.enabled, 'no fire sequence');
  const lua = generateLuaCode(fullProject(p, 'WF 36 Sequential Flash'));
  check(
    'WF 36: the held art fills the burst frames',
    lua.includes('keep_firing = true,'),
    'firing frames left to WA',
  );
  check(
    'WF 36: no px_hold_art at all',
    !lua.includes('px_hold_art') && !lua.includes('hold_art.'),
    'the old helper is still required',
  );
  check(
    'WF 36: the firing sheet rides the aim layer',
    lua.includes('fire = {') && lua.includes('ticks = '),
    'firing role missing',
  );
  // The burst launches its own rounds, so it carries WA's fuse option: a
  // grenade record holds `missile.fuse = 0`, which explodes on the first frame.
  const seqLua = generateLuaCode(fullProject(project('WF 29 Sequential Fire')!, 'WF 29 Sequential Fire'));
  check(
    'WF 29: the burst carries the fuse',
    seqLua.includes('fuse = "aim",'),
    'launched rounds get the record fuse (0)',
  );
  check(
    'WF 29: the fuse option is sampled from the digit keys',
    seqLua.includes('wf-lib/wfws_firing') && seqLua.includes('firing.install_fuse('),
    'no fuse tracker',
  );
  // A record with its own fuse keeps it: WA only offers the 1-5 keys for the
  // records that have none, so a pinned timer must not be overridden.
  const seqBase = project('WF 29 Sequential Fire')!;
  const pinnedLua = generateLuaCode(
    fullProject(
      {
        ...seqBase,
        body: { ...seqBase.body, fuse_time_ms: 5000 },
        fireSequence: { ...seqBase.fireSequence!, fuseMode: 'record' },
      } as WeaponProject,
      'Pinned Fuse',
    ),
  );
  check(
    'WF 29: a pinned fuse is left to the record',
    !pinnedLua.includes('firing.install_fuse') && !pinnedLua.includes('fuse = "aim"'),
    'a pinned timer was overridden by the fuse keys',
  );
  const flashLua = generateLuaCode(fullProject(project('WF 32 Hold Flash')!, 'WF 32 Hold Flash'));
  check(
    'WF 32: the firing window is emitted',
    flashLua.includes('ticks = 9,'),
    'window missing',
  );
  check(
    'WF 32: the main weapon yields to the firing sheet',
    flashLua.includes('hide_main = true,'),
    'hide_main missing',
  );
}

// ---- terrain stamp (WF 37 impact / WF 38 fixed) -------------------------
{
  const impact = project('WF 37 Stamp Impact')!;
  check('WF 37: stamp read back', !!impact.terrainStamp?.enabled, 'not enabled');
  near('WF 37: impact angle mode', impact.terrainStamp?.onImpact, true);
  near('WF 37: soften', impact.terrainStamp?.soften, 3);
  near('WF 37: blend', impact.terrainStamp?.blend, 'mix');
  near('WF 37: true colours off', impact.terrainStamp?.trueColour, false);
  near('WF 37: strip frames', impact.terrainStamp?.sheet?.frames, 32);
  check(
    'WF 37: strip attached',
    !!impact.terrainStamp?.sheet?.file,
    'no file attached',
  );
  near('WF 37: worm clearance', impact.terrainStamp?.wormClearance, 12);
  check(
    'WF 37: the guard is not left behind as custom Lua',
    !impact.enableCustomLua && !(impact.customLuaSnippet ?? '').includes('stamp_clear'),
    impact.customLuaSnippet ?? '(empty)',
  );
  const lua = generateLuaCode(fullProject(impact, 'WF 37 Stamp Impact'));
  check(
    'WF 37: stamp is guarded by the worm check',
    lua.includes('local STAMP_CLEAR = 12') && lua.includes('if stamp_clear(ev.x, ev.y) then'),
    'guard missing',
  );
  check(
    'WF 37: stamped from the impact heading',
    lua.includes('frame = stamp_orientation(ev.vx or 0, ev.vy or 0)'),
    'helper call missing',
  );
  check(
    'WF 37: stamp is last in the one hook',
    lua.indexOf('wa.land.stamp{') > lua.indexOf('blast.explode{') &&
      lua.split('on_explode = ').length === 2,
    'stamp not inside the merged on_explode',
  );

  const fixed = project('WF 38 Stamp Fixed')!;
  near('WF 38: fixed angle mode', fixed.terrainStamp?.onImpact, false);
  near('WF 38: angle degrees', fixed.terrainStamp?.fixedAngle, 90);
  near('WF 38: soften', fixed.terrainStamp?.soften, 5);
  near('WF 38: blend', fixed.terrainStamp?.blend, 'dither');
  near('WF 38: true colours', fixed.terrainStamp?.trueColour, true);
  near('WF 38: worm clearance off', fixed.terrainStamp?.wormClearance, 0);
  const fixedLua = generateLuaCode(fullProject(fixed, 'WF 38 Stamp Fixed'));
  check('WF 38: fixed frame 8', fixedLua.includes('frame = 8,'), 'frame missing');
  check('WF 38: true colours emitted', fixedLua.includes('true_colour = true,'), 'missing');
  check(
    'WF 38: no heading helper for a fixed frame',
    !fixedLua.includes('stamp_orientation'),
    'helper emitted without impact mode',
  );
  check(
    'WF 38: no worm guard at clearance 0',
    !fixedLua.includes('stamp_clear'),
    'guard emitted for clearance 0',
  );
  check(
    'WF 38: mod.toml declares the strip',
    /stamp\.png"\]\nframes = 32/.test(
      generateModToml(fullProject(fixed, 'WF 38 Stamp Fixed')),
    ),
    'declaration missing',
  );
}

// ---- impact damage / pierce (WF 39) -------------------------------------
{
  const p = project('WF 39 Stamp Pierce')!;
  check('WF 39: impact damage read back', !!p.terrainStamp?.impact?.enabled, 'not enabled');
  near('WF 39: damage', p.terrainStamp?.impact?.damage, 25);
  near('WF 39: search radius', p.terrainStamp?.impact?.radius, 18);
  near('WF 39: knockback', p.terrainStamp?.impact?.impulse, 0.25);
  near('WF 39: hit kind', p.terrainStamp?.impact?.kind, 'fire');
  near('WF 39: spare the shooter', p.terrainStamp?.impact?.spareShooter, false);
  near('WF 39: stamp still on', p.terrainStamp?.enabled, true);
  check(
    'WF 39: the pierce guard is not left behind as custom Lua',
    !p.enableCustomLua && !(p.customLuaSnippet ?? '').includes('stamp_hit'),
    p.customLuaSnippet ?? '(empty)',
  );
  const lua = generateLuaCode(fullProject(p, 'WF 39 Stamp Pierce'));
  check(
    'WF 39: pierce guard emitted',
    lua.includes('if stamp_hit(ev) then return end'),
    'guard missing',
  );
  check(
    'WF 39: the record blast is zeroed',
    /explosion = \{\s*power = 0,\s*push_pct = 0,\s*\}/.test(lua),
    'power not zeroed',
  );
  check(
    'WF 39: hit table carries the panel values',
    lua.includes('local STAMP_HIT = { damage = 25, radius = 18, impulse = 0.25, kind = "fire", spare_shooter = false }'),
    'STAMP_HIT rows differ',
  );
  check(
    'WF 39: stamp still comes last in the one hook',
    lua.indexOf('if stamp_hit(ev) then return end') < lua.indexOf('wa.land.stamp{') &&
      lua.split('on_explode = ').length === 2,
    'order or hook count changed',
  );
}

// ---- PingPong sheet animation (WF 40) ------------------------------------
{
  const p = project('WF 40 Builder PingPong')!;
  near('WF 40: pingpong read back', p.missileSprite?.pingpong, true);
  near('WF 40: frames', p.missileSprite?.frames, 6);
  near('WF 40: anim', p.missileSprite?.anim, 'none');
  const lua = generateLuaCode(fullProject(p, 'WF 40 Builder PingPong'));
  check(
    'WF 40: pingpong emitted after cyclical',
    /cyclical = 6,\s*\n\s*pingpong = true,/.test(lua),
    'pingpong row missing',
  );
}

// ---- electric blast taze (WF 41) ----------------------------------------
{
  const p = project('WF 41 Electric Blast')!;
  near('WF 41: damage type read back', p.explosionEffect?.damageType, 'electric');
  near('WF 41: blast mode', p.explosionEffect?.mode, 'blast');
  near('WF 41: damage', p.explosionEffect?.damage, 30);
  const lua = generateLuaCode(fullProject(p, 'WF 41 Electric Blast'));
  check(
    'WF 41: taze module declared, required in install',
    /^local zap$/m.test(lua) &&
      lua.includes('    zap = require("wf-lib/electric/damage")'),
    'zap declaration or install require missing',
  );
  check(
    'WF 41: the taze module is not required at load',
    lua.indexOf('require("wf-lib/electric/damage")') >
      lua.indexOf('install = function(ctx)'),
    'a load-time require of a module that reads wa fails the bundle',
  );
  check(
    'WF 41: the hurt is armed before the blast',
    lua.indexOf('zap.set_message_electric(20') > 0 &&
      lua.indexOf('zap.set_message_electric(20') < lua.indexOf('blast.explode{'),
    'arm missing or after the blast',
  );
  check(
    'WF 41: the hit still travels as the taze kind',
    lua.includes('kind = "taze"'),
    'kind row missing',
  );
  check(
    'WF 41: custom_explosion is handed no taze module',
    !/zap = zap,/.test(lua),
    'an option the SDK does not have',
  );
  check(
    'WF 41: px.electric declared',
    generateModToml(fullProject(p, 'WF 41 Electric Blast')).includes('"px.electric"'),
    'dependency missing',
  );
  // The overlay mode arms WA's own blast instead: it stays, and still tazes.
  const overlay = fullProject(
    { ...p, explosionEffect: { ...p.explosionEffect!, mode: 'effect' } } as WeaponProject,
    'WF 41 Overlay',
  );
  const overlayLua = generateLuaCode(overlay);
  check(
    'WF 41 overlay: WA blast is armed, not replaced',
    overlayLua.includes('zap.set_message_electric_missile(20, nil, 2)') &&
      !overlayLua.includes('blast.explode{'),
    'overlay arm or blast replacement wrong',
  );
  check(
    'WF 41 overlay: px.electric still declared',
    generateModToml(overlay).includes('"px.electric"'),
    'dependency missing',
  );
}

// ---- electric overlay burst (WF 42) --------------------------------------
{
  const p = project('WF 42 Electric Overlay')!;
  near('WF 42: overlay mode', p.explosionEffect?.mode, 'effect');
  near('WF 42: damage type read back without a kind', p.explosionEffect?.damageType, 'electric');
  check(
    'WF 42: the arm is not left behind as custom Lua',
    !p.enableCustomLua && !(p.customLuaSnippet ?? '').includes('set_message_electric'),
    p.customLuaSnippet ?? '(empty)',
  );
  const lua = generateLuaCode(fullProject(p, 'WF 42 Electric Overlay'));
  check(
    'WF 42: WA blast is armed, not replaced',
    lua.includes('zap.set_message_electric_missile(20, nil, 2)') &&
      !lua.includes('blast.explode{'),
    'arm or replacement wrong',
  );
  check(
    'WF 42: px.electric declared',
    generateModToml(fullProject(p, 'WF 42 Electric Overlay')).includes('"px.electric"'),
    'dependency missing',
  );
}

// ---- stamp frame from the builder's angle (WF 44) -------------------------
{
  const p = project('WF 44 Stamp Builder Angle')!;
  near('WF 44: the stamp is on', p.terrainStamp?.enabled, true);
  near('WF 44: impact angle mode', p.terrainStamp?.onImpact, true);
  near('WF 44: the pierce is off', p.terrainStamp?.impact?.enabled, false);
  near('WF 44: the spin survives', p.missileSprite?.anim, 'slow');
  near('WF 44: the spin rate survives', p.missileSprite?.spinRate, 2);
  const lua = generateLuaCode(fullProject(p, 'WF 44 Stamp Builder Angle'));
  check(
    'WF 44: the frame comes from the builder angle',
    lua.includes(
      'frame = stamp_orientation(ev.vx or 0, ev.vy or 0, sb.heading and sb.heading(ev.missile))',
    ),
    'the velocity helper is used instead',
  );
  check(
    'WF 44: the helper falls back to the velocity',
    lua.indexOf('if deg then return math.floor(deg / 11.25 + 0.5) % 32 end') > 0 &&
      lua.includes('if vx == 0 then return vy > 0 and 16 or 0 end'),
    'the fallback chain is missing',
  );
  check(
    'WF 44: the builder is required for the lookup',
    lua.includes('local sb = require("wf-lib/wfws_sprite_builder")') &&
      lua.indexOf('local sb = require') < lua.indexOf('sb.heading and sb.heading(ev.missile)'),
    'sb is not in scope where the frame is written',
  );
}

// ---- builder offset (WF 45) ----------------------------------------------
{
  const p = project('WF 45 Builder Offset')!;
  near('WF 45: the size survives', p.missileSprite?.size, 2);
  near('WF 45: offset x', p.missileSprite?.offsetX, 6);
  near('WF 45: offset y', p.missileSprite?.offsetY, -6);
  const lua = generateLuaCode(fullProject(p, 'WF 45 Builder Offset'));
  check(
    'WF 45: the offset reaches the builder',
    lua.includes('offset = { x = 6, y = -6 },'),
    'the sb.flight call has no offset',
  );
  // Re-exporting the imported project must keep the same call, or the round
  // imports with its art centred and silently loses the pivot fix.
  check(
    'WF 45: a re-export keeps the offset',
    generateLuaCode(fullProject(p, 'WF 45 Builder Offset')).includes(
      'offset = { x = 6, y = -6 },',
    ),
    'the offset is dropped on re-export',
  );
}

// ---- hold offset / aiming manager (WF 46) --------------------------------
{
  const p = project('WF 46 Hold Offset')!;
  near('WF 46: the hold offset survives', p.hold?.offsetX, 8);
  near('WF 46: the hold offset y survives', p.hold?.offsetY, -10);
  const lua = generateLuaCode(fullProject(p, 'WF 46 Hold Offset'));
  check(
    'WF 46: the hold is built by the aiming manager',
    lua.includes('local hold = sb.hold(ctx, {') && lua.includes('hold = hold,'),
    'the quad layer is not used, so the offset cannot reach the engine',
  );
  check(
    'WF 46: the offset and the mute are emitted',
    lua.includes('offset = { x = 8, y = -10 },') && lua.includes('silent_sheet = "sprites/'),
    'the SB call is missing the offset or the silent sheet',
  );
  // A hold without an offset must stay on the engine's own table: no quad
  // layer, no extra atlas slot, no silent sheet in the bundle.
  const plain = fullProject({ ...p, hold: { ...p.hold!, offsetX: 0, offsetY: 0 } }, 'WF 46 Hold Offset');
  const plainLua = generateLuaCode(plain);
  check(
    'WF 46: a centred hold keeps the engine draw',
    !plainLua.includes('sb.hold') &&
      !plainLua.includes('silent.png') &&
      /^\s+hold = \{$/m.test(plainLua),
    'a hold with no offset was pushed onto the quad layer',
  );
  check(
    'WF 46: a re-export keeps the offset',
    generateLuaCode(fullProject(p, 'WF 46 Hold Offset')).includes('offset = { x = 8, y = -10 },'),
    'the offset is dropped on re-export',
  );
  // The quad layer resolves its sheet through the claim `sprites` registry, so
  // an aim-layer hold has to claim hold.png even when it is the default art.
  // Without it the engine's own draw is muted and the quads cannot resolve,
  // and the hold swings only for authors who happened to upload a sheet.
  check(
    'WF 46: the aim layer claims the hold sheet',
    lua.includes(`sprites = { "${holdSheetPath(fullProject(p, 'WF 46 Hold Offset'))}" }`),
    'wa.draw.quad cannot resolve the hold path, so the quad layer draws nothing',
  );
}

// ---- the Space swing (WF 47) ---------------------------------------------
{
  const p = project('WF 47 Swing Idle')!;
  const clip = p.aimClip;
  near('WF 47: the clip imports enabled', clip?.enabled, true);
  near('WF 47: the clip length', clip?.ticks, 16);
  near('WF 47: the keys come back', clip?.keys.length, 4);
  near('WF 47: the strike key angle', clip?.keys[2]?.angle, 60);
  near('WF 47: the strike key easing', clip?.keys[2]?.ease, 'out_cubic');
  // `fade = false` on the last key: opacity steps at the key instead of easing
  // into it, which is what keeps a return home from fading out on the way.
  near('WF 47: the return keeps its alpha', clip?.keys[3]?.alpha, 0.6);
  near('WF 47: the return does not fade', clip?.keys[3]?.fade, false);
  near('WF 47: an untagged key fades', clip?.keys[2]?.fade, undefined);
  const lua = generateLuaCode(fullProject(p, 'WF 47 Swing Idle'));
  check(
    'WF 47: the return key is written with fade = false',
    lua.includes('alpha = 0.6, fade = false, ease = "out_quad"'),
    'a key that should step its opacity was written without `fade = false`',
  );
  check(
    'WF 47: the clip is emitted as keys',
    lua.includes('swing = {') &&
      lua.includes('{ t = 8, angle = 60, dx = 3, dy = -3, scale = 1.1, ease = "out_cubic" },'),
    'the swing table is missing or the keys are not in ticks',
  );
  check(
    'WF 47: Space does not fire',
    /eat_fire = true,/.test(lua),
    'the weapon would fire as well as swing',
  );
  check(
    'WF 47: the swing forces the quad layer',
    lua.includes('local hold = sb.hold(ctx, {') && lua.includes('silent_sheet = '),
    'the clip cannot be drawn by the engine hold',
  );
  check(
    'WF 47: a re-export keeps the clip',
    generateLuaCode(fullProject(p, 'WF 47 Swing Idle')).includes('{ t = 16, angle = 0,'),
    'the swing is dropped on re-export',
  );
  check(
    'WF 47: the swing claims its hold sheet',
    lua.includes(`sprites = { "${holdSheetPath(fullProject(p, 'WF 47 Swing Idle'))}" }`),
    'the swing cannot draw: the sheet is not in the claim sprites',
  );
}

// ---- a wide firing sheet and a hand that is off (WF 32, re-celled) -------
// The firing sheet is WA's strip: the cell is the sheet's width and its height
// over the frame count. Forcing it square drew a 113x32 muzzle flash into a
// 32x32 quad (squashed), and the hand key did not follow the aim hand's off
// switch, so the firing pass kept drawing a hand the panel said was hidden.
{
  const base = fullProject(project('WF 32 Hold Flash')!, 'Wide Flash');
  near('WF 32: the case has a firing sheet', !!base.hold?.flashFile, true);
  const wide: WeaponProject = {
    ...base,
    hold: {
      ...base.hold!,
      // The author's own numbers: one 113x32 frame, hands off on both tabs.
      fireFrames: 1,
      flashWidth: 113,
      flashHeight: 32,
      drawHand: false,
      fireDrawHand: undefined,
    },
  };
  const lua = generateLuaCode(wide);
  check(
    'WF 32: a one-frame firing sheet keeps its own shape',
    lua.includes('cell_w = 113,') && lua.includes('cell_h = 32,'),
    'the quad is square, so a wide muzzle flash is drawn squashed',
  );
  check(
    'WF 32: the firing hand follows the aim hand',
    lua.includes('draw_hand = false,'),
    'the firing pass keeps drawing a hand the panel shows as off',
  );
  const strip: WeaponProject = {
    ...base,
    hold: { ...base.hold!, fireFrames: 4, flashWidth: 60, flashHeight: 240 },
  };
  const stripLua = generateLuaCode(strip);
  check(
    'WF 32: a strip is cut out of the height',
    stripLua.includes('cell_w = 60,') && stripLua.includes('cell_h = 60,'),
    'the strip cell is not width x (height / frames)',
  );
}

// ---- the ghost trail (WF 48) ---------------------------------------------
{
  const p = project('WF 48 Echo Trail')!;
  const echo = p.aimClip?.echo;
  near('WF 48: the trail imports enabled', echo?.enabled, true);
  near('WF 48: the ghost count', echo?.count, 5);
  near('WF 48: the spacing', echo?.every, 3);
  near('WF 48: the fade', echo?.fade, 0.6);
  near('WF 48: the blend', echo?.blend, 'add');
  const lua = generateLuaCode(fullProject(p, 'WF 48 Echo Trail'));
  check(
    'WF 48: the trail is emitted with the clip',
    lua.includes('echo = { count = 5, every = 3, fade = 0.6, blend = "add" },'),
    'the ghosts are dropped, so the swing draws a single blade',
  );
  check(
    'WF 48: a re-export keeps the trail',
    generateLuaCode(fullProject(p, 'WF 48 Echo Trail')).includes('echo = { count = 5,'),
    'the ghost trail is lost on re-export',
  );
}

// ---- the second hand (WF 49) ---------------------------------------------
{
  const p = project('WF 49 Second Hand')!;
  const extra = p.hold?.extraHand;
  near('WF 49: the second hand imports enabled', extra?.enabled, true);
  near('WF 49: its radius', extra?.radius, -6);
  near('WF 49: its scale', extra?.scale, 0.9);
  near('WF 49: its nudge', `${extra?.offsetX},${extra?.offsetY}`, '2,-3');
  near('WF 49: its art comes with it', !!extra?.file, true);
  const full = fullProject(p, 'WF 49 Second Hand');
  const lua = generateLuaCode(full);
  check(
    'WF 49: the second hand is emitted',
    lua.includes('extra_hand = {') &&
      lua.includes(`  sheet = "${extraHandSheetPath(full)}",`) &&
      lua.includes('  radius = -6,') &&
      lua.includes('  offset = { x = 2, y = -3 },') &&
      lua.includes('  radial_rotation = 1,'),
    'the engine has one hand slot, so a layer-drawn second hand is the only way it draws',
  );
  check(
    'WF 49: the aim layer is required for it',
    lua.includes('local hold = sb.hold(ctx, {') && lua.includes('silent_sheet = '),
    'the second hand cannot be drawn by the engine hold',
  );
  check(
    'WF 49: its sheet is in the claim sprites',
    lua.includes(`"${extraHandSheetPath(full)}"`),
    'wa.draw.quad cannot resolve hand2.png',
  );
  check(
    'WF 49: no firing pass, so no firing grip keys',
    !lua.includes('fire_radius =') && !lua.includes('fire_draw ='),
    'the firing grip is emitted for a weapon that never fires a sheet',
  );
}

// ---- the second hand's own firing grip (WF 32) ---------------------------
// The firing pass is its own pose, so the support hand has its own numbers for
// it; the keys are only written when there is a firing pass at all.
{
  const p = project('WF 32 Hold Flash')!;
  const extra = p.hold?.extraHand;
  near('WF 32: the second hand is on this weapon', extra?.enabled, true);
  near('WF 32: its aim radius', extra?.radius, -6);
  near('WF 32: its firing radius', extra?.fireRadius, -14);
  near('WF 32: its firing rotation', extra?.fireRotation, 20);
  near('WF 32: its firing scale', extra?.fireScale, 0.8);
  near('WF 32: its firing nudge', `${extra?.fireOffsetX},${extra?.fireOffsetY}`, '-3,5');
  const lua = generateLuaCode(fullProject(p, 'WF 32 Hold Flash'));
  check(
    'WF 32: the firing grip is emitted next to the aim grip',
    lua.includes('  radius = -6,') &&
      lua.includes('  fire_radius = -14,') &&
      lua.includes('  fire_offset = { x = -3, y = 5 },') &&
      lua.includes('  fire_scale = 0.8,'),
    'the support hand cannot sit anywhere else on the firing sheet',
  );
  check(
    'WF 32: a re-export keeps the firing grip',
    generateLuaCode(fullProject(p, 'WF 32 Hold Flash')).includes('fire_radius = -14,'),
    'the firing grip is lost on re-export',
  );
}

// ---- the melee strike (WF 50) --------------------------------------------
{
  const p = project('WF 50 Melee Strike')!;
  const m = p.melee;
  near('WF 50: the strike imports enabled', m?.enabled, true);
  near('WF 50: the reach', m?.radius, 40);

  // The combo: three strikes, each with its own frame, damage and throw.
  const combo = project('WF 55 Melee Combo')!;
  const comboHits = combo.melee?.hits ?? [];
  check('WF 55: three strikes import', comboHits.length === 3, String(comboHits.length));
  check(
    'WF 55: their frames come back',
    comboHits.map((hit) => hit.frame).join(',') === '8,16,22',
    comboHits.map((hit) => hit.frame).join(','),
  );
  check(
    'WF 55: their damage comes back',
    comboHits.map((hit) => hit.damage).join(',') === '10,12,16',
    comboHits.map((hit) => hit.damage).join(','),
  );
  check(
    'WF 55: their throws come back',
    comboHits.map((hit) => `${hit.power}/${hit.lift}`).join(',') === '2/0,4/1,6/3',
    comboHits.map((hit) => `${hit.power}/${hit.lift}`).join(','),
  );
  check(
    'WF 55: a melee claim imports as the melee family',
    combo.fireType === 'melee',
    `fireType is ${combo.fireType}: the record is an ordinary power one, so only the claim says melee`,
  );
  check(
    'WF 55: the strike sounds come back',
    combo.melee?.hitSound.id === 96 &&
      combo.melee?.hitSound.priority === 10 &&
      combo.melee?.missSound.id === 96 &&
      combo.melee?.missSound.priority === 8,
    `${combo.melee?.hitSound.id}@${combo.melee?.hitSound.priority} / ${combo.melee?.missSound.id}@${combo.melee?.missSound.priority}`,
  );
  const comboLua = generateLuaCode(fullProject(combo, 'WF 55 Melee Combo'));
  check(
    'WF 55: the combo is emitted again',
    // Every listed strike writes its own `lift` now, zero included: a missing
    // key inherits the weapon's `lift`, which threw the flat strike with the
    // first one's.
    /hits = \{\s*\{ frame = 8, damage = 10, power = 2, lift = 0, sound = 6 \}/.test(comboLua),
    'the `hits` table is missing from the regenerated Lua',
  );
  // A strike with a sample of its own: a light jab and a heavier second hit,
  // and the strike that names none keeps playing the weapon's hit sound.
  check(
    'WF 55: each strike keeps its own sample',
    comboHits[0]?.sound?.id === 6 &&
      comboHits[1]?.sound?.id === 32 &&
      comboHits[1]?.sound?.priority === 9 &&
      comboHits[2]?.sound === undefined,
    comboHits.map((hit) => hit.sound?.id ?? '-').join(','),
  );
  check(
    'WF 55: and the per-strike samples are emitted again',
    /frame = 8, damage = 10, power = 2, lift = 0, sound = 6 \}/.test(comboLua) &&
      /frame = 16, damage = 12, power = 4, lift = 1, sound = 32, priority = 9 \}/.test(comboLua) &&
      /frame = 22, damage = 16, power = 6, lift = 3 \}/.test(comboLua),
    'a strike row lost its `sound`, or gained one it never had',
  );
  check(
    'WF 55: both sounds are emitted',
    comboLua.includes('hit_sound = 96,') && comboLua.includes('miss_sound = 96,'),
    'the strike sounds are missing from the melee table',
  );
  check(
    'WF 55: the callback reads the strike',
    /hit = function\(victim, vx, vy, hit\) victim:hit\{ amount = hit and hit\.damage/.test(
      comboLua,
    ),
    'the hit callback does not take the strike',
  );

  // The emitter: the ring, its bend, the anchors and the rainbow, read back out
  // of the table `emitter_for` returns rather than guessed from a call.
  const emitterWeapon = project('WF 56 Emitter Ring')!;
  const em = emitterWeapon.emitter;
  near('WF 56: the emitter imports enabled', em?.enabled, true);
  check('WF 56: its anchor', em?.anchor === 'muzzle', String(em?.anchor));
  check('WF 56: it hands over to the round', em?.carry === true, String(em?.carry));
  near('WF 56: the muzzle offset', em?.offsetX, 25);
  near('WF 56: reach direction round-trips', em?.reachDirection, -90);
  near('WF 56: reach spread round-trips', em?.reachSpread, 120);
  near('WF 56: emitter color round-trips', em?.color, '#8fc4ff');
  check('WF 56: reach stays enabled', em?.reach === true, String(em?.reach));
  check(
    'WF 56: the ring comes back',
    em?.ring.enabled === true && Math.round(em.ring.radius) === 26,
    JSON.stringify(em?.ring),
  );
  // The file stores radians; the panel stores degrees.
  near('WF 56: the ring spin', em?.ring.speed, 4);
  near('WF 56: the ring bend', em?.ring.ellipseX, 1.2);
  near('WF 56: the ring bend the other way', em?.ring.ellipseY, 0.45);
  check(
    'WF 56: the ring tracks the heading',
    em?.ring.track === true,
    String(em?.ring.track),
  );
  check('WF 56: the emitter ribbon', em?.trail.enabled === true, String(em?.trail.enabled));
  near('WF 56: its noise', em?.trail.noise, 1.5);
  const emitterLua = generateLuaCode(fullProject(emitterWeapon, 'WF 56 Emitter Ring'));
  check(
    'WF 56: the emitter is emitted again',
    emitterLua.includes('local function emitter_for(') &&
      emitterLua.includes('ellipse = { 1.2, 0.45 }') &&
      emitterLua.includes('track = true,') &&
      emitterLua.includes('wa.on.missile_frame(function(m)') &&
      emitterLua.includes('EMITTER_ROUNDS[m.id]') &&
      emitterLua.includes('emitter_round(m.id)') &&
      !emitterLua.includes('on_fire = function'),
    'the emitter block is missing from the regenerated Lua, or it claimed on_fire (which replaces WA\'s shot)',
  );
  check(
    'WF 56: the emitter carries wf.sdk (and not effects.sdk)',
    (() => {
      const toml = generateModToml(fullProject(emitterWeapon, 'WF 56 Emitter Ring'));
      return /dependencies = \[[^\]]*"wf\.sdk"/.test(toml) && !toml.includes('"effects.sdk"');
    })(),
    'wf.sdk missing or effects.sdk still emitted',
  );
  // WF 57 and WF 58: the code the two pack weapons were written to carry.
  const hurtWeapon = project('WF 57 Carried Hurt')!;
  check(
    'WF 57: a foreign handler is carried',
    hurtWeapon.carriedLua?.registrations?.length === 1 &&
      hurtWeapon.carriedLua.registrations[0].event === 'hurt',
    String(hurtWeapon.carriedLua?.registrations?.map((registration) => registration.event)),
  );
  check(
    'WF 57: and the helper it closes over comes with it',
    hurtWeapon.carriedLua?.prologue.some((block) => block.declares.includes('label_for')) === true,
    hurtWeapon.carriedLua?.prologue.map((block) => block.declares.join(',')).join(' | '),
  );
  const hurtLua = generateLuaCode(fullProject(hurtWeapon, 'WF 57 Carried Hurt'));
  check(
    'WF 57: the carried handler is emitted again',
    hurtLua.includes('wa.on.hurt(function(hit)') &&
      hurtLua.includes('local function label_for(amount)') &&
      hurtLua.indexOf('local function label_for(amount)') < hurtLua.indexOf('wa.on.hurt(function(hit)'),
    'the carried handler or its helper is missing from the regenerated Lua',
  );
  const mergeWeapon = project('WF 58 Carried Merge')!;
  // An export merges the bundle's body and the author's into one handler, so a
  // re-import of that export sees one body: both halves arrive as carried code,
  // and the snippet box stays empty. That is the shape of the round trip, not a
  // loss: the two bodies are still there, in order, and the claim still has one
  // `on_explode`.
  const mergedBody = mergeWeapon.carriedLua?.hooks?.[0];
  check(
    'WF 58: the merged body comes back whole',
    mergeWeapon.carriedLua?.hooks?.length === 1 &&
      mergedBody?.key === 'on_explode' &&
      mergedBody.text.includes('wa.sound.play(ev.worm, 88, 5)') &&
      mergedBody.text.includes('wa.sound.play(ev.worm, 96, 6)') &&
      mergeWeapon.customLuaSnippet === '',
    mergedBody?.text ?? 'no carried on_explode',
  );
  const mergeLua = generateLuaCode(fullProject(mergeWeapon, 'WF 58 Carried Merge'));
  check(
    'WF 58: one on_explode, bundle first, then the author, then the stamp',
    mergeLua.split('on_explode = { on = function').length - 1 === 1 &&
      mergeLua.indexOf('wa.sound.play(ev.worm, 88, 5)') <
        mergeLua.indexOf('wa.sound.play(ev.worm, 96, 6)') &&
      mergeLua.indexOf('wa.sound.play(ev.worm, 96, 6)') < mergeLua.indexOf('wa.land.stamp{'),
    `keys ${mergeLua.split('on_explode = { on = function').length - 1}, order ${mergeLua.indexOf('wa.sound.play(ev.worm, 88, 5)')}/${mergeLua.indexOf('wa.sound.play(ev.worm, 96, 6)')}/${mergeLua.indexOf('wa.land.stamp{')}`,
  );
  check(
    'WF 56: its own handlers are not carried back',
    !emitterWeapon.carriedLua?.registrations?.some(
      (r) => r.event === 'worm_message' || r.event === 'body_move' || r.event === 'missile_frame',
    ) && !emitterWeapon.carriedLua?.hooks?.some((h) => h.key === 'on_fire'),
    'a re-import carried our own emitter registrations or on_fire, which would ship two emitters',
  );

  // The aim clamp: degrees either side of level, read back out of `aim_clamp`.
  const clamp = project('WF 53 Aim Clamp')!;
  near('WF 53: the clamp imports enabled', clamp.hold.aimClamp?.enabled, true);
  near('WF 53: the clamp up', clamp.hold.aimClamp?.up, 45);
  near('WF 53: the clamp down', clamp.hold.aimClamp?.down, 45);
  // The same clamp on a firearm reaches `seq_dir`, which is the launch vector.
  const firearm = project('WF 54 Fire Angle Clamp')!;
  near('WF 54: the clamp imports', firearm.hold.aimClamp?.up, 30);
  const firearmLua = generateLuaCode(fullProject(firearm, 'WF 54 Fire Angle Clamp'));
  check(
    'WF 54: the clamp limits the burst direction',
    firearmLua.includes('aim_clamp = { lo = 0.3333, hi = 0.6667 }') &&
      firearmLua.includes('firing.sequence(ev, SEQ)'),
    'SEQ does not carry aim_clamp',
  );
  check(
    'WF 53: the clamp is emitted into the hold spec',
    /aim_clamp = \{ up = 45, down = 45 \}/.test(generateLuaCode(fullProject(clamp, 'WF 53 Aim Clamp'))),
    'the aim clamp is missing from the generated hold table',
  );
  near('WF 50: the arc width', m?.width, 18);
  near('WF 50: it follows the swing', m?.followSwing, true);
  near('WF 50: the hit frame', m?.hitFrame, 8);
  near('WF 50: the damage', m?.damage, 24);
  near('WF 50: the throw', `${m?.pushMode},${m?.pushPower},${m?.lift}`, 'aim,3.5,2');
  near('WF 50: the strike log', m?.log, true);
  const full = fullProject(p, 'WF 50 Melee Strike');
  const lua = generateLuaCode(full);
  check(
    'WF 50: the strike is emitted inside the hold spec',
    lua.includes('melee = {') &&
      lua.includes('  hit_frame = 8,') &&
      lua.includes('  follow_swing = true,') &&
      lua.includes('  push = "aim",') &&
      lua.includes('  power = 3.5,') &&
      lua.includes('  lift = 2,') &&
      lua.includes('  log = true,'),
    'the swing has no box to land',
  );
  check(
    "WF 50: the hit is the weapon's own callback",
    // The strike is the callback's fourth argument now, so a combo can give each
    // hit its own damage; the literal keeps a three-argument caller working.
    lua.includes(
      'hit = function(victim, vx, vy, hit) victim:hit{ amount = hit and hit.damage or 24, vx = vx, vy = vy } end,',
    ),
    'the damage (and its kind) has to stay in the weapon, not in the library',
  );
  // A strike used to keep the trigger with `eat_fire` (skipping WA's shot) or
  // fire a 6 s ghost missile. Now it uses a zeroed gun donor with `on_fire`
  // calling `sb.swing_fire(ev)`, locking `shots_fired` across the swing clip.
  check(
    'WF 50: a strike does not eat the trigger',
    !lua.includes('eat_fire') && lua.includes('local hold = sb.hold(ctx, {'),
    'the claim still swallows FireWeapon, so WA never takes the shot',
  );
  check(
    'WF 50: the strike uses a zeroed artificial gun donor',
    lua.includes('copy_from = "stock.handgun"') &&
      lua.includes('gun = {') &&
      lua.includes('bullets = 1,') &&
      lua.includes('shot_interval_ms = 0,') &&
      lua.includes('damage = 0,') &&
      lua.includes('hits = {},') &&
      lua.includes('explosion = { push_pct = 0 },') &&
      lua.includes('impact_effect = 0,') &&
      !lua.includes('missile = {'),
    'a melee gun must use a zeroed gun record with no missile table',
  );
  check(
    'WF 50: the swing is driven by on_fire and sb.swing_fire(ev)',
    lua.includes('on_fire = true,') &&
      lua.includes('on_fire = function(ev)') &&
      lua.includes('sb.swing_fire(ev)'),
    'missing swing.on_fire = true or on_fire -> sb.swing_fire(ev)',
  );
  const ownRetreat: WeaponProject = {
    ...full,
    recordOverrides: { ...full.recordOverrides, 'handling.retreat': 8000 },
  };
  const ownRetreatLua = generateLuaCode(ownRetreat);
  check(
    'WF 50: an author retreat stays untouched without a ghost fuse',
    ownRetreatLua.includes('retreat = 8000,') && !ownRetreatLua.includes('fuse = 6000,'),
    'unexpected ghost fuse alongside author retreat',
  );
  check(
    'WF 50: the clip leaves the turn to the game',
    !lua.includes('finish = "end_turn"'),
    'zeroing the turn clock at the clip end is the arbitrary turn end',
  );
  check(
    'WF 50: a re-export keeps the strike',
    generateLuaCode(full).includes('hit_frame = 8,'),
    'the strike is dropped on re-export',
  );
  // The electrical hit is `px.electric`'s own `hurt_electric`, which needs the
  // module declared as `zap` and the dependency that ships it.
  const taze: WeaponProject = { ...full, melee: { ...m!, kind: 'taze' } };
  const tazeLua = generateLuaCode(taze);
  check(
    'WF 50: an electrical strike tazes through px.electric',
    /^local zap$/m.test(tazeLua) &&
      tazeLua.includes('zap = require("wf-lib/electric/damage")') &&
      tazeLua.includes('zap.hurt_electric(victim, hit and hit.damage or 24,'),
    "WA's taze kind alone is a Prod: the worm would not spark",
  );
  check(
    'WF 50: the electrical strike declares px.electric',
    generateModToml(taze).includes('px.electric'),
    'the module would not resolve at load',
  );
}

// ---- electrical pierce (WF 43) -------------------------------------------
{
  const p = project('WF 43 Electric Pierce')!;
  near('WF 43: impact enabled', p.terrainStamp?.impact?.enabled, true);
  near('WF 43: hit kind', p.terrainStamp?.impact?.kind, 'taze');
  near('WF 43: the card is on, the impact rides it', p.terrainStamp?.enabled, true);
  near('WF 43: no stamp sprite', !!p.terrainStamp?.sheet, false);
  const lua = generateLuaCode(fullProject(p, 'WF 43 Electric Pierce'));
  check(
    'WF 43: zap is a local before stamp_hit',
    /^local zap$/m.test(lua) && lua.indexOf('local zap') < lua.indexOf('local function stamp_hit'),
    'the arm would read a nil global',
  );
  check(
    'WF 43: stamp_hit reads it after install assigns it',
    lua.indexOf('    zap = require("wf-lib/electric/damage")') >
      lua.indexOf('install = function(ctx)'),
    'required at load, where wa does not exist',
  );
  check(
    'WF 43: the pierce arms its hit before it lands',
    lua.indexOf('zap.set_message_electric(20') > lua.indexOf('local function stamp_hit') &&
      lua.indexOf('zap.set_message_electric(20') < lua.indexOf('o:hit{'),
    'arm missing or after the hit',
  );
  check(
    'WF 43: px.electric declared',
    generateModToml(fullProject(p, 'WF 43 Electric Pierce')).includes('"px.electric"'),
    'dependency missing',
  );
  check(
    'WF 43: no stamp is written',
    !lua.includes('wa.land.stamp{') && !generateModToml(fullProject(p, 'WF 43 Electric Pierce')).includes('stamp.png'),
    'a stamp the author did not enable',
  );
}

// ---- fire subtype is settable, and not forced to the Minigun's -----------
{
  const grenade = project('WF 31 Sequential Hold')!;
  const projectile = fullProject(
    {
      ...grenade,
      // A missile (not a special): the choice has to reach the record for any
      // family, since `fires.subtype` is not family-specific.
      specialSubtype: 5,
    } as WeaponProject,
    'Subtype check',
  );
  const shot = generateLuaCode(projectile);
  check('fire subtype 5 is written for a missile', shot.includes('fires = { subtype = 5 }'));
  check('the burst does not force subtype 4', !shot.includes('subtype = 4'));
}

// ---- dependencies are not duplicated into extras -----------------------
for (const [name, p] of projects) {
  check(
    `${name}: no auto dependency leaked`,
    (p.extraDependencies ?? []).length === 0,
    (p.extraDependencies ?? []).join(', '),
  );
}

// ---- what the import says it could not carry ----------------------------
// The three real bundles this was built against: the Conductor's hand-written
// `on_fire` (its whole weapon), a `shot` WAV with no sequential-fire burst to
// play it, and a module whose `copy_from` is built at load (PX's `px.ports`).
{
  // `on_fire` is reported unless the `fire_seq` burst inside it was rebuilt, so
  // the editor's own weapons stay quiet while an author's own handler does not.
  const claim = {
    name: 'X',
    copy_from: 'stock.grenade',
    on_fire: null,
    on_explode: null,
    on_click: null,
  } as unknown as Parameters<typeof unmodelledClaimKeys>[0];
  check(
    'a hand-written on_fire is reported as not carried',
    unmodelledClaimKeys(claim).join(',') === 'on_fire,on_click',
    unmodelledClaimKeys(claim).join(','),
  );
  check(
    'and an absorbed on_fire (the fire_seq burst) is not',
    unmodelledClaimKeys(claim, ['on_fire']).join(',') === 'on_click',
    unmodelledClaimKeys(claim, ['on_fire']).join(','),
  );
  check(
    'on_explode is carried into the snippet, so it is never "not carried"',
    !unmodelledClaimKeys(claim).includes('on_explode'),
  );

  // The editor's own `on_fire` is a `fire_seq` burst, so it is carried as the
  // fire-sequence feature and must not be reported. If the burst stopped being
  // read, this is the check that notices: `on_fire` would then be "not carried".
  const seqWeapon = weapons.find((w) => w.modulePath.includes('29_fire_seq'));
  const seqProject = seqWeapon ? projects.get(seqWeapon.name) : undefined;
  check('the pack has the sequential-fire weapon', !!seqWeapon && !!seqProject);
  check(
    "its on_fire is carried as the fire_seq feature",
    !!seqProject?.fireSequence?.enabled,
    String(seqProject?.fireSequence?.enabled),
  );
  check(
    'so the import does not report it as lost',
    !!seqWeapon &&
      unmodelledClaimKeys(seqWeapon.source, ['on_fire']).length === 0 &&
      unmodelledClaimKeys(seqWeapon.source).includes('on_fire'),
    seqWeapon ? unmodelledClaimKeys(seqWeapon.source).join(',') : 'no weapon',
  );
}

// ---- this editor's own wa.on handlers are recognised ---------------------
// M1.5: the ribbon trail, the interval sound and the fuse sampler are the
// editor's own emission, so an import must say a panel writes them again rather
// than reporting them as code nothing models. If this regresses, a re-import
// would carry them as foreign code on top of the features (two ribbons).
{
  const withHandlers: string[] = [];
  // The two weapons written to carry a bundle's code say so instead: WF 57's
  // `wa.on.hurt` is nothing the panels model, and M6 carries it. A "not modelled"
  // line is only a failure for a handler this editor's own panels *do* emit.
  const carriedOnPurpose = new Set(['WF 57 Carried Hurt']);
  for (const [name, notes] of notesByName) {
    const line = notes.find((note) => note.startsWith('wa.on handlers:'));
    if (!line) continue;
    withHandlers.push(name);
    check(
      `${name}: its wa.on handlers are rebuilt from the panels`,
      carriedOnPurpose.has(name) ? /not modelled \(hurt\)/.test(line) : !/not modelled/.test(line),
      line,
    );
  }
  check(
    'the pack has weapons whose own handlers were recognised',
    withHandlers.length >= 5,
    String(withHandlers.length),
  );
}

// ---- no bundle requires the retired held-art helper ---------------------
// `px_hold_art` is absorbed into `sb.hold` (`keep_firing` + the `fire` role), so
// nothing the editor writes may require it or its `size` key.
for (const [name, p] of projects) {
  const lua = generateLuaCode(fullProject(p, name));
  check(
    `${name}: no px_hold_art`,
    !lua.includes('px_hold_art') && !lua.includes('hold_art.'),
    'the retired helper is still required',
  );
}

// ---- a hold of one frame over a multi-cell picture ------------------------
// PX's Buffalo of Lies holds frame 0 of a 20-cell run cycle, which the manifest
// declares as `frames = 20`. The import has to keep both numbers: the cell count
// is what slices the PNG, `frames` is what the hold plays. Reading only
// `hold.frames` made the export declare the strip as one cell.
{
  const sheet = readFileSync(join(ROOT, 'public/assets/defaults/default_hand_grenade.png'));
  const cellsFiles: ModFile[] = [
    {
      path: 'cells/mod.toml',
      text: `id = "t.cells"
name = "Cells Test"
version = "1.0.0"
[sprites."sprites/cells/s.png"]
frames = 20
fps = 32
play = "loop"

[[components]]
id = "t.cells.herd"
type = "weapon"
name = "Herd"
entry = "weapons/herd.lua"
`,
    },
    {
      path: 'cells/weapons/herd.lua',
      text: `return {
  copy_from = "stock.grenade",
  sprites = { "sprites/cells/s.png" },
  hold = { sheet = "sprites/cells/s.png", frames = 1, weap_radius = -8 },
}`,
    },
    { path: 'cells/sprites/cells/s.png', text: '', bytes: new Uint8Array(sheet) },
  ];
  const cellsBundle = readBundles(cellsFiles);
  const cellsWeapon = readWeapons(cellsBundle, cellsFiles)[0];
  if (cellsWeapon) {
    const imported = await importBundleWeapon(cellsWeapon, cellsFiles);
    const hold = (imported.project as WeaponProject).hold;
    check(
      'a hold over a 20-cell picture keeps its cell count',
      hold?.frames === 1 && hold?.sheetFrames === 20,
      `frames ${hold?.frames}, sheetFrames ${hold?.sheetFrames}`,
    );
    const toml = generateModToml(imported.project as WeaponProject);
    // The export writes the hold into the weapon's own folder, so the path is
    // the component id's segment, not the source bundle's.
    const decl = toml.indexOf('[sprites."sprites/herd/hold.png"]');
    check(
      'and the export declares the cells, not the played frame',
      decl >= 0 && /frames = 20/.test(toml.slice(decl, decl + 120)),
      decl < 0 ? 'the hold sheet is not declared' : toml.slice(decl, decl + 120),
    );
  }
}

// ---- herding -------------------------------------------------------------
{
  const herdFiles: ModFile[] = [
    {
      path: 'herd/mod.toml',
      text: `id = "t.herd"
name = "Herd Test"
version = "1.0.0"

[[components]]
id = "t.herd.mine"
type = "weapon"
name = "Herd Mine"
entry = "weapons/mine.lua"
`,
    },
    {
      path: 'herd/weapons/mine.lua',
      text: `return {
  copy_from = "stock.mine",
  fires = { herd = true },
}`,
    },
  ];
  const herdBundle = readBundles(herdFiles);
  const herdWeapon = readWeapons(herdBundle, herdFiles)[0];
  if (herdWeapon) {
    const imported = await importBundleWeapon(herdWeapon, herdFiles);
    const p = imported.project as WeaponProject;
    check(
      'a placed record imports fires.herd without a fires.subtype',
      p.recordOverrides?.['fires.herd'] === true && p.recordOverrides?.['fires.subtype'] === undefined,
      JSON.stringify(p.recordOverrides),
    );
    check(
      'and re-emits the herd flag',
      generateLuaCode(fullProject(p, 'Herd Mine')).includes('herd = true,'),
    );
  }

  const countFiles: ModFile[] = [
    {
      path: 'herdcount/mod.toml',
      text: `id = "t.herdcount"
name = "Herd Count Test"
version = "1.0.0"

[[components]]
id = "t.herdcount.mine"
type = "weapon"
name = "Herd Count Mine"
entry = "weapons/mine.lua"
`,
    },
    {
      path: 'herdcount/weapons/mine.lua',
      text: `return {
  copy_from = "stock.mine",
  fires = { herd = 3 },
}`,
    },
  ];
  const countBundle = readBundles(countFiles);
  const countWeapon = readWeapons(countBundle, countFiles)[0];
  if (countWeapon) {
    const imported = await importBundleWeapon(countWeapon, countFiles);
    const p = imported.project as WeaponProject;
    const countLua = generateLuaCode(fullProject(p, 'Herd Count Mine'));
    check(
      'an old numeric fires.herd reads as on and re-emits true',
      p.recordOverrides?.['fires.herd'] === true &&
        countLua.includes('herd = true,') &&
        !countLua.includes('herd = 3,'),
      JSON.stringify(p.recordOverrides),
    );
  }
}

// ---- launch WAV + explosion WAV round-trip cleanly without duplication ----
{
  const wavBytes = new Uint8Array([82, 73, 70, 70]);
  const baseProject: WeaponProject = {
    ...fullProject(
      {
        ...projects.get('WF 23 Custom Sounds')!,
        customSounds: {
          launchEnabled: true,
          launch: { file: new File([wavBytes], 'launch.wav', { type: 'audio/wav' }), fileName: 'launch.wav', previewUrl: '', size: 4 },
          launchPriority: 4,
          explosionEnabled: true,
          explosion: { file: new File([wavBytes], 'explosion.wav', { type: 'audio/wav' }), fileName: 'explosion.wav', previewUrl: '', size: 4 },
          explosionPriority: 16,
          shotEnabled: false,
          shotEvery: 1,
          shotPriority: 8,
          intervalEnabled: false,
          intervalMs: 400,
          intervalDelayMs: 0,
          intervalLimit: 0,
          intervalPriority: 8,
        },
      } as WeaponProject,
      'Launch Boom',
    ),
    id: 't.launch.boom',
  };
  const lua1 = generateLuaCode(baseProject);
  const toml1 = generateModToml(baseProject);
  const sFiles: ModFile[] = [
    { path: 'launch_boom/mod.toml', text: toml1 },
    { path: 'launch_boom/weapons/boom.lua', text: lua1 },
    { path: 'launch_boom/sounds/boom/launch.wav', text: '', bytes: wavBytes },
    { path: 'launch_boom/sounds/boom/explosion.wav', text: '', bytes: wavBytes },
  ];
  const sBundle = readBundles(sFiles);
  const sWeapon = readWeapons(sBundle, sFiles)[0];
  check('launch + explosion bundle scans', !!sWeapon);
  if (sWeapon) {
    const imp = await importBundleWeapon(sWeapon, sFiles);
    const ip = imp.project as WeaponProject;
    near('launch WAV priority round-trips', ip.customSounds?.launchPriority, 4);
    near('explosion WAV priority does not collide with launch priority', ip.customSounds?.explosionPriority, 16);
    near('no carried hooks from own launch WAV', ip.carriedLua?.hooks?.length ?? 0, 0);
    near('no carried registrations from own launch WAV', ip.carriedLua?.registrations?.length ?? 0, 0);
    const lua2 = generateLuaCode({
      ...fullProject(ip, baseProject.name),
      id: baseProject.id,
      name: baseProject.name,
      donorBaseline: ip.donorBaseline,
    });
    check('launch + explosion WAV Lua round-trip is byte-identical', lua2 === lua1, 'lua changed on re-export');
  }
  // Even when `on_fire` itself contains an earlier `wa.sound.play(ev.worm, ...)`
  // (e.g. a sequential-fire burst with launch WAV), `explosionPriority` must
  // still match the explosion WAV's own priority.
  const seqBoomProject: WeaponProject = {
    ...baseProject,
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      mode: 'missiles',
      count: 2,
      delay: 6,
      speed: 20,
    },
  };
  const seqFiles: ModFile[] = [
    { path: 'seq_boom/mod.toml', text: generateModToml(seqBoomProject) },
    { path: 'seq_boom/weapons/boom.lua', text: generateLuaCode(seqBoomProject) },
    { path: 'seq_boom/sounds/boom/launch.wav', text: '', bytes: wavBytes },
    { path: 'seq_boom/sounds/boom/explosion.wav', text: '', bytes: wavBytes },
  ];
  const seqW = readWeapons(readBundles(seqFiles), seqFiles)[0];
  if (seqW) {
    const imp = await importBundleWeapon(seqW, seqFiles);
    const ip = imp.project as WeaponProject;
    near('launch WAV priority inside on_fire', ip.customSounds?.launchPriority, 4);
    near('explosion WAV priority ignores earlier on_fire play', ip.customSounds?.explosionPriority, 16);
  }

  // `fires.subtype` must survive import and re-export.
  const subFiles: ModFile[] = [
    {
      path: 'sub/mod.toml',
      text: 'id = "t.sub"\nname = "Sub"\nversion = "0.1.0"\n\n[[components]]\nid = "t.sub.item"\ntype = "weapon"\nname = "Sub"\nentry = "weapons/item.lua"\n',
    },
    {
      path: 'sub/weapons/item.lua',
      text: 'return {\n  install = function(ctx)\n    wa.weapons.replace{\n      name = "Sub",\n      copy_from = "stock.grenade",\n      fires = { subtype = 4 },\n    }\n  end,\n}',
    },
  ];
  const subW = readWeapons(readBundles(subFiles), subFiles)[0];
  if (subW) {
    const imp = await importBundleWeapon(subW, subFiles);
    const ip = imp.project as WeaponProject;
    near('fires.subtype survives import in specialSubtype', ip.specialSubtype, 4);
    const reLua = generateLuaCode(fullProject(ip, 'Sub'));
    check('fires.subtype survives re-export', reLua.includes('subtype = 4'), reLua);
  }

  // ---- F11: import / re-export symmetry ------------------------------------
  const pngBytes = new Uint8Array([137, 80, 78, 71]);
  const pngSheet = new File([pngBytes], 'sheet.png', { type: 'image/png' });
  const holdSymProj = {
    ...fullProject(projects.get('WF 01 Builder Track')!, 'Hold Sym'),
    id: 't.hold_sym',
    hold: {
      ...DEFAULT_IMPORT_HOLD,
      enabled: true,
      sheetFile: pngSheet,
      sheetWidth: 60,
      sheetHeight: 60,
      frames: 1,
      drawHand: false,
      handScale: 2,
      flashFile: pngSheet,
      flashWidth: 60,
      flashHeight: 60,
      fireDrawHand: true,
      fireHandRadius: 0,
      fireHandScale: 1,
    },
  } as WeaponProject;
  const holdSymFiles: ModFile[] = [
    { path: 'hold_sym/mod.toml', text: generateModToml(holdSymProj) },
    { path: 'hold_sym/weapons/hold_sym.lua', text: generateLuaCode(holdSymProj) },
    { path: 'hold_sym/sprites/hold_sym/hold.png', text: '', bytes: pngBytes },
    { path: 'hold_sym/sprites/hold_sym/flash.png', text: '', bytes: pngBytes },
  ];
  const holdSymW = readWeapons(readBundles(holdSymFiles), holdSymFiles)[0];
  if (holdSymW) {
    const imp = await importBundleWeapon(holdSymW, holdSymFiles);
    const ip = imp.project as WeaponProject;
    check(
      'hold firing role preserves fireDrawHand=true, fireHandRadius=0, fireHandScale=1',
      ip.hold?.fireDrawHand === true && ip.hold?.fireHandRadius === 0 && ip.hold?.fireHandScale === 1,
      JSON.stringify({
        draw: ip.hold?.fireDrawHand,
        rad: ip.hold?.fireHandRadius,
        scale: ip.hold?.fireHandScale,
      }),
    );
  }

  // 2. Melee omitted sounds default to 0 / priority 8
  const meleeMinLua = `local sb = require("wf-lib/wfws_sprite_builder")
return {
  install = function(ctx)
    local hold = sb.hold(ctx, {
      sheet = "sprites/mm/hold.png",
      cell_w = 60,
      cell_h = 60,
      melee = {
        radius = 30,
        width = 12,
        hits = { { frame = 4, damage = 10, power = 2, lift = 0 } },
      },
    })
    wa.weapons.replace{ name = "Melee Min", copy_from = "stock.grenade", hold = hold }
  end,
}`;
  const mmFiles: ModFile[] = [
    { path: 'mm/mod.toml', text: 'id = "t.mm"\nname = "MM"\nversion = "0.1.0"\ndependencies = ["wf.sdk", "wfws.sdk"]\n\n[[components]]\nid = "t.mm.item"\ntype = "weapon"\nname = "Melee Min"\nentry = "weapons/mm.lua"\n' },
    { path: 'mm/weapons/mm.lua', text: meleeMinLua },
    { path: 'mm/sprites/mm/hold.png', text: '', bytes: pngBytes },
  ];
  const mmW = readWeapons(readBundles(mmFiles), mmFiles)[0];
  if (mmW) {
    const imp = await importBundleWeapon(mmW, mmFiles);
    check(
      'omitted melee sounds default to miss id = 0 and priority = 8',
      imp.project.melee?.missSound.id === 0 &&
        imp.project.melee?.missSound.priority === 8 &&
        imp.project.melee?.hitSound.priority === 8,
      JSON.stringify({ hit: imp.project.melee?.hitSound, miss: imp.project.melee?.missSound }),
    );
    check(
      'omitted melee targets default to worms + actors only',
      imp.project.melee?.hitTargets?.worms === true &&
        imp.project.melee?.hitTargets?.actors === true &&
        imp.project.melee?.hitTargets?.mines === false &&
        imp.project.melee?.hitTargets?.crates === false &&
        imp.project.melee?.hitTargets?.oil === false,
      JSON.stringify(imp.project.melee?.hitTargets),
    );
  }

  const meleeTargetsLua = meleeMinLua.replace(
    'hits = { { frame = 4, damage = 10, power = 2, lift = 0 } },',
    'hits = { { frame = 4, damage = 10, power = 2, lift = 0 } },\n        hit_kind = "taze",\n        targets = { worms = false, actors = true, mines = true, crates = false, oil = true },',
  );
  const mtFiles: ModFile[] = [
    { path: 'mm/mod.toml', text: mmFiles[0].text },
    { path: 'mm/weapons/mm.lua', text: meleeTargetsLua },
    { path: 'mm/sprites/mm/hold.png', text: '', bytes: pngBytes },
  ];
  const mtW = readWeapons(readBundles(mtFiles), mtFiles)[0];
  if (mtW) {
    const imp = await importBundleWeapon(mtW, mtFiles);
    check(
      'explicit melee targets and hit_kind round-trip through importer',
      imp.project.melee?.kind === 'taze' &&
        imp.project.melee?.hitTargets?.worms === false &&
        imp.project.melee?.hitTargets?.actors === true &&
        imp.project.melee?.hitTargets?.mines === true &&
        imp.project.melee?.hitTargets?.crates === false &&
        imp.project.melee?.hitTargets?.oil === true,
      JSON.stringify({ kind: imp.project.melee?.kind, hitTargets: imp.project.melee?.hitTargets }),
    );
  }

  // 2b. Mid-flight sb.flight swap round-trips through importer
  const swapModLua = `local sb = require("wf-lib/wfws_sprite_builder")
return {
  install = function(ctx)
    sb.flight(ctx, {
      weapon = ctx.id,
      sheet = "sprites/sw/missile.png",
      anim = "rotation",
      swap = {
        trigger = "either",
        after_ms = 480,
        sheet = "sprites/sw/flight_swap.png",
        anim = "track",
        cyclical = 4,
        pingpong = true,
        play_to_completion = true,
        anim_speed = 1.5,
        spin = 2,
        scale = 1.25,
        mirror = false,
        z = 7,
      },
      play_to_completion = true,
      cyclical = 4,
    })
    wa.weapons.replace{
      name = "Swap Shot",
      copy_from = "stock.bazooka",
      sprites = { "sprites/sw/missile.png", "sprites/sw/flight_swap.png" },
    }
  end,
}`;
  const swapFiles: ModFile[] = [
    { path: 'sw/mod.toml', text: 'id = "t.sw"\nname = "SW"\nversion = "0.1.0"\ndependencies = ["wf.sdk", "wfws.sdk"]\n\n[[components]]\nid = "t.sw.item"\ntype = "weapon"\nname = "Swap Shot"\nentry = "weapons/sw.lua"\n\n[sprites."sprites/sw/flight_swap.png"]\nframes = 4\nfps = 22\nplay = "loop"\n' },
    { path: 'sw/weapons/sw.lua', text: swapModLua },
    { path: 'sw/sprites/sw/missile.png', text: '', bytes: pngBytes },
    { path: 'sw/sprites/sw/flight_swap.png', text: '', bytes: pngBytes },
  ];
  const swW = readWeapons(readBundles(swapFiles), swapFiles)[0];
  if (swW) {
    const imp = await importBundleWeapon(swW, swapFiles);
    const sw = imp.project.missileSprite?.swap;
    check(
      'sb.flight swap round-trips trigger, afterMs, frames, fps, pingpong, play_to_completion, and sheet without carriedLua leakage',
      !!sw?.enabled &&
        sw.trigger === 'either' &&
        sw.afterMs === 480 &&
        sw.anim === 'track' &&
        sw.frames === 4 &&
        sw.fps === 22 &&
        sw.pingpong === true &&
        sw.playToCompletion === true &&
        imp.project.missileSprite?.playToCompletion === true &&
        sw.animSpeed === 1.5 &&
        sw.spinRate === 2 &&
        sw.scale === 1.25 &&
        sw.mirror === false &&
        sw.z === 7 &&
        !(imp.project.carriedLua?.preamble?.length || imp.project.carriedLua?.prologue?.length || imp.project.carriedLua?.hooks?.length) &&
        !!sw.sheetFile,
      JSON.stringify(sw),
    );
  }

  // 3. stamp_hit electric does not force fx.burst damageType to 'electric'; comment in stamp_clear respected
  const pierceOverlayLua = `local zap = require("wf-lib/electric/damage")
local fx = require("wf-lib/effects/px_effects")
local function stamp_hit(ev)
  zap.set_message_electric(20, 0, -4, true, 2)
end
return {
  install = function(ctx)
    wa.weapons.replace{
      name = "Pierce Overlay",
      copy_from = "stock.bazooka",
      on_explode = function(ev)
        if stamp_hit(ev) then return end
        if stamp_clear(ev.x, ev.y) then
          -- end
          wa.land.stamp{ sprite = "sprites/po/stamp.png", frame = 0, x = ev.x, y = ev.y }
        end
        fx.burst{ x = ev.x, y = ev.y }
        wa.log("keep_custom")
      end,
    }
  end,
}`;
  const poFiles: ModFile[] = [
    { path: 'po/mod.toml', text: 'id = "t.po"\nname = "PO"\nversion = "0.1.0"\ndependencies = ["effects.sdk", "px.electric"]\n\n[[components]]\nid = "t.po.item"\ntype = "weapon"\nname = "Pierce Overlay"\nentry = "weapons/po.lua"\n' },
    { path: 'po/weapons/po.lua', text: pierceOverlayLua },
    { path: 'po/sprites/po/stamp.png', text: '', bytes: pngBytes },
  ];
  const poW = readWeapons(readBundles(poFiles), poFiles)[0];
  if (poW) {
    const imp = await importBundleWeapon(poW, poFiles);
    const carriedExplode = imp.project.carriedLua?.hooks?.find((h) => h.key === 'on_explode')?.text ?? '';
    const poToml = generateModToml(fullProject(imp.project as WeaponProject, 'Pierce Overlay'));
    check(
      'stamp_hit zap does not flip fx.burst overlay damageType to electric, masked stamp_clear keeps custom body, and legacy effects.sdk re-exports as wf.sdk',
      imp.project.explosionEffect?.damageType === 'blast' &&
        carriedExplode.includes('wa.log("keep_custom")') &&
        poToml.includes('"wf.sdk"') &&
        !poToml.includes('"effects.sdk"'),
      `${imp.project.explosionEffect?.damageType} | ${carriedExplode} | ${poToml}`,
    );
  }
  const customZapFiles: ModFile[] = [
    { path: 'cz/mod.toml', text: 'id = "t.cz"\nname = "CZ"\nversion = "0.1.0"\n\n[[components]]\nid = "t.cz.item"\ntype = "weapon"\nname = "Custom Zap"\nentry = "weapons/cz.lua"\n' },
    {
      path: 'cz/weapons/cz.lua',
      text: 'local zap = require("wf-lib/electric/damage")\nreturn {\n  install = function(ctx)\n    wa.weapons.replace{\n      name = "Custom Zap",\n      copy_from = "stock.bazooka",\n      on_explode = function(ev)\n        zap.set_message_electric_missile(20, ev.worm, 2)\n      end,\n    }\n  end,\n}',
    },
  ];
  const czW = readWeapons(readBundles(customZapFiles), customZapFiles)[0];
  if (czW) {
    const imp = await importBundleWeapon(czW, customZapFiles);
    const czExplode = imp.project.carriedLua?.hooks?.find((h) => h.key === 'on_explode')?.text ?? '';
    check(
      'standalone zap.set_message_electric_missile is preserved in carried on_explode when stripOwnedBurst is false',
      czExplode.includes('zap.set_message_electric_missile(20, ev.worm, 2)'),
      czExplode,
    );
  }

  // 4. Sequential fire offsetY = 0 & liveAim = false
  const seqZeroProj = {
    ...fullProject(projects.get('WF 01 Builder Track')!, 'Seq Zero'),
    id: 't.seqzero',
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      offsetX: 0,
      offsetY: 0,
      liveAim: false,
    },
  } as WeaponProject;
  const seqZeroFiles: ModFile[] = [
    { path: 'sz/mod.toml', text: generateModToml(seqZeroProj) },
    { path: 'sz/weapons/seqzero.lua', text: generateLuaCode(seqZeroProj) },
  ];
  const szW = readWeapons(readBundles(seqZeroFiles), seqZeroFiles)[0];
  if (szW) {
    const imp = await importBundleWeapon(szW, seqZeroFiles);
    check(
      'seq zero offsetY=0 and liveAim=false round-trip without custom on_fire warning',
      imp.project.fireSequence?.offsetY === 0 &&
        imp.project.fireSequence?.liveAim === false &&
        !imp.notes.some((n) => n.includes('custom code beyond the sequential-fire burst')),
      `${imp.project.fireSequence?.offsetY} | notes=${imp.notes.join(';')}`,
    );
  }

  // 5. Air Strike fireType, Teleport on_select, single-weapon slot
  const strikeTeleFiles: ModFile[] = [
    {
      path: 'st/mod.toml',
      text: `id = "t.st"\nname = "ST"\nversion = "0.1.0"\n\n[[components]]\nid = "t.st.strike"\ntype = "weapon"\nname = "Strike"\nentry = "weapons/strike.lua"\ndefault_position = { row = "F2", column = 1 }\n\n[[components]]\nid = "t.st.tele"\ntype = "weapon"\nname = "Tele"\nentry = "weapons/tele.lua"\n`,
    },
    {
      path: 'st/weapons/strike.lua',
      text: 'return {\n  install = function(ctx)\n    wa.weapons.replace{\n      name = "Strike",\n      copy_from = "stock.air_strike",\n      missile = { wind_pct = 80 },\n    }\n  end,\n}',
    },
    {
      path: 'st/weapons/tele.lua',
      text: 'return {\n  install = function(ctx)\n    wa.weapons.replace{\n      name = "Tele",\n      copy_from = "stock.grenade",\n      on_select = { cursor = true },\n    }\n  end,\n}',
    },
  ];
  const stWs = readWeapons(readBundles(strikeTeleFiles), strikeTeleFiles);
  if (stWs.length === 2) {
    const sImp = await importBundleWeapon(stWs[0], strikeTeleFiles);
    const tImp = await importBundleWeapon(stWs[1], strikeTeleFiles);
    check(
      'air strike keeps cursor fireType and single-weapon slot reads manifest default_position',
      sImp.project.fireType === 'cursor' && sImp.project.slot === 'grenade',
      `${sImp.project.fireType} | ${sImp.project.slot}`,
    );
    check(
      'teleport on_select = { cursor = true } sets fireType = cursor',
      tImp.project.fireType === 'cursor',
      String(tImp.project.fireType),
    );
  }

  // 6. Partial missile.trail & clusters.bit.homing stock names
  // 7. Unreferenced sprites = { "sprites/x/trail.png" } does not become packArt.missile_trail
  // 8. rec.<path> = <literal> merges into recordExtra
  const extraFiles: ModFile[] = [
    {
      path: 'ex/mod.toml',
      text: 'id = "t.ex"\nname = "Ex"\nversion = "0.1.0"\n\n[[components]]\nid = "t.ex.item"\ntype = "weapon"\nname = "Ex"\nentry = "weapons/ex.lua"\n',
    },
    {
      path: 'ex/weapons/ex.lua',
      text: `return {
  install = function(ctx)
    local rec = {
      name = "Ex",
      copy_from = "stock.grenade",
      sprites = { "sprites/ex/trail.png" },
      missile = {
        trail = { power = 7 },
      },
      clusters = {
        bit = {
          action = "homing",
          homing = { kind = "lock", sprite = "missile", trail = { sprite = "smklt25" } },
        },
      },
    }
    rec.missile = rec.missile or {}
    rec.missile.extra_tag = "ok"
    wa.weapons.replace(rec)
  end,
}`,
    },
    { path: 'ex/sprites/ex/trail.png', text: '', bytes: pngBytes },
  ];
  const exW = readWeapons(readBundles(extraFiles), extraFiles)[0];
  if (exW) {
    const imp = await importBundleWeapon(exW, extraFiles);
    check(
      'partial missile.trail without sprite does not force enabled = false',
      imp.project.recordOverrides?.['missile.trail.enabled'] === true &&
        imp.project.recordOverrides?.['missile.trail.power'] === 7,
      String(imp.project.recordOverrides?.['missile.trail.enabled']),
    );
    check(
      'clusters.bit.homing resolves stock sprite names missile and smklt25 to numeric ids',
      imp.project.body?.clustlet.homing_sprite === 48 &&
        imp.project.body?.clustlet.homing_trail_sprite === 609,
      JSON.stringify({
        hs: imp.project.body?.clustlet.homing_sprite,
        hts: imp.project.body?.clustlet.homing_trail_sprite,
      }),
    );
    check(
      'unreferenced sprites/ex/trail.png stem is not promoted to packArt.missile_trail',
      imp.project.packArt?.missile_trail === undefined,
      String(imp.project.packArt?.missile_trail),
    );
    check(
      'post-literal rec.missile.extra_tag = "ok" round-trips through recordExtra',
      (imp.project.recordExtra?.missile as Record<string, unknown> | undefined)?.extra_tag === 'ok',
      JSON.stringify(imp.project.recordExtra),
    );
  }

  // 9. modToml handles trailing comments, escaped quotes, and typed arrays
  const parsedToml = parseToml(`
id = "t.toml" # package id
nums = [1, 2, "three"] # mixed array
quoted = ["a\\"b,c", "d"] # escaped quote with comma
`);
  check(
    'modToml strips inline comments, preserves escapes in arrays, and types array elements',
    parsedToml.values.id === 't.toml' &&
      Array.isArray(parsedToml.values.nums) &&
      parsedToml.values.nums[0] === 1 &&
      parsedToml.values.nums[2] === 'three' &&
      Array.isArray(parsedToml.values.quoted) &&
      parsedToml.values.quoted.length === 2 &&
      parsedToml.values.quoted[0] === 'a"b,c',
    JSON.stringify(parsedToml.values),
  );
}

// ---- hold_as: a thrown builder weapon keeps its held pose ----------------
// WF 33 is a Cluster Bomb whose record sprite the builder zeroes; the claim
// lends the stock pose back, and an import must carry it so a re-export does.
{
  const name = 'WF 33 Builder Bit Homing';
  const p = project(name);
  check('WF 33 imports its hold_as', p?.holdAs === 'stock.cluster_bomb', String(p?.holdAs));
  const lua = p ? generateLuaCode(fullProject(p, name)) : '';
  check(
    'and writes it back once',
    (lua.match(/\bhold_as = "stock\.cluster_bomb"/g) ?? []).length === 1,
    String((lua.match(/\bhold_as = /g) ?? []).length),
  );
  const bazooka = project('WF 01 Builder Track');
  check('a builder weapon on a launcher has none', !!bazooka && bazooka.holdAs === undefined, String(bazooka?.holdAs));
}

// ---- WF 61..66: Airstrike Takeover & Fire Sequential round-trip -----------
{
  const p61 = project('WF 61 Airstrike Takeover');
  check(
    'WF 61: imports airstrike takeover, projectile donor, builder, and explosion FX',
    !!p61?.airstrike?.enabled &&
      p61.airstrike.direction === 'arrows' &&
      p61.airstrike.payload.projectileDonor === 'bazooka' &&
      p61.missileSprite.enabled &&
      p61.explosionEffect.enabled &&
      (notesByName.get('WF 61 Airstrike Takeover') ?? []).every((n) => !n.includes('not carried')),
    JSON.stringify(notesByName.get('WF 61 Airstrike Takeover')),
  );
  const p62 = project('WF 62 Airstrike Crash Dive');
  check(
    'WF 62: imports crash_dive, custom plane strip, crashOnTerrain, and custom blast',
    !!p62?.airstrike?.enabled &&
      p62.airstrike.speed.altitudeMode === 'crash_dive' &&
      p62.airstrike.plane.crashOnTerrain === true &&
      p62.airstrike.plane.boomMode === 'custom' &&
      p62.airstrike.plane.boomHitKind === 'fire' &&
      !!p62.airstrike.plane.sheet?.file,
    JSON.stringify(p62?.airstrike?.plane),
  );
  const p63 = project('WF 63 Airstrike Strafe');
  check(
    'WF 63: imports strafe mode, multiplicative damping/growth, trail, and casing sheet',
    !!p63?.airstrike?.enabled &&
      p63.airstrike.release.mode === 'strafe' &&
      p63.airstrike.strafe.trailEnabled === true &&
      p63.airstrike.strafe.casingEnabled === true &&
      !!p63.airstrike.strafe.casingSheet?.file,
    JSON.stringify(p63?.airstrike?.strafe),
  );
  const p64 = project('WF 64 Airstrike Direct Drop');
  check(
    'WF 64: imports payload-only mine drop with direction=none',
    !!p64?.airstrike?.enabled &&
      p64.airstrike.direction === 'none' &&
      p64.airstrike.entry.mode === 'payload' &&
      p64.airstrike.payload.kind === 'mine',
    JSON.stringify(p64?.airstrike?.entry),
  );
  const p74 = project('WF 74 Airstrike Cluster Bits');
  check(
    'WF 74: imports a nested cluster projectile, burst release, and all three trail roles',
    !!p74?.airstrike?.enabled &&
      p74.airstrike.payload.projectileDonor === 'cluster_bomb' &&
      p74.airstrike.release.pattern === 'burst' &&
      p74.airstrike.release.burstSize === 3 &&
      p74.body?.clustlet.count === 4 &&
      p74.missileSprite?.trail?.enabled === true &&
      p74.bitFlight?.trail?.enabled === true &&
      p74.behaviorArt?.homing_bit?.trail?.enabled === true,
    JSON.stringify({
      donor: p74?.airstrike?.payload.projectileDonor,
      pattern: p74?.airstrike?.release.pattern,
      burst: p74?.airstrike?.release.burstSize,
      count: p74?.body?.clustlet.count,
      main: p74?.missileSprite?.trail?.enabled,
      bit: p74?.bitFlight?.trail?.enabled,
      homingBit: p74?.behaviorArt?.homing_bit?.trail?.enabled,
    }),
  );
  const p75 = project('WF 75 Airstrike Above Carpet');
  check(
    'WF 75: imports above entry, carpet window, and a stock articulated plane part',
    !!p75?.airstrike?.enabled &&
      p75.airstrike.entry.mode === 'above' &&
      p75.airstrike.release.pattern === 'carpet' &&
      p75.airstrike.release.window === 120 &&
      p75.airstrike.speed.altitudeMode === 'dive' &&
      p75.airstrike.plane.asObject === true &&
      p75.airstrike.plane.parts?.[0]?.stockSprite === 'airjetb',
    JSON.stringify({
      entry: p75?.airstrike?.entry.mode,
      pattern: p75?.airstrike?.release.pattern,
      window: p75?.airstrike?.release.window,
      plane: p75?.airstrike?.plane.asObject,
      part: p75?.airstrike?.plane.parts?.[0]?.stockSprite,
    }),
  );
  const p76 = project('WF 76 Airstrike Crate Chute');
  check(
    'WF 76: imports crate payload, chute drop, contents, offsets, and default side',
    !!p76?.airstrike?.enabled &&
      p76.airstrike.payload.kind === 'crate' &&
      p76.airstrike.payload.crate.drop === 'chute' &&
      p76.airstrike.payload.crate.contents === 'stock.banana' &&
      p76.airstrike.release.pattern === 'offsets' &&
      p76.airstrike.release.offsets?.[2] === 48 &&
      p76.airstrike.defaultDir === -1 &&
      p76.airstrike.zeroVxUsesFacing === true,
    JSON.stringify({
      kind: p76?.airstrike?.payload.kind,
      drop: p76?.airstrike?.payload.crate.drop,
      contents: p76?.airstrike?.payload.crate.contents,
      pattern: p76?.airstrike?.release.pattern,
      offsets: p76?.airstrike?.release.offsets,
      dir: p76?.airstrike?.defaultDir,
      zeroVx: p76?.airstrike?.zeroVxUsesFacing,
    }),
  );
  const p25 = project('WF 25 Builder State');
  const p33 = project('WF 33 Builder Bit Homing');
  const p26 = project('WF 26 Builder Dig');
  const p35 = project('WF 35 Roam Own Sheet');
  check(
    'state roles keep their own trail through import: homing, homing_bit, dig, roam',
    p25?.behaviorArt?.homing?.trail?.enabled === true &&
      p33?.behaviorArt?.homing_bit?.trail?.enabled === true &&
      p26?.behaviorArt?.dig?.trail?.enabled === true &&
      p35?.behaviorArt?.roam?.trail?.enabled === true,
    JSON.stringify({
      homing: p25?.behaviorArt?.homing?.trail?.enabled,
      homingBit: p33?.behaviorArt?.homing_bit?.trail?.enabled,
      dig: p26?.behaviorArt?.dig?.trail?.enabled,
      roam: p35?.behaviorArt?.roam?.trail?.enabled,
    }),
  );
  const p61trail = project('WF 61 Airstrike Takeover');
  check(
    'WF 61: imports the takeover bomb trail from the nested projectile table',
    p61trail?.missileSprite?.trail?.enabled === true && p61trail.missileSprite.trail.lifeFrames === 22,
    JSON.stringify(p61trail?.missileSprite?.trail),
  );
  const p65 = project('WF 65 Native Gun Burst');
  check(
    'WF 65: imports native firing engine, burstSize, spreadDeg, and homing',
    !!p65?.fireSequence?.enabled &&
      p65.fireSequence.engine === 'native' &&
      p65.fireSequence.count === 5 &&
      p65.fireSequence.burstSize === 2 &&
      p65.fireSequence.spreadDeg === 6 &&
      !!p65.fireSequence.homing?.enabled,
    JSON.stringify(p65?.fireSequence),
  );
  const p66 = project('WF 66 Timed Sequencer');
  check(
    'WF 66: imports timed firing engine, custom intervals, scaleByPower, and aim fuse',
    !!p66?.fireSequence?.enabled &&
      p66.fireSequence.engine === 'timed' &&
      p66.fireSequence.customIntervalsMs === '120, 40, 80, 120' &&
      p66.fireSequence.scaleByPower === true &&
      p66.fireSequence.explodeOnSpace === true &&
      p66.fireSequence.fuseMode === 'aim' &&
      p66.fireSequence.liveAim === false,
    JSON.stringify(p66?.fireSequence),
  );
}

// ---- API 5 only ----------------------------------------------------------
// WormBench 1.0 refuses a manifest below API 5, and the editor matches it
// rather than reading API 4 verbs and exporting a weapon that misbehaves.
{
  const samplePng = files.find((f) => f.path.endsWith('.png') && f.bytes)?.bytes ?? new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const legacyFiles: ModFile[] = [
    {
      path: 'mod.toml',
      text: [
        'id = "legacy.bomber"',
        'name = "Legacy Bomber"',
        'version = "0.1.0"',
        'api_version = 4',
        'format_version = 2',
        '',
        '[[components]]',
        'id = "legacy.bomber"',
        'type = "weapon"',
        'name = "Legacy Bomber"',
        'entry = "weapons/legacy.lua"',
      ].join('\n'),
    },
    {
      path: 'weapons/legacy.lua',
      text: 'return { copy_from = "stock.grenade" }\n',
    },
  ];
  const legacyWeapon = readWeapons(readBundles(legacyFiles), legacyFiles)[0];
  let refusal = '';
  try {
    await importBundleWeapon(legacyWeapon, legacyFiles);
  } catch (err) {
    refusal = (err as Error).message;
  }
  check(
    'an API 4 bundle is refused with the API 5 rule',
    refusal.includes('API 4') && refusal.includes('api_version = 5'),
    refusal,
  );

  const api5Files: ModFile[] = [
    {
      path: 'mod.toml',
      text: [
        'id = "modern.bomber"',
        'name = "Modern Bomber"',
        'version = "0.1.0"',
        'author = "Tester"',
        'api_version = 5',
        'format_version = 2',
        '',
        '[[components]]',
        'id = "modern.bomber"',
        'type = "weapon"',
        'name = "Modern Bomber"',
        'entry = "weapons/modern.lua"',
      ].join('\n'),
    },
    {
      path: 'weapons/modern.lua',
      text: [
        'return {',
        '  install = function(ctx)',
        '    local function spawn_api5()',
        '      wa.actors.spawn({',
        '        sprite = false, x = 0, y = 0,',
        '        gravity = 0,',
        '        body = { shape = "circle", mask = 1 },',
        '        on = { contact = function() end },',
        '      })',
        '    end',
        '    wa.weapons.replace{',
        '      name = "Modern Bomber",',
        '      copy_from = "stock.cluster_bomb",',
        '      cluster_sprite = "sprites/modern/bit.png",',
        '      cluster_homing_sprite = "sprites/modern/homing.png",',
        '      on_contact = function(ev) end,',
        '      on_explode = function(ev) spawn_api5() end,',
        '    }',
        '  end,',
        '}',
      ].join('\n'),
    },
    { path: 'sprites/modern/bit.png', text: '', bytes: samplePng },
    { path: 'sprites/modern/homing.png', text: '', bytes: samplePng },
  ];
  const api5Weapons = readWeapons(readBundles(api5Files), api5Files);
  const api5Import = await importBundleWeapon(api5Weapons[0], api5Files);
  const api5Lua = generateLuaCode(fullProject(api5Import.project as WeaponProject, 'Modern Bomber'));
  check(
    'API 5 bundle preserves on = { contact = ... }',
    api5Lua.includes('on = { contact = function() end }') &&
      api5Lua.includes('on_contact = function(ev)'),
    api5Lua,
  );

  // Fire decay_mode: WF 19 imports the API 5 value.
  const wf19 = project('WF 19 Fire Burst');
  near('WF 19: fire burst imports API 5 decay_mode "instant"', wf19?.fireConfig?.decay_mode, 'instant');

  // Beam weapons (WF 67 .. WF 71)
  const wf67 = project('WF 67 Beam Instant');
  near('WF 67: beam instant fireType is beam', wf67?.fireType, 'beam');
  near('WF 67: beam enabled and range', wf67?.beam?.enabled && wf67?.beam?.range, 520);
  near('WF 67: hurtMode is corridor', wf67?.beam?.hurtMode, 'corridor');
  hasFile('WF 67: launch sound WAV recovered', wf67?.beam?.launchSound?.file);

  const wf68 = project('WF 68 Beam Plasma Cone');
  near('WF 68: cone hurtMode + live_aim + follow_worm', wf68?.beam?.hurtMode, 'cone');
  near('WF 68: followAim preserved as true', wf68?.beam?.followAim, true);
  near('WF 68: growFrames / dissolve fade / non-interrupt', wf68?.beam?.fadeMode, 'dissolve');
  near('WF 68: interact = false preserved', wf68?.beam?.interact, false);
  near('WF 68: burnPush & final push recovered', `${wf68?.beam?.burnPush}/${wf68?.beam?.push}`, '0.9/5');
  near('WF 68: impact fireSpawn recovered', `${wf68?.beam?.fire?.enabled}/${wf68?.beam?.fire?.mode}/${wf68?.beam?.fire?.count}`, 'true/impact/5');

  const wf69 = project('WF 69 Beam Taze Bolt');
  near('WF 69: jagged electric bolt kind + electricTaze', wf69?.beam?.kind, 'taze');
  near('WF 69: electricTaze recovered', wf69?.beam?.electricTaze, true);
  near('WF 69: electricTazeMines recovered', wf69?.electricTazeMines, true);
  near('WF 69: branches = 5', wf69?.beam?.branches, 5);
  near('WF 69: hurtMode = first', wf69?.beam?.hurtMode, 'first');
  check('WF 69: Lua uses on_before_hit and taze_mine for taze', luaOf('WF 69 Beam Taze Bolt').includes('on_before_hit = function(o)') && luaOf('WF 69 Beam Taze Bolt').includes('taze_mine.taze'));
  hasFile('WF 69: impact sound WAV recovered', wf69?.beam?.impactSound?.file);

  const wf70 = project('WF 70 Beam Charge 3-Pose');
  near('WF 70: arc look = trail, fadeMode = retract', `${wf70?.beam?.path}/${wf70?.beam?.look}/${wf70?.beam?.fadeMode}`, 'arc/trail/retract');
  near('WF 70: bufferFrames = 15', wf70?.beam?.bufferFrames, 15);
  near('WF 70: hold frames = 8 and bufferFrames = 8', `${wf70?.hold?.frames}/${wf70?.hold?.bufferFrames}`, '8/8');
  hasFile('WF 70: hold sheet file recovered', wf70?.hold);
  hasFile('WF 70: buffer sheet file recovered', wf70?.hold?.bufferFile ? { file: wf70.hold.bufferFile } : undefined);
  hasFile('WF 70: flash sheet file recovered', wf70?.hold?.flashFile ? { file: wf70.hold.flashFile } : undefined);
  hasFile('WF 70: charge sound WAV recovered', wf70?.beam?.chargeSound?.file);

  const wf71 = project('WF 71 Beam Gatling Spinup');
  near('WF 71: fireType is beam with timed sequencer', `${wf71?.fireType}/${wf71?.fireSequence?.enabled}/${wf71?.fireSequence?.engine}`, 'beam/true/timed');
  near('WF 71: count = 5, burstSize = 3, spreadDeg = 12', `${wf71?.fireSequence?.count}/${wf71?.fireSequence?.burstSize}/${wf71?.fireSequence?.spreadDeg}`, '5/3/12');
  near('WF 71: bufferFrames synced from firstDelayMs', wf71?.beam?.bufferFrames, 14);
  check(
    'WF 71: SEQ.on_buffer uses wa.sound.play and never wa.audio',
    luaOf('WF 71 Beam Gatling Spinup').includes('wa.sound.play(w,') &&
      !luaOf('WF 71 Beam Gatling Spinup').includes('wa.audio'),
  );
  hasFile('WF 71: charge sound WAV recovered', wf71?.beam?.chargeSound?.file);
  hasFile('WF 71: 3-pose buffer sheet recovered', wf71?.hold?.bufferFile ? { file: wf71.hold.bufferFile } : undefined);

  const wf72 = project('WF 72 Glow-Only Mine & Emitter');
  near('WF 72: glow-only shape and centerGlow', `${wf72?.explosionEffect.shape}/${wf72?.explosionEffect.centerGlow?.shape}`, 'none/spin_star');
  near('WF 72: rainbow and electricTazeMines', `${wf72?.explosionEffect.rainbow}/${wf72?.electricTazeMines}`, 'true/true');
  near('WF 72: mine fireSpawn recovered', `${wf72?.explosionEffect.fireSpawn?.enabled}/${wf72?.explosionEffect.fireSpawn?.count}`, 'true/4');
  near('WF 72: placed-mine emitter anchor recovered', `${wf72?.emitter?.enabled}/${wf72?.emitter?.anchor}/${wf72?.emitter?.ring?.shape}`, 'true/round/star');
  near('WF 72: placed-mine ribbonTrail recovered', `${wf72?.ribbonTrail?.enabled}/${wf72?.ribbonTrail?.max}/${wf72?.ribbonTrail?.rainbow}`, 'true/10/true');

  const wf73 = project('WF 73 Poison Cloud');
  near('WF 73: poison cloud recovered', `${wf73?.explosionEffect.mode}/${wf73?.explosionEffect.poisonPower}/${wf73?.explosionEffect.damage}`, 'blast/5/0');
  near('WF 73: poison cloud radius and colour', `${wf73?.explosionEffect.radius}/${wf73?.explosionEffect.color}`, '96/#7ed957');

  const wf57trail = project('WF 57 Custom Brush Trail');
  const mainTrail = wf57trail?.missileSprite?.trail;
  near(
    'WF 57 trail: main brushes are on with their lifetime and tint',
    `${mainTrail?.enabled}/${mainTrail?.power}/${mainTrail?.lifeFrames}/${mainTrail?.color}/${mainTrail?.colorEnd}` ,
    'true/35/30/#ffcc66/#ff3300',
  );
  near(
    'WF 57 trail: layer, blend and native suppression round-trip',
    `${mainTrail?.depth}/${mainTrail?.blend}/${mainTrail?.hideNativeTrail}`,
    'FRONT/add/true',
  );
  near('WF 57 trail: sheet cell and frame count round-trip', `${mainTrail?.cellW}/${mainTrail?.cellH}/${mainTrail?.frames}`, '16/16/1');
  hasFile('WF 57 trail: main sheet file recovered', mainTrail ? { sheetFile: mainTrail.sheetFile } : undefined);
  const bitTrail = wf57trail?.bitFlight?.trail;
  near(
    'WF 57 trail: the bit role keeps its own brush (not the main one)',
    `${bitTrail?.enabled}/${bitTrail?.power}/${bitTrail?.color}/${bitTrail?.sheetFile === mainTrail?.sheetFile}`,
    'true/45/#66ccff/false',
  );
  hasFile('WF 57 trail: bit sheet file recovered', bitTrail ? { sheetFile: bitTrail.sheetFile } : undefined);

  // ---- grounded roam builder round-trip (Bug 3 regression) ----------------
  const wf28Base = project('WF 28 Roam Builder')!;
  const groundedExport: WeaponProject = {
    ...wf28Base,
    id: 'wfws.grounded_roam',
    name: 'Grounded Collector',
    roamConfig: {
      ...wf28Base.roamConfig,
      flight_1: 0,
      flight_2: 0,
      grounded: true,
    },
  };
  const groundedLua = generateLuaCode(groundedExport);
  const groundedToml = generateModToml(groundedExport);
  check(
    'grounded roam export emits flight_1/2 = 0 and omits 699 and roam table',
    groundedLua.includes('flight_1 = 0,') &&
      groundedLua.includes('flight_2 = 0,') &&
      !groundedLua.includes('699') &&
      !/^\s+roam = (true|\{ walk)/m.test(groundedLua),
  );
  const groundedFiles: ModFile[] = [
    { path: 'mod.toml', text: groundedToml },
    { path: 'weapons/grounded_roam.lua', text: groundedLua },
    {
      path: 'sprites/grounded_roam/missile.png',
      text: '',
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    },
  ];
  const groundedImport = await importBundleWeapon(
    readWeapons(readBundles(groundedFiles), groundedFiles)[0],
    groundedFiles,
  );
  const groundedReExport = generateLuaCode(groundedImport.project as WeaponProject);
  check(
    'grounded roam re-import keeps grounded=true, flight_1/2=0, and never gains 699',
    groundedImport.project.action === 'roam' &&
      groundedImport.project.roamConfig?.grounded === true &&
      groundedImport.project.roamConfig?.flight_1 === 0 &&
      groundedImport.project.roamConfig?.flight_2 === 0 &&
      groundedReExport.includes('flight_1 = 0,') &&
      groundedReExport.includes('flight_2 = 0,') &&
      !groundedReExport.includes('699'),
    JSON.stringify({
      grounded: groundedImport.project.roamConfig?.grounded,
      f1: groundedImport.project.roamConfig?.flight_1,
      f2: groundedImport.project.roamConfig?.flight_2,
    }),
  );

  // ---- custom trail startFrame round-trip ---------------------------------
  const trailStartProject: WeaponProject = {
    ...wf57trail!,
    id: 'wfws.trail_start',
    name: 'Trail Start Frame',
    missileSprite: {
      ...wf57trail!.missileSprite,
      trail: {
        ...DEFAULT_FLIGHT_TRAIL,
        ...wf57trail!.missileSprite.trail,
        enabled: true,
        frames: 8,
        startFrame: 1,
      },
    },
  };
  const trailStartLua = generateLuaCode(trailStartProject);
  const trailStartToml = generateModToml(trailStartProject);
  check(
    'flight trail with startFrame = 1 emits start_frame = 1 (while 0 omits it)',
    trailStartLua.includes('start_frame = 1,') && !luaOf('WF 57 Custom Brush Trail').includes('start_frame ='),
  );
  const trailStartFiles: ModFile[] = [
    { path: 'mod.toml', text: trailStartToml },
    { path: 'weapons/trail_start.lua', text: trailStartLua },
  ];
  const trailStartImport = await importBundleWeapon(
    readWeapons(readBundles(trailStartFiles), trailStartFiles)[0],
    trailStartFiles,
  );
  near('flight trail start_frame = 1 round-trips', trailStartImport.project.missileSprite?.trail?.startFrame, 1);
  near('flight trail default start_frame omits and imports 0', wf57trail?.missileSprite?.trail?.startFrame, 0);

  // ---- muzzle flash round-trips (particles & explosion burst) --------------
  const muzzleSparkProject: WeaponProject = {
    ...wf57trail!,
    id: 'wfws.muzzle_spark_rt',
    name: 'Muzzle Spark RT',
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      trigger: 'space',
      art: 'spark',
      cellW: 60,
      cellH: 60,
      frames: 10,
      startFrame: 2,
      playMode: 'loop',
      fps: 24,
      forward: 21,
      side: -3,
      lift: 4,
      count: 14,
      spreadDeg: 42,
      angleOffsetDeg: 10,
      speed: 195,
      color: '#38bdf8',
      colorEnd: '#a855f7',
      depth: 'EFFECTS',
    },
  };
  const muzzleSparkFiles: ModFile[] = [
    { path: 'mod.toml', text: generateModToml(muzzleSparkProject) },
    { path: 'weapons/muzzle_spark_rt.lua', text: generateLuaCode(muzzleSparkProject) },
  ];
  const muzzleSparkImp = await importBundleWeapon(
    readWeapons(readBundles(muzzleSparkFiles), muzzleSparkFiles)[0],
    muzzleSparkFiles,
  );
  const msf = muzzleSparkImp.project.muzzleFlash;
  check(
    'muzzle spark round-trips fields cleanly without carriedLua leakage',
    msf?.enabled === true &&
      msf.mode === 'particles' &&
      msf.trigger === 'space' &&
      msf.art === 'spark' &&
      msf.frames === 10 &&
      msf.startFrame === 2 &&
      msf.playMode === 'loop' &&
      msf.fps === 24 &&
      msf.forward === 21 &&
      msf.side === -3 &&
      msf.lift === 4 &&
      msf.count === 14 &&
      msf.angleOffsetDeg === 10 &&
      msf.depth === 'EFFECTS' &&
      (muzzleSparkImp.project.carriedLua?.hooks?.length ?? 0) === 0,
    JSON.stringify(msf),
  );

  const muzzleBoomProject: WeaponProject = {
    ...wf57trail!,
    id: 'wfws.muzzle_boom_rt',
    name: 'Muzzle Boom RT',
    explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: false },
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'explosion',
      trigger: 'fire',
      forward: 16,
      side: 1,
      lift: -2,
      burst: {
        ...DEFAULT_MUZZLE_FLASH.burst,
        radius: 15,
        thickness: 7,
        shape: 'star',
        starPoints: 6,
        smoke: true,
        color: '#38bdf8',
        depth: 'EFFECTS',
      },
    },
  };
  const muzzleBoomFiles: ModFile[] = [
    { path: 'mod.toml', text: generateModToml(muzzleBoomProject) },
    { path: 'weapons/muzzle_boom_rt.lua', text: generateLuaCode(muzzleBoomProject) },
  ];
  const muzzleBoomImp = await importBundleWeapon(
    readWeapons(readBundles(muzzleBoomFiles), muzzleBoomFiles)[0],
    muzzleBoomFiles,
  );
  const mbf = muzzleBoomImp.project.muzzleFlash;
  check(
    'muzzle explosion burst round-trips without polluting explosionEffect',
    mbf?.enabled === true &&
      mbf.mode === 'explosion' &&
      mbf.trigger === 'fire' &&
      mbf.forward === 16 &&
      mbf.burst.radius === 15 &&
      mbf.burst.thickness === 7 &&
      mbf.burst.shape === 'star' &&
      mbf.burst.starPoints === 6 &&
      mbf.burst.smoke === true &&
      mbf.burst.depth === 'EFFECTS' &&
      !muzzleBoomImp.project.explosionEffect?.enabled,
    JSON.stringify({ mbf, exp: muzzleBoomImp.project.explosionEffect }),
  );

  const auraRtProject: WeaponProject = {
    ...wf57trail!,
    id: 'wfws.aura_rt',
    name: 'Contact Aura RT',
    contactAura: {
      ...DEFAULT_CONTACT_AURA,
      enabled: true,
      target: 'bit',
      radius: 18,
      damage: 4,
      push: 5.5,
      lift: 1.5,
      interval: 2,
      hitCooldown: 6,
      kind: 'taze',
      worms: true,
      mines: false,
      crates: true,
      oil: false,
      actors: true,
      spareShooter: false,
      onlyWhenMoving: true,
    },
  };
  const auraToml = generateModToml(auraRtProject);
  const auraFiles: ModFile[] = [
    { path: 'mod.toml', text: auraToml },
    { path: 'weapons/aura_rt.lua', text: generateLuaCode(auraRtProject) },
  ];
  const auraImp = await importBundleWeapon(
    readWeapons(readBundles(auraFiles), auraFiles)[0],
    auraFiles,
  );
  const ca = auraImp.project.contactAura;
  const auraCarriedText = [
    ...(auraImp.project.carriedLua?.preamble ?? []).map((b) => b.text),
    ...(auraImp.project.carriedLua?.prologue ?? []).map((b) => b.text),
    ...(auraImp.project.carriedLua?.registrations ?? []).map((r) => r.text),
  ].join('\n');
  check(
    'contact aura round-trips fields, electric dependency, and leaves zero carriedLua leakage',
    ca?.enabled === true &&
      ca.target === 'bit' &&
      ca.radius === 18 &&
      ca.damage === 4 &&
      ca.push === 5.5 &&
      ca.lift === 1.5 &&
      ca.interval === 2 &&
      ca.hitCooldown === 6 &&
      ca.kind === 'taze' &&
      ca.worms === true &&
      ca.mines === false &&
      ca.crates === true &&
      ca.oil === false &&
      ca.actors === true &&
      ca.spareShooter === false &&
      ca.onlyWhenMoving === true &&
      auraToml.includes('wfws.sdk') &&
      auraToml.includes('px.electric') &&
      !auraCarriedText.includes('contact_aura'),
    JSON.stringify({ ca, auraCarriedText }),
  );

  // Extended Contact Aura + hideCrosshair + placed mine round-trip (blast + jagged beam + mine on_place).
  const mineAuraRtProject: WeaponProject = {
    ...fullProject(project('WF 85 Mine Aura & Beam') ?? wf57trail!, 'Mine Aura RT'),
    id: 'wfws.mine_aura_rt',
    hideCrosshair: true,
    contactAura: {
      ...DEFAULT_CONTACT_AURA,
      enabled: true,
      radius: 42,
      damage: 3,
      push: 1.5,
      hitCooldown: 20,
      explosion: {
        ...DEFAULT_CONTACT_AURA_EXPLOSION,
        enabled: true,
        mode: 'blast',
        at: 'target',
        damage: 18,
        radius: 38,
        pushPct: 110,
        terrainRadius: 12,
        skipDirectHit: true,
      },
      beam: {
        ...DEFAULT_CONTACT_AURA_BEAM,
        enabled: true,
        artStyle: 'plasma',
        path: 'jagged',
        points: 10,
        noise: 12,
        growFrames: 2,
        holdFrames: 4,
        fadeFrames: 8,
        color: '#38bdf8',
      },
    },
  };
  const mineAuraFiles: ModFile[] = [
    { path: 'mod.toml', text: generateModToml(mineAuraRtProject) },
    { path: 'weapons/mine_aura_rt.lua', text: generateLuaCode(mineAuraRtProject) },
  ];
  const mineAuraImp = await importBundleWeapon(
    readWeapons(readBundles(mineAuraFiles), mineAuraFiles)[0],
    mineAuraFiles,
  );
  const maExp = mineAuraImp.project.contactAura?.explosion;
  const maBeam = mineAuraImp.project.contactAura?.beam;
  const maCarriedHooks = (mineAuraImp.project.carriedLua?.hooks ?? []).map((h) => h.key);
  check(
    'placed mine contact aura + explosion + beam + hideCrosshair round-trip without leaking on_place',
    mineAuraImp.project.hideCrosshair === true &&
      maExp?.enabled === true &&
      maExp.mode === 'blast' &&
      maExp.radius === 38 &&
      maExp.terrainRadius === 12 &&
      maExp.skipDirectHit === true &&
      maBeam?.enabled === true &&
      maBeam.artStyle === 'plasma' &&
      maBeam.path === 'jagged' &&
      maBeam.points === 10 &&
      maBeam.noise === 12 &&
      maBeam.growFrames === 2 &&
      !maCarriedHooks.includes('on_place'),
    JSON.stringify({ hideCrosshair: mineAuraImp.project.hideCrosshair, maExp, maBeam, maCarriedHooks }),
  );

  // Owner Ride (ride + teleport) & Custom Explosion excludeOwner round-trip without leaking RIDE callbacks.
  const rodeoImported = project('WF 90 Rodeo Sheep');
  const teleImported = project('WF 91 Tele Arrow');
  const dismountImported = project('WF 92 Ride Dismount');
  const rodeoCarried = rodeoImported?.carriedLua?.hooks?.map((h) => h.key) ?? [];
  const rodeoSnippet = rodeoImported?.customLuaSnippet ?? '';
  check(
    'WF 90 Rodeo Sheep round-trips ownerRide ride mode + excludeOwner without leaking RIDE callbacks',
    rodeoImported !== undefined &&
      rodeoImported.ownerRide?.enabled === true &&
      rodeoImported.ownerRide.mode === 'ride' &&
      rodeoImported.ownerRide.visible === true &&
      rodeoImported.ownerRide.offsetY === -2 &&
      rodeoImported.ownerRide.dismountOnSpace === false &&
      rodeoImported.explosionEffect.enabled === true &&
      rodeoImported.explosionEffect.mode === 'blast' &&
      rodeoImported.explosionEffect.excludeOwner === true &&
      !rodeoCarried.includes('on_explode') &&
      !rodeoSnippet.includes('RIDE'),
    JSON.stringify({ ownerRide: rodeoImported?.ownerRide, ex: rodeoImported?.explosionEffect, rodeoCarried, rodeoSnippet }),
  );
  const dismountCarried = dismountImported?.carriedLua?.hooks?.map((h) => h.key) ?? [];
  check(
    'WF 92 Ride Dismount round-trips dismountOnSpace + inheritVelocity=false + excludeOwner cleanly',
    dismountImported !== undefined &&
      dismountImported.ownerRide?.enabled === true &&
      dismountImported.ownerRide.mode === 'ride' &&
      dismountImported.ownerRide.dismountOnSpace === true &&
      dismountImported.ownerRide.inheritVelocity === false &&
      dismountImported.explosionEffect.excludeOwner === true &&
      !dismountCarried.includes('on_explode'),
    JSON.stringify({ ownerRide: dismountImported?.ownerRide, ex: dismountImported?.explosionEffect, dismountCarried }),
  );
  const teleCarried = teleImported?.carriedLua?.hooks?.map((h) => h.key) ?? [];
  check(
    'WF 91 Tele Arrow round-trips ownerRide teleport mode + excludeOwner cleanly',
    teleImported !== undefined &&
      teleImported.ownerRide?.enabled === true &&
      teleImported.ownerRide.mode === 'teleport' &&
      teleImported.ownerRide.offsetY === -4 &&
      teleImported.explosionEffect.excludeOwner === true &&
      !teleCarried.includes('on_explode'),
    JSON.stringify({ ownerRide: teleImported?.ownerRide, ex: teleImported?.explosionEffect, teleCarried }),
  );

  const rideHiddenRtProject: WeaponProject = {
    ...fullProject(wf57trail!, 'Owner Ride Hidden RT'),
    id: 'wfws.owner_ride_hidden_rt',
    ownerRide: {
      ...DEFAULT_OWNER_RIDE,
      enabled: true,
      mode: 'ride',
      visible: false,
      offsetX: 5,
      offsetY: -3,
      dismountOnSpace: true,
      inheritVelocity: true,
      terrainGuard: false,
    },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'blast',
      excludeOwner: true,
      push: 40,
      damage: 30,
    },
  };
  const rideHiddenFiles: ModFile[] = [
    { path: 'mod.toml', text: generateModToml(rideHiddenRtProject) },
    { path: 'weapons/owner_ride_hidden_rt.lua', text: generateLuaCode(rideHiddenRtProject) },
  ];
  const rideHiddenImp = await importBundleWeapon(
    readWeapons(readBundles(rideHiddenFiles), rideHiddenFiles)[0],
    rideHiddenFiles,
  );
  check(
    'ownerRide hidden + offsets + inheritVelocity + terrainGuard=false + excludeOwner round-trip verbatim',
    rideHiddenImp.project.ownerRide?.enabled === true &&
      rideHiddenImp.project.ownerRide.mode === 'ride' &&
      rideHiddenImp.project.ownerRide.visible === false &&
      rideHiddenImp.project.ownerRide.offsetX === 5 &&
      rideHiddenImp.project.ownerRide.offsetY === -3 &&
      rideHiddenImp.project.ownerRide.dismountOnSpace === true &&
      rideHiddenImp.project.ownerRide.inheritVelocity === true &&
      rideHiddenImp.project.ownerRide.terrainGuard === false &&
      rideHiddenImp.project.explosionEffect?.excludeOwner === true &&
      (rideHiddenImp.project.carriedLua?.hooks?.length ?? 0) === 0,
    JSON.stringify({
      ownerRide: rideHiddenImp.project.ownerRide,
      excludeOwner: rideHiddenImp.project.explosionEffect?.excludeOwner,
      carried: rideHiddenImp.project.carriedLua,
    }),
  );

  // stock.dynamite + hold art round-trips cleanly without inventing wormSprites or carriedLua from holds.PX_LEVEL.
  const dynHoldBase = fullProject(project('WF 86 Gas Canister') ?? wf57trail!, 'Dyn Hold RT');
  const dynHoldRtProject: WeaponProject = {
    ...dynHoldBase,
    id: 'wfws.dyn_hold_rt',
    slot: 'dynamite',
    based_on: 'dynamite',
    fireType: 'power',
    canister: undefined,
    wepFile: undefined,
    wepBaseline: undefined,
    hold: {
      ...dynHoldBase.hold,
      enabled: true,
      thrown: true,
    },
    wormSprites: { enabled: false, poses: {} },
  };
  const dynHoldLua = generateLuaCode(dynHoldRtProject);
  const dynHoldFiles: ModFile[] = [
    { path: 'mod.toml', text: generateModToml(dynHoldRtProject) },
    { path: 'weapons/dyn_hold_rt.lua', text: dynHoldLua },
  ];
  const dynHoldImp = await importBundleWeapon(
    readWeapons(readBundles(dynHoldFiles), dynHoldFiles)[0],
    dynHoldFiles,
  );
  check(
    'stock.dynamite + hold round-trips wdynlnk PX_LEVEL without inventing wormSprites or carriedLua',
    dynHoldLua.includes('wdynlnk = holds.PX_LEVEL.weaponlnk,') &&
      dynHoldLua.includes('weaponlnk = holds.PX_LEVEL.weaponlnk,') &&
      !dynHoldLua.includes('hold_as =') &&
      dynHoldImp.project.hold?.enabled === true &&
      !dynHoldImp.project.wormSprites?.enabled &&
      (dynHoldImp.project.carriedLua?.hooks?.length ?? 0) === 0,
    JSON.stringify({
      wormSprites: dynHoldImp.project.wormSprites,
      carried: dynHoldImp.project.carriedLua,
    }),
  );

  // Dig Land (WF 93 main + WF 94 cluster bits) round-trips cleanly without carriedLua leakage.
  const digMainImp = project('WF 93 Dig Land Tunnel');
  const digBitsImp = project('WF 94 Dig Land Clusters');
  check(
    'WF 93 Dig Land Tunnel round-trips digLand main config without carriedLua leakage',
    digMainImp !== undefined &&
      digMainImp.digLand?.enabled === true &&
      digMainImp.digLand.target === 'main' &&
      digMainImp.digLand.radius === 16 &&
      digMainImp.digLand.every === 1 &&
      digMainImp.digLand.delay === 2 &&
      (digMainImp.carriedLua?.hooks?.length ?? 0) === 0,
    JSON.stringify({ digLand: digMainImp?.digLand, carried: digMainImp?.carriedLua }),
  );
  check(
    'WF 94 Dig Land Clusters round-trips digLand bit config cleanly',
    digBitsImp !== undefined &&
      digBitsImp.digLand?.enabled === true &&
      digBitsImp.digLand.target === 'bit' &&
      digBitsImp.digLand.radius === 10 &&
      digBitsImp.digLand.every === 2 &&
      digBitsImp.digLand.delay === 0 &&
      (digBitsImp.carriedLua?.hooks?.length ?? 0) === 0,
    JSON.stringify({ digLand: digBitsImp?.digLand, carried: digBitsImp?.carriedLua }),
  );

  // Per-role flight swaps (all roles + inherit bit swap + offset + swap trail + dismountKey) round-trip cleanly.
  const swapBase = fullProject(wf57trail ?? project('WF 88')!, 'Multi Swap RT');
  const swapRtProject: WeaponProject = {
    ...swapBase,
    id: 'wfws.multi_swap_rt',
    action: 'roam',
    burst: 'clusters',
    body: {
      ...swapBase.body,
      clustlet: {
        ...swapBase.body.clustlet,
        bit_action: 'homing',
      },
    },
    recordOverrides: {
      ...swapBase.recordOverrides,
      'clusters.bit.action': 'homing',
    },
    missileSprite: {
      ...swapBase.missileSprite,
      enabled: true,
      mode: 'custom',
      swap: {
        enabled: true,
        trigger: 'shift',
        afterMs: 600,
        anim: 'track',
        frames: 2,
        fps: 15,
        animSpeed: 1,
        spinRate: 1,
        scale: 1.5,
        mirror: true,
        z: 6,
        offsetX: 4,
        offsetY: -2,
        trail: { ...DEFAULT_FLIGHT_TRAIL, enabled: true, frames: 3, power: 2 },
      },
    },
    bitFlight: {
      ...DEFAULT_ROLE_ART,
      mode: 'inherit',
      swap: {
        enabled: true,
        trigger: 'digit',
        afterMs: 600,
        anim: 'rotation',
        frames: 1,
        fps: 15,
        animSpeed: 1,
        spinRate: 1,
        scale: 1,
        mirror: true,
        z: 5,
      },
    },
    behaviorArt: {
      homing_bit: {
        ...DEFAULT_ROLE_ART,
        mode: 'builder',
        offsetX: -3,
        offsetY: 2,
        swap: {
          enabled: true,
          trigger: 'q',
          afterMs: 600,
          anim: 'none',
          frames: 1,
          fps: 15,
          animSpeed: 1,
          spinRate: 1,
          scale: 1,
          mirror: false,
          z: 5,
        },
      },
      roam: {
        ...DEFAULT_ROLE_ART,
        mode: 'builder',
        swap: {
          enabled: true,
          trigger: 'jump',
          afterMs: 600,
          anim: 'track',
          frames: 1,
          fps: 15,
          animSpeed: 1,
          spinRate: 1,
          scale: 1,
          mirror: true,
          z: 5,
        },
      },
    },
    ownerRide: {
      ...DEFAULT_OWNER_RIDE,
      enabled: true,
      mode: 'ride',
      dismountOnSpace: true,
      dismountKey: 'ctrl',
    },
  };
  const swapRtFiles: ModFile[] = [
    { path: 'mod.toml', text: generateModToml(swapRtProject) },
    { path: 'weapons/multi_swap_rt.lua', text: generateLuaCode(swapRtProject) },
  ];
  const swapRtImp = await importBundleWeapon(
    readWeapons(readBundles(swapRtFiles), swapRtFiles)[0],
    swapRtFiles,
  );
  check(
    'per-role swaps, key triggers, offset, swap trail, inherit bit swap, and dismountKey round-trip verbatim',
    swapRtImp.project.missileSprite?.swap?.trigger === 'shift' &&
      swapRtImp.project.missileSprite?.swap?.offsetX === 4 &&
      swapRtImp.project.missileSprite?.swap?.offsetY === -2 &&
      swapRtImp.project.missileSprite?.swap?.trail?.enabled === true &&
      swapRtImp.project.missileSprite?.swap?.trail?.frames === 3 &&
      swapRtImp.project.bitFlight?.mode === 'inherit' &&
      swapRtImp.project.bitFlight?.swap?.trigger === 'digit' &&
      swapRtImp.project.behaviorArt?.homing_bit?.offsetX === -3 &&
      swapRtImp.project.behaviorArt?.homing_bit?.offsetY === 2 &&
      swapRtImp.project.behaviorArt?.homing_bit?.swap?.trigger === 'q' &&
      swapRtImp.project.behaviorArt?.roam?.swap?.trigger === 'jump' &&
      swapRtImp.project.ownerRide?.dismountOnSpace === true &&
      swapRtImp.project.ownerRide?.dismountKey === 'ctrl' &&
      (swapRtImp.project.carriedLua?.hooks?.length ?? 0) === 0,
    JSON.stringify({
      mainSwap: swapRtImp.project.missileSprite?.swap,
      bitFlight: swapRtImp.project.bitFlight,
      homingBit: swapRtImp.project.behaviorArt?.homing_bit,
      roam: swapRtImp.project.behaviorArt?.roam,
      ownerRide: swapRtImp.project.ownerRide,
      carried: swapRtImp.project.carriedLua,
    }),
  );
}

// ---- parser edges found in the installed corpus ---------------------------
{
  // A bundle folder that holds a second copy of itself (an unpacked duplicate)
  // is one installed bundle, not two. A nested bundle with its own id is the
  // library a pack ships and stays readable.
  const dupFiles: ModFile[] = [
    { path: 'mod.toml', text: 'id = "t.dup"\napi_version = 5\n' },
    { path: 'dup/mod.toml', text: 'id = "t.dup"\napi_version = 5\n' },
    { path: 'dup/wf-lib/t.lib/mod.toml', text: 'id = "t.lib"\napi_version = 5\n' },
  ];
  const dupBundles = readBundles(dupFiles);
  check(
    'a nested copy of the same bundle is read once, and its library still reads',
    dupBundles.length === 2 &&
      dupBundles.filter((bundle) => bundle.id === 't.dup').length === 1 &&
      dupBundles.some((bundle) => bundle.id === 't.lib'),
    dupBundles.map((bundle) => `${bundle.id}@${bundle.dir || '.'}`).join(', '),
  );

  // A folder prefix names a set, so its expansion is sorted. The file listing
  // order is alphabetical in a source tree and manifest order in an export;
  // without sorting the claim and `[sprites]` tables rotate on every pass.
  const folderFiles: ModFile[] = [
    {
      path: 'folder/mod.toml',
      text: [
        'id = "t.folder"',
        'api_version = 5',
        '',
        '[[components]]',
        'id = "t.folder.w"',
        'type = "weapon"',
        'name = "Folder"',
        'entry = "weapons/folder.lua"',
      ].join('\n'),
    },
    {
      path: 'folder/weapons/folder.lua',
      text: [
        'local ART = "sprites/folder/"',
        '',
        'return {',
        '  copy_from = "stock.grenade",',
        '  on_fire = function(ev)',
        '    if not ev.worm then return end',
        '    wa.draw.quad{ sprite = ART .. "zzz.png" }',
        '  end,',
        '}',
      ].join('\n'),
    },
    { path: 'folder/sprites/folder/zzz.png', text: '', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    { path: 'folder/sprites/folder/aaa.png', text: '', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
  ];
  const folderBundle = readBundles(folderFiles)[0];
  const folderWeapon = readWeapons([folderBundle], folderFiles)[0];
  const folderImport = await importBundleWeapon(folderWeapon, folderFiles);
  check(
    'a folder prefix expands in a stable, sorted order',
    JSON.stringify(folderImport.project.carriedLua?.art?.sprites ?? []) ===
      JSON.stringify(['sprites/w/aaa.png', 'sprites/w/zzz.png']),
    JSON.stringify(folderImport.project.carriedLua?.art?.sprites),
  );

  // A carried `on_fire` that already plays the launch sample must not get the
  // sound card's own play in front of it: the sample would fire twice and the
  // second export would carry both lines.
  const launchFiles: ModFile[] = [
    {
      path: 'launch/mod.toml',
      text: [
        'id = "t.launch"',
        'api_version = 5',
        '',
        '[[components]]',
        'id = "t.launch.w"',
        'type = "weapon"',
        'name = "Launch"',
        'entry = "weapons/launch.lua"',
      ].join('\n'),
    },
    {
      path: 'launch/weapons/launch.lua',
      text: [
        'return {',
        '  copy_from = "stock.grenade",',
        '  sounds = { "sounds/launch/launch.wav" },',
        '  on_fire = function(ev)',
        '    local worm = ev.worm',
        '    if not worm then return end',
        '    wa.sound.play(worm, "sounds/launch/launch.wav")',
        '    wa.actors.spawn{ sprite = false, x = worm.x, y = worm.y }',
        '  end,',
        '}',
      ].join('\n'),
    },
    { path: 'launch/sounds/launch/launch.wav', text: '', bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46]) },
  ];
  const launchBundle = readBundles(launchFiles)[0];
  const launchWeapon = readWeapons([launchBundle], launchFiles)[0];
  const launchImport = await importBundleWeapon(launchWeapon, launchFiles);
  const launchLua = generateLuaCode(fullProject(launchImport.project as WeaponProject, 'Launch'));
  const launchPlays = launchLua
    .split('\n')
    .filter((line) => line.includes('wa.sound.play') && line.includes('sounds/w/launch.wav'));
  check(
    'a carried on_fire that plays the launch WAV is not given a second play',
    launchPlays.length === 1 && !launchLua.includes('the launch WAV, once per trigger'),
    launchPlays.join(' | '),
  );
}

// ---- Collision Effects round-trip ------------------------------------------
{
  const cases: {
    label: string;
    collisionEffect: WeaponProject['collisionEffect'];
    action?: WeaponProject['action'];
  }[] = [
    {
      label: 'main + impact_fx + fireSpawn + spawnClusters',
      collisionEffect: {
        ...DEFAULT_COLLISION_EFFECT,
        enabled: true,
        scope: 'main',
        limit: 5,
        minSpeed: 2.5,
        triggers: { land: true, worms: true, objects: false },
        impact: {
          ...DEFAULT_COLLISION_IMPACT,
          enabled: true,
          radius: 30,
          sound: 'default',
          fireSpawn: { enabled: true, count: 4, durationMs: 2500, damage: 20, upPower: 100, vy: 4 },
        },
        spawnClusters: { enabled: true, count: 2 },
      },
    },
    {
      label: 'clusters + impact.enabled=false + spawnClusters',
      collisionEffect: {
        ...DEFAULT_COLLISION_EFFECT,
        enabled: true,
        scope: 'clusters',
        limit: 2,
        minSpeed: 1.5,
        triggers: { land: true, worms: false, objects: true },
        impact: { ...DEFAULT_COLLISION_IMPACT, enabled: false },
        spawnClusters: { enabled: true, count: 3 },
      },
    },
    {
      label: 'both + limit=0 + numeric sound',
      collisionEffect: {
        ...DEFAULT_COLLISION_EFFECT,
        enabled: true,
        scope: 'both',
        limit: 0,
        minSpeed: 3,
        triggers: { land: true, worms: true, objects: true },
        impact: {
          ...DEFAULT_COLLISION_IMPACT,
          enabled: true,
          sound: 71,
        },
        spawnClusters: { enabled: false, count: 1 },
      },
    },
  ];

  for (const c of cases) {
    const base = fullProject(
      {
        slot: 'grenade',
        based_on: 'stock.grenade',
        fireType: 'power',
        action: 'bounce',
        body: {
          ...DEFAULT_BODY,
          clustlet: { ...DEFAULT_BODY.clustlet, count: 3, damage: 15 },
        },
        collisionEffect: c.collisionEffect,
      } as WeaponProject,
      'Impact Test',
    );
    base.id = 't.impact.w';
    const lua = generateLuaCode(base);
    const toml = generateModToml(base);
    const modFiles: ModFile[] = [
      { path: 'imp/mod.toml', text: toml },
      { path: 'imp/weapons/impact_test.lua', text: lua },
    ];
    const b = readBundles(modFiles)[0];
    const w = readWeapons([b], modFiles)[0];
    const imp = await importBundleWeapon(w, modFiles);
    const ce = imp.project.collisionEffect;
    const expected = c.collisionEffect!;
    check(
      `collisionEffect round-trips (${c.label}) without carriedLua or explosionEffect hijacking`,
      !!ce?.enabled &&
        ce.scope === expected.scope &&
        ce.limit === expected.limit &&
        ce.minSpeed === expected.minSpeed &&
        ce.triggers.land === expected.triggers.land &&
        ce.triggers.worms === expected.triggers.worms &&
        ce.triggers.objects === expected.triggers.objects &&
        ce.spawnClusters.enabled === expected.spawnClusters.enabled &&
        ce.spawnClusters.count === expected.spawnClusters.count &&
        ce.impact.enabled === expected.impact.enabled &&
        ce.impact.sound === expected.impact.sound &&
        (ce.impact.fireSpawn?.enabled ?? false) === (expected.impact.fireSpawn?.enabled ?? false) &&
        !imp.project.explosionEffect?.enabled &&
        (imp.project.carriedLua?.hooks?.length ?? 0) === 0 &&
        (imp.project.carriedLua?.registrations?.length ?? 0) === 0,
      JSON.stringify({ ce, ex: imp.project.explosionEffect?.enabled, carried: imp.project.carriedLua }),
    );
  }
}

// WF 97 Custom Armageddon Mix round-trips without `arma.fire(ev)` leaking into carriedLua
{
  const wf97 = projects.get('WF 97 Custom Armageddon Mix');
  check(
    'WF 97: custom armageddon imports cleanly without carriedLua leakage',
    !!wf97?.armageddon?.enabled &&
      (wf97.carriedLua?.hooks?.length ?? 0) === 0 &&
      (wf97.carriedLua?.registrations?.length ?? 0) === 0,
    JSON.stringify({ enabled: wf97?.armageddon?.enabled, carried: wf97?.carriedLua }),
  );
  const armaParitySrc: WeaponProject = {
    ...fullProject(wf97!, 'Arma Parity RT'),
    id: 'wfws.arma_parity_rt',
    fireType: 'special',
    specialSubtype: 19,
    recordOverrides: { 'utility.effect': 'scripted' },
    armageddon: {
      ...DEFAULT_ARMAGEDDON,
      enabled: true,
      startDelayMs: 400,
      marginX: 96,
      cameraShake: true,
      cameraShakePx: 20,
      payloads: [
        {
          id: 'slot-1',
          source: 'stock',
          weaponId: 'stock.cluster_bomb',
          weight: 100,
          overrideClusterCount: 6,
          overrideClusterPower: 40,
          overrideClusterFuse: 900,
        },
      ],
    },
  };
  const armaParityFiles: ModFile[] = [
    { path: 'mod.toml', text: generateModToml(armaParitySrc) },
    { path: 'weapons/arma_parity_rt.lua', text: generateLuaCode(armaParitySrc) },
  ];
  const armaParityImp = await importBundleWeapon(
    readWeapons(readBundles(armaParityFiles), armaParityFiles)[0],
    armaParityFiles,
  );
  check(
    'custom armageddon startDelayMs, marginX, cameraShakePx, and cluster overrides round-trip',
    armaParityImp.project.armageddon?.startDelayMs === 400 &&
      armaParityImp.project.armageddon?.marginX === 96 &&
      armaParityImp.project.armageddon?.cameraShakePx === 20 &&
      armaParityImp.project.armageddon?.payloads[0]?.overrideClusterCount === 6 &&
      armaParityImp.project.armageddon?.payloads[0]?.overrideClusterPower === 40 &&
      armaParityImp.project.armageddon?.payloads[0]?.overrideClusterFuse === 900,
    JSON.stringify(armaParityImp.project.armageddon),
  );
}

// WF 98 / WF 99 Actor Base Head + Firing round-trip cleanly without carriedLua leakage
{
  const wf98 = projects.get('WF 98 Sentry Ballistic Turret');
  check(
    'WF 98: sentry turret head & firing round-trip cleanly',
    !!wf98?.actorBase?.enabled &&
      !!wf98.actorBase.head?.enabled &&
      wf98.actorBase.teamColorMod === true &&
      wf98.actorBase.head.teamColorMod === false &&
      wf98.actorBase.head.muzzleLength === 14 &&
      !!wf98.actorBase.firing?.enabled &&
      wf98.actorBase.firing.aimMode === 'ballistic' &&
      wf98.actorBase.firing.activeOn === 'always' &&
      wf98.actorBase.firing.ammoPerTurn === 1 &&
      wf98.actorBase.firing.maxVolleys === 5 &&
      wf98.actorBase.firing.detectDelayMs === 400 &&
      (wf98.carriedLua?.hooks?.length ?? 0) === 0 &&
      (wf98.carriedLua?.registrations?.length ?? 0) === 0,
    JSON.stringify({ head: wf98?.actorBase?.head, firing: wf98?.actorBase?.firing, carried: wf98?.carriedLua }),
  );
  const wf99 = projects.get('WF 99 Walking Burst Soldier');
  check(
    'WF 99: walking burst soldier head, standoff, & firing round-trip cleanly',
    !!wf99?.actorBase?.enabled &&
      wf99.actorBase.ai?.mode === 'walk' &&
      wf99.actorBase.ai?.engageMode === 'standoff' &&
      !!wf99.actorBase.head?.enabled &&
      wf99.actorBase.head.pivotRadius === 6 &&
      !!wf99.actorBase.firing?.enabled &&
      wf99.actorBase.firing.burstCount === 3 &&
      wf99.actorBase.firing.requireGrounded === true &&
      wf99.actorBase.firing.moveWhileFiring === 'pause' &&
      (wf99.carriedLua?.hooks?.length ?? 0) === 0 &&
      (wf99.carriedLua?.registrations?.length ?? 0) === 0,
    JSON.stringify({ ai: wf99?.actorBase?.ai, head: wf99?.actorBase?.head, firing: wf99?.actorBase?.firing, carried: wf99?.carriedLua }),
  );

  // Base art.rotation_deg and per-state offset/rotation round-trip
  const rotBaseFiles: ModFile[] = [
    {
      path: 'rotbase/mod.toml',
      text: 'id = "t.rotbase"\nname = "RotBase"\nversion = "0.1.0"\napi_version = 5\nformat_version = 2\ndependencies = ["wfws.sdk"]\n\n[[components]]\nid = "t.rotbase.unit"\ntype = "weapon"\nname = "RotBase"\nentry = "weapons/rotbase.lua"\n',
    },
    {
      path: 'rotbase/weapons/rotbase.lua',
      text: `local actor = require("wf-lib/wfws_actor")
return {
  install = function(ctx)
    local ACTOR = {
      weapon = ctx.id,
      speed = 2,
      sprite = false,
      origin = "center",
      art = {
        rot = "upright",
        offset_x = 3,
        offset_y = -5,
        rotation_deg = 18,
        states = {
          idle = { sprite = "wbrth1", frames = 20, fps = 14, offset_x = -2, offset_y = 4, rotation_deg = -12 },
        },
      },
    }
    wa.weapons.replace{
      name = "RotBase",
      copy_from = "stock.grenade",
      on_fire = function(ev) actor.spawn(ACTOR, ev) end,
    }
  end,
}`,
    },
  ];
  const rbW = readWeapons(readBundles(rotBaseFiles), rotBaseFiles)[0];
  if (rbW) {
    const rbImp = await importBundleWeapon(rbW, rotBaseFiles);
    const rbArt = rbImp.project.actorBase?.art;
    const rbIdle = rbArt?.states?.idle;
    check(
      'actor base art.rotation_deg and per-state offset/rotation round-trip through importer',
      rbArt?.offsetX === 3 &&
        rbArt?.offsetY === -5 &&
        rbArt?.rotationDeg === 18 &&
        rbIdle?.offsetX === -2 &&
        rbIdle?.offsetY === 4 &&
        rbIdle?.rotationDeg === -12,
      JSON.stringify({ art: rbArt }),
    );
  }
}

// ---- Spreading Fire (Lua path) alongside Cluster Bits round-trip ----------
for (const target of ['main', 'bit', 'all'] as const) {
  const srcProj: WeaponProject = {
    ...fullProject(project('WF 05 Cluster Direction')!, 'WF 05 Cluster Direction'),
    id: `wfws.fire_cluster_${target}`,
    name: `Fire Cluster ${target}`,
    based_on: 'cluster_bomb',
    slot: 'cluster_bomb',
    donorBaseline: stockDonorBaseline('cluster_bomb'),
    burst: 'clusters',
    fireConfig: {
      enabled: true,
      spread_delay_ms: 30,
      burn_time_ms: 2800,
      spread_generations: 8,
      decay_mode: 'at_turn_start',
      target,
      damage: 16,
      up_power: 125,
    },
  };
  const lua = generateLuaCode(srcProj);
  const toml = generateModToml(srcProj);
  const rtFiles: ModFile[] = [
    { path: `fire_cluster_${target}/mod.toml`, text: toml },
    { path: `fire_cluster_${target}/weapons/${srcProj.id.split('.')[1]}.lua`, text: lua },
  ];
  const rtWeapon = readWeapons(readBundles(rtFiles), rtFiles)[0];
  if (!rtWeapon) {
    check(`fire cluster (${target}) round-trip weapon found`, false, 'readWeapons returned empty');
    continue;
  }
  const rtImp = await importBundleWeapon(rtWeapon, rtFiles);
  const fc = rtImp.project.fireConfig;
  const carriedHooks = rtImp.project.carriedLua?.hooks ?? [];
  const carriedRegs = rtImp.project.carriedLua?.registrations ?? [];
  check(
    `fire cluster (${target}) round-trips without carriedLua leakage`,
    rtImp.project.burst === 'clusters' &&
      fc?.enabled === true &&
      fc.target === target &&
      fc.burn_time_ms === 2800 &&
      fc.spread_generations === 8 &&
      fc.decay_mode === 'at_turn_start' &&
      fc.damage === 16 &&
      fc.up_power === 125 &&
      carriedHooks.length === 0 &&
      carriedRegs.length === 0,
    JSON.stringify({ burst: rtImp.project.burst, fc, carriedHooks, carriedRegs }),
  );
}

// ---- Actor stopOnDamage, detectDelayMs, and sounds.enemyDetect round-trip ----
{
  const srcActorProj: WeaponProject = {
    ...fullProject(project('WF 98 Sentry Ballistic Turret')!, 'Actor Opts RT'),
    id: 'wfws.actor_opts_rt',
    name: 'Actor Opts RT',
    based_on: 'grenade',
    slot: 'grenade',
    donorBaseline: stockDonorBaseline('grenade'),
    fireType: 'power',
    actorBase: {
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      stopOnDamage: true,
      sounds: {
        ...DEFAULT_ACTOR_SOUNDS,
        enemyDetect: 71,
        detect: 72,
      },
      firing: {
        ...DEFAULT_ACTOR_FIRING,
        enabled: true,
        detectDelayMs: 520,
      },
    },
  };
  const rtFiles: ModFile[] = [
    { path: 'actor_opts_rt/mod.toml', text: generateModToml(srcActorProj) },
    { path: 'actor_opts_rt/weapons/actor_opts_rt.lua', text: generateLuaCode(srcActorProj) },
  ];
  const rtWeapon = readWeapons(readBundles(rtFiles), rtFiles)[0];
  const rtImp = rtWeapon ? await importBundleWeapon(rtWeapon, rtFiles) : null;
  const ab = rtImp?.project.actorBase;
  const carriedHooks = rtImp?.project.carriedLua?.hooks ?? [];
  check(
    'actor stopOnDamage, detectDelayMs, and sounds.enemyDetect round-trip without carriedLua leakage',
    ab?.stopOnDamage === true &&
      ab.sounds?.enemyDetect === 71 &&
      ab.sounds?.detect === 72 &&
      ab.firing?.detectDelayMs === 520 &&
      carriedHooks.length === 0,
    JSON.stringify({ ab: ab ? { stopOnDamage: ab.stopOnDamage, sounds: ab.sounds, detectDelayMs: ab.firing?.detectDelayMs } : null, carriedHooks }),
  );
}

// ---- Actor feet_y / cell_h survive import -> export and reach map-actor modules ----
{
  const srcFeetProj: WeaponProject = {
    ...fullProject(project('WF 98 Sentry Ballistic Turret')!, 'Actor Feet RT'),
    id: 'wfws.actor_feet_rt',
    name: 'Actor Feet RT',
    based_on: 'cluster_bomb',
    slot: 'cluster_bomb',
    donorBaseline: stockDonorBaseline('cluster_bomb'),
    fireType: 'power',
    actorBase: {
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      origin: 'bottom',
      spriteMode: 'custom',
      spriteFrames: 8,
      spriteFps: 15,
      spriteFeetY: 44,
      spriteCellH: 60,
      art: {
        ...DEFAULT_ACTOR_BASE.art,
        rot: 'upright',
        turnRate: 1,
        tiltUp: 30,
        tiltDown: 30,
        tiltRest: 0,
        offsetX: 0,
        offsetY: 9,
        rotationDeg: 0,
        states: {
          idle: {
            sprite: 'sprites/actor_feet_rt/actor_idle.png',
            frames: 1,
            fps: 15,
            feetY: 43,
            cellH: 60,
          },
        },
      },
      map: {
        enabled: true,
        kindId: '',
        label: 'Actor Feet RT',
        category: 'Actors',
        description: '',
        health: 50,
        team: 'Neutral',
        facing: 'auto',
        clearWith: '',
      },
    },
  };
  const rtFiles: ModFile[] = [
    { path: 'actor_feet_rt/mod.toml', text: generateModToml(srcFeetProj) },
    { path: 'actor_feet_rt/weapons/actor_feet_rt.lua', text: generateLuaCode(srcFeetProj) },
  ];
  const rtWeapon = readWeapons(readBundles(rtFiles), rtFiles)[0];
  const rtImp = rtWeapon ? await importBundleWeapon(rtWeapon, rtFiles) : null;
  const ab = rtImp?.project.actorBase;
  const reEmittedWeaponLua = rtImp ? generateLuaCode({ ...srcFeetProj, actorBase: ab }) : '';
  const mapEntry = rtImp
    ? generateActorMapEntry({
        id: 'wfws.actor_feet_rt',
        name: 'Actor Feet RT',
        author: 'Test',
        version: '1.0.0',
        weapons: [{ ...srcFeetProj, actorBase: ab }],
      })
    : null;
  const mapLua = mapEntry?.modules[0]?.lua ?? '';
  check(
    'actor feet_y and cell_h survive import -> export on both ACTOR and art.states.idle and reach map actor module',
    ab?.spriteFeetY === 44 &&
      ab.spriteCellH === 60 &&
      ab.art?.states?.idle?.feetY === 43 &&
      ab.art?.states?.idle?.cellH === 60 &&
      reEmittedWeaponLua.includes('feet_y = 44,') &&
      reEmittedWeaponLua.includes('cell_h = 60,') &&
      reEmittedWeaponLua.includes('feet_y = 43, cell_h = 60') &&
      mapLua.includes('feet_y = 44,') &&
      mapLua.includes('cell_h = 60,') &&
      mapLua.includes('feet_y = 43, cell_h = 60'),
    JSON.stringify({
      feetY: ab?.spriteFeetY,
      cellH: ab?.spriteCellH,
      idle: ab?.art?.states?.idle,
      hasMapFeet: mapLua.includes('feet_y = 44,'),
      hasMapIdleFeet: mapLua.includes('feet_y = 43, cell_h = 60'),
    }),
  );
}

// ---- Standalone inline Armageddon sky-beam payloads round-trip without sibling weapons ----
{
  const inlineArmaFiles: ModFile[] = [
    {
      path: 'inline_geddon/mod.toml',
      text: [
        'id = "wfws.inline_geddon"',
        'name = "Inline Geddon"',
        'version = "1.0.0"',
        'api_version = 5',
        'format_version = 2',
        'dependencies = ["wfws.sdk", "px.electric", "wf.sdk"]',
        '',
        '[[components]]',
        'id = "wfws.inline_geddon"',
        'type = "weapon"',
        'name = "Inline Geddon"',
        'entry = "weapons/inline_geddon.lua"',
      ].join('\n'),
    },
    {
      path: 'inline_geddon/weapons/inline_geddon.lua',
      text: [
        'local arma = require("wf-lib/wfws_armageddon")',
        'local zap',
        'local taze_mine',
        'local trail = require("wf-lib/effects/trail")',
        'local fx = require("wf-lib/effects/px_effects")',
        'return {',
        '  defaults = { ammo = { round_start = 2 } },',
        '  install = function(ctx)',
        '    zap = require("wf-lib/electric/damage")',
        '    taze_mine = require("wf-lib/electric/taze_mine")',
        '    fx.install{ trail = false, depth = { burst = wa.depth.FRONT } }',
        '    arma.install(ctx, {',
        '      count = 20,',
        '      interval_ms = 160,',
        '      interval_jitter_ms = 40,',
        '      spawn_height = 696,',
        '      angle_from = -30,',
        '      angle_to = 30,',
        '      speed = 20,',
        '      speed_variation = 2,',
        '      sound_id = 48,',
        '      sound_chance_pct = 100,',
        '      focus_camera = true,',
        '      camera_shake = true,',
        '      stop_on_turn_end = false,',
        '      max_concurrent_beams = 24,',
        '      payloads = {',
        '        {',
        '          kind = "beam",',
        '          weapon = "wfws.inline_geddon.electric",',
        '          weight = 100,',
        '          sequence_mode = "ignore",',
        '          max_sequence = 5,',
        '          seq_interval_ms = 80,',
        '          penetration_pct = 50,',
        '          beam = {',
        '            reach = "instant",',
        '            buffer = 40,',
        '            hold = 12,',
        '            fade = 10,',
        '            dissipate = "fade",',
        '            look = "ribbon",',
        '            path = "straight",',
        '            points = 16,',
        '            core0 = 20,',
        '            core1 = 20,',
        '            glow0 = 40,',
        '            glow1 = 20,',
        '            color = 0x7A7AFF,',
        '            depth = wa.depth.FRONT,',
        '            range = 420,',
        '            stop_on_terrain = true,',
        '            hits = "corridor",',
        '            width = 18,',
        '            damage = { 25, 25 },',
        '            interact = "hit",',
        '            kind = "bullet",',
        '            taze_mines = true,',
        '            on_before_hit = function(o) if o and o.kind == "worm" and zap then zap.set_message_electric(20, 0, -1) end end,',
        '            on_taze_mine = function(m, w) taze_mine.taze(m, { owner = w }) end,',
        '            spare_shooter = false,',
        '            live_aim = false,',
        '            detached = true,',
        '          },',
        '        },',
        '      },',
        '    })',
        '    wa.weapons.replace{',
        '      name = "Inline Geddon",',
        '      copy_from = "stock.armageddon",',
        '      sprites = { trail.BEAM, trail.GLOW, fx.SPARK, fx.BLOB, fx.SMOKE },',
        '      on_fire = function(ev) arma.fire(ev) end,',
        '    }',
        '  end,',
        '}',
      ].join('\n'),
    },
  ];
  const iaWep = readWeapons(readBundles(inlineArmaFiles), inlineArmaFiles)[0];
  const iaImp = await importBundleWeapon(iaWep, inlineArmaFiles);
  const iaSlot = iaImp.project.armageddon?.payloads?.[0];
  const iaReemit = generateLuaCode({
    ...fullProject(project('WF 98 Sentry Ballistic Turret')!, 'Inline Geddon'),
    ...iaImp.project,
    id: 'wfws.inline_geddon',
  } as WeaponProject);
  check(
    'inline Armageddon sky-beam payload imports and re-emits electric taze + taze_mines with zero blockers',
    iaImp.blocking.length === 0 &&
      !!iaSlot?.inlineBeam &&
      iaSlot.inlineBeam.electricTaze === true &&
      iaSlot.inlineBeam.electricTazeMines === true &&
      iaSlot.inlineBeam.beam.damageMin === 25 &&
      iaSlot.inlineBeam.beam.color.toLowerCase() === '#7a7aff' &&
      iaReemit.includes('set_message_electric') &&
      iaReemit.includes('taze_mines = true'),
    JSON.stringify({ blocking: iaImp.blocking, inlineBeam: iaSlot?.inlineBeam ? { taze: iaSlot.inlineBeam.electricTaze, tazeMines: iaSlot.inlineBeam.electricTazeMines, color: iaSlot.inlineBeam.beam.color } : null }),
  );
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`\nWFWS bundle import: all checks passed (${projects.size} weapons)`);

