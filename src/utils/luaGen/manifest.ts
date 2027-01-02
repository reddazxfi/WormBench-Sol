import { ActorStateKey, PackProject, WeaponProject } from '../../types/weapon';
import { getStockPanelPosition } from '../../data/stockWeapons';
import { fireSequenceMissileActive, supportsFireSequence } from '../../data/fireSequence';
import { STAMP_FRAMES, supportsTerrainStamp } from '../../data/terrainStamp';
import { supportsMineLaunch } from '../../data/mineLaunch';
import {
  ACTOR_MAP_TEAMS,
  actorBaseActive,
  actorMapDefaultHealth,
  actorMapKindId,
  actorMapPlacementActive,
  mergeActorBaseConfig,
  mergeActorHeadConfig,
  mergeActorMapConfig,
  supportsActorBase,
} from '../../data/actorBase';
import { mergeContactAuraConfig, supportsContactAura } from '../../data/contactAura';
import { supportsOwnerRide } from '../../data/ownerRide';
import { supportsDigLand } from '../../data/digLand';
import { mergeCollisionEffectConfig, supportsCollisionEffect } from '../../data/collisionEffects';
import { airstrikeActive, mergeAirstrikeConfig, takeoverMissileActive } from '../../data/airstrike';
import { beamActive, beamUsesElectricTaze, beamUsesImpactBurst } from '../../data/beam';
import { SDK_MODULE_EXPORTS, SDK_MODULE_PREFIXES } from '../../data/sdkModules';
import { activeFlightTrails } from '../../data/flightTrail';
import {
  mergeMuzzleFlashConfig,
  muzzleFlashActive,
  muzzleFlashUsesCustomSheet,
  muzzleFlashUsesEffectsSdk,
} from '../../data/muzzleFlash';
import { maskLuaCode } from '../luaText';
import {
  bitBuilderMode,
  primaryBuilderOn,
  resolveBehaviorStates,
  usesWfwsBuilder,
} from '../../data/spriteBuilder';
import {
  sanitizeModFolder,
  luaQuote,
  hookBodyOf,
  safeBundlePath,
  effectiveSlot,
} from './helpers';
import {
  holdSheetPath,
  flashSheetPath,
  bufferSheetPath,
  wormSpriteEntries,
  holdNeedsAimLayer,
  terrainStampPath,
  PACK_ART_SLOTS,
  airstrikePlaneSheetPath,
  airstrikePartSheetPath,
  airstrikeStrafeSheetPath,
  airstrikeCasingSheetPath,
  packArtPath,
  missileFlightSheetPath,
  flightSwapSheetPath,
  bitFlightSheetPath,
  roamSheetPaths,
  roamSheetsOwnFlight,
  behaviorStateSheetPath,
  flightTrailSheetPath,
  muzzleFlashSheetPath,
  actorSpritePath,
  actorStateSpritePath,
  actorHeadSpritePath,
  actorHeadFireSpritePath,
  activeFlightSwaps,
  activeSwapTrails,
  wfwsRoleFlags,
} from './paths';
import { armageddonActive, armageddonBundleLaunches, armageddonBeamFlags } from './armageddon';
import { planeCrashUsesFxBurst, planeCrashUsesTaze } from './airstrike';
import { actorFiringBundleLaunches, actorFiringBeamFlags } from './actor';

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
