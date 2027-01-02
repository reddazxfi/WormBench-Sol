import {
  ActorStateKey,
  BodyConfig,
  ClustletConfig,
  DigActionConfig,
  MeleeSound,
  PackProject,
  RoamActionConfig,
  WeaponProject,
  WormSpritePoseKey,
} from '../types/weapon';
import { STOCK_WEAPONS } from '../data/stockWeapons';
import { stockDonor, stockDonorBaseline } from '../data/stockDonors';
import { herdFlag, supportsHerding } from '../data/herding';
import { classifyArmageddonSlot, mergeArmageddonConfig } from '../data/armageddon';
import { HOLD_FIRE_MODE_SUBTYPES } from '../data/fireSubtypes';
import { resolveStockSprite } from '../data/stockSprites';
import {
  computeBeamSequenceSchedule,
  fireSequenceUsesNestedProjectile,
  mergeFireSequenceConfig,
  parseCustomIntervalsMs,
  supportsFireSequence,
} from '../data/fireSequence';
import { stampFrameForAngle, supportsTerrainStamp } from '../data/terrainStamp';
import { mergeMineLaunchConfig, supportsMineLaunch } from '../data/mineLaunch';
import {
  actorMapDefaultHealth,
  actorMapKindId,
  actorMapPlacementActive,
  classifyActorFiringSlot,
  mergeActorBaseConfig,
  mergeActorFiringConfig,
  mergeActorHeadConfig,
  mergeActorMapConfig,
  supportsActorBase,
} from '../data/actorBase';
import { mergeContactAuraConfig, supportsContactAura } from '../data/contactAura';
import { DEFAULT_OWNER_RIDE, mergeOwnerRideConfig, supportsOwnerRide } from '../data/ownerRide';
import { DEFAULT_DIG_LAND, mergeDigLandConfig, supportsDigLand } from '../data/digLand';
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
import { activeFlightTrails } from '../data/flightTrail';
import {
  defaultMuzzleTriggerMsg,
  mergeMuzzleFlashConfig,
  muzzleFlashActive,
  muzzleFlashUsesCustomSheet,
  muzzleParticleArtMeta,
} from '../data/muzzleFlash';
import { maskLuaCode, NOT_GENERATED_CLOSE, NOT_GENERATED_OPEN } from './luaText';
import { hasHoldFireOverrides } from './drawHoldLayer';
import { recordField } from './recordField';
import { defaultArtFor } from './defaultArt';
import {
  DEFAULT_ROAM_TILT,
  bitActionOf,
  bitBuilderMode,
  primaryBuilderOn,
  resolveBehaviorStates,
} from '../data/spriteBuilder';
import {
  MERGEABLE_HOOKS,
  sanitizeModFolder,
  luaQuote,
  recordAssignments,
  luaMaskTable,
  formatNumber,
  luaDepthExpr,
  hexToRgb,
  parseCustomLua,
  hookBodyOf,
  reindentCode,
  wepBundlePath,
} from './luaGen/helpers';
import {
  holdSheetPath,
  flashSheetPath,
  bufferSheetPath,
  extraHandSheetPath,
  silentHoldSheetPath,
  wormSpriteEntries,
  aimClampOf,
  holdNeedsAimLayer,
  terrainStampPath,
  airstrikePlaneSheetPath,
  airstrikePartSheetPath,
  airstrikeStrafeSheetPath,
  airstrikeCasingSheetPath,
  airstrikeSoundPath,
  beamSpritePath,
  beamSoundPath,
  packArtPath,
  missileFlightSheetPath,
  flightSwapSheetPath,
  bitFlightSheetPath,
  roamSheetPaths,
  roamSheetsOwnFlight,
  roamGrounded,
  ROAM_FLY_SENTINEL,
  roamWalkPoseId,
  behaviorStateSheetPath,
  flightTrailSheetPath,
  muzzleFlashSheetPath,
  actorSpritePath,
  actorStateSpritePath,
  actorHeadSpritePath,
  actorHeadFireSpritePath,
  actorMapPackSprites,
  actorMapPackSounds,
  WFWS_BUILDER_MODULE,
  holdAsFor,
  activeFlightSwaps,
  activeSwapTrails,
  wfwsRoleFlags,
  customSoundPath,
  meleeSoundPath,
} from './luaGen/paths';
import {
  digSpriteRow,
  emitEmitterBlock,
  burstGlowExpr,
  burstParamRows,
  emitExplosionEffectLines,
  buildImpactClustersLines,
  emitContactAuraLines,
  roleTrailRows,
  homingWindowRow,
  roleArtRows,
  flightSwapRows,
  digArtOverrideRows,
} from './luaGen/effects';
import {
  armageddonActive,
  resolveArmageddonBeamTarget,
  armageddonBeamFlags,
  emitArmageddonInstallBlock,
} from './luaGen/armageddon';
import { planeCrashUsesFxBurst, planeCrashUsesTaze, emitAirstrikeInstallBlock } from './luaGen/airstrike';
import {
  actorFiringBeamFlags,
  buildMineRows,
  emitOnMineSpawnedHelper,
  emitActorBaseConfigTable,
  emitActorBaseHooks,
} from './luaGen/actor';

