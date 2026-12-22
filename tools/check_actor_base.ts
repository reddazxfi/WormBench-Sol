/**
 * Actor Base Maker checks: presets, config merging/guards, workbench panel
 * hiding, Lua generation, luaCheck cleanliness, and full import round-trip.
 *
 *   bun run tools/check_actor_base.ts
 */
import { TARGET_WORMBENCH_1_0 } from '../src/data/targetVersion';
import {
  ACTOR_BASE_PRESETS,
  DEFAULT_ACTOR_ART,
  DEFAULT_ACTOR_BASE,
  DEFAULT_ACTOR_SOUNDS,
  actorBaseActive,
  actorMapDefaultHealth,
  actorMapKindId,
  actorMapPlacementActive,
  mergeActorArtConfig,
  mergeActorBaseConfig,
  mergeActorMapConfig,
  supportsActorBase,
} from '../src/data/actorBase';
import { DEFAULT_BODY } from '../src/data/defaults';
import { DEFAULT_CUSTOM_SOUNDS } from '../src/data/soundPresets';
import { DEFAULT_EMITTER } from '../src/data/emitter';
import { DEFAULT_EXPLOSION_EFFECT } from '../src/data/explosionPresets';
import { DEFAULT_CONTACT_AURA } from '../src/data/contactAura';
import { DEFAULT_FIRE_SEQUENCE } from '../src/data/fireSequence';
import { stockDonor, stockDonorBaseline } from '../src/data/stockDonors';
import { buildWorkbenchPanels } from '../src/components/workbench/workbenchPanels';
import {
  availableRequiresForCheck,
  generateActorMapEntry,
  generateLuaCode,
  generateModToml,
  generatePackToml,
  singleWeaponPack,
} from '../src/utils/luaGenerator';
import { emitPackFiles, validateBundle } from '../src/utils/packExporter';
import { checkLua } from '../src/utils/luaCheck';
import { importBundleWeapon } from '../src/utils/modLib/importWeapon';
import { readBundles, readWeapons } from '../src/utils/modLib/scan';
import type { ModFile } from '../src/utils/modLib/scan';
import type { WeaponProject } from '../src/types/weapon';
import { actorSpriteAnchorShift } from '../src/stage/render/actorSpriteAnchor';
import { actorFloorOffset } from '../src/stage/sim/actorSim';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failed += 1;
};

const makeBase = (patch: Partial<WeaponProject> = {}): WeaponProject => {
  const base = stockDonor('bazooka') as Partial<WeaponProject>;
  return {
    ...(base as WeaponProject),
    id: 'wfws.check.actor',
    name: 'Test Actor',
    based_on: 'stock.bazooka',
    defaults: { ammo: 1, delay: 0, crateChance: 0, crateType: 'weapon', afterUse: '' },
    fireType: 'power',
    hold: { enabled: false } as WeaponProject['hold'],
    donorBaseline: stockDonorBaseline('bazooka'),
    body: { ...DEFAULT_BODY, ...(base.body ?? {}) },
    action: 'none',
    burst: 'nothing',
    enableCustomLua: false,
    customLuaSnippet: '',
    extraDependencies: [],
    recordOverrides: {},
    customSprites: {},
    packArt: {},
    customSounds: DEFAULT_CUSTOM_SOUNDS,
    ...patch,
  };
};

// 1. Support gates & config invariants
check('power supports Actor Base', supportsActorBase(makeBase()));
check('hitscan supports Actor Base', supportsActorBase(makeBase({ fireType: 'hitscan' })));
check('drop supports Actor Base', supportsActorBase(makeBase({ fireType: 'drop' })));
check('melee does not support Actor Base', !supportsActorBase(makeBase({ fireType: 'melee' })));
check(
  'canister does not support Actor Base',
  !supportsActorBase(
    makeBase({
      canister: {
        sprite_inactive: 0,
        sprite_active: 0,
        disease_points: 10,
        max_damage: 100,
      },
    }),
  ),
);

const spriteStamped = mergeActorBaseConfig({
  ...DEFAULT_ACTOR_BASE,
  enabled: true,
  bodyShape: 'sprite',
  stampMask: true,
  maskRope: true,
  gravity: 0,
  health: 0,
});
check(
  'mergeActorBaseConfig disables stampMask on sprite-shaped body and keeps 0 gravity/health',
  spriteStamped.stampMask === false &&
    spriteStamped.maskRope === false &&
    spriteStamped.gravity === 0 &&
    spriteStamped.health === 0,
  JSON.stringify(spriteStamped),
);

