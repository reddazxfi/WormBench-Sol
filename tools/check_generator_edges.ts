/**
 * Generator edge cases a user's own data can reach. No server, exits 1 on a
 * failure.
 *
 *   bun run tools/check_generator_edges.ts
 *
 * Three of them, each one a bug that was found by the audit and could be hit
 * again by an import:
 *
 *  - an **array** in `recordExtra` used to be written as `= nil` and lost;
 *  - a **non-identifier key** used to be written as `rec.["k"]`, which is a Lua
 *    syntax error, so the whole weapon module failed to compile;
 *  - `parseCustomLua` counted `end`/`if`/`for` inside comments and strings, so a
 *    custom `on_explode` with "the end" in a comment was truncated and the rest
 *    of the snippet was emitted as broken Lua.
 */
import { DEFAULT_ARMAGEDDON } from '../src/data/armageddon';
import {
  DEFAULT_ACTOR_BASE,
  DEFAULT_ACTOR_FIRING,
  DEFAULT_ACTOR_FIRING_SLOT,
  DEFAULT_ACTOR_SOUNDS,
  mergeActorMapConfig,
} from '../src/data/actorBase';
import {
  parseCustomLua,
  hookBodyOf,
  autoDependenciesForProject,
  generateActorMapEntry,
  generateLuaCode,
  generateModToml,
  generatePackToml,
  customSoundPath,
  meleeSoundPath,
  flightTrailSheetPath,
} from '../src/utils/luaGenerator';
import { DEFAULT_ROLE_ART, DEFAULT_DIG_ROLE_ART, DEFAULT_FLIGHT_SWAP } from '../src/data/spriteBuilder';
import { DEFAULT_CLUSTLET, DEFAULT_ROAM } from '../src/data/defaults';
import { stockDonor, stockDonorBaseline } from '../src/data/stockDonors';
import { DEFAULT_BODY } from '../src/data/defaults';
import { getStockPanelPosition } from '../src/data/stockWeapons';
import { DEFAULT_MELEE } from '../src/data/melee';
import { DEFAULT_EMITTER, DEFAULT_EMITTER_RING, DEFAULT_EMITTER_TRAIL } from '../src/data/emitter';
import { DEFAULT_EXPLOSION_EFFECT, EXPLOSION_PRESETS } from '../src/data/explosionPresets';
import { DEFAULT_OWNER_RIDE } from '../src/data/ownerRide';
import { DEFAULT_DIG_LAND } from '../src/data/digLand';
import { DEFAULT_AIRSTRIKE } from '../src/data/airstrike';
import { DEFAULT_FIRE_SEQUENCE, supportsFireSequence } from '../src/data/fireSequence';
import { DEFAULT_BEAM, applyBeamHoldDefaults, isHoldFireModeUnmodified } from '../src/data/beam';
import { DEFAULT_TERRAIN_STAMP } from '../src/data/terrainStamp';
import { DEFAULT_FLIGHT_TRAIL } from '../src/data/flightTrail';
import { DEFAULT_MUZZLE_FLASH } from '../src/data/muzzleFlash';
import { DEFAULT_COLLISION_EFFECT, DEFAULT_COLLISION_IMPACT } from '../src/data/collisionEffects';
import { scanLua } from '../src/utils/modLib/luaTable';
import { splitModule } from '../src/utils/modLib/splitModule';
import { ownOutputOf } from '../src/utils/modLib/ownOutput';
import { checkLua } from '../src/utils/luaCheck';
import { parseWepBinary } from '../src/utils/wepParser';
import { DEFAULT_IMPORT_HOLD, readBundleFeatures } from '../src/utils/modLib/importFeatures';
import { weaponBundlePart } from '../src/utils/packExporter';
import { normalizeTintHex, parseHexColour } from '../src/utils/sheetTint';
import { burstFade, emitterReachWidths, emitterTrailWidths } from '../src/utils/previewSettings';
import { commitStockSprite } from '../src/data/stockSprites';
import type { WeaponProject } from '../src/types/weapon';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failed += 1;
};

const makeProject = (patch: Partial<WeaponProject> = {}): WeaponProject => {
  const base = stockDonor('grenade') as Partial<WeaponProject>;
  return {
    ...(base as WeaponProject),
    id: 'wfws.check.edges',
    name: 'Edges',
    based_on: 'stock.grenade',
    defaults: { ammo: 1, delay: 0, crateChance: 0, crateType: 'weapon', afterUse: 'end' },
    fireType: 'power',
    hold: { enabled: false } as WeaponProject['hold'],
    donorBaseline: stockDonorBaseline('grenade'),
    body: { ...DEFAULT_BODY, ...(base.body ?? {}) },
    action: 'bounce',
    burst: 'nothing',
    customSprites: {},
    recordOverrides: { ...(base.recordOverrides ?? {}) },
    ...patch,
  } as WeaponProject;
};

// ---- ctx.option settings: declared in the manifest, valued in the manifest ---
{
  // `ctx.option` is a load contract: an undeclared key raises `"<id> has no
  // option <key>"`, so the declarations are written back verbatim. An export
  // ships no profile, so the author's value is written as the declared
  // `default`: that is what `ctx.option` returns until a player's own profile
  // sets something else.
  const project = makeProject({
    customSprites: {},
    options: [
      {
        key: 'direction',
        kind: 'choice',
        label: 'After a collision',
        description: 'Keeps charging, turns around, or rolls a direction.',
        choices: ['straight', 'opposite', 'random'],
        default: 'straight',
      },
      { key: 'charges', kind: 'int', min: 1, max: 5, default: 3, data: true },
      { key: 'trail', kind: 'bool', default: true, fromBool: undefined },
    ],
  });
  const toml = generateModToml(project);
  const order = toml.indexOf('key = "direction"');
  const second = toml.indexOf('key = "charges"');
  const third = toml.indexOf('key = "trail"');
  check(
    'every declared option is written back in order, after the component',
    toml.indexOf('[[components.options]]') > toml.indexOf('default_position') &&
      order > 0 &&
      order < second &&
      second < third,
    `direction ${order}, charges ${second}, trail ${third}`,
  );
  check(
    'a choice keeps its list and default',
    toml.includes('choices = ["straight", "opposite", "random"]') && toml.includes('default = "straight"'),
  );
  check(
    'an int keeps its range',
    toml.includes('min = 1') && toml.includes('max = 5') && toml.includes('default = 3'),
  );
  check('data = true is written, because it makes the option a record field', toml.includes('data = true'));
  check(
    'a bool default is a TOML boolean',
    toml.includes('type = "bool"\ndefault = true'),
    toml.slice(toml.lastIndexOf('[[components.options]]')),
  );
  const changed = makeProject({
    customSprites: {},
    options: [
      { key: 'direction', kind: 'choice', choices: ['straight', 'opposite'], default: 'straight', value: 'opposite' },
      { key: 'trail', kind: 'bool', default: true, value: false },
    ],
  });
  const changedToml = generateModToml(changed);
  check(
    'an edited value becomes the declared default',
    changedToml.includes('choices = ["straight", "opposite"]') &&
      changedToml.includes('default = "opposite"') &&
      !changedToml.includes('default = "straight"'),
    changedToml.slice(changedToml.indexOf('[[components.options]]')),
  );
  check(
    'and a bool edit is a TOML boolean default',
    changedToml.includes('type = "bool"\ndefault = false'),
    changedToml.slice(changedToml.lastIndexOf('[[components.options]]')),
  );
  check(
    'a value equal to the default declares it once, unchanged',
    generateModToml(
      makeProject({
        customSprites: {},
        options: [{ key: 'trail', kind: 'bool', default: true, value: true }],
      }),
    ).includes('type = "bool"\ndefault = true'),
  );
}

// ---- recordExtra: arrays survive, keys stay valid Lua ---------------------
{
  const project = makeProject();
  project.recordExtra = {
    missile: { some_list: [1, 2, 3], nested: [{ a: 1 }, { b: 2 }] },
    'weird-key': { x: 1 },
  } as unknown as WeaponProject['recordExtra'];
  const lines = generateLuaCode(project).split('\n');
  const text = lines.join('\n');

  check(
    'a list in recordExtra is written as a table',
    text.includes('rec.missile.some_list = { 1, 2, 3 }'),
    lines.find((l) => l.includes('some_list')) ?? 'no line',
  );
  check(
    'a list of tables is written as tables',
    text.includes('rec.missile.nested = { { a = 1 }, { b = 2 } }'),
    lines.find((l) => l.includes('nested')) ?? 'no line',
  );
  check(
    'no recordExtra value is dropped as nil',
    !/rec\.[\w."']+ = nil$/.test(text),
    lines.find((l) => / = nil$/.test(l)) ?? '',
  );
  check(
    'a quoted key uses brackets, not `rec.[`',
    text.includes('rec["weird-key"].x = 1'),
    lines.find((l) => l.includes('weird')) ?? 'no line',
  );
  check(
    'no `rec.[` anywhere (invalid Lua)',
    !text.includes('rec.['),
    lines.find((l) => l.includes('rec.[')) ?? '',
  );
}

// ---- parseCustomLua: comments and strings are not blocks ------------------
{
  const snippet = [
    'on_explode = function(ev)',
    '  -- the end of it, honestly; if only',
    '  local label = "if you see this, do not stop"',
    '  wa.explosion(ev.x, ev.y, 40)',
    'end',
    '',
    'local extra = 1',
  ].join('\n');
  const parsed = parseCustomLua(snippet);
  check(
    'the body keeps its last real statement',
    parsed.onExplodeBody.includes('wa.explosion(ev.x, ev.y, 40)'),
    parsed.onExplodeBody.replace(/\n/g, ' | '),
  );
  check(
    'the body stops at the function end',
    !parsed.onExplodeBody.includes('local extra'),
    parsed.onExplodeBody.replace(/\n/g, ' | '),
  );
  check('the rest of the snippet survives', parsed.remainingSnippet.includes('local extra = 1'));
  check('the comment stays out of the rest', !parsed.remainingSnippet.includes('the end of it'));
}

// ---- a template the engine does not know writes no copy_from -------------
// The engine refuses the whole bundle for `stock.<unknown>`, so one typo took
// every other weapon down with it. An unknown slot now writes the record
// without a template instead.
{
  const known = generateLuaCode(makeProject());
  check(
    'a real template is still written',
    known.includes('copy_from = "stock.grenade"'),
    'a known donor lost its copy_from',
  );
  const unknown = generateLuaCode(makeProject({ based_on: 'stock.famas' }));
  check(
    'an unknown template is not written',
    !/^\s*copy_from = /m.test(unknown),
    unknown.split(String.fromCharCode(10)).find((l) => /copy_from = /.test(l)) ?? 'no assignment',
  );
  check(
    'and the Lua says why',
    unknown.includes("isn't a stock weapon"),
    'the fallback is silent',
  );
}

// ---- a commented-out on_explode is not a declaration ---------------------
{
  const snippet = ['-- on_explode = function(ev) end', 'local x = 1'].join('\n');
  const parsed = parseCustomLua(snippet);
  check('a commented-out on_explode is not extracted', !parsed.hasOnExplode);
  check(
    'and the snippet passes through untouched',
    parsed.remainingSnippet.includes('local x = 1'),
  );
}

// ---- the launch WAV rides WEAPON_RELEASED (or inside an existing on_fire) -
{
  // Claiming `on_fire` replaces WA's shot dispatch, so a normal weapon plays
  // its launch WAV from `wa.on.worm_message` filtered to `WEAPON_RELEASED`.
  const wav = new File([new Uint8Array([82, 73, 70, 70])], 'launch.wav', { type: 'audio/wav' });
  const asset = { file: wav, fileName: 'launch.wav', previewUrl: '', size: 4 };
  const plain = makeProject({
    customSounds: {
      launchEnabled: true,
      launch: asset,
      launchPriority: 10,
      explosionEnabled: false,
      explosionPriority: 8,
      shotEnabled: false,
      shotEvery: 1,
      shotPriority: 8,
      intervalEnabled: false,
      intervalMs: 400,
      intervalDelayMs: 0,
      intervalLimit: 0,
      intervalPriority: 8,
    },
  });
  const launchPath = customSoundPath(plain, 'launch')!;
  const text = generateLuaCode(plain);
  check(
    'a standalone launch WAV does not emit on_fire (which would eat WA shot)',
    !text.includes('on_fire = function') &&
      text.includes('local LAUNCH_SOUND = {') &&
      text.includes(`path = "${launchPath}",`) &&
      text.includes('wa.msg.WEAPON_RELEASED'),
    text.split(String.fromCharCode(10)).find((l) => l.includes('on_fire') || l.includes('LAUNCH_SOUND')) ?? 'no play',
  );
  check(
    'and its path is declared in the claim sounds list',
    text.includes(`sounds = { "${launchPath}" },`),
    'the engine would have nothing to load',
  );

  // Commented `-- on_fire =` must not disable the launch WAV or fireSequence.
  const commentedOut = {
    ...plain,
    enableCustomLua: true,
    customLuaSnippet: '-- on_fire = function(ev) end',
  };
  const commentedText = generateLuaCode(commentedOut);
  check(
    'a commented -- on_fire does not suppress the launch WAV',
    commentedText.includes('local LAUNCH_SOUND = {') && commentedText.includes(`sounds = { "${launchPath}" },`),
  );

  // An author's own `on_fire` owns the trigger: keeping launch WAV out avoids conflict.
  const hand = {
    ...plain,
    enableCustomLua: true,
    customLuaSnippet: 'on_fire = function(ev) wa.sound.play(ev.worm, "sounds/x/y.wav", 8) end',
  };
  const handText = generateLuaCode(hand);
  check(
    'a custom on_fire keeps the launch WAV out of the file',
    !handText.includes(launchPath),
    'two on_fire keys, one of them silently lost',
  );

  // Sequential fire already owns `on_fire`; the launch play goes inside it, so a
  // burst reports the trigger once instead of once per shot.
  const seq = makeProject({
    customSounds: plain.customSounds,
    fireSequence: {
      enabled: true,
      mode: 'missiles',
      count: 3,
      delay: 6,
      speed: 20,
      standoff: 6,
      spreadX: 0,
      spreadY: 0,
      offsetX: 0,
      offsetY: 0,
      liveAim: false,
      cancelOnWeaponChange: true,
    },
  } as Partial<WeaponProject>);
  const seqText = generateLuaCode(seq);
  const fireAt = seqText.indexOf('on_fire = function(ev)');
  // The path is also in the claim's `sounds` list, which comes first; the play
  // call itself is what has to sit inside the trigger.
  const playAt = seqText.indexOf(`wa.sound.play(ev.worm, "${launchPath}"`);
  const firingAt = seqText.search(/firing\.(?:sequence|launch)\(ev,/);
  check(
    'a burst plays the launch WAV inside its own on_fire',
    fireAt >= 0 && playAt > fireAt && firingAt > playAt && !seqText.includes('LAUNCH_SOUND'),
    playAt < 0 ? 'no play' : 'the play is outside the trigger',
  );
}

// ---- a melee strike's uploaded WAV ---------------------------------------
{
  // The swing plays the file by path, so the path has to be declared in the
  // claim's `sounds` list and the native id must step aside (a WAV wins).
  const wav = new File([new Uint8Array([82, 73, 70, 70])], 'hit.wav', { type: 'audio/wav' });
  const melee = makeProject({
    fireType: 'melee',
    hold: { enabled: true } as WeaponProject['hold'],
    aimClip: {
      enabled: true,
      ticks: 16,
      keys: [],
      echo: { enabled: false, count: 0, every: 1, fade: 0.6, blend: 'alpha' },
    } as WeaponProject['aimClip'],
    melee: {
      ...DEFAULT_MELEE,
      enabled: true,
      hitSound: {
        id: 96,
        priority: 16,
        file: { file: wav, fileName: 'hit.wav', previewUrl: '', size: 4 },
      },
      missSound: { id: 96, priority: 8 },
    },
  });
  const text = generateLuaCode(melee);
  const hitPath = meleeSoundPath(melee, 'hit')!;
  const rows = text.split(String.fromCharCode(10));
  check(
    'a melee WAV is played by path and its id steps aside',
    text.includes(`hit_wav = "${hitPath}"`) && !rows.some((l) => /^\s*hit_sound = /.test(l)),
    rows.find((l) => l.includes('hit_')) ?? 'no row',
  );
  check(
    'and the strike WAV is declared in the claim sounds list',
    rows.some((l) => l.startsWith('      sounds = {') && l.includes(hitPath)),
    'the engine would have nothing to play',
  );
  check(
    'the whiff keeps its native id and no priority row',
    rows.some((l) => /^\s*miss_sound = 96,$/.test(l)) &&
      !rows.some((l) => l.includes('miss_priority')),
    'the default 8 needs no row',
  );
}

// ---- melee: a swing always exists, and a strike owns its lift ------------
{
  // `sb.hold` builds the strike only when there is a clip, and the Swing
  // handler (which owns the Space edge) only runs when there is one: `melee`
  // with no keys was a weapon whose Space press did nothing. The panel refuses
  // to delete the last key, an imported bundle does not.
  const noKeys = makeProject({
    fireType: 'melee',
    hold: { enabled: true } as WeaponProject['hold'],
    aimClip: {
      enabled: true,
      ticks: 16,
      keys: [],
      echo: { enabled: false, count: 0, every: 1, fade: 0.6, blend: 'alpha' },
    } as WeaponProject['aimClip'],
    melee: { ...DEFAULT_MELEE, enabled: true },
  });
  const empty = generateLuaCode(noKeys);
  const emptyRows = empty.split(String.fromCharCode(10));
  const keyT = Number(/\{ t = (\d+), angle = 0,/.exec(empty)?.[1]);
  const hitFrame = Number(/hit_frame = (\d+),/.exec(empty)?.[1]);
  check(
    'a melee weapon with no clip keys still exports a swing',
    /^\s*swing = \{$/m.test(empty) && Number.isFinite(keyT),
    emptyRows.filter((l) => /swing|t = /.test(l)).join(' | ') || 'no swing at all',
  );
  check(
    'its single key sits on the strike frame, so the hit can land',
    keyT === hitFrame && Number.isFinite(hitFrame),
    `key at ${keyT}, hit frame ${hitFrame}`,
  );
  check(
    'and the file says why it invented that key',
    empty.includes('one pose at the strike frame'),
  );
  check('the strike is emitted with it', empty.includes('melee = {'));
  check(
    'the baseline strike follows the aim, not the clip angle',
    empty.includes('follow_swing = false'),
    empty.split(String.fromCharCode(10)).find((l) => l.includes('follow_swing')) ?? 'missing',
  );
  check(
    'the baseline strike throws the 12/8 default',
    empty.includes('push = { x = 12, y = 8 },'),
    empty.split(String.fromCharCode(10)).find((l) => l.includes('push = ')) ?? 'missing',
  );
  check(
    'a melee swing never ends the turn by zeroing its clock',
    !empty.includes('finish = "end_turn"'),
  );
  check(
    'single-hit melee emits damage alongside hit_frame and omits default targets',
    empty.includes('damage = 20,') && !empty.includes('targets = {'),
  );

  const customTargets = makeProject({
    fireType: 'melee',
    hold: { enabled: true } as WeaponProject['hold'],
    melee: {
      ...DEFAULT_MELEE,
      enabled: true,
      kind: 'taze',
      hitTargets: { worms: false, actors: true, mines: true, crates: true, oil: false },
    },
  });
  const customTargetsLua = generateLuaCode(customTargets);
  check(
    'non-default melee hitTargets emit targets table and taze emits hit_kind',
    customTargetsLua.includes(
      'targets = { worms = false, actors = true, mines = true, crates = true, oil = false },',
    ) && customTargetsLua.includes('hit_kind = "taze",'),
  );

  // A listed strike that throws flat used to omit `lift`, and `hold_melee_hits`
  // reads a missing key as the weapon's `lift`: the second strike of a combo was
  // thrown with the first one's.
  const combo = makeProject({
    fireType: 'melee',
    hold: { enabled: true } as WeaponProject['hold'],
    aimClip: {
      enabled: true,
      ticks: 16,
      keys: [{ t: 8, angle: 0, dx: 0, dy: 0, scale: 1, alpha: 1, ease: 'out_quad' }],
      echo: { enabled: false, count: 0, every: 1, fade: 0.6, blend: 'alpha' },
    } as WeaponProject['aimClip'],
    melee: {
      ...DEFAULT_MELEE,
      enabled: true,
      // This case is about a combo that throws along the aim, where each strike
      // carries its own `power`; the default throw is the literal 12/8 instead.
      pushMode: 'aim',
      lift: 5,
      hits: [
        { frame: 8, damage: 10, power: 2, lift: 5 },
        { frame: 16, damage: 12, power: 4, lift: 0 },
      ],
    },
  });

// ---- a custom body is marked as not generated ----------------------------
{
  // `checkLua` answers "did the editor generate this" from these two comment
  // lines, so the generator has to write exactly one pair per custom body, around
  // the body and nothing else. A missing pair leaves a carried `start_vortex`
  // reading as a generated line; a duplicate makes a re-import nest them.
  const nl = String.fromCharCode(10);
  const carried = makeProject({
    enableCustomLua: true,
    customLuaSnippet: `on_explode = { on = function(ev)${nl}  start_vortex(ev.x, ev.y, ev.worm)${nl}end }`,
  });
  const text = generateLuaCode(carried);
  const lines = text.split(nl);
  const open = lines.filter((l) => l.includes('not generated by the editor')).length;
  const close = lines.filter((l) => /^\s*-- end not generated\s*$/.test(l)).length;
  check('one marker pair around the custom body', open === 1 && close === 1, `open ${open}, close ${close}`);
  const openAt = lines.findIndex((l) => l.includes('not generated by the editor'));
  check(
    'the body sits between the markers',
    lines[openAt + 1]?.trim() === 'start_vortex(ev.x, ev.y, ev.worm)' &&
      /^\s*-- end not generated\s*$/.test(lines[openAt + 2] ?? ''),
    lines.slice(openAt, openAt + 3).join(' / '),
  );
  check(
    'a weapon with no custom body writes no marker',
    !generateLuaCode(makeProject()).includes('not generated by the editor'),
  );
}

  const twice = generateLuaCode(combo).split(String.fromCharCode(10));
  check(
    'every listed strike writes its own lift, zero included',
    twice.some((l) => /^\s*\{ frame = 16, damage = 12, power = 4, lift = 0 \},$/.test(l)),
    twice.find((l) => l.includes('frame = 16')) ?? 'no second strike',
  );
}

// ---- the emitter ---------------------------------------------------------
// PX's effect manager is an actor with a follow closure, so what matters is
// which closer the generator writes: a muzzle emitter is moved from
// `worm_message` filtered to `FRAME_FINISH` (scanning `wa.worms.all()` for the
// turn worm so standing still to aim still spawns it before Space), a round
// emitter latches each missile frame, and a family with no missile must never
// be given one.
{
  const ring = { ...DEFAULT_EMITTER_RING, enabled: true };
  const muzzle = generateLuaCode(
    makeProject({ emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'muzzle', ring } }),
  );
  check(
    'a muzzle emitter moves on FRAME_FINISH for the turn worm',
    muzzle.includes('wa.on.worm_message(function()') &&
      muzzle.includes('wa.msg.FRAME_FINISH') &&
      muzzle.includes('wa.worms.all()') &&
      muzzle.includes('EMITTER:move_to(x, y)'),
  );
  check(
    'by default it only shows while the worm is aiming',
    muzzle.includes('local held = w and w.weapon == ctx.id and (w.aiming)') &&
      !muzzle.includes('w.state == "firing"'),
  );
  const keepFiringMuzzle = generateLuaCode(
    makeProject({
      hold: { ...makeProject().hold, keepWhileFiring: true },
      emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'muzzle' },
    }),
  );
  check(
    'with keepWhileFiring on it also stays through firing/fired frames',
    keepFiringMuzzle.includes('w.aiming or w.state == "firing" or w.state == "fired"'),
  );
  check(
    'and it spawns an independent emitter per round without dropping the aim emitter',
    muzzle.includes('EMITTER_ROUNDS[m.id]') &&
      muzzle.includes('emitter_round(m.id)') &&
      !muzzle.includes('EMITTER_CARRIED') &&
      muzzle.includes('wa.on.missile_frame(function(m)'),
  );
  check(
    'the hand-off writes no on_fire',
    !muzzle.includes('on_fire = function'),
    'a claim on_fire replaces WA\'s shot, so the round was never fired',
  );
  check('the ring is emitted bent', muzzle.includes('ellipse = { 1, 1 }'));
  check('a round follower is written per round', muzzle.includes('local function emitter_round(id)'));

  const round = generateLuaCode(
    makeProject({ emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'round' } }),
  );
  check(
    'a round emitter starts on the missile',
    round.includes('emitter_start(m.x, m.y, w,') &&
      round.includes('wa.on.missile_frame(function(m)'),
  );
  check('and needs no muzzle hook', !round.includes('wa.on.body_move') && !round.includes('wa.on.worm_message'));

  const noCarry = generateLuaCode(
    makeProject({ emitter: { ...DEFAULT_EMITTER, enabled: true, carry: false } }),
  );
  check(
    'carry off keeps the emitter an aiming effect',
    !noCarry.includes('EMITTER_ROUNDS') && !noCarry.includes('on_fire = function'),
    'an on_fire or round tracker was written for an emitter that never leaves the muzzle',
  );

  // Placed mines attach their `round` anchor via `on_place` + `fx.tracker{ group = wa.mines }`,
  // while tools with no spawned entity (`point`) fall back to the muzzle anchor.
  const mine = makeProject({
    fireType: 'drop',
    body: { ...DEFAULT_BODY, fuse: false },
    emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'round' },
  });
  const mineLua = generateLuaCode(mine);
  check(
    'a placed mine emits an on_place wa.mines tracker for the round anchor',
    mineLua.includes('on_place = { on = function(ev)') &&
      mineLua.includes('group = wa.mines') &&
      !mineLua.includes('EMITTER_ROUNDS'),
    'expected on_place + group = wa.mines tracker for placed mine round anchor',
  );
  const pointTool = makeProject({
    fireType: 'cursor',
    teleport: true,
    emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'round' },
  });
  const pointLua = generateLuaCode(pointTool);
  check(
    'a point tool without missiles falls back to the muzzle',
    pointLua.includes('emitter_muzzle(') && !pointLua.includes('EMITTER_ROUNDS'),
    'the round anchor was emitted for a family with no missile or mine',
  );

  // The muzzle anchor on that same mine still may not spawn round emitters
  // for rounds that never exist.
  const mineCarry = makeProject({
    fireType: 'drop',
    body: { ...DEFAULT_BODY, fuse: false },
    emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'muzzle', carry: true },
  });
  const mineCarryLua = generateLuaCode(mineCarry);
  check(
    'a mine keeps its carry on the muzzle',
    !mineCarryLua.includes('EMITTER_ROUNDS') &&
      !mineCarryLua.includes('EMITTER_CARRIED') &&
      !mineCarryLua.includes('on_fire = function'),
    'the emitter spawned round trackers for a placed mine that never fires a missile',
  );

  // The emitter's own ribbon needs `fx.install{ trail = true }`, which calls
  // `trail.install()` and registers the hook that draws the ribbon. This is
  // independent of the projectile trail card.
  const ribbonOnly = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        trail: { ...DEFAULT_EMITTER_TRAIL, enabled: true },
      },
    }),
  );
  check(
    'an emitter ribbon installs the trail module',
    /fx\.install\{ trail = true,/.test(ribbonOnly),
    'fx.install disabled the trail, so the emitter ribbon would never be drawn',
  );
  const noRibbon = generateLuaCode(
    makeProject({ emitter: { ...DEFAULT_EMITTER, enabled: true } }),
  );
  check(
    'and nothing asks for it without one',
    /fx\.install\{ trail = false,/.test(noRibbon),
    'the trail module was installed for a weapon with no ribbon at all',
  );

  const projectileTrailOnly = generateLuaCode(
    makeProject({
      ribbonTrail: { enabled: true, max: 10, every: 1, vanish: 2, coreWidth: 3, glowWidth: 6, color: '#ffffff', target: 'main', noise: 0, rainbow: false },
      emitter: { ...DEFAULT_EMITTER, enabled: false, trail: { ...DEFAULT_EMITTER_TRAIL, enabled: false } },
    }),
  );
  check(
    'projectile ribbon installs without enabling the emitter',
    /fx\.install\{ trail = true,/.test(projectileTrailOnly) &&
      projectileTrailOnly.includes('local TRAIL = {') &&
      !projectileTrailOnly.includes('local function emitter_for(') &&
      !projectileTrailOnly.includes('trail.install()'),
    'the round trail was coupled to the emitter actor',
  );

  const emitterTrailOnly = generateLuaCode(
    makeProject({
      ribbonTrail: { enabled: false, max: 12, every: 2, vanish: 2, coreWidth: 8, glowWidth: 13, color: '#ffffff', target: 'main', noise: 0, rainbow: false },
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        trail: { ...DEFAULT_EMITTER_TRAIL, enabled: true },
      },
    }),
  );
  check(
    'emitter ribbon installs without enabling the projectile ribbon',
    /fx\.install\{ trail = true,/.test(emitterTrailOnly) &&
      emitterTrailOnly.includes('local function emitter_for(') &&
      !emitterTrailOnly.includes('local TRAIL = {'),
    'the emitter ribbon enabled a projectile trail sampler',
  );

  const tracking = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        ring: { ...DEFAULT_EMITTER_RING, enabled: true, track: true },
      },
    }),
  );
  check(
    'a tracking ring writes track = true in its ring table',
    /ring = \{[\s\S]{0,400}track = true,/.test(tracking),
    'the ring table lost its heading tracking',
  );

  const radialMuzzle = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        anchor: 'muzzle',
        offsetX: 28,
        offsetY: 6,
        radialAngle: 15,
      },
    }),
  );
  check(
    'radialAngle and offsetY emit facing-symmetric radial muzzle math',
    radialMuzzle.includes('local a = (w.aim or 0.5) * math.pi + 0.2618') &&
      radialMuzzle.includes('return w.x + dx * 28 + w.facing * c * 6,') &&
      radialMuzzle.includes('w.y + dy * 28 - s * 6'),
    'emitter_muzzle did not emit radial angle or facing-symmetric side offset',
  );

  // Projectile Exclusive disables muzzle aiming emission while keeping fired
  // projectile emission active, unless the family has no projectile at all.
  const projExcl = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        anchor: 'muzzle',
        projectileExclusive: true,
        posX: 12,
        posY: -6,
        ring: { ...DEFAULT_EMITTER_RING, enabled: true, angle: 0, track: false },
      },
    }),
  );
  check(
    'projectileExclusive omits muzzle aim handler and emits projectile tracker',
    projExcl.includes('projectile_exclusive = true,') &&
      !projExcl.includes('emitter_muzzle(') &&
      !projExcl.includes('wa.on.worm_message') &&
      projExcl.includes('EMITTER_ROUNDS') &&
      projExcl.includes('wa.on.missile_frame') &&
      projExcl.includes('emitter_start(m.x + 12, m.y - 6, w,'),
    'projectileExclusive either kept muzzle aim code or dropped projectile tracking',
  );
  check(
    'followFireAngle is enabled by default for ring projectiles when not tracking velocity',
    projExcl.includes('local function emitter_fire_angle(w)') &&
      projExcl.includes('spec.ring.angle = emitter_fire_angle(owner) + (spec.ring.angle or 0)') &&
      !projExcl.includes('follow_fire_angle = false,'),
    'default followFireAngle did not orient the ring to owner fire angle',
  );

  const pointProjExcl = generateLuaCode(
    makeProject({
      fireType: 'cursor',
      teleport: true,
      emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'muzzle', projectileExclusive: true },
    }),
  );
  check(
    'a point tool falls back to muzzle even when projectileExclusive is checked',
    pointProjExcl.includes('emitter_muzzle(') && !pointProjExcl.includes('EMITTER_ROUNDS'),
    'a point tool without a missile dropped its emitter completely',
  );

  // Pure positional offsets without radial offsets emit no aim trig in emitter_muzzle.
  const purePosMuzzle = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        anchor: 'muzzle',
        offsetX: 0,
        offsetY: 0,
        radialAngle: 0,
        posX: 12,
        posY: -6,
        followFireAngle: false,
        ring: { ...DEFAULT_EMITTER_RING, enabled: true, speed: 4, track: false },
      },
    }),
  );
  check(
    'pure posX/posY emit direct coordinate offsets without radial trig when radial offsets are zero',
    purePosMuzzle.includes('return w.x + w.facing * 12,\n        w.y - 6') &&
      !purePosMuzzle.includes('local a = (w.aim or 0.5) * math.pi') &&
      purePosMuzzle.includes('return p.x + 12, p.y - 6, p.vx, p.vy'),
    'pure positional offsets emitted radial trig or dropped round offsets',
  );
  check(
    'followFireAngle opt-out emits follow_fire_angle = false and omits emitter_fire_angle',
    purePosMuzzle.includes('follow_fire_angle = false,') &&
      !purePosMuzzle.includes('emitter_fire_angle') &&
      !purePosMuzzle.includes('EMITTER_SPIN'),
    'opt-out followFireAngle still emitted fire angle rotation',
  );

  // Follow owner fire angle with ring spin accumulates EMITTER_SPIN on muzzle ticks.
  const followSpinLua = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        anchor: 'muzzle',
        followFireAngle: true,
        ring: { ...DEFAULT_EMITTER_RING, enabled: true, speed: 4, angle: 15, track: false },
      },
    }),
  );
  check(
    'followFireAngle + nonzero ring speed accumulates EMITTER_SPIN and updates EMITTER.ring.angle',
    followSpinLua.includes('local EMITTER_SPIN = 0') &&
      followSpinLua.includes('EMITTER.ring.angle = emitter_fire_angle(w) + 0.2618 + EMITTER_SPIN'),
    'EMITTER_SPIN accumulation or EMITTER.ring.angle assignment missing',
  );

  // Combined radial + pure positional offsets, plus round-trip re-import check.
  const combinedLua = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        anchor: 'muzzle',
        projectileExclusive: false,
        followFireAngle: false,
        offsetX: 28,
        offsetY: 6,
        radialAngle: 15,
        posX: -10,
        posY: 4,
      },
    }),
  );
  check(
    'radial offsets and pure positional offsets combine cleanly',
    combinedLua.includes('return w.x + dx * 28 + w.facing * c * 6 - w.facing * 10,') &&
      combinedLua.includes('w.y + dy * 28 - s * 6 + 4'),
    'combined radial + pure positional muzzle expression mismatch',
  );

  const parseFeatures = async (luaText: string) => {
    const scan = scanLua(luaText);
    return readBundleFeatures({
      weapon: {
        bundleId: 'x',
        bundleName: 'x',
        bundleDir: '',
        dependencies: [],
        spriteDecls: {},
        componentId: 'x',
        name: 'x',
        modulePath: '',
        source: scan.calls['wa.weapons.replace'],
      },
      files: [],
      moduleText: luaText,
      mappedPackArt: {},
      digging: false,
    });
  };
  const reimportedProjExcl = (await parseFeatures(projExcl)).project.emitter;
  check(
    'round-trip re-import preserves projectileExclusive, default followFireAngle, and posX/posY',
    reimportedProjExcl?.projectileExclusive === true &&
      reimportedProjExcl?.followFireAngle === true &&
      reimportedProjExcl?.posX === 12 &&
      reimportedProjExcl?.posY === -6,
    JSON.stringify(reimportedProjExcl),
  );
  const reimportedCombined = (await parseFeatures(combinedLua)).project.emitter;
  check(
    'round-trip re-import preserves followFireAngle = false alongside radial + pure offsets',
    reimportedCombined?.projectileExclusive === false &&
      reimportedCombined?.followFireAngle === false &&
      reimportedCombined?.offsetX === 28 &&
      reimportedCombined?.offsetY === 6 &&
      Math.round(reimportedCombined?.radialAngle ?? 0) === 15 &&
      reimportedCombined?.posX === -10 &&
      reimportedCombined?.posY === 4,
    JSON.stringify(reimportedCombined),
  );

  const disabledReachLua = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        reach: false,
        color: '#c06040',
      },
    }),
  );
  const importedDisabledReach = (await parseFeatures(disabledReachLua)).project.emitter;
  check(
    'disabled reach stays disabled across import/export',
    disabledReachLua.includes('reach = false,') && importedDisabledReach?.reach === false,
    JSON.stringify(importedDisabledReach),
  );
  check(
    'top-level emitter color survives when reach is disabled',
    importedDisabledReach?.color === '#c06040',
    String(importedDisabledReach?.color),
  );

  const zeroCountLua = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        reach: true,
        reachCount: 0,
      },
    }),
  );
  const importedZeroCount = (await parseFeatures(zeroCountLua)).project.emitter;
  check(
    'enabled reach with zero bolts stays enabled across re-import',
    importedZeroCount?.reach === true && importedZeroCount.reachCount === 0,
    JSON.stringify(importedZeroCount),
  );

  const rainbow = generateLuaCode(
    makeProject({
      emitter: {
        ...DEFAULT_EMITTER,
        enabled: true,
        rainbow: true,
        ring: { ...DEFAULT_EMITTER_RING, enabled: true },
        trail: { ...DEFAULT_EMITTER_TRAIL, enabled: true },
      },
    }),
  );
  const lines = rainbow.split(String.fromCharCode(10));
  const keys = lines.filter((l) => /^\s+rainbow = true,$/.test(l));
  // One switch, on the emitter's own table: `fx.emitter` hands it to the spark,
  // the glow, the reach, the ribbon and the ring that do not set one, which is
  // PX's single `SetRainbowMode`. A per-part key would say the same thing twice.
  check('the emitter rainbow is one switch', keys.length === 1, `${keys.length} rainbow keys`);
  check(
    'and it sits on the emitter, not a part',
    keys.length === 1 && /^ {8}rainbow = true,$/.test(keys[0]),
    JSON.stringify(keys[0] || ''),
  );
  check(
    'a part can still opt out',
    !/rainbow = false,/.test(rainbow),
    'no part writes rainbow = false',
  );
}

