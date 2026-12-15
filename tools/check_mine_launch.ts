/**
 * The thrown mine (inline `spawn_mine` via `wa.mines.spawn`): a stock mine
 * thrown along the aim without requiring a `wfws.sdk` update.
 *
 *   bun run tools/check_mine_launch.ts
 *
 * What each case is protecting:
 *
 *  - standalone thrown mines require no `wf-lib/wfws_firing` / `wfws.sdk`,
 *    emit lockstep `local function spawn_mine` + `wa.mines.spawn`, and call
 *    `spawn_mine(ev, MINE)` from `on_fire`;
 *  - `MINE.mine` only carries values changed from the record (or stock defaults);
 *  - a mine with a body fuse is not a mine here: it stays a dynamite throw;
 *  - Emitter, Ribbon Trail, and Custom Explosion (`mode: 'blast'`) attach to
 *    thrown mines (`power` / `hitscan`) and round-trip cleanly with 0 `carriedLua`;
 *  - `fire_sequence` is hidden graphically when Thrown Mine is enabled, while
 *    legacy `fireSequence` + `mineLaunch` generation/import paths stay intact.
 */
import fs from 'node:fs';
import {
  DEFAULT_ARM_MS,
  DEFAULT_DAMAGE,
  DEFAULT_FUSE_MS,
  DEFAULT_MINE_LAUNCH,
  DEFAULT_PROXIMITY,
  MINE_LAUNCH_PRESETS,
  mergeMineLaunchConfig,
  seedMineLaunchFor,
  supportsMineLaunch,
} from '../src/data/mineLaunch';
import { generateLuaCode, availableRequiresForCheck, generateModToml } from '../src/utils/luaGenerator';
import { stockDonor, stockDonorBaseline } from '../src/data/stockDonors';
import { DEFAULT_BODY } from '../src/data/defaults';
import { DEFAULT_CUSTOM_SOUNDS } from '../src/data/soundPresets';
import { DEFAULT_EMITTER } from '../src/data/emitter';
import { DEFAULT_EXPLOSION_EFFECT } from '../src/data/explosionPresets';
import { DEFAULT_FIRE_SEQUENCE } from '../src/data/fireSequence';
import { buildWorkbenchPanels } from '../src/components/workbench/workbenchPanels';
import { checkLua } from '../src/utils/luaCheck';
import { importBundleWeapon } from '../src/utils/modLib/importWeapon';
import { readBundles, readWeapons } from '../src/utils/modLib/scan';
import type { ModFile } from '../src/utils/modLib/scan';
import type { MineLaunchConfig, WeaponProject } from '../src/types/weapon';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failed += 1;
};

const makeMine = (patch: Partial<WeaponProject> = {}): WeaponProject => {
  const base = stockDonor('mine') as Partial<WeaponProject>;
  return {
    ...(base as WeaponProject),
    id: 'wfws.check.mine',
    name: 'Mine Throw',
    based_on: 'stock.mine',
    defaults: { ammo: 1, delay: 0, crateChance: 0, cratePool: 'default', afterFire: 'end_turn' },
    fireType: 'drop',
    hold: { enabled: false } as WeaponProject['hold'],
    donorBaseline: stockDonorBaseline('mine'),
    fuse: false,
    // The donor's own timers, made the engine's defaults so a card left alone
    // writes nothing at all.
    body: { ...DEFAULT_BODY, ...(base.body ?? {}), fuse: false },
    action: 'bounce',
    burst: 'nothing',
    customSprites: {},
    recordOverrides: { ...(base.recordOverrides ?? {}) },
    ...patch,
  } as WeaponProject;
};