export {
  sanitizeModFolder,
  type ParsedCustomLua,
  parseCustomLua,
  hookBodyOf,
  reindentCode,
  declaredNames,
  sanitizeWepFileName,
  wepBundlePath,
  safeBundlePath,
  effectiveSlot,
} from './luaGen/helpers';
export {
  holdSheetPath,
  flashSheetPath,
  bufferSheetPath,
  extraHandSheetPath,
  silentHoldSheetPath,
  type WormSpriteBundleEntry,
  wormSpriteEntries,
  aimClampOf,
  holdNeedsAimLayer,
  swingOn,
  terrainStampPath,
  PACK_ART_SLOTS,
  packArtSlotApplies,
  airstrikePlaneSheetPath,
  airstrikePartSheetPath,
  airstrikeStrafeSheetPath,
  airstrikeCasingSheetPath,
  airstrikeSoundPath,
  beamSpritePath,
  beamSoundPath,
  packArtPath,
  missileFlightSheetPath,
  flightSwapSheetPath,
  missileSwapSheetPath,
  bitFlightSheetPath,
  roamSheetPath,
  roamSheetPaths,
  roamSheetsOwnFlight,
  roamGrounded,
  ROAM_FLY_SENTINEL,
  roamWalkPoseId,
  behaviorStateSheetPath,
  flightTrailSheetPath,
  muzzleFlashSheetPath,
  actorSpritePath,
  actorStateSpritePath,
  actorHeadSpritePath,
  actorHeadFireSpritePath,
  actorSoundWavPath,
  actorMaskPath,
  WFWS_BUILDER_MODULE,
  holdAsFor,
  activeFlightSwaps,
  activeSwapTrails,
  wfwsRoleFlags,
  customSoundPath,
  meleeSoundPath,
} from './luaGen/paths';
export { flightTrailRows, digArtOverrideRows } from './luaGen/effects';
export { armageddonActive, armageddonBundleLaunches } from './luaGen/armageddon';
export {
  type WeaponManifestPart,
  availableRequiresForCheck,
  autoDependenciesForProject,
  weaponManifestPart,
  actorMapManifestPart,
  packIconBundlePath,
  generatePackToml,
  singleWeaponPack,
  generateModToml,
} from './luaGen/manifest';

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
  // `packExporter.ts` always writes `hold.png` and `holds.install`/`sb.hold`
  // always reference it whenever `usesHold` is true, so `sprites` must always
  // claim `holdSheetPath(project)` (even on pass-1 fallback holds).
  if (usesHold) {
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
      const { target: targetWeapon, inlineSoundPath } = resolveArmageddonBeamTarget(project, slot, siblings);
      if (!targetWeapon) continue;
      if (inlineSoundPath) {
        if (!packSounds.includes(luaQuote(inlineSoundPath))) packSounds.push(luaQuote(inlineSoundPath));
        continue;
      }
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