// ---- the trail and burst rainbow/noise -----------------------------------
{
  const lua = generateLuaCode(
    makeProject({
      ribbonTrail: {
        enabled: true,
        max: 10,
        every: 1,
        vanish: 2,
        coreWidth: 5,
        glowWidth: 9,
        noise: 3,
        rainbow: true,
        color: '#66ccff',
        target: 'main',
      },
      explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: true, rainbow: true },
    }),
  );
  check('the ribbon writes its crackle noise', /^\s+noise = 3,$/m.test(lua));
  check('the ribbon writes its rainbow', /^\s+rainbow = true,$/m.test(lua));
  check(
    'the burst writes its rainbow',
    /fx\.burst\{[\s\S]{0,600}rainbow = true,/.test(lua),
    'the burst has no rainbow row',
  );
  const plain = generateLuaCode(
    makeProject({
      ribbonTrail: {
        enabled: true,
        max: 10,
        every: 1,
        vanish: 2,
        coreWidth: 5,
        glowWidth: 9,
        noise: 0,
        rainbow: false,
        color: '#66ccff',
        target: 'main',
      },
    }),
  );
  check(
    'a straight trail writes neither key',
    !/^\s+noise = 0,$/m.test(plain) && !/^\s+rainbow = false,$/m.test(plain),
  );
}

// ---- the trail asks the builder who the missile is, in the right order ----
// `sb.flight` and the ribbon trail both register `wa.on.missile_frame`, and the
// engine runs a mod's handlers in registration order. The builder has to decide
// the missile's identity before the trail asks for it, and a burst listed on the
// round's last frame is deliberately undecided for one frame, so the hook waits
// instead of guessing: guessing "not a bit" is what cost every cluster bit its
// ribbon when the trail card was set to "bits only".
{
  const base = makeProject();
  const bitTrail = generateLuaCode(
    makeProject({
      burst: 'clusters',
      missileSprite: { ...base.missileSprite!, enabled: true, mode: 'custom', anim: 'track', hideStock: true },
      bitFlight: { ...base.bitFlight!, mode: 'builder', anim: 'track', frames: 1 },
      ribbonTrail: {
        enabled: true,
        max: 10,
        every: 1,
        vanish: 2,
        coreWidth: 4,
        glowWidth: 8,
        color: '#66ccff',
        target: 'bit',
        noise: 0,
        rainbow: false,
      },
    }),
  );
  const flightAt = bitTrail.indexOf('sb.flight(ctx');
  const trailHookAt = bitTrail.indexOf('wa.on.missile_frame(function(m)');
  check(
    'the builder is registered before the trail hook',
    flightAt >= 0 && trailHookAt > flightAt,
    'the trail asked `sb.role` before the builder had seen the missile, so every bit read as nil',
  );
  check(
    'and the trail waits for an undecided identity',
    bitTrail.includes('if sb.role and sb.role(m.id) == nil then return end'),
    'a deferred burst was decided on its first frame instead of the next one',
  );
  check(
    'a bits-only trail keeps its bit guard',
    bitTrail.includes('if not trail_is_bit(m) then return end') && bitTrail.includes('bits = {'),
    'the emitted trail lost the bit target, the builder lost its bit role, or the guard was dropped',
  );

  // Without the builder there is no bit identity at all, and the hook would
  // silently trail nothing. The generated file says so instead of pretending.
  const noBuilderBits = generateLuaCode(
    makeProject({
      ribbonTrail: {
        enabled: true,
        max: 10,
        every: 1,
        vanish: 2,
        coreWidth: 4,
        glowWidth: 8,
        color: '#66ccff',
        target: 'bit',
        noise: 0,
        rainbow: false,
      },
    }),
  );
  check(
    'a bits-only trail without the builder says it cannot tell them apart',
    noBuilderBits.includes('no missile is trailed') &&
      !noBuilderBits.includes('local role = sb.role and sb.role(m.id)'),
    'the file claims a bit identity it does not have',
  );

  // A builder that owns the round art but leaves the bits to WA answers "main"
  // for every frag. Using that for Main Round would trail the bits too, so the
  // live-ribbon test is the better answer there.
  const nativeBits = generateLuaCode(
    makeProject({
      burst: 'clusters',
      missileSprite: { ...base.missileSprite!, enabled: true, mode: 'custom', anim: 'track', hideStock: true },
      ribbonTrail: {
        enabled: true,
        max: 10,
        every: 1,
        vanish: 2,
        coreWidth: 4,
        glowWidth: 8,
        color: '#66ccff',
        target: 'main',
        noise: 0,
        rainbow: false,
      },
    }),
  );
  check(
    'a builder with no bit role falls back to the live-ribbon test',
    nativeBits.includes('return trail_live()') &&
      !nativeBits.includes('local role = sb.role and sb.role(m.id)'),
    'a builder with no bit role called every frag "main", so Main Round trailed the bits too',
  );

  // Trail hooks register once on `pre` and let `trail.install()` handle `post`
  // sampling + standing-still retraction without duplicating `trail.sample`.
  const standing = bitTrail;
  check(
    'the trail hook registers on pre without duplicating post sampling',
    standing.includes('if m.weapon ~= ctx.id or m.phase ~= "pre" then return end') &&
      standing.includes('trail.add(m.id, trail_worm(), TRAIL)') &&
      !standing.includes('trail.sample('),
    'module install already samples post frames; duplicate post sampling is unnecessary',
  );
}

// ---- every effects named in the file has its module in scope --------------
// A claim that names `trail.BEAM` has to have `trail` in scope, and the same
// holds for `fx` and `blast`: the SDK sheets are named by module, so a weapon
// that installs one library without requiring it fails to load with
// "attempt to index a nil value (global 'trail')", which is what a burst-only
// weapon did once the ribbon card stopped deciding the require.
{
  const projects: [string, WeaponProject][] = [
    [
      'a burst-only weapon',
      makeProject({ explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: true } }),
    ],
    [
      'a blast replacement',
      makeProject({
        explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: true, mode: 'blast' },
      }),
    ],
    [
      'a ribbon trail',
      makeProject({
        ribbonTrail: {
          enabled: true,
          max: 10,
          every: 1,
          vanish: 2,
          coreWidth: 5,
          glowWidth: 9,
          noise: 0,
          rainbow: false,
          color: '#66ccff',
          target: 'main',
        },
      }),
    ],
    [
      'an emitter',
      makeProject({ emitter: { ...DEFAULT_EMITTER, enabled: true } }),
    ],
  ];
  // Quoted pack paths can contain the same word (`sprites/x/trail.png`), so
  // the test looks for the module's own members, not the bare prefix.
  const usedBy: Record<'trail' | 'fx' | 'blast', RegExp> = {
    trail: /trail\.(?:BEAM|GLOW|add|install|has)\b/,
    fx: /fx\.(?:burst|emitter|install|SPARK|BLOB|SMOKE|spark|glow|smoke)\b/,
    blast: /blast\.explode\b/,
  };
  for (const [name, project] of projects) {
    const lua = generateLuaCode(project);
    for (const mod of ['trail', 'fx', 'blast'] as const) {
      const used = usedBy[mod].test(lua);
      const declared = lua.includes(`local ${mod} = require(`);
      check(
        `${name} that names ${mod} requires it`,
        !used || declared,
        `the file reads ${mod}. without \`local ${mod} = require(...)\``,
      );
    }
  }
}

// ---- a hold picture with more cells than the hold plays --------------------
// PX's Buffalo of Lies holds frame 0 of a 20-cell run cycle (`frames = 1` over a
// sheet the manifest declares as 20). The engine slices the PNG by the manifest
// and only indexes it with `hold.frames`, so the declaration has to keep the
// picture's own count or all 20 cells are squeezed into the cell.
{
  const holdOf = (patch: Partial<WeaponProject['hold']>): WeaponProject['hold'] =>
    ({
      ...DEFAULT_IMPORT_HOLD,
      enabled: true,
      sheet: 'sprites/edges/hold.png',
      sheetPreview: undefined,
      sheetFile: undefined,
      ...patch,
    }) as WeaponProject['hold'];
  const cells = makeProject({
    hold: holdOf({ frames: 1, fps: 15, sheetFrames: 20 }),
    customSprites: {},
    packArt: {},
  });
  const cellToml = generateModToml(cells);
  const cellDecl = cellToml.indexOf('[sprites."sprites/edges/hold.png"]');
  check(
    'a hold of one frame over a 20-cell picture declares the cells',
    cellDecl >= 0 && /frames = 20/.test(cellToml.slice(cellDecl, cellDecl + 120)),
    cellDecl < 0 ? 'the hold sheet is not declared at all' : cellToml.slice(cellDecl, cellDecl + 120),
  );
  const cellLua = generateLuaCode(cells);
  check(
    'the hold still plays one frame',
    !/^\s+frames = 1,$/m.test(cellLua),
    'the claim table names a frame count the engine would read as a strip',
  );
  // The editor's own uploads slice exactly what they play, so an ordinary hold
  // keeps one number.
  const plainToml = generateModToml(
    makeProject({ hold: holdOf({ frames: 4, fps: 15 }), customSprites: {}, packArt: {} }),
  );
  const plainDecl = plainToml.indexOf('[sprites."sprites/edges/hold.png"]');
  check(
    'an ordinary hold declares the frames it plays',
    plainDecl >= 0 && /frames = 4/.test(plainToml.slice(plainDecl, plainDecl + 120)),
    plainDecl < 0 ? 'the hold sheet is not declared' : plainToml.slice(plainDecl, plainDecl + 120),
  );
}

// ---- single `fires` block + native group gating ----------------------------
{
  const combined = makeProject({
    specialSubtype: 4,
    recordOverrides: { 'fires.launch_power_pct': 150 },
  });
  const combinedLua = generateLuaCode(combined);
  check(
    'fires.subtype and fires.launch_power_pct share one fires table',
    (combinedLua.match(/^\s*fires = \{/gm) || []).length === 1 &&
      combinedLua.includes('subtype = 4,') &&
      combinedLua.includes('launch_power_pct = 150,'),
    'duplicate or missing fires entries',
  );

  const nonMissile = makeProject({
    fireType: 'hitscan',
    based_on: 'uzi',
    slot: 'uzi',
    recordOverrides: { 'fires.launch_power_pct': 150 },
  });
  check(
    'non-missile family omits fires.launch_power_pct',
    !generateLuaCode(nonMissile).includes('launch_power_pct'),
  );

  const staleSpecial = makeProject({
    fireType: 'special',
    based_on: 'drill',
    slot: 'drill',
    specialSubtype: 8,
    recordOverrides: { 'fire_punch.damage': 50, 'drill.duration_ms': 4000 },
  });
  const staleLua = generateLuaCode(staleSpecial);
  check(
    'special subtype 8 (drill) omits stale fire_punch table and emits drill',
    !staleLua.includes('fire_punch =') && staleLua.includes('drill = {') && staleLua.includes('duration_ms = 4000'),
  );
}

// ---- unsorted melee hits WAVs, hold cell_h with sheetFrames, extraHand firing reset ----
{
  const jabWav = new File([new Uint8Array([82, 73, 70, 70])], 'jab.wav', { type: 'audio/wav' });
  const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'sheet.png', { type: 'image/png' });
  const meleeUnsorted = makeProject({
    fireType: 'melee',
    hold: {
      ...DEFAULT_IMPORT_HOLD,
      enabled: true,
      sheetFile: pngFile,
      sheetWidth: 60,
      sheetHeight: 1200,
      frames: 1,
      sheetFrames: 20,
      offsetX: 5,
      flashFile: pngFile,
      flashWidth: 60,
      flashHeight: 40,
      extraHand: {
        enabled: true,
        radius: 6,
        rotation: 0,
        scale: 1.5,
        offsetX: 10,
        offsetY: 5,
        fireScale: 1,
        fireOffsetX: 0,
        fireOffsetY: 0,
      },
    } as WeaponProject['hold'],
    aimClip: {
      enabled: true,
      ticks: 16,
      keys: [{ t: 4, angle: 0, dx: 0, dy: 0, scale: 1, alpha: 1, ease: 'out_quad' }],
      echo: { enabled: false, count: 0, every: 1, fade: 0.6, blend: 'alpha' },
    } as WeaponProject['aimClip'],
    melee: {
      ...DEFAULT_MELEE,
      enabled: true,
      hits: [
        { frame: 12, damage: 20, power: 4, lift: 0 },
        {
          frame: 4,
          damage: 10,
          power: 2,
          lift: 0,
          sound: { id: 0, priority: 8, file: { file: jabWav, fileName: 'jab.wav', previewUrl: '', size: 4 } },
        },
      ],
    },
  });
  const mLua = generateLuaCode(meleeUnsorted);
  const mPart = await weaponBundlePart(meleeUnsorted);
  check(
    'unsorted melee hits align per-strike wav path with sounds list and packed file',
    mLua.includes('wav = "sounds/edges/melee_hit1.wav"') &&
      mLua.includes('"sounds/edges/melee_hit1.wav"') &&
      !mLua.includes('melee_hit2.wav') &&
      mPart.plain.some((entry) => entry.path === 'sounds/edges/melee_hit1.wav'),
    mLua,
  );
  check(
    'hold cell_h divides sheetHeight by sheetFrames rather than played frames',
    mLua.includes('cell_w = 60,') && mLua.includes('cell_h = 60,') && !mLua.includes('cell_h = 1200,'),
    mLua.split('\n').filter((l) => l.includes('cell_')).join(' | '),
  );
  check(
    'extraHand emits fire_scale = 1 and fire_offset = {0, 0} when aiming values differ',
    mLua.includes('fire_scale = 1,') && mLua.includes('fire_offset = { x = 0, y = 0 },'),
    mLua,
  );
}