const groundedCenter = mergeActorBaseConfig({
  ...DEFAULT_ACTOR_BASE,
  enabled: true,
  physics: 'gravity',
  spriteMode: 'custom',
  bodyShape: 'worm',
  origin: 'center',
});
const flyingCenter = mergeActorBaseConfig({
  ...DEFAULT_ACTOR_BASE,
  enabled: true,
  physics: 'flying',
  spriteMode: 'custom',
  origin: 'center',
});
const customDrawCenter = mergeActorBaseConfig({
  ...DEFAULT_ACTOR_BASE,
  enabled: true,
  physics: 'gravity',
  spriteMode: 'none',
  bodyShape: 'worm',
  origin: 'center',
});
check(
  'mergeActorBaseConfig preserves explicit center origin for every actor kind',
  groundedCenter.origin === 'center' &&
    flyingCenter.origin === 'center' &&
    customDrawCenter.origin === 'center',
  JSON.stringify({
    grounded: groundedCenter.origin,
    flying: flyingCenter.origin,
    customDraw: customDrawCenter.origin,
  }),
);
const offsetArt = mergeActorArtConfig({ offsetX: 5, offsetY: -7 });
check(
  'mergeActorArtConfig keeps sprite X/Y offsets and clamps them',
  offsetArt.offsetX === 5 &&
    offsetArt.offsetY === -7 &&
    mergeActorArtConfig({ offsetX: 999, offsetY: -999 }).offsetX === 120 &&
    mergeActorArtConfig({ offsetX: 999, offsetY: -999 }).offsetY === -120,
  JSON.stringify(offsetArt),
);

const ramFeet = { y: 40 };
check(
  'actor preview anchors bottom-origin feet_y, leaves center and stock origins unshifted, and matches shape floor offsets',
  actorSpriteAnchorShift('bottom', false, 60, 60, ramFeet) === 20 &&
    actorSpriteAnchorShift('bottom', false, 60, 120, ramFeet) === 40 &&
    actorSpriteAnchorShift('bottom', true, 60, 60, ramFeet) === 0 &&
    actorSpriteAnchorShift('center', false, 60, 60, ramFeet) === 0 &&
    actorSpriteAnchorShift('bottom', false, 60, 60, null) === 0 &&
    actorFloorOffset({ bodyShape: 'worm', origin: 'bottom' }) === 7 &&
    actorFloorOffset({ bodyShape: 'missile', origin: 'center' }) === 3 &&
    actorFloorOffset({ bodyShape: 'sprite', origin: 'bottom' }) === 1 &&
    actorFloorOffset({ bodyShape: 'none', origin: 'bottom' }) === 1,
  JSON.stringify({
    bottom: actorSpriteAnchorShift('bottom', false, 60, 60, ramFeet),
    scaled: actorSpriteAnchorShift('bottom', false, 60, 120, ramFeet),
    center: actorSpriteAnchorShift('center', false, 60, 60, ramFeet),
    wormOff: actorFloorOffset({ bodyShape: 'worm', origin: 'bottom' }),
    missileOff: actorFloorOffset({ bodyShape: 'missile', origin: 'center' }),
  }),
);
// 2. Workbench panel hiding in Actor Mode
const actorProj = makeBase({
  actorBase: mergeActorBaseConfig({ ...DEFAULT_ACTOR_BASE, enabled: true }),
});
const panels = buildWorkbenchPanels(actorProj);
const panelIds = panels.map((p) => p.id);
check(
  'Actor Mode hides flight and all weapon record tabs while keeping loadout, hold, fire_sequence, effects, code',
  actorBaseActive(actorProj) &&
    !panelIds.includes('flight') &&
    !panelIds.includes('missile') &&
    !panelIds.includes('action') &&
    !panelIds.includes('burst') &&
    !panelIds.includes('sprite') &&
    !panelIds.includes('gun') &&
    !panelIds.includes('gun_mine') &&
    panelIds.includes('loadout') &&
    panelIds.includes('hold') &&
    panelIds.includes('fire_sequence') &&
    panelIds.includes('effects') &&
    panelIds.includes('code'),
  JSON.stringify(panelIds),
);
const codePanel = panels.find((p) => p.id === 'code');
const actorPanel = panels.find((p) => p.id === 'actor');
const actorSpritesPanel = panels.find((p) => p.id === 'actor_sprites');
const fxPanel = panels.find((p) => p.id === 'effects');
const disabledPanels = buildWorkbenchPanels(makeBase());
check(
  'Actor panel sits directly below Lua as top-level panel with activeDot, Actor Sprites shows only when enabled, and effects hides mine/stamp/dig/ride',
  panelIds.includes('actor') &&
    panelIds.indexOf('actor') === panelIds.indexOf('code') + 1 &&
    panelIds.includes('actor_sprites') &&
    panelIds.indexOf('actor_sprites') === panelIds.indexOf('actor') + 1 &&
    actorSpritesPanel?.label === 'Actor Sprites' &&
    !disabledPanels.some((p) => p.id === 'actor_sprites') &&
    actorPanel?.activeDot === true &&
    !codePanel?.subTabs?.some((t) => t.id === 'actor') &&
    !!fxPanel?.subTabs?.some((t) => t.id === 'emitter') &&
    !!fxPanel?.subTabs?.some((t) => t.id === 'aura') &&
    !!fxPanel?.subTabs?.some((t) => t.id === 'explosion') &&
    !!fxPanel?.subTabs?.some((t) => t.id === 'trail') &&
    !fxPanel?.subTabs?.some((t) => t.id === 'mine') &&
    !fxPanel?.subTabs?.some((t) => t.id === 'stamp') &&
    !fxPanel?.subTabs?.some((t) => t.id === 'dig') &&
    !fxPanel?.subTabs?.some((t) => t.id === 'ride'),
  JSON.stringify({ panelIds, actorDot: actorPanel?.activeDot, code: codePanel?.subTabs, fx: fxPanel?.subTabs }),
);