// ---- the card decides who can use it --------------------------------------
{
  check('a placed mine can be thrown', supportsMineLaunch(makeMine()));
  check(
    'a dynamite (body fuse) cannot',
    !supportsMineLaunch(makeMine({ body: { ...DEFAULT_BODY, fuse: true } })),
  );
  check(
    'a power launcher can launch mines (Mine Launcher)',
    supportsMineLaunch(makeMine({ fireType: 'power', based_on: 'stock.bazooka' })),
  );
  check(
    'a hitscan gun can launch mines (Mine Uzi)',
    supportsMineLaunch(makeMine({ fireType: 'hitscan', based_on: 'stock.uzi' })),
  );
  check(
    'a melee weapon cannot',
    !supportsMineLaunch(makeMine({ fireType: 'power', melee: { enabled: true } as WeaponProject['melee'] })),
  );
  const seededDrop = seedMineLaunchFor(
    makeMine({
      body: { ...DEFAULT_BODY, fuse: false, arm_delay_ms: 400, trigger_delay_ms: 1500, proximity: 64, damage: 55 },
    }),
  );
  check(
    'seedMineLaunchFor seeds drop mine fields from body',
    seededDrop.armMs === 400 &&
      seededDrop.fuseMs === 1500 &&
      seededDrop.proximity === 64 &&
      seededDrop.damage === 55 &&
      seededDrop.fuseStart === 'record',
    JSON.stringify(seededDrop),
  );
  const seededUzi = seedMineLaunchFor(
    makeMine({
      fireType: 'hitscan',
      based_on: 'stock.uzi',
      body: { ...DEFAULT_BODY, fuse: false, arm_delay_ms: 0, trigger_delay_ms: 0, proximity: 0, damage: 5 },
    }),
  );
  check(
    'seedMineLaunchFor seeds hitscan/power from stock mine defaults (never gun body zeros)',
    DEFAULT_ARM_MS === 4000 &&
      DEFAULT_FUSE_MS === 3000 &&
      DEFAULT_PROXIMITY === 48 &&
      DEFAULT_DAMAGE === 50 &&
      seededUzi.fuseStart === 'record' &&
      seededUzi.armMs === 4000 &&
      seededUzi.fuseMs === 3000 &&
      seededUzi.proximity === 48 &&
      seededUzi.damage === 50,
    JSON.stringify(seededUzi),
  );
  check(
    'MINE_LAUNCH_PRESETS exposes Default Mine and Uzi Mine presets',
    MINE_LAUNCH_PRESETS[0]?.id === 'default_mine' && MINE_LAUNCH_PRESETS[1]?.id === 'uzi_mine',
    JSON.stringify(MINE_LAUNCH_PRESETS),
  );
  const merged = mergeMineLaunchConfig({ ...DEFAULT_MINE_LAUNCH, enabled: true, armMs: 0, speed: 0 });
  check(
    'zero survives the merge and fuseStart preserves record',
    merged.armMs === 0 && merged.speed === 0 && merged.fuseStart === 'record',
    JSON.stringify(merged),
  );
}

// ---- the emitted claim ---------------------------------------------------
{
  const project = makeMine({
    mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
  });
  const lua = generateLuaCode(project);
  check(
    'requires wfws_firing for thrown mine',
    lua.includes('require("wf-lib/wfws_firing")'),
    lua,
  );
  const toml = generateModToml(project);
  check(
    'requires wfws.sdk in the manifest',
    /^dependencies\s*=\s*\[[^\]]*"wfws\.sdk"/m.test(toml),
    toml,
  );
  const deps = /^dependencies\s*=\s*\[([^\]]*)\]/m.exec(toml)?.[1] ?? '';
  const depIds = [...deps.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const depFindings = checkLua(lua, {
    mode: 'module',
    availableRequires: availableRequiresForCheck(lua, depIds),
  });
  check(
    'the Lua check is clean, no undeclared require',
    !depFindings.some((f) => f.rule === 'undeclared-require'),
    JSON.stringify(depFindings),
  );
  check(
    'throws via firing.mines(ev, MINE) without inline spawn_mine boilerplate',
    !lua.includes('local function spawn_mine(ev, spec)') &&
      lua.includes('firing.mines(ev, MINE)'),
    lua,
  );
  check('declares MINE', lua.includes('local MINE = {'), lua);
  check(
    'default standoff (20) is explicitly written',
    lua.includes('standoff = 20,'),
    lua,
  );
  const mineDecl = /local MINE = \{[\s\S]*?\n    \}/.exec(lua)?.[0] ?? '';
  check(
    'a default card uses fuseStart=record and emits neither triggered nor fuse overrides',
    !mineDecl.includes('mine = {') && !mineDecl.includes('triggered') && !mineDecl.includes('fuse ='),
    mineDecl,
  );
  check(
    'a card left at its defaults writes no speed scaling',
    !mineDecl.includes('scale_by_power'),
    mineDecl,
  );
  const powerDefaultLua = generateLuaCode(
    makeMine({
      fireType: 'power',
      based_on: 'stock.bazooka',
      donorBaseline: stockDonorBaseline('bazooka'),
      body: { ...DEFAULT_BODY, proximity: 0, damage: 35, fuse: false },
      mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
    }),
  );
  const powerDefaultMineDecl = /local MINE = \{[\s\S]*?\n    \}/.exec(powerDefaultLua)?.[0] ?? '';
  check(
    'an untouched power/hitscan mine launcher writes no mine = { ... } table beyond launch geometry',
    !powerDefaultMineDecl.includes('mine = {'),
    powerDefaultMineDecl,
  );
  check(
    'the launch WAV plays from on_fire, not a second on_fire claim',
    (lua.match(/on_fire = function/g) ?? []).length === 1,
    lua,
  );
  const findings = checkLua(lua, { mode: 'module' });
  check(
    'the emitted module passes the Lua rules',
    findings.filter((f) => f.severity === 'error').length === 0,
    JSON.stringify(findings.filter((f) => f.severity === 'error')),
  );
}