// ---- F8: fullGroup, bounce_power, inherit+homing_bit, 0 spin/anim, carried on_fire, parseCustomLua/hookBodyOf, NaN guard ----
{
  // 1. formatNumber NaN guard
  const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'm.png', { type: 'image/png' });
  const nanProj = makeProject({
    missileSprite: {
      enabled: true,
      mode: 'custom',
      stockSprite: '',
      sheet: '',
      anim: 'rotation',
      frames: 1,
      fps: 15,
      animSpeed: 1,
      spinRate: 1,
      scale: 1,
      mirror: true,
      z: 5,
      hideStock: true,
      animate: false,
      spin: false,
      size: Number.NaN,
      sheetFile: pngFile,
    },
  });
  const nanLua = generateLuaCode(nanProj);
  check('formatNumber guards NaN to 0 without emitting NaN', !nanLua.includes('NaN') && nanLua.includes('size = 0,'), nanLua);

  // 2a. fullGroup keeps bounce.explosion.push_pct = 100 when donor slab also had 100
  const homingBase = stockDonorBaseline('homing_missile')!;
  const hToBounce = makeProject({
    ...(stockDonor('homing_missile') as Partial<WeaponProject>),
    id: 'wfws.check.htob',
    name: 'HToBounce',
    based_on: 'stock.homing_missile',
    donorBaseline: homingBase,
    useWepFile: false,
    action: 'bounce',
    body: {
      ...(stockDonor('homing_missile')!.body!),
      bounce_pct: 50,
    },
    recordOverrides: { ...homingBase.recordOverrides },
  });
  const hToBounceLua = generateLuaCode(hToBounce);
  check(
    'fullGroup bounce preserves push_pct = 100 even when homing_missile donor slab matches 100',
    hToBounceLua.includes('push_pct = 100,') && !hToBounceLua.includes('push_pct = 0,'),
    hToBounceLua,
  );

  // 2b. fullGroup homing keeps user homing.trail.sprite instead of overwriting with 0
  const grenadeToHoming = makeProject({
    action: 'homing',
    body: { ...DEFAULT_BODY, homing: 'lock', homing_arm_ms: 500, homing_time_ms: 4000 },
    recordOverrides: {
      'missile.homing.trail.sprite': '131',
    },
  });
  const gToHomingLua = generateLuaCode(grenadeToHoming);
  check(
    'fullGroup homing preserves user missile.homing.trail.sprite = 131',
    gToHomingLua.includes('sprite = 131,'),
    gToHomingLua,
  );

  // 3. clustlet bounce_power-only edit emits bounce.explosion.power
  const baseBounce = stockDonorBaseline('grenade')!;
  const clustBounceProj = makeProject({
    donorBaseline: {
      ...baseBounce,
      body: {
        ...baseBounce.body,
        cluster: true,
        clustlet: { ...DEFAULT_CLUSTLET, bit_action: 'bounce', contact: 'bounce', bounce_explode: true, bounce_power: 15 },
      },
      burst: 'clusters',
    },
    burst: 'clusters',
    body: {
      ...baseBounce.body,
      cluster: true,
      clustlet: { ...DEFAULT_CLUSTLET, bit_action: 'bounce', contact: 'bounce', bounce_explode: true, bounce_power: 42 },
    },
  });
  const clustBounceLua = generateLuaCode(clustBounceProj);
  check(
    'clustlet bounce_power-only change emits bounce = { explosion = { power = 42 } }',
    clustBounceLua.includes('bounce = {') && clustBounceLua.includes('power = 42,'),
    clustBounceLua,
  );

  // 4. bitFlight inherit + homing_bit emits bits table with primary sheet and homing block
  // 5. spinRate = 0 and animSpeed = 0 emit explicitly on main, bit, and dig roles
  const inheritBitProj = makeProject({
    action: 'dig',
    burst: 'clusters',
    body: {
      ...DEFAULT_BODY,
      cluster: true,
      clustlet: { ...DEFAULT_CLUSTLET, bit_action: 'homing', homing: 'lock', homing_arm_ms: 400, homing_time_ms: 3000 },
    },
    missileSprite: {
      enabled: true,
      mode: 'custom',
      stockSprite: '',
      sheet: '',
      anim: 'rotation',
      frames: 1,
      fps: 15,
      animSpeed: 0,
      spinRate: 0,
      scale: 0,
      mirror: true,
      z: 5,
      hideStock: true,
      animate: false,
      spin: false,
      sheetFile: pngFile,
    },
    bitFlight: { ...DEFAULT_ROLE_ART, mode: 'inherit' },
    behaviorArt: {
      homing_bit: { ...DEFAULT_ROLE_ART, mode: 'builder', animSpeed: 0, spinRate: 0, sheetFile: pngFile },
      dig: { ...DEFAULT_DIG_ROLE_ART, mode: 'builder', animSpeed: 0, spinRate: 0, scale: 0 },
    },
  });
  const inheritBitLua = generateLuaCode(inheritBitProj);
  check(
    'bitFlight inherit with homing_bit emits bits table (not bare "inherit") with primary sheet and homing block',
    !inheritBitLua.includes('bits = "inherit"') &&
      inheritBitLua.includes('bits = {\n        sheet = "sprites/edges/missile.png"') &&
      inheritBitLua.includes('sheet = "sprites/edges/state_homing_bit.png"'),
    inheritBitLua,
  );
  check(
    'animSpeed = 0, spinRate = 0, scale = 0 emit on primary, roleArtRows, and digArtOverrideRows',
    (inheritBitLua.match(/anim_speed = 0,/g)?.length ?? 0) === 4 &&
      (inheritBitLua.match(/spin = 0,/g)?.length ?? 0) === 4 &&
      (inheritBitLua.match(/scale = 0,/g)?.length ?? 0) === 3,
    inheritBitLua,
  );

  // 6. hasCarriedOnFire suppresses fireSequence emission AND px.fire_seq auto-dependency
  const carriedFireProj = makeProject({
    fireSequence: {
      enabled: true,
      mode: 'missiles',
      count: 3,
      delay: 5,
      speed: 18,
      standoff: 0,
      spreadX: 0,
      spreadY: 0,
      offsetX: 0,
      offsetY: 0,
      liveAim: true,
      cancelOnWeaponChange: true,
      actorSprite: '',
      actorGravity: false,
      actorCollide: false,
      actorPersist: false,
    },
    carriedLua: {
      preamble: [],
      prologue: [],
      hooks: [{ key: 'on_fire', text: 'function(ev)\n  wa.log("custom")\nend', line: 1 }],
      unresolved: [],
    },
  });
  const carriedFireLua = generateLuaCode(carriedFireProj);
  const carriedFireDeps = autoDependenciesForProject(carriedFireProj).map((d) => d.id);
  check(
    'carried on_fire suppresses fire_seq emission and px.fire_seq dependency',
    !carriedFireLua.includes('wf-lib/fire_seq') &&
      !carriedFireLua.includes('fire_seq_mis') &&
      !carriedFireDeps.includes('px.fire_seq'),
    `${carriedFireDeps.join(',')} | ${carriedFireLua}`,
  );

  // 7. parseCustomLua handles bare `do ... end` and `repeat ... until`
  const blockSnippet = `on_explode = function(ev)
  do
    local inner = 1
  end
  local x = 0
  repeat
    x = x + 1
  until x >= 2
  wa.log("after_repeat")
end
local afterHook = 42`;
  const parsedBlock = parseCustomLua(blockSnippet);
  check(
    'parseCustomLua uses scanBlockEnd so do..end and repeat..until stay inside on_explode',
    parsedBlock.hasOnExplode &&
      parsedBlock.onExplodeBody.includes('after_repeat') &&
      parsedBlock.remainingSnippet.trim() === 'local afterHook = 42',
    JSON.stringify(parsedBlock),
  );

  // 8. hookBodyOf ignores substring "end" inside trailing identifiers like `blend` or `send`
  const blendHook = hookBodyOf('{ on = function(ev)\n  wa.log("ok")\nend, blend = 1 }');
  check(
    'hookBodyOf closes at whole-word end rather than trailing "blend"',
    blendHook.body === 'wa.log("ok")',
    blendHook.body,
  );
}

// ---- F9: wepParser decodes fire bursts, burstRaw=3, before timings, masked sprites, handling flags ----
{
  const buildWep = (words: Record<number, number>): ArrayBuffer => {
    const buf = new ArrayBuffer(4 + 0x1d0);
    const bytes = new Uint8Array(buf);
    bytes[0] = 0x06;
    bytes[1] = 0xdd;
    bytes[2] = 0xbb;
    bytes[3] = 0x5a;
    const dv = new DataView(buf);
    for (const [off, val] of Object.entries(words)) {
      dv.setInt32(4 + Number(off), val, true);
    }
    return buf;
  };

  const fireWep = parseWepBinary(
    buildWep({
      0x0c: 1,
      0x10: 1,
      0x14: 1,
      0x18: 0,
      0x1c: 0,
      0x30: 1,
      0x38: 0,
      0x9c: 70000,
      0xf0: 2,
      0xf8: 10,
      0xfc: 250,
      0x100: 4000,
      0x104: 1,
    }),
    'fire_test.wep',
  );
  check('fire burst .wep decodes burst = "fire"', fireWep.projectState.burst === 'fire');
  check(
    'fire burst .wep decodes fireConfig (generations halved, decay_mode 1 = at_turn_start)',
    fireWep.projectState.fireConfig?.spread_generations === 5 &&
      fireWep.projectState.fireConfig?.spread_delay_ms === 250 &&
      fireWep.projectState.fireConfig?.burn_time_ms === 4000 &&
      fireWep.projectState.fireConfig?.decay_mode === 'at_turn_start',
    JSON.stringify(fireWep.projectState.fireConfig),
  );
  check(
    '.wep keeps full 32-bit explosion_sound.before without recNum truncation',
    fireWep.projectState.recordOverrides?.['missile.explosion_sound.before'] === 70000,
    String(fireWep.projectState.recordOverrides?.['missile.explosion_sound.before']),
  );
  check(
    '.wep decodes handling.remember_selection, available_in_caves, ends_turn, and retreat = 0',
    fireWep.projectState.recordOverrides?.['handling.remember_selection'] === true &&
      fireWep.projectState.recordOverrides?.['handling.available_in_caves'] === true &&
      fireWep.projectState.recordOverrides?.['handling.ends_turn'] === false &&
      fireWep.projectState.recordOverrides?.['handling.retreat'] === 0,
    JSON.stringify({
      rem: fireWep.projectState.recordOverrides?.['handling.remember_selection'],
      caves: fireWep.projectState.recordOverrides?.['handling.available_in_caves'],
      ends: fireWep.projectState.recordOverrides?.['handling.ends_turn'],
      retreat: fireWep.projectState.recordOverrides?.['handling.retreat'],
    }),
  );

  const clustHomingWep = parseWepBinary(
    buildWep({
      0xf0: 3,
      0x160: 75000,
      0x168: 1,
      0x170: 0x10025,
      0x178: 0x10083,
    }),
    'clust_homing.wep',
  );
  check(
    '.wep treats burstRaw = 3 as clusters',
    clustHomingWep.projectState.burst === 'clusters' &&
      clustHomingWep.projectState.body?.cluster === true,
  );
  check(
    '.wep keeps clustlet explosion_sound.before = 75000 and masks cHoming sprites with recNum',
    clustHomingWep.projectState.body?.clustlet?.explosion_sound_before === 75000 &&
      clustHomingWep.projectState.body?.clustlet?.homing_sprite === 0x25 &&
      clustHomingWep.projectState.body?.clustlet?.homing_trail_sprite === 0x83,
    JSON.stringify({
      before: clustHomingWep.projectState.body?.clustlet?.explosion_sound_before,
      hs: clustHomingWep.projectState.body?.clustlet?.homing_sprite,
      hts: clustHomingWep.projectState.body?.clustlet?.homing_trail_sprite,
    }),
  );

  const digStrikeWep = parseWepBinary(
    buildWep({
      0xa4: 4,
      0xb4: 0x1009e,
      0xb8: 0x1009f,
    }),
    'dig.wep',
  );
  check(
    '.wep masks dig sprites with recNum',
    digStrikeWep.projectState.digConfig?.dive_sprite === 0x9e &&
      digStrikeWep.projectState.digConfig?.sprite_1 === 0x9f,
  );

  const strikeWep = parseWepBinary(
    buildWep({
      0x30: 3,
      0x38: 0x1003c,
    }),
    'strike.wep',
  );
  check(
    '.wep masks strike.plane with recNum',
    strikeWep.projectState.recordOverrides?.['strike.plane'] === 0x3c,
    String(strikeWep.projectState.recordOverrides?.['strike.plane']),
  );
}

// ---- F14: the preview reads the colour and the zeros the export writes -----
{
  // Canvas 2D drops a colour without its `#` and keeps a black fill, so a pasted
  // `ff8800` made the effect vanish while `hexToRgb` exported it orange.
  check('a bare 6-hex tint gains its #', normalizeTintHex('ff8800') === '#ff8800', normalizeTintHex('ff8800'));
  check('a 3-hex tint expands', normalizeTintHex('#f80') === '#ff8800', normalizeTintHex('#f80'));
  check('a bare 3-hex tint expands', normalizeTintHex('f80') === '#ff8800', normalizeTintHex('f80'));
  check('a 6-hex tint with # is kept', normalizeTintHex(' #82B4FF ') === '#82b4ff', normalizeTintHex(' #82B4FF '));
  check(
    'anything else is the untinted white',
    normalizeTintHex('orange') === '#ffffff' && normalizeTintHex('') === '#ffffff' && normalizeTintHex('#ff88') === '#ffffff',
  );
  const rgb = parseHexColour('f80');
  check('parseHexColour reads 3-hex too', rgb.r === 255 && rgb.g === 136 && rgb.b === 0, JSON.stringify(rgb));

  // `fade = 0` is a constant burst in Lua (`o.fade or 0.55` is 0).
  check('burst fade 0 stays 0', burstFade({ fade: 0 }) === 0, String(burstFade({ fade: 0 })));
  check('and a missing fade is the SDK default', burstFade({} as { fade: number }) === 0.55);

  // A zero width hides that pass in the SDK; the preview substituted 8 and 13.
  const reach = emitterReachWidths({ reachCoreWidth: 0, reachGlowWidth: 0 });
  check('reach widths of 0 stay 0', reach.coreW === 0 && reach.glowW === 0, JSON.stringify(reach));
  const reachDefault = emitterReachWidths({} as { reachCoreWidth: number; reachGlowWidth: number });
  check('and missing reach widths are 8 and 13', reachDefault.coreW === 8 && reachDefault.glowW === 13, JSON.stringify(reachDefault));
  const trail = emitterTrailWidths({ coreWidth: 0, glowWidth: 5 });
  check('an emitter ribbon core of 0 stays 0', trail.coreW === 0 && trail.glowW === 5, JSON.stringify(trail));
  check('and a negative width draws nothing', emitterTrailWidths({ coreWidth: -3, glowWidth: -1 }).coreW === 0);
}

// ---- F15: a numeric sprite box only commits a sprite --------------------------
{
  // Typing `skunk2` passes through `s`, `sk`, ...: none of those may reach the
  // project, where `Number("s")` was a NaN written into the exported Lua.
  check('a half-typed name commits nothing', commitStockSprite('s') === undefined && commitStockSprite('skun') === undefined);
  const skunk = commitStockSprite('skunk2');
  check('a stock name commits its id', skunk !== undefined && /^[0-9]+$/.test(skunk), String(skunk));
  check('an empty box commits empty', commitStockSprite('  ') === '');
  check('an id commits as itself', commitStockSprite('153') === '153' && commitStockSprite('0') === '0');
  check('a flagged id commits the id it flags', commitStockSprite(String(0x10000 + 153)) === '153');
  check('a negative or fractional number is not an id', commitStockSprite('-1') === undefined && commitStockSprite('1.5') === undefined);
}

// ---- hold_as: the held pose a zeroed record sprite took away ---------------
{
  // The builder zeroes the record's sprite, and a thrown weapon's held pose is
  // read from it, so WF 33 (a Cluster Bomb) aimed with empty hands. The claim
  // lends the pose of the stock weapon the record's own sprite would give.
  const builder = (patch: Partial<WeaponProject> = {}) =>
    makeProject({
      missileSprite: { ...(makeProject().missileSprite as any), enabled: true, mode: 'custom', anim: 'track' },
      ...patch,
    });
  const holdAsLine = (p: WeaponProject) => /hold_as = "([^"]+)"/.exec(generateLuaCode(p))?.[1];
  check('a grenade with the builder aims as a grenade', holdAsLine(builder()) === 'stock.grenade', String(holdAsLine(builder())));
  const cluster = builder({
    based_on: 'stock.cluster_bomb',
    donorBaseline: stockDonorBaseline('cluster_bomb'),
    recordOverrides: { ...(stockDonor('cluster_bomb')?.recordOverrides ?? {}) },
  });
  check('a cluster bomb aims as a cluster bomb', holdAsLine(cluster) === 'stock.cluster_bomb', String(holdAsLine(cluster)));
  const petrol = builder({
    based_on: 'stock.petrol_bomb',
    donorBaseline: stockDonorBaseline('petrol_bomb'),
    recordOverrides: { ...(stockDonor('petrol_bomb')?.recordOverrides ?? {}) },
  });
  check('a pose sprite given as an id resolves (petrol bomb, 55)', holdAsLine(petrol) === 'stock.petrol_bomb', String(holdAsLine(petrol)));
  const hidden = builder({ recordOverrides: { 'missile.sprite': 0 } });
  check("the builder's own zero falls back to the donor's sprite", holdAsLine(hidden) === 'stock.grenade', String(holdAsLine(hidden)));
  const bazooka = builder({
    based_on: 'stock.bazooka',
    donorBaseline: stockDonorBaseline('bazooka'),
    recordOverrides: { ...(stockDonor('bazooka')?.recordOverrides ?? {}) },
  });
  check('a launcher gets none (its pose is not the record sprite)', holdAsLine(bazooka) === undefined, String(holdAsLine(bazooka)));
  check('no builder, no hold_as', holdAsLine(makeProject()) === undefined, String(holdAsLine(makeProject())));
  const ownHold = builder({ hold: { ...(makeProject().hold as any), enabled: true } });
  check('own hold art keeps the empty-handed pose', holdAsLine(ownHold) === undefined, String(holdAsLine(ownHold)));
  const imported = builder({ holdAs: 'stock.banana_bomb' });
  check('an imported hold_as is written as it came', holdAsLine(imported) === 'stock.banana_bomb', String(holdAsLine(imported)));
}