// 3. Sentry / Turret preset generation + luaCheck + round-trip
{
  const sentryPreset = ACTOR_BASE_PRESETS.find((p) => p.id === 'sentry_turret')!.patch;
  const sentry = makeBase({
    id: 'wfws.check.sentry',
    name: 'Sentry Base',
    actorBase: mergeActorBaseConfig({
      ...DEFAULT_ACTOR_BASE,
      ...sentryPreset,
      enabled: true,
      spriteFrames: 4,
      spriteFps: 12,
    }),
  });
  const lua = generateLuaCode(sentry);
  const toml = generateModToml(sentry);
  const deps = /^dependencies\s*=\s*\[([^\]]*)\]/m.exec(toml)?.[1] ?? '';
  const depIds = [...deps.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const findings = checkLua(lua, {
    mode: 'module',
    availableRequires: availableRequiresForCheck(lua, depIds),
  });
  check(
    'Sentry Actor Base generates clean API 5 wf-lib/wfws_actor with team tint, mask, planter ignore, sleep, and 0 Lua errors',
    lua.includes('local ACTOR = {') &&
      lua.includes('local actor = require("wf-lib/wfws_actor")') &&
      lua.includes('actor.spawn(ACTOR, ev)') &&
      lua.includes('loop = true') &&
      lua.includes('team_tint = true') &&
      lua.includes('planter_ignore = true') &&
      lua.includes('sleep_idle = true') &&
      lua.includes('mask = { worms = true, land = true, weapons = true, actors = true, rope = false }') &&
      lua.includes('sprites = { "sprites/sentry/actor.png" }') &&
      toml.includes('"wfws.sdk"') &&
      toml.includes('[sprites."sprites/sentry/actor.png"]') &&
      toml.includes('frames = 4') &&
      !/(?<!wa\.)math\.(?:sin|cos|atan|random|randomseed)\b/.test(lua) &&
      !lua.includes('collide =') &&
      !lua.includes('as_object =') &&
      findings.filter((f) => f.severity === 'error').length === 0,
    JSON.stringify({ errors: findings.filter((f) => f.severity === 'error'), lua: lua.slice(0, 400) }),
  );
  const files: ModFile[] = [
    { path: 'wfws.check.sentry/mod.toml', text: toml },
    { path: 'wfws.check.sentry/weapons/sentry.lua', text: lua },
  ];
  const wep = readWeapons(readBundles(files), files)[0];
  if (!wep) {
    check('sentry bundle reads back', false);
  } else {
    const imp = await importBundleWeapon(wep, files);
    const ab = imp.project.actorBase;
    check(
      'Sentry Actor Base round-trips cleanly with zero carriedLua leakage',
      ab?.enabled === true &&
        ab.origin === 'bottom' &&
        ab.teamColorMod === true &&
        ab.stampMask === true &&
        ab.planterIgnore === true &&
        ab.sleepIdle === true &&
        ab.health === 50 &&
        ab.deathDamage === 50 &&
        ab.spriteFrames === 4 &&
        ab.spriteFps === 12 &&
        (!imp.project.carriedLua ||
          ((imp.project.carriedLua.hooks?.length ?? 0) === 0 &&
            (imp.project.carriedLua.registrations?.length ?? 0) === 0 &&
            (imp.project.carriedLua.prologue?.length ?? 0) === 0)),
      JSON.stringify({ ab, carried: imp.project.carriedLua }),
    );
  }
}

