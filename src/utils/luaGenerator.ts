import {
  ActorBaseConfig,
  ActorFiringPayloadSlot,
  ActorSoundRole,
  ActorStateKey,
  AirstrikeConfig,
  AirstrikePlanePartConfig,
  AirstrikeSoundSpec,
  BodyConfig,
  BehaviorArtKey,
  BurstGlowConfig,
  BurstShape,
  ClustletConfig,
  ContactAuraConfig,
  DigActionConfig,
  EmitterConfig,
  ExplosionEffectConfig,
  FlightRoleArt,
  FlightSpriteSwapConfig,
  FlightSwapRole,
  FlightTrailConfig,
  FlightTrailRoleKey,
  HoldConfig,
  MeleeSound,
  MineLaunchConfig,
  PackArtSlot,
  PackProject,
  RoamActionConfig,
  WeaponProject,
  WormSpritePoseAsset,
  WormSpritePoseKey,
} from '../types/weapon';
import { STOCK_WEAPONS, getStockPanelPosition } from '../data/stockWeapons';
import { stockDonor, stockDonorBaseline } from '../data/stockDonors';
import { herdFlag, supportsHerding } from '../data/herding';
import {
  ARMAGEDDON_MAX_CONCURRENT_BEAMS,
  DEFAULT_ARMAGEDDON_BEAM_RULES,
  DEFAULT_ARMAGEDDON_MINE_RULES,
  classifyArmageddonSlot,
  mergeArmageddonConfig,
} from '../data/armageddon';
import {
  HOLD_FIRE_MODE_SUBTYPES,
  wepWeaponSpriteToStockDonor,
} from '../data/fireSubtypes';
import { resolveStockSprite, stockSpriteId, stockSpriteName } from '../data/stockSprites';
import {
  computeBeamSequenceSchedule,
  fireSequenceMissileActive,
  fireSequenceUsesNestedProjectile,
  mergeFireSequenceConfig,
  parseCustomIntervalsMs,
  supportsFireSequence,
} from '../data/fireSequence';
import { STAMP_FRAMES, stampFrameForAngle, supportsTerrainStamp } from '../data/terrainStamp';
import {
  DEFAULT_ARM_MS,
  DEFAULT_DAMAGE,
  DEFAULT_FUSE_MS,
  DEFAULT_MINE_LAUNCH,
  DEFAULT_PROXIMITY,
  mergeMineLaunchConfig,
  supportsMineLaunch,
} from '../data/mineLaunch';
import {
  ACTOR_MAP_TEAMS,
  actorArtNeedsAssets,
  actorBaseActive,
  actorMapDefaultHealth,
  actorMapKindId,
  actorMapPlacementActive,
  classifyActorFiringSlot,
  mergeActorAiConfig,
  mergeActorArtConfig,
  mergeActorBaseConfig,
  mergeActorFiringConfig,
  mergeActorHeadConfig,
  mergeActorMapConfig,
  mergeActorSoundsConfig,
  supportsActorBase,
} from '../data/actorBase';
import {
  DEFAULT_CONTACT_AURA,
  mergeContactAuraConfig,
  supportsContactAura,
} from '../data/contactAura';
import {
  DEFAULT_OWNER_RIDE,
  mergeOwnerRideConfig,
  supportsOwnerRide,
} from '../data/ownerRide';
import {
  DEFAULT_DIG_LAND,
  mergeDigLandConfig,
  supportsDigLand,
} from '../data/digLand';
import {
  applyCollisionBounceHits,
  applyCollisionEndsOnContact,
  mergeCollisionEffectConfig,
  supportsCollisionEffect,
} from '../data/collisionEffects';
import { clampPoisonPower, poisonCall } from '../data/poison';
import {
  ARMAGEDDON_METEOR_PATHS,
  ARMAGEDDON_METEOR_PREFIX,
  ARMAGEDDON_SUBTYPE,
  COLLISION_FLAGS,
  isArmageddonDonor,
} from '../data/recordSchema';
import { DEFAULT_MELEE_HIT_TARGETS, meleeHitTargets, meleeStrikes } from '../data/melee';
import {
  airstrikeActive,
  mergeAirstrikeConfig,
  supportsAirstrikePlane,
  takeoverMissileActive,
} from '../data/airstrike';
import {
  BEAM_ART_STYLE_PATHS,
  beamActive,
  beamUsesElectricTaze,
  beamUsesImpactBurst,
  mergeBeamConfig,
} from '../data/beam';
import { SDK_MODULE_EXPORTS, SDK_MODULE_PREFIXES } from '../data/sdkModules';
import { activeFlightTrails, mergeFlightTrailConfig } from '../data/flightTrail';
import {
  defaultMuzzleTriggerMsg,
  mergeMuzzleFlashConfig,
  muzzleFlashActive,
  muzzleFlashUsesCustomSheet,
  muzzleFlashUsesEffectsSdk,
  muzzleParticleArtMeta,
} from '../data/muzzleFlash';
import { maskLuaCode, NOT_GENERATED_CLOSE, NOT_GENERATED_OPEN, scanBlockEnd } from './luaText';
import { hasHoldFireOverrides } from './drawHoldLayer';
import { recordField } from './recordField';
import { defaultArtFor } from './defaultArt';
import {
  DEFAULT_ROAM_TILT,
  WORM_SPRITE_POSE_ORDER,
  bitActionOf,
  bitBuilderMode,
  primaryBuilderOn,
  resolveBehaviorStates,
  usesWfwsBuilder,
} from '../data/spriteBuilder';

/**
 * One `dig.*` sprite row.
 *
 * The builder owns the dig art once its probes say the round is in the land, so
 * the record's indexes are zeroed: any id left there (WA's mole 158-161, PX's
 * wsvr/wsvru/wsvrd/wsvb 245-248) would be drawn under our sheet.
 *
 * A `native` dig role hands the art back to WA, and then a zero is not an
 * answer -- it would erase the donor's own mole frames. Native only writes an
 * id the author actually set.
 */
function digSpriteRow(
  value: number | undefined,
  zeroed: boolean,
  native: boolean
): number | undefined {
  if (zeroed) return 0;
  if (native) return value !== undefined && value > 0 ? value : undefined;
  return value;
}

/**
 * The claim hooks whose key is a single function the editor also emits a part of,
 * so a carried one has to be inlined into that function rather than written as a
 * second key: `on_explode` (burst + stamp) and `on_fire` (launch WAV + burst).
 */
const MERGEABLE_HOOKS = new Set(['on_explode', 'on_fire']);

export function sanitizeModFolder(id: string): string {
  const parts = id.trim().split('.');
  const last = parts[parts.length - 1] || 'custom_weapon';
  return last.toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'custom_weapon';
}

function luaQuote(str: string): string {
  // `JSON.stringify(undefined)` is `undefined`, not a string, so a missing value
  // would reach the manifest as the bare word `undefined` and make the whole
  // bundle unparseable. Nothing that lands in a manifest is a value the engine
  // can do without: an absent one is the empty string.
  return JSON.stringify(str ?? '');
}

/**
 * A plain object as Lua table rows. Used for `recordExtra`: the tables a bundle
 * declared, written back with the engine's own key names. `null` means the
 * reader could not follow a value, so the key is left out rather than written
 * as `nil` (which would be a no-op inside a table constructor anyway).
 */
function luaTableRows(value: unknown, indent: string): string[] {
  const rows: string[] = [];
  if (!value || typeof value !== 'object') return rows;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry === null || entry === undefined) continue;
    const name = /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : `[${luaQuote(key)}]`;
    if (Array.isArray(entry)) {
      rows.push(`${indent}${name} = { ${entry.map((item) => luaValue(item)).join(', ')} },`);
    } else if (typeof entry === 'object') {
      rows.push(`${indent}${name} = {`);
      rows.push(...luaTableRows(entry, `${indent}  `));
      rows.push(`${indent}},`);
    } else {
      rows.push(`${indent}${name} = ${luaValue(entry)},`);
    }
  }
  return rows;
}

/**
 * A value as one Lua expression. Arrays and tables are written inline, so a
 * record table the reader produced (a list of numbers, a list of tables) is
 * carried through instead of being flattened to `nil`.
 */
function luaInline(value: unknown): string {
  if (Array.isArray(value)) {
    const items = value.map((item) => luaInline(item));
    return `{ ${items.join(', ')} }`;
  }
  if (value && typeof value === 'object') {
    const rows: string[] = [];
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === null || entry === undefined) continue;
      const name = /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : `[${luaQuote(key)}]`;
      rows.push(`${name} = ${luaInline(entry)}`);
    }
    return `{ ${rows.join(', ')} }`;
  }
  return luaValue(value);
}

/**
 * One Lua access path: `rec.missile.sprite`, or `rec["odd-key"].x` when a
 * segment is not an identifier. Building the path as text and joining with `.`
 * produced `rec.["odd-key"]`, which is a syntax error in the whole module, so
 * each segment decides its own form here.
 */
function luaPath(root: string, segments: string[]): string {
  let out = root;
  for (const segment of segments) {
    out += /^[A-Za-z_][A-Za-z0-9_]*$/.test(segment)
      ? `.${segment}`
      : `[${luaQuote(segment)}]`;
  }
  return out;
}

/**
 * `{ missile: { sprite: 51 } }` -> `rec.missile.sprite = 51`, with a guard for
 * every parent table so a group the generated record did not create still
 * exists. Arrays and tables are written inline; a key that is not an identifier
 * is bracketed at every level it appears in.
 */
function recordAssignments(extra: Record<string, unknown>): string[] {
  const lines: string[] = [];
  const ensured = new Set<string>();

  const ensure = (path: string[]) => {
    for (let i = 1; i <= path.length; i += 1) {
      const target = luaPath('rec', path.slice(0, i));
      if (ensured.has(target)) continue;
      ensured.add(target);
      lines.push(`    ${target} = ${target} or {}`);
    }
  };

  const walk = (value: Record<string, unknown>, path: string[]) => {
    for (const [key, entry] of Object.entries(value)) {
      if (entry === null || entry === undefined) continue;
      const next = [...path, key];
      // A nested table is walked so each leaf is its own assignment (and the
      // guards are written once); everything else, arrays included, is one
      // expression.
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        walk(entry as Record<string, unknown>, next);
        continue;
      }
      ensure(path);
      lines.push(`    ${luaPath('rec', next)} = ${luaInline(entry)}`);
    }
  };

  walk(extra, []);
  return lines;
}

function luaValue(value: unknown): string {
  if (typeof value === 'string') return luaQuote(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' && Number.isFinite(value)) return formatNumber(value);
  return 'nil';
}

const WORM_GROUP_KEYS = [
  'worms_normal',
  'worms_acting',
  'worms_jumping',
  'worms_roping',
  'worms_frozen',
  'worms_frozen_moving',
] as const;

/** The groups the `worms` shortcut stands for (bit 60 = normal|acting|jumping|roping). */
const WORM_SHORTCUT_KEYS = WORM_GROUP_KEYS.filter(
  (key) => (COLLISION_FLAGS.worms & COLLISION_FLAGS[key]) !== 0
);

/** A named collision-target table (`ends_on_contact`, `bounce.hits`, ...).
 *  Only `true` entries are written; `extra_bits` preserves imported bits the
 *  editor does not name. Returns null when the mask selects nothing, which is
 *  the engine's `{}` (clear every inherited target) rather than "inherit". */
function luaMaskTable(mask: Record<string, unknown> | undefined): string | null {
  if (!mask) return null;
  // Only the shortcut's own groups overlap it; the frozen groups are separate
  // bits and may sit next to `worms`.
  const hasIndividualWorms = WORM_SHORTCUT_KEYS.some((key) => mask[key] === true);
  const parts: string[] = [];
  const written = new Set<string>();
  const write = (key: string) => {
    if (written.has(key)) return;
    written.add(key);
    parts.push(`${key} = true`);
  };
  for (const [key, value] of Object.entries(mask)) {
    if (key === 'extra_bits' || value !== true) continue;
    if (key === 'worms') {
      // The engine rejects `worms` together with any individual worm group.
      // Expand the shortcut instead of dropping it so the mask keeps meaning.
      if (hasIndividualWorms) WORM_SHORTCUT_KEYS.forEach(write);
      else write('worms');
      continue;
    }
    write(key);
  }
  const extra = Number((mask as { extra_bits?: unknown }).extra_bits);
  if (Number.isFinite(extra) && extra !== 0) parts.push(`extra_bits = ${extra}`);
  return `{ ${parts.join(', ')} }`;
}

function formatNumber(value: number, digits = 4): string {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  return safe.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
}

/** `#rrggbb` (or `rrggbb`) to the 0-255 components the trail module takes. */
/** Degrees to radians, for the ring's spin and start angle. */
function radians(degrees: number): string {
  return formatNumber((Number(degrees) || 0) * (Math.PI / 180));
}

interface EmitterEmitOptions {
  /** Where the emitter sits: the fired round, the worm's muzzle, or the airstrike plane. */
  anchor: 'round' | 'muzzle' | 'plane';
  /** Muzzle aiming emitter is active (`anchor === 'muzzle' && !projectileExclusive`). */
  usesAim: boolean;
  /** Projectile emitter is active (`roundOk && (anchor === 'round' || carry || projectileExclusive)`). */
  usesRound: boolean;
  /** Strike plane emitter is active (`anchor === 'plane' && planeOk`). */
  usesPlane: boolean;
  /** Muzzle only: hand the emitter to the round the trigger creates. */
  carries: boolean;
  /** Disable the emitter while aiming so it only appears on fired projectiles. */
  projectileExclusive: boolean;
  /** The family has a missile to follow. */
  roundOk: boolean;
  /** Muzzle only: keep the emitter visible on firing/fired worm states too. */
  keepWhileFiring: boolean;
  /** Lua airstrike takeover with a missile payload (`wf-lib/wfws_airstrike`). */
  airstrikeMissile?: boolean;
  /** Placed mine (`drop` without fuse): anchor via `on_place` + `fx.tracker` instead of `missile_frame`. */
  isMine?: boolean;
  /** Skip 1-frame cluster carrier missiles launched by Impact bounce clusters. */
  usesImpactCarriers?: boolean;
}

/**
 * PX's effect manager as a live emitter (`fx.emitter`, `effects.sdk`). The
 * library already exists and PX's ports call it by hand, so this only writes
 * the table: the preset, which of sparks / glow / reach / ribbon / ring are on,
 * and the two closers that make it live.
 *
 * The point is `emitter_for`'s `(x, y, owner, follow)`. Everything is
 * turn-based (`AGENTS.md` §0): `wa.on.worm_message` filtered to
 * `wa.msg.FRAME_FINISH` (scanning `wa.worms.all()` for the turn worm, since
 * `body_move` only fires when a body moves and `worm_message` callbacks do not
 * reliably receive a worm table) keeps one aim emitter at the muzzle while the
 * turn's worm aims with the weapon (and through firing frames when
 * `keepWhileFiring` is on) unless `projectileExclusive` is checked, and
 * `wa.on.missile_frame` spawns an independent emitter per fired round
 * (`EMITTER_ROUNDS[m.id]`). Both are simulation callbacks, so a replay draws
 * the same emitters on the same frames. The claim writes no `on_fire`: that key
 * replaces WA's shot, so a hand-off from it fired nothing at all.
 */
function emitEmitterBlock(
  lines: string[],
  em: EmitterConfig,
  o: EmitterEmitOptions,
): void {
  const { r, g, b } = hexToRgb(em.color);
  const ringRgb = hexToRgb(em.ring.color);
  const trailRgb = hexToRgb(em.trail.color);
  const offsetXNum = Number(em.offsetX) || 0;
  const offsetX = formatNumber(em.offsetX);
  const offsetY = formatNumber(em.offsetY);
  const sideOffset = Number(em.offsetY) || 0;
  const posXNum = Number(em.posX) || 0;
  const posYNum = Number(em.posY) || 0;
  const signedTerm = (value: number): string =>
    value === 0 ? '' : value > 0 ? ` + ${formatNumber(value)}` : ` - ${formatNumber(-value)}`;
  const muzzlePosXTerm =
    posXNum === 0
      ? ''
      : posXNum > 0
        ? ` + w.facing * ${formatNumber(posXNum)}`
        : ` - w.facing * ${formatNumber(-posXNum)}`;
  const roundPosXTerm = signedTerm(posXNum);
  const posYTerm = signedTerm(posYNum);
  const followFireAngle = em.followFireAngle !== false;
  const hasRing = !!em.ring?.enabled;
  const ringAngleNum = Number(em.ring?.angle) || 0;
  const ringSpeedNum = Number(em.ring?.speed) || 0;
  const ringAngleTerm =
    ringAngleNum === 0
      ? ''
      : ringAngleNum > 0
        ? ` + ${radians(ringAngleNum)}`
        : ` - ${radians(-ringAngleNum)}`;
  const usesFireAngle =
    followFireAngle && hasRing && (o.usesAim || (o.usesRound && !em.ring.track));
  const usesSpinAccum =
    followFireAngle && hasRing && o.usesAim && ringSpeedNum !== 0 && !em.ring.track;
  // PX's reach speed is progress per frame (0.08 = 8%), so the panel's whole
  // percent is divided once here. The library reads a `{ lo, hi }` pair, and one
  // number is a fixed speed.
  const reachSpeed = formatNumber(Math.max(0.001, Math.min(1, em.reachSpeed / 100)));
  const reachBulge = formatNumber(em.reachBulge);
  lines.push("    -- PX's effect manager, live (`fx.emitter`): an emitter actor that draws");
  lines.push('    -- sparks, a glow, short reach bolts, a ring and a ribbon at one point.');
  lines.push('    -- The muzzle holds one aim emitter while the weapon is selected, and each');
  lines.push('    -- fired round carries its own emitter keyed by `m.id`.');
  if (o.usesAim) {
    lines.push('    local EMITTER');
    lines.push('    local EMITTER_FRAME');
    if (usesSpinAccum) lines.push('    local EMITTER_SPIN = 0');
    if (o.carries) lines.push('    local EMITTER_OWNER');
  }
  if (o.usesRound && !o.isMine) {
    lines.push('    local EMITTER_ROUNDS = {}');
  }
  lines.push('    local function emitter_for(x, y, owner, follow)');
  lines.push('      return {');
  lines.push('        x = x, y = y, owner = owner, follow = follow,');
  lines.push(`        anchor = ${luaQuote(o.anchor)},`);
  lines.push(`        carry = ${o.carries ? 'true' : 'false'},`);
  if (o.usesPlane && em.planeAlsoRound) lines.push('        plane_also_round = true,');
  if (o.projectileExclusive) lines.push('        projectile_exclusive = true,');
  if (!followFireAngle) lines.push('        follow_fire_angle = false,');
  lines.push(`        preset = ${luaQuote(em.preset)},`);
  if (em.style && em.style !== 'classic') {
    lines.push(`        style = ${luaQuote(em.style)},`);
  }
  lines.push(`        spark = ${em.spark ? 'true' : 'false'},`);
  if (em.glow && em.glowShape && em.glowShape !== 'orb') {
    const spinPart =
      em.glowShape === 'spin_star'
        ? `, spin = ${formatNumber(em.glowSpin ?? 0.14)}`
        : '';
    lines.push(`        glow = { shape = ${luaQuote(em.glowShape)}${spinPart} },`);
  } else {
    lines.push(`        glow = ${em.glow ? 'true' : 'false'},`);
  }
  lines.push(`        color = { r = ${r}, g = ${g}, b = ${b} },`);
  if (em.reach) {
    lines.push('        reach = {');
    lines.push(`          count = ${Math.max(0, Math.round(em.reachCount))},`);
    lines.push(`          direction = ${formatNumber(em.reachDirection ?? 0)},`);
    lines.push(`          spread = ${formatNumber(Math.max(0, Math.min(360, em.reachSpread ?? 360)))},`);
    lines.push(`          distance = ${formatNumber(Math.max(0, em.reachDistance))},`);
    lines.push(`          speed = { ${reachSpeed}, ${reachSpeed} },`);
    lines.push(`          bulge = { ${reachBulge}, ${reachBulge} },`);
    lines.push(`          curve = ${luaQuote(em.reachCurve)},`);
    lines.push(`          noise = ${formatNumber(Math.max(0, em.reachNoise))},`);
    lines.push(`          segments = ${Math.max(1, Math.round(em.reachSegments))},`);
    lines.push(`          core_w = ${formatNumber(Math.max(0, em.reachCoreWidth))},`);
    lines.push(`          glow_w = ${formatNumber(Math.max(0, em.reachGlowWidth))},`);
    lines.push(`          r = ${r}, g = ${g}, b = ${b},`);
    lines.push('        },');
  } else {
    lines.push('        reach = false,');
  }
  if (em.trail.enabled) {
    lines.push('        trail = {');
    lines.push(`          max = ${Math.max(2, Math.round(em.trail.max))},`);
    lines.push(`          every = ${Math.max(1, Math.round(em.trail.every))},`);
    lines.push(`          noise = ${formatNumber(Math.max(0, em.trail.noise))},`);
    lines.push(`          core_w = ${formatNumber(Math.max(0, em.trail.coreWidth))},`);
    lines.push(`          glow_w = ${formatNumber(Math.max(0, em.trail.glowWidth))},`);
    if (em.trail.mode && em.trail.mode !== 'electric') {
      lines.push(`          mode = ${luaQuote(em.trail.mode)},`);
    }
    if (em.trail.rainbow) lines.push('          rainbow = true,');
    lines.push(`          r = ${trailRgb.r}, g = ${trailRgb.g}, b = ${trailRgb.b},`);
    lines.push('        },');
  } else {
    lines.push('        trail = false,');
  }
  if (em.ring.enabled) {
    lines.push('        ring = {');
    lines.push(`          radius = ${formatNumber(Math.max(1, em.ring.radius))},`);
    lines.push(`          segments = ${Math.max(8, Math.round(em.ring.segments))},`);
    lines.push(`          noise = ${formatNumber(Math.max(0, em.ring.noise))},`);
    lines.push(`          speed = ${radians(em.ring.speed)},`);
    lines.push(`          angle = ${radians(em.ring.angle)},`);
    lines.push(
      `          ellipse = { ${formatNumber(em.ring.ellipseX)}, ${formatNumber(
        em.ring.ellipseY,
      )} },`,
    );
    // 0 asks the library to derive the widths from the radius, which is PX's
    // own `sizeValue` rule.
    if (em.ring.coreWidth > 0) {
      lines.push(`          core_w = ${formatNumber(em.ring.coreWidth)},`);
    }
    if (em.ring.glowWidth > 0) {
      lines.push(`          glow_w = ${formatNumber(em.ring.glowWidth)},`);
    }
    if (em.ring.thin) lines.push('          thin = true,');
    if (em.ring.shape && em.ring.shape !== 'ring') {
      lines.push(`          shape = ${luaQuote(em.ring.shape)},`);
      if (em.ring.starPoints && em.ring.starPoints !== 5) {
        lines.push(`          star_points = ${Math.max(3, Math.min(12, Math.round(em.ring.starPoints)))},`);
      }
    }
    // The bend follows the round instead of a fixed angle. `angle` stays as the
    // offset the library adds to the heading.
    if (em.ring.track) lines.push('          track = true,');
    if (em.ring.rainbow) lines.push('          rainbow = true,');
    lines.push(`          r = ${ringRgb.r}, g = ${ringRgb.g}, b = ${ringRgb.b},`);
    lines.push('        },');
  }
  if (em.rainbow) lines.push('        rainbow = true,');
  lines.push('      }');
  lines.push('    end');
  if (usesFireAngle) {
    lines.push("    -- Owner's fire angle in world/ring radians (`atan2(dy, dx)`).");
    lines.push('    local function emitter_fire_angle(w)');
    lines.push('      local fa = (w.aim or 0.5) * math.pi');
    lines.push('      return wa.math.atan(wa.math.cos(fa), w.facing * wa.math.sin(fa))');
    lines.push('    end');
  }
  if (o.usesRound && !o.isMine) {
    lines.push('    local function emitter_worm()');
    lines.push('      local first');
    lines.push('      for _, w in ipairs(wa.worms.all()) do');
    lines.push('        if w.turn then return w end');
    lines.push('        if not first and w.hp > 0 then first = w end');
    lines.push('      end');
    lines.push('      return first');
    lines.push('    end');
    lines.push('    local function emitter_start(x, y, owner, follow)');
    if (followFireAngle && hasRing && !em.ring.track) {
      lines.push('      local spec = emitter_for(x, y, owner, follow)');
      lines.push('      if spec.ring and owner then');
      lines.push('        spec.ring.angle = emitter_fire_angle(owner) + (spec.ring.angle or 0)');
      lines.push('      end');
      lines.push('      return fx.emitter(spec)');
    } else {
      lines.push('      return fx.emitter(emitter_for(x, y, owner, follow))');
    }
    lines.push('    end');
  }
  const radialDeg = Number(em.radialAngle) || 0;
  const hasRadial = offsetXNum !== 0 || sideOffset !== 0 || radialDeg !== 0;
  const aimAngleExpr =
    radialDeg === 0
      ? '(w.aim or 0.5) * math.pi'
      : radialDeg > 0
        ? `(w.aim or 0.5) * math.pi + ${radians(radialDeg)}`
        : `(w.aim or 0.5) * math.pi - ${radians(-radialDeg)}`;
  if (o.usesAim) {
    lines.push("    -- The muzzle: a radial point from the worm along its fire angle (PX's");
    lines.push("    -- `curDist`), optionally tilted by `radialAngle`, shifted across the");
    lines.push('    -- radial arm, and nudged by pure positional `(posX, posY)` offsets.');
    lines.push('    local function emitter_muzzle(w)');
    if (!hasRadial) {
      lines.push(`      return w.x${muzzlePosXTerm},`);
      lines.push(`        w.y${posYTerm}`);
    } else {
      lines.push(`      local a = ${aimAngleExpr}`);
      if (sideOffset !== 0) {
        lines.push('      local s, c = wa.math.sin(a), wa.math.cos(a)');
        lines.push('      local dx, dy = w.facing * s, c');
        lines.push(`      return w.x + dx * ${offsetX} + w.facing * c * ${offsetY}${muzzlePosXTerm},`);
        lines.push(`        w.y + dy * ${offsetX} - s * ${offsetY}${posYTerm}`);
      } else {
        lines.push('      local dx, dy = w.facing * wa.math.sin(a), wa.math.cos(a)');
        lines.push(`      return w.x + dx * ${offsetX}${muzzlePosXTerm},`);
        lines.push(`        w.y + dy * ${offsetX}${posYTerm}`);
      }
    }
    lines.push('    end');
  }
  if (o.usesRound && !o.isMine) {
    lines.push('    -- Track every live missile of this weapon by `m.id`: `wa.on.missile_frame`');
    lines.push('    -- is the only place `m.id`, `m.weapon` and the velocity are readable, and');
    lines.push('    -- `m.id` counts up per match without reuse. Each round gets its own');
    lines.push('    -- follower closure and drops itself once frames stop arriving.');
    lines.push('    local function emitter_round(id)');
    lines.push('      return function()');
    lines.push('        local p = EMITTER_ROUNDS[id]');
    lines.push('        if not p or wa.world.frame() - p.seen > 3 then');
    lines.push('          EMITTER_ROUNDS[id] = nil');
    lines.push('          return nil');
    lines.push('        end');
    lines.push(`        return p.x${roundPosXTerm}, p.y${posYTerm}, p.vx, p.vy`);
    lines.push('      end');
    lines.push('    end');
    lines.push('    wa.on.missile_frame(function(m)');
    lines.push('      if m.weapon ~= ctx.id then return end');
    if (o.usesImpactCarriers) {
      lines.push('      if impact_carriers[m.id] then return end');
    }
    lines.push('      local p = EMITTER_ROUNDS[m.id]');
    lines.push('      if p and p.emitter and p.emitter.dead then');
    lines.push('        EMITTER_ROUNDS[m.id] = nil');
    lines.push('        p = nil');
    lines.push('      end');
    lines.push('      if p == nil then');
    if (o.airstrikeMissile) {
      lines.push('        -- Airstrike takeover drops bombs after the click when `w.weapon` may');
      lines.push('        -- already be cleared; `air.is_main` latches every dropped payload round');
      lines.push('        -- without spawning emitters on late cluster bits.');
      lines.push('        if not air.is_main(m.id) then return end');
      lines.push('        local w = emitter_worm()');
      lines.push('        if not w then return end');
    } else {
      lines.push('        -- Only a shot from the worm holding this weapon starts a round;');
      lines.push('        -- a cluster bit still alive after the turn isn\'t the round.');
      lines.push('        local w = emitter_worm()');
      lines.push('        if not (w and w.weapon == ctx.id) then return end');
    }
    lines.push('        p = { x = m.x, y = m.y, vx = m.vx, vy = m.vy,');
    lines.push('          seen = wa.world.frame() }');
    lines.push('        EMITTER_ROUNDS[m.id] = p');
    const ownerExpr = o.carries ? 'EMITTER_OWNER or w' : 'w';
    lines.push(`        local e = emitter_start(m.x${roundPosXTerm}, m.y${posYTerm}, ${ownerExpr},`);
    lines.push('          emitter_round(m.id))');
    lines.push('        if e then');
    lines.push('          p.emitter = e');
    lines.push('        else');
    lines.push('          EMITTER_ROUNDS[m.id] = nil');
    lines.push('        end');
    lines.push('        return');
    lines.push('      end');
    lines.push('      p.x, p.y, p.vx, p.vy = m.x, m.y, m.vx, m.vy');
    lines.push('      p.seen = wa.world.frame()');
    lines.push('    end)');
  }
  if (o.usesAim) {
    // `FRAME_FINISH` runs every 50 Hz tick even while the worm stands still to
    // aim (`body_move` only fires when WA steps a moving body, which made the
    // emitter wait for Space recoil or walking). Scan `wa.worms.all()` rather
    // than trusting the callback arg, matching the fuse sampler and melee hook.
    lines.push('    wa.on.worm_message(function()');
    lines.push('      local now = wa.world.frame() or 0');
    lines.push('      if now == EMITTER_FRAME then return end');
    lines.push('      EMITTER_FRAME = now');
    lines.push('      if EMITTER and EMITTER.dead then EMITTER = nil end');
    lines.push('      local w');
    lines.push('      for _, c in ipairs(wa.worms.all()) do');
    lines.push('        if c.turn and (c.hp == nil or c.hp > 0) then w = c; break end');
    lines.push('      end');
    const heldExpr = o.keepWhileFiring
      ? 'w.aiming or w.state == "firing" or w.state == "fired"'
      : 'w.aiming';
    lines.push(`      local held = w and w.weapon == ctx.id and (${heldExpr})`);
    lines.push('      if not held then');
    lines.push('        if EMITTER then EMITTER:remove(); EMITTER = nil end');
    lines.push('        return');
    lines.push('      end');
    lines.push('      local x, y = emitter_muzzle(w)');
    if (o.carries) lines.push('      EMITTER_OWNER = w');
    lines.push('      if EMITTER then');
    lines.push('        EMITTER:move_to(x, y)');
    if (usesSpinAccum) lines.push(`        EMITTER_SPIN = EMITTER_SPIN + ${radians(ringSpeedNum)}`);
    lines.push('      else');
    lines.push('        EMITTER = fx.emitter(emitter_for(x, y, w))');
    if (usesSpinAccum) lines.push('        EMITTER_SPIN = 0');
    lines.push('      end');
    if (followFireAngle && hasRing) {
      lines.push('      if EMITTER and EMITTER.ring then');
      lines.push(
        `        EMITTER.ring.angle = emitter_fire_angle(w)${ringAngleTerm}${usesSpinAccum ? ' + EMITTER_SPIN' : ''}`,
      );
      lines.push('      end');
    }
    lines.push('    end, { msgs = { wa.msg.FRAME_FINISH } })');
  }
  if (o.usesPlane) {
    const planePosXTerm =
      posXNum === 0
        ? ''
        : posXNum > 0
          ? ` + s.dir * ${formatNumber(posXNum)}`
          : ` - s.dir * ${formatNumber(-posXNum)}`;
    lines.push('    -- Strike-plane follower: rides the flying aircraft hull with facing-mirrored');
    lines.push('    -- Cartesian offsets and ends automatically when the plane finishes or crashes.');
    lines.push('    local function emitter_plane(s)');
    lines.push('      return function()');
    lines.push('        if s.done or (s.hull and not s.hull.alive) then return nil end');
    lines.push(`        return s.x${planePosXTerm}, s.y${posYTerm}, (s.vx or 0) * (s.dir or 1), s.vy or 0`);
    lines.push('      end');
    lines.push('    end');
    lines.push('    local function emitter_start_plane(s)');
    lines.push('      if not s or not s.hull then return nil end');
    lines.push(`      return fx.emitter(emitter_for(s.x${planePosXTerm}, s.y${posYTerm}, s.owner, emitter_plane(s)))`);
    lines.push('    end');
  }
  lines.push('');
}

/**
 * Maps UI depth band names to valid WormBench `wa.depth.*` constants.
 * `wa.depth.BEHIND` does not exist in the engine (reads nil); `BEHIND` ("Behind
 * Worms") maps to `wa.depth.OBJECTS` (0xE0000, behind worms 0xD0000 and effects
 * 0xC0000 while staying in front of terrain 0x180000).
 */
function luaDepthExpr(depth: string): string {
  switch (depth) {
    case 'FRONT':
      return 'wa.depth.FRONT';
    case 'EFFECTS':
      return 'wa.depth.EFFECTS';
    case 'WORMS':
      return 'wa.depth.WORMS';
    case 'OBJECTS':
    case 'BEHIND':
      return 'wa.depth.OBJECTS';
    case 'TERRAIN':
      return 'wa.depth.TERRAIN';
    case 'BEHIND_TERRAIN':
      return 'wa.depth.BEHIND_TERRAIN';
    default:
      return 'wa.depth.EFFECTS';
  }
}

function hexToRgb(color: string): { r: number; g: number; b: number } {
  const hex = (color || '').replace('#', '').trim();
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return { r: 255, g: 255, b: 255 };
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

function burstGlowExpr(
  glow: BurstGlowConfig | undefined,
  shape: BurstShape | undefined,
): string | null {
  if (!glow) return null;
  if (glow.shape === 'none') {
    return shape === 'star' || shape === 'spin_star' ? 'false' : null;
  }
  const parts: string[] = [`shape = ${luaQuote(glow.shape)}`];
  if (glow.scale !== undefined && Math.abs(glow.scale - 2.1) > 0.001) {
    parts.push(`scale = ${formatNumber(Math.max(0.2, glow.scale))}`);
  }
  if (glow.expand !== undefined && Math.abs(glow.expand - 1.0) > 0.001) {
    parts.push(`expand = ${formatNumber(Math.max(0, glow.expand))}`);
  }
  if (glow.shape === 'spin_star' && glow.spin !== undefined && Math.abs(glow.spin - 0.16) > 0.001) {
    parts.push(`spin = ${formatNumber(glow.spin)}`);
  }
  if (glow.inner === false) {
    parts.push('inner = false');
  }
  if (glow.color?.trim()) {
    const gc = hexToRgb(glow.color);
    parts.push(`r = ${gc.r}, g = ${gc.g}, b = ${gc.b}`);
  }
  return `{ ${parts.join(', ')} }`;
}

// Where the hold sheet lives in the exported pack. The Lua and mod.toml must
// agree with each other and with modExporter, which writes an uploaded sheet to
// sprites/<mod folder>/hold.png. A path stored earlier (project.hold.sheet) can
// be stale: it was built from the id the weapon had when the PNG was uploaded,
// so a renamed weapon kept pointing at sprites/moon_grenade/hold.png.
export function holdSheetPath(project: WeaponProject): string {
  const own = `sprites/${sanitizeModFolder(project.id)}/`;
  if (project.hold?.sheetFile) return `${own}hold.png`;
  const sheet = project.hold?.sheet;
  return sheet && sheet.startsWith(own) ? sheet : `${own}hold.png`;
}

/**
 * The firing-state sprite (`hold.flash.sheet`): a still drawn over the worm
 * while WA is in its firing states, at the gun's muzzle. The engine loads it
 * like the hold sheet, so it has no record slot and no `mod.toml` declaration
 * the file only has to exist at the declared path.
 */
export function flashSheetPath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/flash.png`;
}

/**
 * The buffering/charging-state sprite (`hold.buffer`): drawn by `sb.hold` while
 * a beam or sequential fire charge buffer is counting down before release.
 */
export function bufferSheetPath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/buffer.png`;
}

/**
 * The second hand's own art, when the author uploaded one. Without it the layer
 * reuses the first hand's sheet (`PX_HANDS`), so nothing is written and nothing
 * is claimed.
 */
export function extraHandSheetPath(project: WeaponProject): string | null {
  if (!project.hold?.extraHand?.enabled || !project.hold.extraHand.file) return null;
  return `sprites/${sanitizeModFolder(project.id)}/hand2.png`;
}

/**
 * The 1x1 transparent sheet the aiming manager points the engine at while its
 * quads draw (`hold.sheets[1]` / `wa.weapons.hold_sheet`). It is written by the
 * exporter, never declared in `mod.toml`: `worm_hold::claim` loads `hold.sheets`
 * itself, and the file only has to exist.
 */
export function silentHoldSheetPath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/silent.png`;
}

export { WORM_SPRITE_POSE_ORDER };

export interface WormSpriteBundleEntry {
  key: WormSpritePoseKey;
  path: string;
  asset: WormSpritePoseAsset;
}

/**
 * Direct full-worm pose sprite replacements (`worm_sprites = { weaponlnk = ... }`).
 * Can be combined freely with Sprite Builder (`hold.enabled`), or used alone.
 * Poses that reference the same file share one exported sheet path.
 */
export function wormSpriteEntries(project: WeaponProject): WormSpriteBundleEntry[] {
  if (!project.wormSprites?.enabled) return [];
  const poses = project.wormSprites.poses;
  if (!poses) return [];
  const folder = sanitizeModFolder(project.id);
  const pathByFile = new WeakMap<File, string>();
  const pathBySig = new Map<string, string>();
  const out: WormSpriteBundleEntry[] = [];
  for (const key of WORM_SPRITE_POSE_ORDER) {
    const asset = poses[key];
    if (!asset?.file) continue;
    const sig = `${asset.file.name}:${asset.file.size}:${asset.file.lastModified}`;
    let path = pathByFile.get(asset.file) ?? pathBySig.get(sig);
    if (!path) {
      path = `sprites/${folder}/worm_${key}.png`;
      pathByFile.set(asset.file, path);
      pathBySig.set(sig, path);
    }
    out.push({ key, path, asset });
  }
  return out;
}

/**
 * True when the aiming manager (`sb.hold`) has to draw the held art itself.
 * The engine's `HoldSpec` has no offset field, so an offset on the hold is the
 * reason today; the same test gates the generator's `sb.hold` call, the silent
 * sheet the exporter writes and the UI's Atlas Mode line.
 */
/** The active aim clamp, or null. One place decides what "clamped" means. */
export function aimClampOf(
  project: WeaponProject,
): { up: number; down: number } | null {
  const clamp = project.hold?.aimClamp;
  if (!clamp?.enabled || !project.hold?.enabled) return null;
  const clampDeg = (value: number) => Math.min(90, Math.max(0, Number(value) || 0));
  return { up: clampDeg(clamp.up), down: clampDeg(clamp.down) };
}

export function holdNeedsAimLayer(project: WeaponProject): boolean {
  const h = project.hold;
  if (!h?.enabled) return false;
  if ((h.offsetX ?? 0) !== 0 || (h.offsetY ?? 0) !== 0) return true;
  if ((h.handOffsetX ?? 0) !== 0 || (h.handOffsetY ?? 0) !== 0) return true;
  // The firing role is ours: WA draws nothing after its two firing frames, so a
  // firing sheet that has to be seen for longer (or replace the gun) is a window
  // the aim layer owns. Custom firing pose geometry without a separate sheet
  // uses the same firing role over the main art.
  if (h.flashFile || h.bufferFile || hasHoldFireOverrides(h)) return true;
  // The held art on WA's firing frames: a burst repeats the shot without the
  // fire message that keeps `h.firing` set, which is what px_hold_art used to
  // patch around. The layer draws it instead.
  if (
    !h.fireHideMain &&
    (project.fireType === 'hitscan' || project.fireType === 'beam' || !!project.fireSequence?.enabled)
  ) {
    return true;
  }
  // The swing is a clip on the held art, which only the quad layer can draw.
  if (project.aimClip?.enabled) return true;
  // A melee strike lands on the swing's hit frame, so it is the layer's too.
  if (project.melee?.enabled) return true;
  // An aim clamp is the layer's too: the engine draws its own aim, so stopping
  // the pose short of the ends of WA's sweep is something only the quads can do.
  if (aimClampOf(project)) return true;
  // `HoldSpec` has one hand slot, so a second hand is the layer's.
  return !!h.extraHand?.enabled;
}

/** True when a Space press plays the aiming clip instead of firing. */
export function swingOn(project: WeaponProject): boolean {
  // A melee strike is the swing: its hit frame is a tick of the clip, so it
  // turns the clip on rather than depending on the author ticking two boxes.
  return !!project.hold?.enabled && (!!project.aimClip?.enabled || !!project.melee?.enabled);
}

/**
 * The terrain stamp's baked 32-frame strip, or null when the card is off or has
 * no sheet. `wa.land.stamp` names this path inside the claim `sprites`, and the
 * engine keeps the source pixels so it can write terrain with them.
 */
export function terrainStampPath(project: WeaponProject): string | null {
  const stamp = project.terrainStamp;
  if (!stamp?.enabled || !stamp.sheet?.file) return null;
  return `sprites/${sanitizeModFolder(project.id)}/stamp.png`;
}


/** Every record slot that accepts pack art during installation. */
export const PACK_ART_SLOTS: PackArtSlot[] = [
  'strike_sprite',
  'strike_plane',
  'missile_trail',
  'missile_homing_trail',
  'dig_dive',
  'dig_1',
  'dig_2',
  'dig_3',
  'cluster_sprite',
  'cluster_homing_sprite',
  'cluster_trail',
  'cluster_homing_trail',
  'cluster_dig_dive',
  'cluster_dig_1',
  'cluster_dig_2',
  'cluster_dig_3',
];

/** Bundle filenames for the pack art. They are fixed per slot so the file name
 *  cannot collide with hold.png / missile.png / icon.png in the same folder. */
const PACK_ART_STEM: Record<PackArtSlot, string> = {
  missile_trail: 'trail',
  missile_homing_trail: 'homing_trail',
  dig_dive: 'dig_dive',
  dig_1: 'dig_1',
  dig_2: 'dig_2',
  dig_3: 'dig_3',
  cluster_sprite: 'bit',
  cluster_homing_sprite: 'bit_homing',
  cluster_trail: 'bit_trail',
  cluster_homing_trail: 'bit_homing_trail',
  cluster_dig_dive: 'bit_dig_dive',
  cluster_dig_1: 'bit_dig_1',
  cluster_dig_2: 'bit_dig_2',
  cluster_dig_3: 'bit_dig_3',
  strike_sprite: 'body',
  strike_plane: 'plane',
};

/** Whether an uploaded sheet for this slot reaches the record at all. The
 *  engine writes a strike's cluster render timer with `set_cluster_render_timer`
 *  (entry+0x170) and no strike shift; the shifted slot is 0x184, so
 *  `cluster.homing_sprite` would land on another field of a fire type 3 record.
 *  A strike's munition homing art follows the claim `sprite` (0xC0) instead. */
export function packArtSlotApplies(project: WeaponProject, slot: PackArtSlot): boolean {
  if (slot === 'cluster_homing_sprite') {
    return !(project.fireType === 'cursor' && !project.teleport) || takeoverMissileActive(project);
  }
  if (slot === 'strike_plane') {
    return project.fireType === 'cursor' && !project.teleport && !airstrikeActive(project);
  }
  if (slot === 'missile_homing_trail') {
    return project.action === 'homing';
  }
  if (slot === 'cluster_homing_trail') {
    return project.burst === 'clusters' && bitActionOf(project) === 'homing';
  }
  if (slot === 'dig_dive' || slot === 'dig_1' || slot === 'dig_2' || slot === 'dig_3') {
    return project.action === 'dig' && !wfwsRoleFlags(project).zeroMainDig;
  }
  if (
    slot === 'cluster_dig_dive' ||
    slot === 'cluster_dig_1' ||
    slot === 'cluster_dig_2' ||
    slot === 'cluster_dig_3'
  ) {
    return (
      project.burst === 'clusters' &&
      bitActionOf(project) === 'dig' &&
      !wfwsRoleFlags(project).zeroBitDig
    );
  }
  return true;
}

/** Bundle path of a custom airstrike plane sheet, or null when stock/unused. */
export function airstrikePlaneSheetPath(project: WeaponProject): string | null {
  if (!airstrikeActive(project)) return null;
  const air = mergeAirstrikeConfig(project.airstrike);
  if (air.entry.mode === 'payload') return null;
  if (air.plane.spriteMode !== 'custom' || !air.plane.sheet?.file) return null;
  const name = air.plane.sheet.file.name || air.plane.sheet.fileName || '';
  const ext = name.toLowerCase().endsWith('.gif') ? 'gif' : 'png';
  return `sprites/${sanitizeModFolder(project.id)}/airstrike_plane.${ext}`;
}

/** Bundle path of a custom airstrike child part sheet, or null when stock/unused. */
export function airstrikePartSheetPath(
  project: WeaponProject,
  part: AirstrikePlanePartConfig,
  index: number,
): string | null {
  if (!airstrikeActive(project)) return null;
  const air = mergeAirstrikeConfig(project.airstrike);
  if (air.entry.mode === 'payload') return null;
  if (part.spriteMode !== 'custom' || !part.sheet?.file) return null;
  const name = part.sheet.file.name || part.sheet.fileName || '';
  const ext = name.toLowerCase().endsWith('.gif') ? 'gif' : 'png';
  const safeId = (part.id || `part_${index + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_');
  return `sprites/${sanitizeModFolder(project.id)}/airstrike_part_${safeId}.${ext}`;
}

/** Bundle path of a custom airstrike strafe round art sheet, or null when unused. */
export function airstrikeStrafeSheetPath(project: WeaponProject): string | null {
  if (!airstrikeActive(project)) return null;
  const air = mergeAirstrikeConfig(project.airstrike);
  if (air.release.mode !== 'strafe' || !air.strafe.artEnabled || !air.strafe.artSheet?.file) {
    return null;
  }
  const name = air.strafe.artSheet.file.name || air.strafe.artSheet.fileName || '';
  const ext = name.toLowerCase().endsWith('.gif') ? 'gif' : 'png';
  return `sprites/${sanitizeModFolder(project.id)}/airstrike_strafe.${ext}`;
}

/** Bundle path of a custom airstrike strafe casing sheet, or null when unused. */
export function airstrikeCasingSheetPath(project: WeaponProject): string | null {
  if (!airstrikeActive(project)) return null;
  const air = mergeAirstrikeConfig(project.airstrike);
  if (air.release.mode !== 'strafe' || !air.strafe.casingEnabled || !air.strafe.casingSheet?.file) {
    return null;
  }
  const name = air.strafe.casingSheet.file.name || air.strafe.casingSheet.fileName || '';
  const ext = name.toLowerCase().endsWith('.gif') ? 'gif' : 'png';
  return `sprites/${sanitizeModFolder(project.id)}/airstrike_casing.${ext}`;
}

/** Bundle path of an uploaded airstrike WAV (`enter` / `loop` / `exit` / `release` / `boom`). */
export function airstrikeSoundPath(
  project: WeaponProject,
  role: 'enter' | 'loop' | 'exit' | 'release' | 'boom',
): string | null {
  if (!airstrikeActive(project)) return null;
  const air = mergeAirstrikeConfig(project.airstrike);
  if (role !== 'release' && air.entry.mode === 'payload') return null;
  const spec: AirstrikeSoundSpec | undefined =
    role === 'enter'
      ? air.plane.soundEnter
      : role === 'loop'
        ? air.plane.soundLoop
        : role === 'exit'
          ? air.plane.soundExit
          : role === 'boom'
            ? air.plane.boomSound
            : air.release.sound;
  if (!spec?.file?.file) return null;
  return `sounds/${sanitizeModFolder(project.id)}/airstrike_${role}.wav`;
}

/** Shared SDK path of the beam sheet (`core` | `glow` | `end` | `orb`) in `wfws.sdk`. */
export function beamSpritePath(
  project: WeaponProject,
  role: 'core' | 'glow' | 'end' | 'orb',
): string | null {
  if (!beamActive(project)) return null;
  const beam = mergeBeamConfig(project.beam);
  if ((role === 'glow' || role === 'end') && beam.glowWidth <= 0) return null;
  return BEAM_ART_STYLE_PATHS[beam.artStyle][role];
}

/** Bundle path of an uploaded beam WAV (`charge` / `launch` / `impact`). */
export function beamSoundPath(
  project: WeaponProject,
  role: 'charge' | 'launch' | 'impact',
): string | null {
  if (!beamActive(project)) return null;
  const beam = mergeBeamConfig(project.beam);
  const spec =
    role === 'charge'
      ? beam.chargeSound
      : role === 'impact'
        ? beam.impactSound
        : beam.launchSound;
  if (!spec?.file?.file) return null;
  return `sounds/${sanitizeModFolder(project.id)}/beam_${role}.wav`;
}

function burstParamRows(
  e: {
    radius: number;
    color: string;
    thickness: number;
    core?: number;
    noise: number;
    duration: number;
    fade: number;
    grow: number;
    live: number;
    ellipseX: number;
    ellipseY: number;
    segments: number;
    smoke: boolean;
    waExplosion?: boolean;
    rainbow: boolean;
    style?: ExplosionEffectConfig['style'];
    shape?: ExplosionEffectConfig['shape'];
    starPoints?: number;
    spin?: number;
    centerGlow?: BurstGlowConfig;
    rebuffer?: boolean;
    rebufferAt?: number;
    rebufferMode?: ExplosionEffectConfig['rebufferMode'];
  },
  pad: string,
  defaultRebufferAt = 16,
): string[] {
  const { r, g, b } = hexToRgb(e.color);
  const fxField = (name: string, value: string) => `${pad}${name} = ${value},`;
  const rows = [
    fxField('radius', formatNumber(Math.max(1, e.radius))),
    `${pad}r = ${r}, g = ${g}, b = ${b},`,
    fxField('thickness', formatNumber(Math.max(0.5, e.thickness))),
    ...(e.core && e.core > 0
      ? [fxField('core', formatNumber(Math.max(2.5, e.core)))]
      : []),
    fxField('noise', formatNumber(Math.max(0, e.noise))),
    fxField('duration', String(Math.max(1, Math.round(e.duration)))),
    fxField('fade', formatNumber(e.fade)),
    fxField('grow', formatNumber(Math.max(0, e.grow))),
    fxField('live', String(Math.max(1, Math.round(e.live)))),
    fxField('ellipse', `{ ${formatNumber(e.ellipseX)}, ${formatNumber(e.ellipseY)} }`),
  ];
  if (Math.round(e.segments) > 0) {
    rows.push(fxField('segments', String(Math.round(e.segments))));
  }
  rows.push(
    e.smoke
      ? `${pad}smoke = { count = 7, kinds = 2, r = ${r}, g = ${g}, b = ${b} },`
      : `${pad}smoke = false,`,
  );
  if (e.waExplosion) rows.push(`${pad}wa_explosion = true,`);
  if (e.rainbow) rows.push(`${pad}rainbow = true,`);
  if (e.style && e.style !== 'classic') {
    rows.push(`${pad}style = ${luaQuote(e.style)},`);
  }
  if (e.shape && e.shape !== 'ring') {
    rows.push(`${pad}shape = ${luaQuote(e.shape)},`);
    if (e.shape !== 'none') {
      if (e.starPoints && e.starPoints !== 5) {
        rows.push(`${pad}points = ${Math.max(3, Math.min(12, Math.round(e.starPoints)))},`);
      }
      if (e.shape === 'spin_star' && e.spin !== undefined && e.spin !== 0.16) {
        rows.push(`${pad}spin = ${formatNumber(e.spin)},`);
      }
    }
  }
  const glowLua = burstGlowExpr(e.centerGlow, e.shape);
  if (glowLua) rows.push(`${pad}glow = ${glowLua},`);
  const rbMode = e.rebufferMode ?? (e.rebuffer ? 'px' : 'none');
  const rbAt = Math.max(2, Math.round(e.rebufferAt ?? defaultRebufferAt));
  const rbOn = e.rebuffer && rbMode !== 'none';
  rows.push(
    rbOn
      ? `${pad}rebuffer = { at = ${rbAt}${rbMode !== 'px' ? `, mode = ${luaQuote(rbMode)}` : ''}, noise = ${formatNumber(
          Math.max(1.8, e.noise * 1.6),
        )}, r = ${r}, g = ${g}, b = ${b}, fade = ${rbMode === 'px' ? '-0.85' : '0.65'} },`
      : `${pad}rebuffer = false,`,
  );
  return rows;
}

/**
 * Shared emitter for full `effects.sdk` bursts (`fx.burst{}` or `blast.explode{}`)
 * + optional `wa.fire.spawn{}`. Used by both native `on_explode` and beam `on_impact`.
 */
function emitExplosionEffectLines(opts: {
  e: ExplosionEffectConfig;
  xExpr: string;
  yExpr: string;
  ownerExpr: string;
  indent: string;
  usesExplosionSound: boolean;
  usesElectric: boolean;
  usesTazeMine: boolean;
  isNativeOverlay: boolean;
  requireOwnerForFire?: boolean;
}): string[] {
  const {
    e,
    xExpr,
    yExpr,
    ownerExpr,
    indent,
    usesExplosionSound,
    usesElectric,
    usesTazeMine,
    isNativeOverlay,
    requireOwnerForFire,
  } = opts;
  const out: string[] = [];
  const explosionPoison = e.mode === 'blast' ? clampPoisonPower(e.poisonPower) : 0;
  const fxField = (pad: string, name: string, value: string) => `${pad}${name} = ${value},`;
  const burstRows = (pad: string) => burstParamRows(e, pad, 16);

  if (usesElectric) {
    if (e.mode === 'blast') {
      out.push(`${indent}zap.set_message_electric(20, 0, -4, true)`);
    } else if (isNativeOverlay) {
      // Pass nil for the owner filter: WA native missile explosions dispatch
      // `wa.on.hurt` with `hit.attacker == nil`, so filtering by `ev.worm`
      // silently drops the taze on main missiles while passing on mines.
      out.push(`${indent}zap.set_message_electric_missile(20, nil, 2)`);
    }
  }
  if (e.mode === 'blast') {
    const inner = `${indent}  `;
    const blastRows = [
      `${inner}x = ${xExpr}, y = ${yExpr}, owner = ${ownerExpr},`,
      fxField(inner, 'damage', formatNumber(Math.max(0, Math.round(e.damage)))),
      fxField(inner, 'push', formatNumber(Math.max(0, Math.round(e.push)))),
    ];
    const hole = Math.max(0, Math.round(e.hole));
    if (hole > 0) {
      blastRows.push(fxField(inner, 'hole', String(hole)));
    } else {
      blastRows.push(`${inner}destroy = false,`);
    }
    if (e.damageType === 'electric') {
      blastRows.push(`${inner}kind = "taze",`);
    }
    if (explosionPoison > 0) {
      blastRows.push(`${inner}poison = ${explosionPoison},`);
    }
    if (e.excludeOwner) {
      blastRows.push(`${inner}exclude_owner = true,`);
    }
    if (!usesExplosionSound) {
      if (e.sound === 'default') blastRows.push(`${inner}sound = true,`);
      else if (typeof e.sound === 'number') blastRows.push(`${inner}sound = ${e.sound},`);
    }
    if (usesElectric && usesTazeMine) {
      blastRows.push(`${inner}on_taze_mine = function(m, w) taze_mine.taze(m, { owner = w }) end,`);
    }
    out.push(`${indent}blast.explode{`);
    for (const row of blastRows) out.push(row);
    out.push(`${inner}effect = {`);
    for (const row of burstRows(`${inner}  `)) out.push(row);
    out.push(`${inner}},`);
    out.push(`${indent}}`);
  } else {
    if (usesElectric && usesTazeMine) {
      const mineR2 = Math.pow(Math.max(40, Math.round(e.radius * 2)), 2);
      out.push(
        `${indent}if wa.mines and wa.mines.all then local r2 = ${mineR2}; for _, m in ipairs(wa.mines.all()) do if (m.x - ${xExpr})^2 + (m.y - ${yExpr})^2 <= r2 then taze_mine.taze(m, { owner = ${ownerExpr} }) end end end`,
      );
    }
    out.push(`${indent}fx.burst{`);
    out.push(`${indent}  x = ${xExpr}, y = ${yExpr},`);
    for (const row of burstRows(`${indent}  `)) out.push(row);
    out.push(`${indent}}`);
  }
  if (e.fireSpawn?.enabled) {
    const fs = e.fireSpawn;
    const fireGuard = requireOwnerForFire
      ? `if ${ownerExpr} and wa.fire and wa.fire.spawn then`
      : 'if wa.fire and wa.fire.spawn then';
    out.push(
      `${indent}${fireGuard} wa.fire.spawn({ owner = ${ownerExpr}, x = ${xExpr}, y = ${yExpr}, vx = 0, vy = ${formatNumber(fs.vy)}, count = ${Math.max(1, Math.round(fs.count))}, duration = ${Math.max(200, Math.round(fs.durationMs))}, up_power = ${Math.max(1, Math.round(fs.upPower))}, damage = ${Math.max(0, Math.round(fs.damage))} }) end`,
    );
  }
  return out;
}

/**
 * Emits `clusters = { ... }` for `wa.weapons.launch` inside `impact_clusters`,
 * reproducing the project's Clusters record configuration with `count = IMPACT.cluster_count`.
 */
function buildImpactClustersLines(opts: {
  project: WeaponProject;
  collisionCfg: NonNullable<WeaponProject['collisionEffect']>;
  effectiveBitAction: string;
  collisionOverridesBits: boolean;
  silencesBitBlast: boolean;
  builderOn: boolean;
  bitRoleActive: boolean;
  clusterBitTrailArt: string | null;
  clusterBitHomingTrailArt: string | null;
  roamWalkPose: number;
  indent: string;
}): string[] {
  const {
    project,
    collisionCfg,
    effectiveBitAction,
    collisionOverridesBits,
    silencesBitBlast,
    builderOn,
    bitRoleActive,
    clusterBitTrailArt,
    clusterBitHomingTrailArt,
    roamWalkPose,
    indent,
  } = opts;
  const c = project.body.clustlet;
  const i1 = `${indent}  `;
  const i2 = `${indent}    `;
  const i3 = `${indent}      `;
  const out: string[] = [];
  out.push(`${indent}clusters = {`);
  out.push(`${i1}count = IMPACT.cluster_count,`);
  out.push(`${i1}angle = ${c.angle ?? 0},`);
  out.push(`${i1}spread = ${c.spread ?? 60},`);
  out.push(`${i1}launch_power_pct = ${c.power ?? 20},`);
  out.push(`${i1}power_variation_pct = ${c.power_variation ?? 0},`);
  out.push(`${i1}bit = {`);

  const rawSprite = String(c.sprite ?? '');
  const numericSprite = Number(rawSprite);
  const resolvedBitSprite = resolveStockSprite(rawSprite);
  if (builderOn && bitRoleActive) {
    const unusable =
      !rawSprite ||
      rawSprite === '0' ||
      rawSprite.includes('/') ||
      (Number.isFinite(numericSprite) && numericSprite === 0) ||
      (roamWalkPose !== 0 && roamWalkPoseId(c.sprite) === roamWalkPose);
    if (unusable) {
      out.push(`${i2}sprite = ${luaQuote(roamWalkPose === 54 ? 'cluster' : 'clustlet')},`);
    } else if (typeof resolvedBitSprite === 'number') {
      out.push(`${i2}sprite = ${resolvedBitSprite},`);
    } else if (typeof resolvedBitSprite === 'string') {
      out.push(`${i2}sprite = ${luaQuote(resolvedBitSprite)},`);
    } else {
      out.push(`${i2}sprite = "clustlet",`);
    }
    out.push(`${i2}sprite_count = 1,`);
  } else {
    if (typeof resolvedBitSprite === 'number' && resolvedBitSprite > 0) {
      out.push(`${i2}sprite = ${resolvedBitSprite},`);
    } else if (typeof resolvedBitSprite === 'string') {
      out.push(`${i2}sprite = ${luaQuote(resolvedBitSprite)},`);
    } else {
      out.push(`${i2}sprite = "clustlet",`);
    }
    out.push(`${i2}sprite_count = ${Math.max(1, c.sprite_count ?? 1)},`);
  }
  out.push(`${i2}animation = ${c.animation ?? 0},`);

  const hideBitNativeTrail =
    builderOn &&
    !!project.bitFlight?.trail?.enabled &&
    (project.bitFlight.trail.hideNativeTrail ?? true);
  if (hideBitNativeTrail) {
    out.push(`${i2}trail = { sprite = 0, power = 0, speed = 0 },`);
  } else if (clusterBitTrailArt) {
    out.push(`${i2}trail = { sprite = ${luaQuote(clusterBitTrailArt)}, power = ${c.trail_power ?? 0}, speed = ${c.trail_speed ?? 0}, bubbles_per_second = ${c.trail_bubbles ?? 0} },`);
  } else if (!c.trail || c.trail === 'none' || c.trail === '0') {
    out.push(`${i2}trail = { sprite = 0 },`);
  } else {
    const bitTrailSprite = resolveStockSprite(c.trail);
    if (typeof bitTrailSprite === 'number') {
      out.push(`${i2}trail = { sprite = ${bitTrailSprite}, power = ${c.trail_power ?? 0}, speed = ${c.trail_speed ?? 0}, bubbles_per_second = ${c.trail_bubbles ?? 0} },`);
    } else if (typeof bitTrailSprite === 'string') {
      out.push(`${i2}trail = { sprite = ${luaQuote(bitTrailSprite)}, power = ${c.trail_power ?? 0}, speed = ${c.trail_speed ?? 0}, bubbles_per_second = ${c.trail_bubbles ?? 0} },`);
    } else {
      out.push(`${i2}trail = { sprite = 0 },`);
    }
  }

  out.push(
    `${i2}explosion = { power = ${silencesBitBlast ? 0 : (c.damage ?? 15)}, push_pct = ${silencesBitBlast ? 0 : (c.explosion_push_pct ?? 100)}, bias = ${c.explosion_bias ?? 0}, variation = ${c.explosion_variation ?? 0} },`,
  );
  out.push(`${i2}speed_pct = ${c.speed_pct ?? 100},`);
  out.push(`${i2}gravity_pct = ${c.gravity_pct ?? 40},`);
  out.push(`${i2}wind_pct = ${c.wind_pct ?? 100},`);
  out.push(`${i2}countdown = ${c.countdown_ms ?? 0},`);
  out.push(`${i2}fuse = ${c.fuse ?? 2500},`);
  out.push(`${i2}explode_on_space = ${c.explode_on_space ? 'true' : 'false'},`);

  const effectiveEnds = collisionOverridesBits
    ? applyCollisionEndsOnContact(c.ends_on_contact, collisionCfg.triggers)
    : c.ends_on_contact;
  const endsStr = luaMaskTable(effectiveEnds as Record<string, unknown>);
  if (endsStr !== null) {
    out.push(`${i2}ends_on_contact = ${endsStr},`);
  }

  out.push(`${i2}action = ${luaQuote(effectiveBitAction)},`);
  if (effectiveBitAction === 'bounce') {
    const maxBounces = collisionOverridesBits ? collisionCfg.limit : (c.bounces ?? 0);
    const contactSides = collisionOverridesBits ? 31 : (c.bounce_contact_sides ?? 0);
    const hitsMask = collisionOverridesBits
      ? applyCollisionBounceHits(c.bounce_hits, collisionCfg.triggers)
      : c.bounce_hits;
    const hitsStr = luaMaskTable(hitsMask as Record<string, unknown>);
    out.push(`${i2}bounce = {`);
    out.push(`${i3}bounciness = ${c.bounciness ?? 0},`);
    out.push(`${i3}terrain_keep_speed_pct = ${c.bounce_terrain_keep_speed_pct ?? 75},`);
    out.push(`${i3}sound = ${c.bounce_sound ?? 0},`);
    out.push(`${i3}contact_sides = ${contactSides},`);
    out.push(`${i3}extra_reverse_chance_pct = ${c.bounce_extra_reverse_chance_pct ?? 0},`);
    out.push(`${i3}max_bounces = ${maxBounces},`);
    out.push(
      `${i3}explosion = { power = ${c.bounce_explode ? (c.bounce_power ?? 0) : 0}, bias = ${c.bounce_explosion_bias ?? 0}, push_pct = ${c.bounce_explosion_push_pct ?? 100}, variation = ${c.bounce_explosion_variation ?? 0} },`,
    );
    if (hitsStr !== null) out.push(`${i3}hits = ${hitsStr},`);
    out.push(`${i2}},`);
  } else if (effectiveBitAction === 'homing') {
    const hKind = c.homing !== 'off' ? c.homing : 'lock';
    const hideBitHomingNativeTrail =
      builderOn &&
      bitRoleActive &&
      !!project.behaviorArt?.homing_bit?.trail?.enabled &&
      (project.behaviorArt.homing_bit.trail.hideNativeTrail ?? true);
    out.push(`${i2}homing = {`);
    out.push(`${i3}kind = ${luaQuote(hKind)},`);
    out.push(`${i3}arm = ${c.homing_arm_ms ?? 1000},`);
    out.push(`${i3}time = ${c.homing_time_ms ?? 8000},`);
    out.push(`${i3}sprite = ${c.homing_sprite ?? 0},`);
    out.push(`${i3}animation = ${c.homing_animation ?? 0},`);
    if (clusterBitHomingTrailArt && !hideBitHomingNativeTrail) {
      out.push(
        `${i3}trail = { sprite = ${luaQuote(clusterBitHomingTrailArt)}, power = ${c.homing_trail_power ?? 0}, speed = ${c.homing_trail_speed ?? 0}, bubbles_per_second = ${c.homing_trail_bubbles ?? 0} },`,
      );
    }
    out.push(`${i2}},`);
  }
  out.push(`${i1}},`);
  out.push(`${indent}},`);
  return out;
}

/** True when airstrike plane crash explosion config should trigger a px_effects burst. */
function planeCrashUsesFxBurst(air: AirstrikeConfig): boolean {
  if (air.entry.mode === 'payload') return false;
  const canCrash = air.plane.collide || air.plane.crashOnTerrain;
  if (!canCrash) return false;
  if (air.plane.boomMode === 'custom') {
    return air.plane.boomVisual === 'fx' || air.plane.boomVisual === 'both';
  }
  return !!air.plane.boomFxBurst?.enabled;
}

/** True when airstrike plane crash uses electric taze hit kind (`px.electric`). */
function planeCrashUsesTaze(air: AirstrikeConfig): boolean {
  if (air.entry.mode === 'payload') return false;
  const canCrash = air.plane.collide || air.plane.crashOnTerrain;
  return canCrash && air.plane.boomMode === 'custom' && air.plane.boomHitKind === 'taze';
}

export function armageddonActive(project: WeaponProject): boolean {
  return project.armageddon?.enabled === true;
}

/** Deduplicated sibling bundle weapon IDs that must appear in `mod.toml` `launches`. */
export function armageddonBundleLaunches(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
): string[] {
  if (!armageddonActive(project)) return [];
  const cfg = mergeArmageddonConfig(project.armageddon);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const slot of cfg.payloads) {
    if (slot.source !== 'bundle' || !slot.weaponId || slot.weaponId === project.id) continue;
    const cls = classifyArmageddonSlot(slot, siblings);
    if (cls.kind === 'missile' && !seen.has(slot.weaponId)) {
      seen.add(slot.weaponId);
      out.push(slot.weaponId);
    }
  }
  return out;
}

function parseHexColorInt(hex: string | undefined, fallback = 0x5AD7FF): number {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  const n = Number.parseInt(cleaned, 16);
  return Number.isFinite(n) ? n : fallback;
}

function armageddonBeamFlags(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
) {
  let usesElectricBeam = false;
  let usesElectricTazeMine = false;
  let usesBeamExplosion = false;
  let usesBeamBlast = false;
  let usesElectricBeamExplosion = false;
  let usesBeamImpactBurst = false;
  let usesWaExplosion = false;
  if (!armageddonActive(project)) {
    return {
      usesElectricBeam,
      usesElectricTazeMine,
      usesBeamExplosion,
      usesBeamBlast,
      usesElectricBeamExplosion,
      usesBeamImpactBurst,
      usesWaExplosion,
    };
  }
  const cfg = mergeArmageddonConfig(project.armageddon);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  for (const slot of cfg.payloads) {
    if (slot.source !== 'bundle') continue;
    const cls = classifyArmageddonSlot(slot, siblings);
    if (cls.kind !== 'beam') continue;
    const target = siblings.find((w) => w.id === slot.weaponId);
    if (!target) continue;
    const bCfg = mergeBeamConfig(target.beam);
    if (bCfg.electricTaze) {
      usesElectricBeam = true;
      if (project.electricTazeMines || target.electricTazeMines) {
        usesElectricTazeMine = true;
      }
    }
    if (target.explosionEffect?.enabled) {
      usesBeamExplosion = true;
      if (target.explosionEffect.mode === 'blast') {
        usesBeamBlast = true;
      }
      if (target.explosionEffect.waExplosion) {
        usesWaExplosion = true;
      }
      if (target.explosionEffect.damageType === 'electric') {
        usesElectricBeamExplosion = true;
      }
    } else if (bCfg.impactBurst?.enabled) {
      usesBeamImpactBurst = true;
      if (bCfg.impactBurst.waExplosion) {
        usesWaExplosion = true;
      }
    }
  }
  return {
    usesElectricBeam,
    usesElectricTazeMine,
    usesBeamExplosion,
    usesBeamBlast,
    usesElectricBeamExplosion,
    usesBeamImpactBurst,
    usesWaExplosion,
  };
}

function emitDetachedBeamSpecLines(
  lines: string[],
  project: WeaponProject,
  targetWeapon: WeaponProject | undefined,
  indent: string,
  extra: { spareShooter?: boolean; keyName?: string } = {},
): void {
  const bCfg = mergeBeamConfig(targetWeapon?.beam);
  const bPaths = BEAM_ART_STYLE_PATHS[bCfg.artStyle] ?? BEAM_ART_STYLE_PATHS.classic;
  const bPoison = clampPoisonPower(bCfg.poisonPower);
  const bTargetsStr =
    !bCfg.targets.mines && !bCfg.targets.crates && !bCfg.targets.objects && !bCfg.targets.graves
      ? 'worms'
      : 'all';
  const bChargeWav = targetWeapon ? beamSoundPath(targetWeapon, 'charge') : null;
  const bLaunchWav = targetWeapon ? beamSoundPath(targetWeapon, 'launch') : null;
  const bImpactWav = targetWeapon ? beamSoundPath(targetWeapon, 'impact') : null;
  const bUsesTazeMine =
    bCfg.electricTaze && !!(project.electricTazeMines || targetWeapon?.electricTazeMines);
  const bCutShape = bCfg.cutShape ?? 'circle';
  const pad = `${indent}  `;
  lines.push(`${indent}${extra.keyName ?? 'beam'} = {`);
  lines.push(`${pad}reach = ${luaQuote(bCfg.growFrames > 0 ? 'progressive' : 'instant')},`);
  lines.push(`${pad}buffer = ${Math.max(0, Math.round(bCfg.bufferFrames || 0))},`);
  lines.push(`${pad}grow = ${Math.max(0, Math.round(bCfg.growFrames || 0))},`);
  if (bCfg.growFrames > 0 && bCfg.growEase !== 'linear') {
    lines.push(`${pad}grow_ease = ${luaQuote(bCfg.growEase)},`);
  }
  lines.push(`${pad}hold = ${Math.max(0, Math.round(bCfg.holdFrames || 0))},`);
  lines.push(`${pad}fade = ${Math.max(0, Math.round(bCfg.fadeFrames || 0))},`);
  lines.push(`${pad}dissipate = ${luaQuote(bCfg.fadeMode || 'fade')},`);
  lines.push(`${pad}look = ${luaQuote(bCfg.look || 'ribbon')},`);
  lines.push(`${pad}path = ${luaQuote(bCfg.path || 'jagged')},`);
  if (bCfg.bulge) lines.push(`${pad}bulge = ${bCfg.bulge},`);
  if (bCfg.noise) lines.push(`${pad}noise = ${bCfg.noise},`);
  if (bCfg.points) lines.push(`${pad}points = ${Math.round(bCfg.points)},`);
  if (bCfg.look !== 'trail' && bCfg.branches > 0) {
    lines.push(`${pad}branches = ${Math.round(bCfg.branches)},`);
  }
  lines.push(`${pad}core0 = ${bCfg.coreWidth},`);
  lines.push(`${pad}core1 = ${bCfg.tipWidth > 0 ? bCfg.tipWidth : bCfg.coreWidth},`);
  lines.push(`${pad}glow0 = ${bCfg.glowWidth},`);
  lines.push(`${pad}glow1 = ${Math.max(0, Math.round(bCfg.glowWidth * 0.5))},`);
  lines.push(`${pad}color = 0x${parseHexColorInt(bCfg.color).toString(16).toUpperCase().padStart(6, '0')},`);
  if (bCfg.rainbow) lines.push(`${pad}rainbow = true,`);
  if (bCfg.flicker) lines.push(`${pad}flicker = 0.25,`);
  if (bCfg.depth) lines.push(`${pad}depth = ${luaDepthExpr(bCfg.depth)},`);
  lines.push(`${pad}sprite = ${luaQuote(bPaths.core)},`);
  lines.push(`${pad}glow_sprite = ${luaQuote(bPaths.glow)},`);
  if (bPaths.end) lines.push(`${pad}end_sprite = ${luaQuote(bPaths.end)},`);
  if (bPaths.orb) lines.push(`${pad}orb_sprite = ${luaQuote(bPaths.orb)},`);
  if (bChargeWav) lines.push(`${pad}charge_sound = ${luaQuote(bChargeWav)},`);
  else if (bCfg.chargeSound.id > 0) lines.push(`${pad}charge_sound = ${bCfg.chargeSound.id},`);
  if (bLaunchWav) lines.push(`${pad}sound = ${luaQuote(bLaunchWav)},`);
  else if (bCfg.launchSound.id > 0) lines.push(`${pad}sound = ${bCfg.launchSound.id},`);
  if (bImpactWav) lines.push(`${pad}impact_sound = ${luaQuote(bImpactWav)},`);
  else if (bCfg.impactSound.id > 0) lines.push(`${pad}impact_sound = ${bCfg.impactSound.id},`);
  if (bCfg.preBuffer?.enabled) {
    const pb = bCfg.preBuffer;
    const pbParts: string[] = [
      `show_beam = ${pb.showBeam ? 'true' : 'false'}`,
      `show_orb = ${pb.showOrb ? 'true' : 'false'}`,
      `orb_scale = ${formatNumber(pb.orbScale)}`,
      `orb_motes = ${Math.round(pb.orbMotes)}`,
      `range = ${Math.round(pb.range)}`,
      `stop_on_terrain = ${pb.stopOnTerrain ? 'true' : 'false'}`,
      `reach = ${luaQuote(pb.reach)}`,
    ];
    if (pb.reach === 'converge') {
      pbParts.push(`converge_spread = ${formatNumber(pb.convergeSpread)}`);
    }
    pbParts.push(`path = ${luaQuote(pb.path)}`);
    if (pb.path === 'arc') pbParts.push(`bulge = ${formatNumber(pb.bulge)}`);
    if (pb.path === 'jagged') pbParts.push(`noise = ${formatNumber(pb.noise)}`);
    pbParts.push(`points = ${Math.round(pb.points)}`);
    pbParts.push(`core_width = ${formatNumber(pb.coreWidth)}`);
    pbParts.push(`tip_width = ${formatNumber(pb.tipWidth)}`);
    pbParts.push(`glow_width = ${formatNumber(pb.glowWidth)}`);
    pbParts.push(`end_width_scale = ${formatNumber(pb.endWidthScale)}`);
    if (pb.color.trim()) {
      const pbRgb = hexToRgb(pb.color);
      pbParts.push(`r = ${pbRgb.r}, g = ${pbRgb.g}, b = ${pbRgb.b}`);
    }
    if (pb.rainbow) pbParts.push('rainbow = true');
    pbParts.push(`alpha_start = ${formatNumber(pb.alphaStart)}`);
    pbParts.push(`alpha_end = ${formatNumber(pb.alphaEnd)}`);
    pbParts.push(`pulse = ${formatNumber(pb.pulse)}`);
    if (pb.flicker > 0) pbParts.push(`flicker = ${formatNumber(pb.flicker)}`);
    if (pb.artStyle !== 'inherit') {
      const pbPaths = BEAM_ART_STYLE_PATHS[pb.artStyle];
      pbParts.push(`sprite = ${luaQuote(pbPaths.core)}`);
      pbParts.push(`glow_sprite = ${luaQuote(pbPaths.glow)}`);
      pbParts.push(`orb_sprite = ${luaQuote(pbPaths.orb)}`);
    }
    if (pb.depth !== 'inherit') {
      pbParts.push(`depth = ${luaDepthExpr(pb.depth)}`);
    }
    lines.push(`${pad}pre_buffer = { ${pbParts.join(', ')} },`);
  }
  lines.push(`${pad}range = ${Math.max(1, Math.round(bCfg.range || 350))},`);
  lines.push(`${pad}stop_on_terrain = ${bCfg.stopOnTerrain ? 'true' : 'false'},`);
  lines.push(`${pad}hits = ${luaQuote(bCfg.hurtMode || 'corridor')},`);
  if (bCfg.hurtMode === 'cone') {
    lines.push(`${pad}width0 = ${formatNumber(bCfg.muzzleWidth)},`);
    lines.push(`${pad}cone_deg = ${formatNumber(Math.min(160, bCfg.coneAngleDeg * 2))},`);
  } else {
    lines.push(`${pad}width = ${bCfg.width},`);
  }
  if (bCfg.hitCooldownFrames > 0) {
    lines.push(`${pad}hit_cooldown = ${Math.round(bCfg.hitCooldownFrames)},`);
  }
  lines.push(`${pad}damage = { ${Math.round(bCfg.damageMin)}, ${Math.round(bCfg.damageMax)} },`);
  if (bPoison > 0) lines.push(`${pad}poison = ${bPoison},`);
  if (bCfg.push) lines.push(`${pad}push = ${bCfg.push},`);
  if (!bCfg.interact && (bCfg.burnPush ?? 0) > 0) {
    lines.push(`${pad}burn_push = ${formatNumber(bCfg.burnPush!)},`);
  }
  lines.push(`${pad}interact = ${luaQuote(bCfg.interact ? 'hit' : 'burn')},`);
  if (bCfg.interact || (bCfg.burnPush ?? 0) > 0 || bCfg.push > 0) {
    lines.push(`${pad}kind = ${luaQuote(bCfg.kind)},`);
  }
  if (bTargetsStr === 'worms') lines.push(`${pad}targets = "worms",`);
  if (bCfg.triggerMines) lines.push(`${pad}trigger_mines = true,`);
  if (bCfg.fire?.enabled) {
    const bf = bCfg.fire;
    lines.push(
      `${pad}fire = { mode = ${luaQuote(bf.mode)}, count = ${Math.max(1, Math.round(bf.count))}, duration = ${Math.max(200, Math.round(bf.durationMs))}, damage = ${Math.max(0, Math.round(bf.damage))}, step = ${Math.max(12, Math.round(bf.step))} },`,
    );
  }
  if (bCfg.impactSparks) lines.push(`${pad}sparks = true,`);
  if (bCfg.hitBranches) lines.push(`${pad}hit_branches = true,`);
  if (bCfg.terrainCut) {
    if (bCutShape === 'circle') {
      if (bCfg.cutRadius > 0) lines.push(`${pad}cut = ${bCfg.cutRadius},`);
    } else {
      lines.push(`${pad}cut_shape = ${luaQuote(bCutShape)},`);
    }
  }
  if (bCfg.electricTaze) {
    lines.push(`${pad}on_before_hit = function(o) if o and o.kind == "worm" and zap then zap.set_message_electric(20, 0, -1) end end,`);
  }
  if (bUsesTazeMine) {
    lines.push(`${pad}taze_mines = true,`);
    lines.push(`${pad}on_taze_mine = function(m, w) taze_mine.taze(m, { owner = w }) end,`);
  }
  if (targetWeapon?.explosionEffect?.enabled) {
    const e = targetWeapon.explosionEffect;
    lines.push(`${pad}impact_radius = ${Math.max(6, Math.round(e.radius))},`);
    lines.push(`${pad}on_impact = function(ex, ey, w)`);
    for (const row of emitExplosionEffectLines({
      e,
      xExpr: 'ex',
      yExpr: 'ey',
      ownerExpr: 'w',
      indent: `${pad}  `,
      usesExplosionSound: false,
      usesElectric: e.damageType === 'electric',
      usesTazeMine: bUsesTazeMine,
      isNativeOverlay: false,
    })) {
      lines.push(row);
    }
    lines.push(`${pad}end,`);
  } else if (bCfg.impactBurst?.enabled) {
    const ib = bCfg.impactBurst;
    const ibRgb = hexToRgb(ib.color?.trim() ? ib.color : bCfg.color);
    lines.push(`${pad}impact_radius = ${Math.max(6, Math.round(ib.radius))},`);
    const ibParts: string[] = [
      'x = ex, y = ey, owner = w',
      `radius = ${Math.max(6, Math.round(ib.radius))}`,
      `r = ${ibRgb.r}, g = ${ibRgb.g}, b = ${ibRgb.b}`,
      'smoke = false',
    ];
    if (ib.style !== 'classic') ibParts.push(`style = ${luaQuote(ib.style)}`);
    if (ib.shape !== 'ring') {
      ibParts.push(`shape = ${luaQuote(ib.shape)}`);
      if (ib.shape !== 'none') {
        if (ib.starPoints !== 5) ibParts.push(`points = ${ib.starPoints}`);
        if (ib.shape === 'spin_star') ibParts.push(`spin = ${formatNumber(ib.spin)}`);
      }
    }
    const ibGlow = burstGlowExpr(ib.centerGlow, ib.shape);
    if (ibGlow) ibParts.push(`glow = ${ibGlow}`);
    if (ib.waExplosion) ibParts.push('wa_explosion = true');
    if (ib.rebufferMode === 'none') {
      ibParts.push('rebuffer = false');
    } else {
      const rbAt = Math.max(2, Math.round(ib.rebufferAt));
      const rbMode = ib.rebufferMode !== 'px' ? `, mode = ${luaQuote(ib.rebufferMode)}` : '';
      ibParts.push(
        `rebuffer = { at = ${rbAt}${rbMode}, noise = 1.6, r = ${ibRgb.r}, g = ${ibRgb.g}, b = ${ibRgb.b}, fade = ${ib.rebufferMode === 'px' ? '-0.85' : '0.65'} }`,
      );
    }
    lines.push(`${pad}on_impact = function(ex, ey, w) fx.burst{ ${ibParts.join(', ')} } end,`);
  }
  lines.push(`${pad}spare_shooter = ${extra.spareShooter ? 'true' : 'false'},`);
  lines.push(`${pad}live_aim = false,`);
  lines.push(`${pad}detached = true,`);
  lines.push(`${indent}},`);
}

function actorFiringBundleLaunches(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
): string[] {
  if (!actorBaseActive(project) || !project.actorBase?.firing?.enabled) return [];
  const fcfg = mergeActorFiringConfig(project.actorBase.firing);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const slot of fcfg.payloads) {
    if (slot.source === 'bundle' && slot.weaponId && slot.weaponId !== project.id) {
      const cls = classifyActorFiringSlot(slot, siblings);
      if (cls.kind === 'missile' && !seen.has(slot.weaponId)) {
        seen.add(slot.weaponId);
        out.push(slot.weaponId);
      }
    }
  }
  return out;
}

function actorFiringBeamFlags(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
) {
  let usesAnyBeam = false;
  let usesElectricBeam = false;
  let usesElectricTazeMine = false;
  let usesBeamExplosion = false;
  let usesBeamBlast = false;
  let usesElectricBeamExplosion = false;
  let usesBeamImpactBurst = false;
  let usesWaExplosion = false;
  if (!actorBaseActive(project) || !project.actorBase?.firing?.enabled) {
    return {
      usesAnyBeam,
      usesElectricBeam,
      usesElectricTazeMine,
      usesBeamExplosion,
      usesBeamBlast,
      usesElectricBeamExplosion,
      usesBeamImpactBurst,
      usesWaExplosion,
    };
  }
  const fcfg = mergeActorFiringConfig(project.actorBase.firing);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  for (const slot of fcfg.payloads) {
    if (slot.source !== 'bundle') continue;
    const cls = classifyActorFiringSlot(slot, siblings);
    if (cls.kind !== 'beam') continue;
    usesAnyBeam = true;
    const target = siblings.find((w) => w.id === slot.weaponId);
    if (!target) continue;
    const bCfg = mergeBeamConfig(target.beam);
    if (bCfg.electricTaze) {
      usesElectricBeam = true;
      if (project.electricTazeMines || target.electricTazeMines) {
        usesElectricTazeMine = true;
      }
    }
    if (target.explosionEffect?.enabled) {
      usesBeamExplosion = true;
      if (target.explosionEffect.mode === 'blast') {
        usesBeamBlast = true;
      }
      if (target.explosionEffect.waExplosion) {
        usesWaExplosion = true;
      }
      if (target.explosionEffect.damageType === 'electric') {
        usesElectricBeamExplosion = true;
      }
    } else if (bCfg.impactBurst?.enabled) {
      usesBeamImpactBurst = true;
      if (bCfg.impactBurst.waExplosion) {
        usesWaExplosion = true;
      }
    }
  }
  return {
    usesAnyBeam,
    usesElectricBeam,
    usesElectricTazeMine,
    usesBeamExplosion,
    usesBeamBlast,
    usesElectricBeamExplosion,
    usesBeamImpactBurst,
    usesWaExplosion,
  };
}

function emitArmageddonInstallBlock(
  lines: string[],
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
) {
  const cfg = mergeArmageddonConfig(project.armageddon);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  lines.push('    arma.install(ctx, {');
  lines.push(`      count = ${cfg.count},`);
  lines.push(`      interval_ms = ${cfg.intervalMs},`);
  lines.push(`      interval_jitter_ms = ${cfg.intervalJitterMs},`);
  if ((cfg.startDelayMs ?? 0) > 0) {
    lines.push(`      start_delay_ms = ${Math.round(cfg.startDelayMs!)},`);
  }
  lines.push(`      spawn_height = ${cfg.spawnHeight},`);
  if ((cfg.marginX ?? 0) > 0) {
    lines.push(`      margin_x = ${Math.round(cfg.marginX!)},`);
  }
  lines.push(`      angle_from = ${cfg.angleFromDeg},`);
  lines.push(`      angle_to = ${cfg.angleToDeg},`);
  lines.push(`      speed = ${cfg.speed},`);
  lines.push(`      speed_variation = ${cfg.speedVariation},`);
  lines.push(`      sound_id = ${cfg.soundId},`);
  lines.push(`      sound_chance_pct = ${cfg.soundChancePct},`);
  lines.push(`      focus_camera = ${cfg.focusCamera ? 'true' : 'false'},`);
  lines.push(`      camera_shake = ${cfg.cameraShake !== false ? 'true' : 'false'},`);
  if (cfg.cameraShake !== false && cfg.cameraShakePx !== undefined && Math.round(cfg.cameraShakePx) !== 14) {
    lines.push(`      camera_shake_px = ${Math.round(cfg.cameraShakePx)},`);
  }
  lines.push(`      stop_on_turn_end = ${cfg.stopOnTurnEnd ? 'true' : 'false'},`);
  lines.push(`      max_concurrent_beams = ${ARMAGEDDON_MAX_CONCURRENT_BEAMS},`);
  lines.push('      payloads = {');
  for (const slot of cfg.payloads) {
    const cls = classifyArmageddonSlot(slot, siblings);
    lines.push('        {');
    lines.push(`          kind = ${luaQuote(cls.kind === 'unsupported' ? 'missile' : cls.kind)},`);
    if (slot.source === 'meteor') {
      lines.push('          weapon = ctx.id,');
    } else if (slot.weaponId) {
      lines.push(`          weapon = ${luaQuote(slot.weaponId)},`);
    } else {
      lines.push('          weapon = ctx.id,');
    }
    lines.push(`          weight = ${Math.max(1, Math.round(slot.weight || 0))},`);
    if (slot.speedScale !== undefined && slot.speedScale !== 1) {
      lines.push(`          speed_scale = ${slot.speedScale},`);
    }
    if (cls.kind === 'missile' && (slot.overridePower !== undefined || slot.overrideFuse !== undefined)) {
      lines.push('          missile = {');
      if (slot.overridePower !== undefined) {
        lines.push(`            explosion = { power = ${Math.round(slot.overridePower)} },`);
      }
      if (slot.overrideFuse !== undefined) {
        lines.push(`            fuse = ${Math.round(slot.overrideFuse)},`);
      }
      lines.push('          },');
    }
    if (
      cls.kind === 'missile' &&
      (slot.overrideClusterCount !== undefined ||
        slot.overrideClusterPower !== undefined ||
        slot.overrideClusterFuse !== undefined)
    ) {
      lines.push('          clusters = {');
      if (slot.overrideClusterCount !== undefined) {
        lines.push(`            count = ${Math.round(slot.overrideClusterCount)},`);
      }
      if (slot.overrideClusterPower !== undefined || slot.overrideClusterFuse !== undefined) {
        lines.push('            bit = {');
        if (slot.overrideClusterPower !== undefined) {
          lines.push(`              explosion = { power = ${Math.round(slot.overrideClusterPower)} },`);
        }
        if (slot.overrideClusterFuse !== undefined) {
          lines.push(`              fuse = ${Math.round(slot.overrideClusterFuse)},`);
        }
        lines.push('            },');
      }
      lines.push('          },');
    }
    if (cls.kind === 'mine') {
      const mr = { ...DEFAULT_ARMAGEDDON_MINE_RULES, ...(slot.mineRules ?? {}) };
      lines.push('          mine = {');
      if (mr.fuse !== undefined) lines.push(`            fuse = ${Math.round(mr.fuse)},`);
      if (mr.arm !== undefined) lines.push(`            arm = ${Math.round(mr.arm)},`);
      if (mr.damage !== undefined) lines.push(`            damage = ${Math.round(mr.damage)},`);
      if (mr.radius !== undefined) lines.push(`            radius = ${Math.round(mr.radius)},`);
      lines.push(`            dud_proof = ${mr.dudProof ? 'true' : 'false'},`);
      lines.push(`            triggered = ${mr.triggered ? 'true' : 'false'},`);
      if (mr.terrainKeepSpeedPct !== undefined) {
        lines.push(`            terrain_keep_speed_pct = ${Math.round(mr.terrainKeepSpeedPct)},`);
      }
      if (mr.gravityPct !== undefined && mr.gravityPct !== 100) {
        lines.push(`            gravity = ${Number((mr.gravityPct / 100).toFixed(3))},`);
      }
      if (mr.windPct !== undefined && mr.windPct !== 100) {
        lines.push(`            wind = ${Number((mr.windPct / 100).toFixed(3))},`);
      }
      lines.push('          },');
    }
    if (cls.kind === 'beam') {
      const br = { ...DEFAULT_ARMAGEDDON_BEAM_RULES, ...(slot.beamRules ?? {}) };
      const targetWeapon = siblings.find((w) => w.id === slot.weaponId);
      const seqMode = br.sequenceMode === 'capped' ? 'capped' : 'ignore';
      const maxSeq = Math.max(1, Math.min(5, Math.round(br.maxSequenceShots ?? 5)));
      const seqIntMs = Math.max(20, Math.round(targetWeapon?.fireSequence?.intervalMs ?? 80));
      const seqSpread = Math.max(0, Number(targetWeapon?.fireSequence?.spreadDeg ?? 0));
      lines.push(`          sequence_mode = ${luaQuote(seqMode)},`);
      lines.push(`          max_sequence = ${maxSeq},`);
      lines.push(`          seq_interval_ms = ${seqIntMs},`);
      if (seqSpread > 0) lines.push(`          seq_spread_deg = ${seqSpread},`);
      lines.push(`          penetration_pct = ${Math.max(0, Math.min(100, Math.round(br.penetrationPct ?? 50)))},`);
      emitDetachedBeamSpecLines(lines, project, targetWeapon, '          ', { spareShooter: false, keyName: 'beam' });
    }
    lines.push('        },');
  }
  lines.push('      },');
  lines.push('    })');
}

/** Emit the `air.install(ctx, { ... })` call for Lua airstrike takeover. */
function emitAirstrikeInstallBlock(
  lines: string[],
  project: WeaponProject,
  air: AirstrikeConfig,
  opts: {
    emitterUsesPlane?: boolean;
    usesPlaneCrashFx?: boolean;
    usesPlaneCrashTaze?: boolean;
    usesTazeMine?: boolean;
  } = {},
): void {
  const soundExpr = (
    role: 'enter' | 'loop' | 'exit' | 'release' | 'boom',
    spec: AirstrikeSoundSpec | undefined,
  ): string | null => {
    const wavPath = airstrikeSoundPath(project, role);
    if (wavPath) return luaQuote(wavPath);
    const id = Math.round(spec?.id ?? 0);
    return id > 0 ? String(id) : null;
  };

  lines.push('    air.install(ctx, {');
  lines.push('      weapon = ctx.id,');
  lines.push(`      mode = ${luaQuote(air.release.mode)},`);
  lines.push(`      direction = ${luaQuote(air.direction)},`);
  lines.push(`      default_dir = ${air.defaultDir < 0 ? -1 : 1},`);
  if (air.zeroVxUsesFacing) lines.push('      zero_vx_uses_facing = true,');
  if (air.stopOnTurnEnd === true) lines.push('      stop_on_turn_end = true,');

  lines.push('      entry = {');
  lines.push(`        mode = ${luaQuote(air.entry.mode)},`);
  if (air.entry.y !== null && air.entry.y !== undefined) {
    lines.push(`        y = ${formatNumber(air.entry.y)},`);
  }
  if (air.entry.mode === 'offmap') {
    lines.push(`        side = ${formatNumber(Math.max(0, air.entry.side))},`);
  }
  if (air.entry.mode === 'payload') {
    lines.push(`        spawn_at = ${luaQuote(air.entry.spawnAt)},`);
  }
  if (air.entry.dropOffsetX !== 0) {
    lines.push(`        drop_offset_x = ${formatNumber(air.entry.dropOffsetX)},`);
  }
  lines.push('      },');

  if (air.entry.mode === 'payload') {
    lines.push('      plane = { enabled = false },');
  } else {
    const customPlanePath = airstrikePlaneSheetPath(project);
    const planeSprite = customPlanePath
      ? luaQuote(customPlanePath)
      : luaQuote(air.plane.stockSprite || 'airjetg');
    lines.push('      plane = {');
    lines.push('        enabled = true,');
    lines.push(`        sprite = ${planeSprite},`);
    lines.push(`        frames = ${Math.max(1, Math.round(air.plane.frames))},`);
    lines.push(`        fps = ${formatNumber(Math.max(0, air.plane.fps))},`);
    if (air.plane.play !== 'loop') lines.push(`        play = ${luaQuote(air.plane.play)},`);
    if (air.plane.scale !== 1) lines.push(`        scale = ${formatNumber(air.plane.scale)},`);
    lines.push(`        facing_flip = ${air.plane.facingFlip ? 'true' : 'false'},`);
    if (air.plane.bankAngleApproach !== 0) {
      lines.push(`        bank_angle_approach = ${formatNumber(air.plane.bankAngleApproach)},`);
    }
    if (air.plane.bankAngleRelease !== 0) {
      lines.push(`        bank_angle_release = ${formatNumber(air.plane.bankAngleRelease)},`);
    }
    if (
      air.plane.bankAngleApproach !== 0 ||
      air.plane.bankAngleRelease !== 0 ||
      air.plane.bankRate !== 0.6
    ) {
      lines.push(`        bank_rate = ${formatNumber(Math.max(0, air.plane.bankRate))},`);
    }
    const sndBoom = soundExpr('boom', air.plane.boomSound);
    const hasCrash = air.plane.collide || air.plane.crashOnTerrain;
    if (air.plane.collide) {
      lines.push('        collide = true,');
      if (air.plane.asObject) lines.push('        as_object = true,');
      if (air.plane.hp > 0) lines.push(`        hp = ${Math.round(air.plane.hp)},`);
      lines.push(`        dead_damage = ${Math.round(Math.max(0, air.plane.deadDamage))},`);
    }
    if (air.plane.crashOnTerrain) {
      lines.push('        crash_on_terrain = true,');
    }
    if (hasCrash) {
      lines.push(`        crash_on_water = ${air.plane.crashOnWater ? 'true' : 'false'},`);
      if (air.plane.boomMode === 'custom') {
        lines.push('        boom_mode = "custom",');
        lines.push(`        boom_damage = ${Math.round(Math.max(0, air.plane.boomDamage))},`);
        lines.push(`        boom_radius = ${Math.round(Math.max(1, air.plane.boomRadius))},`);
        lines.push(`        boom_push_pct = ${Math.round(Math.max(0, air.plane.boomPushPct))},`);
        lines.push(
          `        boom_crater_radius = ${Math.round(Math.max(0, Math.min(200, air.plane.boomCraterRadius)))},`,
        );
        if (air.plane.boomHitKind !== 'blast') {
          lines.push(`        boom_hit_kind = ${luaQuote(air.plane.boomHitKind)},`);
        }
        lines.push(`        boom_visual = ${luaQuote(air.plane.boomVisual)},`);
        if (air.plane.boomVisual === 'native' || air.plane.boomVisual === 'both') {
          lines.push(`        boom_kind = ${Math.round(air.plane.boomKind)},`);
          if (air.plane.boomBelow) lines.push('        boom_below = true,');
        }
      } else {
        lines.push(`        boom_damage = ${Math.round(Math.max(0, air.plane.boomDamage))},`);
        lines.push(`        boom_kind = ${Math.round(air.plane.boomKind)},`);
        if (air.plane.boomBelow) lines.push('        boom_below = true,');
      }
      if (air.plane.boomFires > 0) {
        lines.push(`        boom_fires = ${Math.round(air.plane.boomFires)},`);
      }
      if (sndBoom) lines.push(`        boom_sound = ${sndBoom},`);
    }
    lines.push(`        exit_margin = ${formatNumber(Math.max(0, air.plane.exitMargin))},`);
    lines.push(`        timeout_frames = ${Math.max(1, Math.round(air.plane.timeoutFrames))},`);
    if (air.plane.fadeOutFrames > 0) {
      lines.push(`        fade_out_frames = ${Math.round(air.plane.fadeOutFrames)},`);
    }
    const sndEnter = soundExpr('enter', air.plane.soundEnter);
    if (sndEnter) lines.push(`        sound_enter = ${sndEnter},`);
    const sndLoop = soundExpr('loop', air.plane.soundLoop);
    if (sndLoop) {
      lines.push(`        sound_loop = ${sndLoop},`);
      lines.push(`        sound_loop_ticks = ${Math.max(0, Math.round(air.plane.soundLoopTicks))},`);
    }
    const sndExit = soundExpr('exit', air.plane.soundExit);
    if (sndExit) lines.push(`        sound_exit = ${sndExit},`);

    if (air.plane.parts.length > 0) {
      lines.push('        parts = {');
      air.plane.parts.forEach((part, idx) => {
        const partPath = airstrikePartSheetPath(project, part, idx);
        const partSprite = partPath
          ? luaQuote(partPath)
          : luaQuote(part.stockSprite || 'airjetg');
        lines.push('          {');
        lines.push(`            name = ${luaQuote(part.label || `part_${idx + 1}`)},`);
        lines.push(`            sprite = ${partSprite},`);
        lines.push(`            ox = ${formatNumber(part.ox)}, oy = ${formatNumber(part.oy)},`);
        lines.push(`            frames = ${Math.max(1, Math.round(part.frames))},`);
        lines.push(`            fps = ${formatNumber(Math.max(0, part.fps))},`);
        if (part.play !== 'loop') lines.push(`            play = ${luaQuote(part.play)},`);
        if (part.scale !== 1) lines.push(`            scale = ${formatNumber(part.scale)},`);
        if (part.depthOffset !== -1) {
          lines.push(`            depth_offset = ${Math.round(part.depthOffset)},`);
        }
        if (part.bankScale !== 1) {
          lines.push(`            bank_scale = ${formatNumber(part.bankScale)},`);
        }
        if (part.angleOffset !== 0) {
          lines.push(`            angle_offset = ${formatNumber(part.angleOffset)},`);
        }
        if (part.facingFlip) lines.push('            facing_flip = true,');
        if (part.aimSync) lines.push('            aim_sync = true,');
        if (part.trackGun) lines.push('            track_gun = true,');
        if (part.firingFrames) lines.push('            firing_frames = true,');
        lines.push('          },');
      });
      lines.push('        },');
    }
    lines.push('      },');

    lines.push('      speed = {');
    lines.push(`        cruise = ${formatNumber(Math.max(0, air.speed.cruise))},`);
    if (air.speed.release !== null && air.speed.release !== undefined) {
      lines.push(`        release = ${formatNumber(Math.max(0, air.speed.release))},`);
    }
    if (air.speed.min !== 0) lines.push(`        min = ${formatNumber(Math.max(0, air.speed.min))},`);
    if (air.speed.exit !== null && air.speed.exit !== undefined) {
      lines.push(`        exit = ${formatNumber(Math.max(0, air.speed.exit))},`);
    }
    if (air.speed.decel > 0) lines.push(`        decel = ${formatNumber(air.speed.decel)},`);
    if (air.speed.damping !== 1) lines.push(`        damping = ${formatNumber(air.speed.damping)},`);
    if (air.speed.releaseDamping !== 1) {
      lines.push(`        release_damping = ${formatNumber(air.speed.releaseDamping)},`);
    }
    if (air.speed.accel > 0) lines.push(`        accel = ${formatNumber(air.speed.accel)},`);
    if (air.speed.growth !== 1) lines.push(`        growth = ${formatNumber(air.speed.growth)},`);
    if (air.speed.recoverMode !== 'ramp') {
      lines.push(`        recover_mode = ${luaQuote(air.speed.recoverMode)},`);
    }
    if (air.speed.recoverDelay > 0) {
      lines.push(`        recover_delay = ${Math.round(air.speed.recoverDelay)},`);
    }
    if (air.speed.recoverMin !== 0.15) {
      lines.push(`        recover_min = ${formatNumber(Math.max(0, air.speed.recoverMin))},`);
    }
    if (air.speed.slowDistance > 0) {
      lines.push(`        slow_distance = ${formatNumber(air.speed.slowDistance)},`);
    }
    if (air.speed.engageRange > 0) {
      lines.push(`        engage_range = ${formatNumber(air.speed.engageRange)},`);
    }
    if (air.speed.altitudeMode !== 'level') {
      lines.push(`        altitude_mode = ${luaQuote(air.speed.altitudeMode)},`);
      lines.push(`        dive_vy = ${formatNumber(air.speed.diveVy)},`);
    }
    lines.push('      },');
  }

  lines.push('      release = {');
  lines.push(`        mode = ${luaQuote(air.release.mode)},`);
  lines.push(`        pattern = ${luaQuote(air.release.pattern)},`);
  lines.push(`        count = ${Math.max(0, Math.round(air.release.count))},`);
  lines.push(`        cadence_unit = ${luaQuote(air.release.cadenceUnit)},`);
  lines.push(`        spacing = ${formatNumber(Math.max(0, air.release.spacing))},`);
  lines.push(`        frames_between = ${Math.max(0, Math.round(air.release.framesBetween))},`);
  if (air.release.minFrames > 0) {
    lines.push(`        min_frames = ${Math.round(air.release.minFrames)},`);
  }
  if (air.release.pattern === 'burst' || air.release.pattern === 'ripple') {
    lines.push(`        burst_size = ${Math.max(1, Math.round(air.release.burstSize))},`);
  }
  if (air.release.perTick !== 1) {
    lines.push(`        per_tick = ${Math.max(1, Math.round(air.release.perTick))},`);
  }
  if (air.release.pattern === 'carpet' || air.release.pattern === 'random_window') {
    lines.push(`        window = ${formatNumber(Math.max(0, air.release.window))},`);
  }
  if (air.release.pattern === 'offsets') {
    lines.push(
      `        offsets = { ${air.release.offsets.map((n) => formatNumber(n)).join(', ')} },`,
    );
  }
  if (air.release.windup > 0) {
    lines.push(`        windup = ${Math.round(air.release.windup)},`);
  }
  lines.push(`        lead = ${air.release.lead ? 'true' : 'false'},`);
  if (air.release.leadMaxBack > 0) {
    lines.push(`        lead_max_back = ${formatNumber(air.release.leadMaxBack)},`);
  }
  if (air.release.leadInertiaY !== 0) {
    lines.push(`        lead_inertia_y = ${formatNumber(air.release.leadInertiaY)},`);
  }
  if (air.release.jitterX > 0) lines.push(`        jitter_x = ${formatNumber(air.release.jitterX)},`);
  if (air.release.jitterY > 0) lines.push(`        jitter_y = ${formatNumber(air.release.jitterY)},`);
  if (air.release.jitterVx > 0) {
    lines.push(`        jitter_vx = ${formatNumber(air.release.jitterVx)},`);
  }
  if (air.release.jitterVy > 0) {
    lines.push(`        jitter_vy = ${formatNumber(air.release.jitterVy)},`);
  }
  const sndRelease = soundExpr('release', air.release.sound);
  if (sndRelease) lines.push(`        sound = ${sndRelease},`);
  if (air.release.soundCooldown > 0) {
    lines.push(`        sound_cooldown = ${Math.round(air.release.soundCooldown)},`);
  }
  lines.push('      },');

  if (air.release.mode === 'strafe') {
    const s = air.strafe;
    lines.push('      strafe = {');
    lines.push(`        muzzle_x = ${formatNumber(s.muzzleX)}, muzzle_y = ${formatNumber(s.muzzleY)},`);
    if (s.muzzleLength !== 0) {
      lines.push(`        muzzle_length = ${formatNumber(s.muzzleLength)},`);
    }
    lines.push(`        aim_mode = ${luaQuote(s.aimMode)},`);
    lines.push(`        aim_turn = ${formatNumber(s.aimTurn)},`);
    if (s.aimMode === 'fixed') {
      lines.push(`        fixed_angle_deg = ${formatNumber(s.fixedAngleDeg)},`);
    }
    if (s.targetSeek) {
      lines.push('        target_seek = true,');
      lines.push(
        `        target_box = { rx = ${formatNumber(Math.max(1, s.targetBoxRx))}, up = ${formatNumber(Math.max(1, s.targetBoxUp))}, down = ${formatNumber(Math.max(1, s.targetBoxDown))} },`,
      );
    }
    lines.push(`        bullet_speed = ${formatNumber(Math.max(0.1, s.bulletSpeed))},`);
    lines.push(`        steer_frames = ${Math.max(0, Math.round(s.steerFrames))},`);
    lines.push(`        max_fuse_ms = ${Math.max(0, Math.round(s.maxFuseMs))},`);
    lines.push(`        exit_margin_frames = ${Math.max(0, Math.round(s.exitMarginFrames))},`);
    const strafeArt = airstrikeStrafeSheetPath(project);
    if (strafeArt) {
      lines.push(`        art_sheet = ${luaQuote(strafeArt)},`);
      lines.push(`        art_half = ${formatNumber(Math.max(1, s.artHalf))},`);
      lines.push(`        art_frames = ${Math.max(1, Math.round(s.artFrames))},`);
    }
    if (s.trailEnabled) {
      const { r, g, b } = hexToRgb(s.trailColor || '#ffaa44');
      lines.push('        trail = {');
      lines.push('          lib = trail,');
      lines.push(
        `          max = ${Math.max(2, Math.round(s.trailMax))}, every = ${Math.max(1, Math.round(s.trailEvery))},`,
      );
      lines.push(
        `          core_w = ${formatNumber(Math.max(0, s.trailCoreWidth))}, glow_w = ${formatNumber(Math.max(0, s.trailGlowWidth))},`,
      );
      lines.push(`          r = ${r}, g = ${g}, b = ${b},`);
      lines.push('        },');
    }
    const casingArt = airstrikeCasingSheetPath(project);
    if (casingArt) {
      lines.push('        casing = {');
      lines.push(`          sheet = ${luaQuote(casingArt)},`);
      lines.push(
        `          frames = ${Math.max(1, Math.round(s.casingFrames))}, half = ${formatNumber(Math.max(1, s.casingHalf))},`,
      );
      lines.push(`          life = ${Math.max(1, Math.round(s.casingLife))},`);
      lines.push(
        `          speed_min = ${Math.round(Math.max(0, s.casingSpeedMin))}, speed_max = ${Math.round(Math.max(0, s.casingSpeedMax))},`,
      );
      lines.push(`          jitter_deg = ${formatNumber(Math.max(0, s.casingJitterDeg))},`);
      lines.push('        },');
    }
    lines.push('      },');
  }

  const p = air.payload;
  lines.push('      payload = {');
  lines.push(`        kind = ${luaQuote(p.kind)},`);
  if (p.kind === 'missile') {
    lines.push('        weapon = ctx.id,');
    lines.push(`        gravity_pct = ${Number(project.body.gravity_pct ?? 100)},`);
  }
  lines.push(`        inherit_vx = ${formatNumber(p.inheritVx)},`);
  lines.push(`        vx = ${formatNumber(p.vx)}, vy = ${formatNumber(p.vy)},`);
  if (p.spreadVx > 0) lines.push(`        spread_vx = ${formatNumber(p.spreadVx)},`);
  if (p.spreadVy > 0) lines.push(`        spread_vy = ${formatNumber(p.spreadVy)},`);
  if (p.kind === 'mine') {
    lines.push(
      `        mine = { fuse = ${Math.max(0, Math.round(p.mine.fuse))}, arm = ${Math.max(0, Math.round(p.mine.arm))}, damage = ${Math.max(0, Math.round(p.mine.damage))}, radius = ${Math.max(1, Math.round(p.mine.radius))}, dud_proof = ${p.mine.dudProof ? 'true' : 'false'} },`,
    );
  } else if (p.kind === 'crate') {
    const crateFields = [
      `kind = ${luaQuote(p.crate.kind)}`,
      `health = ${Math.max(1, Math.round(p.crate.health))}`,
      `drop = ${luaQuote(p.crate.drop)}`,
    ];
    if (p.crate.kind !== 'health' && p.crate.contents.trim()) {
      crateFields.push(`contents = ${luaQuote(p.crate.contents.trim())}`);
      crateFields.push(`amount = ${Math.max(1, Math.round(p.crate.amount))}`);
    }
    lines.push(`        crate = { ${crateFields.join(', ')} },`);
  } else if (p.kind === 'fire') {
    lines.push(
      `        fire = { count = ${Math.max(1, Math.round(p.fire.count))}, duration = ${Math.max(1, Math.round(p.fire.duration))}, up_power = ${Math.max(0, Math.round(p.fire.upPower))}, damage = ${Math.max(0, Math.round(p.fire.damage))} },`,
    );
  } else if (p.kind === 'bullet') {
    const bulletFields = [`weapon = ${luaQuote(p.bullet.weapon || 'stock.handgun')}`];
    if (p.bullet.damage !== null && p.bullet.damage !== undefined) {
      bulletFields.push(`damage = ${Math.max(0, Math.round(p.bullet.damage))}`);
    }
    if (p.bullet.pushPct !== null && p.bullet.pushPct !== undefined) {
      bulletFields.push(`push_pct = ${Math.max(0, Math.round(p.bullet.pushPct))}`);
    }
    lines.push(`        bullet = { ${bulletFields.join(', ')} },`);
  }
  lines.push('      },');
  const airMainHoming =
    p.kind === 'missile' &&
    project.action === 'homing' &&
    project.body.homing !== 'off';
  const airClusterAction =
    project.body.clustlet.bit_action ??
    (project.body.clustlet.homing !== 'off'
      ? 'homing'
      : project.body.clustlet.contact === 'bounce'
        ? 'bounce'
        : 'none');
  const airBitHoming =
    p.kind === 'missile' &&
    project.burst === 'clusters' &&
    airClusterAction === 'homing';
  if (airMainHoming || airBitHoming) {
    // `wa.weapons.launch` hardcodes native homing's target to the drop point in
    // the sky; steer in Lua toward the saved click coordinates (tx, ty) instead.
    lines.push('      homing = {');
    if (airMainHoming) {
      const mKind = project.body.homing !== 'off' ? project.body.homing : 'lock';
      lines.push(
        `        main = { kind = ${luaQuote(mKind)}, arm = ${Math.max(0, Math.round(project.body.homing_arm_ms ?? 1000))}, time = ${Math.max(0, Math.round(project.body.homing_time_ms ?? 8000))}, speed = 13, turn = 0.5 },`,
      );
    }
    if (airBitHoming) {
      const c = project.body.clustlet;
      const bKind = c.homing !== 'off' ? c.homing : 'lock';
      lines.push(
        `        bit = { kind = ${luaQuote(bKind)}, arm = ${Math.max(0, Math.round(c.homing_arm_ms ?? 1000))}, time = ${Math.max(0, Math.round(c.homing_time_ms ?? 8000))}, speed = 13, turn = 0.5 },`,
      );
    }
    lines.push('      },');
  }
  if (opts.emitterUsesPlane || opts.usesPlaneCrashFx || opts.usesPlaneCrashTaze) {
    lines.push('      effects = {');
    if (opts.emitterUsesPlane) {
      lines.push('        on_start = function(s)');
      lines.push('          emitter_start_plane(s)');
      lines.push('        end,');
    }
    if (opts.usesPlaneCrashFx || opts.usesPlaneCrashTaze) {
      lines.push('        on_plane_boom = function(s)');
      if (opts.usesPlaneCrashTaze) {
        lines.push('          zap.set_message_electric(20, 0, -4, true, 2)');
        if (opts.usesTazeMine) {
          const mineR2 = Math.pow(Math.max(20, Math.round(air.plane.boomRadius || 60)), 2);
          lines.push(
            `          if wa.mines and wa.mines.all then local r2 = ${mineR2}; for _, m in ipairs(wa.mines.all()) do if (m.x - s.x)^2 + (m.y - s.y)^2 <= r2 then taze_mine.taze(m, { owner = s.owner }) end end end`,
          );
        }
      }
      if (opts.usesPlaneCrashFx) {
        const rgb = hexToRgb(air.plane.boomFxBurst?.color || '#ff7a2f');
        const radius = Math.max(8, Math.round(air.plane.boomFxBurst?.radius ?? 64));
        const smoke = air.plane.boomFxBurst?.smoke !== false;
        lines.push('          fx.burst({');
        lines.push('            x = s.x, y = s.y, owner = s.owner,');
        lines.push(`            radius = ${radius},`);
        lines.push(`            r = ${rgb.r}, g = ${rgb.g}, b = ${rgb.b},`);
        if (smoke) {
          lines.push(`            smoke = { count = 7, kinds = 2, r = ${rgb.r}, g = ${rgb.g}, b = ${rgb.b} },`);
        } else {
          lines.push('            smoke = false,');
        }
        if (air.plane.boomFxBurst?.waExplosion) {
          lines.push('            wa_explosion = true,');
        }
        lines.push('          })');
      }
      lines.push('        end,');
    }
    lines.push('      },');
  }
  lines.push('    })');
}

/** Where an uploaded pack-art sheet is written in the exported bundle, or null
 *  when that slot has no upload. Worked out from the current weapon id on every
 *  export, so a rename cannot leave a stale `sprites/<old id>/...` path. */
export function packArtPath(project: WeaponProject, slot: PackArtSlot): string | null {
  const asset = project.packArt?.[slot];
  // The generator, mod.toml and the exporter must agree: no file, no path, so a
  // declaration can never point at an image the archive does not contain.
  if (!asset?.file || !packArtSlotApplies(project, slot)) return null;
  const fileName = asset.file.name || asset.fileName || '';
  if (!fileName) return null;
  // The engine slices by file type: PNG strips are sliced by `frames`, GIFs
  // carry their own timing, so keep the real extension.
  const extension = fileName.toLowerCase().endsWith('.gif') ? 'gif' : 'png';
  return `sprites/${sanitizeModFolder(project.id)}/${PACK_ART_STEM[slot]}.${extension}`;
}

/** Bundle path of the primary WFWS flight sheet. */
export function missileFlightSheetPath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/missile.png`;
}

/**
 * Bundle path of one role's mid-flight swapped sheet. The primary keeps the
 * historic `flight_swap.png` so bundles and the test pack do not churn; every
 * other window gets `<role>_swap.png` so two swaps never share one file.
 */
export function flightSwapSheetPath(project: WeaponProject, role: FlightSwapRole): string {
  const stem = role === 'main' ? 'flight' : role;
  return `sprites/${sanitizeModFolder(project.id)}/${stem}_swap.png`;
}

/**
 * The `MINE` launch table inside the claim's `install`. For `drop` mines, timers,
 * detection radius, and blast power are diffed against the record so untouched
 * fields fall back to the record itself; for `power`/`hitscan` launchers, they
 * diff against WA's stock mine defaults so any non-default override reaches
 * `wa.mines.spawn`.
 */
function buildMineRows(
  project: WeaponProject,
  cfg: MineLaunchConfig,
  silencesMainBlast = false,
): { launch: string[]; header: string[] } {
  const isDropMine = project.fireType === 'drop';
  const recArm = isDropMine ? Math.round(Number(project.body.arm_delay_ms ?? DEFAULT_ARM_MS)) : DEFAULT_ARM_MS;
  const recFuse = isDropMine ? Math.round(Number(project.body.trigger_delay_ms ?? DEFAULT_FUSE_MS)) : DEFAULT_FUSE_MS;
  const recProximity = isDropMine ? Math.round(Number(project.body.proximity ?? DEFAULT_PROXIMITY)) : DEFAULT_PROXIMITY;
  const recDamage = isDropMine ? Math.round(Number(project.body.damage ?? DEFAULT_DAMAGE)) : DEFAULT_DAMAGE;
  const header: string[] = [`      speed = ${formatNumber(cfg.speed)},`];
  if (cfg.scaleByPower) header.push('      scale_by_power = true,');
  if (cfg.standoff > 0) {
    header.push(`      standoff = ${formatNumber(cfg.standoff)},`);
  }
  if (cfg.offsetX !== 0 || cfg.offsetY !== 0) {
    header.push(`      offset = { x = ${formatNumber(cfg.offsetX)}, y = ${formatNumber(cfg.offsetY)} },`);
  }
  const launch: string[] = [];
  if (cfg.fuseStart === 'trigger') {
    launch.push('triggered = true');
    if (cfg.fuseMs !== recFuse) launch.push(`fuse = ${cfg.fuseMs}`);
  } else if (cfg.fuseStart === 'land') {
    launch.push(`fuse = ${cfg.fuseMs}`);
  }
  if (cfg.armMs !== recArm) launch.push(`arm = ${cfg.armMs}`);
  if (cfg.proximity !== recProximity) launch.push(`radius = ${cfg.proximity}`);
  if (silencesMainBlast) {
    launch.push('damage = 0');
  } else if (cfg.damage !== recDamage) {
    launch.push(`damage = ${cfg.damage}`);
  }
  if (cfg.dudProof) launch.push('dud_proof = true');
  if (cfg.terrainKeepSpeedPct !== 100) {
    launch.push(`terrain_keep_speed_pct = ${cfg.terrainKeepSpeedPct}`);
  }
  return { launch, header };
}

/**
 * Emits `on_mine_spawned(mine, worm, mx, my)` for `firing.mines` so thrown
 * mines attach round emitters, ribbon trails, contact auras, explosion
 * bursts/blasts, and custom explosion WAVs cleanly.
 */
function emitOnMineSpawnedHelper(
  lines: string[],
  opts: {
    forwardDeclared: boolean;
    usesMineEmitter: boolean;
    usesMineTrail: boolean;
    usesMineAura: boolean;
    usesExplosionEffect: boolean;
    explosionSoundPath: string | null;
    explosionSoundPriority: number;
  },
): void {
  const {
    forwardDeclared,
    usesMineEmitter,
    usesMineTrail,
    usesMineAura,
    usesExplosionEffect,
    explosionSoundPath,
    explosionSoundPriority,
  } = opts;
  const needsWatcher = usesMineTrail || usesExplosionEffect || !!explosionSoundPath;
  lines.push(
    forwardDeclared
      ? '    on_mine_spawned = function(mine, worm, mx, my)'
      : '    local function on_mine_spawned(mine, worm, mx, my)',
  );
  if (usesMineEmitter) {
    lines.push('      local mspec = emitter_for(mx, my, worm, function()');
    lines.push('        if not mine.alive then return nil end');
    lines.push('        return mine.x, mine.y, mine.vx, mine.vy');
    lines.push('      end)');
    lines.push('      fx.emitter(mspec)');
  }
  if (usesMineAura) {
    lines.push('      if AURA then AURA.attach_mine(mx, my, worm) end');
  }
  if (needsWatcher) {
    lines.push('      local lx, ly = mx, my');
    if (usesMineTrail) {
      lines.push('      local tkey = "mine_trail:" .. tostring(mine.id or (wa.world.frame() or 0))');
      lines.push('      trail.add(tkey, worm, TRAIL)');
    }
    lines.push('      wa.actors.spawn{');
    lines.push('        sprite = false, visible = false, x = mx, y = my, gravity = 0, persist = true, drown = false, owner = worm or "none",');
    lines.push('        on = function(a)');
    lines.push('          if mine.alive then');
    lines.push('            lx, ly = mine.x or lx, mine.y or ly');
    if (usesMineTrail) {
      lines.push('            trail.sample(tkey, lx, ly, mine.vx or 0, mine.vy or 0)');
    }
    lines.push('            return');
    lines.push('          end');
    if (usesMineTrail) {
      lines.push('          trail.drop(tkey)');
    }
    if (usesExplosionEffect || explosionSoundPath) {
      lines.push('          local wy = wa.world and wa.world.water and wa.world.water()');
      lines.push('          if not wy or ly < wy then');
      if (explosionSoundPath) {
        lines.push(`            if worm then wa.sound.play(worm, ${luaQuote(explosionSoundPath)}, ${explosionSoundPriority}) end`);
      }
      if (usesExplosionEffect) {
        lines.push('            trigger_explosion_fx(lx, ly, worm)');
      }
      lines.push('          end');
    }
    lines.push('          a:remove()');
    lines.push('        end,');
    lines.push('      }');
  }
  lines.push('    end');
}

function emitActorBaseConfigTable(
  lines: string[],
  project: WeaponProject,
  cfg: ActorBaseConfig,
  opts: { silencesMainBlast: boolean; bundleWeapons?: WeaponProject[] },
): void {
  const ai = cfg.ai ? mergeActorAiConfig(cfg.ai) : null;
  const art = cfg.art ? mergeActorArtConfig(cfg.art) : null;
  const snd = cfg.sounds ? mergeActorSoundsConfig(cfg.sounds) : null;
  const hasArtStates = !!art && Object.keys(art.states).length > 0;
  const usesArtBlock =
    !!art &&
    (hasArtStates ||
      art.rot !== 'upright' ||
      art.turnRate < 0.999 ||
      art.offsetX !== 0 ||
      art.offsetY !== 0 ||
      art.rotationDeg !== 0);
  const usesSoundsBlock =
    !!snd &&
    (snd.enemyDetect !== undefined ||
      snd.detect !== undefined ||
      snd.chase !== undefined ||
      snd.walk !== undefined ||
      snd.jump !== undefined ||
      snd.hurt !== undefined ||
      snd.die !== undefined);

  lines.push('    local ACTOR = {');
  lines.push('      weapon = ctx.id,');
  lines.push(`      speed = ${formatNumber(cfg.speed)},`);
  if (cfg.scaleByPower) lines.push('      scale_by_power = true,');
  if (cfg.standoff > 0) lines.push(`      standoff = ${formatNumber(cfg.standoff)},`);
  if (cfg.offsetX !== 0 || cfg.offsetY !== 0) {
    lines.push(`      offset = { x = ${formatNumber(cfg.offsetX)}, y = ${formatNumber(cfg.offsetY)} },`);
  }
  if (cfg.spriteMode === 'custom') {
    lines.push(`      sprite = ${luaQuote(actorSpritePath(project))},`);
    if (cfg.spriteFrames > 1) {
      lines.push(`      frames = ${cfg.spriteFrames},`);
      lines.push(`      fps = ${cfg.spriteFps},`);
    }
    if (cfg.spriteFeetY !== undefined) {
      lines.push(`      feet_y = ${Math.round(cfg.spriteFeetY)},`);
      if (cfg.spriteCellH !== undefined && cfg.spriteCellH > 0) {
        lines.push(`      cell_h = ${Math.round(cfg.spriteCellH)},`);
      }
    }
  } else {
    lines.push('      sprite = false,');
  }
  lines.push(`      origin = ${luaQuote(cfg.origin)},`);
  if (cfg.scale !== 1) lines.push(`      scale = ${formatNumber(cfg.scale)},`);
  lines.push(`      loop = ${cfg.loop ? 'true' : 'false'},`);
  if (cfg.teamColorMod) lines.push('      team_tint = true,');
  lines.push(`      physics = ${luaQuote(cfg.physics)},`);
  lines.push(`      gravity = ${formatNumber(cfg.gravity)},`);
  lines.push(`      persist = ${cfg.persist ? 'true' : 'false'},`);
  lines.push(`      drown = ${cfg.drown ? 'true' : 'false'},`);
  lines.push(`      grab = ${cfg.grab === 'none' ? 'false' : cfg.grab === 'object' ? 'true' : luaQuote(cfg.grab)},`);
  if (cfg.magnetic > 0) lines.push(`      magnetic = ${formatNumber(cfg.magnetic)},`);
  if (cfg.bodyShape !== 'none') {
    lines.push('      body = {');
    if (cfg.physics === 'mine') {
      lines.push('        physics = "mine",');
    }
    const shapeVal =
      cfg.bodyShape === 'mask_png' ? luaQuote(actorMaskPath(project)) : luaQuote(cfg.bodyShape);
    lines.push(`        shape = ${shapeVal},`);
    lines.push(`        layer = ${luaQuote(cfg.bodyLayer)},`);
    const hitKeys = (['land', 'worms', 'mines', 'crates', 'objects', 'missiles'] as const).filter(
      (k) => cfg.hits[k] || (k === 'crates' && !!cfg.collectsCrates),
    );
    lines.push(`        hits = { ${hitKeys.map((k) => `${k} = true`).join(', ')} },`);
    if (cfg.hitByAll) {
      lines.push('        hit_by = "all",');
    } else {
      const hitByKeys = (
        [
          'worms',
          'missiles',
          'arrows',
          'mines',
          'actors',
          'bullets',
          'melee',
          'fire',
          'dragon_ball',
          'blasts',
        ] as const
      ).filter((k) => cfg.hitBy[k]);
      lines.push(`        hit_by = { ${hitByKeys.map((k) => `${k} = true`).join(', ')} },`);
    }
    const pushParts = (['worms', 'missiles', 'arrows', 'mines', 'actors'] as const)
      .filter((k) => cfg.pushedBy[k] < 1)
      .map((k) => `${k} = ${formatNumber(cfg.pushedBy[k])}`);
    if (pushParts.length > 0) {
      lines.push(`        pushed_by = { ${pushParts.join(', ')} },`);
    }
    if (cfg.stampMask) {
      lines.push(
        cfg.maskRope
          ? '        mask = { worms = true, land = true, weapons = true, actors = true, rope = true },'
          : '        mask = { worms = true, land = true, weapons = true, actors = true, rope = false },',
      );
    }
    lines.push('      },');
    if (cfg.planterIgnore) lines.push('      planter_ignore = true,');
  }
  lines.push(`      hp = ${cfg.health},`);
  if (cfg.lifetimeTicks > 0) lines.push(`      lifetime_ticks = ${cfg.lifetimeTicks},`);
  if (cfg.explodeOnDeath && !opts.silencesMainBlast) {
    lines.push(`      explode = { damage = ${cfg.deathDamage}, id = 100, native = true },`);
  }
  if (cfg.sleepIdle) lines.push('      sleep_idle = true,');
  if (cfg.stopOnDamage) lines.push('      stop_on_damage = true,');
  if (cfg.collectsCrates) lines.push('      collects_crates = true,');
  if (cfg.includeTouchedStub) {
    lines.push('      on_touched = function(a, tev)');
    lines.push('        -- Extend custom body-contact logic here (tev.other, tev.nx, tev.ny).');
    lines.push('      end,');
  }
  if (cfg.includeContactStub) {
    lines.push('      on_contact = function(a, cev, default_bounce)');
    lines.push('        -- Extend custom movement-collision logic here (cev.other, cev.nx, cev.ny).');
    lines.push('      end,');
  }
  if (ai && ai.mode !== 'none') {
    lines.push('      ai = {');
    lines.push(`        mode = ${luaQuote(ai.mode)},`);
    if (ai.activeOn !== 'always') lines.push(`        active_on = ${luaQuote(ai.activeOn)},`);
    if (ai.mode === 'walk' || ai.mode === 'walk_fly') {
      lines.push(`        walk_every = { min = ${ai.walkEveryMin}, max = ${ai.walkEveryMax} },`);
      lines.push(`        walk_duration = { min = ${ai.walkDurationMin}, max = ${ai.walkDurationMax} },`);
      lines.push(`        walk_speed = ${formatNumber(ai.walkSpeed)},`);
      lines.push(`        step_height = ${ai.stepHeight},`);
      lines.push(`        direction = ${luaQuote(ai.direction)},`);
      if (ai.direction === 'weighted') lines.push(`        right_bias = ${ai.rightBias},`);
      lines.push(`        on_wall = ${luaQuote(ai.onWall)},`);
      lines.push(`        jump_angle_deg = ${formatNumber(ai.jumpAngleDeg)},`);
      lines.push(`        jump_speed = ${formatNumber(ai.jumpSpeed)},`);
      if (ai.edgeJumpSpeed > 0) {
        lines.push(`        edge_jump_angle_deg = ${formatNumber(ai.edgeJumpAngleDeg)},`);
        lines.push(`        edge_jump_speed = ${formatNumber(ai.edgeJumpSpeed)},`);
      }
    }
    if (ai.mode === 'fly' || ai.mode === 'walk_fly') {
      if (ai.mode === 'fly') {
        lines.push(`        move_every = { min = ${ai.moveEveryMin}, max = ${ai.moveEveryMax} },`);
        lines.push(`        move_duration = { min = ${ai.moveDurationMin}, max = ${ai.moveDurationMax} },`);
      }
      lines.push(`        speed_x = ${formatNumber(ai.speedX)},`);
      lines.push(`        speed_y = ${formatNumber(ai.speedY)},`);
      if (ai.mode === 'fly') {
        lines.push(`        dir_x = ${luaQuote(ai.direction)},`);
        if (ai.direction === 'weighted') lines.push(`        right_bias = ${ai.rightBias},`);
        lines.push(`        dir_y = ${luaQuote(ai.dirY)},`);
        if (ai.dirY === 'weighted') lines.push(`        up_bias = ${ai.upBias},`);
      }
      lines.push(`        up_weight = ${formatNumber(ai.upWeight)},`);
      lines.push(`        down_weight = ${formatNumber(ai.downWeight)},`);
      lines.push(`        damping = ${formatNumber(ai.damping)},`);
      if (ai.mode === 'fly') lines.push(`        hover_bob = ${formatNumber(ai.hoverBob)},`);
      lines.push(`        water_clearance = ${ai.waterClearance},`);
    }
    if (ai.detectRadius > 0 || ai.aggroOn === 'damaged') {
      if (ai.detectRadius > 0) {
        lines.push(`        sense_every = ${ai.senseEvery},`);
        lines.push(`        detect_radius = ${ai.detectRadius},`);
        if (ai.los) lines.push('        los = true,');
      }
      lines.push(`        aggro_on = ${luaQuote(ai.aggroOn)},`);
      if (ai.alertTicks > 0) lines.push(`        alert_ticks = ${ai.alertTicks},`);
      if (ai.maxHomeDist > 0) lines.push(`        max_home_dist = ${ai.maxHomeDist},`);
      if (ai.maxChaseDist > 0) lines.push(`        max_chase_dist = ${ai.maxChaseDist},`);
      if (ai.maxChaseTicks > 0) lines.push(`        max_chase_ticks = ${ai.maxChaseTicks},`);
      if (ai.chaseSpeed > 0) lines.push(`        chase_speed = ${formatNumber(ai.chaseSpeed)},`);
      if ((ai.mode === 'fly' || ai.mode === 'walk_fly') && ai.chaseGain > 0) {
        lines.push(`        chase_gain = ${formatNumber(ai.chaseGain)},`);
      }
      if (ai.giveupCooldown > 0) lines.push(`        giveup_cooldown = ${ai.giveupCooldown},`);
      if (ai.rehomeAfterTicks > 0) lines.push(`        rehome_after_ticks = ${ai.rehomeAfterTicks},`);
    }
    if (ai.engageMode !== 'none') {
      lines.push('        engage = {');
      lines.push(`          mode = ${luaQuote(ai.engageMode)},`);
      if (ai.engageMode === 'explode' || ai.engageMode === 'dive') {
        lines.push(`          trigger_radius = ${ai.triggerRadius},`);
      } else if (ai.engageMode === 'orbit') {
        lines.push(`          orbit_radius = ${ai.orbitRadius},`);
        lines.push(`          orbit_speed = ${formatNumber(ai.orbitSpeed)},`);
        lines.push(`          orbit_ticks = ${ai.orbitTicks},`);
        lines.push(`          then_explode = ${ai.thenExplode ? 'true' : 'false'},`);
      } else if (ai.engageMode === 'standoff') {
        lines.push(`          standoff_min = ${ai.standoffMin},`);
        lines.push(`          standoff_max = ${ai.standoffMax},`);
      }
      lines.push('        },');
    }
    lines.push('      },');
  }
  if (usesArtBlock && art) {
    lines.push('      art = {');
    lines.push(`        rot = ${luaQuote(art.rot)},`);
    if (art.turnRate < 0.999) lines.push(`        turn_rate = ${formatNumber(art.turnRate)},`);
    if (art.rot === 'roam') {
      lines.push(`        tilt_up = ${formatNumber(art.tiltUp)},`);
      lines.push(`        tilt_down = ${formatNumber(art.tiltDown)},`);
      lines.push(`        tilt_rest = ${formatNumber(art.tiltRest)},`);
    }
    if (hasArtStates) {
      lines.push('        states = {');
      for (const [k, st] of Object.entries(art.states)) {
        if (!st?.sprite && !st?.file) continue;
        const resolvedSprite = st.file ? actorStateSpritePath(project, k as ActorStateKey) : st.sprite;
        const parts = [`sprite = ${luaQuote(resolvedSprite)}`];
        if (st.frames !== undefined) parts.push(`frames = ${st.frames}`);
        if (st.fps !== undefined) parts.push(`fps = ${st.fps}`);
        if (st.scale !== undefined && st.scale !== 1) parts.push(`scale = ${formatNumber(st.scale)}`);
        if (st.offsetX !== undefined && st.offsetX !== 0) parts.push(`offset_x = ${formatNumber(st.offsetX)}`);
        if (st.offsetY !== undefined && st.offsetY !== 0) parts.push(`offset_y = ${formatNumber(st.offsetY)}`);
        if (st.rotationDeg !== undefined && st.rotationDeg !== 0) parts.push(`rotation_deg = ${formatNumber(st.rotationDeg)}`);
        if (st.feetY !== undefined) {
          parts.push(`feet_y = ${Math.round(st.feetY)}`);
          if (st.cellH !== undefined && st.cellH > 0) parts.push(`cell_h = ${Math.round(st.cellH)}`);
        }
        lines.push(`          ${k} = { ${parts.join(', ')} },`);
      }
      lines.push('        },');
    }
    if (art.offsetX !== 0) lines.push(`        offset_x = ${formatNumber(art.offsetX)},`);
    if (art.offsetY !== 0) lines.push(`        offset_y = ${formatNumber(art.offsetY)},`);
    if (art.rotationDeg !== 0) lines.push(`        rotation_deg = ${formatNumber(art.rotationDeg)},`);
    lines.push('      },');
  }
  if (usesSoundsBlock && snd) {
    const emitSnd = (val: number | string) =>
      typeof val === 'number' ? String(val) : luaQuote(val);
    lines.push('      sounds = {');
    if (snd.enemyDetect !== undefined) lines.push(`        enemy_detect = ${emitSnd(snd.enemyDetect)},`);
    if (snd.detect !== undefined) lines.push(`        detect = ${emitSnd(snd.detect)},`);
    if (snd.chase !== undefined) {
      lines.push(`        chase = ${emitSnd(snd.chase)},`);
      lines.push(`        chase_every = ${snd.chaseEvery},`);
    }
    if (snd.walk !== undefined) {
      lines.push(`        walk = ${emitSnd(snd.walk)},`);
      lines.push(`        walk_every = ${snd.walkEvery},`);
    }
    if (snd.jump !== undefined) lines.push(`        jump = ${emitSnd(snd.jump)},`);
    if (snd.hurt !== undefined) lines.push(`        hurt = ${emitSnd(snd.hurt)},`);
    if (snd.die !== undefined) lines.push(`        die = ${emitSnd(snd.die)},`);
    lines.push('      },');
  }
  if (cfg.head?.enabled) {
    const h = mergeActorHeadConfig(cfg.head);
    const headSprite =
      h.spriteMode === 'stock'
        ? (h.stockSprite ?? '')
        : actorHeadSpritePath(project);
    const headFireSprite = h.fireSpriteFile
      ? actorHeadFireSpritePath(project)
      : (h.fireSprite ?? '');
    lines.push('      head = {');
    lines.push('        enabled = true,');
    if (headSprite) lines.push(`        sprite = ${luaQuote(headSprite)},`);
    lines.push(`        frames = ${h.frames},`);
    lines.push(`        fps = ${h.fps},`);
    lines.push(`        loop = ${h.loop ? 'true' : 'false'},`);
    if (headFireSprite) {
      lines.push(`        fire_sprite = ${luaQuote(headFireSprite)},`);
      lines.push(`        fire_frames = ${h.fireFrames},`);
      lines.push(`        fire_fps = ${h.fireFps},`);
      lines.push(`        fire_loop = ${h.fireLoop ? 'true' : 'false'},`);
    }
    if (h.offsetX !== 0) lines.push(`        offset_x = ${formatNumber(h.offsetX)},`);
    if (h.offsetY !== 0) lines.push(`        offset_y = ${formatNumber(h.offsetY)},`);
    if (!h.mirrorOffsetWithFacing) lines.push('        mirror_offset = false,');
    if (h.pivotRadius !== 0) lines.push(`        pivot_radius = ${formatNumber(h.pivotRadius)},`);
    if (h.scale !== 1) lines.push(`        scale = ${formatNumber(h.scale)},`);
    if (h.rotationDeg !== 0) lines.push(`        rotation_deg = ${formatNumber(h.rotationDeg)},`);
    lines.push(`        flip_with_facing = ${h.flipWithFacing ? 'true' : 'false'},`);
    lines.push(`        layer = ${luaQuote(h.layer)},`);
    lines.push(`        team_tint = ${h.teamColorMod ? 'true' : 'false'},`);
    lines.push(`        aim_mode = ${luaQuote(h.aimMode)},`);
    if (h.restAngleDeg !== 0) lines.push(`        rest_angle_deg = ${formatNumber(h.restAngleDeg)},`);
    lines.push(`        turn_rate = ${formatNumber(h.turnRate)},`);
    lines.push(`        clamp_up_deg = ${formatNumber(h.clampUpDeg)},`);
    lines.push(`        clamp_down_deg = ${formatNumber(h.clampDownDeg)},`);
    lines.push(`        muzzle_length = ${formatNumber(h.muzzleLength)},`);
    lines.push('      },');
  }
  if (cfg.firing?.enabled) {
    const f = mergeActorFiringConfig(cfg.firing);
    const siblings = (opts.bundleWeapons ?? []).filter((w) => w.id !== project.id);
    const emitSnd = (val: number | string) =>
      typeof val === 'number' ? String(val) : luaQuote(val);
    lines.push('      firing = {');
    lines.push('        enabled = true,');
    lines.push(`        active_on = ${luaQuote(f.activeOn)},`);
    lines.push(`        slot_selection = ${luaQuote(f.slotSelection)},`);
    lines.push(`        aim_mode = ${luaQuote(f.aimMode)},`);
    lines.push(`        arc_pref = ${luaQuote(f.arcPref)},`);
    lines.push(`        check_terrain_arc = ${f.checkTerrainArc ? 'true' : 'false'},`);
    if (f.leadFactor > 0) lines.push(`        lead_factor = ${formatNumber(f.leadFactor)},`);
    lines.push(`        min_range = ${f.minRange},`);
    lines.push(`        max_range = ${f.maxRange},`);
    lines.push(`        sense_every = ${f.senseEvery},`);
    lines.push(`        los = ${f.los ? 'true' : 'false'},`);
    lines.push(`        aggro_on = ${luaQuote(f.aggroOn)},`);
    if (f.friendlyFire) lines.push('        friendly_fire = true,');
    lines.push(`        target_priority = ${luaQuote(f.targetPriority)},`);
    if ((f.detectDelayMs ?? 0) > 0) lines.push(`        detect_delay_ms = ${Math.round(f.detectDelayMs)},`);
    lines.push(`        windup_ticks = ${f.windupTicks},`);
    lines.push(`        burst_count = ${f.burstCount},`);
    lines.push(`        burst_interval_ms = ${f.burstIntervalMs},`);
    if (f.pellets > 1) lines.push(`        pellets = ${f.pellets},`);
    if (f.spreadDeg > 0) lines.push(`        spread_deg = ${formatNumber(f.spreadDeg)},`);
    lines.push(`        reaim_each_shot = ${f.reaimEachShot ? 'true' : 'false'},`);
    lines.push(`        cooldown_ticks = ${f.cooldownTicks},`);
    lines.push(`        ammo_per_turn = ${f.ammoPerTurn},`);
    lines.push(`        max_volleys = ${f.maxVolleys},`);
    if (f.dieWhenEmpty) lines.push('        die_when_empty = true,');
    lines.push(`        move_while_firing = ${luaQuote(f.moveWhileFiring)},`);
    lines.push(`        require_grounded = ${f.requireGrounded ? 'true' : 'false'},`);
    if (f.muzzleOffsetX !== 0) lines.push(`        muzzle_offset_x = ${formatNumber(f.muzzleOffsetX)},`);
    if (f.muzzleOffsetY !== 0) lines.push(`        muzzle_offset_y = ${formatNumber(f.muzzleOffsetY)},`);
    if (f.chargeSound !== undefined) lines.push(`        charge_sound = ${emitSnd(f.chargeSound)},`);
    if (f.fireSound !== undefined) lines.push(`        fire_sound = ${emitSnd(f.fireSound)},`);
    if (f.emptySound !== undefined) lines.push(`        empty_sound = ${emitSnd(f.emptySound)},`);
    lines.push('        payloads = {');
    for (const slot of f.payloads as ActorFiringPayloadSlot[]) {
      const cls = classifyActorFiringSlot(slot, siblings);
      const kind = cls.kind === 'unsupported' ? 'missile' : cls.kind;
      lines.push('          {');
      lines.push(`            kind = ${luaQuote(kind)},`);
      lines.push(`            source = ${luaQuote(slot.source)},`);
      if (slot.source === 'bundle' || slot.source === 'stock') {
        lines.push(`            weapon = ${luaQuote(slot.weaponId)},`);
      }
      lines.push(`            weight = ${Math.max(1, Math.round(slot.weight || 0))},`);
      lines.push(`            min_speed = ${formatNumber(slot.minSpeed)},`);
      lines.push(`            max_speed = ${formatNumber(slot.maxSpeed)},`);
      lines.push(`            wind_factor = ${formatNumber(slot.windFactor)},`);
      lines.push(`            gravity_factor = ${formatNumber(slot.gravityFactor)},`);
      if (slot.autoFuse) {
        lines.push('            auto_fuse = true,');
        lines.push(`            fuse_pad_ms = ${Math.round(slot.fusePadMs)},`);
      }
      if (slot.overrideFuse !== undefined) lines.push(`            override_fuse = ${Math.round(slot.overrideFuse)},`);
      if (slot.overridePower !== undefined) lines.push(`            override_power = ${Math.round(slot.overridePower)},`);
      if (kind === 'mine' && slot.mineRules) {
        const mr = { ...DEFAULT_ARMAGEDDON_MINE_RULES, ...slot.mineRules };
        lines.push('            mine_rules = {');
        if (mr.fuse !== undefined) lines.push(`              fuse = ${Math.round(mr.fuse)},`);
        if (mr.arm !== undefined) lines.push(`              arm = ${Math.round(mr.arm)},`);
        if (mr.damage !== undefined) lines.push(`              damage = ${Math.round(mr.damage)},`);
        if (mr.radius !== undefined) lines.push(`              radius = ${Math.round(mr.radius)},`);
        lines.push(`              dud_proof = ${mr.dudProof ? 'true' : 'false'},`);
        lines.push(`              triggered = ${mr.triggered ? 'true' : 'false'},`);
        if (mr.terrainKeepSpeedPct !== undefined) {
          lines.push(`              terrain_keep_speed_pct = ${Math.round(mr.terrainKeepSpeedPct)},`);
        }
        lines.push('            },');
      }
      if (kind === 'flame') {
        lines.push(`            flame_count = ${Math.round(slot.flameCount ?? 3)},`);
        lines.push(`            flame_duration = ${Math.round(slot.flameDuration ?? 2500)},`);
        lines.push(`            flame_damage = ${Math.round(slot.flameDamage ?? 15)},`);
      }
      if (kind === 'beam' && slot.source === 'bundle') {
        const targetWeapon = siblings.find((w) => w.id === slot.weaponId);
        emitDetachedBeamSpecLines(lines, project, targetWeapon, '            ', { spareShooter: true, keyName: 'beam_spec' });
      }
      lines.push('          },');
    }
    lines.push('        },');
    lines.push('      },');
  }
  lines.push('    }');
}

function emitActorBaseHooks(
  lines: string[],
  _project: WeaponProject,
  cfg: ActorBaseConfig,
  opts: {
    usesActorEmitter: boolean;
    usesActorTrail: boolean;
    usesActorAura: boolean;
    usesExplosionEffect: boolean;
    explosionSoundPath: string | null;
    explosionSoundPriority: number;
  },
): void {
  const {
    usesActorEmitter,
    usesActorTrail,
    usesActorAura,
    usesExplosionEffect,
    explosionSoundPath,
    explosionSoundPriority,
  } = opts;
  if (cfg.art && actorArtNeedsAssets(cfg.art)) {
    lines.push('    actor.register_assets(ACTOR)');
  }
  if (usesActorTrail || usesActorEmitter || usesActorAura) {
    lines.push('    ACTOR.on_spawn = function(a, s, ev)');
    lines.push('      local worm = ev and ev.worm');
    if (usesActorTrail) {
      lines.push('      local tkey = "actor_trail:" .. tostring(a.id or (wa.world.frame() or 0))');
      lines.push('      if trail.add(tkey, worm or "none", TRAIL) then s.tkey = tkey end');
    }
    if (usesActorEmitter) {
      lines.push('      local aspec = emitter_for(a.x, a.y, worm or "none", function()');
      lines.push('        if a.alive == false then return nil end');
      lines.push('        return a.x, a.y, a.vx, a.vy');
      lines.push('      end)');
      lines.push('      fx.emitter(aspec)');
    }
    if (usesActorAura) {
      lines.push('      if AURA then AURA.attach_actor(a, worm) end');
    }
    lines.push('    end');
  }
  if (usesActorTrail) {
    lines.push('    ACTOR.on_frame = function(a, s)');
    lines.push('      if s.tkey then trail.sample(s.tkey, a.x, a.y, a.vx or 0, a.vy or 0) end');
    lines.push('    end');
  }
  if (usesActorTrail || explosionSoundPath) {
    lines.push('    ACTOR.on_die = function(a, s)');
    if (usesActorTrail) {
      lines.push('      if s.tkey then trail.drop(s.tkey) end');
    }
    if (explosionSoundPath) {
      lines.push(
        `      wa.sound.play(a, ${luaQuote(explosionSoundPath)}, ${explosionSoundPriority})`,
      );
    }
    lines.push('    end');
  }
  if (usesExplosionEffect) {
    lines.push('    ACTOR.on_explode_fx = function(ax, ay, _, owner)');
    lines.push('      trigger_explosion_fx(ax, ay, owner)');
    lines.push('    end');
  }
  lines.push('');
}

/** Bundle path of the primary's swapped sheet. */
export function missileSwapSheetPath(project: WeaponProject): string {
  return flightSwapSheetPath(project, 'main');
}

/** Bundle path of the cluster-bit WFWS flight sheet. */
export function bitFlightSheetPath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/bit_flight.png`;
}

/** Bundle path of one of a roaming animal's two flying sheets. */
export function roamSheetPath(project: WeaponProject, which: 'flight1' | 'flight2'): string {
  return `sprites/${sanitizeModFolder(project.id)}/sheep_${which}.png`;
}

/**
 * The two paths `sheep_sprites` needs, or null. The engine takes exactly two
 * sheets (they are written to the record's `sheep.flight_1` / `sheep.flight_2`
 * and alternated while the animal is steered), so one upload alone emits none.
 */
export function roamSheetPaths(
  project: WeaponProject
): { first: string; second: string } | null {
  const first = project.roamSheets?.flight1?.file;
  const second = project.roamSheets?.flight2?.file;
  if (!first || !second) return null;
  return { first: roamSheetPath(project, 'flight1'), second: roamSheetPath(project, 'flight2') };
}

/**
 * True when the uploaded roaming sheets are what WA draws in the flying state.
 * A builder sheet (`sb.flight`) replaces that state outright: the generator
 * zeroes `sheep.flight_1` / `sheep.flight_2`, so the two WA sheets are neither
 * installed nor referenced and the uploads stay dormant while it is on.
 */
export function roamSheetsOwnFlight(project: WeaponProject): boolean {
  if (roamGrounded(project)) return false;
  if (primaryBuilderOn(project) && project.action === 'roam') return false;
  return !!roamSheetPaths(project);
}

/**
 * The author's explicit "stays on the ground" choice. WA lets a roaming animal
 * take off on Space; a ground-only weapon writes 0 to `sheep.flight_1/2` (the
 * record's own takeoff gate) and drops `roam` from `sb.flight`. The old
 * behaviour could not honour that 0: the builder overwrote it with the 699
 * sentinel on every export, so setting the fields to 0 looked like it did
 * nothing. The flag is editor-only and never written to the record.
 */
export function roamGrounded(project: WeaponProject): boolean {
  return project.action === 'roam' && project.roamConfig?.grounded === true;
}

/**
 * The sprite id the generator writes into a builder-owned roaming record's
 * `sheep.flight_1/2`. WA reads a zero there as "this animal cannot fly" and the
 * Space takeoff does nothing, so a flying builder needs a nonzero value that
 * draws nothing: 699 is not a stock sprite and no pack gets that slot. It is
 * also the marker the builder watches for, since WA moves the flown sprite into
 * the render slot at the takeoff. A grounded animal (`roamConfig.grounded`)
 * writes the real 0 instead and gets no `roam` table, so it never takes off.
 */
export const ROAM_FLY_SENTINEL = 699;

/** WA keeps its own sprites below 800; packs are assigned slots from 800 up. */
const STOCK_SPRITE_LIMIT = 800;

/**
 * A roaming animal's walking pose: the record `missile.sprite`, which WA
 * animates while the animal is on the ground (`sheep.flight_1/2` is the flown
 * art and `m.sprite` is not what draws it). Returns the id, or `0` when the
 * value cannot draw, unset, a bundle path, or a number outside WA's stock
 * range. An imported Project X record holds PX's own sprite numbers (the Super
 * Queen Bee's `34464`, its sheep's `713`); WA masks those to a pack slot that
 * nothing was installed at, so they draw nothing and the builder has to draw
 * the walk itself.
 */
export function roamWalkPoseId(value: unknown): number {
  const resolved = resolveStockSprite(value);
  const id =
    typeof resolved === 'number'
      ? resolved
      : typeof resolved === 'string'
        ? (stockSpriteId(resolved) ?? 0)
        : 0;
  return id > 0 && id < STOCK_SPRITE_LIMIT ? id : 0;
}

/** Bundle path of one behaviour-state sheet. */
export function behaviorStateSheetPath(
  project: WeaponProject,
  key: BehaviorArtKey,
): string {
  return `sprites/${sanitizeModFolder(project.id)}/state_${key}.png`;
}

/** Bundle path of one role's custom brush trail sheet. */
export function flightTrailSheetPath(
  project: WeaponProject,
  role: FlightTrailRoleKey,
): string {
  return `sprites/${sanitizeModFolder(project.id)}/trail_${role}.png`;
}

/** Bundle path of the custom/puff muzzle flash particle sheet. */
export function muzzleFlashSheetPath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/muzzle_flash.png`;
}

/** Bundle path of the Actor Base display sprite sheet. */
export function actorSpritePath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/actor.png`;
}

/** Bundle path of an uploaded Actor Base conditional state sprite sheet. */
export function actorStateSpritePath(project: WeaponProject, stateKey: ActorStateKey): string {
  return `sprites/${sanitizeModFolder(project.id)}/actor_${stateKey}.png`;
}

/** Bundle path of an uploaded Actor Base head/turret idle sprite sheet. */
export function actorHeadSpritePath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/actor_head.png`;
}

/** Bundle path of an uploaded Actor Base head/turret firing sprite sheet. */
export function actorHeadFireSpritePath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/actor_head_fire.png`;
}

/** Pack sprite paths a standalone map actor module must load itself. */
function actorMapPackSprites(project: WeaponProject, cfg: ActorBaseConfig): string[] {
  const paths: string[] = [];
  const add = (path: string | undefined | null) => {
    if (!path) return;
    if (!path.includes('/') && !path.includes('\\') && !path.includes('.')) return;
    if (!paths.includes(path)) paths.push(path);
  };
  if (cfg.spriteMode === 'custom') add(actorSpritePath(project));
  for (const [k, st] of Object.entries(cfg.art?.states ?? {})) {
    if (!st) continue;
    add(st.file ? actorStateSpritePath(project, k as ActorStateKey) : st.sprite);
  }
  if (cfg.head?.enabled) {
    if (cfg.head.spriteMode === 'custom') add(actorHeadSpritePath(project));
    if (cfg.head.fireSpriteFile) add(actorHeadFireSpritePath(project));
    else if (cfg.head.fireSprite) add(cfg.head.fireSprite);
  }
  if (project.contactAura?.enabled && project.contactAura.beam?.enabled) {
    const bPaths = BEAM_ART_STYLE_PATHS[project.contactAura.beam.artStyle];
    add(bPaths.core);
    add(bPaths.glow);
    add(bPaths.orb);
  }
  return paths;
}

function emitContactAuraLines(
  lines: string[],
  opts: {
    contactAuraCfg: ContactAuraConfig;
    usesCustomAuraAttach: boolean;
    builderIdentity: boolean;
    usesElectricAura: boolean;
  },
): void {
  const { contactAuraCfg, usesCustomAuraAttach, builderIdentity, usesElectricAura } = opts;
  lines.push('    -- Contact aura (`wf-lib/wfws_scripts`): damages and shoves nearby targets.');
  lines.push(usesCustomAuraAttach ? '    AURA = scripts.contact_aura{' : '    scripts.contact_aura{');
  lines.push('      weapon = ctx.id,');
  if (usesCustomAuraAttach) {
    lines.push('      mine_only = true,');
  } else {
    lines.push(`      target = ${luaQuote(contactAuraCfg.target)},`);
  }
  lines.push(`      radius = ${formatNumber(contactAuraCfg.radius)},`);
  lines.push(`      damage = ${Math.round(contactAuraCfg.damage)},`);
  lines.push(`      push = ${formatNumber(contactAuraCfg.push)},`);
  if (contactAuraCfg.lift !== DEFAULT_CONTACT_AURA.lift) {
    lines.push(`      lift = ${formatNumber(contactAuraCfg.lift)},`);
  }
  if (contactAuraCfg.interval !== DEFAULT_CONTACT_AURA.interval) {
    lines.push(`      interval = ${Math.round(contactAuraCfg.interval)},`);
  }
  if (contactAuraCfg.hitCooldown !== DEFAULT_CONTACT_AURA.hitCooldown) {
    lines.push(`      hit_cooldown = ${Math.round(contactAuraCfg.hitCooldown)},`);
  }
  if (contactAuraCfg.kind !== DEFAULT_CONTACT_AURA.kind) {
    lines.push(`      kind = ${luaQuote(contactAuraCfg.kind)},`);
  }
  if (!usesCustomAuraAttach && builderIdentity && contactAuraCfg.target !== 'all') {
    lines.push('      role_fn = sb.role,');
  }
  if (!contactAuraCfg.worms) lines.push('      worms = false,');
  if (!contactAuraCfg.mines) lines.push('      mines = false,');
  if (!contactAuraCfg.crates) lines.push('      crates = false,');
  if (!contactAuraCfg.oil) lines.push('      oil = false,');
  if (!contactAuraCfg.actors) lines.push('      actors = false,');
  if (!contactAuraCfg.spareShooter) lines.push('      spare_shooter = false,');
  if (contactAuraCfg.onlyWhenMoving) lines.push('      only_when_moving = true,');
  if (usesElectricAura) {
    lines.push(
      '      on_before_hit = function(o) if o and (o.hp ~= nil or o.kind == "worm") then zap.set_message_electric(20, 0, -4, true, 2) end end,',
    );
  }
  if (contactAuraCfg.explosion?.enabled) {
    const exp = contactAuraCfg.explosion;
    lines.push('      explosion = {');
    lines.push(`        mode = ${luaQuote(exp.mode)},`);
    lines.push(`        at = ${luaQuote(exp.at)},`);
    lines.push(`        damage = ${Math.round(exp.damage)},`);
    if (exp.mode === 'blast') {
      lines.push(`        radius = ${formatNumber(exp.radius)},`);
      lines.push(`        push_pct = ${Math.round(exp.pushPct)},`);
      lines.push(`        terrain_radius = ${Math.round(exp.terrainRadius)},`);
    } else {
      lines.push(`        id = ${Math.round(exp.id)},`);
      lines.push(`        below = ${exp.below ? 'true' : 'false'},`);
    }
    if (exp.skipDirectHit) {
      lines.push('        skip_direct_hit = true,');
    }
    lines.push('      },');
  }
  if (contactAuraCfg.beam?.enabled) {
    const bm = contactAuraCfg.beam;
    const bPaths = BEAM_ART_STYLE_PATHS[bm.artStyle];
    const { r, g, b } = hexToRgb(bm.color);
    lines.push('      beam = {');
    lines.push(`        sprite = ${luaQuote(bPaths.core)},`);
    lines.push(`        glow_sprite = ${luaQuote(bPaths.glow)},`);
    lines.push(`        orb_sprite = ${luaQuote(bPaths.orb)},`);
    lines.push(`        path = ${luaQuote(bm.path)},`);
    lines.push(`        points = ${Math.round(bm.points)},`);
    lines.push(`        noise = ${formatNumber(bm.noise)},`);
    lines.push(`        bulge = ${formatNumber(bm.bulge)},`);
    lines.push(`        grow = ${Math.round(bm.growFrames)},`);
    lines.push(`        hold = ${Math.round(bm.holdFrames)},`);
    lines.push(`        fade = ${Math.round(bm.fadeFrames)},`);
    lines.push(`        core_w = ${formatNumber(bm.coreWidth)},`);
    lines.push(`        glow_w = ${formatNumber(bm.glowWidth)},`);
    lines.push(`        glow_alpha = ${formatNumber(bm.glowAlpha)},`);
    lines.push(`        r = ${r}, g = ${g}, b = ${b},`);
    lines.push(`        rainbow = ${bm.rainbow ? 'true' : 'false'},`);
    lines.push(`        flicker = ${bm.flicker ? 'true' : 'false'},`);
    lines.push(`        tip_orb = ${bm.tipOrb ? 'true' : 'false'},`);
    lines.push(`        depth = ${luaQuote(bm.depth)},`);
    lines.push('      },');
  }
  lines.push('    }');
  lines.push('');
}

/** Bundle path for an uploaded Actor Base or Actor Firing WAV file. */
export function actorSoundWavPath(project: WeaponProject, role: ActorSoundRole): string {
  return `sounds/${sanitizeModFolder(project.id)}/actor_${role}.wav`;
}

/** Pack WAV paths a standalone map actor module must load itself. */
function actorMapPackSounds(cfg: ActorBaseConfig): string[] {
  const sounds: string[] = [];
  for (const val of [
    cfg.sounds?.enemyDetect,
    cfg.sounds?.detect,
    cfg.sounds?.chase,
    cfg.sounds?.walk,
    cfg.sounds?.jump,
    cfg.sounds?.hurt,
    cfg.sounds?.die,
    cfg.firing?.chargeSound,
    cfg.firing?.fireSound,
    cfg.firing?.emptySound,
  ]) {
    if (typeof val === 'string' && val.trim() !== '' && !sounds.includes(val.trim())) {
      sounds.push(val.trim());
    }
  }
  return sounds;
}

/** Bundle path of the Actor Base bare collision outline PNG (`body.shape`). */
export function actorMaskPath(project: WeaponProject): string {
  return `sprites/${sanitizeModFolder(project.id)}/actor_mask.png`;
}

/**
 * One `trail = { ... }` table for `sb.flight`. Every knob is written so an
 * imported bundle reads back exactly what the modal showed; colours are bytes
 * because Lua 5.4 packs the brush colour with shifts, not a CSS string.
 */
export function flightTrailRows(
  raw: FlightTrailConfig,
  sheet: string,
  indent: string,
): string[] {
  const t = mergeFlightTrailConfig(raw);
  const start = hexToRgb(t.color);
  const end = t.colorEnd.trim() ? hexToRgb(t.colorEnd) : null;
  const rows = [
    `${indent}trail = {`,
    `${indent}  sheet = ${luaQuote(sheet)},`,
    `${indent}  cell_w = ${Math.round(t.cellW)}, cell_h = ${Math.round(t.cellH)}, frames = ${t.frames},`,
    ...((t.startFrame ?? 0) > 0 ? [`${indent}  start_frame = ${Math.round(t.startFrame ?? 0)},`] : []),
    `${indent}  play_mode = ${luaQuote(t.playMode)}, fps = ${formatNumber(t.fps)},`,
    `${indent}  power = ${formatNumber(t.power)}, speed = ${formatNumber(t.speed)}, bubbles = ${formatNumber(t.bubblesPerSecond)},`,
    `${indent}  life = ${Math.round(t.lifeFrames)}, life_jitter = ${formatNumber(t.lifeJitter)},`,
    `${indent}  scale_start = ${formatNumber(t.scaleStart)}, scale_end = ${formatNumber(t.scaleEnd)},`,
    `${indent}  alpha_start = ${formatNumber(t.alphaStart)}, alpha_end = ${formatNumber(t.alphaEnd)},`,
    `${indent}  rotate = ${luaQuote(t.rotateMode)}, spin_min = ${formatNumber(t.spinMin)}, spin_max = ${formatNumber(t.spinMax)},`,
    `${indent}  gravity = ${formatNumber(t.gravity)}, drag = ${formatNumber(t.drag)},`,
    `${indent}  spread = ${formatNumber(t.spreadDeg)}, jitter = ${formatNumber(t.jitterPx)}, inherit_vel = ${formatNumber(t.inheritVel)},`,
    `${indent}  offset_x = ${formatNumber(t.offsetX)}, offset_y = ${formatNumber(t.offsetY)},`,
    `${indent}  r = ${start.r}, g = ${start.g}, b = ${start.b},`,
  ];
  if (end) rows.push(`${indent}  r_end = ${end.r}, g_end = ${end.g}, b_end = ${end.b},`);
  rows.push(
    `${indent}  rainbow = ${t.rainbow ? 'true' : 'false'},`,
    `${indent}  hide_native_trail = ${t.hideNativeTrail ? 'true' : 'false'},`,
    `${indent}  blend = ${luaQuote(t.blend)}, depth = ${luaDepthExpr(t.depth)},`,
    `${indent}  max_particles = ${Math.round(t.maxParticles)},`,
    `${indent}},`,
  );
  return rows;
}

/** The rows for this role, or nothing when its trail is off. */
function roleTrailRows(
  art: { trail?: FlightTrailConfig } | undefined,
  project: WeaponProject,
  role: FlightTrailRoleKey,
  indent: string,
): string[] {
  if (!art?.trail?.enabled) return [];
  return flightTrailRows(art.trail, flightTrailSheetPath(project, role), indent);
}

/** `arm` / `time` in ms for `sb.flight`'s homing art, from the record's own
 *  homing numbers (the primary and the cluster bit use the same field names). */
function homingWindowRow(
  cfg: { homing_arm_ms?: number; homing_time_ms?: number },
  indent: string
): string {
  // Same fallbacks as the record emission below (`?? 1000` / `?? 8000`), so the
  // builder's window and the record's own numbers can never disagree. A stored 0
  // is kept: `arm = 0` is valid (WA's Cheap Shot homes from launch).
  const arm = Math.max(0, Math.round(cfg.homing_arm_ms ?? 1000));
  const time = Math.max(0, Math.round(cfg.homing_time_ms ?? 8000));
  return `${indent}arm = ${arm}, time = ${time},`;
}

/** The `sb.flight` keys shared by the primary, bit and state roles. */
function roleArtRows(
  cfg: Pick<
    FlightRoleArt,
    'anim' | 'frames' | 'pingpong' | 'playToCompletion' | 'animSpeed' | 'spinRate' | 'scale' | 'mirror' | 'z' | 'offsetX' | 'offsetY'
  >,
  indent: string,
): string[] {
  const rows = [`${indent}anim = ${luaQuote(cfg.anim || 'rotation')},`];
  if (cfg.frames > 1) rows.push(`${indent}cyclical = ${cfg.frames},`);
  // One frame has nothing to play backwards, so `pingpong` is only meaningful
  // with a real strip.
  if (cfg.pingpong && cfg.frames > 1) rows.push(`${indent}pingpong = true,`);
  if (cfg.playToCompletion && cfg.frames > 1) rows.push(`${indent}play_to_completion = true,`);
  if (cfg.animSpeed !== undefined && cfg.animSpeed !== 1) {
    rows.push(`${indent}anim_speed = ${formatNumber(cfg.animSpeed)},`);
  }
  if (cfg.spinRate !== undefined && cfg.spinRate !== 1) {
    rows.push(`${indent}spin = ${formatNumber(cfg.spinRate)},`);
  }
  if (cfg.scale !== undefined && cfg.scale !== 1) {
    rows.push(`${indent}scale = ${formatNumber(cfg.scale)},`);
  }
  if (cfg.mirror === false) rows.push(`${indent}mirror = false,`);
  if (cfg.z !== undefined && cfg.z !== 5) {
    rows.push(`${indent}z = ${formatNumber(cfg.z)},`);
  }
  if (cfg.offsetX || cfg.offsetY) {
    rows.push(
      `${indent}offset = { x = ${formatNumber(cfg.offsetX ?? 0)}, y = ${formatNumber(cfg.offsetY ?? 0)} },`,
    );
  }
  return rows;
}

/** True when the trigger waits for a key rather than the clock. */
function swapTriggerIsKey(trigger: string): boolean {
  return trigger !== 'time' && trigger !== 'either';
}

/**
 * One role's `swap = { ... }` table: the art that window becomes, with the
 * same parameters a role owns (sheet, animation, offset, its own brush). The
 * trigger is the key's own name, so `trigger = "shift"` is Shift and the old
 * `trigger = "space"` keeps its meaning.
 */
function flightSwapRows(
  art: { swap?: FlightSpriteSwapConfig } | undefined,
  project: WeaponProject,
  role: FlightSwapRole,
  indent: string,
): string[] {
  const sw = art?.swap;
  if (!sw?.enabled) return [];
  const trigger = sw.trigger || 'time';
  const rows = [
    `${indent}swap = {`,
    `${indent}  trigger = ${luaQuote(trigger)},`,
  ];
  // A key on its own needs no clock; `time` and `either` both do.
  if (!swapTriggerIsKey(trigger)) {
    rows.push(`${indent}  after_ms = ${Math.max(0, Math.round(sw.afterMs ?? 0))},`);
  }
  rows.push(`${indent}  sheet = ${luaQuote(flightSwapSheetPath(project, role))},`);
  for (const row of roleArtRows(sw, `${indent}  `)) rows.push(row);
  if (sw.trail?.enabled) {
    for (const row of flightTrailRows(
      sw.trail,
      flightTrailSheetPath(project, `${role}_swap`),
      `${indent}  `,
    )) {
      rows.push(row);
    }
  }
  rows.push(`${indent}},`);
  return rows;
}

/** Optional animation/transform overrides applied only while `dig` probes are inside terrain. */
export function digArtOverrideRows(cfg: FlightRoleArt | undefined, indent: string): string[] {
  if (!cfg) return [];
  const rows: string[] = [];
  if (cfg.anim && cfg.anim !== 'track') {
    rows.push(`${indent}anim = ${luaQuote(cfg.anim)},`);
  }
  if (cfg.frames > 1) rows.push(`${indent}cyclical = ${cfg.frames},`);
  if (cfg.pingpong && cfg.frames > 1) rows.push(`${indent}pingpong = true,`);
  if (cfg.playToCompletion && cfg.frames > 1) rows.push(`${indent}play_to_completion = true,`);
  if (cfg.animSpeed !== undefined && cfg.animSpeed !== 1) {
    rows.push(`${indent}anim_speed = ${formatNumber(cfg.animSpeed)},`);
  }
  if (cfg.spinRate !== undefined && cfg.spinRate !== 1) {
    rows.push(`${indent}spin = ${formatNumber(cfg.spinRate)},`);
  }
  if (cfg.scale !== undefined && cfg.scale !== 1) {
    rows.push(`${indent}scale = ${formatNumber(cfg.scale)},`);
  }
  if (cfg.mirror === false) rows.push(`${indent}mirror = false,`);
  if (cfg.z !== undefined && cfg.z !== 5) {
    rows.push(`${indent}z = ${formatNumber(cfg.z)},`);
  }
  return rows;
}

/** `require("wf-lib/wfws_sprite_builder")`, the bundle this editor ships. */
export const WFWS_BUILDER_MODULE = 'wf-lib/wfws_sprite_builder';

/**
 * Which WFWS art roles the builder owns: one source for the generator, the
 * exporter and `mod.toml`, so the three cannot disagree about a sheet.
 *
 * - `homing` / `bitHoming`: timed art. WA arms the missile `arm` ms after it is
 *   fired and steers it for `time` ms, so the builder swaps to the homing sheet
 *   in that window. The record's own homing sprite is zeroed while the builder
 *   owns it (0xAC / 0x170 are safe to zero; they are art only).
 * - `zeroMainDig` / `zeroBitDig`: digging names no art. The four dig sprite
 *   indexes are zeroed and the builder probes the terrain and cycles the flight
 *   sheet; `native` on the dig role leaves them alone.
 * - Roaming art is not here: WA draws the walking, two flying and gas poses from
 *   separate record fields, so it goes through `sheep_sprites` and the record.
 */
/**
 * The stock weapons whose record sprite gives a thrown weapon its held pose
 * (WA's `Weapon__hold_sheet`, 0x51C060): only these five. Any other sprite,
 * and 0, aims with empty hands.
 */
/**
 * The stock sprites WA gives a worm a held pose for (`Weapon__hold_sheet`), each
 * with the stock weapon that carries it.
 *
 * A thrown weapon's pose is read from the record's `sprite`, and so is a placed
 * one's (`crates/engine/src/worm_sprite.rs`: `PLACED_HELD` is WA's own table of
 * them, and the thrown five are the same lookup). The sprite is therefore what
 * decides the pose, not the weapon.
 */
const HELD_POSE_WEAPON: Record<string, string> = {
  // thrown
  grenade: 'stock.grenade',
  banana: 'stock.banana_bomb',
  cluster: 'stock.cluster_bomb',
  petrolbm: 'stock.petrol_bomb',
  hgrenade: 'stock.holy_grenade',
  // placed (`PLACED_HELD`: vase 74, dynamite 78, sheepwlk 153, woman 162, sally
  // 163, cowwalk 164, molewalk 166, skunk1 173)
  vase: 'stock.ming_vase',
  dynamite: 'stock.dynamite',
  sheepwlk: 'stock.sheep',
  woman: 'stock.old_woman',
  sally: 'stock.old_woman',
  cowwalk: 'stock.mad_cow',
  molewalk: 'stock.mole_bomb',
  skunk1: 'stock.skunk',
};

/**
 * Weapons WA picks a worm's pose for by the record's sprite, used only when the
 * record's sprite is one `HELD_POSE_WEAPON` does not spell (a `_2` variant, a
 * per-team sprite): the donor's pose is still the right one.
 */
const POSE_BY_SPRITE_DONORS = new Set([
  'grenade', 'cluster_bomb', 'banana_bomb', 'super_banana', 'holy_grenade', 'petrol_bomb',
  'ming_vase', 'dynamite', 'sheep', 'super_sheep', 'aqua_sheep', 'old_woman',
  'salvation_army', 'mad_cow', 'mole_bomb', 'skunk',
]);

/**
 * `hold_as` for the claim, or undefined.
 *
 * The builder zeroes the record's `missile.sprite` so WA never draws the stock
 * round (WA draws a launched missile once before its first `missile_frame`, so
 * hiding it there leaves a frame showing). A thrown weapon's held pose is read
 * from that same sprite, so the zero also emptied the worm's hands: WF 33, a
 * Cluster Bomb, aimed holding nothing. `hold_as` lends the pose of the stock
 * weapon the record's own sprite would have given. A weapon with its own hold
 * art draws over the empty-handed pose on purpose, and a melee swing owns the
 * hands, so neither gets one. An imported `hold_as` is kept as written.
 */
export function holdAsFor(project: WeaponProject): string | undefined {
  if (project.holdAs) return project.holdAs;
  if (project.canister) return undefined;
  if (project.hold?.enabled || project.melee?.enabled) return undefined;
  const donorName = (project.based_on || project.slot || 'grenade').replace(/^stock\./, '');
  const own = project.recordOverrides?.['missile.sprite'];
  const ownSet = own !== undefined && own !== '' && own !== 0 && own !== '0';
  const ownZero = project.fireType === 'power' && (own === 0 || own === '0' || own === '');
  if (!primaryBuilderOn(project) && !(ownZero && !packArtPath(project, 'strike_sprite'))) {
    return undefined;
  }

  const rawSubtype =
    project.recordOverrides?.['fires.subtype'] ??
    project.specialSubtype ??
    stockDonor(donorName)?.specialSubtype;
  const effectiveSubtype =
    rawSubtype !== undefined && Number.isFinite(Number(rawSubtype)) ? Number(rawSubtype) : undefined;
  const launcherSubtype =
    effectiveSubtype !== undefined && HOLD_FIRE_MODE_SUBTYPES.has(effectiveSubtype);

  if (launcherSubtype && !POSE_BY_SPRITE_DONORS.has(donorName)) {
    return undefined;
  }
  if (launcherSubtype && donorName !== 'mad_cow') {
    const hint = wepWeaponSpriteToStockDonor(project.wepWeaponSprite);
    return hint ? `stock.${hint}` : 'stock.bazooka';
  }

  // The sprite the record would carry without the builder: the author's own,
  // unless that is the builder's zero, else the baseline's.
  const sprite = ownSet
    ? own
    : recordField(
        { ...project, recordOverrides: {} },
        'missile.sprite',
        stockDonorBaseline(donorName)?.recordOverrides?.['missile.sprite'],
      );
  const resolved = resolveStockSprite(sprite);
  const name = typeof resolved === 'number' ? stockSpriteName(resolved) : resolved;
  const posed = name ? HELD_POSE_WEAPON[name] : undefined;
  if (posed) return posed;
  // A sprite this table does not spell is still the donor's own on a weapon WA
  // poses by sprite, and a stock slot the engine does not know may not be named.
  if (stockDonor(donorName) && POSE_BY_SPRITE_DONORS.has(donorName)) return `stock.${donorName}`;
  if (
    project.fireType === 'power' &&
    (project.wepBaseline !== undefined || project.wepWeaponSprite !== undefined || ownZero)
  ) {
    const hint = wepWeaponSpriteToStockDonor(project.wepWeaponSprite);
    return hint ? `stock.${hint}` : 'stock.cluster_bomb';
  }
  return undefined;
}

/**
 * Every window ("Editing Role") whose swap is switched on, in the order the
 * panel lists them. A swap is opt-in per window: the art it becomes is its own
 * sheet even when the window inherits its normal art from the round, which is
 * why the inheriting bit is gated on the bit role existing rather than on it
 * owning a sheet of its own.
 */
export function activeFlightSwaps(
  project: WeaponProject,
): { role: FlightSwapRole; swap: FlightSpriteSwapConfig }[] {
  const flags = wfwsRoleFlags(project);
  if (!flags.builderOn) return [];
  const art = (key: BehaviorArtKey) => project.behaviorArt?.[key];
  const out: { role: FlightSwapRole; swap: FlightSpriteSwapConfig }[] = [];
  const add = (role: FlightSwapRole, row: { swap?: FlightSpriteSwapConfig } | undefined) => {
    if (row?.swap?.enabled) out.push({ role, swap: row.swap });
  };
  add('main', project.missileSprite);
  // The bit role exists in both `builder` and `inherit`. An inheriting bit that
  // opts into a swap writes its own table, so the swap has somewhere to live.
  if (flags.bitMode !== null) add('bit', project.bitFlight);
  if (flags.homing) add('homing', art('homing'));
  if (flags.bitHoming) add('homing_bit', art('homing_bit'));
  if (flags.roam) add('roam', art('roam'));
  const digActive =
    flags.digUsesBuilder &&
    (project.action === 'dig' ||
      (flags.bitMode !== null && flags.clusters && flags.bitAction === 'dig'));
  if (digActive) add('dig', art('dig'));
  return out;
}

/** The swapped art's own brushes, one per window that opted in. */
export function activeSwapTrails(
  project: WeaponProject,
): { role: FlightTrailRoleKey; trail: FlightTrailConfig }[] {
  const out: { role: FlightTrailRoleKey; trail: FlightTrailConfig }[] = [];
  for (const entry of activeFlightSwaps(project)) {
    if (!entry.swap.trail?.enabled) continue;
    out.push({
      role: (entry.role + '_swap') as FlightTrailRoleKey,
      trail: mergeFlightTrailConfig(entry.swap.trail),
    });
  }
  return out;
}

export function wfwsRoleFlags(project: WeaponProject) {
  const builderOn = primaryBuilderOn(project);
  const bitMode = bitBuilderMode(project);
  const clusters = project.burst === 'clusters';
  const bitAction = bitActionOf(project);
  const mode = (key: BehaviorArtKey) => project.behaviorArt?.[key]?.mode;
  const digUsesBuilder = (mode('dig') ?? 'builder') !== 'native';
  return {
    builderOn,
    bitMode,
    clusters,
    bitAction,
    digUsesBuilder,
    homing: builderOn && project.action === 'homing' && mode('homing') === 'builder',
    bitHoming:
      builderOn &&
      bitMode !== null &&
      clusters &&
      bitAction === 'homing' &&
      mode('homing_bit') === 'builder',
    // A roaming animal's flown art can be its own role. `native` (or no row)
    // keeps the primary sheet, which is what every bundle written so far does.
    roam:
      builderOn &&
      project.action === 'roam' &&
      !roamGrounded(project) &&
      mode('roam') === 'builder',
    zeroMainHoming:
      builderOn && project.action === 'homing' && (mode('homing') ?? 'inherit') !== 'native',
    zeroBitHoming:
      builderOn &&
      bitMode !== null &&
      clusters &&
      bitAction === 'homing' &&
      (mode('homing_bit') ?? 'inherit') !== 'native',
    zeroMainDig: builderOn && digUsesBuilder && project.action === 'dig',
    zeroBitDig:
      builderOn && digUsesBuilder && bitMode !== null && clusters && bitAction === 'dig',
  };
}

/**
 * Safe, high-performance O(N) parser to extract `on_explode` from custom Lua snippets.
 * Guaranteed never to stall or hang the main thread (zero ReDoS, bounded iterations).
 */
export interface ParsedCustomLua {
  paramName: string;
  onExplodeBody: string;
  remainingSnippet: string;
  hasOnExplode: boolean;
}

export function parseCustomLua(snippet: string): ParsedCustomLua {
  if (!snippet || !snippet.trim() || snippet.length > 200_000) {
    return { paramName: 'ev', onExplodeBody: '', remainingSnippet: snippet || '', hasOnExplode: false };
  }

  // Fast check before doing regex
  if (snippet.indexOf('on_explode') === -1) {
    return { paramName: 'ev', onExplodeBody: '', remainingSnippet: snippet, hasOnExplode: false };
  }

  // Locate on_explode =. The masked copy has the same length, so an index is
  // the same in both, and a commented-out `-- on_explode =` no longer wins.
  const masked = maskLuaCode(snippet);
  const declMatch = masked.match(/(?:^|\n)[ \t]*on_explode\s*=/);
  if (!declMatch || declMatch.index === undefined) {
    return { paramName: 'ev', onExplodeBody: '', remainingSnippet: snippet, hasOnExplode: false };
  }

  const matchStart = declMatch.index + (declMatch[0].startsWith('\n') ? 1 : 0);
  const afterEquals = matchStart + declMatch[0].length - (declMatch[0].startsWith('\n') ? 1 : 0);
  const rest = snippet.slice(afterEquals);

  // Look for either function(param) or { ... on = function(param)
  const fnMatch = rest.match(/^[ \t]*(?:\{[ \t\r\n]*(?:[a-zA-Z0-9_]+[ \t]*=[ \t]*[^,]+,[ \t\r\n]*)*\bon[ \t]*=[ \t]*)?function[ \t]*\([ \t]*([a-zA-Z0-9_]*)[ \t]*\)/);
  if (!fnMatch) {
    return { paramName: 'ev', onExplodeBody: '', remainingSnippet: snippet, hasOnExplode: true };
  }

  const isTable = rest.trimStart().startsWith('{');
  const paramName = fnMatch[1] || 'ev';
  const fnBodyStart = afterEquals + fnMatch[0].length;

  // Scan forward for matching `end` using `scanBlockEnd` over the masked text:
  // a keyword in a comment or a string is not a block, and bare `do ... end` or
  // `repeat ... until` blocks inside the body must match too.
  const foundEnd = scanBlockEnd(masked, fnBodyStart);
  const fnBodyEnd = foundEnd === -1 ? snippet.length : foundEnd;

  const onExplodeBody = snippet.slice(fnBodyStart, fnBodyEnd).trim();

  // Find the end of the entire on_explode statement
  let stmtEnd = foundEnd === -1 ? snippet.length : foundEnd + 3; // past 'end'
  const afterEnd = snippet.slice(stmtEnd);

  if (isTable) {
    const braceIdx = afterEnd.indexOf('}');
    if (braceIdx !== -1 && braceIdx < 100) {
      stmtEnd += braceIdx + 1;
    }
  }

  // Skip trailing whitespace or comma
  while (stmtEnd < snippet.length && /[ \t\r\n,]/.test(snippet[stmtEnd])) {
    const ch = snippet[stmtEnd];
    stmtEnd += 1;
    if (ch === ',') break;
  }

  const before = snippet.slice(0, matchStart).trim();
  const after = snippet.slice(stmtEnd).trim();
  const remainingSnippet = [before, after].filter(Boolean).join('\n');

  return {
    paramName,
    onExplodeBody,
    remainingSnippet,
    hasOnExplode: true,
  };
}

/**
 * The body of a claim hook literal, and the name the bundle gave its parameter.
 *
 * The carried hook is kept as the literal it was (`function(ev) ... end`, or the
 * `{ on = function(ev) ... end }` table form), because that is what the bundle
 * wrote and what its declarations agree with. To merge it into the handler the
 * editor emits, the body is what matters: `on_explode` has one `on` slot, so the
 * carried statements go between our burst and our stamp rather than becoming a
 * second key.
 *
 * The closing `end` is found on the masked copy, so a body whose last statement
 * is a comment saying "end" still ends where the block does.
 */
export function hookBodyOf(text: string): { param: string; body: string } {
  const masked = maskLuaCode(text);
  const at = masked.indexOf('function');
  if (at < 0) return { param: 'ev', body: '' };
  const open = masked.indexOf('(', at);
  const close = open < 0 ? -1 : masked.indexOf(')', open);
  if (open < 0 || close < 0) return { param: 'ev', body: '' };
  const param = text.slice(open + 1, close).split(',')[0]?.trim() || 'ev';
  // `end` is a keyword, so the last whole-word one in the masked copy closes
  // the outermost block: partial matches like `send` or `blend` do not count.
  let end = -1;
  const endRe = /\bend\b/g;
  let em: RegExpExecArray | null;
  while ((em = endRe.exec(masked)) !== null) end = em.index;
  if (end <= close) return { param, body: '' };
  return { param, body: text.slice(close + 1, end).trim() };
}

export function reindentCode(code: string, targetIndent: string): string[] {
  const lines = code.split('\n');
  if (lines.length === 0) return [];
  if (lines.length === 1) return [`${targetIndent}${lines[0].trim()}`];

  let subIndent = Infinity;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const match = line.match(/^[ \t]*/);
    const len = match ? match[0].length : 0;
    if (len < subIndent) subIndent = len;
  }

  if (!lines[0].startsWith(' ') && subIndent !== Infinity && subIndent > 0) {
    return lines.map((line, idx) => {
      if (!line.trim()) return '';
      if (idx === 0) return `${targetIndent}${line.trim()}`;
      return `${targetIndent}${line.slice(subIndent)}`;
    });
  }

  let minIndent = Infinity;
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = line.match(/^[ \t]*/);
    const len = match ? match[0].length : 0;
    if (len < minIndent) minIndent = len;
  }
  if (minIndent === Infinity) minIndent = 0;

  return lines.map((line) => {
    if (!line.trim()) return '';
    return `${targetIndent}${line.slice(minIndent)}`;
  });
}

/**
 * The names an emitted weapon file binds, and what it binds them to.
 *
 * M2/M3's carry has to know this before it decides what to copy: a bundle's
 * `local fx = require("wf-lib/effects/px_effects")` against the file's own `fx`
 * is one declaration, not two, and the same name bound to a *different* module is
 * the shadowing case the plan calls out. The answer comes from the generator
 * itself (`generateLuaCode` on the project without its carried blocks), so the
 * list cannot drift from what is really emitted.
 *
 * A `require` binding maps to its module id; every other local maps to `''`.
 */
export function declaredNames(code: string): Map<string, string> {
  // Line by line, because every one of these is a one-line declaration in the
  // emitted file, and because `maskLuaCode` blanks a string's contents: the
  // module id has to be read from the original text at the masked line.
  const maskedLines = maskLuaCode(code).split('\n');
  const rawLines = code.split('\n');
  const out = new Map<string, string>();
  const bind = (name: string, module: string) => {
    // A module-level `local zap` followed by an install-time
    // `zap = require("…")` is one binding: the later assignment is what says
    // which module the name is, so it upgrades a plain local.
    if (!out.has(name) || (out.get(name) === '' && module !== '')) out.set(name, module);
  };
  const moduleAfter = (raw: string): string => {
    const at = raw.search(/require\s*\(/);
    if (at === -1) return '';
    const quote = raw.indexOf('"', at);
    const single = raw.indexOf("'", at);
    const open = quote === -1 ? single : single === -1 ? quote : Math.min(quote, single);
    if (open === -1) return '';
    const close = raw.indexOf(raw[open], open + 1);
    return close === -1 ? '' : raw.slice(open + 1, close);
  };
  for (let i = 0; i < maskedLines.length; i += 1) {
    const masked = maskedLines[i];
    const raw = rawLines[i] ?? '';
    // `local x = require("M")`, and `x = require("M")` (a module-level
    // declaration followed by an install-time assignment, which is how a bundle
    // whose module reads `wa` at load is written: lesson 21).
    const requireLocal = /^[ 	]*local[ 	]+([A-Za-z_][A-Za-z0-9_]*)[ 	]*=[ 	]*require[ 	]*\(/.exec(masked);
    if (requireLocal) {
      bind(requireLocal[1], moduleAfter(raw));
      continue;
    }
    const requireAssign = /^[ 	]*([A-Za-z_][A-Za-z0-9_]*)[ 	]*=[ 	]*require[ 	]*\(/.exec(masked);
    if (requireAssign) {
      bind(requireAssign[1], moduleAfter(raw));
      continue;
    }
    const localFunction = /^[ 	]*local[ 	]+function[ 	]+([A-Za-z_][A-Za-z0-9_]*)/.exec(masked);
    if (localFunction) {
      bind(localFunction[1], '');
      continue;
    }
    const local = /^[ \t]*local[ \t]+([^=\n]+)/.exec(masked);
    if (!local) continue;
    for (const part of local[1].split(',')) {
      const name = part.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)/);
      if (name) bind(name[1], '');
    }
  }
  return out;
}

/**
 * Bundle path of an uploaded custom WAV, or null when the role is off or has no
 * file. Rebuilt from the current weapon id on every export (like `packArtPath`),
 * so a rename cannot leave a stale `sounds/<old id>/...` path. The engine loads
 * it from the claim's `sounds` list as `sounds/<mod>/<role>.wav`.
 */
export function customSoundPath(
  project: WeaponProject,
  role: 'launch' | 'explosion' | 'interval' | 'shot',
): string | null {
  const sounds = project.customSounds;
  if (!sounds) return null;
  const enabled =
    role === 'launch'
      ? sounds.launchEnabled
      : role === 'explosion'
        ? sounds.explosionEnabled
        : role === 'shot'
          ? sounds.shotEnabled
          : sounds.intervalEnabled;
  const asset =
    role === 'launch'
      ? sounds.launch
      : role === 'explosion'
        ? sounds.explosion
        : role === 'shot'
          ? sounds.shot
          : sounds.interval;
  if (!enabled || !asset?.file) return null;
  return `sounds/${sanitizeModFolder(project.id)}/${role}.wav`;
}

/**
 * Bundle path of an uploaded melee strike WAV, or null when that role has no
 * file. The claim plays it by path, so it needs no stock sample slot; the id in
 * `MeleeSound` is the native fallback.
 */
export function meleeSoundPath(
  project: WeaponProject,
  role: 'hit' | 'miss',
  /** Which strike of a combo: its own sample is a file of its own. */
  strike?: number,
): string | null {
  const sound =
    strike === undefined
      ? role === 'hit'
        ? project.melee?.hitSound
        : project.melee?.missSound
      : project.melee
        ? meleeStrikes(project.melee)[strike]?.sound
        : undefined;
  if (!sound?.file) return null;
  const suffix = strike === undefined ? role : `${role}${strike + 1}`;
  return `sounds/${sanitizeModFolder(project.id)}/melee_${suffix}.wav`;
}

/** A safe `.wep` filename for the exported bundle. */
export function sanitizeWepFileName(name: string): string {
  const base = (name || 'weapon.wep').replace(/\\/g, '/').split('/').pop() || 'weapon.wep';
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_') || 'weapon.wep';
  return cleaned.toLowerCase().endsWith('.wep') ? cleaned : `${cleaned}.wep`;
}

/** Bundle-relative path of the imported `.wep`, or null when `copy_from` is
 *  the firing source. The engine reads `wep` relative to the bundle root. */
export function wepBundlePath(project: WeaponProject): string | null {
  if (!project.useWepFile || !project.wepFile) return null;
  const file = sanitizeWepFileName(project.wepFileName || project.wepFile.name);
  // One bundle has one `weps/` folder, so a weapon inside a pack of more than one
  // names its own: two records both called `weapon.wep` would otherwise be one
  // file, and one of the two weapons would load the other's record.
  const slug = project.packSlug ? `${sanitizeModFolder(project.packSlug)}/` : '';
  return `weps/${slug}${file}`;
}

export interface GenerateLuaOptions {
  /** Emit a feature entry that only places the actor from map objects. */
  mapOnly?: boolean;
  /** Other weapons in the same bundle, for Custom Armageddon payload resolution. */
  bundleWeapons?: WeaponProject[];
}

export function generateLuaCode(project: WeaponProject, opts?: GenerateLuaOptions): string {
  /**
   * A melee claim fires an artificial zero-damage gun (`copy_from = "stock.handgun"`
   * or the user's gun donor) and dispatches `sb.swing_fire(ev)` in `on_fire`.
   *
   * Holding WA's gun firing counter (`shots_fired = 0, shots_to_fire = 1`) across
   * the swing clip keeps `w.weapon` intact, prevents mid-swing weapon swaps, and
   * hands ammo deduction, retreat, and SDET back to WA when the clip finishes.
   */
  const meleeGun = !!project.melee?.enabled;
  // An incomplete project (a hand-built object, a half-restored draft) must not
  // die with `undefined is not an object` in the middle of an export.
  const modFolder = sanitizeModFolder(project.id || 'custom.weapon');
  const basedOn = project.based_on || project.slot || 'grenade';
  const rawDonorName = basedOn.replace(/^stock\./, '');
  const rawDonorMeta = STOCK_WEAPONS.find((w) => w.id === rawDonorName);
  // A melee weapon uses a zeroed gun record (`gun = { ... }`) so WA locks the
  // weapon during the swing without spawning a ghost missile. In API 5 the
  // engine rejects `gun.*` keys on non-gun donors, so any non-gun melee
  // template coerces to `stock.handgun` while `project.slot` keeps the panel
  // position.
  const donorName =
    meleeGun && rawDonorMeta && rawDonorMeta.family !== 'gun'
      ? 'handgun'
      : rawDonorName;
  // A template has to be one of WA's own weapons. The engine refuses the whole
  // bundle for a name it does not know (`stock.famas: a template is one of WA's
  // own weapons`), so an unknown slot writes no `copy_from` and the weapon takes
  // its own slot's record instead of taking every other weapon down with it.
  const donorKnown = !!stockDonor(donorName);
  const donor = `stock.${donorName}`;
  const lines: string[] = [];

  // Uploaded pack art. Trails and cluster sheets are loaded by the engine for
  // this weapon only (the path is an installation declaration, not something a
  // simulation-time `launch` override can use).
  const strikeBodyArt = packArtPath(project, 'strike_sprite');
  const strikePlaneArt = packArtPath(project, 'strike_plane');
  const missileTrailArt = packArtPath(project, 'missile_trail');
  const missileHomingTrailArt = packArtPath(project, 'missile_homing_trail');
  const clusterBitArt = packArtPath(project, 'cluster_sprite');
  const clusterBitHomingArt = packArtPath(project, 'cluster_homing_sprite');
  const clusterBitTrailArt = packArtPath(project, 'cluster_trail');
  const clusterBitHomingTrailArt = packArtPath(project, 'cluster_homing_trail');
  const mainDigArt: Record<'dig_dive' | 'dig_1' | 'dig_2' | 'dig_3', string | null> = {
    dig_dive: packArtPath(project, 'dig_dive'),
    dig_1: packArtPath(project, 'dig_1'),
    dig_2: packArtPath(project, 'dig_2'),
    dig_3: packArtPath(project, 'dig_3'),
  };
  const bitDigArt: Record<'dig_dive' | 'dig_1' | 'dig_2' | 'dig_3', string | null> = {
    dig_dive: packArtPath(project, 'cluster_dig_dive'),
    dig_1: packArtPath(project, 'cluster_dig_1'),
    dig_2: packArtPath(project, 'cluster_dig_2'),
    dig_3: packArtPath(project, 'cluster_dig_3'),
  };
  const hasMainDigPackArt = Object.values(mainDigArt).some(Boolean);
  const hasBitDigPackArt = Object.values(bitDigArt).some(Boolean);

  const usesHold = project.hold && project.hold.enabled;
  const wormPoseEntries = wormSpriteEntries(project);
  const usesWormSprites = wormPoseEntries.length > 0;
  // Set where the missile table writes `sprite = 0` for a real shot.
  let zeroedSprite = false;
  const missileSpriteEnabled = !!project.missileSprite?.enabled;
  // The primary WFWS builder. Bits and behaviour states are drawn by the same
  // `sb.flight` call, so they only exist while it is on.
  const builderOn = primaryBuilderOn(project);
  const usesMissileSprite = builderOn;
  const bitMode = bitBuilderMode(project);
  const bitRoleActive = bitMode === 'builder';
  const behaviorStates = resolveBehaviorStates(project);
  const clusterBitAction = bitActionOf(project);

  // Which art roles the builder owns (homing timing, dig probes), shared with
  // `generateModToml` and the exporter so every sheet is declared and written.
  //
  // Digging has no art of its own: the builder animates the flight sheet while
  // its terrain probes say the round is in the land, so the record's own dig
  // sprites have to go -- a stock mole (moledive/moledig1..3) or PX's
  // wsvr/wsvru/wsvrd/wsvb (245-248) would be drawn under our sheet, and those
  // ids only exist because PX points `sprite_overrides` at them. `native` on
  // the dig role keeps WA's dig art (and no `dig =` is passed to the builder).
  const {
    digUsesBuilder,
    homing: homingBuilder,
    bitHoming: bitHomingBuilder,
    roam: roamRole,
    zeroMainHoming,
    zeroBitHoming,
    zeroMainDig,
    zeroBitDig,
  } = wfwsRoleFlags(project);

  // Lua airstrike takeover (`wf-lib/wfws_airstrike`). When active on a cursor
  // strike with `payload.kind == 'missile'`, `wa.weapons.launch` spawns real WA
  // missiles from `projectile = { ... }` carrying `m.weapon == ctx.id`, which
  // unlocks `on_explode`, `sb.flight`, ribbon trails, bursts, round emitters,
  // terrain stamps, and interval sounds.
  const usesAirstrike = airstrikeActive(project);
  const usesArmageddon = armageddonActive(project);
  const armaBeamFlags = armageddonBeamFlags(project, opts?.bundleWeapons ?? []);
  const actorBeamFlags = actorFiringBeamFlags(project, opts?.bundleWeapons ?? []);
  const usesArmageddonMeteorProjectile =
    usesArmageddon &&
    mergeArmageddonConfig(project.armageddon).payloads.some((p) => p.source === 'meteor');
  const airstrikeCfg = usesAirstrike ? mergeAirstrikeConfig(project.airstrike) : null;
  const usesAirstrikeMissile = takeoverMissileActive(project);
  const usesAirstrikePlane = supportsAirstrikePlane(project);
  const usesAirstrikeStrafeTrail =
    !!airstrikeCfg && airstrikeCfg.release.mode === 'strafe' && airstrikeCfg.strafe.trailEnabled;
  const usesPlaneCrashFx = !!airstrikeCfg && planeCrashUsesFxBurst(airstrikeCfg);
  const usesPlaneCrashTaze = !!airstrikeCfg && planeCrashUsesTaze(airstrikeCfg);

  const maskedSnippet = project.enableCustomLua
    ? maskLuaCode(project.customLuaSnippet || '')
    : '';
  const hasCustomOnFire = /(?:^|\n)[ \t]*on_fire\s*=/.test(maskedSnippet);
  const carriedHookList = (project.carriedLua?.hooks ?? []).filter((hook) => !hook.disabled);
  const carriedHooks = new Map(carriedHookList.map((hook) => [hook.key, hook]));
  const carriedExplode = carriedHooks.has('on_explode')
    ? hookBodyOf(carriedHooks.get('on_explode')!.text)
    : null;
  const carriedOnFire = carriedHooks.has('on_fire')
    ? hookBodyOf(carriedHooks.get('on_fire')!.text)
    : null;
  const hasCarriedOnFire = !!carriedOnFire?.body.trim();

  const usesBeam = beamActive(project) && !hasCustomOnFire && !hasCarriedOnFire;
  const beamCfg = usesBeam ? mergeBeamConfig(project.beam) : null;
  const usesElectricBeam = usesBeam && beamUsesElectricTaze(project);
  const beamPoison = usesBeam ? clampPoisonPower(beamCfg?.poisonPower) : 0;

  // `wf-lib/wfws_firing` (`wfws.sdk`): unified sequential firing engine.
  // Supports both native WA gun timing (`gun.bullets` + nested `projectile` +
  // `firing.launch`) and our absorbed custom-cadence sequencer (`firing.sequence`)
  // with pre-shot buffers and per-shot cooldown schedules, so no `px.fire_seq` here.
  const fireSeqCfg = project.fireSequence ? mergeFireSequenceConfig(project.fireSequence) : null;
  const usesFireSequence =
    !!fireSeqCfg?.enabled &&
    !hasCustomOnFire &&
    !hasCarriedOnFire &&
    supportsFireSequence(project);
  // Persistent Actor Base (`wa.actors.spawn`): alternate mode hiding weapon records.
  const actorBaseCfg = project.actorBase ? mergeActorBaseConfig(project.actorBase) : null;
  const usesActorBase =
    !!actorBaseCfg?.enabled &&
    !hasCustomOnFire &&
    !hasCarriedOnFire &&
    !usesBeam &&
    supportsActorBase(project);
  // Thrown / launched stock mines (`wfws_firing.mines` via `wa.mines.spawn`).
  // On `power` or `hitscan`, `on_fire` replaces the stock shot with full aim
  // and power bar; on `drop`, WA places its own mine at the worm's feet before
  // `on_fire` throws a second one on top.
  const mineLaunchCfg = project.mineLaunch ? mergeMineLaunchConfig(project.mineLaunch) : null;
  const usesMineLaunch =
    !usesActorBase &&
    !!mineLaunchCfg?.enabled &&
    !hasCustomOnFire &&
    !hasCarriedOnFire &&
    !usesBeam &&
    supportsMineLaunch(project);

  const usesFireSeqNative = usesFireSequence && !usesBeam && fireSeqCfg!.engine === 'native';
  const usesFireSeqTimed = usesFireSequence && (usesBeam || fireSeqCfg!.engine === 'timed');
  const usesFireSeqMissile =
    usesFireSequence &&
    !usesBeam &&
    !usesMineLaunch &&
    !usesActorBase &&
    fireSeqCfg!.mode !== 'actors';
  const usesFireSeqNestedProj =
    usesFireSequence &&
    !usesBeam &&
    !usesMineLaunch &&
    !usesActorBase &&
    fireSequenceUsesNestedProjectile(project);
  const usesFireSeqHoming = usesFireSeqMissile && !!fireSeqCfg?.homing?.enabled;

  // Which record families WA blasts at all: a gun, arrow, spray or special has
  // no explosion to decorate, and neither does a native air strike. A native
  // strike's bombs are built by AirStrikeEntity::release_missile from the
  // strike's own record copy, not from a weapon-table slot, so the engine never
  // maps them to this claim (`missile_boom::weapon_of` has no slot for them)
  // and `on_explode` cannot fire. Airstrike takeover and sequential-fire
  // payloads launch via `projectile = { ... }` and DO receive `on_explode`.
  const explodesNatively =
    (!usesActorBase && (project.fireType === 'power' || project.fireType === 'drop')) ||
    usesAirstrikeMissile ||
    usesFireSeqMissile ||
    usesMineLaunch ||
    usesActorBase;

  // Parse custom Lua callbacks to extract any `on_explode` hook.
  // This allows custom Lua logic, custom explosion WAV sound, and the effects-SDK
  // explosion burst to merge seamlessly into a single `on_explode` hook.
  const parsedLua = project.enableCustomLua && project.customLuaSnippet
    ? parseCustomLua(project.customLuaSnippet)
    : { paramName: 'ev', onExplodeBody: '', remainingSnippet: project.customLuaSnippet || '', hasOnExplode: false };

  // The effects SDK's px_effects burst: the electric ring + lens, an optional
  // PX-style blast replacement, and the smoke and re-buffer passes.
  const explosionEffect = project.explosionEffect;
  const usesExplosionEffect = !!explosionEffect?.enabled && explodesNatively;
  const usesBeamExplosion = usesBeam && !!explosionEffect?.enabled;
  const usesLegacyBeamImpactBurst = usesBeam && !usesBeamExplosion && beamUsesImpactBurst(project);
  // Uploaded WAVs.
  const customSounds = project.customSounds;
  const explosionSoundPath = customSoundPath(project, 'explosion');
  const intervalSoundPath = customSoundPath(project, 'interval');
  const usesExplosionSound = !!explosionSoundPath && explodesNatively;
  // `wa.land.stamp` is a built-in verb, not a library: the round's picture is
  // burned into the terrain at the blast point. It only works on a family whose
  // rounds WA blasts (`on_explode` never runs for a strike's bombs) and it needs
  // the baked strip, which is the file the exporter writes.
  const terrainStamp = project.terrainStamp;
  const stampSheetPath = terrainStampPath(project);
  const usesTerrainStamp = !!stampSheetPath && supportsTerrainStamp(project);
  // A worm inside the stamp would be sealed into the land (WA's stamp is the
  // girder routine: the terrain is rewritten around it), so the emitted call is
  // skipped when one is at the impact point. 0 keeps the plain call.
  const stampClearance = usesTerrainStamp
    ? Math.max(0, Math.min(64, Math.round(terrainStamp?.wormClearance ?? 0)))
    : 0;
  // Impact damage (PX's javelin): the round pierces what it hits instead of
  // exploding. It rides the stamp card's own Enable Stamp checkbox, because the
  // pierce is part of the same `on_explode` claim: with the card off, a ticked
  // "Pierce Targets" is a stored preference and nothing more, so turning it on
  // cannot silently take a weapon's blast away. It does not need a stamp sheet
  // (the picture and the damage are separate), so a card with no sprite still
  // pierces. `stamp_hit` walks `wa.world.electrical_nearby`, which is only valid
  // in a simulation callback: `on_explode` is one.
  const stampImpact = terrainStamp?.impact;
  const usesImpactDamage =
    !!stampImpact?.enabled && !!terrainStamp?.enabled && supportsTerrainStamp(project);
  const effectiveBurst = meleeGun
    ? 'nothing'
    : project.burst || (project.body.cluster ? 'clusters' : 'nothing');
  const fxTarget = explosionEffect?.target ?? 'all';
  const builderIdentity = builderOn && (effectiveBurst !== 'clusters' || bitMode !== null);
  const usesLuaFirePayload =
    !usesActorBase &&
    !meleeGun &&
    effectiveBurst === 'clusters' &&
    !!project.fireConfig?.enabled;
  const luaFireTarget: 'main' | 'bit' | 'all' =
    project.fireConfig?.target === 'bit' || project.fireConfig?.target === 'all'
      ? project.fireConfig.target
      : 'main';
  const watchesClusterBits =
    effectiveBurst === 'clusters' &&
    ((usesExplosionEffect && fxTarget !== 'main') ||
      (usesLuaFirePayload && (luaFireTarget !== 'main' || !builderIdentity)));
  // Replacing WA's blast needs the claim to own the blast, which a missile and
  // a mine do; the custom explosion supplies damage, push, crater and sound.
  // Impact damage silences it for the same reason: a power left in the record
  // would blast once more on top of the pierce (and crater over a stamp).
  // When explosionEffect targets cluster bits only, leave the main round's
  // native blast intact and silence clusters.bit.explosion instead.
  const silencesMainBlast =
    (usesExplosionEffect && explosionEffect!.mode === 'blast' && fxTarget !== 'bit') ||
    usesImpactDamage;
  const silencesBitBlast =
    usesExplosionEffect &&
    explosionEffect!.mode === 'blast' &&
    effectiveBurst === 'clusters' &&
    fxTarget !== 'main';
  const silencesBlast = silencesMainBlast || silencesBitBlast;
  const mineRows =
    usesMineLaunch && mineLaunchCfg
      ? buildMineRows(project, mineLaunchCfg, silencesMainBlast)
      : null;
  const needsCustomExplosionLib =
    silencesBlast ||
    (usesBeamExplosion && explosionEffect!.mode === 'blast') ||
    armaBeamFlags.usesBeamBlast ||
    actorBeamFlags.usesBeamBlast;
  // Electric damage. WA has no electric hit kind, so `kind = "taze"` only names
  // the hit (WA takes it as the Prod's) and nothing about the worm changes.
  // What tazes is `px.electric`'s damage module, which is already installed as
  // `wf-lib/electric/damage`: arm the blast, let it hurt, and the module holds
  // every worm that lost health in the sparking pose and throws it when the
  // hold releases. It works on WA's own blast too, so an overlay burst can taze
  // without replacing anything (`set_message_electric_missile`), and it needs
  // no change to `effects.sdk` beyond the `kind` it already forwards.
  const usesElectricBlast =
    !!usesExplosionEffect && explosionEffect!.damageType === 'electric';
  const usesElectricBeamExplosion =
    usesBeamExplosion && explosionEffect!.damageType === 'electric';
  // The javelin's pierce takes the same hit kinds, so its `taze` needs the same
  // arm: `o:hurt{ kind = "taze" }` is a Prod to WA and nothing more.
  const usesElectricImpact = usesImpactDamage && stampImpact!.kind === 'taze';
  const stampPoison = usesImpactDamage ? clampPoisonPower(stampImpact!.poisonPower) : 0;
  // A melee strike's electrical hit is `px.electric`'s own `hurt_electric`: WA's
  // "taze" kind alone is a Prod to it and nothing more.
  const usesContactAura = !!project.contactAura?.enabled && supportsContactAura(project);
  const contactAuraCfg = usesContactAura ? mergeContactAuraConfig(project.contactAura) : undefined;
  const usesOwnerRide = !!project.ownerRide?.enabled && supportsOwnerRide(project);
  const ownerRideCfg = usesOwnerRide ? mergeOwnerRideConfig(project.ownerRide) : undefined;
  const usesDigLand = !!project.digLand?.enabled && supportsDigLand(project);
  const digLandCfg = usesDigLand ? mergeDigLandConfig(project.digLand) : undefined;
  const usesCollisionEffect =
    !!project.collisionEffect?.enabled && supportsCollisionEffect(project);
  const collisionCfg = usesCollisionEffect
    ? mergeCollisionEffectConfig(project.collisionEffect)
    : undefined;
  const usesCollisionImpactFx = !!collisionCfg && collisionCfg.impact.enabled;
  const usesCollisionClusters =
    !!collisionCfg && collisionCfg.spawnClusters.enabled && collisionCfg.spawnClusters.count > 0;
  const collisionOverridesMain = !!collisionCfg && collisionCfg.scope !== 'clusters';
  const collisionOverridesBits =
    !!collisionCfg && collisionCfg.scope !== 'main' && effectiveBurst === 'clusters';
  const usesElectricAura = usesContactAura && contactAuraCfg!.kind === 'taze';
  const usesElectricMelee = !!project.melee?.enabled && project.melee.kind === 'taze';
  const meleePoison = project.melee?.enabled ? clampPoisonPower(project.melee.poisonPower) : 0;
  const usesZap =
    usesElectricBlast ||
    usesElectricBeamExplosion ||
    usesElectricImpact ||
    usesElectricMelee ||
    usesElectricAura ||
    usesPlaneCrashTaze ||
    usesElectricBeam ||
    armaBeamFlags.usesElectricBeam ||
    armaBeamFlags.usesElectricBeamExplosion ||
    actorBeamFlags.usesElectricBeam ||
    actorBeamFlags.usesElectricBeamExplosion;
  const usesTazeMine =
    (!!project.electricTazeMines && usesZap) ||
    armaBeamFlags.usesElectricTazeMine ||
    actorBeamFlags.usesElectricTazeMine;
  const isPlacedMine = !usesActorBase && project.fireType === 'drop' && !project.body.fuse;
  const isMine = isPlacedMine || usesMineLaunch;
  const usesIntervalSound =
    !usesActorBase &&
    !!intervalSoundPath &&
    (project.fireType === 'power' ||
      (project.fireType === 'drop' && !!project.body.fuse) ||
      usesAirstrikeMissile ||
      usesFireSeqMissile);
  const hasSnippetExplodeCode = project.enableCustomLua && !!parsedLua.onExplodeBody.trim();
  const hasCarriedExplodeCode = !!carriedExplode?.body.trim();
  const hasCustomExplodeCode = hasSnippetExplodeCode || hasCarriedExplodeCode;
  // Claim keys the engine reads verbatim and the editor does not model: the
  // bundle's own callbacks, written as the key itself. `on_explode`/`on_fire`
  // are not here: they are merged into the handler the editor emits.
  const verbatimHooks = carriedHookList.filter((hook) => !MERGEABLE_HOOKS.has(hook.key));
  // A sequentially fired round is launched by `wa.weapons.launch`, so WA's
  // fuse option never reaches it unless `wfws_firing` samples the synchronised
  // digit keys (1..5) and passes `fuse = "aim"` or a fixed millisecond value.
  const recordFuse = Math.max(
    0,
    Math.round(Number(recordField(project, 'missile.fuse', project.body.fuse_time_ms ?? 0)) || 0),
  );
  const effectiveSeqFuseMode: 'record' | 'aim' | 'fixed' = !usesFireSeqMissile
    ? 'record'
    : fireSeqCfg!.fuseMode === 'aim' || fireSeqCfg!.fuseMode === 'fixed'
      ? fireSeqCfg!.fuseMode
      : recordFuse === 0 &&
          (project.fireType === 'power' || (project.fireType === 'drop' && !!project.body.fuse))
        ? 'aim'
        : 'record';
  const carriesFuse = usesFireSeqMissile && effectiveSeqFuseMode === 'aim';
  const fuseFallback = 3000;
  // The firing role (`fire` in the `sb.hold` spec): the art WA draws on its two
  // firing frames, with its own sheet, strip, window and hand. When no separate
  // firing PNG is uploaded, any customized firing pose overrides reuse the main
  // held sheet with `hide_main = true` so recoil/pose changes work standalone.
  const usesOwnFlashFile = !!usesHold && !!project.hold?.flashFile;
  const usesFirePoseReuse =
    !!usesHold && !project.hold?.flashFile && hasHoldFireOverrides(project.hold);
  const usesFiringArt = usesOwnFlashFile || usesFirePoseReuse;
  const usesBufferArt = !!usesHold && !!project.hold?.bufferFile;
  // `keep_firing`: the held art stays on WA's repeat-fire frames (0x6A/0x6B). A
  // firearm fires several shots from one trigger, and the engine drops the hold
  // after the first, which is why a machine gun's gun and hand used to vanish
  // mid-burst. This is the aim layer's own draw now, not px_hold_art's: one
  // geometry, one clock, no second library.
  const usesFiringHold =
    !!usesHold &&
    (usesFireSequence || project.fireType === 'hitscan' || project.fireType === 'beam') &&
    !project.hold?.fireHideMain;
  // The aiming manager (`sb.hold`): the engine's `HoldSpec` has no offset, so a
  // hold with one is drawn as quads in `wa.on.draw` over the engine's aiming
  // poses, with the engine pointed at a 1x1 silent sheet while it draws. Every
  // other hold stays the engine's own table, with no extra atlas slot.
  const usesAimLayer = holdNeedsAimLayer(project);
  const usesSwing = usesAimLayer && !!project.aimClip?.enabled;
  const usesHoldLocal = usesAimLayer;
  const shotSoundPath = usesFireSequence ? customSoundPath(project, 'shot') : null;
  // A standalone launch WAV uses a filtered `WEAPON_RELEASED` listener because
  // claiming `on_fire` replaces WA's own shot dispatch. When `on_fire` is
  // already owned by `fire_seq`, `firing.beam`, or carried `on_fire`, it plays
  // inside `on_fire` once per trigger instead.
  const launchSoundPath =
    !hasCustomOnFire && project.fireType !== 'melee'
      ? customSoundPath(project, 'launch')
      : null;
  const launchSoundPriority = Math.max(0, Math.round(project.customSounds?.launchPriority ?? 8));
  const launchSoundPlay = launchSoundPath
    ? `wa.sound.play(ev.worm, ${luaQuote(launchSoundPath)}, ${launchSoundPriority})`
    : null;
  // A bundle that plays its launch sample by hand already sounds once. Emitting
  // the card's play before that body would double it, and the second export
  // would carry both copies.
  const carriedPlaysLaunch =
    !!launchSoundPath && !!carriedOnFire && carriedOnFire.body.includes(launchSoundPath);
  const launchInOnFire =
    !!launchSoundPlay &&
    !carriedPlaysLaunch &&
    (usesFireSequence || usesBeam || usesMineLaunch || usesActorBase || hasCarriedOnFire);
  const usesStandaloneLaunchSound =
    !!launchSoundPath &&
    !usesFireSequence &&
    !usesBeam &&
    !usesMineLaunch &&
    !usesActorBase &&
    !hasCarriedOnFire;
  // The effects SDK's ribbon trail follows a missile WA builds from this
  // record, so it only applies to the missile families (a strike's bombs are
  // not one: their `m.weapon` is nil).
  const ribbonTrail = project.ribbonTrail;
  const usesRibbonTrail =
    !!ribbonTrail?.enabled &&
    ((!usesActorBase && (project.fireType === 'power' || project.fireType === 'drop')) ||
      usesAirstrikeMissile ||
      usesFireSeqMissile ||
      usesMineLaunch ||
      usesActorBase);
  // PX's effect manager as a live emitter (`fx.emitter`): a ring, sparks, short
  // bolts and a ribbon at a point that either rides the fired round or sits at
  // the muzzle while the turn's worm aims with this weapon. A melee claim eats
  // the trigger and has no muzzle, so it is excluded.
  const emitter = project.emitter;
  const usesEmitter = !!emitter?.enabled && project.fireType !== 'melee';
  // Trail sampling/drawing remains independent of the emitter actor.
  const emitterRibbon = usesEmitter && !!emitter?.trail?.enabled;
  // The round anchor needs a missile WA builds from this record, or a placed/thrown
  // mine entity or Actor Base tracked directly.
  const emitterRoundOk =
    (!usesActorBase && (project.fireType === 'power' || project.fireType === 'drop')) ||
    usesAirstrikeMissile ||
    usesFireSeqMissile ||
    usesMineLaunch ||
    usesActorBase;
  const emitterPlaneOk = usesAirstrikePlane;
  const emitterAnchor: 'round' | 'muzzle' | 'plane' =
    emitter?.anchor === 'plane' && emitterPlaneOk
      ? 'plane'
      : emitter?.anchor === 'round' && emitterRoundOk
        ? 'round'
        : 'muzzle';
  const emitterProjectileExclusive =
    emitterAnchor !== 'plane' && emitterRoundOk && !!emitter?.projectileExclusive;
  const emitterUsesAim = emitterAnchor === 'muzzle' && !emitterProjectileExclusive;
  const emitterUsesPlane = usesEmitter && emitterAnchor === 'plane' && emitterPlaneOk;
  // Handing it to the round needs a round, so a native strike keeps its
  // emitter at the muzzle instead of leaving one following a missile that
  // will never exist. Placed mines and Actor Base support `anchor === 'round'` directly.
  const emitterUsesRound =
    emitterRoundOk &&
    (emitterAnchor === 'round' ||
      (!isMine && !usesActorBase && emitterAnchor === 'muzzle' && (emitter?.carry !== false || emitterProjectileExclusive)) ||
      (emitterAnchor === 'plane' && !!emitter?.planeAlsoRound));
  const emitterCarries = !isMine && !usesActorBase && emitterUsesAim && emitterUsesRound;
  const usesMineEmitter = isMine && usesEmitter && emitterUsesRound;
  const usesMineTrail = isMine && usesRibbonTrail;
  const usesMineAura = isMine && usesContactAura;
  const usesActorEmitter = usesActorBase && usesEmitter && emitterUsesRound;
  const usesActorTrail = usesActorBase && usesRibbonTrail;
  const usesActorAura = usesActorBase && usesContactAura;
  const usesBeamImpactBurst = usesLegacyBeamImpactBurst;
  const usesMuzzleFlash = muzzleFlashActive(project);
  const muzzleCfg = usesMuzzleFlash ? mergeMuzzleFlashConfig(project.muzzleFlash) : undefined;
  const usesMuzzleCustomSheet = muzzleFlashUsesCustomSheet(project);
  const usesMuzzleExplosion = usesMuzzleFlash && muzzleCfg!.mode === 'explosion';
  const usesMuzzleParticleFxSheet =
    usesMuzzleFlash &&
    muzzleCfg!.mode === 'particles' &&
    muzzleParticleArtMeta(muzzleCfg!.art).needsEffectsSdk;
  const muzzleMsg = usesMuzzleFlash
    ? muzzleCfg!.trigger === 'auto'
      ? defaultMuzzleTriggerMsg(project)
      : muzzleCfg!.trigger
    : 'fire';
  const muzzleDirectBeam =
    usesMuzzleFlash && usesBeam && !usesFireSeqTimed && muzzleCfg!.trigger === 'auto';
  const muzzleDirectSeq =
    usesMuzzleFlash && usesFireSeqTimed && muzzleCfg!.trigger === 'auto';
  const muzzleDirectNativeSeq =
    usesMuzzleFlash && usesFireSeqNative && !usesBeam && muzzleCfg!.trigger === 'auto';
  const muzzleUseOnFire =
    usesMuzzleFlash && !muzzleDirectBeam && !muzzleDirectSeq && !muzzleDirectNativeSeq;
  const muzzleTargetName = usesMuzzleExplosion ? 'muzzle_burst' : 'MUZZLE_POOL';
  // Anything in px_effects needs the module required and installed; the trail
  // module on its own installs itself.
  const usesEffectsSdk =
    usesExplosionEffect ||
    usesCollisionImpactFx ||
    usesBeamExplosion ||
    usesEmitter ||
    usesRibbonTrail ||
    usesAirstrikeStrafeTrail ||
    usesPlaneCrashFx ||
    usesBeamImpactBurst ||
    usesMuzzleExplosion ||
    usesTazeMine ||
    armaBeamFlags.usesBeamExplosion ||
    armaBeamFlags.usesBeamImpactBurst ||
    armaBeamFlags.usesElectricTazeMine ||
    actorBeamFlags.usesBeamExplosion ||
    actorBeamFlags.usesBeamImpactBurst ||
    actorBeamFlags.usesElectricTazeMine;

  if (usesHold) {
    lines.push('local holds = require("wf-lib/holds")');
  }
  if (usesMissileSprite || usesAimLayer) {
    // WFWS's fork: flight art (primary + cluster-bit + per-behaviour) and the
    // aiming manager, which share the one module.
    lines.push(`local sb = require(${luaQuote(WFWS_BUILDER_MODULE)})`);
  }
  if (usesAirstrike) {
    lines.push('local air = require("wf-lib/wfws_airstrike")');
  }
  if (usesArmageddon) {
    lines.push('local arma = require("wf-lib/wfws_armageddon")');
  }
  if (usesFireSequence || usesBeam || usesMineLaunch) {
    lines.push('local firing = require("wf-lib/wfws_firing")');
  }
  if (usesMuzzleFlash) {
    lines.push('local particle = require("wf-lib/wfws_trail")');
  }
  if (usesContactAura || usesOwnerRide || usesDigLand) {
    lines.push('local scripts = require("wf-lib/wfws_scripts")');
  }
  if (usesActorBase) {
    lines.push('local actor = require("wf-lib/wfws_actor")');
  }
  if (opts?.mapOnly && usesActorBase) {
    lines.push('local map_actor = require("wf-lib/map_actor")');
  }
  if (usesZap) {
    // Declared here, before the stamp helpers below: `stamp_hit` is a `local
    // function`, and Lua binds the names it uses when it is defined, so a local
    // written after it would leave the function reading a nil global.
    //
    // The module itself is required inside `install(ctx)`, not here: its file
    // reads `wa.depth` and calls `wa.assets.load` at load time, and a component
    // file may only *return its data* (`wa` is unavailable while declaring, so
    // a top-level require fails the whole bundle with "use wa in install(ctx)").
    // The arm only ever runs from a callback, long after install.
    lines.push('local zap');
  }
  if (usesTazeMine) {
    lines.push('local taze_mine');
  }
  if (usesTerrainStamp && terrainStamp!.onImpact) {
    // PX's 32 stamp orientations (`px_ninja_star` / `javelin` / the girder
    // launcher share it): the sheet's frame 0 points up and turns clockwise, so
    // a heading maps straight to a frame. Screen space, y down, so 8 is right
    // and 16 is down. It sits outside the callback to keep `on_explode` flat.
    lines.push('-- PX\'s 32 stamp orientations: frame 0 points up, clockwise.');
    if (usesMissileSprite) {
      // The builder gives the round a rotation of its own (a spin, a `slow`
      // cycle, a dig pose, the roam tilt), so the picture in the land should lie
      // the way the round looked, not the way it happened to be moving.
      // `sb.heading` is nil for a round the builder handed back to WA (a stock
      // sheet), and that is when the velocity is the only heading there is, so
      // the argument is a fallback chain rather than a switch. It carries the
      // world rotation only: the weapon-wide `angle` is the art's own offset and
      // would tilt a stamp whose art is authored pointing up.
      lines.push('-- A builder-drawn round bursts at the angle it was drawn at; a');
      lines.push('-- native one only has its velocity.');
      lines.push('local function stamp_orientation(vx, vy, deg)');
      lines.push('  if deg then return math.floor(deg / 11.25 + 0.5) % 32 end');
    } else {
      lines.push('local function stamp_orientation(vx, vy)');
    }
    lines.push('  local function trunc(n) return n < 0 and math.ceil(n) or math.floor(n) end');
    lines.push('  if vx == 0 then return vy > 0 and 16 or 0 end');
    lines.push('  if vy == 0 then return vx > 0 and 8 or 24 end');
    lines.push('  if vx > 0 and vy < 0 then return math.min(trunc(3 * vx / -vy), 7) end');
    lines.push('  if vx > 0 then return math.min(trunc(8 + 3 * vy / vx), 15) end');
    lines.push('  if vy > 0 then return math.min(trunc(16 + 3 * -vx / vy), 23) end');
    lines.push('  return math.min(trunc(24 + 3 * -vy / -vx), 31)');
    lines.push('end');
  }
  if (usesTerrainStamp && stampClearance > 0) {
    // The worm check runs in the callback (below), but the list walk and the
    // radius live here so `on_explode` stays one statement per feature.
    //
    // `wa.worms.all()` is WA's own live list: a worm with no health left is not
    // in it, so a corpse under the impact does not block the stamp. The test is
    // a square half-extent, the same shape PX's ninja star uses to decide
    // whether the impact hit a creature.
    lines.push('-- A worm inside the stamp would be sealed into the land.');
    lines.push(`local STAMP_CLEAR = ${stampClearance}`);
    lines.push('local function stamp_clear(x, y)');
    lines.push('  for _, w in ipairs(wa.worms.all()) do');
    lines.push('    if math.abs(w.x - x) < STAMP_CLEAR and math.abs(w.y - y) < STAMP_CLEAR then');
    lines.push('      return false');
    lines.push('    end');
    lines.push('  end');
    lines.push('  return true');
    lines.push('end');
  }
  if (usesImpactDamage) {
    // PX's javelin: pierce what is at the impact point, and stick in the land
    // only when nothing was there. `electrical_nearby` is the engine's broad
    // prefilter (the javelin scans 29 px for a 20 px test), then our own square
    // decides: the same shape `within()` uses in px_javelin.
    //
    // Graves are left out by the `false`: there is nothing there to damage.
    // `spare_shooter` keeps the worm that fired out of it, which is why a spear
    // that bursts in your hands stabs nothing (PX's javelin does the same).
    const hit = stampImpact!;
    const damage = Math.max(0, Math.round(hit.damage));
    const radius = Math.max(1, Math.min(64, Math.round(hit.radius)));
    const impulse = Math.max(0, Math.min(1, Number(hit.impulse) || 0));
    lines.push('-- Damage instead of a blast (PX\'s javelin): the round pierces what it hits.');
    lines.push(
      `local STAMP_HIT = { damage = ${damage}, radius = ${radius}, impulse = ${formatNumber(impulse)}, kind = ${luaQuote(hit.kind)}, spare_shooter = ${hit.spareShooter ? 'true' : 'false'}${stampPoison > 0 ? `, poison = ${stampPoison}` : ''} }`,
    );
    lines.push('local function stamp_hit(ev)');
    lines.push('  local vx, vy = ev.vx or 0, ev.vy or 0');
    lines.push('  local mine = ev.worm and ev.worm.id');
    lines.push('  local scan = STAMP_HIT.radius + 16');
    if (hit.kind === 'taze') {
      // Same arm the burst uses: the pierce is one `o:hurt`, so the hold takes
      // the worm that hurt landed on, and `retain` keeps the pierce's push for
      // the release instead of dropping it.
      lines.push('  zap.set_message_electric(20, 0, -4, true, 2)');
    }
    lines.push('  for _, o in ipairs(wa.world.electrical_nearby(ev.x, ev.y, scan, false)) do');
    lines.push('    local worm = o.kind == "worm"');
    lines.push('    if (worm or o.kind == "mine" or o.kind == "crate" or o.kind == "oil")');
    lines.push('      and not (worm and STAMP_HIT.spare_shooter and mine and o.id == mine)');
    lines.push('      and math.abs(o.x - ev.x) < STAMP_HIT.radius');
    lines.push('      and math.abs(o.y - ev.y) < STAMP_HIT.radius then');
    if (hit.kind === 'taze' && usesTazeMine) {
      lines.push('      if o.kind == "mine" then');
      lines.push('        taze_mine.taze(o, { owner = ev.worm })');
      lines.push('      elseif worm then');
    } else {
      lines.push('      if worm then');
    }
    lines.push('        o:hit{ amount = STAMP_HIT.damage, vx = vx * STAMP_HIT.impulse,');
    lines.push('                 vy = vy * STAMP_HIT.impulse, kind = STAMP_HIT.kind }');
    if (stampPoison > 0) lines.push('        if STAMP_HIT.poison then o:poison(STAMP_HIT.poison) end');
    lines.push('      else');
    lines.push('        o:hit(STAMP_HIT.damage, vx * STAMP_HIT.impulse, vy * STAMP_HIT.impulse,');
    lines.push('          STAMP_HIT.kind)');
    lines.push('      end');
    lines.push('      return true');
    lines.push('    end');
    lines.push('  end');
    lines.push('  return false');
    lines.push('end');
  }
  if (usesEffectsSdk) {
    // The claim names `trail.BEAM` and `trail.GLOW` for every weapon that
    // installs the effects SDK, not only the ones with a ribbon card: the
    // shared library draws every mod's sheets, so the whole set is claimed.
    // The module therefore has to be in scope whenever the SDK is, or a
    // burst-only weapon indexes a nil `trail` at install and fails to load.
    lines.push('local trail = require("wf-lib/effects/trail")');
  }
  if (usesEffectsSdk || usesMuzzleParticleFxSheet) {
    lines.push('local fx = require("wf-lib/effects/px_effects")');
    if (usesEffectsSdk && needsCustomExplosionLib) {
      lines.push('local blast = require("wf-lib/effects/custom_explosion")');
    }
  }
  if (
    usesHold ||
    usesMissileSprite ||
    usesRibbonTrail ||
    usesEffectsSdk ||
    usesMuzzleParticleFxSheet ||
    usesFireSequence ||
    usesBeam ||
    usesAirstrike ||
    usesMuzzleFlash
  ) {
    lines.push('');
  }

  // Record tables read from another bundle (`recordExtra`): the engine's own
  // key names, written back over the base record so the module's declared
  // values win and every key it does not declare keeps the `.wep`/donor value.
  // They are emitted as explicit assignments rather than a `pairs` merge: the
  // order is then fixed in the file, which is what wbcheck's `lockstep-pairs`
  // rule wants, and the result reads like the record it came from.
  const extraAssignments = project.recordExtra ? recordAssignments(project.recordExtra) : [];

  // Carried preamble (M2 of the capture plan): the module-level `require`s,
  // constants and helpers the carried hooks close over. They belong with the
  // generated requires, because they are the same kind of thing, a name a
  // callback reads at run time, and they come after them so a carried unit that
  // reads `fx` gets the file's own `fx` rather than being shadowed by a second.
  const carriedLua = project.carriedLua;
  const carriedPreamble = (carriedLua?.preamble ?? []).filter((block) => !block.disabled);
  const carriedPrologue = (carriedLua?.prologue ?? []).filter((block) => !block.disabled);
  if (carriedPreamble.length) {
    // The `not generated` markers are load-bearing, not decoration: `checkLua`
    // reads them to say a finding below is in code no panel produced, which is
    // what makes the Carried Lua panel's report about the carried code rather
    // than about the file, and what lets an author see that switching a block
    // off left a nil behind. They are comments, so the masked copies every
    // scanner uses (and therefore the carry's own comparisons) never see them.
    lines.push(NOT_GENERATED_OPEN);
    lines.push('-- Carried from the source bundle: the declarations its hooks close over.');
    for (const block of carriedPreamble) {
      lines.push(...reindentCode(block.text, ''));
    }
    lines.push(NOT_GENERATED_CLOSE);
    lines.push('');
  }

  lines.push('return {');

  // Defaults block
  const d = project.defaults;
  const defRows: string[] = [];
  if (d.ammo !== undefined && d.ammo !== null) {
    defRows.push(`    ammo = { round_start = ${d.ammo} },`);
  }
  if (d.delay && d.delay > 0) {
    defRows.push(`    delay = ${d.delay},`);
  }
  if (d.crateChance && d.crateChance > 0) {
    defRows.push(`    crate = { chance_pct = ${d.crateChance}, type = ${luaQuote(d.crateType || 'weapon')} },`);
  }
  if (d.afterUse) {
    defRows.push(`    after_use = ${luaQuote(d.afterUse)},`);
  }

  if (defRows.length > 0) {
    lines.push('  defaults = {');
    lines.push(...defRows);
    lines.push('  },');
    lines.push('');
  }

  // The held-art table. Computed once: with the aim layer it has to exist as a
  // local before the claim (`sb.hold` keeps the table and reads it on every
  // draw), otherwise it stays inline in the claim.
  const holdRows: string[] = [];
  // The hand art and its live placement, shared by the hold table and the firing
  // role. The engine only draws the hand in the aiming states, so the layer
  // draws it on the firing frames too or it disappears for the whole burst.
  const handRows: string[] = [];
  if (usesHold) {
    const h = project.hold;
    const handIdx = h.handType === 'lower' ? 1 : h.handType === 'upper' ? 3 : 2;
    const drawHand = h.drawHand !== false;
    handRows.push(`hand = holds.PX_HANDS[${handIdx}],`);
    handRows.push(`hand_type = ${handIdx},`);
    handRows.push(`hand_radius = ${drawHand ? (h.handRadius ?? 10) : 0.01},`);
    // The engine reads `hand_rotation` in turns of PI (`rot + PI*hand_rotation`),
    // so the panel's degrees become `1 + deg/180` the way `weap_rotation` does.
    const handDeg = h.handRotation ?? 0;
    handRows.push(
      `hand_rotation = ${
        Math.abs(handDeg) < 0.0001
          ? '1'
          : (1 + handDeg / 180).toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
      },`,
    );
    handRows.push(`hand_radial_rotation = ${formatNumber(h.handRadialRotation ?? 1)},`);
    // The quad layer measures the hand's cell itself, so it needs the pixel
    // size; the engine scales each sheet natively and ignores this key. PX's
    // three hand sheets are 60x60.
    handRows.push('hand_size = 60,');
    holdRows.push(`sheet = ${luaQuote(holdSheetPath(project))},`);
    holdRows.push(`weap_radius = ${h.weapRadius ?? 6},`);
    holdRows.push(`weap_rotation = ${(1 + (h.weapRotation || 0) / 180).toFixed(6).replace(/0+$/, '').replace(/\.$/, '')},`);
    holdRows.push(`weap_radial_rotation = ${formatNumber(h.weapRadialRotation ?? 1)},`);
    holdRows.push(`weap_scale = ${h.scale ?? 1},`);
    if (h.frames > 1) {
      holdRows.push(`frames = ${h.frames},`);
      // worm_hold.rs advances `phase` by anim_speed * 0.03 on every 50 Hz
      // game frame, so one full cycle takes 0.667 / anim_speed seconds and the
      // sheet shows 1.5 * frames * anim_speed frames per second. The builder
      // asks for that real in-game FPS; convert it to the engine multiplier
      // here so the number on screen is what the game plays.
      const fps = Math.max(1, Number(h.fps) || 15);
      const animSpeed = fps / (1.5 * h.frames);
      if (Math.abs(animSpeed - 1) > 0.0005) {
        holdRows.push(`anim_speed = ${formatNumber(animSpeed)},`);
      }
    }
    if (h.handScale && h.handScale !== 1) handRows.push(`hand_scale = ${h.handScale},`);
    if (!drawHand) handRows.push('draw_hand = false,');
    // The engine reads the hand keys off the claim's hold table; `sb.hold`
    // draws the same numbers from the local table.
    for (const row of handRows) holdRows.push(row);
    if (h.keepWhileFiring) holdRows.push('keep_while_firing = true,');
    if (h.thrown) holdRows.push('thrown = true,');
    if (h.putAway) holdRows.push('put_away = true,');
    // The aiming manager needs the weapon id, and the engine ignores the key.
    if (usesHoldLocal) holdRows.push('weapon = ctx.id,');
    if (usesFiringHold) holdRows.push('keep_firing = true,');
    if (usesAimLayer) {
      // The quad layer draws the cell itself, so it needs the sheet's own pixel
      // size (the engine scales the sheet natively and ignores these keys). It
      // also needs the mute: a 1x1 transparent sheet as `hold.sheets[1]`, which
      // is what `wa.weapons.hold_sheet` switches to while the quads draw.
      const fallback = defaultArtFor(project);
      const holdCells = Math.max(1, Math.round(h.sheetFrames ?? h.frames ?? 1));
      const cellW = Math.max(1, Math.round(h.sheetWidth ?? fallback.width));
      const cellH = Math.max(
        1,
        Math.round(h.sheetFile ? (h.sheetHeight ?? fallback.height) / holdCells : fallback.height),
      );
      holdRows.push(`cell_w = ${cellW},`);
      holdRows.push(`cell_h = ${cellH},`);
      if ((h.offsetX ?? 0) !== 0 || (h.offsetY ?? 0) !== 0) {
        holdRows.push(
          `offset = { x = ${formatNumber(h.offsetX ?? 0)}, y = ${formatNumber(h.offsetY ?? 0)} },`,
        );
      }
      holdRows.push(`silent_sheet = ${luaQuote(silentHoldSheetPath(project))},`);
      if ((h.handOffsetX ?? 0) !== 0 || (h.handOffsetY ?? 0) !== 0) {
        holdRows.push(
          `hand_offset = { x = ${formatNumber(h.handOffsetX ?? 0)}, y = ${formatNumber(h.handOffsetY ?? 0)} },`,
        );
      }
      // The Space swing. Data, not Lua: `sb.hold` evaluates the keys on the
      // 50 Hz clock, so the preview and the game run the same arithmetic.
      const clip = project.aimClip;
      const clipOn = !!clip?.enabled || !!project.melee?.enabled;
      // A melee strike lands on a tick of the swing and `sb.hold` only builds
      // the strike when there is a clip (`if melee_spec and clip`), so `melee`
      // with no keys used to ship a layer that registers and a Space press that
      // does nothing at all. The panel refuses to delete the last key, but an
      // imported bundle can carry an empty `swing`, so the export writes the one
      // key such a strike needs, a pose at its hit frame, and says why.
      const melee = project.melee;
      const strikes = melee?.enabled ? meleeStrikes(melee) : [];
      const keys = clip ? [...clip.keys].sort((a, b) => a.t - b.t) : [];
      const synthKey = !!melee?.enabled && keys.length === 0;
      if (synthKey) {
        keys.push({
          t: Math.max(0, strikes[0]?.frame ?? 0),
          angle: 0,
          dx: 0,
          dy: 0,
          scale: 1,
          alpha: 1,
          ease: 'out_quad',
        });
      }
      // `aim_clamp`: degrees either side of level. The layer clamps the pose it
      // draws and the aim a strike is thrown with, so a swing cannot start from
      // straight up or straight down (and a cut cannot reach there either). It
      // stands on its own: a firearm with no clip still limits its aim.
      const clamp = aimClampOf(project);
      if (clamp) {
        holdRows.push(
          `aim_clamp = { up = ${formatNumber(clamp.up)}, down = ${formatNumber(clamp.down)} },`,
        );
      }
      if (clipOn && keys.length > 0) {
        if (synthKey) {
          holdRows.push(
            '-- no aim clip keys to swing with: one pose at the strike frame, so a',
          );
          holdRows.push('-- melee weapon can\'t ship a Space press that does nothing.');
        }
        holdRows.push('swing = {');
        holdRows.push(
          `  ticks = ${formatNumber(Math.max(1, clip?.ticks ?? (keys[keys.length - 1]?.t ?? 1) + 1))},`,
        );
        if (meleeGun) {
          holdRows.push('  on_fire = true,');
        }
        holdRows.push('  keys = {');
        for (const key of keys) {
          const parts = [
            `t = ${formatNumber(key.t)}`,
            `angle = ${formatNumber(key.angle)}`,
            `dx = ${formatNumber(key.dx)}`,
            `dy = ${formatNumber(key.dy)}`,
            `scale = ${formatNumber(key.scale ?? 1)}`,
          ];
          if (key.frame !== undefined) parts.push(`frame = ${formatNumber(key.frame)}`);
          if (key.alpha !== undefined && key.alpha !== 1) {
            parts.push(`alpha = ${formatNumber(key.alpha)}`);
          }
          // `fade = false`: the opacity steps at this key instead of easing into
          // it, so a snap-back pose does not fade out on its way home.
          if (key.fade === false) parts.push('fade = false');
          if (key.mirror === true) parts.push('mirror = true');
          parts.push(`ease = ${luaQuote(key.ease)}`);
          holdRows.push(`    { ${parts.join(', ')} },`);
        }
        holdRows.push('  },');
        // The ghost trail: `sb.hold` evaluates the same clip at earlier ticks,
        // so nothing is recorded and every peer draws the same smear.
        const echo = clip?.echo;
        if (echo?.enabled) {
          holdRows.push(
            `  echo = { count = ${Math.round(echo.count)}, every = ${Math.round(
              echo.every,
            )}, fade = ${formatNumber(echo.fade)}, blend = ${luaQuote(echo.blend)} },`,
          );
        }
        holdRows.push('},');
      }
      // The melee strike: the scan box the swing lands, and the hit itself. The
      // geometry and the timing stay in `sb.hold` (one clock, one formula the
      // panel's red box also uses); the weapon owns what a hit *does*, so the
      // damage, the kind and the taze module stay in this file.
      if (melee?.enabled) {
        // The strikes, in the order they land. One is the shape this file has
        // always written (`hit_frame` / `damage` / `power`), so an untouched
        // weapon's export does not change; two or more also carry a `hits`
        // table, and the first strike is still written the old way so an older
        // installed SDK lands something.
        const hitFrame = strikes[0].frame;
        const damage = Math.max(0, Math.round(strikes[0].damage));
        holdRows.push('melee = {');
        holdRows.push(`  radius = ${formatNumber(Math.max(1, melee.radius))},`);
        holdRows.push(`  width = ${formatNumber(Math.max(0, melee.width))},`);
        holdRows.push(`  follow_swing = ${melee.followSwing === false ? 'false' : 'true'},`);
        holdRows.push(`  hit_frame = ${hitFrame},`);
        holdRows.push(`  damage = ${damage},`);
        if (melee.pushMode === 'fixed') {
          holdRows.push(
            `  push = { x = ${formatNumber(melee.pushVx)}, y = ${formatNumber(melee.pushVy)} },`,
          );
        } else {
          holdRows.push('  push = "aim",');
          holdRows.push(`  power = ${formatNumber(melee.pushPower)},`);
        }
        if ((strikes[0].lift ?? 0) !== 0) holdRows.push(`  lift = ${formatNumber(strikes[0].lift)},`);
        if (strikes.length > 1) {
          const rows = strikes.map((hit, index) => {
            const parts = [
              `frame = ${hit.frame}`,
              `damage = ${formatNumber(Math.max(0, Math.round(hit.damage)))}`,
            ];
            if (melee.pushMode !== 'fixed') parts.push(`power = ${formatNumber(hit.power)}`);
            // Every listed strike writes its own `lift`, zero included: a
            // missing key inherits the weapon's `lift` in `hold_melee_hits`, so
            // a strike that throws flat was thrown with the first strike's lift.
            parts.push(`lift = ${formatNumber(hit.lift ?? 0)}`);
            if (hit.vx !== undefined) parts.push(`vx = ${formatNumber(hit.vx)}`);
            if (hit.vy !== undefined) parts.push(`vy = ${formatNumber(hit.vy)}`);
            // A strike with a sound of its own: a lighter jab before the heavy
            // one. Written on the row it belongs to, so the weapon's own sound
            // stays the fallback for every strike that names none.
            const sound = hit.sound;
            if (sound?.file) {
              parts.push(`wav = ${luaQuote(meleeSoundPath(project, 'hit', index)!)}`);
            } else if ((sound?.id ?? 0) > 0) {
              parts.push(`sound = ${Math.round(sound!.id)}`);
            }
            if (sound && (sound.priority ?? 8) !== 8) {
              parts.push(`priority = ${Math.max(0, Math.round(sound.priority))}`);
            }
            return `{ ${parts.join(', ')} },`;
          });
          holdRows.push(`  hits = {`);
          for (const row of rows) holdRows.push(`    ${row}`);
          holdRows.push('  },');
        }
        // The strike's sounds. The hit sound plays where a strike lands, the miss
        // sound at the striker when it reaches nobody; the claim eats WA's fire,
        // so the record's own sound never plays and a whiff would be silent.
        // Either can be WA's own id or an uploaded WAV: a WAV wins (the same rule
        // as `fireDrawHand ?? drawHand`) and is declared in the claim's `sounds`.
        const meleeSoundRows = (role: 'hit' | 'miss', sound: MeleeSound | undefined) => {
          if (!sound) return;
          const priority = Math.max(0, Math.round(sound.priority ?? 8));
          if (sound.file) {
            holdRows.push(`  ${role}_wav = ${luaQuote(meleeSoundPath(project, role)!)},`);
          } else if ((sound.id ?? 0) !== 0) {
            holdRows.push(`  ${role}_sound = ${Math.max(0, Math.round(sound.id))},`);
          }
          // WA's own playback takes the same third argument, so one row serves
          // both kinds; the engine default is 8.
          if (priority !== 8) holdRows.push(`  ${role}_priority = ${priority},`);
        };
        meleeSoundRows('hit', melee.hitSound);
        meleeSoundRows('miss', melee.missSound);
        if (melee.oncePerTarget === false) holdRows.push('  once = false,');
        if (melee.spareShooter === false) holdRows.push('  spare_shooter = false,');
        if (melee.kind === 'taze') holdRows.push('  hit_kind = "taze",');
        const targets = meleeHitTargets(melee);
        if (
          targets.worms !== DEFAULT_MELEE_HIT_TARGETS.worms ||
          targets.actors !== DEFAULT_MELEE_HIT_TARGETS.actors ||
          targets.mines !== DEFAULT_MELEE_HIT_TARGETS.mines ||
          targets.crates !== DEFAULT_MELEE_HIT_TARGETS.crates ||
          targets.oil !== DEFAULT_MELEE_HIT_TARGETS.oil
        ) {
          holdRows.push(
            `  targets = { worms = ${targets.worms}, actors = ${targets.actors}, mines = ${targets.mines}, crates = ${targets.crates}, oil = ${targets.oil} },`,
          );
        }
        // The only way to tell a swing that never started from one that tested
        // an empty box: the tick, the scan vector and every worm it took.
        if (melee.log) holdRows.push('  log = true,');
        // What a hit does. `sb.hold` tests the box and hands over the victim and
        // the throw; this callback is the weapon's own.
        // The fourth argument is the strike that landed (`{ frame, damage,
        // power, lift, ... }`), so a combo gives each hit its own damage; the
        // literal fallback keeps a three-argument caller (an older installed
        // SDK) landing the same hit.
        const poisonSuffix = meleePoison > 0 ? ` ${poisonCall('victim', meleePoison)}` : '';
        if (melee.kind === 'taze') {
          holdRows.push(
            `  hit = function(victim, vx, vy, hit) zap.hurt_electric(` +
              `victim, hit and hit.damage or ${damage}, ` +
              `{ frames = 25, push_x = vx, push_y = vy, retain = true })${poisonSuffix} end,`,
          );
          if (usesTazeMine) {
            holdRows.push(
              '  on_taze_mine = function(m, w) taze_mine.taze(m, { owner = w }) end,',
            );
          }
        } else {
          holdRows.push(
            `  hit = function(victim, vx, vy, hit) victim:hit{ ` +
              `amount = hit and hit.damage or ${damage}, vx = vx, vy = vy }${poisonSuffix} end,`,
          );
        }
        holdRows.push('},');
      }
      // A second hand on the weapon. `HoldSpec` has one hand slot, so the aim
      // layer draws this one with the engine's own hand maths; its art is its
      // own upload or, the usual case, the first hand's sheet.
      const extra = h.extraHand;
      if (extra?.enabled) {
        const rotation = (deg: number) =>
          (1 + deg / 180).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
        holdRows.push('extra_hand = {');
        const own = extraHandSheetPath(project);
        if (own) holdRows.push(`  sheet = ${luaQuote(own)},`);
        holdRows.push(`  radius = ${formatNumber(extra.radius)},`);
        holdRows.push(`  rotation = ${rotation(extra.rotation)},`);
        holdRows.push('  radial_rotation = 1,');
        holdRows.push(`  scale = ${formatNumber(extra.scale)},`);
        // The quad layer measures the cell itself; the engine ignores this key.
        // A hand cell is always 60 px, even when the uploaded PNG has transparent
        // padding or a wider canvas. Using the source width made a 100 px support
        // hand noticeably larger than WA's own 60 px hand.
        holdRows.push('  size = 60,');
        if ((extra.offsetX ?? 0) !== 0 || (extra.offsetY ?? 0) !== 0) {
          holdRows.push(
            `  offset = { x = ${formatNumber(extra.offsetX)}, y = ${formatNumber(extra.offsetY)} },`,
          );
        }
        // The firing role's own grip, written only where it differs: the
        // firing pass is its own pose, and an unset key means "the aiming
        // numbers" (`fire_draw` defaults on, so the hand does not vanish). No
        // firing pass, no firing keys.
        const hasFiringPass = usesFiringArt || usesFiringHold;
        const aimScale = extra.scale ?? 1;
        const aimOffX = extra.offsetX ?? 0;
        const aimOffY = extra.offsetY ?? 0;
        const fireOffX = extra.fireOffsetX ?? aimOffX;
        const fireOffY = extra.fireOffsetY ?? aimOffY;
        if (hasFiringPass && extra.fireDraw === false) holdRows.push('  fire_draw = false,');
        if (hasFiringPass && extra.fireRadius !== undefined) {
          holdRows.push(`  fire_radius = ${formatNumber(extra.fireRadius)},`);
        }
        if (hasFiringPass && extra.fireRotation !== undefined) {
          holdRows.push(`  fire_rotation = ${rotation(extra.fireRotation)},`);
        }
        if (hasFiringPass && extra.fireScale !== undefined && extra.fireScale !== aimScale) {
          holdRows.push(`  fire_scale = ${formatNumber(extra.fireScale)},`);
        }
        if (
          hasFiringPass &&
          (extra.fireOffsetX !== undefined || extra.fireOffsetY !== undefined) &&
          (fireOffX !== aimOffX || fireOffY !== aimOffY)
        ) {
          holdRows.push(
            `  fire_offset = { x = ${formatNumber(fireOffX)}, y = ${formatNumber(fireOffY)} },`,
          );
        }
        holdRows.push('},');
      }
      // The firing role. Its own sheet, cell, size, strip, window and hand, so
      // the aim entry and the firing entry never share a number by accident.
      if (usesFiringArt) {
        const fallback = defaultArtFor(project);
        const holdCells = Math.max(1, Math.round(h.sheetFrames ?? h.frames ?? 1));
        const holdTotalH = h.sheetFile ? (h.sheetHeight ?? fallback.height) : fallback.height;
        const holdCellW = Math.max(1, Math.round(h.sheetWidth ?? fallback.width));
        const holdCellH = Math.max(1, Math.floor(holdTotalH / holdCells));
        const holdCell = Math.min(holdCellW, holdTotalH / holdCells);
        const fireFrames = usesOwnFlashFile
          ? Math.max(1, Math.round(h.fireFrames ?? 1))
          : Math.max(1, Math.round(h.frames ?? 1));
        const flashW = Math.max(0, h.flashWidth ?? 0);
        const flashH = Math.max(0, h.flashHeight ?? 0);
        // The firing sheet is WA's own strip rule (`load_strip_bytes`): the
        // cell is the sheet's **width** and its height over the frame count, so
        // one frame is the whole picture (a muzzle flash is wide, not square)
        // and a strip is cut out of the height. The cell used to be forced
        // square, which drew a 113x32 flash into a 32x32 quad, squashed.
        const cellH = usesOwnFlashFile
          ? Math.max(1, flashH > 0 ? Math.floor(flashH / fireFrames) : holdCell)
          : holdCellH;
        const cellW = usesOwnFlashFile
          ? Math.max(1, flashW > 0 ? flashW : cellH)
          : holdCellW;
        const fireFps = usesOwnFlashFile
          ? Math.max(1, Number(h.fireFps) || 15)
          : Math.max(1, Number(h.fps) || 15);
        const fireScale = h.fireScale ?? h.scale ?? 1;
        const fireRadius = h.fireWeapRadius ?? h.weapRadius ?? 6;
        const fireRotation = h.fireWeapRotation ?? h.weapRotation ?? 0;
        const fireHandDeg = h.fireHandRotation ?? h.handRotation ?? 0;
        const fireHandScale = h.fireHandScale ?? h.handScale ?? 1;
        const fireHandIdx = h.handType === 'lower' ? 1 : h.handType === 'upper' ? 3 : 2;
        const rotation = (deg: number) =>
          (1 + deg / 180).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
        const fireSheet = usesOwnFlashFile ? flashSheetPath(project) : holdSheetPath(project);
        holdRows.push('fire = {');
        holdRows.push(`  sheet = ${luaQuote(fireSheet)},`);
        holdRows.push(`  cell_w = ${cellW},`);
        holdRows.push(`  cell_h = ${cellH},`);
        holdRows.push(`  scale = ${formatNumber(fireScale)},`);
        if (fireFrames > 1) {
          holdRows.push(`  frames = ${fireFrames},`);
          holdRows.push(`  anim_speed = ${formatNumber(fireFps / (1.5 * fireFrames))},`);
        }
        // Unset means one whole strip cycle (WA's own two firing frames are too
        // short to see anything else), which is the default the panel shows too.
        const defaultTicks = usesOwnFlashFile
          ? Math.max(2, Math.ceil((fireFrames * 50) / fireFps))
          : 4;
        const fireTicks = Math.max(0, Math.round(h.fireTicks ?? defaultTicks));
        holdRows.push(`  ticks = ${fireTicks},`);
        if (h.fireHideMain || usesFirePoseReuse) holdRows.push('  hide_main = true,');
        // The role's own nudge, inheriting the held art's offset unless overridden.
        const hasFireOffset = h.fireOffsetX !== undefined || h.fireOffsetY !== undefined;
        const fireOffX = h.fireOffsetX ?? h.offsetX ?? 0;
        const fireOffY = h.fireOffsetY ?? h.offsetY ?? 0;
        if (hasFireOffset && (fireOffX !== (h.offsetX ?? 0) || fireOffY !== (h.offsetY ?? 0))) {
          holdRows.push(
            `  offset = { x = ${formatNumber(fireOffX)}, y = ${formatNumber(fireOffY)} },`,
          );
        }
        holdRows.push(`  weap_radius = ${fireRadius},`);
        holdRows.push(`  weap_rotation = ${rotation(fireRotation)},`);
        holdRows.push(`  weap_radial_rotation = ${formatNumber(h.weapRadialRotation ?? 1)},`);
        holdRows.push(`  hand = holds.PX_HANDS[${fireHandIdx}],`);
        holdRows.push(`  hand_type = ${fireHandIdx},`);
        holdRows.push(`  hand_radius = ${h.fireHandRadius ?? h.handRadius ?? 10},`);
        holdRows.push(`  hand_rotation = ${rotation(fireHandDeg)},`);
        holdRows.push(`  hand_radial_rotation = ${formatNumber(h.handRadialRotation ?? 1)},`);
        holdRows.push('  hand_size = 60,');
        if (fireHandScale !== (h.handScale ?? 1)) {
          holdRows.push(`  hand_scale = ${formatNumber(fireHandScale)},`);
        }
        const hasFireHandOffset = h.fireHandOffsetX !== undefined || h.fireHandOffsetY !== undefined;
        const fireHandOffX = h.fireHandOffsetX ?? h.handOffsetX ?? 0;
        const fireHandOffY = h.fireHandOffsetY ?? h.handOffsetY ?? 0;
        if (
          hasFireHandOffset &&
          (fireHandOffX !== (h.handOffsetX ?? 0) || fireHandOffY !== (h.handOffsetY ?? 0))
        ) {
          holdRows.push(
            `  hand_offset = { x = ${formatNumber(fireHandOffX)}, y = ${formatNumber(fireHandOffY)} },`,
          );
        }
        // The panel's checkbox is `fireDrawHand ?? drawHand`, so the emitted
        // key has to resolve the same way: with only the aim hand turned off,
        // the firing role used to keep drawing a hand at `hand_radius`. When the
        // aim role turned the hand off (`draw_hand = false`) and firing wants
        // it back on, write `draw_hand = true`.
        if ((h.fireDrawHand ?? h.drawHand) === false) holdRows.push('  draw_hand = false,');
        else if (h.drawHand === false && h.fireDrawHand === true) holdRows.push('  draw_hand = true,');
        holdRows.push('},');
      }
      // The buffering/charging role (beams & sequential fire pre-shot wind-up).
      if (usesBufferArt) {
        const fallback = defaultArtFor(project);
        const holdCells = Math.max(1, Math.round(h.sheetFrames ?? h.frames ?? 1));
        const holdCell = Math.min(
          h.sheetWidth ?? fallback.width,
          h.sheetFile ? (h.sheetHeight ?? fallback.height) / holdCells : fallback.height,
        );
        const bufFrames = Math.max(1, Math.round(h.bufferFrames ?? 1));
        const bufW = Math.max(0, h.bufferWidth ?? 0);
        const bufH = Math.max(0, h.bufferHeight ?? 0);
        const cellH = Math.max(1, bufH > 0 ? Math.floor(bufH / bufFrames) : holdCell);
        const cellW = Math.max(1, bufW > 0 ? bufW : cellH);
        const bufFps = Math.max(1, Number(h.bufferFps) || 15);
        const bufScale = h.bufferScale ?? h.scale ?? 1;
        const bufRadius = h.bufferWeapRadius ?? h.weapRadius ?? 6;
        const bufRotation = h.bufferWeapRotation ?? h.weapRotation ?? 0;
        const bufHandDeg = h.bufferHandRotation ?? h.handRotation ?? 0;
        const bufHandScale = h.bufferHandScale ?? h.handScale ?? 1;
        const bufHandIdx = h.handType === 'lower' ? 1 : h.handType === 'upper' ? 3 : 2;
        const rotation = (deg: number) =>
          (1 + deg / 180).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
        holdRows.push('buffer = {');
        holdRows.push(`  sheet = ${luaQuote(bufferSheetPath(project))},`);
        holdRows.push(`  cell_w = ${cellW},`);
        holdRows.push(`  cell_h = ${cellH},`);
        holdRows.push(`  scale = ${formatNumber(bufScale)},`);
        if (bufFrames > 1) {
          holdRows.push(`  frames = ${bufFrames},`);
          holdRows.push(`  anim_speed = ${formatNumber(bufFps / (1.5 * bufFrames))},`);
        }
        if (h.bufferHideMain) holdRows.push('  hide_main = true,');
        const hasBufOffset = h.bufferOffsetX !== undefined || h.bufferOffsetY !== undefined;
        const bufOffX = h.bufferOffsetX ?? h.offsetX ?? 0;
        const bufOffY = h.bufferOffsetY ?? h.offsetY ?? 0;
        if (hasBufOffset && (bufOffX !== (h.offsetX ?? 0) || bufOffY !== (h.offsetY ?? 0))) {
          holdRows.push(
            `  offset = { x = ${formatNumber(bufOffX)}, y = ${formatNumber(bufOffY)} },`,
          );
        }
        holdRows.push(`  weap_radius = ${bufRadius},`);
        holdRows.push(`  weap_rotation = ${rotation(bufRotation)},`);
        holdRows.push(`  weap_radial_rotation = ${formatNumber(h.weapRadialRotation ?? 1)},`);
        holdRows.push(`  hand = holds.PX_HANDS[${bufHandIdx}],`);
        holdRows.push(`  hand_type = ${bufHandIdx},`);
        holdRows.push(`  hand_radius = ${h.bufferHandRadius ?? h.handRadius ?? 10},`);
        holdRows.push(`  hand_rotation = ${rotation(bufHandDeg)},`);
        holdRows.push(`  hand_radial_rotation = ${formatNumber(h.handRadialRotation ?? 1)},`);
        holdRows.push('  hand_size = 60,');
        if (bufHandScale !== (h.handScale ?? 1)) {
          holdRows.push(`  hand_scale = ${formatNumber(bufHandScale)},`);
        }
        const hasBufHandOffset = h.bufferHandOffsetX !== undefined || h.bufferHandOffsetY !== undefined;
        const bufHandOffX = h.bufferHandOffsetX ?? h.handOffsetX ?? 0;
        const bufHandOffY = h.bufferHandOffsetY ?? h.handOffsetY ?? 0;
        if (
          hasBufHandOffset &&
          (bufHandOffX !== (h.handOffsetX ?? 0) || bufHandOffY !== (h.handOffsetY ?? 0))
        ) {
          holdRows.push(
            `  hand_offset = { x = ${formatNumber(bufHandOffX)}, y = ${formatNumber(bufHandOffY)} },`,
          );
        }
        if ((h.bufferDrawHand ?? h.drawHand) === false) holdRows.push('  draw_hand = false,');
        else if (h.drawHand === false && h.bufferDrawHand === true) holdRows.push('  draw_hand = true,');
        holdRows.push('},');
      }
    }
  }

  // Install function
  lines.push('  install = function(ctx)');
  if (carriesFuse) {
    // Synchronised digit-key (1..5 s) fuse sampler owned by `wfws_firing`.
    lines.push(`    firing.install_fuse(${fuseFallback})`);
  }
  if (usesMuzzleFlash && muzzleCfg) {
    const mf = muzzleCfg;
    const muzzleClamp = aimClampOf(project);
    const muzzleClampExpr = muzzleClamp
      ? `{ lo = ${formatNumber(Math.max(0, 0.5 - muzzleClamp.down / 180))}, hi = ${formatNumber(
          Math.min(1, 0.5 + muzzleClamp.up / 180),
        )} }`
      : null;
    if (usesMuzzleExplosion) {
      lines.push('    local function muzzle_burst(mx, my)');
      lines.push('      fx.burst{');
      lines.push('        x = mx, y = my,');
      for (const row of burstParamRows(mf.burst, '        ', 5)) {
        lines.push(row);
      }
      lines.push('      }');
      lines.push('    end');
    } else {
      const artMeta = muzzleParticleArtMeta(mf.art);
      const sheetExpr = usesMuzzleCustomSheet
        ? luaQuote(muzzleFlashSheetPath(project))
        : artMeta.isLuaExpr
          ? artMeta.bundlePath
          : luaQuote(artMeta.bundlePath);
      const startRgb = hexToRgb(mf.color);
      const hasEnd = mf.colorEnd.trim().length > 0;
      const endRgb = hasEnd ? hexToRgb(mf.colorEnd) : startRgb;
      lines.push('    local MUZZLE_POOL = particle.create{');
      lines.push(`      sheet = ${sheetExpr},`);
      lines.push(`      cell_w = ${Math.round(mf.cellW)}, cell_h = ${Math.round(mf.cellH)},`);
      if (mf.frames > 1) {
        lines.push(`      frames = ${Math.round(mf.frames)},`);
        if (mf.startFrame > 0) lines.push(`      start_frame = ${Math.round(mf.startFrame)},`);
        lines.push(`      play_mode = ${luaQuote(mf.playMode)}, fps = ${formatNumber(mf.fps)},`);
      }
      lines.push(`      speed = ${formatNumber(mf.speed)},`);
      lines.push(`      life = ${Math.round(mf.lifeFrames)}, life_jitter = ${formatNumber(mf.lifeJitter)},`);
      lines.push(
        `      scale_start = ${formatNumber(mf.scaleStart)}, scale_end = ${formatNumber(mf.scaleEnd)},`,
      );
      lines.push(
        `      alpha_start = ${formatNumber(mf.alphaStart)}, alpha_end = ${formatNumber(mf.alphaEnd)},`,
      );
      lines.push(
        `      rotate = ${luaQuote(mf.rotateMode)}, spin_min = ${formatNumber(mf.spinMin)}, spin_max = ${formatNumber(mf.spinMax)},`,
      );
      lines.push(
        `      gravity = ${formatNumber(mf.gravity)}, drag = ${formatNumber(mf.drag)},`,
      );
      lines.push(`      spread = ${formatNumber(mf.spreadDeg)}, jitter = ${formatNumber(mf.jitterPx)},`);
      lines.push(`      r = ${startRgb.r}, g = ${startRgb.g}, b = ${startRgb.b},`);
      if (hasEnd && !mf.rainbow) {
        lines.push(`      r_end = ${endRgb.r}, g_end = ${endRgb.g}, b_end = ${endRgb.b},`);
      }
      if (mf.rainbow) lines.push('      rainbow = true,');
      lines.push(`      blend = ${luaQuote(mf.blend)}, depth = ${luaDepthExpr(mf.depth)},`);
      lines.push(`      max_particles = ${Math.round(mf.maxParticles)},`);
      lines.push('    }');
    }
    const optPairs: string[] = [
      `forward = ${formatNumber(mf.forward)}`,
      `side = ${formatNumber(mf.side)}`,
      `lift = ${formatNumber(mf.lift)}`,
    ];
    if (!usesMuzzleExplosion) {
      optPairs.push(`count = ${Math.round(mf.count)}`);
      optPairs.push(`spread = ${formatNumber(mf.spreadDeg)}`);
      if (mf.angleOffsetDeg !== 0) {
        optPairs.push(`angle_offset = ${formatNumber(mf.angleOffsetDeg)}`);
      }
      optPairs.push(`speed = ${formatNumber(mf.speed)}`);
    }
    if (muzzleClampExpr) {
      optPairs.push(`aim_clamp = ${muzzleClampExpr}`);
    }
    if (!muzzleUseOnFire) {
      lines.push(`    local MUZZLE_OPTS = { ${optPairs.join(', ')} }`);
    } else {
      lines.push(
        `    particle.on_fire(${muzzleTargetName}, { weapon = ctx.id, msg = ${luaQuote(
          muzzleMsg,
        )}, ${optPairs.join(', ')} })`,
      );
    }
  }
  if (usesBeam && beamCfg) {
    const b = beamCfg;
    const { r, g, b: bl } = hexToRgb(b.color);
    const beamCore = beamSpritePath(project, 'core');
    const beamGlow = beamSpritePath(project, 'glow');
    const beamEnd = beamSpritePath(project, 'end');
    const beamOrb = beamSpritePath(project, 'orb');
    const chargeWav = beamSoundPath(project, 'charge');
    const launchWav = beamSoundPath(project, 'launch');
    const impactWav = beamSoundPath(project, 'impact');
    const beamClamp = aimClampOf(project);
    const dissipate = b.look === 'trail' && b.fadeMode === 'dissolve' ? 'fade' : b.fadeMode;
    const branches = b.look === 'ribbon' ? b.branches : 0;
    const core1 = b.tipWidth > 0 ? b.tipWidth : b.coreWidth;
    const glow1 = b.tipWidth > 0 ? Math.max(b.glowWidth, Math.round(b.tipWidth * 1.35)) : b.glowWidth;
    const targetsStr =
      !b.targets.mines && !b.targets.crates && !b.targets.objects && !b.targets.graves
        ? 'worms'
        : 'all';

    const holdFireFrames = Math.max(1, Math.round(project.hold?.fireFrames ?? 1));
    const holdFireFps = Math.max(1, Number(project.hold?.fireFps) || 15);
    const activeBeamTicks =
      Math.max(0, Math.round(b.growFrames)) + Math.max(0, Math.round(b.holdFrames));
    const beamFireTicks = Math.max(
      2,
      activeBeamTicks,
      Math.round(project.hold?.fireTicks ?? Math.ceil((holdFireFrames * 50) / holdFireFps)),
    );

    lines.push('    local BEAM = {');
    lines.push('      weapon = ctx.id,');
    lines.push(`      reach = ${luaQuote(b.growFrames > 0 ? 'progressive' : 'instant')},`);
    // When sequenced, `SEQ` owns the opening charge buffer (`first_delay_ms` / `intervals_ms[1]`)
    // so we don't double-buffer every pulse in the burst.
    if (b.bufferFrames > 0 && !usesFireSeqTimed) lines.push(`      buffer = ${b.bufferFrames},`);
    lines.push(`      live_aim = ${b.followAim ? 'true' : 'false'},`);
    if (b.growFrames > 0) {
      lines.push(`      grow = ${b.growFrames},`);
      if (b.growEase !== 'linear') lines.push(`      grow_ease = ${luaQuote(b.growEase)},`);
    }
    lines.push(`      hold = ${b.holdFrames},`);
    lines.push(`      fade = ${b.fadeFrames},`);
    lines.push(`      dissipate = ${luaQuote(dissipate)},`);
    lines.push(`      look = ${luaQuote(b.look)},`);
    lines.push(`      path = ${luaQuote(b.path)},`);
    if (b.path === 'arc') lines.push(`      bulge = ${formatNumber(b.bulge)},`);
    if (b.path === 'jagged') lines.push(`      noise = ${formatNumber(b.noise)},`);
    lines.push(`      points = ${b.points},`);
    if (branches > 0) lines.push(`      branches = ${branches},`);
    lines.push(`      core0 = ${formatNumber(b.coreWidth)}, core1 = ${formatNumber(core1)},`);
    lines.push(`      glow0 = ${formatNumber(b.glowWidth)}, glow1 = ${formatNumber(glow1)},`);
    lines.push(`      r = ${r}, g = ${g}, b = ${bl},`);
    if (b.rainbow) lines.push('      rainbow = true,');
    if (b.flicker) lines.push('      flicker = 0.25,');
    lines.push(`      depth = ${luaDepthExpr(b.depth)},`);
    lines.push(`      hits = ${luaQuote(b.hurtMode)},`);
    if (b.hurtMode === 'cone') {
      lines.push(`      width0 = ${formatNumber(b.muzzleWidth)},`);
      lines.push(`      cone_deg = ${formatNumber(Math.min(160, b.coneAngleDeg * 2))},`);
    } else if (b.hurtMode !== 'none') {
      const w = b.hurtMode === 'first' ? Math.min(64, b.width) : b.width;
      lines.push(`      width = ${formatNumber(w)},`);
    }
    if (b.hitCooldownFrames > 0) lines.push(`      hit_cooldown = ${b.hitCooldownFrames},`);
    lines.push(`      range = ${formatNumber(b.range)},`);
    if (!b.stopOnTerrain) lines.push('      stop_on_terrain = false,');
    if (b.hurtMode !== 'none') {
      lines.push(
        b.damageMax > b.damageMin
          ? `      damage = { ${b.damageMin}, ${b.damageMax} },`
          : `      damage = ${b.damageMin},`,
      );
      if (beamPoison > 0) lines.push(`      poison = ${beamPoison},`);
      if (b.interact) {
        lines.push('      interact = "hit",');
        if (b.push > 0) lines.push(`      push = ${formatNumber(b.push)},`);
        lines.push(`      kind = ${luaQuote(b.kind)},`);
      } else {
        lines.push('      interact = "burn",');
        if ((b.burnPush ?? 0) > 0) lines.push(`      burn_push = ${formatNumber(b.burnPush!)},`);
        if (b.push > 0) lines.push(`      push = ${formatNumber(b.push)},`);
        if ((b.burnPush ?? 0) > 0 || b.push > 0) lines.push(`      kind = ${luaQuote(b.kind)},`);
      }
      if (targetsStr === 'worms') lines.push('      targets = "worms",');
      if (!b.spareShooter) lines.push('      spare_shooter = false,');
      if (b.triggerMines) lines.push('      trigger_mines = true,');
      if (usesElectricBeam && usesTazeMine) {
        lines.push('      taze_mines = true,');
        lines.push('      on_taze_mine = function(m, w) taze_mine.taze(m, { owner = w }) end,');
      }
    }
    const cutShape = b.cutShape ?? 'circle';
    if (b.terrainCut) {
      if (cutShape === 'circle') {
        if (b.cutRadius > 0) lines.push(`      cut = ${b.cutRadius},`);
      } else {
        lines.push(`      cut_shape = ${luaQuote(cutShape)},`);
      }
    }
    if (b.fire?.enabled) {
      const bf = b.fire;
      lines.push(
        `      fire = { mode = ${luaQuote(bf.mode)}, count = ${Math.max(1, Math.round(bf.count))}, duration = ${Math.max(200, Math.round(bf.durationMs))}, damage = ${Math.max(0, Math.round(bf.damage))}, step = ${Math.max(12, Math.round(bf.step))} },`,
      );
    }
    if (b.impactSparks) lines.push('      sparks = true,');
    if (b.hitBranches) lines.push('      hit_branches = true,');
    if (b.standoff > 0) lines.push(`      standoff = ${formatNumber(b.standoff)},`);
    if (b.offsetX !== 0 || b.offsetY !== 0) {
      lines.push(`      offset = { x = ${formatNumber(b.offsetX)}, y = ${formatNumber(b.offsetY)} },`);
    }
    if (beamCore) lines.push(`      sprite = ${luaQuote(beamCore)},`);
    if (beamGlow) lines.push(`      glow_sprite = ${luaQuote(beamGlow)},`);
    if (beamEnd) lines.push(`      end_sprite = ${luaQuote(beamEnd)},`);
    if (beamOrb) lines.push(`      orb_sprite = ${luaQuote(beamOrb)},`);
    if (!usesFireSeqTimed) {
      if (chargeWav) lines.push(`      charge_sound = ${luaQuote(chargeWav)},`);
      else if (b.chargeSound.id > 0) lines.push(`      charge_sound = ${b.chargeSound.id},`);
    }
    if (launchWav) lines.push(`      sound = ${luaQuote(launchWav)},`);
    else if (b.launchSound.id > 0) lines.push(`      sound = ${b.launchSound.id},`);
    if (impactWav) lines.push(`      impact_sound = ${luaQuote(impactWav)},`);
    else if (b.impactSound.id > 0) lines.push(`      impact_sound = ${b.impactSound.id},`);
    if (beamClamp) {
      const lo = Math.max(0, 0.5 - beamClamp.down / 180);
      const hi = Math.min(1, 0.5 + beamClamp.up / 180);
      lines.push(`      aim_clamp = { lo = ${formatNumber(lo)}, hi = ${formatNumber(hi)} },`);
    }
    const beamHasJitter =
      usesAimLayer &&
      usesFireSeqTimed &&
      (project.fireSequence?.spreadDeg ?? 0) > 0 &&
      (project.fireSequence?.burstSize ?? 1) <= 1;
    if (!usesFireSeqTimed && usesAimLayer && (usesBufferArt || usesFiringArt) && b.bufferFrames > 0) {
      lines.push('      on_buffer = function(w, t) sb.hold_trigger(w, "buffer", t) end,');
    }
    if ((usesAimLayer && usesFiringArt) || beamHasJitter || muzzleDirectBeam) {
      const discParts: string[] = [];
      if ((usesAimLayer && usesFiringArt) || beamHasJitter) {
        discParts.push(
          beamHasJitter
            ? `sb.hold_trigger(w, "fire", ${beamFireTicks}, b and b.jitter_rad)`
            : `sb.hold_trigger(w, "fire", ${beamFireTicks})`,
        );
      }
      if (muzzleDirectBeam) {
        discParts.push(`particle.trigger(${muzzleTargetName}, w, MUZZLE_OPTS)`);
      }
      lines.push(
        `      on_discharge = function(${beamHasJitter ? 'w, b' : 'w'}) ${discParts.join('; ')} end,`,
      );
    }
    if (usesAimLayer && (usesFiringArt || usesBufferArt || beamHasJitter)) {
      lines.push(
        '      on_end = function(w, _, interrupted) if interrupted then sb.hold_trigger(w, "stop") end end,',
      );
    }
    if (usesElectricBeam) {
      lines.push(
        '      on_before_hit = function(o) if o and o.kind == "worm" then zap.set_message_electric(20, 0, -4, true, 2) end end,',
      );
    }
    if (b.preBuffer?.enabled) {
      const pb = b.preBuffer;
      const pbParts: string[] = [
        `show_beam = ${pb.showBeam ? 'true' : 'false'}`,
        `show_orb = ${pb.showOrb ? 'true' : 'false'}`,
      ];
      if (pb.showOrb) {
        if (pb.orbScale !== 1) pbParts.push(`orb_scale = ${formatNumber(pb.orbScale)}`);
        if (pb.orbMotes !== 6) pbParts.push(`orb_motes = ${Math.round(pb.orbMotes)}`);
      }
      if (pb.range > 0) pbParts.push(`range = ${Math.round(pb.range)}`);
      pbParts.push(`stop_on_terrain = ${pb.stopOnTerrain ? 'true' : 'false'}`);
      pbParts.push(`reach = ${luaQuote(pb.reach)}`);
      if (pb.reach === 'converge') {
        pbParts.push(`converge_spread = ${formatNumber(pb.convergeSpread)}`);
      }
      pbParts.push(`path = ${luaQuote(pb.path)}`);
      if (pb.path === 'arc') pbParts.push(`bulge = ${formatNumber(pb.bulge)}`);
      if (pb.path === 'jagged') pbParts.push(`noise = ${formatNumber(pb.noise)}`);
      pbParts.push(`points = ${Math.round(pb.points)}`);
      pbParts.push(`core_width = ${formatNumber(pb.coreWidth)}`);
      pbParts.push(`tip_width = ${formatNumber(pb.tipWidth)}`);
      pbParts.push(`glow_width = ${formatNumber(pb.glowWidth)}`);
      pbParts.push(`end_width_scale = ${formatNumber(pb.endWidthScale)}`);
      if (pb.color.trim()) {
        const pbRgb = hexToRgb(pb.color);
        pbParts.push(`r = ${pbRgb.r}, g = ${pbRgb.g}, b = ${pbRgb.b}`);
      }
      if (pb.rainbow) pbParts.push('rainbow = true');
      pbParts.push(`alpha_start = ${formatNumber(pb.alphaStart)}`);
      pbParts.push(`alpha_end = ${formatNumber(pb.alphaEnd)}`);
      pbParts.push(`pulse = ${formatNumber(pb.pulse)}`);
      if (pb.flicker > 0) pbParts.push(`flicker = ${formatNumber(pb.flicker)}`);
      if (pb.artStyle !== 'inherit') {
        const paths = BEAM_ART_STYLE_PATHS[pb.artStyle];
        pbParts.push(`sprite = ${luaQuote(paths.core)}`);
        pbParts.push(`glow_sprite = ${luaQuote(paths.glow)}`);
        pbParts.push(`orb_sprite = ${luaQuote(paths.orb)}`);
      }
      if (pb.depth !== 'inherit') {
        pbParts.push(`depth = ${luaDepthExpr(pb.depth)}`);
      }
      lines.push(`      pre_buffer = { ${pbParts.join(', ')} },`);
    }
    if (usesBeamExplosion && explosionEffect) {
      lines.push(`      impact_radius = ${Math.max(6, Math.round(explosionEffect.radius))},`);
      lines.push('      on_impact = function(ex, ey, w)');
      for (const row of emitExplosionEffectLines({
        e: explosionEffect,
        xExpr: 'ex',
        yExpr: 'ey',
        ownerExpr: 'w',
        indent: '        ',
        usesExplosionSound: false,
        usesElectric: usesElectricBeamExplosion,
        usesTazeMine,
        isNativeOverlay: false,
      })) {
        lines.push(row);
      }
      lines.push('      end,');
    } else if (usesBeamImpactBurst && b.impactBurst) {
      const ib = b.impactBurst;
      const ibRgb = hexToRgb(ib.color?.trim() ? ib.color : b.color);
      lines.push(`      impact_radius = ${Math.max(6, Math.round(ib.radius))},`);
      const ibParts: string[] = [
        'x = ex, y = ey, owner = w',
        `radius = ${Math.max(6, Math.round(ib.radius))}`,
        `r = ${ibRgb.r}, g = ${ibRgb.g}, b = ${ibRgb.b}`,
        'smoke = false',
      ];
      if (ib.style !== 'classic') ibParts.push(`style = ${luaQuote(ib.style)}`);
      if (ib.shape !== 'ring') {
        ibParts.push(`shape = ${luaQuote(ib.shape)}`);
        if (ib.shape !== 'none') {
          if (ib.starPoints !== 5) ibParts.push(`points = ${ib.starPoints}`);
          if (ib.shape === 'spin_star') ibParts.push(`spin = ${formatNumber(ib.spin)}`);
        }
      }
      const ibGlow = burstGlowExpr(ib.centerGlow, ib.shape);
      if (ibGlow) ibParts.push(`glow = ${ibGlow}`);
      if (ib.waExplosion) ibParts.push('wa_explosion = true');
      if (ib.rebufferMode === 'none') {
        ibParts.push('rebuffer = false');
      } else {
        const rbAt = Math.max(2, Math.round(ib.rebufferAt));
        const rbMode = ib.rebufferMode !== 'px' ? `, mode = ${luaQuote(ib.rebufferMode)}` : '';
        ibParts.push(
          `rebuffer = { at = ${rbAt}${rbMode}, noise = 1.6, r = ${ibRgb.r}, g = ${ibRgb.g}, b = ${ibRgb.b}, fade = ${ib.rebufferMode === 'px' ? '-0.85' : '0.65'} }`,
        );
      }
      lines.push(`      on_impact = function(ex, ey, w) fx.burst{ ${ibParts.join(', ')} } end,`);
    }
    lines.push('    }');
    lines.push('');
  }
  const needsOnMineHook =
    usesMineLaunch &&
    (usesMineEmitter ||
      usesMineTrail ||
      usesMineAura ||
      (!!usesExplosionEffect && !!explosionEffect) ||
      !!explosionSoundPath);
  if (usesMineLaunch && mineRows) {
    lines.push('    local MINE = {');
    if (usesFireSeqNative && muzzleDirectNativeSeq) {
      lines.push(`      on_shot = function(_, w) particle.trigger(${muzzleTargetName}, w, MUZZLE_OPTS) end,`);
    }
    if (usesFireSeqNative && fireSeqCfg) {
      if (shotSoundPath) {
        const shotEvery = Math.max(1, Math.round(customSounds?.shotEvery ?? 1));
        const shotPriority = Math.max(0, Math.round(customSounds?.shotPriority ?? 8));
        const sParts = [`path = ${luaQuote(shotSoundPath)}`];
        if (shotEvery > 1) sParts.push(`every = ${shotEvery}`);
        if (shotPriority !== 8) sParts.push(`priority = ${shotPriority}`);
        lines.push(`      sound = { ${sParts.join(', ')} },`);
      }
      const shotClamp = aimClampOf(project);
      if (shotClamp) {
        const lo = Math.max(0, 0.5 - shotClamp.down / 180);
        const hi = Math.min(1, 0.5 + shotClamp.up / 180);
        lines.push(`      aim_clamp = { lo = ${formatNumber(lo)}, hi = ${formatNumber(hi)} },`);
      }
    }
    for (const row of mineRows.header) lines.push(row);
    if (mineRows.launch.length > 0) {
      lines.push(`      mine = { ${mineRows.launch.join(', ')} },`);
    }
    lines.push('    }');
    lines.push('');
  }
  if (usesActorBase && actorBaseCfg) {
    emitActorBaseConfigTable(lines, project, actorBaseCfg, {
      silencesMainBlast,
      bundleWeapons: opts?.bundleWeapons,
    });
    lines.push('');
  }
  if (usesFireSequence && fireSeqCfg) {
    const f = fireSeqCfg;
    const shotClamp = aimClampOf(project);
    const shotSound = shotSoundPath
      ? {
          path: shotSoundPath,
          every: Math.max(1, Math.round(customSounds?.shotEvery ?? 1)),
          priority: Math.max(0, Math.round(customSounds?.shotPriority ?? 8)),
        }
      : null;
    if (mineRows) {
      if (usesFireSeqNative) {
        // Insert native-burst options into MINE right after `local MINE = {` when needed
      }
    }
    const pushSharedFiringRows = (target: string[]) => {
      target.push('      weapon = ctx.id,');
      target.push(`      speed = ${formatNumber(f.speed)},`);
      if (f.standoff > 0) target.push(`      standoff = ${formatNumber(f.standoff)},`);
      if (f.offsetX !== 0 || f.offsetY !== 0) {
        target.push(
          `      offset = { x = ${formatNumber(f.offsetX)}, y = ${formatNumber(f.offsetY)} },`,
        );
      }
      if (f.mode === 'missiles') {
        if (effectiveSeqFuseMode === 'aim') {
          target.push('      fuse = "aim",');
        } else if (effectiveSeqFuseMode === 'fixed' && f.fuseFixedMs > 0) {
          target.push(`      fuse = ${Math.round(f.fuseFixedMs)},`);
        }
        if (f.explodeOnSpace) {
          target.push('      explode_on_space = true,');
        }
        if (f.homing.enabled) {
          const hParts = [
            `speed = ${formatNumber(f.homing.speed)}`,
            `turn = ${formatNumber(f.homing.turn)}`,
            `frames = ${Math.max(1, Math.round(f.homing.frames))}`,
          ];
          if (f.homing.delay > 0) hParts.push(`delay = ${Math.round(f.homing.delay)}`);
          if (f.homing.sound > 0) hParts.push(`sound = ${Math.round(f.homing.sound)}`);
          if (f.homing.perShotTarget) hParts.push('per_shot_target = true');
          target.push(`      homing = { ${hParts.join(', ')} },`);
        }
      } else {
        const aParts: string[] = [];
        if (f.actorSprite.trim()) aParts.push(`sprite = ${luaQuote(f.actorSprite.trim())}`);
        aParts.push(`gravity = ${f.actorGravity ? 'true' : 'false'}`);
        aParts.push(`collide = ${f.actorCollide ? 'true' : 'false'}`);
        aParts.push(`persist = ${f.actorPersist ? 'true' : 'false'}`);
        target.push(`      actor = { ${aParts.join(', ')} },`);
      }
      if (shotSound) {
        const sParts = [`path = ${luaQuote(shotSound.path)}`];
        if (shotSound.every > 1) sParts.push(`every = ${shotSound.every}`);
        if (shotSound.priority !== 8) sParts.push(`priority = ${shotSound.priority}`);
        target.push(`      sound = { ${sParts.join(', ')} },`);
      }
      if (shotClamp) {
        const lo = Math.max(0, 0.5 - shotClamp.down / 180);
        const hi = Math.min(1, 0.5 + shotClamp.up / 180);
        target.push(`      aim_clamp = { lo = ${formatNumber(lo)}, hi = ${formatNumber(hi)} },`);
      }
    };

    if (usesFireSeqNative && !usesBeam && !usesMineLaunch && !usesActorBase) {
      lines.push('    local PAYLOAD = {');
      if (muzzleDirectNativeSeq) {
        lines.push(`      on_shot = function(_, w) particle.trigger(${muzzleTargetName}, w, MUZZLE_OPTS) end,`);
      }
      pushSharedFiringRows(lines);
      lines.push('    }');
    } else if (usesFireSeqTimed) {
      const holdFireFrames = Math.max(1, Math.round(project.hold?.fireFrames ?? 1));
      const holdFireFps = Math.max(1, Number(project.hold?.fireFps) || 15);
      const seqFireTicks = Math.max(
        2,
        Math.round(project.hold?.fireTicks ?? Math.ceil((holdFireFrames * 50) / holdFireFps)),
      );
      const customSchedule = parseCustomIntervalsMs(f.customIntervalsMs);
      const beamSched = usesBeam && beamCfg ? computeBeamSequenceSchedule(beamCfg, f) : null;
      const seqBeamActiveTicks =
        usesBeam && beamCfg
          ? Math.max(0, Math.round(beamCfg.growFrames)) + Math.max(0, Math.round(beamCfg.holdFrames))
          : 0;
      lines.push('    local SEQ = {');
      if (!usesBeam && !usesMineLaunch && !usesActorBase && f.mode === 'actors') lines.push('      mode = "actors",');
      lines.push(`      count = ${Math.max(1, Math.round(f.count))},`);
      if (beamSched) {
        if (beamSched.emittedIntervalsMs) {
          lines.push(`      intervals_ms = { ${beamSched.emittedIntervalsMs.join(', ')} },`);
        } else {
          if (beamSched.firstWaitFrames > 0) {
            lines.push(`      first_delay_ms = ${beamSched.firstWaitFrames * 20},`);
          }
          lines.push(
            `      interval_ms = ${Math.max(20, Math.round(f.intervalMs) + beamSched.anchorPadFrames * 20)},`,
          );
        }
        if (seqBeamActiveTicks > 0) {
          lines.push(`      tail_frames = ${seqBeamActiveTicks},`);
        }
      } else if (customSchedule.length > 0) {
        lines.push(`      intervals_ms = { ${customSchedule.join(', ')} },`);
      } else {
        if (f.firstDelayMs > 0) lines.push(`      first_delay_ms = ${Math.round(f.firstDelayMs)},`);
        lines.push(`      interval_ms = ${Math.max(20, Math.round(f.intervalMs))},`);
      }
      if (f.burstSize > 1) lines.push(`      burst_size = ${Math.round(f.burstSize)},`);
      if (f.spreadDeg > 0) lines.push(`      spread_deg = ${formatNumber(f.spreadDeg)},`);
      if (!usesBeam && (f.spreadX > 0 || f.spreadY > 0)) {
        lines.push(
          `      spread = { x = ${formatNumber(f.spreadX)}, y = ${formatNumber(f.spreadY)} },`,
        );
      }
      if (!f.liveAim) lines.push('      live_aim = false,');
      if (f.cancelOnWeaponChange || f.mode === 'actors' || usesBeam || usesActorBase) {
        lines.push('      cancel_weapon = ctx.id,');
      }
      if (!usesBeam && !usesMineLaunch && !usesActorBase && f.scaleByPower) lines.push('      scale_by_power = true,');
      if (usesBeam && beamCfg) {
        lines.push('      weapon = ctx.id,');
        const seqChargeWav = beamSoundPath(project, 'charge');
        const seqChargeId = beamCfg.chargeSound.id;
        const onBufParts: string[] = [];
        if (seqChargeWav) {
          onBufParts.push(`wa.sound.play(w, ${luaQuote(seqChargeWav)}, 8)`);
        } else if (seqChargeId > 0) {
          onBufParts.push(`wa.sound.play(w, ${seqChargeId}, 8)`);
        }
        onBufParts.push('firing.beam_buffer(w, t, BEAM)');
        if (usesAimLayer && (usesBufferArt || usesFiringArt)) {
          onBufParts.push('sb.hold_trigger(w, "buffer", t)');
        }
        if (onBufParts.length > 0) {
          lines.push(`      on_buffer = function(w, t) ${onBufParts.join('; ')} end,`);
        }
        if (shotSound) {
          const sParts = [`path = ${luaQuote(shotSound.path)}`];
          if (shotSound.every > 1) sParts.push(`every = ${shotSound.every}`);
          if (shotSound.priority !== 8) sParts.push(`priority = ${shotSound.priority}`);
          lines.push(`      sound = { ${sParts.join(', ')} },`);
        }
        if (muzzleDirectSeq) {
          lines.push(`      on_shot = function(_, w) particle.trigger(${muzzleTargetName}, w, MUZZLE_OPTS) end,`);
        }
        lines.push('      fire_fn = function(shot_ev) firing.beam(shot_ev, BEAM) end,');
      } else if (usesMineLaunch || usesActorBase) {
        lines.push('      weapon = ctx.id,');
        if (usesAimLayer && usesBufferArt) {
          lines.push('      on_buffer = function(w, t) sb.hold_trigger(w, "buffer", t) end,');
        }
        if ((usesAimLayer && usesFiringArt) || muzzleDirectSeq) {
          const shotParts: string[] = [];
          if (usesAimLayer && usesFiringArt) {
            shotParts.push(`sb.hold_trigger(w, "fire", ${seqFireTicks})`);
          }
          if (muzzleDirectSeq) {
            shotParts.push(`particle.trigger(${muzzleTargetName}, w, MUZZLE_OPTS)`);
          }
          lines.push(`      on_shot = function(_, w) ${shotParts.join('; ')} end,`);
        }
        if (shotSound) {
          const sParts = [`path = ${luaQuote(shotSound.path)}`];
          if (shotSound.every > 1) sParts.push(`every = ${shotSound.every}`);
          if (shotSound.priority !== 8) sParts.push(`priority = ${shotSound.priority}`);
          lines.push(`      sound = { ${sParts.join(', ')} },`);
        }
        if (shotClamp) {
          const lo = Math.max(0, 0.5 - shotClamp.down / 180);
          const hi = Math.min(1, 0.5 + shotClamp.up / 180);
          lines.push(`      aim_clamp = { lo = ${formatNumber(lo)}, hi = ${formatNumber(hi)} },`);
        }
        if (usesMineLaunch) {
          lines.push('      fire_fn = function(shot_ev) firing.mines(shot_ev, MINE) end,');
        } else {
          lines.push('      fire_fn = function(shot_ev) actor.spawn(ACTOR, shot_ev) end,');
        }
      } else {
        if (usesAimLayer && usesBufferArt) {
          lines.push('      on_buffer = function(w, t) sb.hold_trigger(w, "buffer", t) end,');
        }
        if ((usesAimLayer && usesFiringArt) || muzzleDirectSeq) {
          const shotParts: string[] = [];
          if (usesAimLayer && usesFiringArt) {
            shotParts.push(`sb.hold_trigger(w, "fire", ${seqFireTicks})`);
          }
          if (muzzleDirectSeq) {
            shotParts.push(`particle.trigger(${muzzleTargetName}, w, MUZZLE_OPTS)`);
          }
          lines.push(`      on_shot = function(_, w) ${shotParts.join('; ')} end,`);
        }
        pushSharedFiringRows(lines);
      }
      lines.push('    }');
    }
    if (!usesFireSeqNative || (!usesMineLaunch && !usesActorBase)) lines.push('');
  }
  if (usesZap) {
    // `px.electric`'s damage module uses `wa` at load (its depth, sheets and
    // loop sound), so it can only be required here. Assigning the outer local
    // is what the callbacks and `stamp_hit` read.
    lines.push('    zap = require("wf-lib/electric/damage")');
  }
  if (usesTazeMine) {
    lines.push('    taze_mine = require("wf-lib/electric/taze_mine")');
  }
  if (usesEffectsSdk) {
    // px_effects draws through a hidden driver actor, so it has to be installed
    // before a round can explode or an emitter can tick; `trail = true` also
    // installs the ribbon module the trail block below samples with.
    //
    // The burst goes in front (`wa.depth.FRONT`), not on the SDK's `EFFECTS`
    // band: in `effect` mode WA's own blast animation is drawn over that band,
    // so the ring only surfaced once the boom had played out, a second later,
    // by which time the envelope was nearly gone. Worms and the whole blast are
    // what it should cover; the smoke stays on its own band behind it.
    // Either ribbon card installs the shared sampler and draw callback.
    const sdkTrail = usesRibbonTrail || emitterRibbon || usesAirstrikeStrafeTrail;
    const usesWaExplosionFx =
      (usesExplosionEffect && !!explosionEffect?.waExplosion) ||
      (usesBeamExplosion && !!explosionEffect?.waExplosion) ||
      (usesCollisionImpactFx && !!collisionCfg?.impact.waExplosion) ||
      (usesMuzzleExplosion && !!muzzleCfg?.burst.waExplosion) ||
      (usesPlaneCrashFx && !!airstrikeCfg?.plane.boomFxBurst?.waExplosion) ||
      (usesBeamImpactBurst && !!beamCfg?.impactBurst?.waExplosion) ||
      armaBeamFlags.usesWaExplosion ||
      actorBeamFlags.usesWaExplosion;
    const muzzleOnlyBurst =
      usesMuzzleExplosion &&
      !usesExplosionEffect &&
      !usesBeamExplosion &&
      !usesBeamImpactBurst;
    const burstDepth = muzzleOnlyBurst ? muzzleCfg!.burst.depth : 'FRONT';
    const waExpPart = usesWaExplosionFx ? ', wa_explosion = true' : '';
    lines.push(
      `    fx.install{ trail = ${sdkTrail ? 'true' : 'false'}${waExpPart}, depth = { burst = ${luaDepthExpr(burstDepth)} } }`,
    );
  }
  if (usesCollisionClusters) {
    lines.push('    local impact_carriers = {}');
  }
  if (usesEmitter) {
    emitEmitterBlock(lines, emitter!, {
      anchor: emitterAnchor,
      usesAim: emitterUsesAim,
      usesRound: emitterUsesRound,
      usesPlane: emitterUsesPlane,
      carries: emitterCarries,
      projectileExclusive: emitterProjectileExclusive,
      roundOk: emitterRoundOk,
      keepWhileFiring: !!project.hold?.keepWhileFiring,
      airstrikeMissile: usesAirstrikeMissile,
      isMine: isMine || usesActorBase,
      usesImpactCarriers: usesCollisionClusters,
    });
  }
  const pushTrailSpecTable = (t: NonNullable<WeaponProject['ribbonTrail']>) => {
    const { r, g, b } = hexToRgb(t.color);
    const max = Math.max(2, Math.round(t.max));
    const every = Math.max(1, Math.round(t.every));
    const vanish = Math.max(1, Math.round(t.vanish));
    lines.push('    local TRAIL = {');
    lines.push(`      max = ${max}, every = ${every}, vanish = ${vanish},`);
    lines.push(`      core_w = ${formatNumber(Math.max(0, t.coreWidth))},`);
    lines.push(`      glow_w = ${formatNumber(Math.max(0, t.glowWidth))},`);
    if (t.noise > 0) lines.push(`      noise = ${formatNumber(Math.max(0, t.noise))},`);
    if (t.style && t.style !== 'classic') lines.push(`      style = ${luaQuote(t.style)},`);
    if (t.mode && t.mode !== 'electric') lines.push(`      mode = ${luaQuote(t.mode)},`);
    if (t.rainbow) lines.push('      rainbow = true,');
    lines.push(`      r = ${r}, g = ${g}, b = ${b},`);
    lines.push('    }');
  };
  if ((usesMineTrail || usesActorTrail) && ribbonTrail) {
    pushTrailSpecTable(ribbonTrail);
  }
  if (usesAirstrike && airstrikeCfg) {
    emitAirstrikeInstallBlock(lines, project, airstrikeCfg, {
      emitterUsesPlane,
      usesPlaneCrashFx,
      usesPlaneCrashTaze,
      usesTazeMine,
    });
  }
  if (usesArmageddon) {
    emitArmageddonInstallBlock(lines, project, opts?.bundleWeapons ?? []);
  }
  if (usesHoldLocal) {
    // With the aiming manager the table is built by `sb.hold`, which returns the
    // engine's key set and attaches the quad layer (the aim poses, the held art
    // on WA's firing frames, and the firing role).
    lines.push(usesAimLayer ? '    local hold = sb.hold(ctx, {' : '    local hold = {');
    for (const row of holdRows) lines.push(`      ${row}`);
    lines.push(usesAimLayer ? '    })' : '    }');
  }
  // Carried prologue (M3): the install-time locals and helpers the hooks close
  // over. They go after every generated install-time statement, so a carried
  // helper that calls a library the panel installed (`fx.burst`, `zap.hurt`) runs
  // against an installed library, and before the claim, because the claim's hook
  // bodies are the only thing that needs them.
  if (carriedPrologue.length) {
    lines.push(`    ${NOT_GENERATED_OPEN}`);
    lines.push('    -- Carried from the source bundle: the install-time locals its hooks close over.');
    for (const block of carriedPrologue) {
      lines.push(...reindentCode(block.text, '    '));
    }
    lines.push(`    ${NOT_GENERATED_CLOSE}`);
    lines.push('');
  }

  if (watchesClusterBits) {
    lines.push('    local BIT_BOOM_LIVE = {}');
    lines.push('    local BIT_BOOM_IDS = {}');
    lines.push('    local BIT_BOOM_SEEN = {}');
    lines.push('    local BIT_BOOM_DONE = {}');
    lines.push('    local BIT_BOOM_FRAME = -1');
    if (!builderIdentity) {
      lines.push('    local BIT_BOOM_MAIN');
    }
    lines.push('    local function bit_boom_worm()');
    lines.push('      local first');
    lines.push('      for _, w in ipairs(wa.worms.all()) do');
    lines.push('        if w.turn then return w end');
    lines.push('        if not first and w.hp > 0 then first = w end');
    lines.push('      end');
    lines.push('      return first');
    lines.push('    end');
  }
  if ((watchesClusterBits || usesMineLaunch || usesActorBase) && usesExplosionEffect && explosionEffect) {
    lines.push('    local function trigger_explosion_fx(x, y, owner)');
    for (const row of emitExplosionEffectLines({
      e: explosionEffect,
      xExpr: 'x',
      yExpr: 'y',
      ownerExpr: 'owner',
      indent: '      ',
      usesExplosionSound,
      usesElectric: usesElectricBlast,
      usesTazeMine,
      isNativeOverlay: !usesActorBase,
    })) {
      lines.push(row);
    }
    lines.push('    end');
    lines.push('');
  }
  if (usesLuaFirePayload) {
    const fc = project.fireConfig!;
    const luaFireCount = Math.max(0, Math.round(fc.spread_generations ?? 10));
    const luaFireDuration = Math.max(200, Math.round(fc.burn_time_ms ?? 1500));
    const luaFireUpPower = Math.max(0, Math.round(fc.up_power ?? 100));
    const luaFireDamage = Math.max(0, Math.round(fc.damage ?? 20));
    const luaFireDecay = fc.decay_mode === 'at_turn_start' ? 'at_turn_start' : 'instant';
    lines.push('    local function spawn_payload_fire(x, y, owner)');
    lines.push('      if owner and wa.fire and wa.fire.spawn then');
    lines.push('        wa.fire.spawn({');
    lines.push('          owner = owner,');
    lines.push('          x = x,');
    lines.push('          y = y,');
    lines.push('          vx = 0,');
    lines.push('          vy = 4,');
    lines.push(`          count = ${luaFireCount},`);
    lines.push(`          duration = ${luaFireDuration},`);
    lines.push(`          up_power = ${luaFireUpPower},`);
    lines.push(`          damage = ${luaFireDamage},`);
    lines.push(`          decay_mode = ${luaQuote(luaFireDecay)},`);
    lines.push('        })');
    lines.push('      end');
    lines.push('    end');
    lines.push('');
  }

  if (usesMineAura || usesActorAura) {
    lines.push('    local AURA');
  }
  if (usesOwnerRide) {
    lines.push('    local RIDE');
  }
  if (usesMineLaunch && needsOnMineHook) {
    emitOnMineSpawnedHelper(lines, {
      forwardDeclared: false,
      usesMineEmitter,
      usesMineTrail,
      usesMineAura,
      usesExplosionEffect: !!usesExplosionEffect && !!explosionEffect,
      explosionSoundPath: usesExplosionSound ? explosionSoundPath : null,
      explosionSoundPriority: Math.max(0, Math.round(customSounds?.explosionPriority ?? 10)),
    });
    lines.push('    MINE.on_mine = on_mine_spawned');
    lines.push('');
  }
  if (usesActorBase && actorBaseCfg) {
    emitActorBaseHooks(lines, project, actorBaseCfg, {
      usesActorEmitter,
      usesActorTrail,
      usesActorAura,
      usesExplosionEffect: !!usesExplosionEffect && !!explosionEffect,
      explosionSoundPath: usesExplosionSound ? explosionSoundPath : null,
      explosionSoundPriority: Math.max(0, Math.round(customSounds?.explosionPriority ?? 10)),
    });
  }
  if (opts?.mapOnly && usesActorBase && actorBaseCfg) {
    const mapCfg = mergeActorMapConfig(actorBaseCfg.map);
    const returnIdx = lines.lastIndexOf('return {');
    const installIdx = lines.lastIndexOf('  install = function(ctx)');
    if (returnIdx < 0 || installIdx < 0) {
      throw new Error('map actor module could not find its install function');
    }
    const preamble = lines.slice(0, returnIdx);
    const body = lines.slice(installIdx + 1);
    const mapSprites = actorMapPackSprites(project, actorBaseCfg);
    const mapSounds = actorMapPackSounds(actorBaseCfg);
    if (mapSprites.length > 0 || mapSounds.length > 0) {
      const parts: string[] = [];
      if (mapSprites.length > 0) {
        parts.push(`sprites = { ${mapSprites.map(luaQuote).join(', ')} }`);
      }
      if (mapSounds.length > 0) {
        parts.push(`sounds = { ${mapSounds.map(luaQuote).join(', ')} }`);
      }
      body.unshift(`    wa.assets.load{ ${parts.join(', ')} }`);
    }
    if (usesActorAura && contactAuraCfg) {
      if (usesElectricAura && !body.some((l) => l.includes('wf-lib/electric/damage'))) {
        body.push('    zap = require("wf-lib/electric/damage")');
      }
      emitContactAuraLines(body, {
        contactAuraCfg,
        usesCustomAuraAttach: true,
        builderIdentity,
        usesElectricAura,
      });
    }
    body.push('    map_actor.install{');
    body.push(`      kind = ${luaQuote(actorMapKindId(project))},`);
    body.push(`      label = ${luaQuote(mapCfg.label.trim() || project.name || project.id)},`);
    if (mapCfg.clearWith) body.push(`      clear_with = ${luaQuote(mapCfg.clearWith)},`);
    body.push(`      default_health = ${actorMapDefaultHealth(project)},`);
    body.push(`      default_team = ${luaQuote(mapCfg.team)},`);
    body.push(`      default_facing = ${luaQuote(mapCfg.facing)},`);
    body.push('      spawn = function(inst)');
    body.push('        return actor.spawn(ACTOR, {');
    body.push('          map = true,');
    body.push('          x = inst.x, y = inst.y, vx = 0, vy = 0,');
    body.push('          facing = inst.facing,');
    body.push('          worm = inst.owner,');
    body.push('          owner = inst.owner or "none",');
    body.push('          alliance = inst.alliance,');
    body.push('          team = inst.team,');
    body.push('          hp = inst.health,');
    body.push('        })');
    body.push('      end,');
    body.push('    }');
    body.push('  end,');
    body.push('}');
    body.push('');
    return [...preamble, 'return {', '  install = function(ctx)', ...body].join('\n');
  }
  lines.push(extraAssignments.length > 0 ? '    local rec = {' : '    wa.weapons.replace{');
  lines.push(`      name = ${luaQuote(project.name)},`);
  const wepPath = wepBundlePath(project);
  if (wepPath && !usesFireSeqNative) {
    // `wep` and `copy_from` are mutually exclusive. The .wep supplies the
    // complete native record; the tables below only carry edits.
    lines.push(`      wep = ${luaQuote(wepPath)},`);
  } else if (usesBeam && rawDonorMeta && rawDonorMeta.family !== 'gun') {
    lines.push('      copy_from = "stock.handgun",');
  } else if (usesFireSeqNative && project.fireType !== 'hitscan' && project.fireType !== 'beam') {
    // Native sequential burst uses a WA gun record (`gun.bullets` + `shot_interval_ms`)
    // for timing & interruption while the missile payload moves into `projectile = { ... }`.
    lines.push('      copy_from = "stock.minigun",');
  } else if (donorKnown) {
    lines.push(`      copy_from = ${luaQuote(donor)},`);
  } else {
    lines.push(
      `      -- no copy_from: ${luaQuote(donorName)} isn't a stock weapon, ` +
        'and the engine refuses a bundle that names one it doesn\'t know',
    );
  }
  if (usesFireSeqHoming && !carriedHooks.has('on_click')) {
    lines.push('      click = "homing",');
  }
  const holdAs = holdAsFor(project);
  if (holdAs) {
    // The record's sprite is zeroed below, and a thrown weapon's held pose is
    // read from it: lend the pose it would have given (`holdAsFor`).
    lines.push(`      hold_as = ${luaQuote(holdAs)},`);
  }
  if (project.hideCrosshair) {
    lines.push('      crosshair = false,');
  }
  if (usesSwing && !meleeGun) {
    // Space plays the clip instead of firing. WA's dispatch is eaten, so
    // nothing leaves the worm. The clip never ends the turn itself: the scheme
    // and the weapon's native handling own turn flow. A melee claim fires an
    // artificial zeroed gun via `on_fire` instead (see `meleeGun`).
    lines.push('      eat_fire = true,');
  }

  // Panel Icon
  if (project.customIconFile) {
    lines.push(`      panel_icon = ${luaQuote(`sprites/${modFolder}/icon.png`)},`);
  } else if (project.panel_icon) {
    lines.push(`      panel_icon = ${luaQuote(project.panel_icon)},`);
  }

  // Cluster bit art is a claim-level declaration: the engine loads the sheet
  // and writes its installed id into `clusters.bit.sprite` (or the strike's
  // cluster sprite) / the cluster render timer. A pack path cannot go into the
  // record tables themselves; those take stock names or numeric ids.
  if (!bitRoleActive && !usesAirstrike && !usesFireSeqNestedProj) {
    if (clusterBitArt) {
      lines.push(`      cluster_sprite = ${luaQuote(clusterBitArt)},`);
    }
    if (clusterBitHomingArt) {
      lines.push(`      cluster_homing_sprite = ${luaQuote(clusterBitHomingArt)},`);
    }
  }

  // A roaming animal's two flying sheets. `sheep_sprites` installs them as WA
  // sprites and writes `sheep.flight_1` / `sheep.flight_2`, which WA alternates
  // while the animal is steered -- the walking pose stays the record body and
  // the gas pose `roam.gas.animal_sprite`. A builder sheet replaces the flying
  // state instead, so the uploads are dormant while it is on.
  const roamSheets = roamSheetsOwnFlight(project) ? roamSheetPaths(project) : null;
  if (roamSheets && !usesAirstrike) {
    lines.push(`      sheep_sprites = { ${luaQuote(roamSheets.first)}, ${luaQuote(roamSheets.second)} },`);
  }

  // The weapon's own body sheet. For an air strike this is the only art path:
  // the sprite builder follows a placed weapon's missile, and `missile.sprite`
  // in a record takes stock ids only. `retarget_strike_sprite_id` writes the
  // strike munition (0x74) and carries the sheet into its homing sprite (0xC0)
  // and cluster sprite (0x138) when they shared the stock body.
  //
  // When an Actor Base draws its main sheet through Lua `wa.draw.brush`, keep
  // `actor.png` out of the claim's native `sprite` slot so WormBench 1.0 (which
  // predates GPU alias fallback in `sheet_frames`) packs it into the GPU atlas.
  // Checking `spriteMode === 'custom'` (instead of matching `strikeBodyArt` to
  // `actorSpritePath`) matters because `PACK_ART_STEM.strike_sprite` is `body`
  // and `sheetDedupe.ts` rewrites byte-identical `body.png` back to `actor.png`.
  const actorUsesGpuArt =
    usesActorBase &&
    (!!actorBaseCfg?.head?.enabled ||
      (!!actorBaseCfg?.art &&
        (Object.keys(actorBaseCfg.art.states).length > 0 ||
          actorBaseCfg.art.rot !== 'upright' ||
          actorBaseCfg.art.turnRate < 0.999 ||
          (actorBaseCfg.art.offsetX ?? 0) !== 0 ||
          (actorBaseCfg.art.offsetY ?? 0) !== 0 ||
          (actorBaseCfg.art.rotationDeg ?? 0) !== 0)));
  const actorDrawsMainViaBrush =
    actorUsesGpuArt && actorBaseCfg?.spriteMode === 'custom';
  if (strikeBodyArt && !usesAirstrike && !usesFireSeqNestedProj && !actorDrawsMainViaBrush) {
    lines.push(`      sprite = ${luaQuote(strikeBodyArt)},`);
  }
  if (strikePlaneArt && !usesAirstrike) {
    lines.push(`      plane = ${luaQuote(strikePlaneArt)},`);
  }

  // Pack art the claim uses. `sb.flight` (below) reads its sheet through this
  // field; the hold sheet is registered the same way so both paths agree.
  // Claim `sprites`: pack paths (quoted) and the effects SDK's own ribbon
  // sheets (bare module fields, resolved from its asset namespace).
  const packSprites: string[] = [];
  // The hold sheet has to be claimed whenever something draws it as a quad,
  // not only when the author uploaded one. `wa.draw.quad{ sprite = path }`
  // resolves through the sprite-key registry that `sprites` fills, so the aim
  // layer (`sb.hold`) drew nothing at all for a hold built from the default
  // art: the engine's own copy was muted while the quads failed to resolve.
  // An uploaded sheet was claimed by accident, which is why only uploaded
  // holds swung in game.
  if (usesHold && (project.hold?.sheetFile || usesAimLayer)) {
    packSprites.push(luaQuote(holdSheetPath(project)));
  }
  if (usesHold && project.hold?.flashFile) {
    packSprites.push(luaQuote(flashSheetPath(project)));
  }
  if (usesHold && project.hold?.bufferFile) {
    packSprites.push(luaQuote(bufferSheetPath(project)));
  }
  // A quad resolves its path through the claim's registry, so the second hand
  // has to be listed here whenever it has art of its own.
  const extraHandPath = usesHold ? extraHandSheetPath(project) : null;
  if (extraHandPath) packSprites.push(luaQuote(extraHandPath));
  if (usesMissileSprite) {
    packSprites.push(luaQuote(missileFlightSheetPath(project)));
    for (const entry of activeFlightSwaps(project)) {
      packSprites.push(luaQuote(flightSwapSheetPath(project, entry.role)));
    }
    if (bitMode === 'builder') {
      packSprites.push(luaQuote(bitFlightSheetPath(project)));
    }
    for (const state of behaviorStates) {
      if (state.art.mode === 'builder') {
        packSprites.push(luaQuote(behaviorStateSheetPath(project, state.def.key)));
      }
    }
    // Timed homing sheets are not `states` any more, so they are claimed here.
    if (homingBuilder) packSprites.push(luaQuote(behaviorStateSheetPath(project, 'homing')));
    if (bitHomingBuilder) {
      packSprites.push(luaQuote(behaviorStateSheetPath(project, 'homing_bit')));
    }
    if (roamRole) packSprites.push(luaQuote(behaviorStateSheetPath(project, 'roam')));
    for (const entry of activeFlightTrails(project)) {
      const quoted = luaQuote(flightTrailSheetPath(project, entry.role));
      if (!packSprites.includes(quoted)) packSprites.push(quoted);
    }
    for (const entry of activeSwapTrails(project)) {
      const quoted = luaQuote(flightTrailSheetPath(project, entry.role));
      if (!packSprites.includes(quoted)) packSprites.push(quoted);
    }
  }
  // A shared effects library registers one draw callback per mod, so the claim
  // that has to resolve a quad need not be the mod that made the effect. List
  // every sheet `px_effects` can draw whenever this weapon installs it, not
  // only the ones this weapon switched on: the first mod's `wa.on.draw` used to
  // draw another mod's spark, and the engine refused the quad (`sprite ... is
  // not installed`) under a claim that never named the spark sheet.
  const claimSdkSheet = (name: string) => {
    if (!packSprites.includes(name)) packSprites.push(name);
  };
  if (usesRibbonTrail || emitterRibbon || usesAirstrikeStrafeTrail) {
    claimSdkSheet('trail.BEAM');
    claimSdkSheet('trail.GLOW');
  }
  if (
    usesExplosionEffect ||
    usesCollisionImpactFx ||
    usesBeamExplosion ||
    usesEmitter ||
    usesPlaneCrashFx ||
    usesBeamImpactBurst ||
    usesMuzzleExplosion ||
    usesTazeMine ||
    armaBeamFlags.usesBeamExplosion ||
    armaBeamFlags.usesBeamImpactBurst ||
    armaBeamFlags.usesElectricTazeMine ||
    actorBeamFlags.usesBeamExplosion ||
    actorBeamFlags.usesBeamImpactBurst ||
    actorBeamFlags.usesElectricTazeMine
  ) {
    claimSdkSheet('trail.BEAM');
    claimSdkSheet('trail.GLOW');
    claimSdkSheet('fx.SPARK');
    claimSdkSheet('fx.BLOB');
    claimSdkSheet('fx.SMOKE');
  }
  const claimEffectsStyle = (style?: string) => {
    if (style === 'soft') {
      claimSdkSheet('"wf-lib/px/sprites/px_effects/beam_soft.png"');
      claimSdkSheet('"wf-lib/px/sprites/px_effects/beam_glow_soft.png"');
    } else if (style === 'plasma') {
      claimSdkSheet('"wf-lib/px/sprites/px_effects/beam_plasma.png"');
      claimSdkSheet('"wf-lib/px/sprites/px_effects/beam_glow_plasma.png"');
    }
  };
  if (usesRibbonTrail) claimEffectsStyle(ribbonTrail?.style);
  if (usesExplosionEffect || usesBeamExplosion) {
    claimEffectsStyle(explosionEffect?.style);
    const expGlowShape = explosionEffect?.centerGlow?.shape;
    if (
      explosionEffect?.shape === 'star' ||
      explosionEffect?.shape === 'spin_star' ||
      expGlowShape === 'star' ||
      expGlowShape === 'spin_star'
    ) {
      claimSdkSheet('fx.STAR');
    }
  }
  if (usesCollisionImpactFx && collisionCfg) {
    claimEffectsStyle(collisionCfg.impact.style);
    const impGlowShape = collisionCfg.impact.centerGlow?.shape;
    if (
      collisionCfg.impact.shape === 'star' ||
      collisionCfg.impact.shape === 'spin_star' ||
      impGlowShape === 'star' ||
      impGlowShape === 'spin_star'
    ) {
      claimSdkSheet('fx.STAR');
    }
  }
  if (usesMuzzleExplosion && muzzleCfg) {
    claimEffectsStyle(muzzleCfg.burst.style);
    const mfGlowShape = muzzleCfg.burst.centerGlow?.shape;
    if (
      muzzleCfg.burst.shape === 'star' ||
      muzzleCfg.burst.shape === 'spin_star' ||
      mfGlowShape === 'star' ||
      mfGlowShape === 'spin_star'
    ) {
      claimSdkSheet('fx.STAR');
    }
  }
  if (usesMuzzleFlash && !usesMuzzleExplosion && muzzleCfg) {
    if (usesMuzzleCustomSheet) {
      claimSdkSheet(luaQuote(muzzleFlashSheetPath(project)));
    } else {
      const artMeta = muzzleParticleArtMeta(muzzleCfg.art);
      claimSdkSheet(artMeta.isLuaExpr ? artMeta.bundlePath : luaQuote(artMeta.bundlePath));
    }
  }
  if (usesEmitter) {
    claimEffectsStyle(emitter?.style);
    if (emitter?.glow && (emitter.glowShape === 'star' || emitter.glowShape === 'spin_star')) {
      claimSdkSheet('fx.STAR');
    }
  }
  if (usesBeamImpactBurst && beamCfg?.impactBurst) {
    claimEffectsStyle(beamCfg.impactBurst.style);
    const ibGlowShape = beamCfg.impactBurst.centerGlow?.shape;
    if (
      beamCfg.impactBurst.shape === 'star' ||
      beamCfg.impactBurst.shape === 'spin_star' ||
      ibGlowShape === 'star' ||
      ibGlowShape === 'spin_star'
    ) {
      claimSdkSheet('fx.STAR');
    }
  }
  if (usesContactAura && contactAuraCfg?.beam?.enabled) {
    const auraBeamPaths = BEAM_ART_STYLE_PATHS[contactAuraCfg.beam.artStyle];
    claimSdkSheet(luaQuote(auraBeamPaths.core));
    if (contactAuraCfg.beam.glowWidth > 0) claimSdkSheet(luaQuote(auraBeamPaths.glow));
    if (contactAuraCfg.beam.tipOrb) claimSdkSheet(luaQuote(auraBeamPaths.orb));
  }
  if (stampSheetPath) {
    packSprites.push(luaQuote(stampSheetPath));
  }
  let hasAirstrikeGpuSheets = false;
  if (usesAirstrike && airstrikeCfg) {
    const pushAirSprite = (path: string | null) => {
      if (!path) return;
      hasAirstrikeGpuSheets = true;
      const quoted = luaQuote(path);
      if (!packSprites.includes(quoted)) packSprites.push(quoted);
    };
    pushAirSprite(airstrikePlaneSheetPath(project));
    airstrikeCfg.plane.parts.forEach((part, idx) => {
      pushAirSprite(airstrikePartSheetPath(project, part, idx));
    });
    pushAirSprite(airstrikeStrafeSheetPath(project));
    pushAirSprite(airstrikeCasingSheetPath(project));
  }
  if (usesActorBase && actorBaseCfg) {
    if (actorBaseCfg.spriteMode === 'custom') {
      const actorSheet = luaQuote(actorSpritePath(project));
      if (!packSprites.includes(actorSheet)) packSprites.push(actorSheet);
    }
    if (actorBaseCfg.art) {
      for (const [k, st] of Object.entries(actorBaseCfg.art.states)) {
        if (!st) continue;
        const spritePath = st.file ? actorStateSpritePath(project, k as ActorStateKey) : st.sprite;
        if (!spritePath) continue;
        if (spritePath.includes('/') || spritePath.includes('.')) {
          const quoted = luaQuote(spritePath);
          if (!packSprites.includes(quoted)) packSprites.push(quoted);
        }
      }
    }
    if (actorBaseCfg.head?.enabled) {
      const h = mergeActorHeadConfig(actorBaseCfg.head);
      const hPath = h.spriteMode === 'stock' ? h.stockSprite : actorHeadSpritePath(project);
      if (hPath && (hPath.includes('/') || hPath.includes('.'))) {
        const quoted = luaQuote(hPath);
        if (!packSprites.includes(quoted)) packSprites.push(quoted);
      }
      const hfPath = h.fireSpriteFile ? actorHeadFireSpritePath(project) : h.fireSprite;
      if (hfPath && (hfPath.includes('/') || hfPath.includes('.'))) {
        const quoted = luaQuote(hfPath);
        if (!packSprites.includes(quoted)) packSprites.push(quoted);
      }
    }
    if (actorBaseCfg.firing?.enabled) {
      const siblings = (opts?.bundleWeapons ?? []).filter((w) => w.id !== project.id);
      for (const slot of mergeActorFiringConfig(actorBaseCfg.firing).payloads) {
        if (slot.source !== 'bundle') continue;
        const cls = classifyActorFiringSlot(slot, siblings);
        if (cls.kind !== 'beam') continue;
        const target = siblings.find((w) => w.id === slot.weaponId);
        if (!target) continue;
        const bCfg = mergeBeamConfig(target.beam);
        const bPaths = BEAM_ART_STYLE_PATHS[bCfg.artStyle] ?? BEAM_ART_STYLE_PATHS.classic;
        for (const p of [bPaths.core, bPaths.glow, bPaths.end, bPaths.orb]) {
          if (p) {
            const quoted = luaQuote(p);
            if (!packSprites.includes(quoted)) packSprites.push(quoted);
          }
        }
        if (bCfg.preBuffer?.enabled && bCfg.preBuffer.artStyle !== 'inherit') {
          const pbPaths = BEAM_ART_STYLE_PATHS[bCfg.preBuffer.artStyle];
          for (const p of [pbPaths.core, pbPaths.glow, pbPaths.orb]) {
            const quoted = luaQuote(p);
            if (!packSprites.includes(quoted)) packSprites.push(quoted);
          }
        }
        if (target.explosionEffect?.enabled) {
          const te = target.explosionEffect;
          claimEffectsStyle(te.style);
          const teGlowShape = te.centerGlow?.shape;
          if (
            te.shape === 'star' ||
            te.shape === 'spin_star' ||
            teGlowShape === 'star' ||
            teGlowShape === 'spin_star'
          ) {
            claimSdkSheet('fx.STAR');
          }
        } else if (bCfg.impactBurst?.enabled) {
          const ib = bCfg.impactBurst;
          claimEffectsStyle(ib.style);
          const ibGlowShape = ib.centerGlow?.shape;
          if (
            ib.shape === 'star' ||
            ib.shape === 'spin_star' ||
            ibGlowShape === 'star' ||
            ibGlowShape === 'spin_star'
          ) {
            claimSdkSheet('fx.STAR');
          }
        }
      }
    }
  }
  if (usesBeam) {
    const beamCore = beamSpritePath(project, 'core');
    const beamGlow = beamSpritePath(project, 'glow');
    const beamEnd = beamSpritePath(project, 'end');
    const beamOrb = beamSpritePath(project, 'orb');
    if (beamCore && !packSprites.includes(luaQuote(beamCore))) packSprites.push(luaQuote(beamCore));
    if (beamGlow && !packSprites.includes(luaQuote(beamGlow))) packSprites.push(luaQuote(beamGlow));
    if (beamEnd && !packSprites.includes(luaQuote(beamEnd))) packSprites.push(luaQuote(beamEnd));
    if (beamOrb && !packSprites.includes(luaQuote(beamOrb))) packSprites.push(luaQuote(beamOrb));
    if (beamCfg?.preBuffer?.enabled && beamCfg.preBuffer.artStyle !== 'inherit') {
      const pbPaths = BEAM_ART_STYLE_PATHS[beamCfg.preBuffer.artStyle];
      for (const p of [pbPaths.core, pbPaths.glow, pbPaths.orb]) {
        const quoted = luaQuote(p);
        if (!packSprites.includes(quoted)) packSprites.push(quoted);
      }
    }
  }
  if (usesArmageddon) {
    const armaCfg = mergeArmageddonConfig(project.armageddon);
    const siblings = (opts?.bundleWeapons ?? []).filter((w) => w.id !== project.id);
    for (const slot of armaCfg.payloads) {
      if (slot.source !== 'bundle') continue;
      const cls = classifyArmageddonSlot(slot, siblings);
      if (cls.kind !== 'beam') continue;
      const targetWeapon = siblings.find((w) => w.id === slot.weaponId);
      const bCfg = mergeBeamConfig(targetWeapon?.beam);
      const bPaths = BEAM_ART_STYLE_PATHS[bCfg.artStyle] ?? BEAM_ART_STYLE_PATHS.classic;
      for (const p of [bPaths.core, bPaths.glow, bPaths.end, bPaths.orb]) {
        if (!p) continue;
        const quoted = luaQuote(p);
        if (!packSprites.includes(quoted)) packSprites.push(quoted);
      }
      if (bCfg.preBuffer?.enabled && bCfg.preBuffer.artStyle !== 'inherit') {
        const pbPaths = BEAM_ART_STYLE_PATHS[bCfg.preBuffer.artStyle];
        for (const p of [pbPaths.core, pbPaths.glow, pbPaths.orb]) {
          const quoted = luaQuote(p);
          if (!packSprites.includes(quoted)) packSprites.push(quoted);
        }
      }
      if (targetWeapon?.explosionEffect?.enabled) {
        const te = targetWeapon.explosionEffect;
        claimEffectsStyle(te.style);
        const teGlowShape = te.centerGlow?.shape;
        if (
          te.shape === 'star' ||
          te.shape === 'spin_star' ||
          teGlowShape === 'star' ||
          teGlowShape === 'spin_star'
        ) {
          claimSdkSheet('fx.STAR');
        }
      } else if (bCfg.impactBurst?.enabled) {
        const ib = bCfg.impactBurst;
        claimEffectsStyle(ib.style);
        const ibGlowShape = ib.centerGlow?.shape;
        if (
          ib.shape === 'star' ||
          ib.shape === 'spin_star' ||
          ibGlowShape === 'star' ||
          ibGlowShape === 'spin_star'
        ) {
          claimSdkSheet('fx.STAR');
        }
      }
    }
  }
  // Sheets the carried code names (M6): a `wa.draw.quad{ sprite = HOLE }` can
  // only resolve a pack path the claim fills the sprite-key registry with, and
  // that is this list.
  for (const sheet of project.carriedLua?.art?.sprites ?? []) {
    if (!packSprites.includes(luaQuote(sheet))) packSprites.push(luaQuote(sheet));
  }
  if (packSprites.length > 0) {
    lines.push(`      sprites = { ${packSprites.join(', ')} },`);
  }

  // `sb.hold` draws the hold and firing sheets through `wa.draw.quad`, which
  // resolves a pack path through the same sprite-key registry the claim fills.
  // The engine already packs every `hold.sheet` into the GPU atlas by itself
  // (`apply.rs`'s `hold_sheet` test), so this is belt-and-braces: it is the key
  // PX's own fire_seq weapons pass (`params = { gpu_prefix = "sprites/" }`),
  // and it keeps the quad's path resolving if a build ever stops claiming the
  // hold sheet implicitly.
  //
  // It is skipped when the claim has art WA itself has to draw from a real slot:
  // `gpu_prefix` moves every matching path to a virtual atlas id, and a body or
  // cluster sheet needs the stock id the record points at.
  const paramsParts: string[] = [];
  if (
    (usesAimLayer || hasAirstrikeGpuSheets || usesMuzzleCustomSheet || actorUsesGpuArt) &&
    (usesAirstrike || (!strikeBodyArt && !strikePlaneArt && !clusterBitArt && !clusterBitHomingArt))
  ) {
    paramsParts.push('gpu_prefix = "sprites/"');
  }
  if (usesWormSprites && project.wormSprites?.animate) {
    paramsParts.push('worm_sprites_animate = true');
  }
  if (paramsParts.length > 0) {
    lines.push(`      params = { ${paramsParts.join(', ')} },`);
  }

  // Pack WAVs are declared by path in `sounds`; the engine loads them into
  // WormBench's own sample bank (WA's record sound fields take native ids).
  const packSounds: string[] = [];
  if (launchSoundPath) packSounds.push(luaQuote(launchSoundPath));
  // A melee strike's uploaded WAVs are played by the swing, so they are declared
  // like any other pack sound (the SDK resolves the path through this list).
  // Only when the claim is really emitted: the melee block lives inside the
  // hold spec, so a weapon with no hold art has nothing to play these.
  if (usesHoldLocal && project.melee?.enabled) {
    for (const role of ['hit', 'miss'] as const) {
      const path = meleeSoundPath(project, role);
      if (path) packSounds.push(luaQuote(path));
    }
    // A strike with a sample of its own declares that one too: a declared path
    // must have its file, and a file whose path is not declared is a nil sample.
    const sortedStrikes = meleeStrikes(project.melee);
    if (sortedStrikes.length > 1) {
      for (const [index, strike] of sortedStrikes.entries()) {
        if (!strike.sound?.file) continue;
        const path = meleeSoundPath(project, 'hit', index);
        if (path) packSounds.push(luaQuote(path));
      }
    }
  }
  if (usesExplosionSound) packSounds.push(luaQuote(explosionSoundPath!));
  if (usesIntervalSound) packSounds.push(luaQuote(intervalSoundPath!));
  if (shotSoundPath) packSounds.push(luaQuote(shotSoundPath));
  if (usesAirstrike) {
    for (const role of ['enter', 'loop', 'exit', 'release', 'boom'] as const) {
      const wav = airstrikeSoundPath(project, role);
      if (wav && !packSounds.includes(luaQuote(wav))) packSounds.push(luaQuote(wav));
    }
  }
  if (usesActorBase && (actorBaseCfg?.sounds || actorBaseCfg?.firing?.enabled)) {
    for (const val of [
      actorBaseCfg.sounds?.enemyDetect,
      actorBaseCfg.sounds?.detect,
      actorBaseCfg.sounds?.chase,
      actorBaseCfg.sounds?.walk,
      actorBaseCfg.sounds?.jump,
      actorBaseCfg.sounds?.hurt,
      actorBaseCfg.sounds?.die,
      actorBaseCfg.firing?.chargeSound,
      actorBaseCfg.firing?.fireSound,
      actorBaseCfg.firing?.emptySound,
    ]) {
      if (typeof val === 'string' && val.trim() !== '') {
        const quoted = luaQuote(val.trim());
        if (!packSounds.includes(quoted)) packSounds.push(quoted);
      }
    }
  }
  if (usesBeam) {
    for (const role of ['charge', 'launch', 'impact'] as const) {
      const wav = beamSoundPath(project, role);
      if (wav && !packSounds.includes(luaQuote(wav))) packSounds.push(luaQuote(wav));
    }
  }
  if (usesArmageddon) {
    const armaCfg = mergeArmageddonConfig(project.armageddon);
    const siblings = (opts?.bundleWeapons ?? []).filter((w) => w.id !== project.id);
    for (const slot of armaCfg.payloads) {
      if (slot.source !== 'bundle') continue;
      const cls = classifyArmageddonSlot(slot, siblings);
      if (cls.kind !== 'beam') continue;
      const targetWeapon = siblings.find((w) => w.id === slot.weaponId);
      if (!targetWeapon) continue;
      for (const role of ['charge', 'launch', 'impact'] as const) {
        const wav = beamSoundPath(targetWeapon, role);
        if (wav && !packSounds.includes(luaQuote(wav))) packSounds.push(luaQuote(wav));
      }
    }
  }
  // WAVs the carried code plays by path: the claim's `sounds` list is the
  // registry `wa.sound.play(…, path, …)` resolves through, so a carried
  // `sounds/<mod>/zap.wav` has to be named here or the play is a nil sample.
  for (const wav of project.carriedLua?.art?.sounds ?? []) {
    if (!packSounds.includes(luaQuote(wav))) packSounds.push(luaQuote(wav));
  }
  if (packSounds.length > 0) {
    lines.push(`      sounds = { ${packSounds.join(', ')} },`);
  }

  // Fire type specific properties
  const body = project.body;
  // With an imported .wep the file is the record. Compare against the decoded
  // baseline so untouched fields are inherited and only real edits are written.
  // With a `.wep` the file is the record; with `copy_from` the engine applies
  // the donor's record, so the donor's decoded values are the baseline. Untouched
  // fields are then left to the engine instead of being written over with the
  // editor's defaults (which is how a donor weapon used to inherit a preset).
  // `copy_from` supplies the donor's record sight-unseen, so the diff base has
  // to be *that* donor. A baseline decoded from another donor (the Grenade
  // default, or the donor a project was re-based from) makes every value the
  // two donors share look "unchanged" and skips it: a mortar carrying the
  // grenade's burst `nothing` and 100% push exported neither, so the engine's
  // own clustlets and 0% push survived the user turning them off.
  const rawDonorSlot = (project.based_on || project.slot || '').replace(/^stock\./, '');
  const donorSlot =
    meleeGun && rawDonorMeta && rawDonorMeta.family !== 'gun'
      ? 'handgun'
      : rawDonorSlot;
  const donorBaseline = project.donorBaseline;
  const baselineMatchesDonor =
    !donorBaseline?.slot || !donorSlot || donorBaseline.slot === donorSlot;
  const currentDonorBaseline = stockDonorBaseline(donorSlot) ?? donorBaseline;
  const projDonorSlot =
    usesAirstrikeMissile && airstrikeCfg
      ? (airstrikeCfg.payload.projectileDonor || 'bazooka').replace(/^stock\./, '')
      : usesFireSeqNestedProj && fireSeqCfg
        ? (
            fireSeqCfg.payloadDonor ||
            (project.fireType === 'power' ? donorSlot : 'bazooka')
          ).replace(/^stock\./, '')
        : null;
  const baseline = projDonorSlot
    ? stockDonorBaseline(projDonorSlot)
    : project.useWepFile
      ? project.wepBaseline
      : baselineMatchesDonor
        ? (donorBaseline ?? currentDonorBaseline)
        : currentDonorBaseline;
  const baseBody = baseline?.body;
  const baseOverrides = baseline?.recordOverrides || {};
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const bodyChanged = <K extends keyof BodyConfig>(key: K) =>
    !baseline || !same(body[key], baseBody?.[key]);
  const clustletChanged = <K extends keyof ClustletConfig>(key: K) =>
    bitActionChangedEarly || !baseline || !same(body.clustlet[key], baseBody?.clustlet[key]);
  // `fullGroup` (an action switch, or a fresh donor) forces every field of the
  // active group to be written: they share one native slab, so an inherited
  // value belongs to the previous action (the grenade's bounce sound 113 is the
  // homing trail's sprite).
  const roamChanged = <K extends keyof RoamActionConfig>(key: K) =>
    fullGroup || !baseline || !same(project.roamConfig?.[key], baseline.roamConfig?.[key]);
  const digChanged = <K extends keyof DigActionConfig>(key: K) =>
    fullGroup || !baseline || !same(project.digConfig?.[key], baseline.digConfig?.[key]);
  // A `Kind::Sprite` record field takes a stock name or an id. The engine
  // rejects any other string outright ("is not a stock sprite") and the whole
  // install fails, so a path that reached an override (an import, a hand-edited
  // draft, a field nobody validated) must never be written. The two trail fields
  // are the exception: the engine lifts them out as claim sheets before it
  // builds the patch (`trail_image_spec`), so a path there is the intended form.
  const pathSpriteKeys = new Set(['missile.trail.sprite', 'clusters.bit.trail.sprite']);
  const isSpriteField = (key: string) => /(?:^|\.)(?:sprite|sprite_\d+)$/.test(key);
  const looksLikePackPath = (value: unknown) =>
    typeof value === 'string' && /\.(?:png|gif|bmp)$/i.test(value);
  const droppedSpritePaths: string[] = [];
  const override = (key: string): any => {
    const value = project.recordOverrides[key];
    if (value === undefined) return undefined;
    if (baseline && same(value, baseOverrides[key])) return undefined;
    if (isSpriteField(key) && !pathSpriteKeys.has(key) && looksLikePackPath(value)) {
      if (!droppedSpritePaths.includes(key)) droppedSpritePaths.push(key);
      return undefined;
    }
    return value;
  };
  const overrideTouched = (...keys: string[]) => keys.some((key) => override(key) !== undefined);
  const action = meleeGun
    ? 'none'
    : collisionOverridesMain
      ? 'bounce'
      : project.action || (body.bounce_pct > 0 ? 'bounce' : body.homing !== 'off' ? 'homing' : 'none');
  const actionChanged = meleeGun || !baseline || action !== baseline.action;
  // The action groups share one native slab (+0xA8..+0xD0): a bounce sound at
  // 0xB4 is the homing trail's sprite, a dig sound at 0xB0 is the homing
  // animation, and so on. Switching the action (or starting from a donor whose
  // own action is not ours) therefore has to write the *whole* destination
  // group, or the donor's leftovers come back as another feature's value -- a
  // stock grenade's bounce sound 113 turned into a homing trail drawing
  // `oildrum4`. `fullGroup` also covers a fresh `copy_from`, where the donor's
  // slab is simply unknown.
  const fullGroup = actionChanged;
  // A roaming animal's ground pose. WA animates the record `sprite` while the
  // animal walks and `sheep.flight_1/2` only once it flies, so the walk is NOT
  // flight art and must not be zeroed blindly. It can only draw when it names a
  // stock sprite: an imported Project X record holds PX's own numbers (34464 on
  // the Super Queen Bee, 713 on its sheep), which WA masks to a pack slot
  // nothing was installed at and draws as nothing at all. `0` then means the
  // builder draws the walk from its own sheet (`sb.flight{ walk = … }` is only
  // written when WA can draw it, and identifies the primary with it).
  const roamWalkPose =
    action === 'roam'
      ? roamWalkPoseId(project.recordOverrides['missile.sprite'] ?? baseOverrides['missile.sprite'])
      : 0;
  // The cluster bits' action groups share a slab of their own, so their fields
  // get the same treatment (`clustletChanged` includes this).
  const clustletAction = (c: {
    bit_action?: string;
    homing?: string;
    contact?: string;
  }): string =>
    c.bit_action ?? (c.homing !== 'off' ? 'homing' : c.contact === 'bounce' ? 'bounce' : 'none');
  const effectiveBitAction = collisionOverridesBits
    ? 'bounce'
    : clustletAction(project.body.clustlet);
  const bitActionChangedEarly =
    !baseline ||
    effectiveBitAction !== clustletAction(baseline.body.clustlet);
  const burst = meleeGun ? 'nothing' : project.burst || (body.cluster ? 'clusters' : 'nothing');
  const burstChanged = meleeGun || !baseline || burst !== baseline.burst;
  const clustletTouched = (Object.keys(body.clustlet) as (keyof ClustletConfig)[]).some(clustletChanged);
  // Whole-group tests compare key by key: `same` is a JSON text compare, so two
  // tables with the same values in a different key order looked "touched" and
  // the generator wrote a group nobody had edited. Only ever over-emission, but
  // "an untouched import emits nothing" should not depend on key order.
  const sameGroup = (a: unknown, b: unknown) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return same(a, b);
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const key of keys) {
      if (!same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
        return false;
      }
    }
    return true;
  };
  const nativeFireOf = (fc: WeaponProject['fireConfig'] | undefined) =>
    fc
      ? {
          spread_delay_ms: fc.spread_delay_ms,
          burn_time_ms: fc.burn_time_ms,
          spread_generations: fc.spread_generations,
          decay_mode: fc.decay_mode,
        }
      : undefined;
  const fireTouched = !baseline || !sameGroup(nativeFireOf(project.fireConfig), nativeFireOf(baseline.fireConfig));
  // `grounded` is editor-only: it decides whether the builder takes the
  // takeoff, and must not make the record group look edited on its own.
  const roamTouched =
    !baseline ||
    !sameGroup(
      { ...project.roamConfig, grounded: undefined },
      { ...baseline.roamConfig, grounded: undefined },
    );
  const digTouched = !baseline || !sameGroup(project.digConfig, baseline.digConfig);
  // Behaviour states write their sentinel sprite ids into the record so the
  // builder always has a nonzero `m.sprite` to match. One lookup per group.
  const stateByKey = new Map(behaviorStates.map((state) => [state.def.key, state]));
  const homingState = stateByKey.get('homing');
  const homingBitState = stateByKey.get('homing_bit');
  const digState = stateByKey.get('dig');
  const roamFlightState = stateByKey.get('roam_flight');
  const gasState = stateByKey.get('gas');

  // Handling is shared by every family. Only fields present (or changed since
  // the .wep import) are written; the rest stay inherited.
  const handlingRows: string[] = [];
  const handlingBool = (key: string, name: string) => {
    const v = override(key);
    if (v !== undefined) handlingRows.push(`        ${name} = ${v ? 'true' : 'false'},`);
  };
  const handlingInt = (key: string, name: string) => {
    const v = override(key);
    if (v !== undefined) handlingRows.push(`        ${name} = ${v},`);
  };
  handlingBool('handling.remember_selection', 'remember_selection');
  handlingBool('handling.available_in_caves', 'available_in_caves');
  handlingInt('handling.shots', 'shots');
  handlingBool('handling.ends_turn', 'ends_turn');
  handlingInt('handling.retreat', 'retreat');
  if (handlingRows.length > 0) {
    lines.push('      handling = {');
    lines.push(...handlingRows);
    lines.push('      },');
  }

  // `fires.subtype` (+0x34) is emitted together with `launch_power_pct` /
  // `creates_projectile` in the single `fires` table below so Lua never
  // sees two `fires =` keys in the claim table. When the outer `copy_from`
  // donor was swapped to another weapon family (native gun burst or coerced
  // melee), ignore non-matching template subtypes unless explicitly overridden.
  const swappedOuterDonor =
    (usesFireSeqNative && project.fireType !== 'hitscan') ||
    (meleeGun && rawDonorMeta && rawDonorMeta.family !== 'gun');
  const rawFiresSubtype = swappedOuterDonor
    ? override('fires.subtype')
    : (override('fires.subtype') ?? project.specialSubtype);
  const firesSubtype =
    rawFiresSubtype !== undefined && Number.isFinite(Number(rawFiresSubtype))
      ? Number(rawFiresSubtype)
      : undefined;
  const outerBaseline =
    usesFireSeqNative && project.fireType !== 'hitscan'
      ? stockDonorBaseline('minigun')
      : meleeGun && rawDonorMeta && rawDonorMeta.family !== 'gun'
        ? stockDonorBaseline('handgun')
        : project.useWepFile
          ? project.wepBaseline
          : baselineMatchesDonor
            ? (donorBaseline ?? currentDonorBaseline)
            : currentDonorBaseline;
  const firesSubtypeChanged =
    firesSubtype !== undefined && (!outerBaseline || firesSubtype !== outerBaseline.specialSubtype);

  if (usesFireSeqNative && fireSeqCfg) {
    // Native gun burst: WA's own `gun.bullets` and `shot_interval_ms` own the
    // firing cadence, spread and interruption; WA's bullet is zeroed & replaced
    // by `on_fire -> firing.launch(ev, PAYLOAD)` (or `firing.beam(ev, BEAM)`).
    lines.push('      gun = {');
    lines.push(`        bullets = ${Math.max(1, Math.round(fireSeqCfg.count))},`);
    lines.push(`        shot_interval_ms = ${Math.max(0, Math.round(fireSeqCfg.intervalMs))},`);
    if (fireSeqCfg.burstSize > 1) {
      lines.push(`        burst_size = ${Math.round(fireSeqCfg.burstSize)},`);
    }
    if (fireSeqCfg.spreadDeg > 0) {
      lines.push(`        spread_deg = ${Math.round(fireSeqCfg.spreadDeg)},`);
    }
    lines.push('        damage = 0,');
    lines.push('        hits = {},');
    lines.push('        explosion = { push_pct = 0 },');
    lines.push('        impact_effect = 0,');
    lines.push('      },');
  } else if (usesBeam || meleeGun || (usesActorBase && project.fireType === 'hitscan')) {
    // Beam, melee gun, or Actor Base on hitscan: zeroed shot so WA never spawns
    // a stray bullet/blast, while `on_fire` dispatches `firing.beam`,
    // `sb.swing_fire`, or `actor.spawn`.
    lines.push('      gun = {');
    lines.push('        bullets = 1,');
    lines.push('        shot_interval_ms = 0,');
    lines.push('        damage = 0,');
    lines.push('        hits = {},');
    lines.push('        explosion = { push_pct = 0 },');
    lines.push('        impact_effect = 0,');
    lines.push('      },');
  } else if (project.fireType === 'hitscan') {
    const gunTouched =
      !baseline ||
      bodyChanged('damage') ||
      overrideTouched(
        'gun.bullets',
        'gun.spread_deg',
        'gun.shot_interval_ms',
        'gun.burst_size',
        'gun.burst_spread_deg',
        'gun.hits',
        'gun.explosion.bias',
        'gun.explosion.push_pct',
        'gun.explosion.variation',
        'gun.impact_effect'
      );
    if (gunTouched) {
      lines.push('      gun = {');
      if (!baseline || bodyChanged('damage')) {
        lines.push(`        damage = ${body.damage ?? 25},`);
      }
      const gunInt = (key: string, name: string) => {
        const v = override(key);
        if (v !== undefined) lines.push(`        ${name} = ${v},`);
      };
      gunInt('gun.bullets', 'bullets');
      gunInt('gun.spread_deg', 'spread_deg');
      gunInt('gun.shot_interval_ms', 'shot_interval_ms');
      gunInt('gun.burst_size', 'burst_size');
      gunInt('gun.burst_spread_deg', 'burst_spread_deg');
      gunInt('gun.impact_effect', 'impact_effect');
      const gunHits = luaMaskTable(override('gun.hits'));
      if (gunHits !== null) lines.push(`        hits = ${gunHits},`);
      const gunExplosionBias = override('gun.explosion.bias');
      const gunExplosionPush = override('gun.explosion.push_pct');
      const gunExplosionVariation = override('gun.explosion.variation');
      if (
        gunExplosionBias !== undefined ||
        gunExplosionPush !== undefined ||
        gunExplosionVariation !== undefined
      ) {
        lines.push('        explosion = {');
        if (gunExplosionBias !== undefined) lines.push(`          bias = ${gunExplosionBias},`);
        if (gunExplosionPush !== undefined) lines.push(`          push_pct = ${gunExplosionPush},`);
        if (gunExplosionVariation !== undefined) {
          lines.push(`          variation = ${gunExplosionVariation},`);
        }
        lines.push('        },');
      }
      lines.push('      },');
    }
  }

  const parseMunitionNum = (raw: unknown): number =>
    raw === 'mines'
      ? 0
      : raw === 'worms'
        ? 1
        : raw === 'missiles'
          ? 2
          : raw === undefined || raw === null || raw === ''
            ? 2
            : Number(raw);
  const isNativeStrike = project.fireType === 'cursor' && !project.teleport;
  const strikeMunitionNum = isNativeStrike
    ? parseMunitionNum(project.recordOverrides['strike.munition'] ?? baseOverrides['strike.munition'])
    : 2;
  const baseStrikeMunitionNum =
    baseline && isNativeStrike
      ? parseMunitionNum(baseOverrides['strike.munition'])
      : strikeMunitionNum;
  const isMineStrike = isNativeStrike && strikeMunitionNum === 0;
  const isWormStrike = isNativeStrike && strikeMunitionNum === 1;
  const isMissileStrike = isNativeStrike && !isMineStrike && !isWormStrike;
  // Switching a strike's munition from missiles/worms to mines switches the
  // native slab at +0x50 from missile to mine, so write the mine body in full.
  const mineForceFull = !baseline || (isMineStrike && baseStrikeMunitionNum !== 0);

  if (
    !usesActorBase &&
    !usesFireSeqNestedProj &&
    ((project.fireType === 'drop' && !body.fuse) || (!usesAirstrike && isMineStrike))
  ) {
    const mineTouched =
      silencesMainBlast ||
      mineForceFull ||
      bodyChanged('proximity') ||
      bodyChanged('arm_delay_ms') ||
      bodyChanged('trigger_delay_ms') ||
      bodyChanged('damage') ||
      overrideTouched('mine.detects', 'mine.explosion.bias', 'mine.explosion.push_pct');
    if (mineTouched) {
      lines.push('      mine = {');
      if (mineForceFull || bodyChanged('proximity')) {
        lines.push(`        proximity = ${body.proximity ?? (isMineStrike ? 48 : 25)},`);
      }
      if (mineForceFull || bodyChanged('arm_delay_ms')) {
        lines.push(`        arm = ${body.arm_delay_ms ?? (isMineStrike ? 5 : 3000)},`);
      }
      if (mineForceFull || bodyChanged('trigger_delay_ms')) {
        lines.push(`        fuse = ${body.trigger_delay_ms ?? (isMineStrike ? 3000 : 2000)},`);
      }
      const detectsRaw = mineForceFull ? project.recordOverrides['mine.detects'] : override('mine.detects');
      const detects = luaMaskTable(detectsRaw);
      if (detects !== null) lines.push(`        detects = ${detects},`);
      const mineExplosionBias = mineForceFull
        ? project.recordOverrides['mine.explosion.bias']
        : override('mine.explosion.bias');
      const mineExplosionPush = mineForceFull
        ? project.recordOverrides['mine.explosion.push_pct']
        : override('mine.explosion.push_pct');
      if (
        silencesMainBlast ||
        mineForceFull ||
        bodyChanged('damage') ||
        mineExplosionBias !== undefined ||
        mineExplosionPush !== undefined
      ) {
        lines.push('        explosion = {');
        if (silencesMainBlast) {
          // The custom explosion in `on_explode` replaces the mine's own blast
          // (the electric mine silences it the same way).
          lines.push('          power = 0,');
          lines.push('          push_pct = 0,');
        } else if (mineForceFull || bodyChanged('damage')) {
          lines.push(`          power = ${body.damage ?? 50},`);
        }
        if (!silencesMainBlast && mineExplosionBias !== undefined) {
          lines.push(`          bias = ${mineExplosionBias},`);
        }
        if (!silencesMainBlast && mineExplosionPush !== undefined) {
          lines.push(`          push_pct = ${mineExplosionPush},`);
        }
        lines.push('        },');
      }
      lines.push('      },');
    }
  } else if (project.fireType === 'cursor' && project.teleport && !usesFireSeqNestedProj) {
    if (!carriedHooks.has('on_select')) {
      lines.push('      on_select = { cursor = true },');
    }
  } else if (
    !usesActorBase &&
    !meleeGun &&
    (usesFireSeqNestedProj ||
      (project.fireType === 'power' && !project.canister) ||
      (project.fireType === 'drop' && body.fuse) ||
      // A missile strike (`strike.munition = 2`) reads the missile body 0x14
      // bytes further in (`record.rs` STRIKE_SHIFT). Mine strikes (0) use the
      // shifted `mine` table above and Worm Strikes (1) ignore the body slab.
      // Under Lua airstrike takeover, non-missile payloads emit no missile table,
      // while missile payloads wrap `missile` / `clusters` inside `projectile`.
      (isNativeStrike && (usesAirstrikeMissile || (!usesAirstrike && isMissileStrike))))
  ) {
    // Missile family only. Arrow, spray, gun and special records have their own
    // layouts; giving them `missile` tables is refused by the engine.
    const projLinesStart = lines.length;
    const missileStart = lines.length;
    lines.push('      missile = {');

    const powerChanged = bodyChanged('damage');
    const pushPct = override('missile.explosion.push_pct');
    const explosionBias = override('missile.explosion.bias');
    const explosionVariation = override('missile.explosion.variation');
    if (
      powerChanged ||
      pushPct !== undefined ||
      explosionBias !== undefined ||
      explosionVariation !== undefined ||
      silencesMainBlast
    ) {
      lines.push('        explosion = {');
      if (silencesMainBlast) {
        // The custom explosion in `on_explode` does the damage, push and
        // crater; a power here would blast a second time.
        lines.push('          power = 0,');
        lines.push('          push_pct = 0,');
      } else if (powerChanged) lines.push(`          power = ${body.damage},`);
      if (!silencesMainBlast && pushPct !== undefined) {
        lines.push(`          push_pct = ${pushPct},`);
      }
      if (explosionBias !== undefined) lines.push(`          bias = ${explosionBias},`);
      if (explosionVariation !== undefined) {
        lines.push(`          variation = ${explosionVariation},`);
      }
      lines.push('        },');
    }

    // Emit whenever the value differs from the imported baseline, even if it
    // is the API's 100 default: the base `.wep` may have had another value.
    if (bodyChanged('gravity_pct')) {
      lines.push(`        gravity_pct = ${body.gravity_pct},`);
    }
    if (bodyChanged('wind_pct')) {
      lines.push(`        wind_pct = ${body.wind_pct},`);
    }

    // `fuse` (0x8C) and `countdown` (0x88) are separate native timers.
    const fuseChanged = bodyChanged('fuse') || bodyChanged('fuse_time_ms');
    if (usesAirstrikeMissile) {
      // `wa.weapons.launch` reads the missile's lifetime from `missile.fuse` (`0`
      // detonates on spawn), so never emit `fuse = 0` inside an airstrike
      // takeover `projectile` table and provide a safe 3000 ms floor if the
      // projectile donor's own fuse is 0 (such as `stock.grenade`).
      if (body.fuse && body.fuse_time_ms > 0) {
        if (fuseChanged) {
          lines.push(`        fuse = ${body.fuse_time_ms},`);
        }
      } else if (!(baseBody && baseBody.fuse && baseBody.fuse_time_ms > 0)) {
        lines.push('        fuse = 3000,');
      }
    } else if (fuseChanged) {
      if (body.fuse && body.fuse_time_ms > 0) {
        lines.push(`        fuse = ${body.fuse_time_ms},`);
      } else {
        // 0 restores impact detonation when the base had a timer.
        lines.push('        fuse = 0,');
      }
    }
    if (bodyChanged('countdown_ms')) {
      lines.push(`        countdown = ${body.countdown_ms ?? 0},`);
    }

    const explodeOnSpace = override('missile.explode_on_space');
    if (explodeOnSpace !== undefined) {
      lines.push(`        explode_on_space = ${explodeOnSpace ? 'true' : 'false'},`);
    }

    // Optional native pre-explosion sound: `{ enabled, sound, before }`.
    const explosionSoundEnabled = override('missile.explosion_sound.enabled');
    const explosionSound = override('missile.explosion_sound.sound');
    const explosionSoundBefore = override('missile.explosion_sound.before');
    if (
      explosionSoundEnabled !== undefined ||
      explosionSound !== undefined ||
      explosionSoundBefore !== undefined
    ) {
      lines.push('        explosion_sound = {');
      if (explosionSoundEnabled !== undefined) {
        lines.push(`          enabled = ${explosionSoundEnabled ? 'true' : 'false'},`);
      }
      if (explosionSound !== undefined) lines.push(`          sound = ${explosionSound},`);
      if (explosionSoundBefore !== undefined) {
        lines.push(`          before = ${explosionSoundBefore},`);
      }
      lines.push('        },');
    }

    // Native flight sprite and animation. A custom `sb.flight` sheet is drawn
    // by a follower actor, not by WA's missile, so the sprite-builder's
    // ANIM_TYPE (`track`, `rotation`, `slow`, ...) must NOT be written to the
    // record's `animation`: that field is WA's native selector (0..5).
    const spriteOverride = override('missile.sprite');
    if (builderOn && !(action === 'roam' && roamWalkPose !== 0)) {
      // The builder classifies a missile as the primary only when `m.sprite` is
      // zero at first sight (a cluster bit carries its record's own bit sprite).
      // This write is unconditional: an imported `.wep` baseline or a
      // `missile.sprite` override must not leave WA's sprite in place, or the
      // primary would classify as a cluster bit and draw small.
      //
      // Roaming is the exception, and only while its walk pose can draw: the
      // record `sprite` is what WA animates on the ground, so it is kept and
      // its id is handed to the builder (`walk = <id>`) to identify the primary
      // with. With no usable pose the sprite is zeroed and the builder draws the
      // walk from its own sheet too.
      lines.push('        sprite = 0,');
      zeroedSprite = true;
    } else if (spriteOverride !== undefined) {
      if (spriteOverride === 0 || spriteOverride === '0') {
        lines.push('        sprite = 0,');
        zeroedSprite = true;
      } else if (!isNaN(Number(spriteOverride))) {
        lines.push(`        sprite = ${Number(spriteOverride)},`);
      } else {
        lines.push(`        sprite = ${luaQuote(String(spriteOverride))},`);
      }
    } else if (
      missileSpriteEnabled &&
      action !== 'roam' &&
      project.missileSprite?.hideStock &&
      (!baseline || !same(project.missileSprite?.hideStock, baseline.missileSprite?.hideStock))
    ) {
      // `hideStock` hides WA's normal flight sprite; a roam record's `sprite`
      // is the walking pose, so it never applies there.
      lines.push('        sprite = 0,');
      zeroedSprite = true;
    } else if (
      missileSpriteEnabled &&
      !usesMissileSprite &&
      project.missileSprite?.stockSprite &&
      (!baseline || !same(project.missileSprite?.stockSprite, baseline.missileSprite?.stockSprite))
    ) {
      lines.push(`        sprite = ${luaQuote(project.missileSprite.stockSprite)},`);
    }

    const baseMissileAnim = Number(baseOverrides['missile.animation'] ?? 0);
    const animation =
      zeroedSprite && baseMissileAnim !== 0
        ? 0
        : override('missile.animation');
    if (animation !== undefined) {
      lines.push(`        animation = ${animation},`);
    }
    const speedPct = override('missile.speed_pct');
    if (speedPct !== undefined) {
      lines.push(`        speed_pct = ${speedPct},`);
    }
    const randomMotion = override('missile.random_motion');
    if (randomMotion !== undefined) {
      lines.push(`        random_motion = ${randomMotion},`);
    }
    const collisionShape = override('missile.collision_shape');
    if (collisionShape !== undefined) {
      lines.push(`        collision_shape = ${collisionShape},`);
    }
    const alarmWorms = override('missile.alarm_worms');
    if (alarmWorms !== undefined) {
      lines.push(`        alarm_worms = ${alarmWorms ? 'true' : 'false'},`);
    }

    // `ends_on_contact` stops the projectile. It is deliberately separate from
    // `bounce.hits`, which only adds targets the bounce action reacts to.
    const baseEndsOnContact = baseOverrides['missile.ends_on_contact'];
    const rawEndsOnContact =
      project.recordOverrides['missile.ends_on_contact'] ?? baseOverrides['missile.ends_on_contact'];
    const adjustedEndsOnContact =
      collisionOverridesMain && collisionCfg
        ? applyCollisionEndsOnContact(
            (rawEndsOnContact as Record<string, boolean> | undefined) ?? {},
            collisionCfg.triggers,
          )
        : undefined;
    const endsOnContact =
      adjustedEndsOnContact !== undefined
        ? !baseline || !sameGroup(adjustedEndsOnContact, baseEndsOnContact)
          ? luaMaskTable(adjustedEndsOnContact as Record<string, unknown>)
          : null
        : luaMaskTable(override('missile.ends_on_contact'));
    if (endsOnContact !== null) {
      lines.push(`        ends_on_contact = ${endsOnContact},`);
    }

    // Particle Trail Settings
    const trailKeys = [
      'missile.trail.enabled',
      'missile.trail.sprite',
      'missile.trail.power',
      'missile.trail.speed',
      'missile.trail.bubbles_per_second',
    ];
    const trailEnabled = project.recordOverrides['missile.trail.enabled'];
    if (
      builderOn &&
      project.missileSprite?.trail?.enabled &&
      (project.missileSprite.trail.hideNativeTrail ?? true)
    ) {
      // The custom brush owns this round's smoke. Sprite 0 is the engine's
      // "no trail" value, so the stock puffs do not draw under the particles.
      lines.push('        trail = { sprite = 0 },');
    } else if (missileTrailArt) {
      // A pack image replaces the stock trail sprite for this weapon only; the
      // engine loads it and writes its id into the native trail field.
      lines.push('        trail = {');
      lines.push(`          sprite = ${luaQuote(missileTrailArt)},`);
      const packTrailPower = project.recordOverrides['missile.trail.power'];
      if (packTrailPower !== undefined) {
        lines.push(`          power = ${packTrailPower},`);
      }
      const packTrailSpeed = project.recordOverrides['missile.trail.speed'];
      if (packTrailSpeed !== undefined) {
        lines.push(`          speed = ${packTrailSpeed},`);
      }
      const packTrailBubbles = project.recordOverrides['missile.trail.bubbles_per_second'];
      if (packTrailBubbles !== undefined) {
        lines.push(`          bubbles_per_second = ${packTrailBubbles},`);
      }
      lines.push('        },');
    } else if (trailEnabled === false && baseOverrides['missile.trail.enabled']) {
      // Clearing a trail inherited from the imported record: sprite 0 is the
      // engine's "no trail" value.
      lines.push('        trail = { sprite = 0 },');
    } else if (overrideTouched(...trailKeys) && trailEnabled) {
      lines.push('        trail = {');
      // A name must be a *stock* sprite (`smklt25`, ...). The engine resolves
      // stock names and treats anything else as a bundle path, so an unknown
      // name fails the whole install ("sprites entry 'smoke' must be a pack
      // PNG/GIF or frame folder"). Fall back to WA's own trail sprite rather
      // than emit a broken one; the editor flags the value in the UI.
      const trSprite =
        resolveStockSprite(project.recordOverrides['missile.trail.sprite'] ?? 'smklt25') ??
        'smklt25';
      if (typeof trSprite === 'number') {
        lines.push(`          sprite = ${trSprite},`);
      } else {
        lines.push(`          sprite = ${luaQuote(trSprite)},`);
      }
      lines.push(`          power = ${project.recordOverrides['missile.trail.power'] ?? 25},`);
      lines.push(`          speed = ${project.recordOverrides['missile.trail.speed'] ?? 250},`);
      if (project.recordOverrides['missile.trail.bubbles_per_second'] !== undefined) {
        lines.push(`          bubbles_per_second = ${project.recordOverrides['missile.trail.bubbles_per_second']},`);
      }
      lines.push('        },');
    }

    const impactParticles = override('missile.impact_particles');
    if (impactParticles !== undefined) {
      lines.push(`        impact_particles = ${impactParticles ? 'true' : 'false'},`);
    }

    const flightSound = override('missile.flight_sound');
    if (flightSound !== undefined) {
      lines.push(`        flight_sound = ${flightSound},`);
    }
    const launchSound = override('missile.launch_sound');
    if (launchSound !== undefined) {
      lines.push(`        launch_sound = ${launchSound},`);
    }

    // Single Missile Action (only one wins: none | bounce | homing | roam | dig)
    // Airstrike takeover missiles use scripted Lua homing toward the click
    // coordinates (`air.install` `homing`), because `wa.weapons.launch` pins
    // WA's native homing target to the sky drop point.
    const emitMainAction =
      usesAirstrikeMissile && action === 'homing' ? 'none' : action;
    if (actionChanged) {
      lines.push(`        action = ${luaQuote(emitMainAction)},`);
    }
    const bounceTouched =
      collisionOverridesMain ||
      actionChanged ||
      bodyChanged('bounce_pct') ||
      overrideTouched(
        'missile.bounce.terrain_keep_speed_pct',
        'missile.bounce.max_bounces',
        'missile.bounce.sound',
        'missile.bounce.hits',
        'missile.bounce.contact_sides',
        'missile.bounce.extra_reverse_chance_pct',
        'missile.bounce.explosion.bias',
        'missile.bounce.explosion.push_pct',
        'missile.bounce.explosion.power',
        'missile.bounce.explosion.variation'
      );
    // When switching action groups (`fullGroup`), read the project's values
    // directly instead of subtracting stale dummy bytes from the old action's
    // baseline slab, while still guarding pack sprite paths.
    const groupVal = (key: string): any => {
      if (!fullGroup) return override(key);
      const value = project.recordOverrides[key];
      if (value === undefined) return undefined;
      if (isSpriteField(key) && !pathSpriteKeys.has(key) && looksLikePackPath(value)) {
        if (!droppedSpritePaths.includes(key)) droppedSpritePaths.push(key);
        return undefined;
      }
      return value;
    };
    if (action === 'bounce' && bounceTouched) {
      lines.push('        bounce = {');
      if (fullGroup || bodyChanged('bounce_pct')) {
        lines.push(`          bounciness = ${body.bounce_pct ?? 0},`);
      }
      // Every other field of the group is written in full on an action change:
      // each one shares its slot with the previous action's field (see
      // `fullGroup`).
      const groupInt = (key: string, name: string, fallback = 0) => {
        const v = groupVal(key);
        if (v === undefined && !fullGroup) return;
        lines.push(`          ${name} = ${v ?? fallback},`);
      };
      // Fallbacks match what the bounce panel shows when a field is unset
      // (terrain keep-speed is 75 there, not 0).
      groupInt('missile.bounce.terrain_keep_speed_pct', 'terrain_keep_speed_pct', 75);
      if (collisionOverridesMain && collisionCfg) {
        lines.push(`          max_bounces = ${collisionCfg.limit},`);
      } else {
        groupInt('missile.bounce.max_bounces', 'max_bounces');
      }
      // 0xB4: bounce sound / homing trail sprite / dig dive sprite / roam step.
      groupInt('missile.bounce.sound', 'sound');
      if (collisionOverridesMain) {
        lines.push('          contact_sides = 31,');
      } else {
        groupInt('missile.bounce.contact_sides', 'contact_sides');
      }
      groupInt('missile.bounce.extra_reverse_chance_pct', 'extra_reverse_chance_pct');

      const bounceExplosionBias = groupVal('missile.bounce.explosion.bias');
      const bounceExplosionPush = groupVal('missile.bounce.explosion.push_pct');
      const bounceExplosionPower = groupVal('missile.bounce.explosion.power');
      const bounceExplosionVariation = groupVal('missile.bounce.explosion.variation');
      if (
        fullGroup ||
        bounceExplosionBias !== undefined ||
        bounceExplosionPush !== undefined ||
        bounceExplosionPower !== undefined ||
        bounceExplosionVariation !== undefined
      ) {
        lines.push('          explosion = {');
        if (fullGroup || bounceExplosionBias !== undefined) {
          lines.push(`            bias = ${bounceExplosionBias ?? 0},`);
        }
        if (fullGroup || bounceExplosionPush !== undefined) {
          lines.push(`            push_pct = ${bounceExplosionPush ?? 100},`);
        }
        if (fullGroup || bounceExplosionPower !== undefined) {
          lines.push(`            power = ${bounceExplosionPower ?? 0},`);
        }
        if (fullGroup || bounceExplosionVariation !== undefined) {
          lines.push(`            variation = ${bounceExplosionVariation ?? 0},`);
        }
        lines.push('          },');
      }

      // `bounce.hits` is the bounce action's own target selection. It is added
      // to `ends_on_contact`, never a replacement for it. The mask leaves the
      // `impact_particles` bit alone (it shares this dword).
      const rawBounceHits =
        collisionOverridesMain && collisionCfg
          ? applyCollisionBounceHits(
              (project.recordOverrides['missile.bounce.hits'] ??
                baseOverrides['missile.bounce.hits']) as Record<string, boolean> | undefined,
              collisionCfg.triggers,
            )
          : groupVal('missile.bounce.hits');
      const bounceHits = luaMaskTable(rawBounceHits);
      if (bounceHits !== null) {
        lines.push(`          hits = ${bounceHits},`);
      } else if (fullGroup) {
        lines.push('          hits = {},');
      }
      lines.push('        },');
    } else if (
      emitMainAction === 'homing' &&
      (!!homingState ||
        homingBuilder ||
        zeroMainHoming ||
        !!missileHomingTrailArt ||
        actionChanged ||
        bodyChanged('homing') ||
        bodyChanged('homing_arm_ms') ||
        bodyChanged('homing_time_ms') ||
        overrideTouched(
          'missile.homing.sprite',
          'missile.homing.animation',
          'missile.homing.trail.sprite',
          'missile.homing.trail.power',
          'missile.homing.trail.speed',
          'missile.homing.trail.bubbles_per_second'
        ))
    ) {
      lines.push('        homing = {');
      lines.push(`          kind = ${luaQuote(body.homing !== 'off' ? body.homing : 'lock')},`);
      lines.push(`          arm = ${body.homing_arm_ms ?? 1000},`);
      lines.push(`          time = ${body.homing_time_ms ?? 8000},`);

      // The builder draws the homing sheet (or keeps the flight sheet when set
      // to `inherit`), so WA's own homing sprite has to go or it draws under
      // ours (0xAC is art only). `native` keeps the record's own homing sprite.
      // For an air strike with a claim-level body `sprite`, keeping `homing.sprite`
      // equal to the donor's body id lets `retarget_strike_sprite_id` carry that
      // sheet into 0xC0 instead of zeroing the homing bomb to invisible.
      const strikeHomingFollowsBody = Boolean(
        strikeBodyArt && !usesAirstrike && !usesFireSeqNestedProj && !zeroMainHoming && !homingState,
      );
      const homingSprite = zeroMainHoming
        ? 0
        : homingState?.assigned.homing_sprite !== undefined
          ? homingState.assigned.homing_sprite
          : fullGroup
            ? (groupVal('missile.homing.sprite') ??
              (strikeHomingFollowsBody &&
              baseOverrides['missile.sprite'] !== undefined &&
              baseOverrides['missile.sprite'] !== ''
                ? baseOverrides['missile.sprite']
                : 0))
            : override('missile.homing.sprite');
      if (homingSprite !== undefined) {
        if (homingSprite === 0 || homingSprite === '0' || homingSprite === '') {
          lines.push('          sprite = 0,');
        } else if (!isNaN(Number(homingSprite))) {
          lines.push(`          sprite = ${Number(homingSprite)},`);
        } else {
          lines.push(`          sprite = ${luaQuote(String(homingSprite))},`);
        }
      }
      const homingAnimation = groupVal('missile.homing.animation');
      const baseHomingAnim = Number(baseOverrides['missile.homing.animation'] ?? 0);
      if (zeroMainHoming) {
        if (fullGroup || baseHomingAnim !== 0 || homingAnimation !== undefined) {
          lines.push('          animation = 0,');
        }
      } else if (fullGroup || homingAnimation !== undefined) {
        const resolvedHomingAnim =
          homingAnimation ??
          (strikeHomingFollowsBody
            ? (override('missile.animation') ?? Number(baseOverrides['missile.animation'] ?? 0))
            : 0);
        lines.push(`          animation = ${resolvedHomingAnim},`);
      }

      const homingTrailSprite = groupVal('missile.homing.trail.sprite');
      const homingTrailPower = groupVal('missile.homing.trail.power');
      const homingTrailSpeed = groupVal('missile.homing.trail.speed');
      const homingTrailBubbles = groupVal('missile.homing.trail.bubbles_per_second');
      const hideHomingNativeTrail =
        builderOn &&
        homingBuilder &&
        !!project.behaviorArt?.homing?.trail?.enabled &&
        (project.behaviorArt.homing.trail.hideNativeTrail ?? true);
      // Written in full on an action switch: 0xB4 is also the bounce sound, so
      // a donor's leftover (the grenade's 113) would be drawn as the homing
      // trail's sprite -- `oildrum4` with its own odd particle gravity.
      if (
        hideHomingNativeTrail ||
        !!missileHomingTrailArt ||
        fullGroup ||
        homingTrailSprite !== undefined ||
        homingTrailPower !== undefined ||
        homingTrailSpeed !== undefined ||
        homingTrailBubbles !== undefined
      ) {
        lines.push('          trail = {');
        if (hideHomingNativeTrail) {
          // The custom brush owns this window; zero the engine's own trail so
          // its puffs never draw under the particles.
          lines.push('            sprite = 0, power = 0, speed = 0,');
        } else {
          if (missileHomingTrailArt) {
            lines.push(`            sprite = ${luaQuote(missileHomingTrailArt)},`);
          } else {
            const hts = fullGroup ? (homingTrailSprite ?? 0) : homingTrailSprite;
            if (hts !== undefined) {
              if (hts === 0 || hts === '0' || hts === '') {
                lines.push('            sprite = 0,');
              } else if (!isNaN(Number(hts))) {
                lines.push(`            sprite = ${Number(hts)},`);
              } else {
                lines.push(`            sprite = ${luaQuote(String(hts))},`);
              }
            }
          }
          if (fullGroup || homingTrailPower !== undefined) {
            lines.push(`            power = ${homingTrailPower ?? 0},`);
          }
          if (fullGroup || homingTrailSpeed !== undefined) {
            lines.push(`            speed = ${homingTrailSpeed ?? 0},`);
          }
          if (fullGroup || homingTrailBubbles !== undefined) {
            lines.push(`            bubbles_per_second = ${homingTrailBubbles ?? 0},`);
          }
        }
        lines.push('          },');
      }
      lines.push('        },');
    } else if (
      action === 'roam' &&
      project.roamConfig &&
      (fullGroup || roamTouched || !!roamFlightState || !!gasState)
    ) {
      const r = project.roamConfig;
      const roamStart = lines.length;
      lines.push('        roam = {');
      if (roamChanged('walk_speed')) {
        lines.push(`          walk_speed = ${r.walk_speed ?? 2},`);
      }
      if (roamChanged('step_height')) {
        lines.push(`          step_height = ${r.step_height ?? 4},`);
      }
      if (roamChanged('terrain_offset')) {
        lines.push(`          terrain_offset = ${r.terrain_offset ?? 0},`);
      }
      if (roamChanged('hits')) {
        const roamHits = luaMaskTable(r.hits as Record<string, unknown>);
        if (roamHits !== null) lines.push(`          hits = ${roamHits},`);
      }
      if (roamChanged('flight_hits')) {
        const roamFlightHits = luaMaskTable(r.flight_hits as Record<string, unknown>);
        if (roamFlightHits !== null) lines.push(`          flight_hits = ${roamFlightHits},`);
      }
      if (
        roamChanged('edge_jump_angle_deg') ||
        roamChanged('edge_jump_speed') ||
        roamChanged('edge_jump_sound')
      ) {
        lines.push('          edge_jump = {');
        if (roamChanged('edge_jump_angle_deg')) {
          lines.push(`            angle_deg = ${r.edge_jump_angle_deg ?? 0},`);
        }
        if (roamChanged('edge_jump_speed')) {
          lines.push(`            speed = ${r.edge_jump_speed ?? 0},`);
        }
        if (roamChanged('edge_jump_sound')) {
          lines.push(`            sound = ${r.edge_jump_sound ?? 0},`);
        }
        lines.push('          },');
      }
      if (
        roamChanged('jump_angle_deg') ||
        roamChanged('jump_speed') ||
        roamChanged('jump_sound')
      ) {
        lines.push('          jump = {');
        if (roamChanged('jump_angle_deg')) {
          lines.push(`            angle_deg = ${r.jump_angle_deg ?? 0},`);
        }
        if (roamChanged('jump_speed')) {
          lines.push(`            speed = ${r.jump_speed ?? 0},`);
        }
        if (roamChanged('jump_sound')) {
          lines.push(`            sound = ${r.jump_sound ?? 0},`);
        }
        lines.push('          },');
      }
      if (
        !!gasState ||
        roamChanged('gas_start_delay_ms') ||
        roamChanged('gas_poison_power') ||
        roamChanged('gas_animal_sprite')
      ) {
        lines.push('          gas = {');
        if (roamChanged('gas_start_delay_ms')) {
          lines.push(`            start_delay_ms = ${r.gas_start_delay_ms ?? 0},`);
        }
        if (roamChanged('gas_poison_power')) {
          lines.push(`            poison_power = ${r.gas_poison_power ?? 0},`);
        }
        const gasSprite =
          gasState?.assigned.gas_sprite !== undefined
            ? gasState.assigned.gas_sprite
            : roamChanged('gas_animal_sprite')
              ? r.gas_animal_sprite ?? 0
              : undefined;
        if (gasSprite !== undefined) {
          lines.push(`            animal_sprite = ${gasSprite},`);
        }
        lines.push('          },');
      }
      lines.push('        },');
      // `flight_1`/`flight_2` live in `sheep`, so a record whose only roam
      // difference is those made `roamTouched` true while no `roam` row
      // followed. An empty group writes nothing and made a re-export differ
      // from the export it came from (the sheep test), so it is dropped.
      if (lines.length === roamStart + 2) lines.splice(roamStart, 2);
    } else if (
      action === 'dig' &&
      project.digConfig &&
      // `fullGroup` (an action switch): the donor's slab held another action's
      // values, so the group has to be written even where our own value is the
      // default -- otherwise `action = "dig"` reaches the engine with no `dig`
      // table at all.
      (zeroMainDig ||
        hasMainDigPackArt ||
        fullGroup ||
        digTouched ||
        (digState?.scope === 'main' && !!digState))
    ) {
      const d = project.digConfig;
      const digMainState = digState?.scope === 'main' ? digState : undefined;
      const nativeDig = builderOn && !digUsesBuilder;
      const digRows: string[] = [];
      const digField = (
        field: 'dig_dive' | 'dig_1' | 'dig_2' | 'dig_3',
        key: 'dive_sprite' | 'sprite_1' | 'sprite_2' | 'sprite_3',
        name: string
      ) => {
        if (zeroMainDig) {
          digRows.push(`          ${name} = 0,`);
          return;
        }
        const packPath = mainDigArt[field];
        if (packPath) {
          digRows.push(`          ${name} = ${luaQuote(packPath)},`);
          return;
        }
        const assigned = digMainState?.assigned[field];
        const value =
          assigned !== undefined
            ? assigned
            : digChanged(key)
              ? d[key] ?? 0
              : undefined;
        const row = digSpriteRow(value, zeroMainDig, nativeDig);
        if (row !== undefined) digRows.push(`          ${name} = ${row},`);
      };
      digField('dig_dive', 'dive_sprite', 'dive_sprite');
      digField('dig_1', 'sprite_1', 'sprite_1');
      digField('dig_2', 'sprite_2', 'sprite_2');
      digField('dig_3', 'sprite_3', 'sprite_3');
      if (zeroMainDig || digChanged('sound') || digRows.length > 0) {
        lines.push('        dig = {');
        // 0xB0 is also `homing.animation` and the bounce keep-speed: on an
        // action switch the donor's number would be played as the dig sound.
        if (zeroMainDig || fullGroup || digChanged('sound')) {
          lines.push(`          sound = ${d.sound ?? 90},`);
        }
        lines.push(...digRows);
        lines.push('        },');
      }
    }

    // Payload Burst Selection
    const burstTouched =
      burstChanged || (burst === 'clusters' && clustletTouched) || (burst === 'fire' && fireTouched);
    if (burstTouched) {
      if (burst === 'fire' && project.fireConfig) {
        lines.push('        burst = "fire",');
        lines.push('        fire = {');
        lines.push(`          spread_delay_ms = ${project.fireConfig.spread_delay_ms ?? 30},`);
        lines.push(`          burn_time_ms = ${project.fireConfig.burn_time_ms ?? 1500},`);
        lines.push(`          spread_generations = ${project.fireConfig.spread_generations ?? 10},`);
        const rawDecay = project.fireConfig.decay_mode as string | undefined;
        const decayMode = rawDecay === 'at_turn_start' ? 'at_turn_start' : 'instant';
        lines.push(`          decay_mode = ${luaQuote(decayMode)},`);
        lines.push('        },');
      } else if (burst === 'clusters') {
        lines.push('        burst = "clusters",');
      } else {
        lines.push('        burst = "nothing",');
      }
    }

    if (lines.length === missileStart + 1) {
      // Nothing to override: leave the .wep record untouched.
      lines.pop();
    } else {
      lines.push('      },');
    }

    // Roaming sheep art is a top-level `sheep` group, not part of `missile`.
    const roamFlightOne = project.roamConfig?.flight_1 ?? 0;
    const roamFlightTwo = project.roamConfig?.flight_2 ?? 0;
    const sheepTouched =
      !!baseline &&
      !same(
        { flight_1: roamFlightOne, flight_2: roamFlightTwo },
        {
          flight_1: baseline.roamConfig?.flight_1,
          flight_2: baseline.roamConfig?.flight_2,
        }
      );
    // `sheep_sprites` installs both sheets and writes these two fields itself
    // after the record tables are applied, so numbering them here would only be
    // overwritten (and a 0 would look like it did something).
    const builderOwnsRoamFlight = builderOn && action === 'roam' && !roamGrounded(project);
    const roamSheetsOwnFlyingState = roamSheetsOwnFlight(project);
    // A stock-based project has no baseline and starts at 0/0, so writing the
    // group on "no baseline" alone would delete WA's flying art on an untouched
    // weapon. Only an explicit id, a changed import, or the builder owning the
    // state writes it.
    const writesSheep =
      builderOwnsRoamFlight ||
      roamGrounded(project) ||
      !!roamFlightState ||
      sheepTouched ||
      roamFlightOne !== 0 ||
      roamFlightTwo !== 0;
    if (action === 'roam' && !roamSheetsOwnFlyingState && writesSheep) {
      lines.push('      sheep = {');
      // A builder sheet is drawn by its follower, so WA's two flown sprites
      // have to go or they draw underneath it. `missile.sprite` is untouched:
      // for roaming it is the walking pose, not flight art.
      //
      // In WA, `flight_1 = 0` disables Super Sheep takeoff on Space press (WA
      // uses non-zero as a capability check). We use unassigned sentinel 699: it
      // passes that check and draws nothing, so the builder's own sheet is the
      // only art once the animal is airborne.
      // Grounded writes the record's own 0, the value WA reads as "no
      // takeoff". A builder that owns the flight instead gets the unassigned
      // sentinel, which passes WA's capability check and draws nothing.
      const grounded = roamGrounded(project);
      const flightOne = grounded
        ? 0
        : builderOwnsRoamFlight
          ? ROAM_FLY_SENTINEL
          : roamFlightState?.assigned.roam_flight_1 !== undefined
            ? roamFlightState.assigned.roam_flight_1
            : roamFlightOne;
      const flightTwo = grounded
        ? 0
        : builderOwnsRoamFlight
          ? ROAM_FLY_SENTINEL
          : roamFlightState?.assigned.roam_flight_2 !== undefined
            ? roamFlightState.assigned.roam_flight_2
            : roamFlightTwo;
      lines.push(`        flight_1 = ${flightOne},`);
      lines.push(`        flight_2 = ${flightTwo},`);
      lines.push('      },');
    }

    // Clusters block. `clusters.bit` is the child missile body, so it takes
    // the same action groups as `missile` (bounce/homing), not just a damage
    // number. The `.wep` importer decodes the child action at 0x168.
    if (
      burst === 'clusters' &&
      (burstTouched ||
        clustletTouched ||
        collisionOverridesBits ||
        clusterBitTrailArt ||
        clusterBitHomingTrailArt ||
        hasBitDigPackArt ||
        bitRoleActive ||
        silencesBitBlast ||
        !!homingBitState ||
        digState?.scope === 'bit')
    ) {
      const c = body.clustlet;
      const baseCluster = baseBody?.clustlet;
      lines.push('      clusters = {');
      if (clustletChanged('count')) lines.push(`        count = ${c.count ?? 5},`);
      if (clustletChanged('angle')) lines.push(`        angle = ${c.angle ?? 0},`);
      if (clustletChanged('spread')) lines.push(`        spread = ${c.spread ?? 45},`);
      if (clustletChanged('power')) {
        lines.push(`        launch_power_pct = ${c.power ?? 0},`);
      }
      if (clustletChanged('power_variation')) {
        lines.push(`        power_variation_pct = ${c.power_variation ?? 0},`);
      }

      const bitAction = effectiveBitAction;
      // `clustletChanged` already covers a bit action switch (it is the same
      // shared-slab problem as the primary's `fullGroup`).
      const bitRoamChanged = (key: keyof RoamActionConfig) =>
        bitActionChangedEarly || !same(c.roam?.[key], baseCluster?.roam?.[key]);
      const bitDigChanged = (key: keyof DigActionConfig) =>
        bitActionChangedEarly || !same(c.dig?.[key], baseCluster?.dig?.[key]);

      const bitTouched = [
        'bit_action',
        'roam',
        'dig',
        'sprite',
        'sprite_count',
        'animation',
        'damage',
        'explosion_bias',
        'explosion_push_pct',
        'explosion_variation',
        'gravity_pct',
        'wind_pct',
        'speed_pct',
        'countdown_ms',
        'fuse',
        'flight_sound',
        'explosion_sound_enabled',
        'explosion_sound',
        'explosion_sound_before',
        'explode_on_space',
        'ends_on_contact',
        'homing',
        'homing_arm_ms',
        'homing_time_ms',
        'homing_sprite',
        'homing_animation',
        'homing_trail_sprite',
        'homing_trail_power',
        'homing_trail_speed',
        'homing_trail_bubbles',
        'trail',
        'trail_power',
        'trail_speed',
        'trail_bubbles',
        'contact',
        'bounce_explode',
        'bounce_power',
        'bounces',
        'bounciness',
        'bounce_hits',
        'bounce_terrain_keep_speed_pct',
        'bounce_sound',
        'bounce_contact_sides',
        'bounce_extra_reverse_chance_pct',
        'bounce_explosion_bias',
        'bounce_explosion_push_pct',
        'bounce_explosion_variation',
      ].some((key) => clustletChanged(key as keyof ClustletConfig));

      if (
        bitTouched ||
        bitActionChangedEarly ||
        collisionOverridesBits ||
        clusterBitTrailArt ||
        clusterBitHomingTrailArt ||
        hasBitDigPackArt ||
        bitRoleActive ||
        silencesBitBlast ||
        !!homingBitState ||
        digState?.scope === 'bit'
      ) {
        lines.push('        bit = {');
        const emitBitAction =
          usesAirstrikeMissile && bitAction === 'homing' ? 'none' : bitAction;
        if (bitActionChangedEarly || (usesAirstrikeMissile && bitAction === 'homing')) {
          lines.push(`          action = ${luaQuote(emitBitAction)},`);
        }

        const bitNeedsMarker = builderOn && burst === 'clusters';
        if (bitNeedsMarker) {
          // The builder's classifier reads `m.sprite` at first sight; a zero
          // bit sprite would classify as the primary. Keep a real stock id and
          // one sheet id (`sprite_count` counts ids, not frames). The id must
          // also differ from a roaming animal's walk pose: that pose is the one
          // nonzero sprite that means "primary".
          const raw = String(c.sprite ?? '');
          const numeric = Number(raw);
          const unusable =
            !raw ||
            raw === '0' ||
            raw.includes('/') ||
            (Number.isFinite(numeric) && numeric === 0) ||
            (roamWalkPose !== 0 && roamWalkPoseId(c.sprite) === roamWalkPose);
          if (unusable) {
            // `cluster` (53) is the fallback marker when the walk pose is
            // `clustlet` (54) itself: equal ids would make every bit the primary.
            lines.push(`          sprite = "${roamWalkPose === 54 ? 'cluster' : 'clustlet'}",`);
          } else if (clustletChanged('sprite') || bitRoleActive) {
            if (!isNaN(numeric) && numeric > 0) lines.push(`          sprite = ${numeric},`);
            else lines.push(`          sprite = ${luaQuote(raw)},`);
          }
          if (bitRoleActive) {
            lines.push('          sprite_count = 1,');
          }
        } else if (clustletChanged('sprite')) {
          const s = c.sprite;
          if (s === '' || s === '0') lines.push('          sprite = 0,');
          else if (!isNaN(Number(s))) lines.push(`          sprite = ${Number(s)},`);
          else lines.push(`          sprite = ${luaQuote(String(s))},`);
        }
        if (!bitRoleActive && clustletChanged('sprite_count')) {
          // `sprite_count` counts sprite ids, and WA divides by it: a record
          // that makes bits with 0 here divides by zero (the engine's own note
          // on `c_sprite_count`). One sheet is the safe floor.
          lines.push(`          sprite_count = ${Math.max(1, c.sprite_count ?? 0)},`);
        }
        if (clustletChanged('animation')) {
          lines.push(`          animation = ${c.animation ?? 0},`);
        }

        const hideBitNativeTrail =
          builderOn &&
          bitMode !== null &&
          !!project.bitFlight?.trail?.enabled &&
          (project.bitFlight.trail.hideNativeTrail ?? true);
        if (
          hideBitNativeTrail ||
          clusterBitTrailArt ||
          clustletChanged('trail') ||
          clustletChanged('trail_power') ||
          clustletChanged('trail_speed') ||
          clustletChanged('trail_bubbles')
        ) {
          lines.push('          trail = {');
          if (hideBitNativeTrail) {
            lines.push('            sprite = 0, power = 0, speed = 0,');
          } else {
            const t = c.trail;
            if (clusterBitTrailArt) {
              // Pack image: `clusters.bit.trail.sprite` accepts a bundle path
              // (unlike `bit.sprite`, which only takes stock ids in the record).
              // The engine loads the sheet for this weapon and writes its id in.
              lines.push(`            sprite = ${luaQuote(clusterBitTrailArt)},`);
            } else if (!t || t === 'none' || t === '0') {
              lines.push('            sprite = 0,');
            } else {
              // Same rule as the primary's trail: an unknown name would be read
              // as a bundle path and break the install.
              const bitTrailSprite = resolveStockSprite(t);
              if (typeof bitTrailSprite === 'number') {
                lines.push(`            sprite = ${bitTrailSprite},`);
              } else if (typeof bitTrailSprite === 'string') {
                lines.push(`            sprite = ${luaQuote(bitTrailSprite)},`);
              }
            }
            if (clustletChanged('trail_power')) {
              lines.push(`            power = ${c.trail_power ?? 0},`);
            }
            if (clustletChanged('trail_speed')) {
              lines.push(`            speed = ${c.trail_speed ?? 0},`);
            }
            if (clustletChanged('trail_bubbles')) {
              lines.push(`            bubbles_per_second = ${c.trail_bubbles ?? 0},`);
            }
          }
          lines.push('          },');
        }

        if (
          silencesBitBlast ||
          clustletChanged('damage') ||
          clustletChanged('explosion_bias') ||
          clustletChanged('explosion_push_pct') ||
          clustletChanged('explosion_variation')
        ) {
          lines.push('          explosion = {');
          if (silencesBitBlast) {
            lines.push('            power = 0,');
            lines.push('            push_pct = 0,');
          } else if (clustletChanged('damage')) {
            lines.push(`            power = ${c.damage ?? 30},`);
          }
          if (clustletChanged('explosion_bias')) {
            lines.push(`            bias = ${c.explosion_bias ?? 0},`);
          }
          if (!silencesBitBlast && clustletChanged('explosion_push_pct')) {
            lines.push(`            push_pct = ${c.explosion_push_pct ?? 100},`);
          }
          if (clustletChanged('explosion_variation')) {
            lines.push(`            variation = ${c.explosion_variation ?? 0},`);
          }
          lines.push('          },');
        }
        // Emit a value whenever it differs from the imported baseline, even
        // when it equals the API's default: the base record may not.
        if (clustletChanged('speed_pct')) {
          lines.push(`          speed_pct = ${c.speed_pct ?? 100},`);
        }
        if (clustletChanged('gravity_pct')) {
          lines.push(`          gravity_pct = ${c.gravity_pct},`);
        }
        if (clustletChanged('wind_pct')) {
          lines.push(`          wind_pct = ${c.wind_pct},`);
        }
        if (clustletChanged('countdown_ms')) {
          lines.push(`          countdown = ${c.countdown_ms ?? 0},`);
        }
        if (clustletChanged('fuse')) {
          lines.push(`          fuse = ${c.fuse ?? 0},`);
        }
        if (clustletChanged('flight_sound')) {
          lines.push(`          flight_sound = ${c.flight_sound ?? 0},`);
        }
        if (
          clustletChanged('explosion_sound_enabled') ||
          clustletChanged('explosion_sound') ||
          clustletChanged('explosion_sound_before')
        ) {
          lines.push('          explosion_sound = {');
          lines.push(
            `            enabled = ${c.explosion_sound_enabled ? 'true' : 'false'},`
          );
          if (clustletChanged('explosion_sound')) {
            lines.push(`            sound = ${c.explosion_sound ?? 0},`);
          }
          if (clustletChanged('explosion_sound_before')) {
            lines.push(`            before = ${c.explosion_sound_before ?? 0},`);
          }
          lines.push('          },');
        }
        if (clustletChanged('explode_on_space')) {
          lines.push(`          explode_on_space = ${c.explode_on_space ? 'true' : 'false'},`);
        }
        if (collisionOverridesBits && collisionCfg) {
          const adjustedBitEnds = applyCollisionEndsOnContact(
            c.ends_on_contact,
            collisionCfg.triggers,
          );
          if (!baseline || !sameGroup(adjustedBitEnds, baseCluster?.ends_on_contact)) {
            const cEndsOnContact = luaMaskTable(adjustedBitEnds as Record<string, unknown>);
            if (cEndsOnContact !== null) {
              lines.push(`          ends_on_contact = ${cEndsOnContact},`);
            }
          }
        } else if (clustletChanged('ends_on_contact')) {
          const cEndsOnContact = luaMaskTable(c.ends_on_contact as Record<string, unknown>);
          if (cEndsOnContact !== null) {
            lines.push(`          ends_on_contact = ${cEndsOnContact},`);
          }
        }

        const bounceTouched = [
          'contact',
          'bounciness',
          'bounces',
          'bounce_explode',
          'bounce_power',
          'bounce_hits',
          'bounce_terrain_keep_speed_pct',
          'bounce_sound',
          'bounce_contact_sides',
          'bounce_extra_reverse_chance_pct',
          'bounce_explosion_bias',
          'bounce_explosion_push_pct',
          'bounce_explosion_variation',
        ].some((key) => clustletChanged(key as keyof ClustletConfig));
        if (bitAction === 'bounce' && (bounceTouched || collisionOverridesBits)) {
          lines.push('          bounce = {');
          if (clustletChanged('bounciness')) {
            lines.push(`            bounciness = ${c.bounciness ?? 0},`);
          }
          if (clustletChanged('bounce_terrain_keep_speed_pct')) {
            lines.push(
              `            terrain_keep_speed_pct = ${c.bounce_terrain_keep_speed_pct ?? 75},`
            );
          }
          if (clustletChanged('bounce_sound')) {
            lines.push(`            sound = ${c.bounce_sound ?? 0},`);
          }
          if (collisionOverridesBits) {
            lines.push('            contact_sides = 31,');
          } else if (clustletChanged('bounce_contact_sides')) {
            lines.push(`            contact_sides = ${c.bounce_contact_sides ?? 0},`);
          }
          if (clustletChanged('bounce_extra_reverse_chance_pct')) {
            lines.push(
              `            extra_reverse_chance_pct = ${c.bounce_extra_reverse_chance_pct ?? 0},`
            );
          }
          if (collisionOverridesBits && collisionCfg) {
            lines.push(`            max_bounces = ${collisionCfg.limit},`);
          } else if (clustletChanged('bounces')) {
            lines.push(`            max_bounces = ${c.bounces ?? 0},`);
          }
          if (
            clustletChanged('bounce_explode') ||
            clustletChanged('bounce_power') ||
            clustletChanged('bounce_explosion_bias') ||
            clustletChanged('bounce_explosion_push_pct') ||
            clustletChanged('bounce_explosion_variation')
          ) {
            lines.push('            explosion = {');
            if (
              clustletChanged('bounce_explode') ||
              clustletChanged('bounce_power')
            ) {
              lines.push(`              power = ${c.bounce_explode ? (c.bounce_power ?? 0) : 0},`);
            }
            if (clustletChanged('bounce_explosion_bias')) {
              lines.push(`              bias = ${c.bounce_explosion_bias ?? 0},`);
            }
            if (clustletChanged('bounce_explosion_push_pct')) {
              lines.push(`              push_pct = ${c.bounce_explosion_push_pct ?? 100},`);
            }
            if (clustletChanged('bounce_explosion_variation')) {
              lines.push(`              variation = ${c.bounce_explosion_variation ?? 0},`);
            }
            lines.push('            },');
          }
          if (collisionOverridesBits && collisionCfg) {
            const cBounceHits = luaMaskTable(
              applyCollisionBounceHits(c.bounce_hits, collisionCfg.triggers) as Record<
                string,
                unknown
              >,
            );
            if (cBounceHits !== null) {
              lines.push(`            hits = ${cBounceHits},`);
            }
          } else if (clustletChanged('bounce_hits')) {
            const cBounceHits = luaMaskTable(c.bounce_hits as Record<string, unknown>);
            if (cBounceHits !== null) {
              lines.push(`            hits = ${cBounceHits},`);
            }
          }
          lines.push('          },');
        }

        const hideBitHomingNativeTrail =
          builderOn &&
          bitHomingBuilder &&
          !!project.behaviorArt?.homing_bit?.trail?.enabled &&
          (project.behaviorArt.homing_bit.trail.hideNativeTrail ?? true);
        if (
          emitBitAction === 'homing' &&
          (hideBitHomingNativeTrail ||
            !!homingBitState ||
            bitHomingBuilder ||
            zeroBitHoming ||
            clustletChanged('homing') ||
            clustletChanged('homing_arm_ms') ||
            clustletChanged('homing_time_ms') ||
            clustletChanged('homing_sprite') ||
            clustletChanged('homing_animation') ||
            !!clusterBitHomingTrailArt ||
            clustletChanged('homing_trail_sprite') ||
            clustletChanged('homing_trail_power') ||
            clustletChanged('homing_trail_speed') ||
            clustletChanged('homing_trail_bubbles'))
        ) {
          lines.push('          homing = {');
          if (clustletChanged('homing')) {
            lines.push(`            kind = ${luaQuote(c.homing)},`);
          }
          const bitHomingSprite = zeroBitHoming
            ? 0
            : homingBitState?.assigned.bit_homing_sprite !== undefined
              ? homingBitState.assigned.bit_homing_sprite
              : clustletChanged('homing_sprite')
                ? c.homing_sprite ?? 0
                : undefined;
          if (bitHomingSprite !== undefined) {
            lines.push(`            sprite = ${bitHomingSprite},`);
          }
          if (
            zeroBitHoming &&
            (baseline?.body?.clustlet?.homing_animation ?? 0) !== 0
          ) {
            lines.push('            animation = 0,');
          } else if (clustletChanged('homing_animation')) {
            lines.push(`            animation = ${c.homing_animation ?? 0},`);
          }
          if (clustletChanged('homing_arm_ms')) {
            lines.push(`            arm = ${c.homing_arm_ms ?? 1000},`);
          }
          if (clustletChanged('homing_time_ms')) {
            lines.push(`            time = ${c.homing_time_ms ?? 8000},`);
          }
          if (
            hideBitHomingNativeTrail ||
            !!clusterBitHomingTrailArt ||
            clustletChanged('homing_trail_sprite') ||
            clustletChanged('homing_trail_power') ||
            clustletChanged('homing_trail_speed') ||
            clustletChanged('homing_trail_bubbles')
          ) {
            lines.push('            trail = {');
            if (hideBitHomingNativeTrail) {
              lines.push('              sprite = 0, power = 0, speed = 0,');
            } else {
              if (clusterBitHomingTrailArt) {
                lines.push(`              sprite = ${luaQuote(clusterBitHomingTrailArt)},`);
              } else if (clustletChanged('homing_trail_sprite')) {
                lines.push(`              sprite = ${c.homing_trail_sprite ?? 0},`);
              }
              if (clustletChanged('homing_trail_power')) {
                lines.push(`              power = ${c.homing_trail_power ?? 0},`);
              }
              if (clustletChanged('homing_trail_speed')) {
                lines.push(`              speed = ${c.homing_trail_speed ?? 0},`);
              }
              if (clustletChanged('homing_trail_bubbles')) {
                lines.push(`              bubbles_per_second = ${c.homing_trail_bubbles ?? 0},`);
              }
            }
            lines.push('            },');
          }
          lines.push('          },');
        }

        if (
          bitAction === 'roam' &&
          c.roam &&
          (clustletChanged('bit_action') || clustletChanged('roam'))
        ) {
          const r = c.roam;
          const bitRoamStart = lines.length;
          lines.push('          roam = {');
          if (bitRoamChanged('walk_speed')) {
            lines.push(`            walk_speed = ${r.walk_speed ?? 2},`);
          }
          if (bitRoamChanged('step_height')) {
            lines.push(`            step_height = ${r.step_height ?? 4},`);
          }
          if (bitRoamChanged('terrain_offset')) {
            lines.push(`            terrain_offset = ${r.terrain_offset ?? 0},`);
          }
          if (bitRoamChanged('hits')) {
            const hits = luaMaskTable(r.hits as Record<string, unknown>);
            if (hits !== null) lines.push(`            hits = ${hits},`);
          }
          if (bitRoamChanged('flight_hits')) {
            const hits = luaMaskTable(r.flight_hits as Record<string, unknown>);
            if (hits !== null) lines.push(`            flight_hits = ${hits},`);
          }
          if (
            bitRoamChanged('edge_jump_angle_deg') ||
            bitRoamChanged('edge_jump_speed') ||
            bitRoamChanged('edge_jump_sound')
          ) {
            lines.push('            edge_jump = {');
            if (bitRoamChanged('edge_jump_angle_deg')) {
              lines.push(`              angle_deg = ${r.edge_jump_angle_deg ?? 0},`);
            }
            if (bitRoamChanged('edge_jump_speed')) {
              lines.push(`              speed = ${r.edge_jump_speed ?? 0},`);
            }
            if (bitRoamChanged('edge_jump_sound')) {
              lines.push(`              sound = ${r.edge_jump_sound ?? 0},`);
            }
            lines.push('            },');
          }
          if (
            bitRoamChanged('jump_angle_deg') ||
            bitRoamChanged('jump_speed') ||
            bitRoamChanged('jump_sound')
          ) {
            lines.push('            jump = {');
            if (bitRoamChanged('jump_angle_deg')) {
              lines.push(`              angle_deg = ${r.jump_angle_deg ?? 0},`);
            }
            if (bitRoamChanged('jump_speed')) {
              lines.push(`              speed = ${r.jump_speed ?? 0},`);
            }
            if (bitRoamChanged('jump_sound')) {
              lines.push(`              sound = ${r.jump_sound ?? 0},`);
            }
            lines.push('            },');
          }
          if (
            bitRoamChanged('gas_start_delay_ms') ||
            bitRoamChanged('gas_poison_power') ||
            bitRoamChanged('gas_animal_sprite')
          ) {
            lines.push('            gas = {');
            if (bitRoamChanged('gas_start_delay_ms')) {
              lines.push(`              start_delay_ms = ${r.gas_start_delay_ms ?? 0},`);
            }
            if (bitRoamChanged('gas_poison_power')) {
              lines.push(`              poison_power = ${r.gas_poison_power ?? 0},`);
            }
            if (bitRoamChanged('gas_animal_sprite')) {
              lines.push(`              animal_sprite = ${r.gas_animal_sprite ?? 0},`);
            }
            lines.push('            },');
          }
          lines.push('          },');
          // Same rule as the round's group: the animal's flying sheets are not
          // rows here, so a difference only in those must not leave `{}`.
          if (lines.length === bitRoamStart + 2) lines.splice(bitRoamStart, 2);
        }

        if (
          bitAction === 'dig' &&
          (zeroBitDig || hasBitDigPackArt || c.dig || digState?.scope === 'bit') &&
          (zeroBitDig ||
            hasBitDigPackArt ||
            clustletChanged('bit_action') ||
            clustletChanged('dig') ||
            digState?.scope === 'bit')
        ) {
          const d = c.dig ?? {
            sound: 90,
            dive_sprite: 0,
            sprite_1: 0,
            sprite_2: 0,
            sprite_3: 0,
          };
          const digBitState = digState?.scope === 'bit' ? digState : undefined;
          const nativeBitDig = builderOn && !digUsesBuilder;
          const bitRows: string[] = [];
          const bitDigField = (
            field: 'dig_dive' | 'dig_1' | 'dig_2' | 'dig_3',
            key: 'dive_sprite' | 'sprite_1' | 'sprite_2' | 'sprite_3',
            name: string
          ) => {
            if (zeroBitDig) {
              bitRows.push(`            ${name} = 0,`);
              return;
            }
            const packPath = bitDigArt[field];
            if (packPath) {
              bitRows.push(`            ${name} = ${luaQuote(packPath)},`);
              return;
            }
            const assigned = digBitState?.assigned[field];
            const value =
              assigned !== undefined
                ? assigned
                : c.dig && bitDigChanged(key)
                  ? d[key] ?? 0
                  : undefined;
            const row = digSpriteRow(value, zeroBitDig, nativeBitDig);
            if (row !== undefined) bitRows.push(`            ${name} = ${row},`);
          };
          bitDigField('dig_dive', 'dive_sprite', 'dive_sprite');
          bitDigField('dig_1', 'sprite_1', 'sprite_1');
          bitDigField('dig_2', 'sprite_2', 'sprite_2');
          bitDigField('dig_3', 'sprite_3', 'sprite_3');
          if (zeroBitDig || (c.dig && bitDigChanged('sound')) || bitRows.length > 0) {
            lines.push('          dig = {');
            if (zeroBitDig || (c.dig && bitDigChanged('sound'))) {
              lines.push(`            sound = ${d.sound ?? 90},`);
            }
            lines.push(...bitRows);
            lines.push('          },');
          }
        }

        lines.push('        },');
      }
      lines.push('      },');
    }

    if ((usesAirstrikeMissile && airstrikeCfg) || usesFireSeqNestedProj) {
      const innerLines = lines.splice(projLinesStart);
      const rawDonor =
        usesAirstrikeMissile && airstrikeCfg
          ? (airstrikeCfg.payload.projectileDonor || 'bazooka').replace(/^stock\./, '')
          : (
              fireSeqCfg?.payloadDonor ||
              (project.fireType === 'power' ? donorSlot : 'bazooka')
            ).replace(/^stock\./, '');
      const projDonor = stockDonor(rawDonor) ? `stock.${rawDonor}` : 'stock.bazooka';
      lines.push('      projectile = {');
      lines.push(`        copy_from = ${luaQuote(projDonor)},`);
      if (!usesMissileSprite && strikeBodyArt) {
        lines.push(`        sprite = ${luaQuote(strikeBodyArt)},`);
      }
      if (!bitRoleActive && clusterBitArt) {
        lines.push(`        cluster_sprite = ${luaQuote(clusterBitArt)},`);
      }
      for (const inner of innerLines) {
        lines.push(inner ? `  ${inner}` : '');
      }
      lines.push('      },');
    }
  }

  // Air strike header: the plane drops `strike.count` munitions, whose shifted
  // slab (+0x50) is `mine` (munition = "mines" / 0), ignored (Worm Strike / 1),
  // or `missile` / `clusters` (munition = "missiles" / 2). Emitted outside the
  // missile branch so Mine Strike and Worm Strike keep their flyover header.
  if (isNativeStrike && !usesAirstrike) {
    const strikeTouched =
      !baseline ||
      overrideTouched(
        'strike.count',
        'strike.spacing',
        'strike.munition_speed',
        'strike.plane',
        'strike.plane_sound',
        'strike.munition'
      );
    if (strikeTouched) {
      lines.push('      strike = {');
      const count = override('strike.count');
      if (count !== undefined) lines.push(`        count = ${count},`);
      const spacing = override('strike.spacing');
      if (spacing !== undefined) lines.push(`        spacing = ${spacing},`);
      const munitionSpeed = override('strike.munition_speed');
      if (munitionSpeed !== undefined) {
        lines.push(`        munition_speed = ${munitionSpeed},`);
      }
      const plane = override('strike.plane');
      if (plane !== undefined) {
        if (plane === '' || plane === '0') lines.push('        plane = 0,');
        else if (!isNaN(Number(plane))) lines.push(`        plane = ${Number(plane)},`);
        else lines.push(`        plane = ${luaQuote(String(plane))},`);
      }
      const planeSound = override('strike.plane_sound');
      if (planeSound !== undefined) lines.push(`        plane_sound = ${planeSound},`);
      const munition = override('strike.munition');
      if (munition !== undefined) {
        if (munition === 0 || munition === 'mines') {
          lines.push('        munition = "mines",');
        } else if (munition === 1 || munition === 'worms') {
          // 1 is the native Worm Strike munition. The engine's MUNITIONS
          // enum names only 0 and 2 yet accepts raw numbers, so emit 1
          // instead of a name it would refuse.
          lines.push('        munition = 1,');
        } else if (munition === 2 || munition === 'missiles') {
          lines.push('        munition = "missiles",');
        } else {
          lines.push(`        munition = ${munition},`);
        }
      }
      lines.push('      },');
    }
  }

  // Non-directional airstrike takeover: enable plain cursor click without
  // clobbering directional arrow strikes (emitting `on_select = { cursor = true }`
  // on a directional strike triggers `apply_drop_fire` and zeroes `+0x38`).
  if (usesAirstrike && airstrikeCfg?.direction === 'none' && !carriedHooks.has('on_select')) {
    lines.push('      on_select = { cursor = true },');
  }

  // Native family parameters that are not part of `missile`/`clusters`: the
  // firing header's launch power, and the per-family or per-special-subtype
  // groups (`arrow`, `fire_punch`, `drill`, `jet_pack`, `parachute`,
  // `baseball_bat`, `utility`, and the Flame Thrower's own `flame_thrower`
  // slab). Each is a flat table of scalars, so one loop covers them; a value
  // equal to the baseline is left to the engine.
  const nativeGroupRows = (group: string, fields: string[]): string[] => {
    const rows: string[] = [];
    for (const field of fields) {
      const value = override(`${group}.${field}`);
      if (value === undefined) continue;
      if (typeof value === 'string') rows.push(`        ${field} = ${luaQuote(value)},`);
      else if (typeof value === 'boolean') rows.push(`        ${field} = ${value ? 'true' : 'false'},`);
      else if (typeof value === 'number' && Number.isFinite(value)) {
        rows.push(`        ${field} = ${formatNumber(value)},`);
      }
    }
    return rows;
  };
  const isMissileFamily =
    !usesFireSeqNative &&
    (project.fireType === 'power' || (project.fireType === 'drop' && !!project.body.fuse));
  // The Armageddon's meteor body (`armageddon.meteor` in `record.rs`) is the
  // only nested native group: build the table from the flat override paths,
  // keep only values that differ from the donor, and write it once.
  const meteorGroupLines = (): string[] => {
    type Node = { value?: unknown; children?: Map<string, Node> };
    const values = new Map<string, unknown>();
    const normalizeMeteorVal = (path: string, value: unknown): unknown => {
      if (isSpriteField(path) && (value === '' || value === '0')) return 0;
      return value;
    };
    const isInactiveActionField = (path: string, active: string): boolean => {
      const rel = path.slice(ARMAGEDDON_METEOR_PREFIX.length);
      return (
        (rel.startsWith('bounce.') && active !== 'bounce') ||
        (rel.startsWith('homing.') && active !== 'homing') ||
        (rel.startsWith('roam.') && active !== 'roam') ||
        (rel.startsWith('dig.') && active !== 'dig')
      );
    };
    // A missile donor carries missile bytes 4 words after the meteor body, so a
    // subtype-24 claim on a non-Armageddon donor must write the whole meteor or
    // the engine reads the donor's missile words as meteor fields. The stock
    // Armageddon body is the fallback in that case.
    const armageddonDonor = isArmageddonDonor(project.based_on);
    if (!armageddonDonor) {
      const fallbackBody = stockDonorBaseline('armageddon')?.recordOverrides;
      if (fallbackBody) {
        for (const path of ARMAGEDDON_METEOR_PATHS) {
          if (isInactiveActionField(path, action)) continue;
          const value = fallbackBody[path];
          if (value !== undefined) values.set(path, normalizeMeteorVal(path, value));
        }
      }
    }
    for (const path of ARMAGEDDON_METEOR_PATHS) {
      const value = override(path);
      if (value !== undefined) values.set(path, normalizeMeteorVal(path, value));
    }
    // The action lives in `project.action` (the missile panels own it the same
    // way). When it changes, the destination group shares the donor's slab and
    // must be written in full, or the donor's bytes come back as another
    // feature's value.
    const METEOR_ACTION_DEFAULTS: Record<string, Record<string, unknown>> = {
      bounce: {
        hits: {},
        bounciness: 0,
        max_bounces: 0,
        terrain_keep_speed_pct: 75,
        sound: 0,
        contact_sides: 0,
        extra_reverse_chance_pct: 0,
        'explosion.bias': 0,
        'explosion.push_pct': 100,
        'explosion.power': 0,
        'explosion.variation': 0,
      },
      homing: {
        sprite: 0,
        animation: 0,
        'trail.sprite': 0,
        'trail.power': 0,
        'trail.speed': 0,
        'trail.bubbles_per_second': 0,
        kind: 0,
        arm: 0,
        time: 5000,
      },
    };
    const actionChanged = !baseline || action !== baseline.action;
    if (actionChanged) {
      const defaults = METEOR_ACTION_DEFAULTS[action];
      if (defaults) {
        for (const [rel, value] of Object.entries(defaults)) {
          const path = `${ARMAGEDDON_METEOR_PREFIX}${action}.${rel}`;
          if (!values.has(path)) values.set(path, value);
        }
      }
      values.set(
        `${ARMAGEDDON_METEOR_PREFIX}action`,
        action === 'homing' ? 1 : action === 'bounce' ? 2 : action === 'roam' ? 3 : action === 'dig' ? 4 : 0,
      );
    }
    const root = new Map<string, Node>();
    for (const [path, value] of values) {
      const rel = path.slice(ARMAGEDDON_METEOR_PREFIX.length).split('.');
      let level = root;
      for (let i = 0; i < rel.length - 1; i++) {
        const key = rel[i];
        let node = level.get(key);
        if (!node) {
          node = { children: new Map() };
          level.set(key, node);
        }
        level = node.children!;
      }
      level.set(rel[rel.length - 1], { value });
    }
    const render = (level: Map<string, Node>, indent: number): string[] => {
      const rows: string[] = [];
      for (const [key, node] of level) {
        if (node.children) {
          rows.push(`${' '.repeat(indent)}${key} = {`);
          rows.push(...render(node.children, indent + 2));
          rows.push(`${' '.repeat(indent)}},`);
          continue;
        }
        const value = node.value;
        let literal: string;
        if (typeof value === 'string') literal = luaQuote(value);
        else if (typeof value === 'boolean') literal = value ? 'true' : 'false';
        else if (typeof value === 'number' && Number.isFinite(value))
          literal = formatNumber(value);
        else {
          const maskTable = luaMaskTable(value as Record<string, unknown>);
          if (maskTable === null) continue;
          literal = maskTable;
        }
        rows.push(`${' '.repeat(indent)}${key} = ${literal},`);
      }
      return rows;
    };
    return render(root, 10);
  };
  const firesRows: string[] = [];
  // On a placed or thrown record the `fires` subtype byte is the herd flag, so
  // a herd edit replaces `subtype`, and the engine refuses a claim that sets
  // both. Only placed records accept the field, which keeps a stale override
  // from breaking an unrelated weapon. `herd` itself is a boolean in the
  // engine, so a project that still holds the record's count (3) is normalized
  // instead of written back out.
  const herdOverride = !meleeGun && supportsHerding(project) ? herdFlag(override('fires.herd')) : undefined;
  const beamSilentSubtype = usesBeam && override('fires.subtype') === undefined;
  const meleeSilentSubtype = meleeGun && override('fires.subtype') === undefined;
  const effectiveFiresSubtype = beamSilentSubtype
    ? 8
    : meleeSilentSubtype
      ? 9
      : firesSubtype;
  const emitFiresSubtype =
    herdOverride === undefined &&
    (beamSilentSubtype || meleeSilentSubtype || firesSubtypeChanged);
  if (emitFiresSubtype) {
    firesRows.push(`        subtype = ${effectiveFiresSubtype},`);
  }
  const firesFields = isMissileFamily
    ? ['launch_power_pct', 'creates_projectile']
    : ['creates_projectile'];
  firesRows.push(...nativeGroupRows('fires', firesFields));
  if (herdOverride !== undefined) {
    firesRows.push(`        herd = ${herdOverride ? 'true' : 'false'},`);
  }
  if (firesRows.length === 1 && emitFiresSubtype) {
    lines.push(`      fires = { subtype = ${effectiveFiresSubtype} },`);
  } else if (firesRows.length > 0) {
    lines.push('      fires = {');
    lines.push(...firesRows);
    lines.push('      },');
  }
  const gateSubtype = firesSubtype ?? project.specialSubtype;
  const NATIVE_GROUPS: { group: string; fields: string[]; allow: boolean }[] = [
    {
      group: 'flame_thrower',
      fields: ['flames', 'spread_generations', 'spread_delay_ms', 'burn_time_ms', 'decay_mode'],
      allow: project.fireType === 'spray',
    },
    { group: 'arrow', fields: ['damage'], allow: project.fireType === 'arrow' },
    {
      group: 'baseball_bat',
      fields: ['damage', 'knockback_scale'],
      allow: project.fireType === 'special' && gateSubtype === 2,
    },
    {
      group: 'fire_punch',
      fields: ['damage', 'knockback'],
      allow: project.fireType === 'special' && gateSubtype === 1,
    },
    {
      group: 'drill',
      fields: ['duration_ms'],
      allow: project.fireType === 'special' && gateSubtype === 8,
    },
    {
      group: 'jet_pack',
      fields: ['fuel'],
      allow: project.fireType === 'special' && gateSubtype === 23,
    },
    {
      group: 'parachute',
      fields: ['wind_pct'],
      allow: project.fireType === 'special' && gateSubtype === 12,
    },
    {
      group: 'utility',
      fields: ['effect'],
      allow: project.fireType === 'special' && gateSubtype === 19,
    },
  ];
  for (const { group, fields, allow } of NATIVE_GROUPS) {
    if (!allow) continue;
    const rows = nativeGroupRows(group, fields);
    if (rows.length === 0) continue;
    lines.push(`      ${group} = {`);
    lines.push(...rows);
    lines.push('      },');
  }

  // Armageddon (special subtype 24) carries the meteor body, never `missile`.
  if (project.fireType === 'special' && gateSubtype === ARMAGEDDON_SUBTYPE) {
    const meteorRows = meteorGroupLines();
    if (meteorRows.length > 0) {
      lines.push('      armageddon = {');
      lines.push('        meteor = {');
      lines.push(...meteorRows);
      lines.push('        },');
      lines.push('      },');
    }
  }

  // Custom Armageddon meteor payload: `wa.weapons.launch{ weapon = ctx.id }`
  // requires a launchable `projectile` record on the special claim.
  if (usesArmageddonMeteorProjectile && !usesAirstrikeMissile && !usesFireSeqNestedProj) {
    const meteorRows =
      project.fireType === 'special' && gateSubtype === ARMAGEDDON_SUBTYPE
        ? meteorGroupLines()
        : [];
    lines.push('      projectile = {');
    lines.push('        copy_from = "stock.bazooka",');
    if (meteorRows.length > 0) {
      lines.push('        missile = {');
      for (const row of meteorRows) {
        lines.push(row ? `  ${row}` : '');
      }
      lines.push('        },');
    }
    lines.push('      },');
  }

  // Hold Art & Direct Worm Pose Sprites (can be enabled individually or combined)
  // Dynamite-style donors return WA's `wdynlnk*` hold sheet whenever Sprite
  // Builder `hold` is used without overriding `hold_as`; `holds.PX_POSTURE`
  // only maps `weaponlnk*`/`wthrow*`, leaving WA's dynamite stick behind the held
  // sprite. Map `wdynlnk*` and aim poses to `holds.PX_LEVEL` (straight-ahead
  // frame 16 of `aim.png`, no dynamite).
  const usesPlacedDynPosture =
    usesHold &&
    !project.melee?.enabled &&
    (project.fireType === 'power' || (project.fireType === 'drop' && !!project.body.fuse)) &&
    (donorName === 'dynamite' || (project.fireType === 'drop' && !!project.body.fuse)) &&
    (gateSubtype === undefined || !HOLD_FIRE_MODE_SUBTYPES.has(Number(gateSubtype)));
  if (usesHold) {
    if (usesWormSprites) {
      const customByKey = new Map(wormPoseEntries.map((e) => [e.key, e.path]));
      const hasCustomLnk = customByKey.has('weaponlnk');
      const hasCustomThrow = customByKey.has('wthrow');
      const fallbackLnk = usesPlacedDynPosture ? 'holds.PX_LEVEL' : 'holds.PX_POSTURE';
      const baseKeys: WormSpritePoseKey[] = [
        'weaponlnk',
        'weaponlnku',
        'weaponlnkd',
        'wthrow',
        'wthrowu',
        'wthrowd',
      ];
      lines.push('      worm_sprites = {');
      if (usesPlacedDynPosture) {
        for (const [dynKey, lnkKey] of [
          ['wdynlnk', 'weaponlnk'],
          ['wdynlnku', 'weaponlnku'],
          ['wdynlnkd', 'weaponlnkd'],
        ] as const) {
          const customPath = customByKey.get(lnkKey) ?? customByKey.get('weaponlnk');
          lines.push(
            `        ${dynKey} = ${customPath ? luaQuote(customPath) : `holds.PX_LEVEL.${lnkKey}`},`,
          );
        }
      }
      for (const key of baseKeys) {
        const customPath = customByKey.get(key);
        if (customPath) {
          lines.push(`        ${key} = ${luaQuote(customPath)},`);
        } else {
          const skipUpDown =
            ((key === 'weaponlnku' || key === 'weaponlnkd') && hasCustomLnk) ||
            ((key === 'wthrowu' || key === 'wthrowd') && hasCustomThrow);
          if (!skipUpDown) {
            const mod = key.startsWith('weaponlnk') ? fallbackLnk : 'holds.PX_POSTURE';
            lines.push(`        ${key} = ${mod}.${key},`);
          }
        }
      }
      for (const key of ['weaponfire', 'weaponfireu', 'weaponfired'] as const) {
        const customPath = customByKey.get(key);
        if (customPath) {
          lines.push(`        ${key} = ${luaQuote(customPath)},`);
        }
      }
      lines.push('      },');
    } else if (usesPlacedDynPosture) {
      lines.push('      worm_sprites = {');
      lines.push('        wdynlnk = holds.PX_LEVEL.weaponlnk,');
      lines.push('        wdynlnku = holds.PX_LEVEL.weaponlnku,');
      lines.push('        wdynlnkd = holds.PX_LEVEL.weaponlnkd,');
      lines.push('        weaponlnk = holds.PX_LEVEL.weaponlnk,');
      lines.push('        weaponlnku = holds.PX_LEVEL.weaponlnku,');
      lines.push('        weaponlnkd = holds.PX_LEVEL.weaponlnkd,');
      lines.push('        wthrow = holds.PX_POSTURE.wthrow,');
      lines.push('        wthrowu = holds.PX_POSTURE.wthrowu,');
      lines.push('        wthrowd = holds.PX_POSTURE.wthrowd,');
      lines.push('      },');
    } else {
      lines.push('      worm_sprites = holds.PX_POSTURE,');
    }
    if (usesHoldLocal) {
      // The table itself is declared before the claim (`sb.hold` builds it
      // there, and the claim reads the same values the layer draws with).
      lines.push('      hold = hold,');
    } else {
      lines.push('      hold = {');
      for (const row of holdRows) lines.push(`        ${row}`);
      lines.push('      },');
    }
  } else if (usesWormSprites) {
    lines.push('      worm_sprites = {');
    for (const entry of wormPoseEntries) {
      lines.push(`        ${entry.key} = ${luaQuote(entry.path)},`);
    }
    lines.push('      },');
  }

  // Custom Lua callback (only when checkbox is explicitly enabled)
  if (project.enableCustomLua && parsedLua.remainingSnippet && parsedLua.remainingSnippet.trim()) {
    lines.push('      -- Custom weapon callbacks');
    lines.push(
      parsedLua.remainingSnippet
        .split('\n')
        .map((l) => (l ? `      ${l}` : ''))
        .join('\n')
    );
  }

  // Sequential fire: the first shot leaves from `on_fire`, the rest from
  // fire_seq's hidden timer, which holds WA's shot counters so the worm stays
  // in the firing pose. The pose's animation and sound are the record's own
  // `fires.subtype` (chosen in Flight & Physics); nothing is forced here, so a
  // burst no longer inherits the Minigun's subtype (shells + firing loop).
  // `on_fire`: one handler per trigger, built from three slots in this order:
  // the launch WAV (ours, one report per trigger), the `fire_seq` burst (ours),
  // and the body a bundle carried in (M6, the Conductor's whole weapon). The key
  // is single-valued, so the three have to share one function or one of them
  // replaces the others.
  const onFire: string[] = [];
  if (usesBeam && !usesFireSeqTimed) {
    onFire.push('        -- Beam discharge (`wf-lib/wfws_firing`): instant/advancing ray or cone.');
    onFire.push('        firing.beam(ev, BEAM)');
  } else if (usesFireSequence && fireSeqCfg) {
    if (usesFireSeqNative) {
      if (usesMineLaunch) {
        onFire.push('        -- Native gun mine burst (`wf-lib/wfws_firing`): WA owns cadence & spread.');
        onFire.push('        firing.mines(ev, MINE)');
      } else if (usesActorBase) {
        onFire.push('        -- Native gun actor burst: WA owns cadence while wfws_actor spawns.');
        onFire.push('        actor.spawn(ACTOR, ev)');
      } else {
        onFire.push('        -- Native gun burst (`wf-lib/wfws_firing`): WA owns cadence & spread.');
        const fn = fireSeqCfg.mode === 'actors' ? 'actor' : 'launch';
        onFire.push(`        firing.${fn}(ev, PAYLOAD)`);
      }
    } else {
      onFire.push('        -- Custom-cadence sequencer (`wf-lib/wfws_firing`): buffer & per-shot schedule.');
      onFire.push('        firing.sequence(ev, SEQ)');
    }
  } else if (usesMineLaunch) {
    onFire.push(
      project.fireType === 'drop'
        ? '        -- Thrown mine (`wf-lib/wfws_firing`): adds a stock MineEntity along the aim.'
        : '        -- Thrown mine (`wf-lib/wfws_firing`): replaces stock shot with an aimed MineEntity.',
    );
    onFire.push('        firing.mines(ev, MINE)');
  } else if (usesActorBase) {
    onFire.push('        -- Persistent Lua actor base (`wf-lib/wfws_actor`).');
    onFire.push('        actor.spawn(ACTOR, ev)');
  } else if (meleeGun) {
    onFire.push('        -- Artificial gun melee trigger (`wf-lib/wfws_swing`): holds firing state across the swing clip.');
    onFire.push('        sb.swing_fire(ev)');
  }
  if (hasCarriedOnFire && carriedOnFire) {
    // The parameter alias goes **inside** the region: `hookBodyOf` cuts from the
    // signature to the last `end`, so a line written before the marker comes back
    // as part of the body next time and the marker would drift below it.
    onFire.push(`        ${NOT_GENERATED_OPEN}`);
    if (carriedOnFire.param !== 'ev') {
      onFire.push(`        local ${carriedOnFire.param} = ev`);
    }
    onFire.push(...reindentCode(carriedOnFire.body, '        '));
    onFire.push(`        ${NOT_GENERATED_CLOSE}`);
  }
  // The emitter is never written here on purpose: a claim `on_fire` replaces
  // WA's shot (the engine's CreateWeaponProjectile hook returns before WA builds
  // the missile), so an emitter that only handed itself to a round from this
  // handler fired nothing at all. The round latch is the `missile_frame`
  // registration above, which runs on the round WA did build.
  if (onFire.length > 0) {
    lines.push('      on_fire = function(ev)');
    if (launchInOnFire) {
      lines.push(`        ${launchSoundPlay} -- the launch WAV, once per trigger`);
    }
    lines.push(...onFire);
    lines.push('      end,');
  }

  if (usesAirstrike) {
    lines.push('      on_click = function(ev) air.strike(ev) end,');
  }
  if (usesArmageddon && onFire.length === 0) {
    lines.push('      on_fire = function(ev) arma.fire(ev) end,');
  }

  // Claim hooks the editor does not model: the value is written as the key it
  // was (`on_click`, `on_done`, `on_place`, `on_transport`, `on_select`), because
  // nothing here merges into them.
  const hasMinePlaceHook = isPlacedMine && (usesMineEmitter || usesMineTrail || usesMineAura);
  let carriedOnPlace: (typeof verbatimHooks)[number] | undefined;
  for (const hook of verbatimHooks) {
    if (usesAirstrike && hook.key === 'on_click') continue;
    if (hasMinePlaceHook && hook.key === 'on_place') {
      carriedOnPlace = hook;
      continue;
    }
    // `reindentCode`, not a blind prefix: a re-import reads the body back with the
    // indentation the last export gave it, so a blind prefix would add six more
    // spaces every round trip.
    const [head, ...body] = hook.text.split('\n');
    if (
      hook.key === 'on_select' &&
      project.fireType === 'cursor' &&
      (project.teleport || (usesAirstrike && airstrikeCfg?.direction === 'none'))
    ) {
      lines.push(`      on_select = { cursor = true, on = ${head.trim()}`);
      if (body.length > 0) lines.push(...reindentCode(body.join('\n'), '      '));
      lines.push('      },');
      continue;
    }
    lines.push(`      ${hook.key} = ${head.trim()}`);
    if (body.length > 0) lines.push(...reindentCode(body.join('\n'), '      '));
    lines.push('      ,');
  }

  if (hasMinePlaceHook) {
    lines.push('      on_place = { on = function(ev)');
    if (usesMineEmitter) {
      lines.push('        local mt = fx.tracker{ x = ev.x, y = ev.y, radius = 24, group = wa.mines }');
      lines.push('        local mspec = emitter_for(ev.x, ev.y, ev.worm, mt)');
      lines.push('        mspec.ready = false');
      lines.push('        local me = fx.emitter(mspec)');
      lines.push('        if me then me.tracker = mt end');
    }
    if (usesMineTrail) {
      lines.push('        local tt = fx.tracker{ x = ev.x, y = ev.y, radius = 24, group = wa.mines }');
      lines.push(
        '        local tkey = "mine_trail:" .. tostring(wa.world.frame() or 0) .. ":" .. tostring(math.floor(ev.x))',
      );
      lines.push('        trail.add(tkey, ev.worm, TRAIL)');
      lines.push('        wa.actors.spawn{');
      lines.push('          sprite = false, x = ev.x, y = ev.y, persist = true, owner = ev.worm,');
      lines.push('          on = function(a)');
      lines.push('            local mx, my, mvx, mvy = tt()');
      lines.push('            if mx == nil then trail.drop(tkey); a:remove(); return end');
      lines.push('            trail.sample(tkey, mx, my, mvx or 0, mvy or 0)');
      lines.push('          end,');
      lines.push('        }');
    }
    if (usesMineAura) {
      lines.push('        if AURA then AURA.attach_mine(ev.x, ev.y, ev.worm) end');
    }
    if (carriedOnPlace) {
      const parsedPlace = hookBodyOf(carriedOnPlace.text);
      if (parsedPlace.param && parsedPlace.param !== 'ev') {
        lines.push(`        local ${parsedPlace.param} = ev`);
      }
      if (parsedPlace.body.trim()) {
        lines.push(`        ${NOT_GENERATED_OPEN}`);
        for (const line of reindentCode(parsedPlace.body, '        ')) lines.push(line);
        lines.push(`        ${NOT_GENERATED_CLOSE}`);
      }
    }
    lines.push('      end },');
  }

  // Unified explosion hook: merges effects-SDK burst, custom WAV, and custom Lua logic.
  // The claim's `on_explode` runs before WA's own blast, which is the frame PX draws on:
  // `effect` mode leaves the native blast alone, `blast` mode has already
  // silenced it in the record above, so the custom explosion does the damage,
  // push, crater and sound and then draws the same burst.
  const hasExplodeHook =
    (!usesActorBase && (usesExplosionEffect || usesExplosionSound)) ||
    usesLuaFirePayload ||
    hasCustomExplodeCode ||
    usesImpactDamage ||
    usesTerrainStamp ||
    usesOwnerRide;
  if (hasExplodeHook) {
    const parts = [
      usesExplosionEffect ? 'effects-SDK burst' : '',
      usesLuaFirePayload ? 'spreading fire' : '',
      usesExplosionSound ? 'custom WAV' : '',
      hasCarriedExplodeCode ? "the bundle's on_explode" : '',
      hasSnippetExplodeCode ? 'custom Lua logic' : '',
      usesImpactDamage ? 'impact damage' : '',
      usesTerrainStamp ? 'terrain stamp' : '',
      usesOwnerRide
        ? ownerRideCfg?.mode === 'teleport'
          ? 'owner teleport'
          : 'owner dismount'
        : '',
    ].filter(Boolean).join(' + ');
    lines.push(`      -- Explosion hook: merged ${parts}.`);
    lines.push('      on_explode = { on = function(ev)');
    if (usesCollisionClusters) {
      lines.push('        if ev.missile and impact_carriers[ev.missile] then impact_carriers[ev.missile] = nil; return end');
    }
    // A project saved before this field existed means "every explosion", which
    // is what the hook did then.
    if (watchesClusterBits) {
      lines.push('        if ev.missile then BIT_BOOM_DONE[ev.missile] = true end');
      if (!builderIdentity) {
        lines.push('        BIT_BOOM_MAIN = { frame = wa.world.frame() or 0, x = ev.x, y = ev.y, worm = ev.worm }');
      }
    }
    if (usesLuaFirePayload) {
      if (luaFireTarget === 'all') {
        lines.push('        spawn_payload_fire(ev.x, ev.y, ev.worm)');
      } else if (builderIdentity) {
        lines.push('        local payload_fire_is_bit = (sb.role and ev.missile and sb.role(ev.missile) or nil) == "bit"');
        lines.push(
          luaFireTarget === 'main'
            ? '        if not payload_fire_is_bit then spawn_payload_fire(ev.x, ev.y, ev.worm) end'
            : '        if payload_fire_is_bit then spawn_payload_fire(ev.x, ev.y, ev.worm) end',
        );
      } else {
        lines.push('        local payload_fire_is_bit = (ev.missile and BIT_BOOM_LIVE[ev.missile]) ~= nil');
        lines.push(
          luaFireTarget === 'main'
            ? '        if not payload_fire_is_bit then spawn_payload_fire(ev.x, ev.y, ev.worm) end'
            : '        if payload_fire_is_bit then spawn_payload_fire(ev.x, ev.y, ev.worm) end',
        );
      }
    }
    if (watchesClusterBits && usesExplosionEffect) {
      if (fxTarget === 'bit') {
        if (builderIdentity) {
          lines.push('        local explode_role = sb.role and ev.missile and sb.role(ev.missile) or nil');
          lines.push(
            usesOwnerRide
              ? '        if explode_role ~= "bit" then if RIDE then RIDE.on_explode(ev) end; return end'
              : '        if explode_role ~= "bit" then return end',
          );
        } else {
          lines.push(
            usesOwnerRide
              ? '        if not (ev.missile and BIT_BOOM_LIVE[ev.missile]) then if RIDE then RIDE.on_explode(ev) end; return end'
              : '        if not (ev.missile and BIT_BOOM_LIVE[ev.missile]) then return end',
          );
        }
      } else if (fxTarget === 'main') {
        if (builderIdentity) {
          lines.push('        local explode_role = sb.role and ev.missile and sb.role(ev.missile) or nil');
          lines.push('        if explode_role == "bit" then return end');
        } else {
          lines.push('        if ev.missile and BIT_BOOM_LIVE[ev.missile] then return end');
        }
      }
    } else if (usesExplosionEffect && fxTarget !== 'all') {
      // Which explosion is this? A cluster bit is a missile of the same weapon,
      // so "the round" and "its frags" are told apart by the flight builder's
      // identity (`sb.role`), which it decided on the missile's first frame and
      // keeps past the despawn. One claim hook covers the burst, the custom WAV
      // and any custom `on_explode` in the snippet, so the choice is made once
      // here, before all of them.
      if (builderOn) {
        lines.push('        local explode_role = sb.role and ev.missile and sb.role(ev.missile) or nil');
        lines.push(
          fxTarget === 'main'
            ? '        if explode_role == "bit" then return end'
            : usesOwnerRide
              ? '        if explode_role ~= "bit" then if RIDE then RIDE.on_explode(ev) end; return end'
              : '        if explode_role ~= "bit" then return end',
        );
      } else {
        lines.push(
          `        -- the burst is set to the ${fxTarget === 'main' ? 'round only' : 'cluster bits only'},`,
          '        -- which needs the flight builder to tell them apart: with it off this runs for every round.',
        );
      }
    }
    if (usesExplosionSound) {
      // `ev.worm` is the firing worm; WA needs an entity for a positional
      // custom voice, and `wa.sound.play` takes its handle.
      lines.push(
        `        if ev.worm then wa.sound.play(ev.worm, ${luaQuote(
          explosionSoundPath!,
        )}, ${Math.max(0, Math.round(customSounds?.explosionPriority ?? 10))}) end`,
      );
    }
    if (usesExplosionEffect && explosionEffect) {
      if (watchesClusterBits || usesMineLaunch) {
        lines.push('        trigger_explosion_fx(ev.x, ev.y, ev.worm)');
      } else {
        for (const row of emitExplosionEffectLines({
          e: explosionEffect,
          xExpr: 'ev.x',
          yExpr: 'ev.y',
          ownerExpr: 'ev.worm',
          indent: '        ',
          usesExplosionSound,
          usesElectric: usesElectricBlast,
          usesTazeMine,
          isNativeOverlay: true,
        })) {
          lines.push(row);
        }
      }
    }
    // The bundle's own body goes first and the author's snippet after it: both
    // run inside the one handler, and both can still `return` early to skip the
    // stamp below. Each keeps its own parameter name.
    if (hasCarriedExplodeCode && carriedExplode) {
      if (carriedExplode.param !== 'ev') {
        lines.push(`        local ${carriedExplode.param} = ev`);
      }
      lines.push(`        ${NOT_GENERATED_OPEN}`);
      for (const line of reindentCode(carriedExplode.body, '        ')) lines.push(line);
      lines.push(`        ${NOT_GENERATED_CLOSE}`);
    }
    if (hasSnippetExplodeCode) {
      if (parsedLua.paramName !== 'ev') {
        lines.push(`        local ${parsedLua.paramName} = ev`);
      }
      // The markers are not decoration: `checkLua` reads them to say that a
      // finding below is in a block the editor did not generate, which is the
      // difference between "a name nothing declares fails at load" and a snippet
      // that may define it elsewhere. `customExplodeBody` drops them again on a
      // re-import, so they never nest.
      lines.push(`        ${NOT_GENERATED_OPEN}`);
      for (const line of reindentCode(parsedLua.onExplodeBody, '        ')) {
        lines.push(line);
      }
      lines.push(`        ${NOT_GENERATED_CLOSE}`);
    }
    if (usesImpactDamage) {
      // A hit is the whole point of a pierce, so the stamp is skipped when the
      // round found something: this is PX's javelin `return`, and it also keeps
      // a worm that survived the hit from being buried. The explanation rides on
      // the same line on purpose: `customExplodeBody` drops the statement, and a
      // comment of its own would be left behind in the author's custom Lua.
      lines.push(
        '        if stamp_hit(ev) then return end -- a hit means no stamp: the round pierced it',
      );
    }
    if (usesTerrainStamp) {
      // Last on purpose: a custom `on_explode` that returns early (PX's ninja
      // star does, so it never sticks into a worm) must skip the stamp too.
      //
      // `ev.vx`/`ev.vy` are the round's speed as it bursts (`weapon_emit`'s
      // speed, `ENT_SPEED_X/Y`) and are absent for a mine, which has no flight
      // velocity, hence `or 0`, which keeps a real zero because 0 is truthy
      // in Lua. A mine therefore wants the fixed angle.
      const frame = terrainStamp!.onImpact
        ? usesMissileSprite
          ? // `sb.heading` only exists in wfws.sdk 0.7.0+. A weapon can be loaded
            // against an older installed copy of the library (the bundle ships its
            // own, but a shared `Mods/wf-lib/wfws_sdk` may win), and calling a
            // missing field would abort the whole callback, losing the stamp and
            // the burst with it. Guarded, it falls back to the velocity heading.
            'stamp_orientation(ev.vx or 0, ev.vy or 0, sb.heading and sb.heading(ev.missile))'
          : 'stamp_orientation(ev.vx or 0, ev.vy or 0)'
        : String(stampFrameForAngle(terrainStamp!.fixedAngle));
      const stampRows = (indent: string) => {
        lines.push(`${indent}wa.land.stamp{`);
        lines.push(`${indent}  sprite = ${luaQuote(stampSheetPath)},`);
        lines.push(`${indent}  frame = ${frame},`);
        lines.push(`${indent}  x = ev.x, y = ev.y,`);
        lines.push(
          `${indent}  buried = { soften = ${Math.min(
            32,
            Math.max(1, Math.round(terrainStamp!.soften)),
          )}, blend = ${luaQuote(terrainStamp!.blend === 'dither' ? 'dither' : 'mix')} },`,
        );
        if (terrainStamp!.trueColour) lines.push(`${indent}  true_colour = true,`);
        lines.push(`${indent}}`);
      };
      if (stampClearance > 0) {
        // Sealing a worm under the picture is worse than losing the stamp.
        lines.push('        if stamp_clear(ev.x, ev.y) then');
        stampRows('          ');
        lines.push('        end');
      } else {
        stampRows('        ');
      }
    }
    if (usesOwnerRide) {
      lines.push('        if RIDE then RIDE.on_explode(ev) end');
    }
    lines.push('      end },');
  }

  // Say out loud what the sprite-field guard dropped: a silently missing value
  // reads as "the editor forgot my edit", which is worse than a warning.
  if (droppedSpritePaths.length > 0) {
    lines.push(
      `    -- Dropped: ${droppedSpritePaths.join(', ')} held a bundle path. A record`,
      '    -- sprite field takes a stock name or an id; pack art goes in the claim',
      '    -- (`sprite`, `cluster.sprite`) or a trail field, which the engine lifts.',
    );
  }

  if (extraAssignments.length > 0) {
    lines.push('    }');
    lines.push('    -- Values the source bundle declared, over the base record.');
    lines.push(...extraAssignments);
    lines.push('    wa.weapons.replace(rec)');
  } else {
    lines.push('    }');
  }


  if (usesStandaloneLaunchSound) {
    lines.push('    -- Launch sound: played on WA release message so the claim doesn\'t take `on_fire`');
    lines.push('    -- (taking `on_fire` replaces the stock shot).');
    lines.push('    local LAUNCH_SOUND = {');
    lines.push(`      path = ${luaQuote(launchSoundPath!)},`);
    lines.push(`      priority = ${launchSoundPriority},`);
    lines.push('    }');
    lines.push('    wa.on.worm_message(function(worm)');
    lines.push('      if worm.turn and worm.weapon == ctx.id then');
    lines.push('        wa.sound.play(worm, LAUNCH_SOUND.path, LAUNCH_SOUND.priority)');
    lines.push('      end');
    lines.push('    end, { msgs = { wa.msg.WEAPON_RELEASED } })');
    lines.push('');
  }

  // A pack WAV on a fixed interval while the round flies. `wa.on.missile_frame`
  // has no owner handle, so the voice rides the firing worm (whose turn it is,
  // else any living worm): WA's positional sound needs a game entity, and a
  // missile is not one Lua can name. Stored by `m.id` (an array, never
  // `pairs`), because the order must match on every peer.
  if (usesIntervalSound) {
    const s = customSounds!;
    // WA's game frame is 20 ms; the module ticks on the `pre` frame.
    const every = Math.max(1, Math.round(s.intervalMs / 20));
    const delay = Math.max(0, Math.round(s.intervalDelayMs / 20));
    const limit = Math.max(0, Math.round(s.intervalLimit));
    lines.push('    local SOUND = {');
    lines.push(`      path = ${luaQuote(intervalSoundPath!)},`);
    lines.push(
      `      every = ${every}, delay = ${delay}, limit = ${limit}, priority = ${Math.max(
        0,
        Math.round(s.intervalPriority),
      )},`,
    );
    lines.push('    }');
    lines.push('    local sound_ticks = {}');
    lines.push('    local function sound_worm()');
    lines.push('      local first');
    lines.push('      for _, w in ipairs(wa.worms.all()) do');
    lines.push('        if w.turn then return w end');
    lines.push('        if not first and w.hp > 0 then first = w end');
    lines.push('      end');
    lines.push('      return first');
    lines.push('    end');
    lines.push('    wa.on.missile_frame(function(m)');
    lines.push('      if m.weapon ~= ctx.id or m.phase ~= "pre" then return end');
    if (usesCollisionClusters) {
      lines.push('      if impact_carriers[m.id] then return end');
    }
    lines.push('      local t = (sound_ticks[m.id] or 0) + 1');
    lines.push('      sound_ticks[m.id] = t');
    lines.push('      local n = t - SOUND.delay - 1');
    lines.push('      if n < 0 or n % SOUND.every ~= 0 then return end');
    lines.push('      if SOUND.limit > 0 and n / SOUND.every >= SOUND.limit then return end');
    lines.push('      local w = sound_worm()');
    lines.push('      if w then wa.sound.play(w, SOUND.path, SOUND.priority) end');
    lines.push('    end)');
    lines.push('');
  }

  // px_sprite_builder draws the flight sheet with a follower actor and hides
  // WA's missile (`m.sprite = 0`). Its `anim` is PX's ANIM_TYPE, not the
  // record's native `animation`; the two are deliberately kept apart.
  if (usesMissileSprite) {
    const m = project.missileSprite!;
    lines.push('    sb.flight(ctx, {');
    lines.push('      weapon = ctx.id,');
    lines.push(`      sheet = ${luaQuote(missileFlightSheetPath(project))},`);
    lines.push(`      anim = ${luaQuote(m.anim || 'rotation')},`);
    if (m.frames > 1) {
      lines.push(`      cyclical = ${m.frames},`);
    }
    if (m.pingpong && m.frames > 1) {
      lines.push('      pingpong = true,');
    }
    if (m.playToCompletion && m.frames > 1) {
      lines.push('      play_to_completion = true,');
    }
    if (m.animSpeed !== undefined && m.animSpeed !== 1.0) {
      lines.push(`      anim_speed = ${formatNumber(m.animSpeed)},`);
    }
    if (m.spinRate !== undefined && m.spinRate !== 1.0) {
      lines.push(`      spin = ${formatNumber(m.spinRate)},`);
    }
    if (m.scale !== undefined && m.scale !== 1.0) {
      lines.push(`      scale = ${formatNumber(m.scale)},`);
    }
    if (m.mirror === false) {
      lines.push('      mirror = false,');
    }
    if (m.z !== undefined && m.z !== 5.0) {
      lines.push(`      z = ${formatNumber(m.z)},`);
    }
    // Weapon-wide builder parameters: one size multiplier for every role's
    // sheet, a rotation offset for art that does not point up, and an x/y nudge
    // for art whose pivot is not its centre.
    if (m.size !== undefined && m.size !== 1) {
      lines.push(`      size = ${formatNumber(m.size)},`);
    }
    if (m.angle) {
      lines.push(`      angle = ${formatNumber(m.angle)},`);
    }
    if (m.offsetX || m.offsetY) {
      lines.push(
        `      offset = { x = ${formatNumber(m.offsetX ?? 0)}, y = ${formatNumber(m.offsetY ?? 0)} },`,
      );
    }
    for (const row of roleTrailRows(m, project, 'main', '      ')) lines.push(row);

    for (const row of flightSwapRows(m, project, 'main', '      ')) lines.push(row);

    // Cluster-bit art. `inherit` gives the bits the primary sheet; a builder
    // role gets its own. Anything else leaves WA's bit sprite alone.
    if (bitMode === 'builder') {
      lines.push('      bits = {');
      lines.push(`        sheet = ${luaQuote(bitFlightSheetPath(project))},`);
      for (const row of roleArtRows(project.bitFlight, '        ')) lines.push(row);
      if (bitHomingBuilder) {
        lines.push('        homing = {');
        lines.push(
          `          sheet = ${luaQuote(behaviorStateSheetPath(project, 'homing_bit'))},`,
        );
        lines.push(homingWindowRow(project.body.clustlet, '          '));
        for (const row of roleArtRows(project.behaviorArt!.homing_bit!, '          ')) {
          lines.push(row);
        }
        for (const row of roleTrailRows(project.behaviorArt!.homing_bit, project, 'homing_bit', '          ')) {
          lines.push(row);
        }
        for (const row of flightSwapRows(project.behaviorArt?.homing_bit, project, 'homing_bit', '          ')) {
          lines.push(row);
        }
        lines.push('        },');
      }
      for (const row of roleTrailRows(project.bitFlight, project, 'bit', '        ')) lines.push(row);
      for (const row of flightSwapRows(project.bitFlight, project, 'bit', '        ')) lines.push(row);
      lines.push('      },');
    } else if (bitMode === 'inherit') {
      // A swap is the one thing an inheriting bit must own: its art is the
      // round's, but the sheet it becomes is its own, so the table form is
      // written as soon as either window opts in.
      if (
        bitHomingBuilder ||
        project.bitFlight?.trail?.enabled ||
        project.bitFlight?.swap?.enabled
      ) {
        lines.push('      bits = {');
        lines.push(`        sheet = ${luaQuote(missileFlightSheetPath(project))},`);
        for (const row of roleArtRows(m, '        ')) lines.push(row);
        for (const row of roleTrailRows(project.bitFlight, project, 'bit', '        ')) lines.push(row);
        for (const row of flightSwapRows(project.bitFlight, project, 'bit', '        ')) lines.push(row);
        if (bitHomingBuilder) {
          lines.push('        homing = {');
          lines.push(
            `          sheet = ${luaQuote(behaviorStateSheetPath(project, 'homing_bit'))},`,
          );
          lines.push(homingWindowRow(project.body.clustlet, '          '));
          for (const row of roleArtRows(project.behaviorArt!.homing_bit!, '          ')) {
            lines.push(row);
          }
          for (const row of roleTrailRows(project.behaviorArt!.homing_bit, project, 'homing_bit', '          ')) {
            lines.push(row);
          }
          for (const row of flightSwapRows(project.behaviorArt?.homing_bit, project, 'homing_bit', '          ')) {
            lines.push(row);
          }
          lines.push('        },');
        }
        lines.push('      },');
      } else {
        lines.push('      bits = "inherit",');
      }
    }

    // Homing art for the primary: WA arms the missile after `arm` ms and steers
    // it for `time` ms (0 = until it lands), so the builder swaps sheets in
    // that window instead of guessing from a sprite id.
    if (homingBuilder) {
      lines.push('      homing = {');
      lines.push(`        sheet = ${luaQuote(behaviorStateSheetPath(project, 'homing'))},`);
      lines.push(homingWindowRow(project.body, '        '));
      for (const row of roleArtRows(project.behaviorArt!.homing!, '        ')) lines.push(row);
      for (const row of roleTrailRows(project.behaviorArt!.homing, project, 'homing', '        ')) {
        lines.push(row);
      }
      for (const row of flightSwapRows(project.behaviorArt?.homing, project, 'homing', '        ')) {
        lines.push(row);
      }
      lines.push('      },');
    }

    // Digging: terrain probes around the nose detect solid land (PX's Bunker
    // Buster test). Emit `dig = true` at defaults, or `dig = { ... }` when the
    // author overrides underground animation parameters (e.g. faster spin/speed).
    if (zeroMainDig || zeroBitDig) {
      const digRows = digArtOverrideRows(project.behaviorArt?.dig, '        ');
      const digTrail = roleTrailRows(project.behaviorArt?.dig, project, 'dig', '        ');
      const digSwap = flightSwapRows(project.behaviorArt?.dig, project, 'dig', '        ');
      if (digRows.length > 0 || digTrail.length > 0 || digSwap.length > 0) {
        lines.push('      dig = {');
        for (const row of digRows) lines.push(row);
        for (const row of digTrail) lines.push(row);
        for (const row of digSwap) lines.push(row);
        lines.push('      },');
      } else {
        lines.push('      dig = true,');
      }
    }

    // `anim = "roam"`: the tilt preset. A roaming animal walks with no velocity
    // of its own, so `track` freezes its heading on the ground; the builder
    // points it along the velocity and clamps that to `up`/`down` degrees from
    // `rest`, where it sits when the animal stops. Not emitted at the defaults.
    if (m.roamTilt) {
      const tilt = m.roamTilt;
      const defaultTilt = DEFAULT_ROAM_TILT;
      if (
        tilt.up !== defaultTilt.up ||
        tilt.down !== defaultTilt.down ||
        tilt.rest !== defaultTilt.rest
      ) {
        lines.push(
          `      tilt = { up = ${formatNumber(tilt.up)}, down = ${formatNumber(tilt.down)}, rest = ${formatNumber(tilt.rest)} },`,
        );
      }
    }

    // A roaming animal walks until the turn's player presses Space, then
    // flies. The builder owns that state (the record's `sheep.flight_1/2` are
    // zeroed above), and `roam` tells it what WA itself is drawing.
    //
    // `walk` is the record sprite WA animates on the ground: with it the builder
    // leaves the animal to WA until the takeoff, and it doubles as the identity
    // signal for the primary (that sprite is not zeroed then, so `m.sprite == 0`
    // alone cannot identify it). `fly` is the sentinel `sheep.flight_1` carries,
    // which WA moves into the render slot as it takes off, an exact takeoff
    // signal that does not depend on catching the key press.
    if (project.action === 'roam' && !roamGrounded(project)) {
      const roamArt = project.behaviorArt?.roam;
      if (roamRole && roamArt) {
        // Its own role: the animal is still WA's until Space (`walk` is the
        // pose WA draws; `fly` is the id WA moves into the render slot at the
        // takeoff). Both are optional, a record whose walk pose cannot draw
        // gets `fly` only and the builder animates the ground itself.
        lines.push('      roam = {');
        lines.push(`        sheet = ${luaQuote(behaviorStateSheetPath(project, 'roam'))},`);
        for (const row of roleArtRows(roamArt, '        ')) lines.push(row);
        for (const row of roleTrailRows(roamArt, project, 'roam', '        ')) lines.push(row);
        for (const row of flightSwapRows(roamArt, project, 'roam', '        ')) lines.push(row);
        if (roamWalkPose !== 0) {
          lines.push(`        walk = ${roamWalkPose}, fly = ${ROAM_FLY_SENTINEL},`);
        } else {
          lines.push(`        fly = ${ROAM_FLY_SENTINEL},`);
        }
        lines.push('      },');
      } else if (roamWalkPose !== 0) {
        lines.push(`      roam = { walk = ${roamWalkPose}, fly = ${ROAM_FLY_SENTINEL} },`);
      } else {
        lines.push('      roam = true,');
      }
    }

    // Under Lua airstrike takeover, `air.is_bit` separates cluster bits from
    // tightly spaced multi-bomb drops cleanly without relying on spawn timing.
    if (usesAirstrikeMissile) {
      lines.push('      is_bit = air.is_bit,');
    }

    // Per-behaviour art, only for the states the action/burst really has. The
    // `sig` ids are the same ones written into the record above.
    if (behaviorStates.length > 0) {
      lines.push('      states = {');
      for (const state of behaviorStates) {
        lines.push('        {');
        lines.push(`          scope = ${luaQuote(state.scope)},`);
        lines.push(
          `          sig = ${
            state.sig.length === 1 ? state.sig[0] : `{ ${state.sig.join(', ')} }`
          },`,
        );
        if (state.art.mode === 'native') {
          lines.push('          native = true,');
        } else {
          lines.push(
            `          sheet = ${luaQuote(behaviorStateSheetPath(project, state.def.key))},`,
          );
          for (const row of roleArtRows(state.art, '          ')) lines.push(row);
        }
        lines.push('        },');
      }
      lines.push('      },');
    }
    lines.push('    })');
  }

  if (watchesClusterBits) {
    lines.push('    -- Track cluster bits from first sighting until WA frees them on impact,');
    lines.push('    -- because native cluster bits do not trigger `on_explode` in the engine.');
    lines.push('    wa.on.missile_frame(function(m)');
    lines.push('      if m.weapon ~= ctx.id then return end');
    if (usesCollisionClusters) {
      lines.push('      if impact_carriers[m.id] then return end');
    }
    lines.push('      local live = BIT_BOOM_LIVE[m.id]');
    lines.push('      if live then');
    lines.push('        live.x, live.y = m.x, m.y');
    lines.push('        return');
    lines.push('      end');
    lines.push('      if BIT_BOOM_SEEN[m.id] then return end');
    if (builderIdentity) {
      lines.push('      local role = sb.role and sb.role(m.id)');
      lines.push('      if role == nil then return end');
      lines.push('      BIT_BOOM_SEEN[m.id] = true');
      lines.push('      if role == "bit" then');
      lines.push('        BIT_BOOM_LIVE[m.id] = { x = m.x, y = m.y, worm = bit_boom_worm() }');
      lines.push('        BIT_BOOM_IDS[#BIT_BOOM_IDS + 1] = m.id');
      lines.push('      end');
    } else {
      lines.push('      local now = wa.world.frame() or 0');
      lines.push('      local is_bit = false');
      lines.push('      if m.is_bit ~= nil then');
      lines.push('        is_bit = m.is_bit and true or false');
      lines.push('      elseif BIT_BOOM_MAIN and now - BIT_BOOM_MAIN.frame <= 8 then');
      lines.push('        local dx, dy = (m.x or 0) - BIT_BOOM_MAIN.x, (m.y or 0) - BIT_BOOM_MAIN.y');
      lines.push('        if dx * dx + dy * dy <= 4096 then is_bit = true end');
      lines.push('      end');
      lines.push('      BIT_BOOM_SEEN[m.id] = true');
      lines.push('      if is_bit then');
      lines.push('        local owner = (BIT_BOOM_MAIN and BIT_BOOM_MAIN.worm) or bit_boom_worm()');
      lines.push('        BIT_BOOM_LIVE[m.id] = { x = m.x, y = m.y, worm = owner }');
      lines.push('        BIT_BOOM_IDS[#BIT_BOOM_IDS + 1] = m.id');
      lines.push('      end');
    }
    lines.push('    end)');
    const bitDespawnNeeded =
      (usesExplosionEffect && fxTarget !== 'main') ||
      (usesLuaFirePayload && luaFireTarget !== 'main');
    if (bitDespawnNeeded) {
      lines.push('    wa.on.worm_message(function()');
      lines.push('      if #BIT_BOOM_IDS == 0 then return end');
      lines.push('      local now = wa.world.frame() or 0');
      lines.push('      if now == BIT_BOOM_FRAME then return end');
      lines.push('      BIT_BOOM_FRAME = now');
      lines.push('      local live_now = {}');
      lines.push('      for _, m in ipairs(wa.missiles.all()) do');
      lines.push('        live_now[m.id] = true');
      lines.push('      end');
      lines.push('      local water = wa.world.water and wa.world.water() or nil');
      lines.push('      for i = #BIT_BOOM_IDS, 1, -1 do');
      lines.push('        local id = BIT_BOOM_IDS[i]');
      lines.push('        if not live_now[id] then');
      lines.push('          local e = BIT_BOOM_LIVE[id]');
      lines.push('          BIT_BOOM_LIVE[id] = nil');
      lines.push('          BIT_BOOM_SEEN[id] = nil');
      lines.push('          table.remove(BIT_BOOM_IDS, i)');
      lines.push('          if e and not BIT_BOOM_DONE[id] and (not water or e.y < water) then');
      if (usesExplosionEffect && fxTarget !== 'main') {
        lines.push('            trigger_explosion_fx(e.x, e.y, e.worm)');
      }
      if (usesLuaFirePayload && luaFireTarget !== 'main') {
        lines.push('            spawn_payload_fire(e.x, e.y, e.worm)');
      }
      lines.push('          end');
      lines.push('          BIT_BOOM_DONE[id] = nil');
      lines.push('        end');
      lines.push('      end');
      lines.push('    end, { msgs = { wa.msg.FRAME_FINISH } })');
    }
    lines.push('');
  }

  // Effects-SDK ribbon trail (`wf-lib/effects/trail`): PX's effect manager
  // samples the round's position on game frames and draws a tapering ribbon,
  // so its colour, widths and length are ours to choose. Attached on the
  // round's first missile frame, exactly as the PX ports do (famas, megashark,
  // px_ninja_star): WA fires this record itself, so there is no
  // `wa.weapons.launch` id to hand `trail.add`.
  //
  // Written after `sb.flight` on purpose: both register `wa.on.missile_frame`,
  // and the engine runs a mod's handlers in registration order, so the builder
  // has to decide a missile's identity before this hook asks `sb.role` for it.
  // The cluster bits are the case that proved it: a bit used to ask on its
  // first frame, get nil, and fall back to a guess that said "not a bit".
  //
  // The builder can only answer "bit" when it owns the bit art. A cluster
  // weapon whose builder leaves the bits to WA calls every frag `main`, so the
  // PX heuristic is the better answer there; every other case (a fire sequence,
  // a second round) is exactly what `sb.role` exists for.
  if (usesRibbonTrail && !usesMineTrail && !usesActorTrail) {
    const t = ribbonTrail!;
    // `fx.install{ trail = true }` above installs the shared sampler and draw hook.
    pushTrailSpecTable(t);
    lines.push('    -- The driver needs an owner: whose turn it is, else any living worm.');
    lines.push('    local function trail_worm()');
    lines.push('      local first');
    lines.push('      for _, w in ipairs(wa.worms.all()) do');
    lines.push('        if w.turn then return w end');
    lines.push('        if not first and w.hp > 0 then first = w end');
    lines.push('      end');
    lines.push('      return first');
    lines.push('    end');
    if (t.target !== 'all') {
      if (t.target === 'bit' && !builderIdentity) {
        lines.push('    -- Bits only, and the builder owns no bit art (or is off): nothing on this');
        lines.push('    -- build can tell a frag from the round, so `trail_is_bit` has no live');
        lines.push('    -- ribbon to compare against and no missile is trailed.');
      }
      lines.push('    local trailed = {}');
      lines.push('    local function trail_live()');
      lines.push('      local live = false');
      lines.push('      for i = #trailed, 1, -1 do');
      lines.push('        if trail.has(trailed[i]) then');
      lines.push('          live = true');
      lines.push('        else');
      lines.push('          table.remove(trailed, i)');
      lines.push('        end');
      lines.push('      end');
      lines.push('      return live');
      lines.push('    end');
      lines.push('    local function trail_is_bit(m)');
      if (builderIdentity) {
        lines.push('      local role = sb.role and sb.role(m.id)');
        lines.push('      if role ~= nil then return role ~= "main" end');
      }
      lines.push('      return trail_live()');
      lines.push('    end');
    }
    // Register the trail on each matching `pre` frame; `trail.install()` owns
    // post-frame sampling and sheds standing-still rounds automatically.
    lines.push('    local seen = {}');
    lines.push('    wa.on.missile_frame(function(m)');
    lines.push('      if m.weapon ~= ctx.id or m.phase ~= "pre" then return end');
    if (usesCollisionClusters) {
      lines.push('      if impact_carriers[m.id] then return end');
    }
    lines.push('      if seen[m.id] then return end');
    if (builderIdentity) {
      lines.push('      if sb.role and sb.role(m.id) == nil then return end');
    }
    lines.push('      seen[m.id] = true');
    if (t.target === 'main') {
      lines.push('      if trail_is_bit(m) then return end');
    } else if (t.target === 'bit') {
      lines.push('      if not trail_is_bit(m) then return end');
    }
    if (t.target === 'all') {
      lines.push('      trail.add(m.id, trail_worm(), TRAIL)');
    } else {
      lines.push('      if trail.add(m.id, trail_worm(), TRAIL) then');
      lines.push('        trailed[#trailed + 1] = m.id');
      lines.push('      end');
    }
    lines.push('    end)');
    lines.push('');
  }

  const usesCustomAuraAttach = usesMineAura || usesActorAura;
  if (usesContactAura && contactAuraCfg) {
    emitContactAuraLines(lines, {
      contactAuraCfg,
      usesCustomAuraAttach,
      builderIdentity,
      usesElectricAura,
    });
  }

  if (usesDigLand && digLandCfg) {
    lines.push('    -- Dig land every N physics frames (`wf-lib/wfws_scripts`).');
    lines.push('    scripts.dig_land{');
    lines.push('      weapon = ctx.id,');
    lines.push(`      target = ${luaQuote(digLandCfg.target)},`);
    lines.push(`      radius = ${Math.round(digLandCfg.radius)},`);
    lines.push(`      every = ${Math.round(digLandCfg.every)},`);
    if (digLandCfg.delay !== DEFAULT_DIG_LAND.delay) {
      lines.push(`      delay = ${Math.round(digLandCfg.delay)},`);
    }
    if (builderIdentity && digLandCfg.target !== 'all') {
      lines.push('      role_fn = sb.role,');
    }
    lines.push('    }');
    lines.push('');
  }

  if (usesOwnerRide && ownerRideCfg) {
    if (ownerRideCfg.mode === 'teleport') {
      lines.push('    -- Owner teleport (`wf-lib/wfws_scripts`): warps owner on detonation.');
      lines.push('    RIDE = scripts.owner_teleport{');
      if (ownerRideCfg.offsetX !== DEFAULT_OWNER_RIDE.offsetX) {
        lines.push(`      offset_x = ${formatNumber(ownerRideCfg.offsetX)},`);
      }
      if (ownerRideCfg.offsetY !== DEFAULT_OWNER_RIDE.offsetY) {
        lines.push(`      offset_y = ${formatNumber(ownerRideCfg.offsetY)},`);
      }
      if (!ownerRideCfg.terrainGuard) {
        lines.push('      terrain_guard = false,');
      }
      if (builderIdentity && effectiveBurst === 'clusters') {
        lines.push('      is_bit = function(id) return sb.role(id) == "bit" end,');
      }
      lines.push('    }');
    } else {
      lines.push('    -- Owner rides weapon (`wf-lib/wfws_scripts`): carries owner with flight.');
      lines.push('    RIDE = scripts.owner_ride{');
      lines.push('      weapon = ctx.id,');
      if (!ownerRideCfg.visible) {
        lines.push('      visible = false,');
      }
      if (ownerRideCfg.offsetX !== DEFAULT_OWNER_RIDE.offsetX) {
        lines.push(`      offset_x = ${formatNumber(ownerRideCfg.offsetX)},`);
      }
      if (ownerRideCfg.offsetY !== DEFAULT_OWNER_RIDE.offsetY) {
        lines.push(`      offset_y = ${formatNumber(ownerRideCfg.offsetY)},`);
      }
      if (!ownerRideCfg.terrainGuard) {
        lines.push('      terrain_guard = false,');
      }
      if (ownerRideCfg.inheritVelocity) {
        lines.push('      inherit_velocity = true,');
      }
      if (ownerRideCfg.dismountOnSpace) {
        if (ownerRideCfg.dismountKey && ownerRideCfg.dismountKey !== 'space') {
          lines.push(`      dismount_key = ${luaQuote(ownerRideCfg.dismountKey)},`);
        } else {
          lines.push('      dismount_on_space = true,');
        }
      }
      if (builderIdentity && effectiveBurst === 'clusters') {
        lines.push('      role_fn = sb.role,');
        lines.push('      is_bit = function(id) return sb.role(id) == "bit" end,');
      }
      lines.push('    }');
    }
    lines.push('');
  }

  if (usesCollisionEffect && collisionCfg) {
    lines.push('    -- Impact & custom bounce (`wa.on.missile_contact`): custom normal');
    lines.push('    -- reflection, per-bounce bursts/clusters, and bounce-limited detonation.');
    lines.push('    local IMPACT = {');
    lines.push(
      `      keep = ${formatNumber(collisionCfg.keepSpeedPct / 100)},`,
    );
    lines.push(`      min_speed = ${formatNumber(collisionCfg.minSpeed)},`);
    lines.push(`      scope = ${luaQuote(collisionCfg.scope)},`);
    lines.push(`      limit = ${collisionCfg.limit},`);
    lines.push(`      land = ${collisionCfg.triggers.land ? 'true' : 'false'},`);
    lines.push(`      worms = ${collisionCfg.triggers.worms ? 'true' : 'false'},`);
    lines.push(`      objects = ${collisionCfg.triggers.objects ? 'true' : 'false'},`);
    lines.push(
      `      cluster_count = ${usesCollisionClusters ? collisionCfg.spawnClusters.count : 0},`,
    );
    lines.push('    }');
    lines.push('    local impact_thrower = {}');
    lines.push('    local function impact_owner(team)');
    lines.push('      local w = impact_thrower[team]');
    lines.push('      if w and w.hp and w.hp > 0 then return w end');
    lines.push('      for _, candidate in ipairs(wa.worms.all()) do');
    lines.push('        if candidate.team == team and candidate.hp > 0 then return candidate end');
    lines.push('      end');
    lines.push('      return nil');
    lines.push('    end');
    if (usesCollisionImpactFx) {
      lines.push('    local function impact_fx(x, y, owner)');
      for (const row of emitExplosionEffectLines({
        e: collisionCfg.impact,
        xExpr: 'x',
        yExpr: 'y',
        ownerExpr: 'owner',
        indent: '      ',
        usesExplosionSound: true,
        usesElectric: false,
        usesTazeMine: false,
        isNativeOverlay: false,
        requireOwnerForFire: true,
      })) {
        lines.push(row);
      }
      if (collisionCfg.impact.sound === 'default') {
        lines.push('      wa.sound.play({ x = x, y = y }, wa.random(69, 71))');
      } else if (typeof collisionCfg.impact.sound === 'number') {
        lines.push(
          `      wa.sound.play({ x = x, y = y }, ${Math.max(0, Math.round(collisionCfg.impact.sound))})`,
        );
      }
      lines.push('    end');
    }
    if (usesCollisionClusters) {
      lines.push('    local function impact_clusters(ev, owner)');
      lines.push('      local cid = wa.weapons.launch{');
      lines.push('        weapon = ctx.id, owner = owner, x = ev.x, y = ev.y,');
      lines.push('        vx = ev.vx * 0.05, vy = ev.vy * 0.05,');
      lines.push(
        '        missile = { action = "none", burst = "clusters", fuse = 1, sprite = 0, trail = { sprite = 0 }, launch_sound = 0, explosion_sound = { enabled = false }, ends_on_contact = {}, explosion = { power = 0, push_pct = 0 } },',
      );
      for (const row of buildImpactClustersLines({
        project,
        collisionCfg,
        effectiveBitAction,
        collisionOverridesBits,
        silencesBitBlast,
        builderOn,
        bitRoleActive: bitMode === 'builder' || bitMode === 'inherit',
        clusterBitTrailArt,
        clusterBitHomingTrailArt,
        roamWalkPose,
        indent: '        ',
      })) {
        lines.push(row);
      }
      lines.push('      }');
      lines.push('      if cid then impact_carriers[cid] = true end');
      lines.push('    end');
    }
    lines.push('    wa.on.worm_message(function(worm)');
    lines.push('      if worm.weapon == ctx.id then impact_thrower[worm.team] = worm end');
    lines.push('    end, { msgs = { wa.msg.WEAPON_RELEASED } })');
    lines.push('    if wa.on.missile_contact then');
    lines.push('      wa.on.missile_contact(function(m, ev)');
    lines.push('        if ev.weapon ~= ctx.id then return end');
    if (usesCollisionClusters) {
      lines.push('        if impact_carriers[m.id] then return end');
    }
    lines.push('        if not ev.first then return end');
    lines.push('        local is_bit = ev.is_bit and true or false');
    lines.push('        if IMPACT.scope == "main" and is_bit then return end');
    lines.push('        if IMPACT.scope == "clusters" and not is_bit then return end');
    lines.push('        local kind = ev.other == "land" and "land" or ev.other.kind');
    lines.push('        if kind == "land" then');
    lines.push('          if not IMPACT.land then return end');
    lines.push('        elseif kind == "worm" then');
    lines.push('          if not IMPACT.worms then return end');
    lines.push('        elseif not IMPACT.objects then');
    lines.push('          return');
    lines.push('        end');
    lines.push('        if ev.vx * ev.vx + ev.vy * ev.vy < IMPACT.min_speed * IMPACT.min_speed then return end');
    lines.push('        if not m.alive then return end');
    lines.push('        local owner = impact_owner(m.team)');
    if (usesCollisionImpactFx) {
      lines.push('        impact_fx(ev.x, ev.y, owner)');
    }
    if (usesCollisionClusters) {
      lines.push('        if IMPACT.cluster_count > 0 and not is_bit and owner then impact_clusters(ev, owner) end');
    }
    lines.push('        local nx, ny = ev.nx, ev.ny');
    lines.push('        local dot = ev.vx * nx + ev.vy * ny');
    lines.push('        m.vx = (ev.vx - 2 * dot * nx) * IMPACT.keep');
    lines.push('        m.vy = (ev.vy - 2 * dot * ny) * IMPACT.keep');
    lines.push('      end, { weapons = { ctx.id } })');
    lines.push('    end');
    lines.push('');
  }

  // `wa.on.*` registrations a bundle carried (M6). Additive by construction
  // (`dispatch::hook_list` runs every handler), so they are written verbatim and
  // in the bundle's own order, after everything this editor installs: a carried
  // `draw` that reads a table the claim built, or a `worm_message` whose filter
  // is part of the call, has to find the install done. Their filters come with
  // them, because `bind_on` accepts options for `worm_message` and a dropped
  // filter would run the handler on every message.
  const carriedRegistrations = (project.carriedLua?.registrations ?? []).filter(
    (registration) => !registration.disabled,
  );
  if (carriedRegistrations.length > 0) {
    lines.push(`    ${NOT_GENERATED_OPEN}`);
    lines.push('    -- Carried from the source bundle: its own `wa.on` hooks.');
    for (const registration of carriedRegistrations) {
      for (const line of reindentCode(registration.text, '    ')) lines.push(line);
    }
    lines.push(`    ${NOT_GENERATED_CLOSE}`);
    lines.push('');
  }

  lines.push('  end,');
  lines.push('}');
  lines.push('');

  return lines.join('\n');
}

/**
 * One weapon's part of a bundle manifest: its dependency list, its `mod_icon`
 * (when it uploaded one) and the text of its `[[components]]` block plus the
 * `[sprites]` sections its art needs. The bundle header belongs to the pack, not
 * to the weapon, so `generatePackToml` owns it.
 */
export interface WeaponManifestPart {
  dependencies: string[];
  modIcon?: string;
  /** Starts with a blank line, so it reads the same wherever it is placed. */
  block: string;
}

/**
 * Resolve the list of `require(...)` targets allowed for `checkLua(..., { availableRequires })`
 * given a bundle's declared `dependencies` and any bundle-local `.lua` modules.
 *
 * Known SDK modules whose owning bundle is missing from `dependencies` are always
 * excluded so `undeclared-require` catches them even when unrelated third-party
 * dependencies are declared; modules from unrecognized external dependencies are
 * permitted through unless they match an un-declared known SDK prefix.
 *
 * The tables live in `src/data/sdkModules.ts`, which the carry reads too: one
 * list, because the two copies had already disagreed with the installed
 * libraries (`px.electric` exports `taze_mine`, not `hold`).
 */
export function availableRequiresForCheck(
  luaSource: string,
  dependencies: string[],
  localModules: string[] = [],
): string[] {
  const depSet = new Set(dependencies);
  const allowed = new Set<string>(localModules);
  for (const dep of depSet) {
    for (const mod of SDK_MODULE_EXPORTS[dep] ?? []) allowed.add(mod);
  }
  const hasExternalDep = [...depSet].some((dep) => !(dep in SDK_MODULE_EXPORTS));
  if (hasExternalDep) {
    const reqPattern = /(?:^|[^A-Za-z0-9_.])require(?:\s*\(\s*|\s+)["']([^"']+)["']/g;
    const maskedLua = maskLuaCode(luaSource);
    let m: RegExpExecArray | null;
    while ((m = reqPattern.exec(luaSource)) !== null) {
      const reqWordAt = m.index + m[0].indexOf('require');
      if (maskedLua.slice(reqWordAt, reqWordAt + 7) !== 'require') continue;
      const target = m[1];
      const owner = SDK_MODULE_PREFIXES.find((entry) => target.startsWith(entry.prefix));
      if (!owner || depSet.has(owner.id)) allowed.add(target);
    }
  }
  return [...allowed];
}

/**
 * The automatic library dependencies a weapon's enabled panels require, with
 * human-readable reasons for the Dependencies panel and the single list for
 * `mod.toml`.
 */
export function autoDependenciesForProject(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
): { id: string; reason: string }[] {
  const usesHold = !!(project.hold && project.hold.enabled);
  const usesAirstrike = airstrikeActive(project);
  const airstrikeCfg = usesAirstrike ? mergeAirstrikeConfig(project.airstrike) : null;
  const usesAirstrikeMissile = takeoverMissileActive(project);
  const usesAirstrikeStrafeTrail =
    usesAirstrike &&
    project.airstrike?.release?.mode === 'strafe' &&
    !!project.airstrike?.strafe?.trailEnabled;
  const usesPlaneCrashFx = !!airstrikeCfg && planeCrashUsesFxBurst(airstrikeCfg);
  const usesPlaneCrashTaze = !!airstrikeCfg && planeCrashUsesTaze(airstrikeCfg);
  const usesWfws = usesWfwsBuilder(project) || holdNeedsAimLayer(project);
  const usesElectricMelee = !!project.melee?.enabled && project.melee.kind === 'taze';
  const usesContactAura = !!project.contactAura?.enabled && supportsContactAura(project);
  const usesOwnerRide = !!project.ownerRide?.enabled && supportsOwnerRide(project);
  const usesDigLand = !!project.digLand?.enabled && supportsDigLand(project);
  const usesElectricAura =
    usesContactAura && mergeContactAuraConfig(project.contactAura).kind === 'taze';
  const usesFireSeqMissile = fireSequenceMissileActive(project);
  const hasCarriedOnFire = (project.carriedLua?.hooks ?? []).some(
    (h) => !h.disabled && h.key === 'on_fire' && hookBodyOf(h.text).body.trim().length > 0,
  );
  const usesFireSequence =
    !!project.fireSequence?.enabled &&
    !(
      project.enableCustomLua &&
      /(?:^|\n)[ \t]*on_fire\s*=/.test(maskLuaCode(project.customLuaSnippet || ''))
    ) &&
    !hasCarriedOnFire &&
    supportsFireSequence(project);
  const usesBeam = beamActive(project);
  const usesActorBase =
    !!project.actorBase?.enabled &&
    !(
      project.enableCustomLua &&
      /(?:^|\n)[ \t]*on_fire\s*=/.test(maskLuaCode(project.customLuaSnippet || ''))
    ) &&
    !hasCarriedOnFire &&
    !usesBeam &&
    supportsActorBase(project);
  const usesMineLaunch =
    !usesActorBase &&
    !!project.mineLaunch?.enabled &&
    !(
      project.enableCustomLua &&
      /(?:^|\n)[ \t]*on_fire\s*=/.test(maskLuaCode(project.customLuaSnippet || ''))
    ) &&
    !hasCarriedOnFire &&
    !usesBeam &&
    supportsMineLaunch(project);
  const usesRibbonTrail =
    !!project.ribbonTrail?.enabled &&
    ((!usesActorBase && (project.fireType === 'power' || project.fireType === 'drop')) ||
      usesAirstrikeMissile ||
      usesFireSeqMissile ||
      usesMineLaunch ||
      usesActorBase);
  const explodesNatively =
    (!usesActorBase && (project.fireType === 'power' || project.fireType === 'drop')) ||
    usesAirstrikeMissile ||
    usesFireSeqMissile ||
    usesMineLaunch ||
    usesActorBase;
  const usesExplosionEffect = !!project.explosionEffect?.enabled && explodesNatively;
  const usesCollisionImpactFx =
    !!project.collisionEffect?.enabled &&
    supportsCollisionEffect(project) &&
    mergeCollisionEffectConfig(project.collisionEffect).impact.enabled;
  const usesEmitter = !!project.emitter?.enabled && project.fireType !== 'melee';
  const usesElectricBlast =
    usesExplosionEffect && project.explosionEffect!.damageType === 'electric';
  const stampImpact = project.terrainStamp?.impact;
  const usesElectricImpact =
    !!stampImpact?.enabled &&
    !!project.terrainStamp?.enabled &&
    supportsTerrainStamp(project) &&
    stampImpact.kind === 'taze';

  const out: { id: string; reason: string }[] = [];
  if (usesHold) out.push({ id: 'wf.sdk', reason: 'hold art builder' });
  if (usesWfws) {
    out.push({
      id: 'wfws.sdk',
      reason: usesWfwsBuilder(project) ? 'flight sprite builder' : 'aim layer',
    });
  }
  if (usesAirstrike) out.push({ id: 'wfws.sdk', reason: 'airstrike takeover' });
  if (armageddonActive(project)) {
    out.push({ id: 'wfws.sdk', reason: 'custom armageddon takeover' });
    const abf = armageddonBeamFlags(project, bundleWeapons);
    if (abf.usesElectricBeam || abf.usesElectricBeamExplosion || abf.usesElectricTazeMine) {
      out.push({ id: 'px.electric', reason: 'sky beam electric taze' });
    }
    if (abf.usesBeamExplosion || abf.usesBeamImpactBurst || abf.usesElectricTazeMine) {
      out.push({ id: 'wf.sdk', reason: 'sky beam impact burst' });
    }
  }
  if (usesRibbonTrail) out.push({ id: 'wf.sdk', reason: 'ribbon trail' });
  if (usesContactAura) out.push({ id: 'wfws.sdk', reason: 'contact aura' });
  if (usesOwnerRide) out.push({ id: 'wfws.sdk', reason: 'owner ride / teleport' });
  if (usesDigLand) out.push({ id: 'wfws.sdk', reason: 'dig land every frame' });
  if (usesElectricAura) out.push({ id: 'px.electric', reason: 'electrical contact aura taze' });
  if (usesAirstrikeStrafeTrail) out.push({ id: 'wf.sdk', reason: 'airstrike strafe trail' });
  if (usesPlaneCrashFx) out.push({ id: 'wf.sdk', reason: 'plane crash burst' });
  if (usesExplosionEffect) out.push({ id: 'wf.sdk', reason: 'explosion burst' });
  if (usesCollisionImpactFx) out.push({ id: 'wf.sdk', reason: 'bounce impact burst' });
  if (usesEmitter) out.push({ id: 'wf.sdk', reason: 'emitter' });
  if (usesElectricBlast) out.push({ id: 'px.electric', reason: 'electric blast taze' });
  if (usesElectricImpact) out.push({ id: 'px.electric', reason: 'electrical pierce taze' });
  if (usesElectricMelee) out.push({ id: 'px.electric', reason: 'electrical melee strike' });
  if (usesPlaneCrashTaze) out.push({ id: 'px.electric', reason: 'plane crash electric taze' });
  const usesElectricBeam = beamUsesElectricTaze(project);
  const usesBeamExplosion = usesBeam && !!project.explosionEffect?.enabled;
  const usesElectricBeamExplosion =
    usesBeamExplosion && project.explosionEffect!.damageType === 'electric';
  const usesLegacyBeamImpactBurst =
    usesBeam && !usesBeamExplosion && beamUsesImpactBurst(project);
  if (usesBeam) out.push({ id: 'wfws.sdk', reason: 'beam weapon' });
  if (usesBeamExplosion) out.push({ id: 'wf.sdk', reason: 'beam impact explosion' });
  if (usesLegacyBeamImpactBurst) out.push({ id: 'wf.sdk', reason: 'beam impact burst' });
  if (usesElectricBeam) out.push({ id: 'px.electric', reason: 'electric beam taze' });
  if (usesElectricBeamExplosion) out.push({ id: 'px.electric', reason: 'beam impact electric taze' });
  if (usesFireSequence) out.push({ id: 'wfws.sdk', reason: 'firing engine & burst' });
  if (usesMineLaunch) out.push({ id: 'wfws.sdk', reason: 'thrown mine launcher' });
  if (usesActorBase) {
    out.push({ id: 'wfws.sdk', reason: 'actor base runtime' });
    const abf = actorFiringBeamFlags(project, bundleWeapons);
    if (abf.usesElectricBeam || abf.usesElectricBeamExplosion || abf.usesElectricTazeMine) {
      out.push({ id: 'px.electric', reason: 'actor beam electric taze' });
    }
    if (abf.usesBeamExplosion || abf.usesBeamImpactBurst || abf.usesElectricTazeMine) {
      out.push({ id: 'wf.sdk', reason: 'actor beam impact burst' });
    }
  }
  const usesDirectTazeMine =
    !!project.electricTazeMines &&
    (usesElectricBlast ||
      usesElectricBeamExplosion ||
      usesElectricImpact ||
      usesElectricMelee ||
      usesElectricAura ||
      usesPlaneCrashTaze ||
      usesElectricBeam);
  if (usesDirectTazeMine) {
    out.push({ id: 'wf.sdk', reason: 'electric taze mine effects' });
  }
  if (muzzleFlashActive(project)) {
    out.push({ id: 'wfws.sdk', reason: 'muzzle flash particles & trigger' });
    if (muzzleFlashUsesEffectsSdk(project)) {
      const mf = mergeMuzzleFlashConfig(project.muzzleFlash);
      out.push({
        id: 'wf.sdk',
        reason: mf.mode === 'explosion' ? 'muzzle explosion burst' : 'muzzle particle sheet',
      });
    }
  }
  return out;
}

/**
 * The stock slot a weapon replaces on the panel.
 *
 * It is where the component's `default_position` points. An empty slot placed the
 * component on `F1` (the first position, the Bazooka), so an export without a
 * slot disagreed with the record the weapon copies and a re-import moved the
 * weapon to the Bazooka. The record the weapon copies is the honest fallback,
 * because a weapon always replaces something; `grenade` only when nothing else is
 * known.
 */
/**
 * A bundle-relative path with every `.`/`..`/empty segment dropped and `/` as the
 * separator. A path that reaches the ZIP is data (an import, `customSprites`), so
 * `../../x.png` must not become an entry pointing outside the mod folder; the
 * engine refuses `..` at load too (`inside_pack`), so normalising here can only
 * agree with it. Returns null when nothing usable is left.
 */
export function safeBundlePath(path: string): string | null {
  const segments = String(path || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment && segment !== '.' && segment !== '..');
  return segments.length > 0 ? segments.join('/') : null;
}

export function effectiveSlot(project: WeaponProject): string {
  const raw = project.slot || project.based_on || 'grenade';
  return raw.replace(/^stock\./, '') || 'grenade';
}

export function weaponManifestPart(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
): WeaponManifestPart {
  const modFolder = sanitizeModFolder(project.id);
  const pos = getStockPanelPosition(effectiveSlot(project));
  const icon = project.customIconFile ? `sprites/${modFolder}/icon.png` : (project.panel_icon || effectiveSlot(project));
  const usesHold = project.hold && project.hold.enabled;
  const bitMode = bitBuilderMode(project);
  const behaviorStates = resolveBehaviorStates(project);
  const stampSheet =
    supportsTerrainStamp(project) ? terrainStampPath(project) : null;
  const lines: string[] = [];

  const dependencies: string[] = [];
  for (const entry of autoDependenciesForProject(project, bundleWeapons)) {
    if (!dependencies.includes(entry.id)) dependencies.push(entry.id);
  }
  // Extra library bundles the author asked for (they may be used from the
  // custom Lua snippet, or by a component this editor does not model).
  // Any legacy `effects.sdk` entry migrates to `wf.sdk` (0.4.0+ carries effects).
  for (const dependency of project.extraDependencies || []) {
    const rawId = (dependency || '').trim();
    const id = rawId === 'effects.sdk' ? 'wf.sdk' : rawId;
    if (id && !dependencies.includes(id)) dependencies.push(id);
  }
  const modIcon = project.customIconFile ? `sprites/${modFolder}/icon.png` : undefined;

  const weaponFileName = `${modFolder}.lua`;
  lines.push('');
  lines.push('[[components]]');
  lines.push(`id = ${luaQuote(project.id)}`);
  lines.push('type = "weapon"');
  lines.push(`name = ${luaQuote(project.name)}`);
  lines.push(`description = ${luaQuote(project.description)}`);
  lines.push(`entry = "weapons/${weaponFileName}"`);
  lines.push(`icon = ${luaQuote(icon)}`);
  lines.push(`default_position = { row = ${luaQuote(pos.row)}, column = ${pos.column} }`);
  if (project.authors?.length) {
    lines.push(`authors = [${project.authors.map(luaQuote).join(', ')}]`);
  }
  if (project.credits) {
    lines.push(`credits = ${luaQuote(project.credits)}`);
  }
  if (project.requires?.length) {
    lines.push(`requires = [${project.requires.map(luaQuote).join(', ')}]`);
  }
  if (project.conflicts?.length) {
    lines.push(`conflicts = [${project.conflicts.map(luaQuote).join(', ')}]`);
  }
  const mergedLaunches: string[] = [];
  for (const id of [
    ...(project.launches ?? []),
    ...armageddonBundleLaunches(project, bundleWeapons),
    ...actorFiringBundleLaunches(project, bundleWeapons),
  ]) {
    if (id && !mergedLaunches.includes(id)) {
      mergedLaunches.push(id);
    }
  }
  if (mergedLaunches.length > 0) {
    lines.push(`launches = [${mergedLaunches.map(luaQuote).join(', ')}]`);
  }
  if (project.deprecatedOptions?.length) {
    lines.push(`deprecated_options = [${project.deprecatedOptions.map(luaQuote).join(', ')}]`);
  }

  // `[[components.options]]` belong to the component above them: they are the
  // settings `ctx.option(key)` reads, and an undeclared read is a load error
  // (`"<id> has no option <key>"`), so an imported weapon's list is written back
  // exactly, in declaration order.
  for (const option of project.options ?? []) {
    const key = (option.key || '').trim();
    if (!key) continue;
    lines.push('');
    lines.push('[[components.options]]');
    lines.push(`key = ${luaQuote(key)}`);
    lines.push(`type = ${luaQuote(option.kind || 'bool')}`);
    if (option.label) lines.push(`label = ${luaQuote(option.label)}`);
    if (option.description) lines.push(`description = ${luaQuote(option.description)}`);
    // An export ships no profile, so the only place the author's value can go is
    // the declaration. That is also what `ctx.option` returns when a player's
    // profile sets nothing, so the weapon plays as authored out of the box.
    const declared = option.value !== undefined ? option.value : option.default;
    if (option.kind === 'choice') {
      const choices = option.choices ?? [];
      if (choices.length > 0) lines.push(`choices = [${choices.map(luaQuote).join(', ')}]`);
      // `default` has to be one of the choices; an import that lost it falls back
      // to the first.
      const fallback = typeof declared === 'string' ? declared : (choices[0] ?? '');
      lines.push(`default = ${luaQuote(fallback)}`);
      if (option.fromBool) lines.push(`from_bool = [${option.fromBool.map(luaQuote).join(', ')}]`);
    } else if (option.kind === 'int') {
      lines.push(`min = ${option.min ?? 0}`);
      lines.push(`max = ${option.max ?? 1}`);
      lines.push(`default = ${typeof declared === 'number' ? declared : (option.min ?? 0)}`);
      if (option.zero) lines.push(`zero = ${luaQuote(option.zero)}`);
      if (option.shares && !option.data) lines.push(`shares = ${luaQuote(option.shares)}`);
    } else {
      lines.push(`default = ${declared === true ? 'true' : 'false'}`);
    }
    if (option.data) lines.push('data = true');
  }

  for (const [featureId, table] of Object.entries(project.suggests ?? {})) {
    if (!table || typeof table !== 'object') continue;
    const entries = Object.entries(table).filter(([, value]) => value !== undefined);
    if (entries.length === 0) continue;
    lines.push('');
    lines.push(`[components.suggests.${luaQuote(featureId)}]`);
    const tomlScalar = (value: unknown): string | null => {
      if (typeof value === 'string') return luaQuote(value);
      if (typeof value === 'number' && Number.isFinite(value)) return String(value);
      if (typeof value === 'boolean') return value ? 'true' : 'false';
      if (Array.isArray(value)) {
        const items = value.map(tomlScalar).filter((item): item is string => item !== null);
        return `[${items.join(', ')}]`;
      }
      return null;
    };
    for (const [key, value] of entries) {
      const rendered = tomlScalar(value);
      if (rendered !== null) lines.push(`${key} = ${rendered}`);
    }
  }

  for (const keyDecl of project.keys ?? []) {
    const key = (keyDecl.key || '').trim();
    const label = (keyDecl.label || '').trim();
    if (!key || !label) continue;
    lines.push('');
    lines.push('[[components.keys]]');
    lines.push(`key = ${luaQuote(key)}`);
    lines.push(`label = ${luaQuote(label)}`);
    if (keyDecl.description) lines.push(`description = ${luaQuote(keyDecl.description)}`);
    lines.push(
      `default = ${typeof keyDecl.default === 'number' ? Math.round(keyDecl.default) : luaQuote(keyDecl.default)}`,
    );
  }

  // Sprites declarations
  const emitted = new Set<string>();
  if (primaryBuilderOn(project)) {
    const missilePath = missileFlightSheetPath(project);
    emitted.add(missilePath);
    lines.push('');
    lines.push(`[sprites.${luaQuote(missilePath)}]`);
    if (project.missileSprite.frames > 1) lines.push(`frames = ${project.missileSprite.frames}`);
    lines.push(`fps = ${project.missileSprite.fps || 15}`);
    lines.push('play = "loop"');
  }

  // Cluster-bit and behaviour-state sheets drawn by the WFWS builder.
  if (bitMode === 'builder') {
    const bitPath = bitFlightSheetPath(project);
    if (!emitted.has(bitPath)) {
      emitted.add(bitPath);
      lines.push('');
      lines.push(`[sprites.${luaQuote(bitPath)}]`);
      if (project.bitFlight.frames > 1) lines.push(`frames = ${project.bitFlight.frames}`);
      lines.push(`fps = ${project.bitFlight.fps || 15}`);
      lines.push('play = "loop"');
    }
  }
  // A roaming animal's two flying sheets (`sheep_sprites`). WA rotates the
  // flying animal itself and picks the frame from the strip, so the declared
  // frame count is what makes the art turn (PX ships 32). A builder sheet owns
  // the flying state instead, so nothing is declared while it is on.
  const roamSheets = roamSheetsOwnFlight(project) ? roamSheetPaths(project) : null;
  if (roamSheets) {
    for (const [path, asset] of [
      [roamSheets.first, project.roamSheets?.flight1],
      [roamSheets.second, project.roamSheets?.flight2],
    ] as const) {
      if (emitted.has(path)) continue;
      emitted.add(path);
      lines.push('');
      lines.push(`[sprites.${luaQuote(path)}]`);
      const frames = asset?.frames ?? 1;
      if (frames > 1) lines.push(`frames = ${frames}`);
      lines.push(`fps = ${asset?.fps || 15}`);
      lines.push(`play = ${luaQuote(asset?.play || 'loop')}`);
    }
  }

  // Timed homing sheets (`homing` / `bits.homing` art).
  const tomlFlags = wfwsRoleFlags(project);
  for (const [owned, key] of [
    [tomlFlags.homing, 'homing'] as const,
    [tomlFlags.bitHoming, 'homing_bit'] as const,
    [tomlFlags.roam, 'roam'] as const,
  ]) {
    if (!owned) continue;
    const statePath = behaviorStateSheetPath(project, key);
    if (emitted.has(statePath)) continue;
    emitted.add(statePath);
    const role = project.behaviorArt![key]!;
    lines.push('');
    lines.push(`[sprites.${luaQuote(statePath)}]`);
    if (role.frames > 1) lines.push(`frames = ${role.frames}`);
    lines.push(`fps = ${role.fps || 15}`);
    lines.push('play = "loop"');
  }

  // Every window's mid-flight swapped sheet, declared where it is drawn.
  for (const entry of activeFlightSwaps(project)) {
    const swapPath = flightSwapSheetPath(project, entry.role);
    if (emitted.has(swapPath)) continue;
    emitted.add(swapPath);
    lines.push('');
    lines.push(`[sprites.${luaQuote(swapPath)}]`);
    if (entry.swap.frames > 1) lines.push(`frames = ${entry.swap.frames}`);
    lines.push(`fps = ${entry.swap.fps || 15}`);
    lines.push('play = "loop"');
  }
  for (const state of behaviorStates) {
    if (state.art.mode !== 'builder') continue;
    const statePath = behaviorStateSheetPath(project, state.def.key);
    if (emitted.has(statePath)) continue;
    emitted.add(statePath);
    lines.push('');
    lines.push(`[sprites.${luaQuote(statePath)}]`);
    if (state.art.frames > 1) lines.push(`frames = ${state.art.frames}`);
    lines.push(`fps = ${state.art.fps || 15}`);
    lines.push('play = "loop"');
  }

  // Custom brush trail strips. A single frame needs no animation keys; a strip
  // declares its count so the engine slices the cells and the manifest matches
  // the particle frame index the SDK asks for.
  for (const entry of [...activeFlightTrails(project), ...activeSwapTrails(project)]) {
    const trailPath = flightTrailSheetPath(project, entry.role);
    if (emitted.has(trailPath)) continue;
    emitted.add(trailPath);
    lines.push('');
    lines.push(`[sprites.${luaQuote(trailPath)}]`);
    if (entry.trail.frames > 1) {
      lines.push(`frames = ${entry.trail.frames}`);
      lines.push(`fps = ${entry.trail.fps || 15}`);
      lines.push('play = "loop"');
    }
  }

  if (muzzleFlashUsesCustomSheet(project)) {
    const muzzlePath = muzzleFlashSheetPath(project);
    if (!emitted.has(muzzlePath)) {
      emitted.add(muzzlePath);
      const mf = mergeMuzzleFlashConfig(project.muzzleFlash);
      lines.push('');
      lines.push(`[sprites.${luaQuote(muzzlePath)}]`);
      if (mf.frames > 1) {
        lines.push(`frames = ${mf.frames}`);
        lines.push(`fps = ${mf.fps || 15}`);
        lines.push('play = "loop"');
      }
    }
  }

  if (actorBaseActive(project)) {
    const ab = mergeActorBaseConfig(project.actorBase);
    if (ab.spriteMode === 'custom') {
      const actorPath = actorSpritePath(project);
      if (!emitted.has(actorPath)) {
        emitted.add(actorPath);
        lines.push('');
        lines.push(`[sprites.${luaQuote(actorPath)}]`);
        if (ab.spriteFrames > 1) {
          lines.push(`frames = ${ab.spriteFrames}`);
          lines.push(`fps = ${ab.spriteFps || 10}`);
          lines.push('play = "loop"');
        }
      }
    }
    for (const [k, st] of Object.entries(ab.art?.states ?? {})) {
      if (!st?.file) continue;
      const statePath = actorStateSpritePath(project, k as ActorStateKey);
      if (emitted.has(statePath)) continue;
      emitted.add(statePath);
      lines.push('');
      lines.push(`[sprites.${luaQuote(statePath)}]`);
      const stFrames = st.frames ?? 1;
      if (stFrames > 1) {
        lines.push(`frames = ${stFrames}`);
        lines.push(`fps = ${st.fps || 12}`);
        lines.push(`play = "${k === 'jump' ? 'once' : 'loop'}"`);
      }
    }
    if (ab.head?.enabled) {
      const h = mergeActorHeadConfig(ab.head);
      if (h.spriteMode === 'custom') {
        const headPath = actorHeadSpritePath(project);
        if (!emitted.has(headPath)) {
          emitted.add(headPath);
          lines.push('');
          lines.push(`[sprites.${luaQuote(headPath)}]`);
          if (h.frames > 1) {
            lines.push(`frames = ${h.frames}`);
            lines.push(`fps = ${h.fps || 12}`);
            lines.push(`play = "${h.loop ? 'loop' : 'once'}"`);
          }
        }
      }
      if (h.fireSpriteFile) {
        const headFirePath = actorHeadFireSpritePath(project);
        if (!emitted.has(headFirePath)) {
          emitted.add(headFirePath);
          lines.push('');
          lines.push(`[sprites.${luaQuote(headFirePath)}]`);
          if (h.fireFrames > 1) {
            lines.push(`frames = ${h.fireFrames}`);
            lines.push(`fps = ${h.fireFps || 18}`);
            lines.push(`play = "${h.fireLoop ? 'loop' : 'once'}"`);
          }
        }
      }
    }
  }

  // The terrain stamp's strip: 32 cells, frame 0 up and clockwise. `frames` is
  // the only key it needs -- nothing animates it, the frame is the argument --
  // but the engine slices by it, and a declared path must be a file the ZIP
  // carries (see `modExporter`).
  if (stampSheet && !emitted.has(stampSheet)) {
    emitted.add(stampSheet);
    const stampFrames = Math.max(
      1,
      Math.round(project.terrainStamp?.sheet?.frames || STAMP_FRAMES),
    );
    lines.push('');
    lines.push(`[sprites.${luaQuote(stampSheet)}]`);
    lines.push(`frames = ${stampFrames}`);
  }

  // The hold picture's cell count, which is not always what the hold plays: the
  // engine slices by this declaration and only picks an index with `hold.frames`
  // (`worm_hold.rs`), so a 20-frame strip held on one frame (`hold.frames = 1`,
  // PX's buffalo) still has to be declared as 20 cells or all of it is squeezed
  // into the cell.
  const holdCells = Math.max(1, Math.round(project.hold?.sheetFrames ?? project.hold?.frames ?? 1));
  if (usesHold && holdCells > 1) {
    const sheetPath = holdSheetPath(project);
    emitted.add(sheetPath);
    lines.push('');
    lines.push(`[sprites.${luaQuote(sheetPath)}]`);
    lines.push(`frames = ${holdCells}`);
    lines.push(`fps = ${project.hold.fps || 15}`);
    lines.push('play = "loop"');
  }

  // The firing sheet is a strip too, and the layer walks it by `fire.frames`.
  // Without the declaration the engine slices by its own rule (height / width),
  // which disagrees with a typed frame count: a 60x240 sheet typed as 8 frames
  // would be cut into 4, and every quad would show half of one cell.
  const fireStripFrames = Math.max(1, Math.round(project.hold?.fireFrames ?? 1));
  if (usesHold && project.hold?.flashFile && fireStripFrames > 1) {
    const sheetPath = flashSheetPath(project);
    if (!emitted.has(sheetPath)) {
      emitted.add(sheetPath);
      lines.push('');
      lines.push(`[sprites.${luaQuote(sheetPath)}]`);
      lines.push(`frames = ${fireStripFrames}`);
      lines.push(`fps = ${Math.max(1, Number(project.hold.fireFps) || 15)}`);
      lines.push('play = "loop"');
    }
  }
  const bufferStripFrames = Math.max(1, Math.round(project.hold?.bufferFrames ?? 1));
  if (usesHold && project.hold?.bufferFile && bufferStripFrames > 1) {
    const sheetPath = bufferSheetPath(project);
    if (!emitted.has(sheetPath)) {
      emitted.add(sheetPath);
      lines.push('');
      lines.push(`[sprites.${luaQuote(sheetPath)}]`);
      lines.push(`frames = ${bufferStripFrames}`);
      lines.push(`fps = ${Math.max(1, Number(project.hold.bufferFps) || 15)}`);
      lines.push('play = "loop"');
    }
  }

  // Sheets uploaded for the fields that accept pack art. The engine slices and
  // times them from these declarations, keyed by the same pack path Lua uses.
  for (const slot of PACK_ART_SLOTS) {
    const asset = project.packArt?.[slot];
    const path = packArtPath(project, slot);
    if (!asset || !path || emitted.has(path)) continue;
    emitted.add(path);
    lines.push('');
    lines.push(`[sprites.${luaQuote(path)}]`);
    // `frames` slices a vertical PNG; a GIF carries its own frame timing.
    if (path.endsWith('.png') && asset.frames > 1) lines.push(`frames = ${asset.frames}`);
    lines.push(`fps = ${asset.fps || 15}`);
    lines.push(`play = ${luaQuote(asset.play || 'loop')}`);
  }

  for (const entry of wormSpriteEntries(project)) {
    if (emitted.has(entry.path)) continue;
    emitted.add(entry.path);
    const frames = Math.max(1, Math.round(entry.asset.frames ?? 1));
    lines.push('');
    lines.push(`[sprites.${luaQuote(entry.path)}]`);
    if (frames > 1) lines.push(`frames = ${frames}`);
    lines.push('fps = 15');
    lines.push('play = "loop"');
  }

  // Airstrike takeover custom sheets (plane, child parts, strafe art, casings).
  if (airstrikeActive(project)) {
    const air = mergeAirstrikeConfig(project.airstrike);
    const emitAirSprite = (path: string | null, frames: number, fps: number, play: string) => {
      if (!path || emitted.has(path)) return;
      emitted.add(path);
      lines.push('');
      lines.push(`[sprites.${luaQuote(path)}]`);
      if (path.endsWith('.png') && frames > 1) lines.push(`frames = ${Math.max(1, Math.round(frames))}`);
      lines.push(`fps = ${Math.max(1, Math.round(fps || 15))}`);
      lines.push(`play = ${luaQuote(play || 'loop')}`);
    };
    emitAirSprite(airstrikePlaneSheetPath(project), air.plane.frames, air.plane.fps, air.plane.play);
    air.plane.parts.forEach((part, idx) => {
      emitAirSprite(airstrikePartSheetPath(project, part, idx), part.frames, part.fps, part.play);
    });
    emitAirSprite(airstrikeStrafeSheetPath(project), air.strafe.artFrames, 15, 'loop');
    emitAirSprite(airstrikeCasingSheetPath(project), air.strafe.casingFrames, 15, 'loop');
  }

  // Shared beam textures (`wf-lib/wfws/sprites/beam*.png`) are declared once
  // inside `wfws.sdk/mod.toml` to conserve WormBench's GPU atlas budget.

  for (const cs of Object.values(project.customSprites ?? {})) {
    if (!cs?.file) continue;
    const safe = safeBundlePath(cs.path);
    if (!safe || emitted.has(safe)) continue;
    emitted.add(safe);
    lines.push('');
    lines.push(`[sprites.${luaQuote(safe)}]`);
    if (cs.frames > 1) lines.push(`frames = ${cs.frames}`);
    lines.push(`fps = ${cs.fps || 15}`);
    lines.push(`play = ${luaQuote(cs.play || 'loop')}`);
  }

  lines.push('');
  return { dependencies, modIcon, block: lines.join('\n') };
}

/**
 * The bundle-level feature declaration for Actor Base map placement. Returns
 * null when no actor has placement enabled, so a bundle without placement
 * emits exactly the same manifest as before.
 */
export function actorMapManifestPart(pack: PackProject): WeaponManifestPart | null {
  const placeable = pack.weapons.filter(actorMapPlacementActive);
  if (placeable.length === 0) return null;
  const packFolder = sanitizeModFolder(pack.id);
  const entry = `weapons/${packFolder}_map.lua`;
  const featureId = `${pack.id}.map`;
  const main: string[] = ['', '[[components]]'];
  main.push(`id = ${luaQuote(featureId)}`);
  main.push('type = "feature"');
  main.push(`name = ${luaQuote('Map actors')}`);
  main.push(
    `description = ${luaQuote("Places this bundle's actors on maps that use them, at the first turn start.")}`,
  );
  main.push(`entry = ${luaQuote(entry)}`);

  const blocks: string[] = [];
  for (const project of placeable) {
    const base = mergeActorBaseConfig(project.actorBase);
    const mapCfg = mergeActorMapConfig(base.map);
    const kindId = actorMapKindId(project);
    const label = mapCfg.label.trim() || project.name || project.id;
    const description = mapCfg.description.trim() || project.description || '';
    const category = mapCfg.category.trim() || 'Actors';
    const modFolder = sanitizeModFolder(project.id);
    const spritePath = base.spriteMode === 'custom' ? actorSpritePath(project) : '';
    const icon = spritePath || (project.customIconFile ? `sprites/${modFolder}/icon.png` : '');
    const block: string[] = [];
    block.push('[[components.map_objects]]');
    block.push(`id = ${luaQuote(kindId)}`);
    block.push(`label = ${luaQuote(label)}`);
    if (category) block.push(`category = ${luaQuote(category)}`);
    if (description) block.push(`description = ${luaQuote(description)}`);
    if (icon) block.push(`icon = ${luaQuote(icon)}`);
    block.push('params = [');
    block.push(
      `  { key = "health", type = "int", label = "Health", min = 0, max = 10000, default = ${actorMapDefaultHealth(project)}, description = "How much damage it takes before it dies. 0 disables its health." },`,
    );
    block.push(
      `  { key = "team", type = "choice", label = "Team", choices = [${ACTOR_MAP_TEAMS.map(luaQuote).join(', ')}], default = ${luaQuote(mapCfg.team)}, description = "The team it belongs to. Neutral is ownerless and has no team tint." },`,
    );
    block.push(
      `  { key = "facing", type = "choice", label = "Facing", choices = ["auto", "left", "right"], default = ${luaQuote(mapCfg.facing)}, description = "Which way it starts facing. Auto looks toward the middle of the map." },`,
    );
    block.push(']');
    if (spritePath) {
      block.push('');
      block.push('[components.map_objects.preview]');
      block.push(`layers = [{ sprite = ${luaQuote(spritePath)} }]`);
    }
    blocks.push(block.join('\n'));
  }
  const block = main.join('\n') + '\n\n' + blocks.join('\n\n') + '\n';
  return { dependencies: ['wf.sdk', 'wfws.sdk'], block };
}

/**
 * The generated map feature entry and one bundle-local actor module per
 * placeable actor. Each module is the same actor definition the weapon entry
 * uses, with only the map placement call instead of the weapon claim.
 */
export function generateActorMapEntry(pack: PackProject): {
  entryPath: string;
  entryLua: string;
  modules: { path: string; lua: string }[];
} | null {
  const placeable = pack.weapons.filter(actorMapPlacementActive);
  if (placeable.length === 0) return null;
  const packFolder = sanitizeModFolder(pack.id);
  const entryPath = `weapons/${packFolder}_map.lua`;
  const modules: { path: string; lua: string }[] = [];
  const requires: string[] = [];
  for (const project of placeable) {
    const slug = sanitizeModFolder(project.id);
    const modPath = `lib/${packFolder}_map/${slug}.lua`;
    const requirePath = modPath.slice(0, -4);
    modules.push({ path: modPath, lua: generateLuaCode(project, { mapOnly: true }) });
    requires.push(requirePath);
  }
  const lines: string[] = [];
  lines.push('local ACTORS = {');
  for (const req of requires) lines.push(`  require(${luaQuote(req)}),`);
  lines.push('}');
  lines.push('');
  lines.push('return {');
  lines.push('  install = function(ctx)');
  lines.push('    for _, mod in ipairs(ACTORS) do');
  lines.push('      mod.install(ctx)');
  lines.push('    end');
  lines.push('  end,');
  lines.push('}');
  lines.push('');
  return { entryPath, entryLua: lines.join('\n'), modules };
}

/** Path of the bundle's own icon inside the pack, avoiding weapon icon collisions. */
export function packIconBundlePath(pack: PackProject): string | undefined {
  if (!pack.iconFile) return undefined;
  const folder = sanitizeModFolder(pack.id);
  const collides = pack.weapons.some(
    (weapon) =>
      !!weapon.customIconFile &&
      sanitizeModFolder(weapon.id).toLowerCase() === folder.toLowerCase(),
  );
  return collides ? `sprites/${folder}/mod_icon.png` : `sprites/${folder}/icon.png`;
}

/** The bundle header and every weapon's block: one file, N components. */
export function generatePackToml(pack: PackProject): string {
  const parts = pack.weapons.map((w) => weaponManifestPart(w, pack.weapons));
  const mapPart = actorMapManifestPart(pack);
  if (mapPart) parts.push(mapPart);
  const lines: string[] = [
    `id = ${luaQuote(pack.id)}`,
    `name = ${luaQuote(pack.name)}`,
    `version = ${luaQuote(pack.version || '0.1.0')}`,
    `author = ${luaQuote(pack.author || 'WormBench Creator')}`,
    'api_version = 5',
    'format_version = 2',
  ];

  // One dependency list for the bundle: the union of what its weapons need, in
  // the order they first ask for it. A library installs once per bundle, so a
  // second mention is the same dependency.
  const dependencies: string[] = [];
  for (const part of parts) {
    for (const dependency of part.dependencies) {
      if (!dependencies.includes(dependency)) dependencies.push(dependency);
    }
  }
  if (dependencies.length > 0) {
    lines.push(`dependencies = [${dependencies.map(luaQuote).join(', ')}]`);
  }
  // The bundle's one icon. An uploaded file is written into the bundle's own
  // folder and named by `mod_icon`; without one the first weapon's icon stands
  // in, and a bundle with neither is legal (the mod loader shows initials).
  const packIconPath = packIconBundlePath(pack);
  const modIcon = packIconPath || pack.modIcon || parts.find((part) => part.modIcon)?.modIcon;
  if (modIcon) lines.push(`mod_icon = ${luaQuote(modIcon)}`);
  if (pack.replaces?.length) {
    lines.push(`replaces = [${pack.replaces.map(luaQuote).join(', ')}]`);
  }

  // Each block starts and ends with a blank line, because on its own it is the
  // whole manifest's tail (the blank before `[[components]]` and the one after
  // its last sprite). Between two blocks that would be two blank lines, so the
  // leading one is dropped from every block but the first: a pack of one is then
  // the single-weapon manifest, byte for byte.
  parts.forEach((part, index) => {
    const blockLines = part.block.split('\n');
    if (index > 0 && blockLines[0] === '') blockLines.shift();
    lines.push(...blockLines);
  });
  return lines.join('\n');
}

/** A single weapon is a pack of one, with its own id and name. */
export function singleWeaponPack(project: WeaponProject): PackProject {
  return {
    id: project.id,
    name: project.name,
    author: project.author,
    version: project.version,
    weapons: [project],
  };
}

export function generateModToml(project: WeaponProject): string {
  return generatePackToml(singleWeaponPack(project));
}