// ---- Airstrike Takeover & Fire Sequential (0.9.9 schema + edges) ----------
{
  const nativeCursor = makeProject({
    slot: 'air_strike',
    based_on: 'stock.air_strike',
    donorBaseline: stockDonorBaseline('air_strike'),
    fireType: 'cursor',
    teleport: false,
    airstrike: { ...DEFAULT_AIRSTRIKE, enabled: false },
  });
  const nativeCursorOff = generateLuaCode(nativeCursor);
  const plainCursor = generateLuaCode({ ...nativeCursor, airstrike: undefined });
  check('airstrike enabled=false is byte-identical to undefined', nativeCursorOff === plainCursor);

  const dirTakeover = generateLuaCode({
    ...nativeCursor,
    airstrike: {
      ...DEFAULT_AIRSTRIKE,
      enabled: true,
      direction: 'arrows',
      plane: {
        ...DEFAULT_AIRSTRIKE.plane,
        collide: true,
        crashOnTerrain: true,
        boomMode: 'custom',
        boomHitKind: 'blast',
        boomVisual: 'fx',
      },
      payload: { ...DEFAULT_AIRSTRIKE.payload, kind: 'missile', projectileDonor: 'bazooka' },
    },
  });
  check(
    'directional airstrike takeover emits air.install, air.strike, projectile, sound_enter = 52, omits on_select.cursor and omits "blast" kind',
    dirTakeover.includes('require("wf-lib/wfws_airstrike")') &&
      dirTakeover.includes('air.install(ctx, {') &&
      dirTakeover.includes('on_click = function(ev) air.strike(ev) end,') &&
      dirTakeover.includes('copy_from = "stock.bazooka",') &&
      dirTakeover.includes('sound_enter = 52,') &&
      !dirTakeover.includes('on_select = { cursor = true }') &&
      !dirTakeover.includes('boom_hit_kind = "blast"'),
    dirTakeover,
  );

  const silentEnterTakeover = generateLuaCode({
    ...nativeCursor,
    airstrike: {
      ...DEFAULT_AIRSTRIKE,
      enabled: true,
      plane: { ...DEFAULT_AIRSTRIKE.plane, soundEnter: { id: 0 } },
    },
  });
  check(
    'airstrike takeover omits sound_enter when soundEnter.id is 0',
    !silentEnterTakeover.includes('sound_enter ='),
    silentEnterTakeover,
  );

  const directTakeover = generateLuaCode({
    ...nativeCursor,
    airstrike: {
      ...DEFAULT_AIRSTRIKE,
      enabled: true,
      direction: 'none',
      entry: { ...DEFAULT_AIRSTRIKE.entry, mode: 'payload', spawnAt: 'cursor' },
      plane: { ...DEFAULT_AIRSTRIKE.plane, boomMode: 'custom', boomHitKind: 'fire', crashOnTerrain: true },
      payload: { ...DEFAULT_AIRSTRIKE.payload, kind: 'mine' },
    },
  });
  check(
    'non-directional direct airstrike emits on_select = { cursor = true } and omits projectile when kind != missile',
    directTakeover.includes('on_select = { cursor = true },') && !directTakeover.includes('projectile = {'),
    directTakeover,
  );

  const nativeSeq = makeProject({
    slot: 'grenade',
    based_on: 'stock.grenade',
    donorBaseline: stockDonorBaseline('grenade'),
    fireType: 'power',
    recordOverrides: { 'fires.launch_power_pct': 80 },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'native',
      mode: 'missiles',
      count: 4,
      burstSize: 2,
      spreadDeg: 5.4,
      payloadDonor: 'bazooka',
    },
  });
  const nativeSeqLua = generateLuaCode(nativeSeq);
  const outerFiresBeforeProj = nativeSeqLua.split('projectile = {')[1]?.split('fires = {')[1] ?? '';
  const claimBeforeProj = nativeSeqLua.slice(0, nativeSeqLua.indexOf('projectile = {'));
  check(
    'native fireSequence emits gun.explosion = { push_pct = 0 }, integer spread_deg, no gun.explosion.power, and no outer launch_power_pct',
    nativeSeqLua.includes('copy_from = "stock.minigun",') &&
      nativeSeqLua.includes('explosion = { push_pct = 0 },') &&
      !nativeSeqLua.includes('explosion = { power = 0 }') &&
      nativeSeqLua.includes('spread_deg = 5,') &&
      !claimBeforeProj.includes('launch_power_pct') &&
      nativeSeqLua.includes('firing.launch(ev, PAYLOAD)'),
    outerFiresBeforeProj + nativeSeqLua,
  );

  const timedSeq = makeProject({
    slot: 'bazooka',
    based_on: 'stock.bazooka',
    donorBaseline: stockDonorBaseline('bazooka'),
    fireType: 'power',
    body: { ...DEFAULT_BODY, fuse_time_ms: 0 },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      count: 3,
      customIntervalsMs: '120, 40',
      scaleByPower: true,
      explodeOnSpace: true,
      fuseMode: 'aim',
      homing: { enabled: true, speed: 15, turn: 0.25, frames: 90, delay: 10, sound: 0, perShotTarget: false },
    },
  });
  const timedSeqLua = generateLuaCode(timedSeq);
  check(
    'timed fireSequence emits firing.install_fuse, intervals_ms, scale_by_power, explode_on_space, homing, and firing.sequence',
    timedSeqLua.includes('firing.install_fuse(3000)') &&
      timedSeqLua.includes('intervals_ms = { 120, 40 },') &&
      timedSeqLua.includes('scale_by_power = true,') &&
      timedSeqLua.includes('explode_on_space = true,') &&
      timedSeqLua.includes('fuse = "aim",') &&
      timedSeqLua.includes('homing = {') &&
      timedSeqLua.includes('firing.sequence(ev, SEQ)'),
    timedSeqLua,
  );

  const meleeSpecial = makeProject({
    id: 't.melee_special',
    name: 'Melee Special Slot',
    slot: 'dragon_ball',
    based_on: 'stock.dragon_ball',
    fireType: 'melee',
    customSprites: {},
    hold: { ...makeProject({}).hold, enabled: true, sheet: 'hold.png' },
    melee: { ...DEFAULT_MELEE, enabled: true },
  });
  const meleeSpecialLua = generateLuaCode(meleeSpecial);
  const meleeSpecialToml = generateModToml(meleeSpecial);
  const dragonPos = getStockPanelPosition('dragon_ball');
  check(
    'melee on a special slot coerces copy_from to stock.handgun while keeping slot default_position',
    meleeSpecialLua.includes('copy_from = "stock.handgun"') &&
      !meleeSpecialLua.includes('copy_from = "stock.dragon_ball"') &&
      !meleeSpecialLua.includes('fires = { subtype = 3 }') &&
      meleeSpecialLua.includes('fires = { subtype = 9 }') &&
      !meleeSpecialLua.includes('finish = "end_turn"') &&
      !meleeSpecialLua.includes('retreat = 5000') &&
      !meleeSpecialLua.includes('missile = {') &&
      meleeSpecialLua.includes('gun = {') &&
      meleeSpecialLua.includes('on_fire = true,') &&
      meleeSpecialLua.includes('sb.swing_fire(ev)') &&
      meleeSpecialToml.includes(`default_position = { row = "${dragonPos.row}", column = ${dragonPos.column} }`),
    meleeSpecialLua,
  );

  // WF 13 regression: strike homing with claim-level sprite retains donor homing sprite + animation
  // so `retarget_strike_sprite_id` moves 0xC0 alongside 0x74.
  const strikeHoming = makeProject({
    slot: 'carpet_bomb',
    based_on: 'stock.carpet_bomb',
    donorBaseline: stockDonorBaseline('carpet_bomb'),
    fireType: 'cursor',
    action: 'homing',
    body: { ...DEFAULT_BODY, sprite: 'grenade', homing: 'lock', homing_arm_ms: 500, homing_time_ms: 3500 },
    packArt: { strike_sprite: { file: new File(['x'], 'body.png'), fileName: 'body.png', previewUrl: '', frames: 1, fps: 15, play: 'loop' } },
    recordOverrides: { 'missile.animation': 2 },
  });
  const strikeHomingLua = generateLuaCode(strikeHoming);
  const strikeHomingHeader = strikeHomingLua.split('homing = {')[1]?.split('trail = {')[0] ?? '';
  check(
    'strike homing with claim sprite preserves carpet_bomb homing.sprite=63 and animation=2',
    strikeHomingLua.includes('sprite = "sprites/') &&
      strikeHomingHeader.includes('sprite = 63,') &&
      strikeHomingHeader.includes('animation = 2,') &&
      !strikeHomingHeader.includes('sprite = 0,'),
    strikeHomingLua,
  );

  // WF 20 / WF 25 regression: builder zeroing sprite on homing_pigeon also zeroes animation + homing.animation
  // so WA does not draw cdrom (1) or crshairb (3).
  const pigeonBuilder = makeProject({
    slot: 'homing_pigeon',
    based_on: 'stock.homing_pigeon',
    donorBaseline: stockDonorBaseline('homing_pigeon'),
    action: 'homing',
    body: { ...DEFAULT_BODY, homing: 'lock', homing_arm_ms: 800, homing_time_ms: 6000 },
    missileSprite: {
      ...makeProject().missileSprite,
      enabled: true,
      mode: 'custom',
      sheetFile: new File(['x'], 'pigeon.png'),
      frames: 1,
    },
  });
  const pigeonBuilderLua = generateLuaCode(pigeonBuilder);
  const animZeroCount = (pigeonBuilderLua.match(/animation = 0,/g) || []).length;
  check(
    'homing_pigeon builder zeroes both missile.animation and missile.homing.animation',
    animZeroCount >= 2,
    pigeonBuilderLua,
  );

  // WF 65 regression: native gun burst on non-gun slot (grenade) does not emit outer fires.subtype = 2
  const gunBurstFromGrenade = makeProject({
    slot: 'grenade',
    based_on: 'stock.grenade',
    donorBaseline: stockDonorBaseline('grenade'),
    specialSubtype: 2,
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'native',
      mode: 'missiles',
      payloadDonor: 'bazooka',
    },
  });
  const gunBurstLua = generateLuaCode(gunBurstFromGrenade);
  check(
    'native gun burst on non-gun slot omits inherited fires.subtype so minigun keeps aiming pose',
    gunBurstLua.includes('copy_from = "stock.minigun",') && !gunBurstLua.includes('subtype = 2'),
    gunBurstLua,
  );

  // WF 61 / WF 62 regression: airstrike takeover projectile never emits fuse = 0 and gives grenade donor fuse = 3000
  const airTakeoverBazooka = makeProject({
    slot: 'air_strike',
    based_on: 'stock.air_strike',
    donorBaseline: stockDonorBaseline('air_strike'),
    fireType: 'cursor',
    body: { ...DEFAULT_BODY, fuse: false, fuse_time_ms: 0 },
    airstrike: {
      ...DEFAULT_AIRSTRIKE,
      enabled: true,
      payload: { ...DEFAULT_AIRSTRIKE.payload, kind: 'missile', projectileDonor: 'bazooka' },
    },
  });
  const airTakeoverBazookaLua = generateLuaCode(airTakeoverBazooka);
  const airTakeoverGrenade = makeProject({
    ...airTakeoverBazooka,
    slot: 'napalm_strike',
    based_on: 'stock.napalm_strike',
    donorBaseline: stockDonorBaseline('napalm_strike'),
    airstrike: {
      ...DEFAULT_AIRSTRIKE,
      enabled: true,
      payload: { ...DEFAULT_AIRSTRIKE.payload, kind: 'missile', projectileDonor: 'grenade' },
    },
  });
  const airTakeoverGrenadeLua = generateLuaCode(airTakeoverGrenade);
  check(
    'airstrike takeover omits fuse = 0 on bazooka donor and provides fuse = 3000 on grenade donor',
    !airTakeoverBazookaLua.includes('fuse = 0') && airTakeoverGrenadeLua.includes('fuse = 3000,'),
    airTakeoverBazookaLua + '\n---\n' + airTakeoverGrenadeLua,
  );

  // Beam codegen checks: on_before_hit for electric taze, live_aim explicit, and wa.sound.play in SEQ.on_buffer.
  const beamTaze = makeProject({
    slot: 'shotgun',
    based_on: 'stock.shotgun',
    donorBaseline: stockDonorBaseline('shotgun'),
    fireType: 'beam',
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      followAim: true,
      kind: 'taze',
      electricTaze: true,
    },
  });
  const beamTazeLua = generateLuaCode(beamTaze);
  check(
    'beam taze arms px.electric in on_before_hit and emits explicit live_aim = true',
    beamTazeLua.includes('on_before_hit = function(o)') &&
      beamTazeLua.includes('zap.set_message_electric(20, 0, -4, true, 2)') &&
      !beamTazeLua.includes('on_hit = function(o)') &&
      beamTazeLua.includes('live_aim = true,'),
    beamTazeLua,
  );

  const beamSequenced = makeProject({
    customSprites: {},
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      followAim: false,
      bufferFrames: 14,
      chargeSound: {
        id: 0,
        file: { file: new File(['RIFF'], 'charge.wav'), fileName: 'charge.wav', previewUrl: '', size: 4 },
      },
    },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      mode: 'missiles',
      count: 4,
      firstDelayMs: 280,
      intervalMs: 120,
      customIntervalsMs: '280, 180, 120, 80',
      burstSize: 3,
      spreadDeg: 12,
      liveAim: true,
    },
    hold: {
      enabled: true,
      sheet: '',
      sheetFile: new File(['h'], 'hold.png'),
      frames: 8,
      sheetFrames: 8,
      fps: 15,
      animate: true,
      handType: 'mid',
      handRadius: 10,
      weapRadius: 8,
      scale: 1,
      handScale: 1,
      drawHand: true,
      thrown: false,
      putAway: true,
      keepWhileFiring: true,
      bufferFile: new File(['b'], 'buffer.png'),
      bufferFrames: 8,
      bufferFps: 15,
      bufferHideMain: true,
      flashFile: new File(['f'], 'flash.png'),
      fireFrames: 1,
      fireFps: 15,
      fireTicks: 6,
      fireHideMain: true,
    } as WeaponProject['hold'],
  });
  const beamSeqLua = generateLuaCode(beamSequenced);
  const beamSeqToml = generateModToml(beamSequenced);
  check(
    'sequenced beam on_buffer uses wa.sound.play (never wa.audio), calls firing.beam_buffer, sets live_aim = false, and points to shared wfws.sdk beam_orb.png without duplicating it in mod.toml',
    beamSeqLua.includes('wa.sound.play(w, "sounds/') &&
      beamSeqLua.includes('firing.beam_buffer(w, t, BEAM)') &&
      beamSeqLua.includes('orb_sprite = "wf-lib/wfws/sprites/beam_orb.png"') &&
      !beamSeqLua.includes('wa.audio') &&
      beamSeqLua.includes('live_aim = false,') &&
      beamSeqLua.includes('buffer = {') &&
      beamSeqLua.includes('fire = {') &&
      beamSeqToml.includes('hold.png"]') &&
      beamSeqToml.includes('buffer.png"]') &&
      !beamSeqToml.includes('beam_orb.png"]') &&
      beamSeqToml.includes('frames = 8'),
    beamSeqLua + '\n---\n' + beamSeqToml,
  );

  const trailLookBeam = makeProject({
    customSprites: {},
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      look: 'trail',
      path: 'arc',
      glowWidth: 20,
    },
  });
  const trailLookLua = generateLuaCode(trailLookBeam);
  check(
    'beam look="trail" points to shared wfws.sdk beam.png, beam_glow.png, beam_glow_endpoint.png and beam_orb.png',
    trailLookLua.includes('sprite = "wf-lib/wfws/sprites/beam.png"') &&
      trailLookLua.includes('glow_sprite = "wf-lib/wfws/sprites/beam_glow.png"') &&
      trailLookLua.includes('end_sprite = "wf-lib/wfws/sprites/beam_glow_endpoint.png"') &&
      trailLookLua.includes('orb_sprite = "wf-lib/wfws/sprites/beam_orb.png"'),
    trailLookLua,
  );

  const softStyleLua = generateLuaCode(
    makeProject({
      customSprites: {},
      slot: 'handgun',
      based_on: 'stock.handgun',
      donorBaseline: stockDonorBaseline('handgun'),
      fireType: 'beam',
      beam: { ...DEFAULT_BEAM, enabled: true, artStyle: 'soft' },
    }),
  );
  const plasmaStyleLua = generateLuaCode(
    makeProject({
      customSprites: {},
      slot: 'handgun',
      based_on: 'stock.handgun',
      donorBaseline: stockDonorBaseline('handgun'),
      fireType: 'beam',
      beam: { ...DEFAULT_BEAM, enabled: true, artStyle: 'plasma' },
    }),
  );
  check(
    'beam artStyle soft and plasma resolve to shared wfws.sdk alternative sprite sets',
    softStyleLua.includes('sprite = "wf-lib/wfws/sprites/beam_soft.png"') &&
      softStyleLua.includes('glow_sprite = "wf-lib/wfws/sprites/beam_glow_soft.png"') &&
      softStyleLua.includes('end_sprite = "wf-lib/wfws/sprites/beam_end_soft.png"') &&
      softStyleLua.includes('orb_sprite = "wf-lib/wfws/sprites/beam_orb_soft.png"') &&
      plasmaStyleLua.includes('sprite = "wf-lib/wfws/sprites/beam_plasma.png"') &&
      plasmaStyleLua.includes('glow_sprite = "wf-lib/wfws/sprites/beam_glow_plasma.png"') &&
      plasmaStyleLua.includes('end_sprite = "wf-lib/wfws/sprites/beam_end_plasma.png"') &&
      plasmaStyleLua.includes('orb_sprite = "wf-lib/wfws/sprites/beam_orb_plasma.png"'),
    softStyleLua + '\n---\n' + plasmaStyleLua,
  );

  const impactBurstBeam = makeProject({
    customSprites: {},
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      artStyle: 'plasma',
      impactBurst: {
        enabled: true,
        style: 'soft',
        shape: 'spin_star',
        radius: 30,
        color: '#60efff',
        rebufferMode: 'pulse',
        rebufferAt: 10,
        starPoints: 6,
        spin: 0.22,
      },
    },
  });
  const ibLua = generateLuaCode(impactBurstBeam);
  const ibDeps = autoDependenciesForProject(impactBurstBeam).map((d) => d.id);
  check(
    'beam impactBurst emits on_impact fx.burst with spin_star/pulse/soft, claims fx.STAR + soft sheets in wf-lib/px, and adds wf.sdk dep',
    ibLua.includes('on_impact = function(ex, ey, w) fx.burst{') &&
      ibLua.includes('shape = "spin_star"') &&
      ibLua.includes('style = "soft"') &&
      ibLua.includes('at = 10, mode = "pulse"') &&
      ibLua.includes('fx.STAR') &&
      ibLua.includes('"wf-lib/px/sprites/px_effects/beam_soft.png"') &&
      ibDeps.includes('wf.sdk') &&
      !ibDeps.includes('effects.sdk'),
    ibLua,
  );

  // 1) Burn DoT knockback (`burn_push`) + final `push`/`kind`, plus `beam.fire` (`wa.fire.spawn`) & `electricTazeMines`
  const burnTazeBeam = makeProject({
    customSprites: {},
    slot: 'uzi',
    based_on: 'stock.uzi',
    donorBaseline: stockDonorBaseline('uzi'),
    fireType: 'beam',
    electricTazeMines: true,
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      hurtMode: 'cone',
      interact: false,
      burnPush: 0.9,
      push: 5,
      kind: 'fire',
      electricTaze: true,
      fire: { enabled: true, mode: 'both', count: 4, durationMs: 2200, damage: 2, step: 48 },
    },
  });
  const burnTazeLua = generateLuaCode(burnTazeBeam);
  check(
    'beam burn emits burn_push, push, kind, wa.fire.spawn, and taze_mine on_taze_mine when electricTazeMines=true',
    burnTazeLua.includes('burn_push = 0.9') &&
      burnTazeLua.includes('push = 5') &&
      burnTazeLua.includes('interact = "burn"') &&
      burnTazeLua.includes('fire = { mode = "both"') &&
      burnTazeLua.includes('taze_mines = true') &&
      burnTazeLua.includes('on_taze_mine = function(m, w) taze_mine.taze(m'),
    burnTazeLua,
  );

  // Sustained beam hold duration + live_aim + gun.shot_interval_ms = 0 + on_buffer/on_discharge/on_end
  const sustainedBeam = makeProject({
    customSprites: {},
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      followAim: true,
      bufferFrames: 12,
      growFrames: 10,
      holdFrames: 40,
      fadeFrames: 8,
    },
    hold: {
      enabled: true,
      sheet: '',
      sheetFile: new File(['h'], 'hold.png'),
      frames: 4,
      sheetFrames: 4,
      fps: 15,
      animate: true,
      handType: 'mid',
      handRadius: 10,
      weapRadius: 8,
      scale: 1,
      handScale: 1,
      drawHand: true,
      thrown: false,
      putAway: true,
      keepWhileFiring: true,
      flashFile: new File(['f'], 'flash.png'),
      fireFrames: 4,
      fireFps: 15,
      fireHideMain: false,
    } as WeaponProject['hold'],
  });
  const sustainedBeamLua = generateLuaCode(sustainedBeam);
  check(
    'sustained beam emits gun.shot_interval_ms = 0, on_buffer (even without buffer sheet), on_discharge for >= grow+hold (50 ticks), and on_end stop trigger',
    sustainedBeamLua.includes('shot_interval_ms = 0,') &&
      sustainedBeamLua.includes('on_buffer = function(w, t) sb.hold_trigger(w, "buffer", t) end,') &&
      sustainedBeamLua.includes('on_discharge = function(w) sb.hold_trigger(w, "fire", 50) end,') &&
      sustainedBeamLua.includes(
        'on_end = function(w, _, interrupted) if interrupted then sb.hold_trigger(w, "stop") end end,',
      ),
    sustainedBeamLua,
  );

  check(
    'sequenced beam emits tail_frames matching grow + hold',
    beamSeqLua.includes(`tail_frames = ${DEFAULT_BEAM.growFrames + DEFAULT_BEAM.holdFrames},`),
    beamSeqLua,
  );

  // 2) Glow-only mine explosion (`shape = "none"`, independent `centerGlow`, `fireSpawn`, `electricTazeMines`) + placed mine emitter & ribbon
  const glowMine = makeProject({
    customSprites: {},
    slot: 'mine',
    based_on: 'stock.mine',
    donorBaseline: stockDonorBaseline('mine'),
    fireType: 'drop',
    electricTazeMines: true,
    body: {
      ...stockDonorBaseline('mine')!.body,
      fuse: false,
      proximity: 25,
    },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'blast',
      damageType: 'electric',
      shape: 'none',
      rainbow: true,
      centerGlow: { shape: 'spin_star', scale: 2.5, expand: 1.1, spin: 0.2, inner: true },
      fireSpawn: { enabled: true, count: 5, durationMs: 2400, damage: 1, upPower: 4, vy: -3 },
    },
    emitter: {
      ...DEFAULT_EMITTER,
      enabled: true,
      anchor: 'round',
      ring: { ...DEFAULT_EMITTER_RING, enabled: true, shape: 'star', radius: 18 },
    },
    ribbonTrail: {
      enabled: true,
      max: 8,
      every: 2,
      vanish: 2,
      coreWidth: 5,
      glowWidth: 10,
      noise: 0,
      rainbow: true,
      color: '#ffffff',
      target: 'main',
    },
  });
  const glowMineLua = generateLuaCode(glowMine);
  check(
    'glow-only electric mine emits shape="none", glow={shape="spin_star"}, fx.STAR, wa.fire.spawn, taze_mine, and mine on_place tracker',
    glowMineLua.includes('shape = "none"') &&
      glowMineLua.includes('glow = { shape = "spin_star"') &&
      glowMineLua.includes('fx.STAR') &&
      glowMineLua.includes('wa.fire.spawn') &&
      glowMineLua.includes('on_taze_mine = function(m, w) taze_mine.taze(m') &&
      glowMineLua.includes('on_place = { on = function(ev)') &&
      glowMineLua.includes('group = wa.mines'),
    glowMineLua,
  );

  // 3) electricTazeMines on melee
  const tazeMeleeLua = generateLuaCode(
    makeProject({
      customSprites: {},
      slot: 'bazooka',
      based_on: 'stock.bazooka',
      donorBaseline: stockDonorBaseline('bazooka'),
      fireType: 'melee',
      electricTazeMines: true,
      hold: { enabled: true, sheet: 'sprites/m/hold.png' } as any,
      melee: {
        ...stockDonorBaseline('bazooka') as any,
        enabled: true,
        kind: 'taze',
        damage: 25,
        push: 6,
        pushMode: 'aim',
        pushVx: 0,
        pushVy: -4,
        x: 20,
        y: 0,
        w: 24,
        h: 24,
        spareShooter: true,
        strikes: [{ frame: 2 }],
      },
    }),
  );
  check(
    'melee taze with electricTazeMines emits on_taze_mine using taze_mine',
    tazeMeleeLua.includes('taze_mine = require("wf-lib/electric/taze_mine")') &&
      tazeMeleeLua.includes('on_taze_mine = function(m, w) taze_mine.taze(m'),
    tazeMeleeLua,
  );

  // Poison is a status dose, not a hit kind. It reaches the custom blast, the
  // beam, the pierce and the melee hit, and every one is a `:poison(n)` call on
  // a worm (or, for the held blast, a worm inside the radius), never `kind`.
  check(
    'the poison preset is a replacement blast with a default dose of 2',
    EXPLOSION_PRESETS.poison.patch.mode === 'blast' &&
      EXPLOSION_PRESETS.poison.patch.poisonPower === 2,
    JSON.stringify(EXPLOSION_PRESETS.poison.patch),
  );

  const poisonBlastLua = generateLuaCode(
    makeProject({
      explosionEffect: {
        ...DEFAULT_EXPLOSION_EFFECT,
        enabled: true,
        mode: 'blast',
        poisonPower: 2,
      },
    }),
  );
  check(
    'custom blast carries poison = 2 into blast.explode',
    poisonBlastLua.includes('poison = 2,') &&
      !poisonBlastLua.includes('kind = "poison"'),
    poisonBlastLua,
  );
  const poisonOverlayLua = generateLuaCode(
    makeProject({
      explosionEffect: {
        ...DEFAULT_EXPLOSION_EFFECT,
        enabled: true,
        mode: 'effect',
        poisonPower: 9,
      },
    }),
  );
  check(
    'overlay burst drops the poison dose (it cannot own a blast)',
    !poisonOverlayLua.includes('poison = 9'),
    poisonOverlayLua,
  );

  const poisonBeamLua = generateLuaCode(
    makeProject({
      slot: 'shotgun',
      based_on: 'stock.shotgun',
      donorBaseline: stockDonorBaseline('shotgun'),
      fireType: 'beam',
      beam: { ...DEFAULT_BEAM, enabled: true, poisonPower: 3 },
    }),
  );
  check(
    'beam carries poison = 3 into the BEAM table',
    poisonBeamLua.includes('poison = 3,') &&
      !poisonBeamLua.includes('kind = "poison"'),
    poisonBeamLua,
  );

  const poisonStampLua = generateLuaCode(
    makeProject({
      slot: 'bazooka',
      based_on: 'stock.bazooka',
      donorBaseline: stockDonorBaseline('bazooka'),
      terrainStamp: {
        ...DEFAULT_TERRAIN_STAMP,
        enabled: true,
        onImpact: true,
        impact: {
          ...DEFAULT_TERRAIN_STAMP.impact,
          enabled: true,
          poisonPower: 5,
        },
      },
    }),
  );
  check(
    'pierce carries poison = 5 and calls o:poison on a worm hit',
    poisonStampLua.includes('poison = 5') &&
      poisonStampLua.includes('if STAMP_HIT.poison then o:poison(STAMP_HIT.poison) end') &&
      !poisonStampLua.includes('kind = "poison"'),
    poisonStampLua,
  );

  const poisonMeleeLua = generateLuaCode(
    makeProject({
      customSprites: {},
      slot: 'bazooka',
      based_on: 'stock.bazooka',
      donorBaseline: stockDonorBaseline('bazooka'),
      fireType: 'melee',
      hold: { enabled: true, sheet: 'sprites/m/hold.png' } as any,
      melee: {
        ...DEFAULT_MELEE,
        enabled: true,
        kind: 'normal',
        poisonPower: 7,
      },
    }),
  );
  check(
    'melee hit appends victim:poison(7) after the hit',
    poisonMeleeLua.includes(' victim:poison(7) end,') &&
      !poisonMeleeLua.includes('kind = "poison"'),
    poisonMeleeLua,
  );

  const parseFeatures = async (luaText: string) => {
    const scan = scanLua(luaText);
    return readBundleFeatures({
      weapon: {
        bundleId: 'x',
        bundleName: 'x',
        bundleDir: '',
        dependencies: [],
        spriteDecls: {},
        componentId: 'x',
        name: 'x',
        modulePath: '',
        source: scan.calls['wa.weapons.replace'],
      },
      files: [],
      moduleText: luaText,
      mappedPackArt: {},
      digging: false,
    });
  };

  const blastPoison = await parseFeatures(poisonBlastLua);
  check(
    'custom blast poison comes back with the burst',
    blastPoison.project.explosionEffect?.poisonPower === 2 &&
      blastPoison.project.explosionEffect?.mode === 'blast',
    JSON.stringify(blastPoison.project.explosionEffect),
  );
  const overlayPoison = await parseFeatures(poisonOverlayLua);
  check(
    'overlay import does not invent a poison dose',
    overlayPoison.project.explosionEffect?.poisonPower === 0,
    JSON.stringify(overlayPoison.project.explosionEffect),
  );

  const beamPoison = await parseFeatures(poisonBeamLua);
  check(
    'beam poison comes back with the beam',
    beamPoison.project.beam?.poisonPower === 3,
    JSON.stringify(beamPoison.project.beam),
  );

  const stampPoison = await parseFeatures(poisonStampLua);
  check(
    'pierce poison comes back with the impact',
    stampPoison.project.terrainStamp?.impact.poisonPower === 5,
    JSON.stringify(stampPoison.project.terrainStamp?.impact),
  );

  const meleePoison = await parseFeatures(poisonMeleeLua);
  check(
    'melee poison comes back with the strike',
    meleePoison.project.melee?.poisonPower === 7,
    JSON.stringify(meleePoison.project.melee),
  );

  check(
    'non-poison explosion presets explicitly zero poisonPower',
    EXPLOSION_PRESETS.electric.patch.poisonPower === 0 &&
      EXPLOSION_PRESETS.pyro.patch.poisonPower === 0 &&
      EXPLOSION_PRESETS.ember.patch.poisonPower === 0,
    JSON.stringify({
      electric: EXPLOSION_PRESETS.electric.patch.poisonPower,
      pyro: EXPLOSION_PRESETS.pyro.patch.poisonPower,
      ember: EXPLOSION_PRESETS.ember.patch.poisonPower,
    }),
  );

  const poisonPresetLua = generateLuaCode(
    makeProject({
      explosionEffect: {
        ...DEFAULT_EXPLOSION_EFFECT,
        ...EXPLOSION_PRESETS.poison.patch,
        preset: 'poison',
      },
    }),
  );
  const poisonPresetParsed = await parseFeatures(poisonPresetLua);
  check(
    'poison preset matches grenade.lua settings and round-trips as preset === "poison"',
    poisonPresetParsed.project.explosionEffect?.preset === 'poison' &&
      poisonPresetParsed.project.explosionEffect?.mode === 'blast' &&
      poisonPresetParsed.project.explosionEffect?.poisonPower === 2 &&
      poisonPresetParsed.project.explosionEffect?.color === '#162211' &&
      poisonPresetParsed.project.explosionEffect?.rebufferAt === 22 &&
      poisonPresetParsed.project.explosionEffect?.centerGlow?.shape === 'spin_star' &&
      poisonPresetParsed.project.explosionEffect?.centerGlow?.color === '#133b02',
    JSON.stringify(poisonPresetParsed.project.explosionEffect),
  );

  // Beam cut_shape presets: torch, drill, and circle default
  const torchCutLua = generateLuaCode(
    makeProject({
      customSprites: {},
      slot: 'handgun',
      based_on: 'stock.handgun',
      donorBaseline: stockDonorBaseline('handgun'),
      fireType: 'beam',
      beam: { ...DEFAULT_BEAM, enabled: true, terrainCut: true, cutShape: 'torch', cutRadius: 16 },
    }),
  );
  const drillCutLua = generateLuaCode(
    makeProject({
      customSprites: {},
      slot: 'handgun',
      based_on: 'stock.handgun',
      donorBaseline: stockDonorBaseline('handgun'),
      fireType: 'beam',
      beam: { ...DEFAULT_BEAM, enabled: true, terrainCut: true, cutShape: 'drill', cutRadius: 16 },
    }),
  );
  const circleCutLua = generateLuaCode(
    makeProject({
      customSprites: {},
      slot: 'handgun',
      based_on: 'stock.handgun',
      donorBaseline: stockDonorBaseline('handgun'),
      fireType: 'beam',
      beam: { ...DEFAULT_BEAM, enabled: true, terrainCut: true, cutShape: 'circle', cutRadius: 18 },
    }),
  );
  const torchCutParsed = await parseFeatures(torchCutLua);
  check(
    'beam cutShape="torch" emits cut_shape="torch" without cut= and round-trips; drill emits cut_shape="drill"; circle emits cut=18 without cut_shape',
    torchCutLua.includes('cut_shape = "torch",') &&
      !torchCutLua.includes('      cut = ') &&
      torchCutParsed.project.beam?.terrainCut === true &&
      torchCutParsed.project.beam?.cutShape === 'torch' &&
      drillCutLua.includes('cut_shape = "drill",') &&
      !drillCutLua.includes('      cut = ') &&
      circleCutLua.includes('      cut = 18,') &&
      !circleCutLua.includes('cut_shape ='),
    `${torchCutLua}\n---\n${drillCutLua}\n---\n${circleCutLua}`,
  );

  // Beam Pre-Buffer Beam (converge + jagged + custom color + artStyle + depth) + round-trip
  const preBufBeamProj = makeProject({
    customSprites: {},
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      bufferFrames: 25,
      preBuffer: {
        enabled: true,
        showBeam: true,
        showOrb: false,
        orbScale: 1.5,
        orbMotes: 4,
        range: 260,
        stopOnTerrain: false,
        reach: 'converge',
        convergeSpread: 44,
        path: 'jagged',
        bulge: 16,
        noise: 12,
        points: 10,
        coreWidth: 5,
        tipWidth: 2,
        glowWidth: 14,
        endWidthScale: 1.6,
        color: '#ff3b30',
        rainbow: true,
        alphaStart: 0.25,
        alphaEnd: 0.95,
        pulse: 0.3,
        flicker: 0.15,
        artStyle: 'plasma',
        depth: 'EFFECTS',
      },
    },
  });
  const preBufLua = generateLuaCode(preBufBeamProj);
  const preBufParsed = await parseFeatures(preBufLua);
  check(
    'beam preBuffer emits pre_buffer table + extra artStyle sheets and round-trips all fields',
    preBufLua.includes('pre_buffer = {') &&
      preBufLua.includes('reach = "converge"') &&
      preBufLua.includes('converge_spread = 44') &&
      preBufLua.includes('path = "jagged"') &&
      preBufLua.includes('beam_plasma.png') &&
      preBufLua.includes('depth = wa.depth.EFFECTS') &&
      preBufParsed.project.beam?.preBuffer?.enabled === true &&
      preBufParsed.project.beam?.preBuffer?.showOrb === false &&
      preBufParsed.project.beam?.preBuffer?.reach === 'converge' &&
      preBufParsed.project.beam?.preBuffer?.convergeSpread === 44 &&
      preBufParsed.project.beam?.preBuffer?.path === 'jagged' &&
      preBufParsed.project.beam?.preBuffer?.noise === 12 &&
      preBufParsed.project.beam?.preBuffer?.color === '#ff3b30' &&
      preBufParsed.project.beam?.preBuffer?.rainbow === true &&
      preBufParsed.project.beam?.preBuffer?.artStyle === 'plasma' &&
      preBufParsed.project.beam?.preBuffer?.depth === 'EFFECTS',
    `${preBufLua}\n---\n${JSON.stringify(preBufParsed.project.beam?.preBuffer)}`,
  );

  // Full Effect Manager Explosion Spawner on beam: mode='effect' (fx.burst + fireSpawn)
  const beamFxBurstProj = makeProject({
    customSprites: {},
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    beam: { ...DEFAULT_BEAM, enabled: true },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'effect',
      radius: 46,
      color: '#ff9900',
      thickness: 6,
      noise: 1.4,
      duration: 24,
      live: 30,
      shape: 'star',
      starPoints: 6,
      style: 'soft',
      centerGlow: { shape: 'orb', scale: 2.4, expand: 0.9, spin: 0.16, inner: false, color: '#fff0aa' },
      rebuffer: true,
      rebufferMode: 'flash',
      rebufferAt: 14,
      fireSpawn: { enabled: true, count: 6, durationMs: 3000, damage: 4, upPower: 75, vy: -3.5 },
    },
  });
  const beamFxBurstLua = generateLuaCode(beamFxBurstProj);
  const beamFxBurstDeps = autoDependenciesForProject(beamFxBurstProj).map((d) => d.id);
  const beamFxBurstParsed = await parseFeatures(beamFxBurstLua);
  check(
    'beam explosionEffect mode="effect" emits full fx.burst + wa.fire.spawn, claims fx.STAR + wf.sdk, and round-trips into project.explosionEffect',
    beamFxBurstLua.includes('fx.burst{') &&
      beamFxBurstLua.includes('thickness = 6,') &&
      beamFxBurstLua.includes('duration = 24,') &&
      beamFxBurstLua.includes('wa.fire.spawn(') &&
      beamFxBurstLua.includes('fx.STAR') &&
      beamFxBurstLua.includes('"wf-lib/px/sprites/px_effects/beam_soft.png"') &&
      !beamFxBurstLua.includes('custom_explosion') &&
      beamFxBurstDeps.includes('wf.sdk') &&
      !beamFxBurstDeps.includes('effects.sdk') &&
      beamFxBurstParsed.project.explosionEffect?.enabled === true &&
      beamFxBurstParsed.project.explosionEffect?.mode === 'effect' &&
      beamFxBurstParsed.project.explosionEffect?.radius === 46 &&
      beamFxBurstParsed.project.explosionEffect?.thickness === 6 &&
      beamFxBurstParsed.project.explosionEffect?.duration === 24 &&
      beamFxBurstParsed.project.explosionEffect?.shape === 'star' &&
      beamFxBurstParsed.project.explosionEffect?.starPoints === 6 &&
      beamFxBurstParsed.project.explosionEffect?.style === 'soft' &&
      beamFxBurstParsed.project.explosionEffect?.centerGlow?.shape === 'orb' &&
      beamFxBurstParsed.project.explosionEffect?.fireSpawn?.enabled === true &&
      beamFxBurstParsed.project.explosionEffect?.fireSpawn?.count === 6 &&
      !beamFxBurstParsed.project.beam?.impactBurst?.enabled,
    `${beamFxBurstLua}\n---\n${JSON.stringify(beamFxBurstParsed.project.explosionEffect)}`,
  );

  // Full Effect Manager Explosion Spawner on beam: mode='blast' (blast.explode + electric + taze_mine + poison)
  const beamFxBlastProj = makeProject({
    customSprites: {},
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    electricTazeMines: true,
    beam: { ...DEFAULT_BEAM, enabled: true },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'blast',
      radius: 58,
      damage: 42,
      push: 8,
      hole: 34,
      damageType: 'electric',
      poisonPower: 3,
      sound: 'default',
      color: '#38bdf8',
      shape: 'spin_star',
      starPoints: 5,
      spin: 0.22,
    },
  });
  const beamFxBlastLua = generateLuaCode(beamFxBlastProj);
  const beamFxBlastDeps = autoDependenciesForProject(beamFxBlastProj).map((d) => d.id);
  const beamFxBlastParsed = await parseFeatures(beamFxBlastLua);
  check(
    'beam explosionEffect mode="blast" emits blast.explode + zap + taze_mine + poison + px.electric + wf.sdk and round-trips',
    beamFxBlastLua.includes('local blast = require("wf-lib/effects/custom_explosion")') &&
      beamFxBlastLua.includes('blast.explode{') &&
      beamFxBlastLua.includes('damage = 42,') &&
      beamFxBlastLua.includes('hole = 34,') &&
      beamFxBlastLua.includes('kind = "taze",') &&
      beamFxBlastLua.includes('poison = 3,') &&
      beamFxBlastLua.includes('zap.set_message_electric(') &&
      beamFxBlastLua.includes('on_taze_mine = function(m, w) taze_mine.taze(') &&
      beamFxBlastDeps.includes('wf.sdk') &&
      !beamFxBlastDeps.includes('effects.sdk') &&
      beamFxBlastDeps.includes('px.electric') &&
      beamFxBlastParsed.project.explosionEffect?.enabled === true &&
      beamFxBlastParsed.project.explosionEffect?.mode === 'blast' &&
      beamFxBlastParsed.project.explosionEffect?.damage === 42 &&
      beamFxBlastParsed.project.explosionEffect?.hole === 34 &&
      beamFxBlastParsed.project.explosionEffect?.damageType === 'electric' &&
      beamFxBlastParsed.project.explosionEffect?.poisonPower === 3 &&
      beamFxBlastParsed.project.explosionEffect?.shape === 'spin_star',
    `${beamFxBlastLua}\n---\n${JSON.stringify(beamFxBlastParsed.project.explosionEffect)}`,
  );
}