// 4. Mine-physics + Mask PNG + Emitter + Explosion FX (blast) + Contact Aura + Ribbon Trail + Fire Sequential
{
  const drone = makeBase({
    id: 'wfws.check.drone_fx',
    name: 'Armed Drone',
    actorBase: mergeActorBaseConfig({
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      spriteMode: 'none',
      origin: 'center',
      physics: 'mine',
      gravity: 1,
      bodyShape: 'mask_png',
      grab: 'projectile',
      health: 30,
      lifetimeTicks: 250,
      explodeOnDeath: true,
      deathDamage: 40,
      includeTouchedStub: true,
      includeContactStub: true,
      pushedBy: { worms: 0.5, missiles: 0.2, arrows: 1, mines: 0, actors: 1 },
    }),
    emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'round' },
    explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: true, mode: 'blast', damage: 65 },
    contactAura: { ...DEFAULT_CONTACT_AURA, enabled: true, radius: 18, damage: 5 },
    ribbonTrail: {
      enabled: true,
      max: 10,
      every: 2,
      vanish: 2,
      coreWidth: 4,
      glowWidth: 8,
      noise: 0,
      rainbow: false,
      color: '#ff8844',
      target: 'all',
    },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      count: 3,
      intervalMs: 100,
      spreadDeg: 8,
    },
  });
  const lua = generateLuaCode(drone);
  const toml = generateModToml(drone);
  const deps = /^dependencies\s*=\s*\[([^\]]*)\]/m.exec(toml)?.[1] ?? '';
  const depIds = [...deps.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const findings = checkLua(lua, {
    mode: 'module',
    availableRequires: availableRequiresForCheck(lua, depIds),
  });
  check(
    'Actor Base + Emitter + Explosion FX (blast) + Contact Aura + Trail + Timed Fire Sequence emits valid wired Lua',
    lua.includes('physics = "mine"') &&
      lua.includes('shape = "sprites/drone_fx/actor_mask.png"') &&
      lua.includes('pushed_by = { worms = 0.5, missiles = 0.2, mines = 0 }') &&
      lua.includes('local actor = require("wf-lib/wfws_actor")') &&
      lua.includes('fire_fn = function(shot_ev) actor.spawn(ACTOR, shot_ev) end,') &&
      lua.includes('firing.sequence(ev, SEQ)') &&
      lua.includes('fx.emitter(aspec)') &&
      lua.includes('AURA.attach_actor(a, worm)') &&
      lua.includes('trail.add(tkey, worm or "none", TRAIL)') &&
      lua.includes('trigger_explosion_fx(ax, ay, owner)') &&
      !lua.includes('collide =') &&
      !lua.includes('on_explode =') &&
      lua.includes('on_touched = function(a, tev)') &&
      lua.includes('on_contact = function(a, cev') &&
      findings.filter((f) => f.severity === 'error').length === 0,
    JSON.stringify({ errors: findings.filter((f) => f.severity === 'error'), toml }),
  );

  const files: ModFile[] = [
    { path: 'wfws.check.drone_fx/mod.toml', text: toml },
    { path: 'wfws.check.drone_fx/weapons/drone_fx.lua', text: lua },
  ];
  const wep = readWeapons(readBundles(files), files)[0];
  if (!wep) {
    check('armed drone bundle reads back', false);
  } else {
    const imp = await importBundleWeapon(wep, files);
    check(
      'Armed Drone round-trips actorBase + Emitter + Explosion FX + Contact Aura + Ribbon Trail + Fire Sequence with zero carriedLua leakage',
      imp.project.actorBase?.enabled === true &&
        imp.project.actorBase.physics === 'mine' &&
        imp.project.actorBase.bodyShape === 'mask_png' &&
        imp.project.actorBase.spriteMode === 'none' &&
        imp.project.actorBase.pushedBy.mines === 0 &&
        imp.project.emitter?.enabled === true &&
        imp.project.explosionEffect?.enabled === true &&
        imp.project.contactAura?.enabled === true &&
        imp.project.ribbonTrail?.enabled === true &&
        imp.project.fireSequence?.enabled === true &&
        imp.project.fireSequence.count === 3 &&
        (!imp.project.carriedLua ||
          ((imp.project.carriedLua.hooks?.length ?? 0) === 0 &&
            (imp.project.carriedLua.registrations?.length ?? 0) === 0 &&
            (imp.project.carriedLua.prologue?.length ?? 0) === 0)),
      JSON.stringify({
        actorBase: imp.project.actorBase,
        seq: imp.project.fireSequence,
        carried: imp.project.carriedLua,
      }),
    );
  }
}

