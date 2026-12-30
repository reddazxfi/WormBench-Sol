import {
  canRedo,
  canUndo,
  commitHistory,
  createHistory,
  redoHistory,
  undoHistory,
} from '../src/utils/history';
import { getActiveWeaponModules, lintWeaponConfig } from '../src/utils/weaponPipeline';
import { extractLuaSections } from '../src/utils/luaSections';
import { generateLuaCode } from '../src/utils/luaGenerator';
import { stockDonor, stockDonorBaseline } from '../src/data/stockDonors';
import { DEFAULT_BODY, DEFAULT_DIG, DEFAULT_FIRE, DEFAULT_ROAM } from '../src/data/defaults';
import { DEFAULT_EXPLOSION_EFFECT } from '../src/data/explosionPresets';
import { DEFAULT_CUSTOM_SOUNDS } from '../src/data/soundPresets';
import { DEFAULT_ROLE_ART } from '../src/data/spriteBuilder';
import { DEFAULT_ARMAGEDDON } from '../src/data/armageddon';
import { DEFAULT_BEAM } from '../src/data/beam';
import { DEFAULT_ACTOR_BASE, DEFAULT_ACTOR_FIRING } from '../src/data/actorBase';
import { DEFAULT_FIRE_SEQUENCE } from '../src/data/fireSequence';
import { DEFAULT_MINE_LAUNCH } from '../src/data/mineLaunch';
import { DEFAULT_OWNER_RIDE } from '../src/data/ownerRide';
import type { WeaponProject } from '../src/types/weapon';

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    passed += 1;
    console.log(`ok    ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` (${detail})` : ''}`);
  }
};

function makeProject(patch: Partial<WeaponProject> = {}): WeaponProject {
  const base = stockDonor('grenade') as Partial<WeaponProject>;
  return {
    ...base,
    donorBaseline: stockDonorBaseline('grenade'),
    id: 'test.phase3',
    name: 'Phase3',
    description: '',
    version: '0.1.0',
    author: 'Tester',
    slot: 'grenade',
    based_on: 'grenade',
    panel_icon: 'grenade',
    fireType: 'power',
    specialSubtype: 0,
    teleport: false,
    defaults: { ammo: 3, delay: 0, crateChance: 10, crateType: 'weapon', afterUse: 'retreat' },
    body: { ...DEFAULT_BODY, ...(base.body ?? {}) },
    action: base.action ?? 'bounce',
    burst: base.burst ?? 'nothing',
    roamConfig: { ...DEFAULT_ROAM },
    digConfig: { ...DEFAULT_DIG },
    fireConfig: { ...DEFAULT_FIRE },
    missileSprite: {
      enabled: false,
      mode: 'stock',
      stockSprite: 'grenade',
      sheet: '',
      anim: 'rotation',
      frames: 1,
      fps: 15,
      animSpeed: 1,
      spinRate: 1,
      scale: 1,
      mirror: true,
      z: 5,
      animate: false,
      spin: true,
      hideStock: true,
    },
    bitFlight: { ...DEFAULT_ROLE_ART },
    behaviorArt: {},
    ribbonTrail: {
      enabled: false,
      max: 12,
      every: 2,
      vanish: 2,
      coreWidth: 8,
      glowWidth: 13,
      noise: 0,
      rainbow: false,
      color: '#ffffff',
      target: 'main',
    },
    explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT },
    customSounds: { ...DEFAULT_CUSTOM_SOUNDS },
    extraDependencies: [],
    hold: {
      enabled: false,
      sheet: '',
      handType: 'mid',
      handRadius: 10,
      weapRadius: -8,
      weapRotation: 0,
      scale: 1,
      handScale: 1,
      frames: 1,
      fps: 15,
      animate: false,
      drawHand: true,
      keepWhileFiring: false,
      thrown: true,
      putAway: false,
      handRad: 10,
      handRadLower: 0,
      handRadUpper: 0,
      aimClamp: { enabled: false, up: 60, down: 60 },
    },
    packArt: {},
    customSprites: {},
    recordOverrides: {},
    enableCustomLua: false,
    useWepFile: false,
    ...patch,
  };
}