// ---- Custom brush trails: default sheet, native suppression, manifest -------
{
  const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'trail.png', { type: 'image/png' });
  const baseMissile = makeProject().missileSprite!;
  const trail = {
    ...DEFAULT_FLIGHT_TRAIL,
    enabled: true,
    sheetFile: pngFile,
    frames: 2,
  };
  const trailProject = makeProject({
    customSprites: {},
    missileSprite: { ...baseMissile, enabled: true, mode: 'custom', hideStock: true, anim: 'track', sheetFile: pngFile, trail },
  });
  const trailLua = generateLuaCode(trailProject);
  const trailToml = generateModToml(trailProject);
  const mainPath = flightTrailSheetPath(trailProject, 'main');
  check(
    'a custom main trail emits its sheet and every knob',
    trailLua.includes(`sheet = "${mainPath}"`) &&
      trailLua.includes('hide_native_trail = true,') &&
      trailLua.includes('play_mode = "lifetime",') &&
      trailLua.includes('depth = wa.depth.EFFECTS,') &&
      trailLua.includes('max_particles = 160,'),
    trailLua,
  );
  check(
    'the custom main trail suppresses the stock record trail',
    trailLua.includes('trail = { sprite = 0 },'),
    trailLua,
  );
  check(
    'the manifest declares the trail sheet with its frame count',
    trailToml.includes(`[sprites."${mainPath}"]`) &&
      trailToml.includes('frames = 2\n') &&
      trailToml.includes('play = "loop"'),
    trailToml,
  );

  const bitTrailProject = makeProject({
    burst: 'clusters',
    body: { ...DEFAULT_BODY, cluster: true, clustlet: { ...DEFAULT_CLUSTLET, bit_action: 'bounce' } },
    missileSprite: { ...baseMissile, enabled: true, mode: 'custom', hideStock: true, anim: 'track', sheetFile: pngFile },
    bitFlight: {
      ...DEFAULT_ROLE_ART,
      mode: 'builder',
      sheetFile: pngFile,
      trail: { ...DEFAULT_FLIGHT_TRAIL, enabled: true, sheetFile: pngFile },
    },
  });
  const bitTrailLua = generateLuaCode(bitTrailProject);
  check(
    'a custom bit trail emits its sheet and suppresses the stock bit trail',
    bitTrailLua.includes(`sheet = "${flightTrailSheetPath(bitTrailProject, 'bit')}"`) &&
      bitTrailLua.includes('sprite = 0, power = 0, speed = 0,'),
    bitTrailLua,
  );

  const homingTrailProject = makeProject({
    action: 'homing',
    missileSprite: { ...baseMissile, enabled: true, mode: 'custom', hideStock: true, anim: 'track', sheetFile: pngFile },
    behaviorArt: {
      homing: {
        ...DEFAULT_ROLE_ART,
        mode: 'builder',
        sheetFile: pngFile,
        trail: { ...DEFAULT_FLIGHT_TRAIL, enabled: true, sheetFile: pngFile },
      },
    },
  });
  const homingTrailLua = generateLuaCode(homingTrailProject);
  check(
    'a custom homing trail emits its sheet and suppresses the stock homing trail',
    homingTrailLua.includes(`sheet = "${flightTrailSheetPath(homingTrailProject, 'homing')}"`) &&
      homingTrailLua.includes('sprite = 0, power = 0, speed = 0,'),
    homingTrailLua,
  );
}

// ---- a ground-only roaming animal is not forced to fly by the builder -----
{
  const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'roam.png', { type: 'image/png' });
  const roamProject = makeProject({
    action: 'roam',
    roamConfig: {
      ...DEFAULT_ROAM,
      flight_1: 0,
      flight_2: 0,
      grounded: true,
    },
    missileSprite: {
      enabled: true,
      mode: 'custom',
      stockSprite: '',
      sheet: '',
      sheetFile: pngFile,
      anim: 'track',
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
  });
  const groundedLua = generateLuaCode(roamProject);
  check(
    'a grounded roam builder writes sheep.flight_1/2 = 0 and no roam table',
    groundedLua.includes('        flight_1 = 0,') &&
      groundedLua.includes('        flight_2 = 0,') &&
      !groundedLua.includes('699') &&
      !/^\s+roam = (true|\{ walk)/m.test(groundedLua),
    groundedLua,
  );

  const flyingLua = generateLuaCode({
    ...roamProject,
    roamConfig: { ...roamProject.roamConfig, grounded: false },
  });
  check(
    'turning the ground flag off gives the builder its 699 takeoff sentinel again',
    flyingLua.includes('        flight_1 = 699,') &&
      flyingLua.includes('        flight_2 = 699,') &&
      /^\s+roam = \{ walk = \d+, fly = 699 \},/m.test(flyingLua),
    flyingLua,
  );
}

// ---- Flame Thrower: its own record group, never the gun's ------------------
{
  const base = stockDonor('flame_thrower') as Partial<WeaponProject>;
  const spray = makeProject({
    based_on: 'stock.flame_thrower',
    fireType: 'spray',
    donorBaseline: stockDonorBaseline('flame_thrower'),
    body: { ...DEFAULT_BODY, ...(base.body ?? {}) },
    recordOverrides: { ...(base.recordOverrides ?? {}) },
  });
  const plainLua = generateLuaCode(spray);
  check(
    'an untouched Flame Thrower writes no native group at all',
    !plainLua.includes('flame_thrower =') && !/^\s+gun = \{/m.test(plainLua),
    plainLua,
  );

  const edited = generateLuaCode({
    ...spray,
    recordOverrides: {
      ...spray.recordOverrides,
      'flame_thrower.spread_generations': 2,
      'flame_thrower.spread_delay_ms': 200,
      'flame_thrower.burn_time_ms': 4000,
      'flame_thrower.decay_mode': 1,
    },
  });
  check(
    'a Flame Thrower writes its own group with the changed fire fields',
    edited.includes('      flame_thrower = {') &&
      edited.includes('        spread_generations = 2,') &&
      edited.includes('        spread_delay_ms = 200,') &&
      edited.includes('        burn_time_ms = 4000,') &&
      edited.includes('        decay_mode = 1,'),
    edited,
  );
  check(
    'and never gun fields, which the engine refuses on a spray',
    !/^\s+gun = \{/m.test(edited),
    edited,
  );

  const flood = generateLuaCode({
    ...spray,
    recordOverrides: { ...spray.recordOverrides, 'flame_thrower.flames': 112 },
  });
  check(
    'a changed flame count is written and the untouched fields are left to the engine',
    flood.includes('        flames = 112,') && !flood.includes('spread_delay_ms ='),
    flood,
  );

  const gunLua = generateLuaCode(
    makeProject({
      recordOverrides: { ...makeProject().recordOverrides, 'flame_thrower.flames': 5 },
    }),
  );
  check('a gun weapon ignores flame_thrower overrides', !gunLua.includes('flame_thrower ='), gunLua);
}

// ---- Armageddon: its own nested meteor group, never the missile's ----------
{
  const base = stockDonor('armageddon') as Partial<WeaponProject>;
  const meteor = makeProject({
    based_on: 'stock.armageddon',
    fireType: 'special',
    specialSubtype: 24,
    donorBaseline: stockDonorBaseline('armageddon'),
    body: { ...DEFAULT_BODY, ...(base.body ?? {}) },
    action: 'bounce',
    recordOverrides: { ...(base.recordOverrides ?? {}) },
  });
  const plain = generateLuaCode(meteor);
  check(
    'an untouched Armageddon writes no meteor group at all',
    !plain.includes('armageddon =') && !/^\s+missile = \{/m.test(plain),
    plain,
  );
  check(
    'and inherits special subtype 24 from its donor',
    !/subtype = 24/.test(plain),
    plain,
  );

  const edited = generateLuaCode({
    ...meteor,
    recordOverrides: {
      ...meteor.recordOverrides,
      'armageddon.meteor.explosion.power': 120,
      'armageddon.meteor.trail.power': 80,
    },
  });
  check(
    'a changed meteor field nests under armageddon.meteor',
    edited.includes('      armageddon = {') &&
      edited.includes('        meteor = {') &&
      edited.includes('          explosion = {') &&
      edited.includes('            power = 120,') &&
      edited.includes('          trail = {') &&
      edited.includes('            power = 80,'),
    edited,
  );
  check('an Armageddon never writes a missile slab', !/^\s+missile = \{/m.test(edited), edited);

  const homing = generateLuaCode({ ...meteor, action: 'homing' });
  check(
    'switching the meteor action writes the action and the full homing group without empty sprite strings',
    homing.includes('          action = 1,') &&
      homing.includes('          homing = {') &&
      homing.includes('            time = 5000,') &&
      !homing.includes('sprite = "",'),
    homing,
  );

  const otherDonor = generateLuaCode({
    ...meteor,
    based_on: 'stock.grenade',
    donorBaseline: stockDonorBaseline('grenade'),
    recordOverrides: {},
  });
  check(
    'subtype 24 on a missile donor writes the whole meteor body without empty sprite strings',
    otherDonor.includes('      armageddon = {') &&
      otherDonor.includes('          sprite = "66",') &&
      otherDonor.includes('subtype = 24') &&
      !otherDonor.includes('sprite = "",'),
    otherDonor,
  );

  const punch = generateLuaCode({
    ...makeProject({ fireType: 'special', specialSubtype: 1 }),
    recordOverrides: { 'armageddon.meteor.explosion.power': 100 },
  });
  check('a non-Armageddon special ignores meteor overrides', !punch.includes('armageddon ='), punch);

  const seqOnArmageddon = generateLuaCode({
    ...meteor,
    fireSequence: { ...DEFAULT_FIRE_SEQUENCE, enabled: true, count: 5 },
  });
  check(
    'special weapons hide fireSequence and never emit firing.sequence or nested projectile',
    !supportsFireSequence(meteor) &&
      !supportsFireSequence({ ...meteor, specialSubtype: 1 }) &&
      !seqOnArmageddon.includes('firing.sequence') &&
      !seqOnArmageddon.includes('projectile = {'),
    seqOnArmageddon,
  );
}

// ---- Muzzle flash FX (`particles` & `explosion` modes, auto triggers) ----
{
  // 1. Built-in orb (`wfws.sdk` only, no `wf.sdk`, instant gun fires on press).
  const gun = makeProject({
    id: 'wfws.muzzle.orb',
    based_on: 'stock.shotgun',
    donorBaseline: stockDonorBaseline('shotgun'),
    fireType: 'hitscan',
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      trigger: 'auto',
      art: 'orb',
      forward: 22,
      side: 2,
      lift: -3,
      count: 12,
    },
  });
  const gunLua = generateLuaCode(gun);
  const gunDeps = autoDependenciesForProject(gun).map((d) => d.id);
  check(
    'muzzle particles orb uses wfws.sdk only without wf.sdk or unused trail local',
    gunDeps.includes('wfws.sdk') &&
      !gunDeps.includes('wf.sdk') &&
      !gunDeps.includes('effects.sdk') &&
      gunLua.includes('local particle = require("wf-lib/wfws_trail")') &&
      !gunLua.includes('local trail = require(') &&
      !gunLua.includes('local fx = require(') &&
      gunLua.includes('local MUZZLE_POOL = particle.create{') &&
      gunLua.includes('sheet = "wf-lib/wfws/sprites/beam_orb.png"') &&
      gunLua.includes('particle.on_fire(MUZZLE_POOL, { weapon = ctx.id, msg = "fire", forward = 22, side = 2, lift = -3, count = 12,'),
    gunLua,
  );

  // 2. Built-in wf.sdk sheet (`spark`): requires px_effects + claims fx.SPARK, without fx.install or unused trail.
  const sparkGun = makeProject({
    ...gun,
    id: 'wfws.muzzle.spark',
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      art: 'spark',
      cellW: 60,
      cellH: 60,
      frames: 10,
    },
  });
  const sparkLua = generateLuaCode(sparkGun);
  const sparkDeps = autoDependenciesForProject(sparkGun).map((d) => d.id);
  check(
    'muzzle spark requires px_effects for fx.SPARK and wf.sdk without emitting unused trail local or fx.install',
    sparkDeps.includes('wf.sdk') &&
      !sparkDeps.includes('effects.sdk') &&
      sparkLua.includes('local fx = require("wf-lib/effects/px_effects")') &&
      !sparkLua.includes('local trail = require(') &&
      !sparkLua.includes('fx.install{') &&
      sparkLua.includes('sheet = fx.SPARK') &&
      sparkLua.includes('sprites = { fx.SPARK }'),
    sparkLua,
  );

  // Legacy extraDependencies: ['effects.sdk'] normalizes cleanly to wf.sdk without duplicating or emitting effects.sdk.
  const legacyToml = generateModToml(
    makeProject({
      extraDependencies: ['effects.sdk'],
      ribbonTrail: { ...DEFAULT_FLIGHT_TRAIL, enabled: true, style: 'plasma' } as never,
    }),
  );
  const legacyPlasma = generateModToml(
    makeProject({
      extraDependencies: ['effects.sdk', 'wf.sdk'],
      explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: true, style: 'plasma' },
    }),
  );
  const legacyPlasmaLua = generateLuaCode(
    makeProject({
      explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: true, style: 'plasma' },
    }),
  );
  check(
    'legacy extraDependencies effects.sdk normalizes to wf.sdk and plasma style claims wf-lib/px/sprites/px_effects',
    legacyToml.includes('dependencies = ["wf.sdk"]') &&
      legacyPlasma.includes('dependencies = ["wf.sdk"]') &&
      !legacyPlasma.includes('effects.sdk') &&
      legacyPlasmaLua.includes('"wf-lib/px/sprites/px_effects/beam_plasma.png"'),
    `${legacyPlasma}\n---\n${legacyPlasmaLua}`,
  );

  // 3. Custom PNG sheet declares [sprites] in mod.toml and claims gpu_prefix = "sprites/".
  const customGun = makeProject({
    ...gun,
    id: 'wfws.muzzle.custom',
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      art: 'custom',
      frames: 4,
      fps: 20,
      cellW: 24,
      cellH: 24,
    },
  });
  const customLua = generateLuaCode(customGun);
  const customToml = generateModToml(customGun);
  check(
    'muzzle custom PNG emits gpu_prefix and sprite sheet table in mod.toml',
    customLua.includes('"sprites/custom/muzzle_flash.png"') &&
      customLua.includes('gpu_prefix = "sprites/"') &&
      customToml.includes('[sprites."sprites/custom/muzzle_flash.png"]') &&
      customToml.includes('frames = 4') &&
      customToml.includes('fps = 20'),
    `${customToml}\n---\n${customLua}`,
  );

  // 4. Chargeable power grenade auto-resolves to WEAPON_RELEASED ("release").
  const grenade = makeProject({
    id: 'wfws.muzzle.release',
    fireType: 'power',
    recordOverrides: { 'fires.launch_power_pct': 0 },
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      trigger: 'auto',
      art: 'orb',
    },
  });
  const grenadeLua = generateLuaCode(grenade);
  check(
    'chargeable power weapon resolves auto muzzle trigger to release',
    grenadeLua.includes('msg = "release",'),
    grenadeLua,
  );

  // 5. Explosion burst mode (`wf.sdk` `fx.burst`) without MUZZLE_POOL.
  const expGun = makeProject({
    ...gun,
    id: 'wfws.muzzle.boom',
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'explosion',
      trigger: 'space',
    },
  });
  const expLua = generateLuaCode(expGun);
  check(
    'muzzle explosion burst emits muzzle_burst + fx.install + wf.sdk claims',
    expLua.includes('local trail = require("wf-lib/effects/trail")') &&
      expLua.includes('local fx = require("wf-lib/effects/px_effects")') &&
      expLua.includes('local function muzzle_burst(mx, my)') &&
      expLua.includes('fx.burst{') &&
      expLua.includes('particle.on_fire(muzzle_burst, { weapon = ctx.id, msg = "space",') &&
      expLua.includes('fx.install{ trail = false, depth = { burst = wa.depth.FRONT } }') &&
      expLua.includes('fx.STAR') &&
      !expLua.includes('MUZZLE_POOL'),
    expLua,
  );

  // 6. Beam + auto trigger fires directly from BEAM.on_discharge.
  const beamMuzzle = makeProject({
    id: 'wfws.muzzle.beam',
    fireType: 'beam',
    beam: { ...DEFAULT_BEAM, enabled: true },
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      trigger: 'auto',
      art: 'orb_plasma',
    },
  });
  const beamMuzzleLua = generateLuaCode(beamMuzzle);
  check(
    'beam with auto muzzle trigger emits BEAM.on_discharge particle.trigger without particle.on_fire',
    beamMuzzleLua.includes('local MUZZLE_OPTS = { forward = 18, side = 0, lift = 0,') &&
      beamMuzzleLua.includes('on_discharge = function(w) particle.trigger(MUZZLE_POOL, w, MUZZLE_OPTS) end,') &&
      !beamMuzzleLua.includes('particle.on_fire('),
    beamMuzzleLua,
  );

  // 7. Timed fireSequence + auto trigger fires directly from SEQ.on_shot.
  const seqMuzzle = makeProject({
    id: 'wfws.muzzle.seq',
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      count: 4,
      intervalMs: 120,
    },
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      trigger: 'auto',
      art: 'orb_soft',
    },
  });
  const seqMuzzleLua = generateLuaCode(seqMuzzle);
  check(
    'timed sequence with auto muzzle trigger emits SEQ.on_shot particle.trigger without particle.on_fire',
    seqMuzzleLua.includes('local MUZZLE_OPTS = { forward = 18, side = 0, lift = 0,') &&
      seqMuzzleLua.includes('on_shot = function(_, w) particle.trigger(MUZZLE_POOL, w, MUZZLE_OPTS) end,') &&
      !seqMuzzleLua.includes('particle.on_fire('),
    seqMuzzleLua,
  );

  // 8. Sequenced fanned beam + auto muzzle trigger moves trigger to SEQ.on_shot (once per volley, not per pellet in BEAM.on_discharge).
  const seqBeamMuzzle = makeProject({
    id: 'wfws.muzzle.seqbeam',
    fireType: 'beam',
    beam: { ...DEFAULT_BEAM, enabled: true },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      count: 4,
      intervalMs: 120,
      burstSize: 3,
      spreadDeg: 14,
    },
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      trigger: 'auto',
      art: 'spark',
    },
  });
  const seqBeamLua = generateLuaCode(seqBeamMuzzle);
  check(
    'sequenced beam with auto muzzle trigger emits SEQ.on_shot particle.trigger and omits BEAM.on_discharge trigger',
    seqBeamLua.includes('local MUZZLE_OPTS = { forward = 18, side = 0, lift = 0,') &&
      seqBeamLua.includes('on_shot = function(_, w) particle.trigger(MUZZLE_POOL, w, MUZZLE_OPTS) end,') &&
      !/on_discharge\s*=.*particle\.trigger/.test(seqBeamLua) &&
      !seqBeamLua.includes('particle.on_fire('),
    seqBeamLua,
  );

  // 9. Native gun burst + auto muzzle trigger emits PAYLOAD.on_shot particle.trigger.
  const nativeSeqMuzzle = makeProject({
    ...gun,
    id: 'wfws.muzzle.nativeseq',
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'native',
      count: 4,
      intervalMs: 100,
    },
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'particles',
      trigger: 'auto',
      art: 'orb',
    },
  });
  const nativeSeqLua = generateLuaCode(nativeSeqMuzzle);
  check(
    'native gun burst with auto muzzle trigger emits PAYLOAD.on_shot particle.trigger without particle.on_fire',
    nativeSeqLua.includes('local MUZZLE_OPTS = { forward = 18, side = 0, lift = 0,') &&
      nativeSeqLua.includes('on_shot = function(_, w) particle.trigger(MUZZLE_POOL, w, MUZZLE_OPTS) end,') &&
      !nativeSeqLua.includes('particle.on_fire('),
    nativeSeqLua,
  );
}