// 5. Walking Guard & Flying Bee Drone presets: AI, native wa_sprites, turn_rate, sounds, and round-trip
for (const presetId of ['walking_guard', 'bee_drone_ai'] as const) {
  const preset = ACTOR_BASE_PRESETS.find((p) => p.id === presetId)!.patch;
  const isWalk = presetId === 'walking_guard';
  const modLeaf = isWalk ? 'walk_guard' : 'bee_drone';
  const unit = makeBase({
    id: `wfws.check.${modLeaf}`,
    name: isWalk ? 'Walking Guard' : 'Bee Drone AI',
    actorBase: mergeActorBaseConfig({
      ...DEFAULT_ACTOR_BASE,
      ...preset,
      enabled: true,
      art: {
        ...(preset.art!),
        turnRate: isWalk ? 1.0 : 0.25,
        offsetX: isWalk ? 4 : -3,
        offsetY: isWalk ? -6 : 2,
      },
      sounds: {
        detect: isWalk ? 12 : 42,
        chase: isWalk ? 18 : 44,
        chaseEvery: 16,
        walk: isWalk ? 5 : undefined,
        walkEvery: 14,
        jump: isWalk ? 22 : undefined,
        hurt: 30,
        die: 31,
      },
    }),
  });
  const lua = generateLuaCode(unit);
  const toml = generateModToml(unit);
  const deps = /^dependencies\s*=\s*\[([^\]]*)\]/m.exec(toml)?.[1] ?? '';
  const depIds = [...deps.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const findings = checkLua(lua, {
    mode: 'module',
    availableRequires: availableRequiresForCheck(lua, depIds),
  });
  check(
    TARGET_WORMBENCH_1_0
      ? `${presetId} emits wfws_actor AI, art, sounds without wa_sprites/register_assets and 0 Lua errors`
      : `${presetId} emits wfws_actor AI, art, wa_sprites/register_assets, sounds, and 0 Lua errors`,
    lua.includes('local actor = require("wf-lib/wfws_actor")') &&
      lua.includes(isWalk ? 'mode = "walk"' : 'mode = "fly"') &&
      lua.includes('aggro_on = "moved"') &&
      lua.includes(isWalk ? 'right_bias = 70' : 'up_weight = 0.72') &&
      (!isWalk ||
        (lua.includes('step_height = 4') &&
          lua.includes('jump_angle_deg = 25') &&
          lua.includes('jump_speed = 6'))) &&
      (isWalk || lua.includes('turn_rate = 0.25')) &&
      lua.includes(`offset_x = ${isWalk ? 4 : -3}`) &&
      lua.includes(`offset_y = ${isWalk ? -6 : 2}`) &&
      (TARGET_WORMBENCH_1_0
        ? !lua.includes('actor.register_assets(ACTOR)') && !lua.includes('wwalk')
        : (!isWalk || lua.includes('actor.register_assets(ACTOR)')) &&
          (isWalk ? lua.includes('wwalk') : lua.includes('rot = "roam"'))) &&
      lua.includes('detect =') &&
      lua.includes('chase =') &&
      lua.includes('chase_every = 16') &&
      (isWalk || lua.includes('rot = "roam"')) &&
      findings.filter((f) => f.severity === 'error').length === 0,
    JSON.stringify({ errors: findings.filter((f) => f.severity === 'error') }),
  );
  const files: ModFile[] = [
    { path: `wfws.check.${modLeaf}/mod.toml`, text: toml },
    { path: `wfws.check.${modLeaf}/weapons/${modLeaf}.lua`, text: lua },
  ];
  const wep = readWeapons(readBundles(files), files)[0];
  if (!wep) {
    check(`${presetId} bundle reads back`, false);
  } else {
    const imp = await importBundleWeapon(wep, files);
    const ab = imp.project.actorBase;
    check(
      `${presetId} round-trips AI, art states, turnRate, and sounds with zero carriedLua leakage`,
      ab?.enabled === true &&
        ab.ai?.mode === (isWalk ? 'walk' : 'fly') &&
        ab.ai?.aggroOn === 'moved' &&
        (isWalk ? ab.ai?.rightBias === 70 : ab.ai?.upWeight === 0.72) &&
        ab.art?.rot === (isWalk ? 'upright' : 'roam') &&
        Math.abs((ab.art?.turnRate ?? 1) - (isWalk ? 1 : 0.25)) < 0.01 &&
        ab.art?.offsetX === (isWalk ? 4 : -3) &&
        ab.art?.offsetY === (isWalk ? -6 : 2) &&
        (isWalk
          ? (TARGET_WORMBENCH_1_0 || ab.art?.states.walk?.sprite === 'wwalk') &&
            ab.ai?.stepHeight === 4 &&
            ab.ai?.jumpAngleDeg === 25 &&
            ab.ai?.jumpSpeed === 6
          : ab.ai?.engageMode === 'orbit' && ab.ai?.thenExplode === true) &&
        ab.sounds?.detect === (isWalk ? 12 : 42) &&
        ab.sounds?.chaseEvery === 16 &&
        (!imp.project.carriedLua ||
          ((imp.project.carriedLua.hooks?.length ?? 0) === 0 &&
            (imp.project.carriedLua.registrations?.length ?? 0) === 0 &&
            (imp.project.carriedLua.prologue?.length ?? 0) === 0)),
      JSON.stringify({ ab, carried: imp.project.carriedLua }),
    );
  }
}