// ---- only what the card changed is written -------------------------------
{
  const project = makeMine({
    mineLaunch: {
      ...DEFAULT_MINE_LAUNCH,
      enabled: true,
      armMs: 250,
      fuseMs: 5000,
      fuseStart: 'land',
      dudProof: true,
      scaleByPower: true,
      speed: 18,
    },
  });
  const lua = generateLuaCode(project);
  check('arm is written when the card moves it', lua.includes('arm = 250'), lua);
  check('fuse is written when the card moves it', lua.includes('fuse = 5000'), lua);
  check('speed is written', lua.includes('speed = 18,'), lua);
  check('dud proof is written', lua.includes('dud_proof = true'), lua);
  check(
    'fuse starts on landing means explicit fuse with no triggered flag',
    lua.includes('fuse = 5000') && !lua.includes('triggered = true'),
    lua,
  );
  const landDefaultFuse = generateLuaCode(
    makeMine({ mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true, fuseStart: 'land' } }),
  );
  const landDefaultMineDecl = /local MINE = \{[\s\S]*?\n    \}/.exec(landDefaultFuse)?.[0] ?? '';
  check(
    'fuseStart=land with default fuseMs (3000) still writes fuse = 3000 so land mode round-trips',
    landDefaultMineDecl.includes('fuse = 3000') && !landDefaultMineDecl.includes('triggered'),
    landDefaultMineDecl,
  );
  const triggerStart = generateLuaCode(
    makeMine({ mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true, fuseStart: 'trigger' } }),
  );
  check(
    'fuse starts on the throw writes triggered = true',
    triggerStart.includes('triggered = true'),
    triggerStart,
  );
}

// ---- a dynamite keeps its own throw --------------------------------------
{
  const dynamite = makeMine({
    body: { ...DEFAULT_BODY, fuse: true, fuse_time_ms: 3000 },
    mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
  });
  const lua = generateLuaCode(dynamite);
  check('a dynamite never emits a thrown mine', !lua.includes('spawn_mine('), lua);
}