// Beam hold defaults (when unmodified)
{
  const untouchedHold = { ...DEFAULT_IMPORT_HOLD };
  const beamApplied = applyBeamHoldDefaults(untouchedHold);
  check(
    'applyBeamHoldDefaults sets launchable (thrown=false), keepWhileFiring=true, putAway=true when unmodified',
    isHoldFireModeUnmodified(untouchedHold) &&
      beamApplied.thrown === false &&
      beamApplied.keepWhileFiring === true &&
      beamApplied.putAway === true,
  );

  const customizedHold = { ...untouchedHold, fireModeCustomized: true };
  const preservedCustomized = applyBeamHoldDefaults(customizedHold);
  check(
    'applyBeamHoldDefaults preserves explicit user/import hold choices when fireModeCustomized is set',
    !isHoldFireModeUnmodified(customizedHold) &&
      preservedCustomized.thrown === true &&
      preservedCustomized.keepWhileFiring === false &&
      preservedCustomized.putAway === false,
  );

  const modifiedValueHold = { ...untouchedHold, thrown: false, putAway: true, keepWhileFiring: false };
  const preservedModifiedValue = applyBeamHoldDefaults(modifiedValueHold);
  check(
    'applyBeamHoldDefaults preserves non-default hold flags even without fireModeCustomized',
    !isHoldFireModeUnmodified(modifiedValueHold) &&
      preservedModifiedValue.thrown === false &&
      preservedModifiedValue.putAway === true &&
      preservedModifiedValue.keepWhileFiring === false,
  );
}