{
  // Verify conditional state sprite file uploads export to sprites/<mod>/actor_<state>.png and round-trip cleanly.
  const dummyPng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const jumpFile = new File([dummyPng], 'jump_sheet.png', { type: 'image/png' });
  const unit = makeBase({
    id: 'wfws.check.actor_state_upload',
    name: 'Actor State Upload',
    actorBase: mergeActorBaseConfig({
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      spriteMode: 'none',
      art: {
        ...DEFAULT_ACTOR_ART,
        states: {
          idle: { sprite: 'wbrth1', frames: 20, fps: 14 },
          jump: {
            sprite: 'sprites/actor_state_upload/actor_jump.png',
            frames: 6,
            fps: 20,
            file: jumpFile,
            fileName: 'jump_sheet.png',
          },
        },
      },
    }),
  });
  const lua = generateLuaCode(unit);
  const toml = generateModToml(unit);
  check(
    'conditional state sprite upload emits actor_jump.png in Lua and mod.toml [sprites]',
    lua.includes('jump = { sprite = "sprites/actor_state_upload/actor_jump.png", frames = 6, fps = 20 }') &&
      toml.includes('[sprites."sprites/actor_state_upload/actor_jump.png"]') &&
      toml.includes('frames = 6') &&
      toml.includes('play = "once"'),
    JSON.stringify({ lua, toml }),
  );
  const files: ModFile[] = [
    { path: 'wfws.check.actor_state_upload/mod.toml', text: toml },
    { path: 'wfws.check.actor_state_upload/weapons/actor_state_upload.lua', text: lua },
    { path: 'wfws.check.actor_state_upload/sprites/actor_state_upload/actor_jump.png', text: '', bytes: dummyPng },
  ];
  const wep = readWeapons(readBundles(files), files)[0];
  if (!wep) {
    check('conditional state sprite upload bundle reads back', false);
  } else {
    const imp = await importBundleWeapon(wep, files);
    const stJump = imp.project.actorBase?.art?.states?.jump;
    check(
      'conditional state sprite upload round-trips file, sprite path, frames, and fps',
      !!stJump?.file &&
        stJump.sprite === 'sprites/actor_state_upload/actor_jump.png' &&
        stJump.frames === 6 &&
        stJump.fps === 20,
      JSON.stringify({ stJump }),
    );
  }
}