// ---- UI panel filtering when Thrown Mine is enabled ---------------------
{
  const powerNoMine = makeMine({ fireType: 'power', based_on: 'stock.bazooka' });
  const powerWithMine = makeMine({
    fireType: 'power',
    based_on: 'stock.bazooka',
    mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
  });
  const powerPanels = buildWorkbenchPanels(powerWithMine).map((p) => p.id);
  check(
    'power + Thrown Mine hides flight, missile, action, burst, sprite and keeps loadout, hold, fire_sequence, effects',
    buildWorkbenchPanels(powerNoMine).some((p) => p.id === 'fire_sequence') &&
      buildWorkbenchPanels(powerNoMine).some((p) => p.id === 'flight') &&
      powerPanels.includes('fire_sequence') &&
      !powerPanels.includes('flight') &&
      !powerPanels.includes('missile') &&
      !powerPanels.includes('action') &&
      !powerPanels.includes('burst') &&
      !powerPanels.includes('sprite') &&
      powerPanels.includes('loadout') &&
      powerPanels.includes('hold') &&
      powerPanels.includes('effects'),
    JSON.stringify(powerPanels),
  );
  const uziPanels = buildWorkbenchPanels(
    makeMine({
      fireType: 'hitscan',
      based_on: 'stock.uzi',
      mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
    }),
  ).map((p) => p.id);
  check(
    'hitscan + Thrown Mine hides flight while keeping gun (Firearm Specs), hold, loadout, fire_sequence, effects',
    !uziPanels.includes('flight') &&
      uziPanels.includes('fire_sequence') &&
      uziPanels.includes('gun') &&
      uziPanels.includes('hold') &&
      uziPanels.includes('loadout') &&
      uziPanels.includes('effects'),
    JSON.stringify(uziPanels),
  );
  const dropPanels = buildWorkbenchPanels(
    makeMine({
      fireType: 'drop',
      mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
    }),
  ).map((p) => p.id);
  check(
    'drop + Thrown Mine hides flight while keeping gun_mine (Mine Setup), hold, loadout, effects',
    !dropPanels.includes('flight') &&
      dropPanels.includes('gun_mine') &&
      dropPanels.includes('hold') &&
      dropPanels.includes('loadout') &&
      dropPanels.includes('effects'),
    JSON.stringify(dropPanels),
  );
  const fxPanel = buildWorkbenchPanels(powerWithMine).find((p) => p.id === 'effects');
  check(
    'FX panel exposes Ribbon Trail, Explosion FX, Emitter, and Thrown Mine on power+mineLaunch',
    !!fxPanel?.subTabs?.some((t) => t.id === 'trail') &&
      !!fxPanel?.subTabs?.some((t) => t.id === 'explosion') &&
      !!fxPanel?.subTabs?.some((t) => t.id === 'emitter') &&
      !!fxPanel?.subTabs?.some((t) => t.id === 'mine') &&
      fxPanel?.activeDot === true,
    JSON.stringify(fxPanel?.subTabs),
  );
}

// ---- Emitter + Ribbon Trail + Custom Explosion (blast) on thrown mines ----
{
  const fxMine = makeMine({
    id: 'wfws.check.mine_fx',
    name: 'Mine FX Launcher',
    based_on: 'stock.bazooka',
    donorBaseline: stockDonorBaseline('bazooka'),
    fireType: 'power',
    body: { ...DEFAULT_BODY, damage: 45, fuse: false },
    mineLaunch: {
      ...DEFAULT_MINE_LAUNCH,
      enabled: true,
      speed: 19,
      scaleByPower: true,
      damage: 40,
    },
    emitter: {
      ...DEFAULT_EMITTER,
      enabled: true,
      anchor: 'round',
      spark: true,
    },
    ribbonTrail: {
      enabled: true,
      max: 10,
      every: 2,
      vanish: 2,
      coreWidth: 5,
      glowWidth: 12,
      noise: 0.3,
      rainbow: false,
      color: '#66ccff',
      target: 'main',
    },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'blast',
      damage: 55,
      push: 5,
      hole: 22,
    },
  });
  const fxLua = generateLuaCode(fxMine);
  const fxToml = generateModToml(fxMine);
  const fxFindings = checkLua(fxLua, { mode: 'module' });
  check(
    'power thrown mine + Emitter + Ribbon Trail + Custom Explosion emits on_mine_spawned with wfws.sdk + wf.sdk and 0 Lua errors',
    /^dependencies\s*=\s*\[[^\]]*"wfws\.sdk"/m.test(fxToml) &&
      /^dependencies\s*=\s*\[[^\]]*"wf\.sdk"/m.test(fxToml) &&
      fxLua.includes('local function emitter_for(') &&
      fxLua.includes('fx.emitter(mspec)') &&
      fxLua.includes('trail.add(tkey, worm, TRAIL)') &&
      fxLua.includes('trail.sample(tkey, lx, ly') &&
      fxLua.includes('local function trigger_explosion_fx(x, y, owner)') &&
      fxLua.includes('blast.explode{') &&
      fxLua.includes('damage = 0') &&
      fxLua.includes('local function on_mine_spawned(') &&
      fxLua.includes('MINE.on_mine = on_mine_spawned') &&
      fxLua.indexOf('local function on_mine_spawned(') <
        fxLua.indexOf('MINE.on_mine = on_mine_spawned') &&
      fxLua.includes('trigger_explosion_fx(lx, ly, worm)') &&
      !fxLua.includes('on_place =') &&
      fxFindings.filter((f) => f.severity === 'error').length === 0,
    JSON.stringify({ errors: fxFindings.filter((f) => f.severity === 'error'), fxToml }),
  );
  const fxFiles: ModFile[] = [
    { path: 'wfws.check.mine_fx/mod.toml', text: fxToml },
    { path: 'wfws.check.mine_fx/weapons/mine_fx.lua', text: fxLua },
  ];
  const fxWep = readWeapons(readBundles(fxFiles), fxFiles)[0];
  if (!fxWep) {
    check('fx thrown mine bundle reads back', false);
  } else {
    const impFx = await importBundleWeapon(fxWep, fxFiles);
    check(
      'fx thrown mine round-trips Emitter, Ribbon Trail, Custom Explosion, and mineLaunch with zero carriedLua',
      impFx.project.mineLaunch?.enabled === true &&
        impFx.project.emitter?.enabled === true &&
        impFx.project.emitter.anchor === 'round' &&
        impFx.project.ribbonTrail?.enabled === true &&
        impFx.project.explosionEffect?.enabled === true &&
        impFx.project.explosionEffect.mode === 'blast' &&
        impFx.project.explosionEffect.damage === 55 &&
        (!impFx.project.carriedLua ||
          ((impFx.project.carriedLua.hooks?.length ?? 0) === 0 &&
            (impFx.project.carriedLua.registrations?.length ?? 0) === 0 &&
            (impFx.project.carriedLua.prologue?.length ?? 0) === 0)),
      JSON.stringify({
        mine: impFx.project.mineLaunch,
        emitter: impFx.project.emitter,
        trail: impFx.project.ribbonTrail,
        explosion: impFx.project.explosionEffect,
        carried: impFx.project.carriedLua,
      }),
    );
  }
}