// 1. History stack
{
  const fileRef = new File(['png'], 'sprite.png', { type: 'image/png' });
  let h = createHistory({ n: 0, f: fileRef });
  check('initial history cannot undo or redo', !canUndo(h) && !canRedo(h));

  h = commitHistory(h, { n: 1, f: fileRef }, { coalesceKey: 'edit', now: 100 });
  h = commitHistory(h, { n: 2, f: fileRef }, { coalesceKey: 'edit', now: 250 });
  check('rapid edits with same coalesceKey fold into one step', h.past.length === 1 && h.present.n === 2);

  h = commitHistory(h, { n: 3, f: fileRef }, { coalesceKey: 'edit', now: 1200 });
  check('edits after coalesceMs push a new step', h.past.length === 2 && h.present.n === 3);

  h = undoHistory(h);
  check('undo restores previous state and preserves File identity', h.present.n === 2 && h.present.f === fileRef && canRedo(h));

  h = redoHistory(h);
  check('redo moves forward cleanly', h.present.n === 3 && !canRedo(h));

  h = undoHistory(h);
  h = commitHistory(h, { n: 99, f: fileRef }, { now: 2000 });
  check('branch commit clears future', !canRedo(h) && h.present.n === 99);

  let capped = createHistory(0);
  for (let i = 1; i <= 10; i += 1) {
    capped = commitHistory(capped, i, { maxPast: 3, now: i * 1000 });
  }
  check('maxPast caps undo history length', capped.past.length === 3 && capped.past[0] === 7);
}

// 2. Active modules & config lint warnings
{
  const plain = makeProject();
  check('plain grenade reports zero active modules and zero warnings',
    getActiveWeaponModules(plain).length === 0 && lintWeaponConfig(plain).length === 0);

  const leaky = makeProject({
    fireType: 'power',
    beam: { ...DEFAULT_BEAM, enabled: true },
    mineLaunch: { ...DEFAULT_MINE_LAUNCH, enabled: true },
    fireSequence: { ...DEFAULT_FIRE_SEQUENCE, enabled: true },
  });
  const mods = getActiveWeaponModules(leaky);
  const beamMod = mods.find((m) => m.id === 'beam');
  const warnings = lintWeaponConfig(leaky);
  check(
    'hidden beam carryover is flagged with disablePatch',
    !!beamMod?.hiddenByMode && beamMod.disablePatch.beam?.enabled === false &&
      warnings.some((w) => w.id === 'hidden_carryover_beam' && w.fixPatch !== undefined),
  );
  check(
    'mineLaunch + fireSequence emits conflict warning with fixPatch',
    warnings.some((w) => w.id === 'mine_hides_fire_sequence' && w.fixPatch?.fireSequence?.enabled === false),
  );

  const actorWarn = makeProject({
    actorBase: {
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      firing: {
        ...DEFAULT_ACTOR_FIRING,
        enabled: true,
        emptySound: 77,
        ammoPerTurn: 0,
        maxVolleys: 0,
        payloads: [
          { ...DEFAULT_ACTOR_FIRING.payloads[0], weight: 0 },
          { ...DEFAULT_ACTOR_FIRING.payloads[0], id: 'slot-2', weight: 0 },
        ],
      },
    },
  });
  const actorWarnings = lintWeaponConfig(actorWarn);
  check(
    'actor firing warns on emptySound with unlimited ammo and all-zero weights',
    actorWarnings.some((w) => w.id === 'actor_empty_sound_unlimited') &&
      actorWarnings.some((w) => w.id === 'actor_zero_weights'),
  );
}

// 3. Lua section extractor
{
  const armaProj = makeProject({
    fireType: 'special',
    specialSubtype: 19,
    recordOverrides: { 'utility.effect': 'scripted' },
    armageddon: { ...DEFAULT_ARMAGEDDON, enabled: true },
  });
  const armaIds = new Set(extractLuaSections(generateLuaCode(armaProj)).map((s) => s.id));
  check('extractLuaSections finds requires, claim, armageddon',
    armaIds.has('requires') && armaIds.has('claim') && armaIds.has('armageddon'), [...armaIds].join(','));

  const rideProj = makeProject({
    ownerRide: { ...DEFAULT_OWNER_RIDE, enabled: true, mode: 'ride' },
  });
  const rideIds = new Set(extractLuaSections(generateLuaCode(rideProj)).map((s) => s.id));
  check('extractLuaSections finds owner_ride', rideIds.has('owner_ride'), [...rideIds].join(','));

  const beamProj = makeProject({
    fireType: 'beam',
    beam: { ...DEFAULT_BEAM, enabled: true },
  });
  const beamIds = new Set(extractLuaSections(generateLuaCode(beamProj)).map((s) => s.id));
  check('extractLuaSections finds beam section', beamIds.has('beam'), [...beamIds].join(','));
}

console.log(`\nphase3 utils: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