// Cluster-bit explosionEffect emission & round-trip (with and without flight builder)
{
  const dummyPng = new File([new Uint8Array([137, 80, 78, 71])], 'm.png', { type: 'image/png' });
  const clusterDonor = stockDonor('cluster_bomb') as Partial<WeaponProject>;
  const clusterBase = (patch: Partial<WeaponProject>): WeaponProject =>
    makeProject({
      ...(clusterDonor as WeaponProject),
      id: 'wfws.cluster.fx',
      name: 'Cluster FX',
      slot: 'cluster_bomb',
      based_on: 'stock.cluster_bomb',
      donorBaseline: stockDonorBaseline('cluster_bomb'),
      burst: 'clusters',
      body: {
        ...DEFAULT_BODY,
        ...(clusterDonor.body ?? {}),
        cluster: true,
      },
      recordOverrides: { ...(clusterDonor.recordOverrides ?? {}) },
      ...patch,
    });

  const roundTripClusterFx = async (luaText: string) => {
    const scan = scanLua(luaText);
    const split = splitModule(luaText);
    const own = ownOutputOf(split);
    const parsed = await readBundleFeatures({
      weapon: {
        bundleId: 'x',
        bundleName: 'x',
        bundleDir: '',
        dependencies: [],
        spriteDecls: {},
        componentId: 'x',
        name: 'x',
        modulePath: '',
        source: scan.calls['wa.weapons.replace'],
      },
      files: [],
      moduleText: luaText,
      mappedPackArt: {},
      digging: false,
    });
    const luaErrors = checkLua(luaText, { mode: 'module' }).filter((f) => f.severity === 'error');
    const customExplode = parsed.carriedHooks.find((h) => h.key === 'on_explode');
    return { parsed, own, luaErrors, customExplode };
  };

  // 1. mode='effect', target='bit', builder ON with bits='inherit'
  const bitEffectBuilderProj = clusterBase({
    missileSprite: {
      enabled: true,
      mode: 'custom',
      stockSprite: '',
      sheet: '',
      anim: 'rotation',
      frames: 1,
      fps: 15,
      animSpeed: 1,
      spinRate: 0,
      scale: 1,
      mirror: true,
      z: 5,
      hideStock: true,
      animate: false,
      spin: false,
      sheetFile: dummyPng,
    },
    bitFlight: { ...DEFAULT_ROLE_ART, mode: 'inherit' },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'effect',
      target: 'bit',
    },
  });
  const bitEffectBuilderLua = generateLuaCode(bitEffectBuilderProj);
  const bitEffectBuilderRt = await roundTripClusterFx(bitEffectBuilderLua);
  check(
    'cluster explosionEffect mode=effect target=bit (builder ON) emits trigger_explosion_fx, sb.role bit watcher, 0 errors, and round-trips cleanly',
    bitEffectBuilderLua.includes('local function trigger_explosion_fx(x, y, owner)') &&
      bitEffectBuilderLua.includes('local BIT_BOOM_LIVE = {}') &&
      bitEffectBuilderLua.includes('local BIT_BOOM_IDS = {}') &&
      bitEffectBuilderLua.includes('local role = sb.role and sb.role(m.id)') &&
      bitEffectBuilderLua.includes('wa.msg.FRAME_FINISH') &&
      bitEffectBuilderRt.luaErrors.length === 0 &&
      bitEffectBuilderRt.parsed.project.explosionEffect?.target === 'bit' &&
      !bitEffectBuilderRt.customExplode &&
      bitEffectBuilderRt.own.foreign.length === 0,
    JSON.stringify({
      errors: bitEffectBuilderRt.luaErrors,
      target: bitEffectBuilderRt.parsed.project.explosionEffect?.target,
      customExplode: bitEffectBuilderRt.customExplode,
      foreign: bitEffectBuilderRt.own.foreign,
    }),
  );

  // 2. mode='blast', target='bit', builder OFF
  const bitBlastNoBuilderProj = clusterBase({
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'blast',
      damage: 45,
      target: 'bit',
    },
  });
  const bitBlastNoBuilderLua = generateLuaCode(bitBlastNoBuilderProj);
  const bitBlastNoBuilderRt = await roundTripClusterFx(bitBlastNoBuilderLua);
  const mainExplosionSilenced = /missile\s*=\s*\{[^}]*explosion\s*=\s*\{\s*power\s*=\s*0/s.test(
    bitBlastNoBuilderLua,
  );
  const bitExplosionSilenced =
    /bit\s*=\s*\{[\s\S]*explosion\s*=\s*\{\s*power\s*=\s*0,\s*push_pct\s*=\s*0,/.test(
      bitBlastNoBuilderLua,
    );
  check(
    'cluster explosionEffect mode=blast target=bit (builder OFF) silences only clusters.bit.explosion, uses BIT_BOOM_MAIN fallback, and round-trips cleanly',
    !mainExplosionSilenced &&
      bitExplosionSilenced &&
      bitBlastNoBuilderLua.includes('local BIT_BOOM_MAIN') &&
      bitBlastNoBuilderLua.includes('if not (ev.missile and BIT_BOOM_LIVE[ev.missile]) then return end') &&
      bitBlastNoBuilderRt.luaErrors.length === 0 &&
      bitBlastNoBuilderRt.parsed.project.explosionEffect?.target === 'bit' &&
      bitBlastNoBuilderRt.parsed.project.explosionEffect?.mode === 'blast' &&
      !bitBlastNoBuilderRt.customExplode &&
      bitBlastNoBuilderRt.own.foreign.length === 0,
    JSON.stringify({
      mainExplosionSilenced,
      bitExplosionSilenced,
      errors: bitBlastNoBuilderRt.luaErrors,
      target: bitBlastNoBuilderRt.parsed.project.explosionEffect?.target,
      foreign: bitBlastNoBuilderRt.own.foreign,
    }),
  );

  // 3. mode='blast', target='all'
  const allBlastProj = clusterBase({
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'blast',
      damage: 55,
      target: 'all',
    },
  });
  const allBlastLua = generateLuaCode(allBlastProj);
  const allBlastRt = await roundTripClusterFx(allBlastLua);
  const allMainSilenced = /missile\s*=\s*\{\s*explosion\s*=\s*\{\s*power\s*=\s*0,\s*push_pct\s*=\s*0,/.test(
    allBlastLua,
  );
  const allBitSilenced = /bit\s*=\s*\{[\s\S]*explosion\s*=\s*\{\s*power\s*=\s*0,\s*push_pct\s*=\s*0,/.test(
    allBlastLua,
  );
  check(
    'cluster explosionEffect mode=blast target=all silences both missile and clusters.bit explosions and round-trips cleanly',
    allMainSilenced &&
      allBitSilenced &&
      allBlastLua.includes('local function trigger_explosion_fx(x, y, owner)') &&
      allBlastLua.includes('trigger_explosion_fx(ev.x, ev.y, ev.worm)') &&
      allBlastRt.luaErrors.length === 0 &&
      allBlastRt.parsed.project.explosionEffect?.target === 'all' &&
      allBlastRt.parsed.project.explosionEffect?.mode === 'blast' &&
      !allBlastRt.customExplode &&
      allBlastRt.own.foreign.length === 0,
    JSON.stringify({
      allMainSilenced,
      allBitSilenced,
      errors: allBlastRt.luaErrors,
      target: allBlastRt.parsed.project.explosionEffect?.target,
      foreign: allBlastRt.own.foreign,
    }),
  );
}

// ---- Crosshair suppression + Contact Aura explosion/beam/mine edges ------
{
  const hiddenCross = makeProject({
    id: 'wfws.edge.crosshair',
    hideCrosshair: true,
    contactAura: {
      enabled: true,
      target: 'main',
      radius: 30,
      damage: 0,
      push: 0,
      lift: 0,
      interval: 1,
      hitCooldown: 8,
      kind: 'prod',
      worms: true,
      mines: true,
      crates: true,
      oil: true,
      actors: true,
      spareShooter: true,
      onlyWhenMoving: true,
      explosion: {
        enabled: true,
        mode: 'blast',
        at: 'target',
        damage: 22,
        radius: 40,
        pushPct: 120,
        terrainRadius: 14,
        id: 100,
        below: true,
        skipDirectHit: true,
      },
      beam: {
        enabled: true,
        artStyle: 'plasma',
        path: 'jagged',
        points: 10,
        noise: 12,
        bulge: 16,
        growFrames: 2,
        holdFrames: 4,
        fadeFrames: 8,
        coreWidth: 5,
        glowWidth: 14,
        glowAlpha: 0.55,
        color: '#38bdf8',
        rainbow: false,
        flicker: true,
        tipOrb: true,
        depth: 'FRONT',
      },
    },
  });
  const hcLua = generateLuaCode(hiddenCross);
  check(
    'hideCrosshair emits crosshair = false and aura blast + beam claim plasma sheets cleanly',
    hcLua.includes('crosshair = false,') &&
      hcLua.includes('only_when_moving = true,') &&
      hcLua.includes('mode = "blast",') &&
      hcLua.includes('radius = 40,') &&
      hcLua.includes('terrain_radius = 14,') &&
      hcLua.includes('skip_direct_hit = true,') &&
      hcLua.includes('"wf-lib/wfws/sprites/beam_plasma.png"') &&
      hcLua.includes('"wf-lib/wfws/sprites/beam_glow_plasma.png"') &&
      hcLua.includes('"wf-lib/wfws/sprites/beam_orb_plasma.png"'),
    hcLua,
  );

  const mineDonor = stockDonor('mine') as Partial<WeaponProject>;
  const mineAuraProj = makeProject({
    ...(mineDonor as WeaponProject),
    id: 'wfws.edge.mineaura',
    slot: 'mine',
    based_on: 'stock.mine',
    donorBaseline: stockDonorBaseline('mine'),
    fireType: 'drop',
    body: { ...DEFAULT_BODY, ...(mineDonor.body ?? {}), fuse: false },
    contactAura: {
      enabled: true,
      target: 'main',
      radius: 40,
      damage: 4,
      push: 2,
      lift: 0,
      interval: 1,
      hitCooldown: 15,
      kind: 'prod',
      worms: true,
      mines: true,
      crates: true,
      oil: true,
      actors: true,
      spareShooter: true,
      onlyWhenMoving: false,
      explosion: {
        enabled: true,
        mode: 'explode',
        at: 'source',
        damage: 30,
        radius: 32,
        pushPct: 100,
        terrainRadius: 0,
        id: 150,
        below: false,
        skipDirectHit: false,
      },
    },
  });
  const maLua = generateLuaCode(mineAuraProj);
  check(
    'placed mine contactAura emits local AURA, on_place attach_mine, mine_only = true, and explode mode options',
    maLua.includes('local AURA') &&
      maLua.includes('on_place = { on = function(ev)') &&
      maLua.includes('AURA.attach_mine(ev.x, ev.y, ev.worm)') &&
      maLua.includes('AURA = scripts.contact_aura{') &&
      maLua.includes('mine_only = true,') &&
      maLua.includes('mode = "explode",') &&
      maLua.includes('at = "source",') &&
      maLua.includes('below = false,') &&
      !maLua.includes('only_when_moving = true,') &&
      !maLua.includes('role_fn = sb.role'),
    maLua,
  );
}

// ---- sprite builder mid-flight swap (opts.swap) -----------------------------
{
  const swapProj = makeProject({
    fireType: 'power',
    missileSprite: {
      enabled: true,
      mode: 'custom',
      stockSprite: '',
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
      swap: {
        ...DEFAULT_FLIGHT_SWAP,
        enabled: true,
        trigger: 'either',
        afterMs: 420,
        anim: 'track',
        frames: 4,
        fps: 20,
        pingpong: true,
        scale: 1.5,
      },
    },
  });
  const swapLua = generateLuaCode(swapProj);
  const swapToml = generateModToml(swapProj);
  check(
    'missileSprite.swap emits opts.swap block, claims sheet, and declares sprite in mod.toml',
    swapLua.includes('swap = {') &&
      swapLua.includes('trigger = "either",') &&
      swapLua.includes('after_ms = 420,') &&
      swapLua.includes('flight_swap.png"') &&
      swapLua.includes('pingpong = true,') &&
      swapToml.includes('flight_swap.png') &&
      swapToml.includes('frames = 4') &&
      swapToml.includes('fps = 20'),
    swapLua,
  );
}

// ---- owner ride + teleport + exclude_owner --------------------------------
{
  const rideProj = makeProject({
    fireType: 'power',
    ownerRide: {
      ...DEFAULT_OWNER_RIDE,
      enabled: true,
      mode: 'ride',
      visible: false,
      offsetX: 6,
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
      radius: 50,
      damage: 30,
      push: 40,
    },
  });
  const rideLua = generateLuaCode(rideProj);
  const rideToml = generateModToml(rideProj);
  check(
    'ownerRide ride mode emits scripts.owner_ride, RIDE.on_explode, exclude_owner = true, and wfws.sdk dep',
    rideLua.includes('local scripts = require("wf-lib/wfws_scripts")') &&
      rideLua.includes('local RIDE') &&
      rideLua.includes('RIDE = scripts.owner_ride{') &&
      rideLua.includes('visible = false,') &&
      rideLua.includes('offset_x = 6,') &&
      rideLua.includes('offset_y = -3,') &&
      rideLua.includes('dismount_on_space = true,') &&
      rideLua.includes('inherit_velocity = true,') &&
      rideLua.includes('terrain_guard = false,') &&
      rideLua.includes('exclude_owner = true,') &&
      rideLua.includes('if RIDE then RIDE.on_explode(ev) end') &&
      rideToml.includes('wfws.sdk'),
    rideLua,
  );

  const clusterRideProj = makeProject({
    fireType: 'power',
    burst: 'clusters',
    missileSprite: {
      ...makeProject({}).missileSprite,
      enabled: true,
      mode: 'custom',
      sheet: 'rocket.png',
      sheetFile: new File(['x'], 'rocket.png', { type: 'image/png' }),
    },
    bitFlight: { ...DEFAULT_ROLE_ART, mode: 'builder', frames: 4 },
    ownerRide: {
      ...DEFAULT_OWNER_RIDE,
      enabled: true,
      mode: 'ride',
    },
  });
  const clusterRideLua = generateLuaCode(clusterRideProj);
  check(
    'ownerRide with cluster builder emits role_fn = sb.role for deferred classification',
    clusterRideLua.includes('role_fn = sb.role,') &&
      clusterRideLua.includes('is_bit = function(id) return sb.role(id) == "bit" end,'),
    clusterRideLua,
  );

  const tpProj = makeProject({
    fireType: 'power',
    ownerRide: {
      ...DEFAULT_OWNER_RIDE,
      enabled: true,
      mode: 'teleport',
      offsetX: 4,
      offsetY: -5,
      terrainGuard: true,
    },
  });
  const tpLua = generateLuaCode(tpProj);
  const tpToml = generateModToml(tpProj);
  check(
    'ownerRide teleport mode emits scripts.owner_teleport, on_explode hook, and wfws.sdk dep',
    tpLua.includes('RIDE = scripts.owner_teleport{') &&
      tpLua.includes('offset_x = 4,') &&
      tpLua.includes('offset_y = -5,') &&
      !tpLua.includes('terrain_guard = false') &&
      tpLua.includes('if RIDE then RIDE.on_explode(ev) end') &&
      tpToml.includes('wfws.sdk'),
    tpLua,
  );
}

// ---- dig land every N ticks (scripts.dig_land) -----------------------------
{
  const digMainProj = makeProject({
    fireType: 'power',
    digLand: {
      ...DEFAULT_DIG_LAND,
      enabled: true,
      target: 'main',
      radius: 18,
      every: 2,
      delay: 3,
    },
  });
  const digMainLua = generateLuaCode(digMainProj);
  const digMainToml = generateModToml(digMainProj);
  check(
    'digLand emits scripts.dig_land with target, radius, every, delay, and wfws.sdk dep',
    digMainLua.includes('local scripts = require("wf-lib/wfws_scripts")') &&
      digMainLua.includes('scripts.dig_land{') &&
      digMainLua.includes('target = "main",') &&
      digMainLua.includes('radius = 18,') &&
      digMainLua.includes('every = 2,') &&
      digMainLua.includes('delay = 3,') &&
      !digMainLua.includes('role_fn = sb.role') &&
      digMainToml.includes('wfws.sdk'),
    digMainLua,
  );

  const digBitProj = makeProject({
    fireType: 'power',
    burst: 'clusters',
    missileSprite: {
      enabled: true,
      mode: 'custom',
      stockSprite: '',
      sheet: '',
      anim: 'rotation',
      frames: 4,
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
    bitFlight: { ...DEFAULT_ROLE_ART, mode: 'builder', frames: 4 },
    digLand: {
      ...DEFAULT_DIG_LAND,
      enabled: true,
      target: 'bit',
      radius: 10,
      every: 1,
      delay: 0,
    },
  });
  const digBitLua = generateLuaCode(digBitProj);
  check(
    'digLand target="bit" with builderIdentity emits role_fn = sb.role and omits default delay=0',
    digBitLua.includes('scripts.dig_land{') &&
      digBitLua.includes('target = "bit",') &&
      digBitLua.includes('radius = 10,') &&
      digBitLua.includes('every = 1,') &&
      !digBitLua.includes('delay =') &&
      digBitLua.includes('role_fn = sb.role,'),
    digBitLua,
  );
}

// ---- Per-role flight swaps, key-name triggers, offset, swap trail, and dismount_key ----
{
  const multiSwapProj = makeProject({
    id: 'wfws.multi_swap',
    fireType: 'power',
    action: 'dig',
    burst: 'clusters',
    body: {
      ...DEFAULT_BODY,
      clustlet: {
        ...DEFAULT_CLUSTLET,
        bit_action: 'homing',
      },
    },
    missileSprite: {
      enabled: true,
      mode: 'custom',
      stockSprite: '',
      sheet: '',
      anim: 'rotation',
      frames: 4,
      fps: 15,
      animSpeed: 1,
      spinRate: 1,
      scale: 1,
      mirror: true,
      z: 5,
      animate: false,
      spin: true,
      hideStock: true,
      swap: {
        ...DEFAULT_FLIGHT_SWAP,
        enabled: true,
        trigger: 'jump',
        offsetX: 3,
        offsetY: -4,
        trail: { ...DEFAULT_FLIGHT_TRAIL, enabled: true, frames: 2 },
      },
    },
    bitFlight: {
      ...DEFAULT_ROLE_ART,
      mode: 'inherit',
      offsetX: 2,
      offsetY: 1,
      swap: {
        ...DEFAULT_FLIGHT_SWAP,
        enabled: true,
        trigger: 'shift',
      },
    },
    behaviorArt: {
      homing_bit: {
        ...DEFAULT_ROLE_ART,
        mode: 'builder',
        swap: {
          ...DEFAULT_FLIGHT_SWAP,
          enabled: true,
          trigger: 'digit',
        },
      },
      dig: {
        ...DEFAULT_DIG_ROLE_ART,
        mode: 'builder',
        swap: {
          ...DEFAULT_FLIGHT_SWAP,
          enabled: true,
          trigger: 'either',
          afterMs: 420,
        },
      },
    },
    ownerRide: {
      ...DEFAULT_OWNER_RIDE,
      enabled: true,
      mode: 'ride',
      dismountOnSpace: true,
      dismountKey: 'q',
    },
  });
  const swapLua = generateLuaCode(multiSwapProj);
  const swapToml = generateModToml(multiSwapProj);
  check(
    'key-name swap omits after_ms, emits offset and swap trail, and supports inherit bit swap + dig swap + dismount_key',
    swapLua.includes('trigger = "jump",') &&
      !swapLua.includes('trigger = "jump",\n        after_ms') &&
      swapLua.includes('offset = { x = 3, y = -4 },') &&
      swapLua.includes('sprites/multi_swap/trail_main_swap.png') &&
      swapLua.includes('sprites/multi_swap/bit_swap.png') &&
      swapLua.includes('trigger = "shift",') &&
      swapLua.includes('sprites/multi_swap/homing_bit_swap.png') &&
      swapLua.includes('trigger = "digit",') &&
      swapLua.includes('sprites/multi_swap/dig_swap.png') &&
      swapLua.includes('after_ms = 420,') &&
      swapLua.includes('dismount_key = "q",') &&
      !swapLua.includes('dismount_on_space = true,') &&
      swapToml.includes('[sprites."sprites/multi_swap/flight_swap.png"]') &&
      swapToml.includes('[sprites."sprites/multi_swap/bit_swap.png"]') &&
      swapToml.includes('[sprites."sprites/multi_swap/homing_bit_swap.png"]') &&
      swapToml.includes('[sprites."sprites/multi_swap/dig_swap.png"]') &&
      swapToml.includes('[sprites."sprites/multi_swap/trail_main_swap.png"]'),
    `${swapLua}\n---\n${swapToml}`,
  );
}

// ---- herding -----------------------------------------------------------
// `fires.herd` writes the same byte as `fires.subtype` on a placed record, so
// the generator must emit one or the other. A stale override on a record that
// is not placed is dropped: the engine refuses the claim at load.
{
  const mineBase = stockDonor('mine') as Partial<WeaponProject>;
  const mine = makeProject({
    based_on: 'stock.mine',
    fireType: 'drop',
    donorBaseline: stockDonorBaseline('mine'),
    body: { ...DEFAULT_BODY, ...(mineBase.body ?? {}) },
    action: 'none',
    recordOverrides: { ...(mineBase.recordOverrides ?? {}), 'fires.herd': true },
  });
  const mineLua = generateLuaCode(mine);
  check(
    'a placed record emits fires.herd and no fires.subtype',
    mineLua.includes('herd = true,') && !mineLua.includes('subtype = '),
    mineLua,
  );

  const counted = makeProject({
    ...mine,
    recordOverrides: { ...(mineBase.recordOverrides ?? {}), 'fires.herd': 3 },
  });
  const countedLua = generateLuaCode(counted);
  check(
    'a fires.herd count from an older project is written as true',
    countedLua.includes('herd = true,') && !countedLua.includes('herd = 3,'),
    countedLua,
  );

  const cowBase = stockDonor('mad_cow') as Partial<WeaponProject>;
  const cow = makeProject({
    based_on: 'stock.mad_cow',
    fireType: 'power',
    donorBaseline: stockDonorBaseline('mad_cow'),
    body: { ...DEFAULT_BODY, ...(cowBase.body ?? {}) },
    action: 'roam',
    recordOverrides: { ...(cowBase.recordOverrides ?? {}), 'fires.herd': false },
  });
  const cowLua = generateLuaCode(cow);
  check(
    'a thrown record can turn an inherited herd flag off',
    cowLua.includes('herd = false,'),
    cowLua,
  );

  const stale = makeProject({
    recordOverrides: { ...(stockDonor('grenade')?.recordOverrides ?? {}), 'fires.herd': true },
  });
  const staleLua = generateLuaCode(stale);
  check(
    'a stalled herd override is dropped on a record that is not placed',
    !staleLua.includes('herd ='),
    staleLua,
  );
}

// ---- firing pose edits without duplicate flashFile + beam spread jitter ----
{
  const recoilBeamProj = makeProject({
    name: 'Beam Machine Gun',
    slot: 'uzi',
    based_on: 'stock.uzi',
    donorBaseline: stockDonorBaseline('uzi'),
    fireType: 'beam',
    beam: { ...DEFAULT_BEAM, enabled: true, growFrames: 0, holdFrames: 2, fadeFrames: 2 },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      count: 6,
      intervalMs: 60,
      burstSize: 1,
      spreadDeg: 14,
    },
    hold: {
      ...DEFAULT_IMPORT_HOLD,
      enabled: true,
      sheet: '',
      sheetFile: new File([new Uint8Array(64)], 'hold.png', { type: 'image/png' }),
      sheetWidth: 64,
      sheetHeight: 64,
      frames: 2,
      fps: 15,
      weapRadius: 6,
      weapRotation: 0,
      scale: 1,
      handType: 'mid',
      handRadius: 10,
      handRotation: 0,
      handScale: 1,
      drawHand: true,
      fireWeapRadius: -2,
    } as WeaponProject['hold'],
  });
  const recoilLua = generateLuaCode(recoilBeamProj);
  const recoilToml = generateModToml(recoilBeamProj);
  const recoilLint = checkLua(recoilLua, { mode: 'module' }).filter(
    (r) => r.severity === 'error',
  );
  const recoilScan = scanLua(recoilLua);
  const recoilParsed = await readBundleFeatures({
    weapon: {
      bundleId: 'edges',
      bundleName: 'Edges',
      bundleDir: '',
      dependencies: autoDependenciesForProject(recoilBeamProj).map((d) => d.id),
      spriteDecls: {},
      componentId: recoilBeamProj.id,
      name: recoilBeamProj.name,
      modulePath: 'weapons/edges.lua',
      source: recoilScan.calls['wa.weapons.replace'],
    },
    files: [],
    moduleText: recoilLua,
    mappedPackArt: {},
    digging: false,
  });
  const holdSpriteMatches = recoilToml.match(/\[sprites\."sprites\/[^"]+\/hold\.png"\]/g) ?? [];
  check(
    'hold firing overrides without flashFile reuse hold sheet with hide_main=true, pass jitter_rad on single-pellet spread beam, declare sprite once, and round-trip cleanly',
    recoilLua.includes('hide_main = true,') &&
      recoilLua.includes('weap_radius = -2,') &&
      recoilLua.includes('on_discharge = function(w, b) sb.hold_trigger(w, "fire", 4, b and b.jitter_rad) end,') &&
      holdSpriteMatches.length === 1 &&
      recoilLint.length === 0 &&
      recoilParsed.project.hold?.flashFile === undefined &&
      recoilParsed.project.hold?.fireWeapRadius === -2 &&
      (recoilParsed.project.carriedLua?.hooks?.length ?? 0) === 0,
    `${recoilLua}\n---\n${JSON.stringify(recoilLint)}\n---\n${JSON.stringify(recoilParsed.project.hold)}`,
  );

  const jitterOnlyBeamProj = makeProject({
    name: 'Jitter Only Beam',
    slot: 'uzi',
    based_on: 'stock.uzi',
    donorBaseline: stockDonorBaseline('uzi'),
    fireType: 'beam',
    beam: { ...DEFAULT_BEAM, enabled: true, growFrames: 0, holdFrames: 2, fadeFrames: 2 },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      count: 4,
      intervalMs: 60,
      burstSize: 1,
      spreadDeg: 12,
    },
    hold: {
      ...DEFAULT_IMPORT_HOLD,
      enabled: true,
      sheet: '',
      sheetFile: new File([new Uint8Array(64)], 'hold.png', { type: 'image/png' }),
      sheetWidth: 64,
      sheetHeight: 32,
      frames: 1,
      fps: 15,
      weapRadius: 6,
      weapRotation: 0,
      scale: 1,
      handType: 'mid',
      handRadius: 10,
      handRotation: 0,
      handScale: 1,
      drawHand: true,
    } as WeaponProject['hold'],
  });
  const jitterOnlyLua = generateLuaCode(jitterOnlyBeamProj);
  check(
    'sequenced beam with single-pellet spread + hold without flashFile or fire overrides still passes jitter_rad via on_discharge',
    jitterOnlyLua.includes('on_discharge = function(w, b) sb.hold_trigger(w, "fire", 4, b and b.jitter_rad) end,') &&
      jitterOnlyLua.includes('on_end = function(w, _, interrupted) if interrupted then sb.hold_trigger(w, "stop") end end,'),
    jitterOnlyLua,
  );
}

// ---- Collision Effects (Impact card) ---------------------------------------
{
  const offProj = makeProject({
    collisionEffect: { ...DEFAULT_COLLISION_EFFECT, enabled: false },
  });
  const offLua = generateLuaCode(offProj);
  check(
    'collisionEffect disabled emits no IMPACT block and no wf.sdk dependency',
    !offLua.includes('IMPACT') &&
      !offLua.includes('missile_contact') &&
      !autoDependenciesForProject(offProj).some((d) => d.id === 'wf.sdk'),
    offLua,
  );

  const bazookaBase = stockDonor('bazooka') as Partial<WeaponProject>;
  const mainProj: WeaponProject = {
    ...(bazookaBase as WeaponProject),
    id: 'wfws.check.impact_bazooka',
    name: 'Impact Bazooka',
    based_on: 'stock.bazooka',
    defaults: { ammo: 1, delay: 0, crateChance: 0, crateType: 'weapon', afterUse: 'end' },
    fireType: 'power',
    hold: { enabled: false } as WeaponProject['hold'],
    donorBaseline: stockDonorBaseline('bazooka'),
    action: 'none',
    burst: 'nothing',
    customSprites: {},
    recordOverrides: {
      ...(bazookaBase.recordOverrides ?? {}),
      'missile.ends_on_contact.land': true,
      'missile.ends_on_contact.worms': true,
      'missile.ends_on_contact.worms_normal': true,
      'missile.ends_on_contact.mines': true,
    },
    collisionEffect: {
      ...DEFAULT_COLLISION_EFFECT,
      enabled: true,
      scope: 'main',
      limit: 5,
      keepSpeedPct: 85,
      minSpeed: 2.5,
      triggers: { land: true, worms: true, objects: false },
      impact: {
        ...DEFAULT_COLLISION_IMPACT,
        enabled: true,
        sound: 70,
        fireSpawn: { enabled: true, count: 4, durationMs: 2500, damage: 20, upPower: 100, vy: 4 },
      },
      spawnClusters: { enabled: true, count: 2 },
    },
    body: {
      ...DEFAULT_BODY,
      ...(bazookaBase.body ?? {}),
      clustlet: { ...DEFAULT_CLUSTLET, count: 4, damage: 18 },
    },
    explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: true, radius: 55 },
    emitter: { ...DEFAULT_EMITTER, enabled: true, anchor: 'round' },
    ribbonTrail: { enabled: true, max: 10, every: 1, vanish: 2, coreWidth: 3, glowWidth: 6, color: '#ffffff', target: 'main', noise: 0, rainbow: false },
  };
  const mainLua = generateLuaCode(mainProj);
  const mainLint = checkLua(mainLua, { mode: 'module' }).filter((r) => r.severity === 'error');
  const mainDeps = autoDependenciesForProject(mainProj).map((d) => d.id);
  check(
    'collisionEffect main emits IMPACT, limit=5, alive & bit guard, bounce overrides, impact_fx/owner/clusters, impact_carriers guards, wf.sdk, and 0 Lua errors',
    mainLua.includes('limit = 5,') &&
      mainLua.includes('if not m.alive then return end') &&
      mainLua.includes('if IMPACT.scope == "main" and is_bit then return end') &&
      mainLua.includes('max_bounces = 5,') &&
      mainLua.includes('contact_sides = 31,') &&
      mainLua.includes('action = "bounce",') &&
      mainLua.includes('wa.sound.play({ x = x, y = y }, 70)') &&
      mainLua.includes('local owner = impact_owner(m.team)') &&
      mainLua.includes('wa.fire.spawn({') &&
      mainLua.includes('impact_carriers[cid] = true') &&
      mainLua.includes('if ev.missile and impact_carriers[ev.missile] then impact_carriers[ev.missile] = nil; return end') &&
      mainLua.includes('if impact_carriers[m.id] then return end') &&
      mainDeps.includes('wf.sdk') &&
      mainLint.length === 0,
    `${JSON.stringify(mainLint)}\n---\n${mainLua}`,
  );

  const fxOffClusterProj = makeProject({
    collisionEffect: {
      ...DEFAULT_COLLISION_EFFECT,
      enabled: true,
      scope: 'clusters',
      limit: 0,
      triggers: { land: true, worms: false, objects: true },
      impact: { ...DEFAULT_COLLISION_IMPACT, enabled: false },
      spawnClusters: { enabled: true, count: 2 },
    },
    body: {
      ...DEFAULT_BODY,
      clustlet: { ...DEFAULT_CLUSTLET, count: 3, damage: 15, bounces: 3, contact: 'impact' },
    },
  });
  const fxOffLua = generateLuaCode(fxOffClusterProj);
  const fxOffDeps = autoDependenciesForProject(fxOffLua.length ? fxOffClusterProj : fxOffClusterProj).map((d) => d.id);
  const fxOffLint = checkLua(fxOffLua, { mode: 'module' }).filter((r) => r.severity === 'error');
  check(
    'collisionEffect scope=clusters + impact.enabled=false + limit=0 omits wf.sdk and fx.burst, configures clusters.bit bounce, and passes checkLua',
    fxOffLua.includes('limit = 0,') &&
      fxOffLua.includes('scope = "clusters",') &&
      !fxOffLua.includes('local function impact_fx') &&
      !fxOffDeps.includes('wf.sdk') &&
      fxOffLua.includes('impact_carriers[cid] = true') &&
      fxOffLint.length === 0,
    `${JSON.stringify(fxOffLint)}\nDeps: ${fxOffDeps.join(',')}\n---\n${fxOffLua}`,
  );

  const bothProj = makeProject({
    collisionEffect: {
      ...DEFAULT_COLLISION_EFFECT,
      enabled: true,
      scope: 'both',
      limit: 0,
      triggers: { land: true, worms: true, objects: true },
      impact: { ...DEFAULT_COLLISION_IMPACT, enabled: true, sound: 'default' },
      spawnClusters: { enabled: false, count: 1 },
    },
    body: {
      ...DEFAULT_BODY,
      clustlet: { ...DEFAULT_CLUSTLET, count: 2, bounces: 4, contact: 'impact' },
    },
  });
  const bothLua = generateLuaCode(bothProj);
  check(
    'collisionEffect scope=both overrides both main and clusters.bit to bounce and emits no impact_clusters',
    bothLua.includes('scope = "both",') &&
      !bothLua.includes('local function impact_clusters') &&
      bothLua.includes('wa.random(69, 71)'),
    bothLua,
  );
}

// playToCompletion emits on primary, role, and swap when frames > 1, and omits on 1-frame strips
{
  const baseProj = makeProject();
  const ptcProj = makeProject({
    burst: 'clusters',
    body: {
      ...baseProj.body,
      cluster: true,
      clustlet: { ...baseProj.body.clustlet, count: 4 },
    },
    missileSprite: {
      ...baseProj.missileSprite!,
      enabled: true,
      mode: 'custom',
      frames: 6,
      playToCompletion: true,
      swap: {
        ...DEFAULT_FLIGHT_SWAP,
        enabled: true,
        frames: 4,
        playToCompletion: true,
      },
    },
    bitFlight: {
      ...DEFAULT_ROLE_ART,
      mode: 'builder',
      frames: 5,
      playToCompletion: true,
    },
  });
  const ptcLua = generateLuaCode(ptcProj);
  const singleFrameLua = generateLuaCode(
    makeProject({
      missileSprite: {
        ...baseProj.missileSprite!,
        enabled: true,
        mode: 'custom',
        frames: 1,
        playToCompletion: true,
      },
    }),
  );
  const ptcMatches = ptcLua.match(/play_to_completion = true,/g) ?? [];
  check(
    'playToCompletion emits on primary, swap, and bit role when frames > 1, omitted on 1-frame strip',
    ptcMatches.length === 3 && !singleFrameLua.includes('play_to_completion'),
    `matches=${ptcMatches.length}`,
  );
}

// waExplosion toggle: emits wa_explosion = true + fx.install{ wa_explosion = true } across
// explosionEffect, collisionEffect.impact, muzzleFlash.burst, airstrike crash FX, and legacy beam.impactBurst,
// and round-trips cleanly through importBundleWeapon.
{
  const expWaProj = makeProject({
    id: 't.wa_exp',
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'effect',
      waExplosion: true,
    },
  });
  const expWaLua = generateLuaCode(expWaProj);
  check(
    'explosionEffect waExplosion emits wa_explosion = true in burst and fx.install',
    expWaLua.includes('wa_explosion = true,') &&
      /fx\.install\{[^}]*wa_explosion = true/.test(expWaLua),
    expWaLua,
  );

  const impactWaProj = makeProject({
    collisionEffect: {
      ...DEFAULT_COLLISION_EFFECT,
      enabled: true,
      impact: { ...DEFAULT_COLLISION_IMPACT, enabled: true, waExplosion: true },
    },
  });
  const impactWaLua = generateLuaCode(impactWaProj);
  check(
    'collisionEffect impact waExplosion emits wa_explosion = true and installs wa_explosion',
    impactWaLua.includes('wa_explosion = true,') &&
      /fx\.install\{[^}]*wa_explosion = true/.test(impactWaLua),
    impactWaLua,
  );

  const muzzleWaProj = makeProject({
    muzzleFlash: {
      ...DEFAULT_MUZZLE_FLASH,
      enabled: true,
      mode: 'explosion',
      burst: { ...DEFAULT_MUZZLE_FLASH.burst, waExplosion: true },
    },
  });
  const muzzleWaLua = generateLuaCode(muzzleWaProj);
  check(
    'muzzleFlash burst waExplosion emits wa_explosion = true and installs wa_explosion',
    muzzleWaLua.includes('wa_explosion = true,') &&
      /fx\.install\{[^}]*wa_explosion = true/.test(muzzleWaLua),
    muzzleWaLua,
  );

  const airWaProj = makeProject({
    slot: 'air_strike',
    based_on: 'stock.air_strike',
    donorBaseline: stockDonorBaseline('air_strike'),
    fireType: 'cursor',
    airstrike: {
      ...DEFAULT_AIRSTRIKE,
      enabled: true,
      plane: {
        ...DEFAULT_AIRSTRIKE.plane,
        collide: true,
        crashOnTerrain: true,
        boomMode: 'custom',
        boomVisual: 'fx',
        boomFxBurst: { ...DEFAULT_AIRSTRIKE.plane.boomFxBurst, enabled: true, waExplosion: true },
      },
    },
  });
  const airWaLua = generateLuaCode(airWaProj);
  check(
    'airstrike plane boomFxBurst waExplosion emits wa_explosion = true and installs wa_explosion',
    airWaLua.includes('wa_explosion = true,') &&
      /fx\.install\{[^}]*wa_explosion = true/.test(airWaLua),
    airWaLua,
  );

  const beamIbWaProj = makeProject({
    id: 't.beam_ib_wa',
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      impactBurst: {
        enabled: true,
        style: 'classic',
        shape: 'ring',
        radius: 28,
        color: '#82b4ff',
        rebufferMode: 'px',
        rebufferAt: 12,
        starPoints: 5,
        spin: 0.18,
        waExplosion: true,
      },
    },
  });
  const beamIbWaLua = generateLuaCode(beamIbWaProj);
  check(
    'legacy beam.impactBurst waExplosion emits wa_explosion = true and installs wa_explosion',
    beamIbWaLua.includes('wa_explosion = true') &&
      /fx\.install\{[^}]*wa_explosion = true/.test(beamIbWaLua),
    beamIbWaLua,
  );
}

// Mine Strike (`strike.munition = 0`) uses the shifted mine.* body (+0x50..+0x68),
// Worm Strike (1) ignores the body slab, and Missile Strike (2) uses missile.*.
{
  const mineStrikeBase = stockDonorBaseline('mine_strike')!;
  const untouchedMineStrike = makeProject({
    id: 't.mine_strike_untouched',
    slot: 'mine_strike',
    based_on: 'stock.mine_strike',
    fireType: 'cursor',
    donorBaseline: mineStrikeBase,
    body: {
      ...DEFAULT_BODY,
      ...(mineStrikeBase.body ?? {}),
      clustlet: { ...DEFAULT_BODY.clustlet },
    },
    action: mineStrikeBase.action ?? 'none',
    burst: mineStrikeBase.burst ?? 'nothing',
    recordOverrides: { ...(mineStrikeBase.recordOverrides ?? {}) },
  });
  const untouchedLua = generateLuaCode(untouchedMineStrike);
  check(
    'untouched mine_strike emits no missile, clusters, mine, or strike diff',
    !untouchedLua.includes('missile = {') &&
      !untouchedLua.includes('clusters = {') &&
      !untouchedLua.includes('mine = {') &&
      !untouchedLua.includes('strike = {'),
    untouchedLua,
  );

  const editedMineStrike = makeProject({
    ...untouchedMineStrike,
    id: 't.mine_strike_edited',
    body: {
      ...untouchedMineStrike.body,
      proximity: 64,
      arm_delay_ms: 1000,
      damage: 65,
    },
    recordOverrides: {
      ...untouchedMineStrike.recordOverrides,
      'strike.count': 7,
      'mine.explosion.push_pct': 125,
    },
  });
  const editedLua = generateLuaCode(editedMineStrike);
  check(
    'edited mine_strike emits shifted mine.* and strike.* with no missile/clusters table',
    editedLua.includes('mine = {') &&
      editedLua.includes('proximity = 64,') &&
      editedLua.includes('arm = 1000,') &&
      editedLua.includes('power = 65,') &&
      editedLua.includes('push_pct = 125,') &&
      editedLua.includes('strike = {') &&
      editedLua.includes('count = 7,') &&
      !editedLua.includes('missile = {') &&
      !editedLua.includes('clusters = {'),
    editedLua,
  );

  const airToMine = makeProject({
    id: 't.air_to_mine_strike',
    slot: 'air_strike',
    based_on: 'stock.air_strike',
    fireType: 'cursor',
    donorBaseline: stockDonorBaseline('air_strike'),
    body: {
      ...DEFAULT_BODY,
      proximity: 48,
      arm_delay_ms: 5,
      trigger_delay_ms: 3000,
      damage: 50,
    },
    recordOverrides: {
      'strike.munition': 0,
      'mine.explosion.bias': 50,
      'mine.explosion.push_pct': 100,
    },
  });
  const airToMineLua = generateLuaCode(airToMine);
  check(
    'air_strike switched to munition 0 emits munition = "mines" and full mine.* without missile.*',
    airToMineLua.includes('munition = "mines",') &&
      airToMineLua.includes('mine = {') &&
      airToMineLua.includes('proximity = 48,') &&
      airToMineLua.includes('arm = 5,') &&
      airToMineLua.includes('fuse = 3000,') &&
      airToMineLua.includes('power = 50,') &&
      !airToMineLua.includes('missile = {'),
    airToMineLua,
  );

  const wormStrike = makeProject({
    ...untouchedMineStrike,
    id: 't.worm_strike',
    recordOverrides: {
      ...untouchedMineStrike.recordOverrides,
      'strike.munition': 1,
      'strike.count': 8,
    },
  });
  const wormLua = generateLuaCode(wormStrike);
  check(
    'worm_strike emits strike.munition = 1 and no mine/missile/clusters table',
    wormLua.includes('strike = {') &&
      wormLua.includes('munition = 1,') &&
      wormLua.includes('count = 8,') &&
      !wormLua.includes('mine = {') &&
      !wormLua.includes('missile = {') &&
      !wormLua.includes('clusters = {'),
    wormLua,
  );
}

// Custom Armageddon (scripted utility + multi-weapon bundle with missile, Minegeddon, and sky beam)
{
  const siblingMissile = makeProject({
    id: 'pack.sky_rocket',
    name: 'Sky Rocket',
    slot: 'bazooka',
    based_on: 'stock.bazooka',
    fireType: 'power',
  });
  const siblingBeam = makeProject({
    id: 'pack.sky_beam',
    name: 'Sky Beam',
    slot: 'bazooka',
    based_on: 'stock.bazooka',
    fireType: 'beam',
    electricTazeMines: true,
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      range: 280,
      bufferFrames: 4,
      holdFrames: 6,
      hitCooldownFrames: 6,
      poisonPower: 12,
      electricTaze: true,
      fire: { enabled: true, mode: 'impact', count: 6, durationMs: 1500, damage: 18, step: 24 },
      chargeSound: { id: 62 },
      launchSound: { id: 75 },
      impactSound: { id: 69 },
    },
    fireSequence: {
      ...DEFAULT_FIRE_SEQUENCE,
      enabled: true,
      engine: 'timed',
      count: 7,
      intervalMs: 60,
      spreadDeg: 2,
    },
  });
  const customArma = makeProject({
    id: 'pack.custom_arma',
    name: 'Custom Armageddon',
    slot: 'low_gravity',
    based_on: 'stock.low_gravity',
    fireType: 'special',
    specialSubtype: 19,
    recordOverrides: { 'utility.effect': 'scripted' },
    armageddon: {
      ...DEFAULT_ARMAGEDDON,
      enabled: true,
      count: 25,
      angleFromDeg: -30,
      angleToDeg: 30,
      payloads: [
        { id: 'slot-1', source: 'bundle', weaponId: 'pack.sky_rocket', weight: 40 },
        {
          id: 'slot-2',
          source: 'stock',
          weaponId: 'stock.mine',
          weight: 30,
          mineRules: {
            fuse: 900,
            arm: 0,
            damage: 60,
            radius: 50,
            dudProof: true,
            triggered: true,
            terrainKeepSpeedPct: 75,
          },
        },
        {
          id: 'slot-3',
          source: 'bundle',
          weaponId: 'pack.sky_beam',
          weight: 30,
          beamRules: { sequenceMode: 'capped', maxSequenceShots: 5, penetrationPct: 50 },
        },
      ],
    },
  });
  const bundle = [customArma, siblingMissile, siblingBeam];
  const armaLua = generateLuaCode(customArma, { bundleWeapons: bundle });
  const armaToml = generatePackToml({
    id: 'pack',
    name: 'Test Pack',
    version: '0.1.0',
    author: 'Tester',
    weapons: bundle,
  });
  check(
    'custom armageddon emits wfws_armageddon require, arma.install, and on_fire',
    armaLua.includes('local arma = require("wf-lib/wfws_armageddon")') &&
      armaLua.includes('local fx = require("wf-lib/effects/px_effects")') &&
      armaLua.includes('fx.install{') &&
      armaLua.includes('fx.SPARK') &&
      armaLua.includes('fx.BLOB') &&
      armaLua.includes('fx.SMOKE') &&
      armaLua.includes('arma.install(ctx, {') &&
      armaLua.includes('on_fire = function(ev) arma.fire(ev) end') &&
      armaLua.includes('triggered = true,') &&
      armaLua.includes('terrain_keep_speed_pct = 75,') &&
      armaLua.includes('spare_shooter = false,') &&
      armaLua.includes('detached = true,') &&
      armaLua.includes('max_sequence = 5,') &&
      armaLua.includes('camera_shake = true,') &&
      armaLua.includes('sprite = "wf-lib/wfws/sprites/beam') &&
      /sprites = \{[^}]*wf-lib\/wfws\/sprites\/beam/.test(armaLua) &&
      armaLua.includes('fire = {') &&
      armaLua.includes('poison = 10,') &&
      armaLua.includes('hit_cooldown = 6,') &&
      armaLua.includes('zap.set_message_electric(20, 0, -1)') &&
      armaLua.includes('charge_sound = 62,') &&
      armaLua.includes('sound = 75,') &&
      armaLua.includes('impact_sound = 69,'),
    armaLua,
  );
  check(
    'custom armageddon adds sibling missile to mod.toml launches and wfws.sdk dep',
    armaToml.includes('launches = ["pack.sky_rocket"]') &&
      armaToml.includes('"wfws.sdk"') &&
      armaToml.includes('"px.electric"'),
    armaToml,
  );

  const parityArma = makeProject({
    id: 'pack.parity_arma',
    name: 'Parity Armageddon',
    fireType: 'special',
    specialSubtype: 19,
    recordOverrides: { 'utility.effect': 'scripted' },
    armageddon: {
      ...DEFAULT_ARMAGEDDON,
      enabled: true,
      startDelayMs: 500,
      marginX: 80,
      cameraShake: true,
      cameraShakePx: 22,
      payloads: [
        {
          id: 'slot-1',
          source: 'stock',
          weaponId: 'stock.cluster_bomb',
          weight: 100,
          overrideClusterCount: 8,
          overrideClusterPower: 35,
          overrideClusterFuse: 1200,
        },
      ],
    },
  });
  const parityArmaLua = generateLuaCode(parityArma);
  check(
    'custom armageddon emits start_delay_ms, margin_x, camera_shake_px, and per-payload clusters overrides',
    parityArmaLua.includes('start_delay_ms = 500,') &&
      parityArmaLua.includes('margin_x = 80,') &&
      parityArmaLua.includes('camera_shake_px = 22,') &&
      parityArmaLua.includes('clusters = {') &&
      parityArmaLua.includes('count = 8,') &&
      parityArmaLua.includes('power = 35') &&
      parityArmaLua.includes('fuse = 1200,'),
    parityArmaLua,
  );
}

// ---- Actor Base Head + Firing (independent tint, beam payload, launches) ----
{
  const siblingBeam = makeProject({
    id: 'pack.turret_beam',
    name: 'Turret Beam',
    fireType: 'beam',
    electricTazeMines: true,
    beam: {
      ...DEFAULT_BEAM,
      enabled: true,
      electricTaze: true,
      range: 420,
      damageMin: 20,
      damageMax: 20,
    },
    explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT, enabled: true, damageType: 'electric', radius: 36 },
  });
  const siblingMissile = makeProject({
    id: 'pack.turret_rocket',
    name: 'Turret Rocket',
    fireType: 'power',
  });
  const turret = makeProject({
    id: 'pack.sentry_turret',
    name: 'Sentry Turret',
    fireType: 'power',
    actorBase: {
      enabled: true,
      spriteMode: 'custom',
      spriteFrames: 1,
      spriteFps: 10,
      loop: true,
      origin: 'bottom',
      scale: 1,
      teamColorMod: true,
      physics: 'gravity',
      gravity: 1,
      persist: true,
      drown: true,
      grab: 'object',
      magnetic: 0,
      bodyShape: 'worm',
      bodyLayer: 'object',
      hits: { land: true, worms: false, mines: false, crates: false, objects: true, missiles: false },
      hitByAll: true,
      hitBy: { worms: true, missiles: true, arrows: true, mines: true, actors: true, bullets: true, melee: true, fire: true, dragon_ball: true, blasts: true },
      pushedBy: { worms: 1, missiles: 1, arrows: 1, mines: 1, actors: 1 },
      stampMask: false,
      maskRope: false,
      planterIgnore: true,
      speed: 2,
      scaleByPower: false,
      standoff: 16,
      offsetX: 0,
      offsetY: 0,
      health: 50,
      lifetimeTicks: 0,
      explodeOnDeath: true,
      deathDamage: 40,
      includeTouchedStub: false,
      includeContactStub: false,
      sleepIdle: false,
      head: {
        enabled: true,
        spriteMode: 'custom',
        frames: 2,
        fps: 12,
        loop: true,
        fireFrames: 1,
        fireFps: 18,
        fireLoop: false,
        offsetX: 0,
        offsetY: -10,
        mirrorOffsetWithFacing: true,
        pivotRadius: 4,
        scale: 1,
        rotationDeg: 0,
        flipWithFacing: true,
        layer: 'back',
        teamColorMod: false,
        aimMode: 'firing',
        restAngleDeg: 0,
        turnRate: 0.35,
        clampUpDeg: 80,
        clampDownDeg: 45,
        muzzleLength: 16,
      },
      firing: {
        enabled: true,
        activeOn: 'always',
        slotSelection: 'cycle',
        detectDelayMs: 0,
        payloads: [
          {
            id: 'slot-1',
            source: 'bundle',
            weaponId: 'pack.turret_rocket',
            weight: 100,
            minSpeed: 8,
            maxSpeed: 22,
            windFactor: 0,
            gravityFactor: 1,
            autoFuse: true,
            fusePadMs: 120,
          },
          {
            id: 'slot-2',
            source: 'bundle',
            weaponId: 'pack.turret_beam',
            weight: 100,
            minSpeed: 20,
            maxSpeed: 20,
            windFactor: 0,
            gravityFactor: 0,
            autoFuse: false,
            fusePadMs: 0,
          },
        ],
        aimMode: 'ballistic',
        arcPref: 'auto',
        checkTerrainArc: true,
        leadFactor: 0,
        minRange: 28,
        maxRange: 420,
        senseEvery: 6,
        los: false,
        aggroOn: 'always',
        friendlyFire: false,
        targetPriority: 'nearest',
        windupTicks: 18,
        burstCount: 3,
        burstIntervalMs: 100,
        pellets: 1,
        spreadDeg: 2,
        reaimEachShot: true,
        cooldownTicks: 90,
        ammoPerTurn: 1,
        maxVolleys: 4,
        dieWhenEmpty: false,
        moveWhileFiring: 'pause',
        requireGrounded: true,
        muzzleOffsetX: 0,
        muzzleOffsetY: -8,
      },
    },
  });
  const bundle = [turret, siblingMissile, siblingBeam];
  const lua = generateLuaCode(turret, { bundleWeapons: bundle });
  const toml = generatePackToml({
    id: 'pack',
    name: 'Test Pack',
    version: '0.1.0',
    author: 'Tester',
    weapons: bundle,
  });
  check(
    'actor head emits independent team_tint, layer, and muzzle_length',
    lua.includes('head = {') &&
      lua.includes('team_tint = true,') &&
      lua.includes('team_tint = false,') &&
      lua.includes('layer = "back",') &&
      lua.includes('muzzle_length = 16,') &&
      lua.includes('actor_head.png'),
    lua,
  );
  check(
    'actor firing emits payloads, beam_spec, active_on, move_while_firing, require_grounded, and fx/zap requires',
    lua.includes('firing = {') &&
      lua.includes('active_on = "always",') &&
      lua.includes('move_while_firing = "pause",') &&
      lua.includes('require_grounded = true,') &&
      lua.includes('burst_count = 3,') &&
      lua.includes('beam_spec = {') &&
      lua.includes('local fx = require("wf-lib/effects/px_effects")') &&
      lua.includes('zap.set_message_electric(20, 0, -1)'),
    lua,
  );
  check(
    'actor firing adds sibling missile to mod.toml launches and declares head sprite',
    toml.includes('launches = ["pack.turret_rocket"]') &&
      toml.includes('[sprites."sprites/sentry_turret/actor_head.png"]'),
    toml,
  );
  const rotatedBase = makeProject({
    id: 'pack.rotated_base',
    name: 'Rotated Base',
    fireType: 'power',
    actorBase: {
      ...turret.actorBase!,
      head: undefined,
      firing: undefined,
      art: {
        rot: 'upright',
        turnRate: 1,
        tiltUp: 25,
        tiltDown: 25,
        tiltRest: 90,
        offsetX: 3,
        offsetY: -5,
        rotationDeg: 18,
        states: {
          idle: { sprite: 'wbrth1', frames: 20, fps: 14, offsetX: -2, offsetY: 4, rotationDeg: -12 },
        },
      },
    },
  });
  const rotLua = generateLuaCode(rotatedBase);
  check(
    'actor base art.rotation_deg and per-state offset/rotation emit cleanly',
    rotLua.includes('rotation_deg = 18,') &&
      rotLua.includes('offset_x = 3,') &&
      rotLua.includes('offset_y = -5,') &&
      rotLua.includes('offset_x = -2, offset_y = 4, rotation_deg = -12'),
    rotLua,
  );
}