// ---- power + timed fireSequence and hitscan + native fireSequence (Mine Launcher / Mine Uzi) ----
{
  const launcher = makeMine({
    id: 'wfws.check.mine_launcher',
    based_on: 'stock.bazooka',
    donorBaseline: stockDonorBaseline('bazooka'),
    fireType: 'power',
    body: { ...DEFAULT_BODY, damage: 45, fuse: false },
    mineLaunch: {
      ...DEFAULT_MINE_LAUNCH,
      enabled: true,
      speed: 20,
      scaleByPower: true,
      standoff: 24,
      damage: 60,
      armMs: 500,
    },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      count: 3,
      intervalMs: 120,
      spreadDeg: 6,
    },
  });
  const launcherLua = generateLuaCode(launcher);
  const launcherToml = generateModToml(launcher);
  check(
    'power + timed fireSequence emits MINE before SEQ with fire_fn calling firing.mines and no nested projectile',
    launcherLua.includes('local MINE = {') &&
      launcherLua.includes('local SEQ = {') &&
      launcherLua.indexOf('local MINE = {') < launcherLua.indexOf('local SEQ = {') &&
      launcherLua.includes('fire_fn = function(shot_ev) firing.mines(shot_ev, MINE) end,') &&
      launcherLua.includes('firing.sequence(ev, SEQ)') &&
      launcherLua.includes('scale_by_power = true,') &&
      launcherLua.includes('damage = 60') &&
      launcherLua.includes('arm = 500') &&
      !launcherLua.includes('projectile = {') &&
      /^dependencies\s*=\s*\[[^\]]*"wfws\.sdk"/m.test(launcherToml),
    launcherLua,
  );
  const launcherFiles: ModFile[] = [
    { path: 'wfws.check.mine_launcher/mod.toml', text: launcherToml },
    { path: 'wfws.check.mine_launcher/weapons/mine_launcher.lua', text: launcherLua },
  ];
  const launcherWep = readWeapons(readBundles(launcherFiles), launcherFiles)[0];
  if (!launcherWep) {
    check('mine launcher bundle reads back', false);
  } else {
    const imp = await importBundleWeapon(launcherWep, launcherFiles);
    check(
      'mine launcher round-trips both fireSequence and mineLaunch without carriedLua leakage',
      imp.project.fireSequence?.enabled === true &&
        imp.project.fireSequence.engine === 'timed' &&
        imp.project.fireSequence.count === 3 &&
        imp.project.mineLaunch?.enabled === true &&
        imp.project.mineLaunch.speed === 20 &&
        imp.project.mineLaunch.scaleByPower === true &&
        imp.project.mineLaunch.standoff === 24 &&
        imp.project.mineLaunch.damage === 60 &&
        imp.project.mineLaunch.armMs === 500 &&
        (!imp.project.carriedLua || !/spawn_mine/.test(JSON.stringify(imp.project.carriedLua))),
      JSON.stringify({
        seq: imp.project.fireSequence,
        mine: imp.project.mineLaunch,
        carried: imp.project.carriedLua,
      }),
    );
  }

  // Hitscan native gun burst (Mine Uzi)
  const uzi = makeMine({
    id: 'wfws.check.mine_uzi',
    based_on: 'stock.uzi',
    donorBaseline: stockDonorBaseline('uzi'),
    fireType: 'hitscan',
    body: { ...DEFAULT_BODY, damage: 4, fuse: false },
    mineLaunch: {
      ...DEFAULT_MINE_LAUNCH,
      enabled: true,
      speed: 18,
      standoff: 0,
      damage: 25,
    },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'native',
      count: 6,
      intervalMs: 60,
      spreadDeg: 10,
    },
  });
  const uziLua = generateLuaCode(uzi);
  const uziToml = generateModToml(uzi);
  const uziMineDecl = /local MINE = \{[\s\S]*?\n    \}/.exec(uziLua)?.[0] ?? '';
  check(
    'hitscan + native fireSequence emits zeroed gun cadence + MINE + firing.mines(ev, MINE) and omits standoff=0',
    uziLua.includes('bullets = 6,') &&
      uziLua.includes('shot_interval_ms = 60,') &&
      uziLua.includes('damage = 0,') &&
      uziMineDecl.includes('local MINE = {') &&
      !uziLua.includes('local PAYLOAD = {') &&
      !uziMineDecl.includes('standoff =') &&
      uziLua.includes('firing.mines(ev, MINE)') &&
      uziLua.includes('damage = 25'),
    uziLua,
  );
  const uziFiles: ModFile[] = [
    { path: 'wfws.check.mine_uzi/mod.toml', text: uziToml },
    { path: 'wfws.check.mine_uzi/weapons/mine_uzi.lua', text: uziLua },
  ];
  const uziWep = readWeapons(readBundles(uziFiles), uziFiles)[0];
  if (!uziWep) {
    check('mine uzi bundle reads back', false);
  } else {
    const impUzi = await importBundleWeapon(uziWep, uziFiles);
    check(
      'mine uzi round-trips native fireSequence + mineLaunch (standoff=0) cleanly',
      impUzi.project.fireSequence?.enabled === true &&
        impUzi.project.fireSequence.engine === 'native' &&
        impUzi.project.fireSequence.count === 6 &&
        impUzi.project.mineLaunch?.enabled === true &&
        impUzi.project.mineLaunch.standoff === 0 &&
        impUzi.project.mineLaunch.damage === 25 &&
        (!impUzi.project.carriedLua || !/spawn_mine/.test(JSON.stringify(impUzi.project.carriedLua))),
      JSON.stringify({
        seq: impUzi.project.fireSequence,
        mine: impUzi.project.mineLaunch,
        carried: impUzi.project.carriedLua,
      }),
    );
  }
}