// 7. Actor map placement config, generated feature/handler, manifest and export
{
  const mergedMap = mergeActorMapConfig({
    enabled: true,
    kindId: '',
    label: 'Map Turret',
    category: 'Turrets',
    description: 'Placed by Map Studio',
    health: null,
    team: 'Red',
    facing: 'left',
    clearWith: 'sentries',
  });
  const coercedMap = mergeActorMapConfig({
    enabled: true,
    health: 999999,
    team: 'Magenta' as never,
    facing: 'up' as never,
    clearWith: 'dragons' as never,
  });
  const defaultMap = mergeActorMapConfig();
  const explicitOffMap = mergeActorMapConfig({ enabled: false });
  check(
    TARGET_WORMBENCH_1_0
      ? 'WormBench 1.0: mergeActorMapConfig defaults placement off, validates fields, and keeps null health'
      : 'mergeActorMapConfig defaults placement on, preserves explicit off, validates fields, and keeps null health',
    defaultMap.enabled === (TARGET_WORMBENCH_1_0 ? false : true) &&
      explicitOffMap.enabled === false &&
      mergedMap.team === 'Red' &&
      mergedMap.facing === 'left' &&
      mergedMap.clearWith === 'sentries' &&
      mergedMap.health === null &&
      coercedMap.team === 'Neutral' &&
      coercedMap.facing === 'auto' &&
      coercedMap.clearWith === '' &&
      coercedMap.health === 10000,
    JSON.stringify({ defaultMap, explicitOffMap, mergedMap, coercedMap }),
  );

  const mapUnit = makeBase({
    id: 'wfws.check.map_actor',
    name: 'Map Actor',
    description: 'Actor description',
    actorBase: mergeActorBaseConfig({
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      health: 80,
      spriteMode: 'none',
      map: mergedMap,
    }),
  });
  const mapCfg = mergeActorMapConfig(mapUnit.actorBase?.map);
  if (TARGET_WORMBENCH_1_0) {
    const mapPack = singleWeaponPack(mapUnit);
    const mapToml = generatePackToml(mapPack);
    const mapEntryFiles = generateActorMapEntry(mapPack);
    const mapFiles = await emitPackFiles(mapPack, {});
    const emittedToml = String(mapFiles.get('map_actor/mod.toml') ?? '');
    check(
      'WormBench 1.0: actor map placement stays inactive and emits no map_objects or _map.lua',
      !actorMapPlacementActive(mapUnit) &&
        mapEntryFiles === null &&
        !mapToml.includes('[[components.map_objects]]') &&
        !emittedToml.includes('[[components.map_objects]]') &&
        ![...mapFiles.keys()].some((path) => path.includes('_map.lua') || path.includes('/lib/')),
      [...mapFiles.keys()].join(', '),
    );
  } else {
    check(
      'map placement derives namespaced kind id, honors custom kind id, and resolves default health',
      actorMapPlacementActive(mapUnit) &&
        actorMapKindId(mapUnit) === 'wfws.check.map_actor.map' &&
        actorMapKindId({
          ...mapUnit,
          actorBase: { ...mapUnit.actorBase!, map: { ...mapCfg, kindId: 'wfws.check.custom.actor' } },
        }) === 'wfws.check.custom.actor' &&
        actorMapDefaultHealth(mapUnit) === 80 &&
        actorMapDefaultHealth({
          ...mapUnit,
          actorBase: { ...mapUnit.actorBase!, map: { ...mapCfg, health: 25 } },
        }) === 25,
      JSON.stringify({ kind: actorMapKindId(mapUnit), hp: actorMapDefaultHealth(mapUnit) }),
    );
  }

  const mapOnlyLua = generateLuaCode(mapUnit, { mapOnly: true });
  const mapOnlyFindings = checkLua(mapOnlyLua, {
    mode: 'module',
    availableRequires: availableRequiresForCheck(mapOnlyLua, ['wf.sdk', 'wfws.sdk']),
  });
  check(
    TARGET_WORMBENCH_1_0
      ? 'WormBench 1.0: luaCheck flags require("wf-lib/map_actor") as undeclared-require'
      : 'mapOnly actor module keeps the actor definition, calls map_actor.install, and omits the weapon claim',
    TARGET_WORMBENCH_1_0
      ? mapOnlyFindings.some(
          (finding) =>
            finding.severity === 'error' &&
            finding.rule === 'undeclared-require' &&
            finding.message.includes('wf-lib/map_actor'),
        )
      : mapOnlyLua.includes('local ACTOR = {') &&
          mapOnlyLua.includes('local actor = require("wf-lib/wfws_actor")') &&
          mapOnlyLua.includes('local map_actor = require("wf-lib/map_actor")') &&
          mapOnlyLua.includes('map_actor.install{') &&
          mapOnlyLua.includes('kind = "wfws.check.map_actor.map"') &&
          mapOnlyLua.includes('label = "Map Turret"') &&
          mapOnlyLua.includes('clear_with = "sentries"') &&
          mapOnlyLua.includes('default_health = 80') &&
          mapOnlyLua.includes('default_team = "Red"') &&
          mapOnlyLua.includes('default_facing = "left"') &&
          mapOnlyLua.includes('map = true') &&
          mapOnlyLua.includes('x = inst.x, y = inst.y, vx = 0, vy = 0') &&
          mapOnlyLua.includes('owner = inst.owner or "none"') &&
          mapOnlyLua.includes('hp = inst.health') &&
          !mapOnlyLua.includes('defaults =') &&
          !mapOnlyLua.includes('wa.weapons.replace') &&
          mapOnlyFindings.filter((finding) => finding.severity === 'error').length === 0,
    JSON.stringify({ errors: mapOnlyFindings.filter((f) => f.severity === 'error') }),
  );

  const weaponLua = generateLuaCode(mapUnit);
  check(
    'weapon entry of a map-placeable actor is unchanged and still claims the weapon',
    weaponLua.includes('wa.weapons.replace') &&
      !weaponLua.includes('map_actor'),
    '',
  );

  const mapAssetUnit = {
    ...mapUnit,
    actorBase: mergeActorBaseConfig({
      ...mapUnit.actorBase,
      spriteMode: 'custom',
      sounds: { ...DEFAULT_ACTOR_SOUNDS, jump: 'sounds/map_actor/ram.wav' },
      art: mergeActorArtConfig({
        ...mapUnit.actorBase?.art,
        states: {
          idle: { sprite: 'sprites/map_actor/actor_idle.png' },
        },
      }),
    }),
  };
  const mapAssetLua = generateLuaCode(mapAssetUnit, { mapOnly: true });
  check(
    'mapOnly actor module loads its own pack sprites and sounds',
    mapAssetLua.includes('wa.assets.load{') &&
      mapAssetLua.includes('actor.png') &&
      mapAssetLua.includes('actor_idle.png') &&
      mapAssetLua.includes('sounds = { "sounds/map_actor/ram.wav" }'),
    mapAssetLua,
  );

  if (!TARGET_WORMBENCH_1_0) {
  const mapPack = singleWeaponPack(mapUnit);
  const mapToml = generatePackToml(mapPack);
  const mapEntryFiles = generateActorMapEntry(mapPack)!;
  check(
    'manifest declares a feature component and map object with health/team/facing defaults',
    mapToml.includes('[[components]]') &&
      mapToml.includes('id = "wfws.check.map_actor.map"') &&
      mapToml.includes('type = "feature"') &&
      mapToml.includes('entry = "weapons/map_actor_map.lua"') &&
      mapToml.includes('[[components.map_objects]]') &&
      mapToml.includes('id = "wfws.check.map_actor.map"') &&
      mapToml.includes('label = "Map Turret"') &&
      mapToml.includes('label = "Health"') &&
      mapToml.includes('category = "Turrets"') &&
      mapToml.includes('description = "Placed by Map Studio"') &&
      mapToml.includes('key = "health"') &&
      mapToml.includes('default = 80') &&
      mapToml.includes('min = 0, max = 10000') &&
      mapToml.includes('key = "team"') &&
      mapToml.includes('choices = ["Neutral", "Red", "Blue", "Green", "Yellow", "Purple", "Cyan"]') &&
      mapToml.includes('default = "Red"') &&
      mapToml.includes('key = "facing"') &&
      mapToml.includes('choices = ["auto", "left", "right"]') &&
      mapToml.includes('default = "left"') &&
      mapToml.includes('"wf.sdk"') &&
      mapToml.includes('"wfws.sdk"') &&
      mapToml.includes('preview') === false &&
      mapEntryFiles.entryPath === 'weapons/map_actor_map.lua' &&
      mapEntryFiles.modules.length === 1 &&
      mapEntryFiles.modules[0].path === 'lib/map_actor_map/map_actor.lua',
    mapToml,
  );

  const mapFiles = await emitPackFiles(mapPack, {});
  const emittedToml = String(mapFiles.get('map_actor/mod.toml') ?? '');
  const emittedEntry = String(mapFiles.get('map_actor/weapons/map_actor_map.lua') ?? '');
  const emittedHelper = String(mapFiles.get('map_actor/lib/map_actor_map/map_actor.lua') ?? '');
  check(
    'export writes the feature entry and actor helper module and validates cleanly',
    emittedToml.includes('[[components.map_objects]]') &&
      emittedEntry.includes('require("lib/map_actor_map/map_actor")') &&
      emittedEntry.includes('mod.install(ctx)') &&
      emittedHelper.includes('map_actor.install{') &&
      mapFiles.has('map_actor/weapons/map_actor.lua'),
    [...mapFiles.keys()].join(', '),
  );

  const brokenMapFiles = new Map(mapFiles);
  brokenMapFiles.delete('map_actor/lib/map_actor_map/map_actor.lua');
  let missingModuleError = '';
  try {
    validateBundle(brokenMapFiles, mapPack, emittedToml, 'map_actor');
  } catch (error) {
    missingModuleError = (error as Error).message;
  }
  check(
    'validation refuses a missing map helper module',
    missingModuleError.includes('was not generated'),
    missingModuleError,
  );

  const baseMapUnit = makeBase({
    id: 'wfws.check.map_off',
    name: 'Map Off Actor',
    actorBase: mergeActorBaseConfig({
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
    }),
  });
  const offMapUnit = {
    ...baseMapUnit,
    actorBase: mergeActorBaseConfig({
      ...baseMapUnit.actorBase,
      map: mergeActorMapConfig({ enabled: false }),
    }),
  };
  const plainToml = generatePackToml(singleWeaponPack(baseMapUnit));
  const offToml = generatePackToml(singleWeaponPack(offMapUnit));
  const plainFiles = await emitPackFiles(singleWeaponPack(baseMapUnit), {});
  const offFiles = await emitPackFiles(singleWeaponPack(offMapUnit), {});
  const keyList = (files: Map<string, string | Uint8Array>) => [...files.keys()].sort().join(',');
  check(
    'Actor Base exports map placement by default while an explicit off keeps the manifest and files map-free',
    actorMapPlacementActive(baseMapUnit) &&
      !actorMapPlacementActive(offMapUnit) &&
      plainToml.includes('[[components.map_objects]]') &&
      plainToml.includes('weapons/map_off_map.lua') &&
      keyList(offFiles) !== keyList(plainFiles) &&
      offFiles.get('map_off/weapons/map_off.lua') === plainFiles.get('map_off/weapons/map_off.lua') &&
      !offToml.includes('[[components.map_objects]]') &&
      !offToml.includes('weapons/map_off_map.lua') &&
      ![...offFiles.keys()].some((path) => path.includes('_map.lua') || path.includes('/lib/')),
    keyList(offFiles),
  );
  }
}

if (failed > 0) {
  console.error(`${failed} actor base check(s) failed`);
  process.exit(1);
}
console.log('actor base: all checks passed');