// ---- Spreading Fire: native (no clustlets) vs Lua wa.fire.spawn (clusters) ----
{
  const nativeFire = makeProject({
    id: 'wfws.fire.native',
    based_on: 'stock.grenade',
    donorBaseline: stockDonorBaseline('grenade'),
    burst: 'fire',
    fireConfig: {
      spread_delay_ms: 40,
      burn_time_ms: 2500,
      spread_generations: 7,
      decay_mode: 'at_turn_start',
      enabled: true, // ignored on native burst='fire'
      target: 'bit',
    },
  });
  const nativeLua = generateLuaCode(nativeFire);
  check(
    'burst=fire without clustlets stays strictly on the native missile.fire path',
    nativeLua.includes('burst = "fire",') &&
      nativeLua.includes('fire = {') &&
      nativeLua.includes('spread_delay_ms = 40,') &&
      nativeLua.includes('burn_time_ms = 2500,') &&
      nativeLua.includes('spread_generations = 7,') &&
      nativeLua.includes('decay_mode = "at_turn_start",') &&
      !nativeLua.includes('spawn_payload_fire') &&
      !nativeLua.includes('on_explode') &&
      checkLua(nativeLua, { mode: 'module' }).filter((f) => f.severity === 'error').length === 0,
    nativeLua,
  );

  for (const target of ['main', 'bit', 'all'] as const) {
    const clusterFire = makeProject({
      id: `wfws.fire.cluster_${target}`,
      based_on: 'stock.cluster_bomb',
      donorBaseline: stockDonorBaseline('cluster_bomb'),
      burst: 'clusters',
      fireConfig: {
        enabled: true,
        spread_delay_ms: 30,
        burn_time_ms: 3200,
        spread_generations: 9,
        decay_mode: 'at_turn_start',
        target,
        damage: 14,
        up_power: 130,
      },
    });
    const lua = generateLuaCode(clusterFire);
    const errs = checkLua(lua, { mode: 'module' }).filter((f) => f.severity === 'error');
    const guardOk =
      target === 'all'
        ? lua.includes('        spawn_payload_fire(ev.x, ev.y, ev.worm)')
        : target === 'main'
          ? lua.includes('if not payload_fire_is_bit then spawn_payload_fire(ev.x, ev.y, ev.worm) end')
          : lua.includes('if payload_fire_is_bit then spawn_payload_fire(ev.x, ev.y, ev.worm) end');
    check(
      `burst=clusters + fireConfig.enabled (${target}) keeps clusters and emits wa.fire.spawn`,
      !lua.includes('burst = "fire",') &&
        !lua.includes('fire = {') &&
        lua.includes('local function spawn_payload_fire(x, y, owner)') &&
        lua.includes('wa.fire.spawn({') &&
        lua.includes('count = 9,') &&
        lua.includes('duration = 3200,') &&
        lua.includes('up_power = 130,') &&
        lua.includes('damage = 14,') &&
        lua.includes('decay_mode = "at_turn_start",') &&
        guardOk &&
        errs.length === 0,
      errs.length > 0 ? JSON.stringify(errs) : lua,
    );
  }

  // Main fire + bit explosionEffect: fire runs before fxTarget's early return.
  const mixedTarget = makeProject({
    id: 'wfws.fire.mixed_targets',
    based_on: 'stock.cluster_bomb',
    donorBaseline: stockDonorBaseline('cluster_bomb'),
    burst: 'clusters',
    fireConfig: {
      enabled: true,
      spread_delay_ms: 30,
      burn_time_ms: 2000,
      spread_generations: 6,
      decay_mode: 'instant',
      target: 'main',
      damage: 18,
      up_power: 110,
    },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'effect',
      target: 'bit',
    },
  });
  const mixedLua = generateLuaCode(mixedTarget);
  const fireIdx = mixedLua.indexOf('spawn_payload_fire(ev.x, ev.y, ev.worm)');
  const returnIdx = mixedLua.indexOf('if not (ev.missile and BIT_BOOM_LIVE[ev.missile]) then return end');
  check(
    'cluster fire target=main runs before explosionEffect target=bit early return',
    fireIdx > 0 && returnIdx > fireIdx &&
      mixedLua.includes('trigger_explosion_fx(e.x, e.y, e.worm)') &&
      !mixedLua.includes('spawn_payload_fire(e.x, e.y, e.worm)') &&
      checkLua(mixedLua, { mode: 'module' }).filter((f) => f.severity === 'error').length === 0,
    mixedLua,
  );
}

// ---- fx / blast / trail / wf.sdk / px.electric emission completeness ----
{
  const checkNoUndefOrErr = (lua: string) =>
    checkLua(lua, { mode: 'module' }).filter(
      (f) => f.severity === 'error' || f.rule === 'undefined-global',
    );

  // Test 1: Custom Armageddon with sibling electric beam (taze_mines = true,
  // matching wfws.geddon.new_weapon) AND a second sibling beam with
  // explosionEffect (mode='blast', shape='star', style='plasma', waExplosion=true).
  const armaBeamTaze = makeProject({
    id: 'wfws.geddon.taze_beam',
    name: 'Taze Beam',
    slot: 'handgun',
    based_on: 'stock.handgun',
    fireType: 'beam',
    electricTazeMines: true,
    beam: { ...DEFAULT_BEAM, enabled: true, electricTaze: true },
  });
  const armaBeamBlast = makeProject({
    id: 'wfws.geddon.blast_beam',
    name: 'Blast Beam',
    slot: 'handgun',
    based_on: 'stock.handgun',
    fireType: 'beam',
    beam: { ...DEFAULT_BEAM, enabled: true },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'blast',
      shape: 'star',
      style: 'plasma',
      waExplosion: true,
      radius: 40,
      damage: 30,
    },
  });
  const armaGeddon = makeProject({
    id: 'wfws.geddon.new_weapon',
    name: 'BeamGeddon',
    slot: 'armageddon',
    based_on: 'stock.armageddon',
    donorBaseline: stockDonorBaseline('armageddon'),
    fireType: 'special',
    specialSubtype: 24,
    armageddon: {
      ...DEFAULT_ARMAGEDDON,
      enabled: true,
      payloads: [
        { id: 'slot-1', source: 'bundle', weaponId: armaBeamTaze.id, weight: 100 },
        { id: 'slot-2', source: 'bundle', weaponId: armaBeamBlast.id, weight: 50 },
      ],
    },
  });
  const armaBundle = [armaGeddon, armaBeamTaze, armaBeamBlast];
  const armaLua = generateLuaCode(armaGeddon, { bundleWeapons: armaBundle });
  const armaDeps = autoDependenciesForProject(armaGeddon, armaBundle).map((d) => d.id);
  const armaIssues = checkNoUndefOrErr(armaLua);
  check(
    'armageddon with taze_mine + blast star plasma waExplosion sibling beams emits fx, trail, blast, sheets, deps, and 0 undef globals',
    armaLua.includes('local fx = require("wf-lib/effects/px_effects")') &&
      armaLua.includes('local trail = require("wf-lib/effects/trail")') &&
      armaLua.includes('local blast = require("wf-lib/effects/custom_explosion")') &&
      armaLua.includes('fx.install{ trail = false, wa_explosion = true,') &&
      armaLua.includes('fx.SPARK') &&
      armaLua.includes('fx.BLOB') &&
      armaLua.includes('fx.SMOKE') &&
      armaLua.includes('fx.STAR') &&
      armaLua.includes('beam_plasma.png') &&
      armaDeps.includes('wfws.sdk') &&
      armaDeps.includes('px.electric') &&
      armaDeps.includes('wf.sdk') &&
      armaIssues.length === 0,
    armaIssues.length > 0 ? JSON.stringify(armaIssues) : armaLua,
  );

  // Test 2: Actor Base firing a sibling beam with explosionEffect
  // (mode='blast', shape='star', style='soft', damageType='electric') + electricTazeMines.
  const actorBeam = makeProject({
    id: 'wfws.actor.soft_beam',
    name: 'Soft Beam',
    slot: 'handgun',
    based_on: 'stock.handgun',
    fireType: 'beam',
    electricTazeMines: true,
    beam: { ...DEFAULT_BEAM, enabled: true, electricTaze: true },
    explosionEffect: {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'blast',
      shape: 'star',
      style: 'soft',
      damageType: 'electric',
      radius: 36,
      damage: 25,
    },
  });
  const actorTurret = makeProject({
    id: 'wfws.actor.turret',
    name: 'Beam Turret',
    slot: 'grenade',
    based_on: 'stock.grenade',
    donorBaseline: stockDonorBaseline('grenade'),
    fireType: 'power',
    electricTazeMines: true,
    actorBase: {
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      firing: {
        ...DEFAULT_ACTOR_FIRING,
        enabled: true,
        payloads: [{ ...DEFAULT_ACTOR_FIRING_SLOT, id: 'slot-1', source: 'bundle', weaponId: actorBeam.id, weight: 100 }],
      },
    },
  });
  const actorBundle = [actorTurret, actorBeam];
  const actorLua = generateLuaCode(actorTurret, { bundleWeapons: actorBundle });
  const actorDeps = autoDependenciesForProject(actorTurret, actorBundle).map((d) => d.id);
  const actorIssues = checkNoUndefOrErr(actorLua);
  check(
    'actor base firing sibling blast star soft electric beam emits fx, blast, fx.install, fx.STAR, beam_soft.png, deps, and 0 undef globals',
    actorLua.includes('local fx = require("wf-lib/effects/px_effects")') &&
      actorLua.includes('local blast = require("wf-lib/effects/custom_explosion")') &&
      actorLua.includes('fx.install{') &&
      actorLua.includes('fx.STAR') &&
      actorLua.includes('beam_soft.png') &&
      actorDeps.includes('px.electric') &&
      actorDeps.includes('wf.sdk') &&
      actorIssues.length === 0,
    actorIssues.length > 0 ? JSON.stringify(actorIssues) : actorLua,
  );

  // Test 3: Standalone electric beam with electricTazeMines (no explosionEffect).
  const standaloneTazeBeam = makeProject({
    id: 'wfws.beam.taze_mines_only',
    name: 'Standalone Taze Beam',
    slot: 'handgun',
    based_on: 'stock.handgun',
    donorBaseline: stockDonorBaseline('handgun'),
    fireType: 'beam',
    electricTazeMines: true,
    beam: { ...DEFAULT_BEAM, enabled: true, electricTaze: true },
  });
  const standaloneLua = generateLuaCode(standaloneTazeBeam);
  const standaloneDeps = autoDependenciesForProject(standaloneTazeBeam).map((d) => d.id);
  const standaloneIssues = checkNoUndefOrErr(standaloneLua);
  check(
    'standalone electric beam with electricTazeMines emits local fx, local trail, fx.install, claims fx.SPARK, and lists wf.sdk dep',
    standaloneLua.includes('local fx = require("wf-lib/effects/px_effects")') &&
      standaloneLua.includes('local trail = require("wf-lib/effects/trail")') &&
      standaloneLua.includes('fx.install{') &&
      standaloneLua.includes('fx.SPARK') &&
      standaloneDeps.includes('wf.sdk') &&
      standaloneIssues.length === 0,
    standaloneIssues.length > 0 ? JSON.stringify(standaloneIssues) : standaloneLua,
  );

  // Test 4: Bounce collision impact FX (no explosionEffect) claims fx.SPARK, fx.BLOB, fx.SMOKE.
  const bounceFxProj = makeProject({
    id: 'wfws.bounce.fx_only',
    name: 'Bounce FX',
    slot: 'grenade',
    based_on: 'stock.grenade',
    donorBaseline: stockDonorBaseline('grenade'),
    fireType: 'power',
    collisionEffect: {
      ...DEFAULT_COLLISION_EFFECT,
      enabled: true,
      impact: { ...DEFAULT_COLLISION_IMPACT, enabled: true },
    },
  });
  const bounceLua = generateLuaCode(bounceFxProj);
  const bounceIssues = checkNoUndefOrErr(bounceLua);
  check(
    'bounce collision impact FX without explosionEffect claims fx.SPARK, fx.BLOB, fx.SMOKE and has 0 undef globals',
    bounceLua.includes('local fx = require("wf-lib/effects/px_effects")') &&
      bounceLua.includes('fx.install{') &&
      bounceLua.includes('fx.SPARK') &&
      bounceLua.includes('fx.BLOB') &&
      bounceLua.includes('fx.SMOKE') &&
      bounceIssues.length === 0,
    bounceIssues.length > 0 ? JSON.stringify(bounceIssues) : bounceLua,
  );
}

// ---- Actor stopOnDamage, detectDelayMs, and sounds.enemyDetect ----
{
  const actorOptsProj = makeProject({
    id: 'wfws.actor.opts_test',
    name: 'Actor Opts Test',
    slot: 'grenade',
    based_on: 'stock.grenade',
    donorBaseline: stockDonorBaseline('grenade'),
    fireType: 'power',
    actorBase: {
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      stopOnDamage: true,
      sounds: {
        ...DEFAULT_ACTOR_SOUNDS,
        enemyDetect: 'sounds/actor_opts_test/actor_enemy_detect.wav',
        detect: 42,
      },
      firing: {
        ...DEFAULT_ACTOR_FIRING,
        enabled: true,
        detectDelayMs: 600,
      },
    },
  });
  const actorOptsLua = generateLuaCode(actorOptsProj);
  check(
    'actor base emits stop_on_damage, sounds.enemy_detect, detects WAV in sounds list, and detect_delay_ms',
    actorOptsLua.includes('stop_on_damage = true,') &&
      actorOptsLua.includes('enemy_detect = "sounds/actor_opts_test/actor_enemy_detect.wav",') &&
      actorOptsLua.includes('detect = 42,') &&
      actorOptsLua.includes('detect_delay_ms = 600,') &&
      actorOptsLua.includes('sounds = { "sounds/actor_opts_test/actor_enemy_detect.wav" }'),
    actorOptsLua,
  );
}

// ---- Map actor module initializes contact aura (including only_when_moving) ----
{
  const mapAuraProj = makeProject({
    id: 'wfws.actor.map_aura',
    name: 'Map Aura Ram',
    slot: 'cluster_bomb',
    based_on: 'stock.cluster_bomb',
    donorBaseline: stockDonorBaseline('cluster_bomb'),
    fireType: 'power',
    actorBase: {
      ...DEFAULT_ACTOR_BASE,
      enabled: true,
      map: mergeActorMapConfig({
        enabled: true,
        kindId: '',
        label: 'Map Aura Ram',
        team: 'Neutral',
        facing: 'auto',
      }),
    },
    contactAura: {
      enabled: true,
      target: 'main',
      radius: 10,
      damage: 0,
      push: 2.32,
      lift: 0.4,
      interval: 2,
      hitCooldown: 1,
      kind: 'prod',
      worms: true,
      mines: true,
      crates: true,
      oil: false,
      actors: true,
      spareShooter: true,
      onlyWhenMoving: true,
    },
  });
  const mapEntry = generateActorMapEntry({
    id: 'wfws.actor.map_pack',
    name: 'Map Pack',
    author: 'Test',
    version: '1.0.0',
    weapons: [mapAuraProj],
  });
  const modLua = mapEntry?.modules[0]?.lua ?? '';
  check(
    'generateActorMapEntry emits AURA = scripts.contact_aura{, mine_only = true, and only_when_moving = true',
    !!mapEntry &&
      modLua.includes('local AURA') &&
      modLua.includes('AURA.attach_actor(a, worm)') &&
      modLua.includes('AURA = scripts.contact_aura{') &&
      modLua.includes('mine_only = true,') &&
      modLua.includes('only_when_moving = true,'),
    modLua,
  );
}

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\ngenerator edge cases: all checks passed');