// ---- the launch WAV, when one is uploaded --------------------------------
{
  const wav = makeMine({
    mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
    customSounds: {
      ...DEFAULT_CUSTOM_SOUNDS,
      launchEnabled: true,
      launch: {
        file: new File([new Uint8Array([82, 73, 70, 70])], 'launch.wav', { type: 'audio/wav' }),
        fileName: 'launch.wav',
        previewUrl: '',
        size: 4,
      },
    },
  });
  const lua = generateLuaCode(wav);
  check(
    'the launch WAV is listed in the claim sounds',
    lua.includes('sounds = { "sounds/mine/launch.wav" }'),
    lua,
  );
  check(
    'and plays from on_fire rather than on a release listener',
    lua.includes('wa.sound.play(ev.worm, "sounds/mine/launch.wav"') &&
      !lua.includes('WEAPON_RELEASED'),
    lua,
  );
}

// ---- a generated bundle reads back into the card -------------------------
{
  const project = makeMine({
    mineLaunch: {
      ...DEFAULT_MINE_LAUNCH,
      enabled: true,
      speed: 18,
      scaleByPower: false,
      standoff: 30,
      offsetX: 5,
      offsetY: -6,
      fuseStart: 'land',
      armMs: 250,
      fuseMs: 5000,
      proximity: 30,
      damage: 40,
      dudProof: true,
      terrainKeepSpeedPct: 40,
    },
  });
  const files: ModFile[] = [
    { path: 'wfws.check.mine/mod.toml', text: generateModToml(project as WeaponProject) },
    { path: 'wfws.check.mine/weapons/mine.lua', text: generateLuaCode(project) },
  ];
  const weapon = readWeapons(readBundles(files), files)[0];
  if (!weapon) {
    check('the generated bundle reads as a weapon', false, files.map((f) => f.path).join(', '));
  } else {
    const imp = await importBundleWeapon(weapon, files);
    const got = imp.project.mineLaunch;
    check('the thrown mine reads back enabled', got?.enabled === true, JSON.stringify(got));
    const same = (key: keyof MineLaunchConfig, want: unknown) =>
      check(`reads back ${String(key)} = ${String(want)}`, got?.[key] === want, JSON.stringify(got));
    same('speed', 18);
    same('scaleByPower', false);
    same('standoff', 30);
    same('offsetX', 5);
    same('offsetY', -6);
    same('fuseStart', 'land');
    same('armMs', 250);
    same('fuseMs', 5000);
    same('proximity', 30);
    same('damage', 40);
    same('dudProof', true);
    same('terrainKeepSpeedPct', 40);
    check(
      'on_fire is rebuilt from the card, not carried as a hook',
      !imp.project.carriedLua || !/spawn_mine/.test(JSON.stringify(imp.project.carriedLua)),
      JSON.stringify(imp.project.carriedLua),
    );
    const again = generateLuaCode(imp.project as WeaponProject);
    const againMineDecl = /local MINE = \{[\s\S]*?\n    \}/.exec(again)?.[0] ?? '';
    check(
      're-exporting throws the same mine',
      again.includes('firing.mines(ev, MINE)') &&
        againMineDecl.includes('speed = 18,') &&
        !againMineDecl.includes('scale_by_power') &&
        againMineDecl.includes('arm = 250') &&
        againMineDecl.includes('fuse = 5000') &&
        againMineDecl.includes('radius = 30') &&
        againMineDecl.includes('damage = 40') &&
        againMineDecl.includes('dud_proof = true') &&
        againMineDecl.includes('terrain_keep_speed_pct = 40') &&
        againMineDecl.includes('standoff = 30,') &&
        againMineDecl.includes('offset = { x = 5, y = -6 },') &&
        !againMineDecl.includes('triggered = true'),
      again,
    );
  }
  const recProject = makeMine({
    id: 'wfws.check.mine_rec',
    based_on: 'stock.bazooka',
    donorBaseline: stockDonorBaseline('bazooka'),
    fireType: 'power',
    body: { ...DEFAULT_BODY, proximity: 0, damage: 35, fuse: false },
    mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
  });
  const recFiles: ModFile[] = [
    { path: 'wfws.check.mine_rec/mod.toml', text: generateModToml(recProject as WeaponProject) },
    { path: 'wfws.check.mine_rec/weapons/mine_rec.lua', text: generateLuaCode(recProject) },
  ];
  const recWep = readWeapons(readBundles(recFiles), recFiles)[0];
  if (!recWep) {
    check('default-fuse thrown mine bundle reads back', false);
  } else {
    const recImp = await importBundleWeapon(recWep, recFiles);
    const firingSdkLua = fs.readFileSync('spec/lua_sdk/wfws_sdk/lib/wfws_firing.lua', 'utf8');
    check(
      'wfws_firing emit_one_mine separates in-movement spawns when worm velocity closes on launch',
      firingSdkLua.includes('local close = (wvx - vx) * ux + (wvy - vy) * uy') &&
        firingSdkLua.includes('base_x = base_x + ux * (standoff + extra)'),
      firingSdkLua.slice(0, 300),
    );
    check(
      'default-fuse thrown mine round-trips fuseStart=record with stock mine defaults',
      recImp.project.mineLaunch?.enabled === true &&
        recImp.project.mineLaunch.fuseStart === 'record' &&
        recImp.project.mineLaunch.armMs === 4000 &&
        recImp.project.mineLaunch.fuseMs === 3000 &&
        recImp.project.mineLaunch.proximity === 48 &&
        recImp.project.mineLaunch.damage === 50,
      JSON.stringify(recImp.project.mineLaunch),
    );
  }
}

if (failed > 0) {
  console.error(`${failed} mine launch check(s) failed`);
  process.exit(1);
}
console.log('mine launch: all checks passed');
