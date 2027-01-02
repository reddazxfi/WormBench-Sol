// The bundle emitter: what one weapon contributes, and what a whole pack is.
//
// Nothing here imports Vite's `?raw` data, so the emitter can be exercised from a
// plain script (`tools/check_pack_roundtrip.ts`). The two library bundles an
// export ships are passed in as text (`PackLibraries`); `modExporter.ts` is the
// app-side wrapper that supplies the versions from `spec/` and the `fetch` an
// export needs for the effects SDK's sheets.
import { PackProject, WeaponProject } from '../types/weapon';
import { measureSpriteFeetPlatform } from '../stage/render/actorSpriteAnchor';
import {
  actorHeadFireSpritePath,
  actorHeadSpritePath,
  actorMaskPath,
  actorSoundWavPath,
  actorSpritePath,
  actorStateSpritePath,
  airstrikeCasingSheetPath,
  airstrikePartSheetPath,
  airstrikePlaneSheetPath,
  airstrikeSoundPath,
  airstrikeStrafeSheetPath,
  beamSoundPath,
  beamSpritePath,
  roamSheetPath,
  roamSheetsOwnFlight,
  generateLuaCode,
  generateActorMapEntry,
  generatePackToml,
  singleWeaponPack,
  availableRequiresForCheck,
  bitFlightSheetPath,
  behaviorStateSheetPath,
  customSoundPath,
  meleeSoundPath,
  bufferSheetPath,
  extraHandSheetPath,
  flashSheetPath,
  holdNeedsAimLayer,
  holdSheetPath,
  missileFlightSheetPath,
  flightSwapSheetPath,
  activeFlightSwaps,
  activeSwapTrails,
  muzzleFlashSheetPath,
  flightTrailSheetPath,
  packArtPath,
  packIconBundlePath,
  silentHoldSheetPath,
  wfwsRoleFlags,
  PACK_ART_SLOTS,
  safeBundlePath,
  sanitizeModFolder,
  terrainStampPath,
  wepBundlePath,
  wormSpriteEntries,
} from './luaGenerator';

export { safeBundlePath };
import { supportsTerrainStamp } from '../data/terrainStamp';
import { activeFlightTrails } from '../data/flightTrail';
import { muzzleFlashUsesCustomSheet } from '../data/muzzleFlash';
import { meleeStrikes } from '../data/melee';
import { airstrikeActive, mergeAirstrikeConfig } from '../data/airstrike';
import {
  actorBaseActive,
  actorMapKindId,
  actorMapPlacementActive,
  classifyActorFiringSlot,
  mergeActorBaseConfig,
  mergeActorHeadConfig,
} from '../data/actorBase';
import { beamActive, mergeBeamConfig } from '../data/beam';
import {
  bitBuilderMode,
  primaryBuilderOn,
  resolveBehaviorStates,
} from '../data/spriteBuilder';
import {
  applySheetAliases,
  collapseSpriteSections,
  compactSpriteLists,
  dedupeSheets,
} from './sheetDedupe';
import { checkLua } from './luaCheck';
import { patchCanisterWep } from './canisterWep';
import { t as __t } from '../i18n';
import { classifyArmageddonSlot } from '../data/armageddon';
import { ID_MAX, isUnderNamespace } from './weaponId';
import {
  createDefaultHoldSheet,
  createDefaultMissileSheet,
  createDefaultTrailSheet,
  createSilentSheet,
} from './defaultArt';

/** Bytes or text the ZIP can take. */
export type BundleFileContent = string | Uint8Array | File | Blob;

/**
 * One weapon's contribution to a bundle: its Lua module, the files written as
 * they are (the `.wep`, the icon, the WAVs), and the sheets that go through
 * `dedupeSheets`. Paths are bundle-relative **without** the bundle folder: the
 * emitter prefixes it, so a weapon's paths do not have to know where the bundle
 * sits.
 */
export interface WeaponBundlePart {
  lua: string;
  plain: { path: string; source: BundleFileContent }[];
  sheets: { path: string; source: File | Blob }[];
  resolvedProject?: WeaponProject;
}

/**
 * What one weapon puts in a bundle. Every path is derived from the weapon's own
 * id (`sanitizeModFolder` takes the segment after the last dot), so two weapons in
 * one pack never collide and neither needs to know the pack's folder.
 */
export async function weaponBundlePart(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
): Promise<WeaponBundlePart> {
  const modFolder = sanitizeModFolder(project.id);
  const plain: WeaponBundlePart['plain'] = [];
  const sheets: WeaponBundlePart['sheets'] = [];
  const addSheet = (path: string, source: File | Blob | null | undefined) => {
    if (source) sheets.push({ path, source });
  };

  // The original Project X record, when the weapon is declared with `wep`
  // instead of `copy_from`. The engine reads it relative to the bundle root.
  const wepPath = wepBundlePath(project);
  if (project.canister && (!wepPath || !project.wepFile)) {
    throw new Error(
      'A Gas Canister needs its original .wep file: its four-word style has no Lua record keys to rebuild it from.',
    );
  }
  if (wepPath && project.wepFile) {
    // A canister keeps its own four-word style, and the engine has no record
    // key for those words. Patch the original file instead of emitting named
    // missile overrides that would land in the launcher bytes it ignores.
    const source = project.canister
      ? patchCanisterWep(await project.wepFile.arrayBuffer(), project.canister)
      : project.wepFile;
    plain.push({ path: wepPath, source });
  }

  // Custom Icon
  if (project.customIconFile) {
    plain.push({ path: `sprites/${modFolder}/icon.png`, source: project.customIconFile });
  }

  // Hold Art Sheet. The generated Lua always declares hold.sheet, so an
  // enabled hold without an upload ships the default Bazooka/Grenade art
  // instead of a path to a missing file (which fails at load).
  if (project.hold && project.hold.enabled) {
    const holdBlob = project.hold.sheetFile
      ? project.hold.sheetFile
      : await createDefaultHoldSheet(project, project.hold.frames);
    addSheet(holdSheetPath(project), holdBlob);
    // The optional firing-state sprite. Only declared in the Lua when a file
    // exists, so nothing dangles when it is off.
    if (project.hold.flashFile) {
      addSheet(flashSheetPath(project), project.hold.flashFile);
    }
    if (project.hold.bufferFile) {
      addSheet(bufferSheetPath(project), project.hold.bufferFile);
    }
    // The second hand's own art. Without an upload the layer draws the first
    // hand's sheet, so there is nothing to write.
    const hand2 = extraHandSheetPath(project);
    if (hand2 && project.hold.extraHand?.file) {
      addSheet(hand2, project.hold.extraHand.file);
    }
    // The aiming manager's mute: a 1x1 transparent sheet the claim loads as
    // `hold.sheets[1]`, which the quad layer switches to while it draws the aim
    // poses itself. The generated Lua names it, so it always has to exist.
    if (holdNeedsAimLayer(project)) {
      addSheet(silentHoldSheetPath(project), await createSilentSheet());
    }
  }

  // Direct worm pose sheets (`worm_sprites = { weaponlnk = ... }`)
  const seenWormPaths = new Set<string>();
  for (const entry of wormSpriteEntries(project)) {
    if (seenWormPaths.has(entry.path) || !entry.asset.file) continue;
    seenWormPaths.add(entry.path);
    addSheet(entry.path, entry.asset.file);
  }

  // Missile/Projectile Sprite Sheet (custom mode always declares the sheet).
  if (primaryBuilderOn(project)) {
    const missileBlob = project.missileSprite.sheetFile
      ? project.missileSprite.sheetFile
      : await createDefaultMissileSheet(
          project,
          project.missileSprite.anim || 'rotation',
          project.missileSprite.frames
        );
    addSheet(missileFlightSheetPath(project), missileBlob);
  }

  // WFWS builder roles. A builder row without an upload ships the same default
  // art as the primary, so a declared path never points at a missing file.
  if (primaryBuilderOn(project)) {
    // Every window's swapped sheet: a swap that never had art uploaded ships
    // the same default strip as the primary, so the declared path always exists.
    for (const entry of activeFlightSwaps(project)) {
      const swapBlob = entry.swap.sheetFile
        ? entry.swap.sheetFile
        : await createDefaultMissileSheet(
            project,
            entry.swap.anim || 'rotation',
            entry.swap.frames,
          );
      addSheet(flightSwapSheetPath(project, entry.role), swapBlob);
    }
    if (bitBuilderMode(project) === 'builder') {
      const bitBlob = project.bitFlight.sheetFile
        ? project.bitFlight.sheetFile
        : await createDefaultMissileSheet(
            project,
            project.bitFlight.anim || 'rotation',
            project.bitFlight.frames
          );
      addSheet(bitFlightSheetPath(project), bitBlob);
    }
    // Timed homing art (the builder's `homing` / `bits.homing` sheets).
    const flags = wfwsRoleFlags(project);
    for (const [owned, key] of [
      [flags.homing, 'homing'] as const,
      [flags.bitHoming, 'homing_bit'] as const,
      [flags.roam, 'roam'] as const,
    ]) {
      if (!owned) continue;
      const role = project.behaviorArt?.[key];
      const blob = role?.sheetFile
        ? role.sheetFile
        : await createDefaultMissileSheet(project, role?.anim || 'rotation', role?.frames ?? 1);
      addSheet(behaviorStateSheetPath(project, key), blob);
    }
    for (const state of resolveBehaviorStates(project)) {
      if (state.art.mode !== 'builder') continue;
      const stateBlob = state.art.sheetFile
        ? state.art.sheetFile
        : await createDefaultMissileSheet(
            project,
            state.art.anim || 'rotation',
            state.art.frames
          );
      addSheet(behaviorStateSheetPath(project, state.def.key), stateBlob);
    }
    // Custom brush trails. No upload means the soft default puff, so every
    // declared trail path has bytes in the ZIP even before art is chosen.
    for (const entry of [...activeFlightTrails(project), ...activeSwapTrails(project)]) {
      const blob = entry.trail.sheetFile ?? (await createDefaultTrailSheet());
      addSheet(flightTrailSheetPath(project, entry.role), blob);
    }
  }

  // Custom muzzle flash particle sheet (or default 16x16 puff). Independent of
  // missile sprite builder so guns, beams, and melee weapons can use custom PNGs.
  if (muzzleFlashUsesCustomSheet(project)) {
    const blob = project.muzzleFlash?.sheetFile ?? (await createDefaultTrailSheet());
    addSheet(muzzleFlashSheetPath(project), blob);
  }

  // Actor Base display sprite and optional bare mask PNG.
  let luaProject = project;
  if (actorBaseActive(project)) {
    const ab = mergeActorBaseConfig(project.actorBase);
    let nextAb = ab;
    let abChanged = false;
    if (ab.spriteMode === 'custom') {
      const blob =
        ab.spriteFile ??
        (await createDefaultMissileSheet(project, 'none', ab.spriteFrames));
      addSheet(actorSpritePath(project), blob);
      if (ab.origin === 'bottom' && ab.spriteFeetY === undefined) {
        const feet = await measureSpriteFeetPlatform(blob, ab.spriteFrames);
        if (feet) {
          nextAb = { ...nextAb, spriteFeetY: feet.feetY, spriteCellH: feet.cellH };
          abChanged = true;
        }
      }
    }
    if (ab.bodyShape === 'mask_png' && ab.maskFile) {
      plain.push({ path: actorMaskPath(project), source: ab.maskFile });
    }
    if (ab.art?.states) {
      let nextStates = ab.art.states;
      let statesChanged = false;
      for (const [k, st] of Object.entries(ab.art.states)) {
        if (st?.file) {
          const key = k as import('../types/weapon').ActorStateKey;
          addSheet(actorStateSpritePath(project, key), st.file);
          if (ab.origin === 'bottom' && st.feetY === undefined) {
            const feet = await measureSpriteFeetPlatform(st.file, st.frames ?? 1);
            if (feet) {
              if (!statesChanged) {
                nextStates = { ...ab.art.states };
                statesChanged = true;
              }
              nextStates[key] = { ...st, feetY: feet.feetY, cellH: feet.cellH };
            }
          }
        }
      }
      if (statesChanged) {
        nextAb = { ...nextAb, art: { ...ab.art, states: nextStates } };
        abChanged = true;
      }
    }
    if (ab.head?.enabled) {
      const h = mergeActorHeadConfig(ab.head);
      if (h.spriteMode === 'custom') {
        const blob =
          h.spriteFile ??
          (await createDefaultMissileSheet(project, 'none', h.frames));
        addSheet(actorHeadSpritePath(project), blob);
      }
      if (h.fireSpriteFile) {
        addSheet(actorHeadFireSpritePath(project), h.fireSpriteFile);
      }
    }
    if (abChanged) {
      luaProject = { ...project, actorBase: nextAb };
    }
  }

  // A roaming animal's two flying sheets (`sheep_sprites`). The engine installs
  // exactly two, so nothing is written unless both are uploaded. A builder
  // sheet owns the flying state instead, and then neither is referenced.
  if (roamSheetsOwnFlight(project)) {
    const roam = [
      ['flight1', project.roamSheets?.flight1?.file],
      ['flight2', project.roamSheets?.flight2?.file],
    ] as const;
    for (const [which, file] of roam) {
      if (file) addSheet(roamSheetPath(project, which), file);
    }
  }

  // Uploaded record art (trails, cluster bit sheets). The Lua and mod.toml
  // point at this exact path, so the file is always written when it is declared.
  for (const slot of PACK_ART_SLOTS) {
    const asset = project.packArt?.[slot];
    const path = packArtPath(project, slot);
    if (asset?.file && path) {
      addSheet(path, asset.file);
    }
  }

  // The terrain stamp's baked 32-frame strip. `terrainStampPath` returns null
  // unless the card is on with a sheet, so the declaration and the file are
  // written from the same test and a declared path always exists.
  const stampPath = supportsTerrainStamp(project) ? terrainStampPath(project) : null;
  if (stampPath && project.terrainStamp?.sheet?.file) {
    addSheet(stampPath, project.terrainStamp.sheet.file);
  }

  // Custom WAVs the claim plays by path. The Lua's `sounds` list and the file
  // written here are one contract: a declared path must exist at load.
  for (const role of ['launch', 'explosion', 'interval', 'shot'] as const) {
    const path = customSoundPath(project, role);
    const asset =
      role === 'launch'
        ? project.customSounds?.launch
        : role === 'explosion'
          ? project.customSounds?.explosion
          : role === 'interval'
            ? project.customSounds?.interval
            : project.customSounds?.shot;
    if (path && asset?.file) {
      plain.push({ path, source: asset.file });
    }
  }

  // The melee strike's own WAVs, played by the swing (`hit_wav` / `miss_wav`).
  for (const role of ['hit', 'miss'] as const) {
    const path = meleeSoundPath(project, role);
    const sound = role === 'hit' ? project.melee?.hitSound?.file : project.melee?.missSound?.file;
    if (path && sound?.file) {
      plain.push({ path, source: sound.file });
    }
  }
  // A combo strike that names its own sample: one file per strike, sorted by frame
  // so paths match `meleeStrikes` order in `luaGenerator.ts`.
  if (project.melee?.enabled) {
    const sortedStrikes = meleeStrikes(project.melee);
    if (sortedStrikes.length > 1) {
      for (const [index, strike] of sortedStrikes.entries()) {
        const path = meleeSoundPath(project, 'hit', index);
        if (path && strike.sound?.file?.file) plain.push({ path, source: strike.sound.file.file });
      }
    }
  }

  // Airstrike takeover custom sheets and WAVs.
  if (airstrikeActive(project)) {
    const air = mergeAirstrikeConfig(project.airstrike);
    const planePath = airstrikePlaneSheetPath(project);
    if (planePath && air.plane.sheet?.file) addSheet(planePath, air.plane.sheet.file);
    air.plane.parts.forEach((part, idx) => {
      const partPath = airstrikePartSheetPath(project, part, idx);
      if (partPath && part.sheet?.file) addSheet(partPath, part.sheet.file);
    });
    const strafePath = airstrikeStrafeSheetPath(project);
    if (strafePath && air.strafe.artSheet?.file) addSheet(strafePath, air.strafe.artSheet.file);
    const casingPath = airstrikeCasingSheetPath(project);
    if (casingPath && air.strafe.casingSheet?.file) {
      addSheet(casingPath, air.strafe.casingSheet.file);
    }
    for (const role of ['enter', 'loop', 'exit', 'release', 'boom'] as const) {
      const wavPath = airstrikeSoundPath(project, role);
      const spec =
        role === 'enter'
          ? air.plane.soundEnter
          : role === 'loop'
            ? air.plane.soundLoop
            : role === 'exit'
              ? air.plane.soundExit
              : role === 'boom'
                ? air.plane.boomSound
                : air.release.sound;
      if (wavPath && spec?.file?.file) plain.push({ path: wavPath, source: spec.file.file });
    }
  }

  // Beam weapon uploaded WAVs (`beam_charge.wav`, `beam_launch.wav`, `beam_impact.wav`).
  if (beamActive(project)) {
    const beam = mergeBeamConfig(project.beam);
    for (const role of ['charge', 'launch', 'impact'] as const) {
      const wavPath = beamSoundPath(project, role);
      const spec =
        role === 'charge'
          ? beam.chargeSound
          : role === 'impact'
            ? beam.impactSound
            : beam.launchSound;
      if (wavPath && spec?.file?.file) plain.push({ path: wavPath, source: spec.file.file });
    }
  }

  // Actor Base & Actor Firing uploaded WAVs.
  if (actorBaseActive(project)) {
    const ab = mergeActorBaseConfig(project.actorBase);
    const filesMap = ab.sounds?.files;
    if (filesMap) {
      const roleVal = {
        enemy_detect: ab.sounds?.enemyDetect,
        detect: ab.sounds?.detect,
        chase: ab.sounds?.chase,
        walk: ab.sounds?.walk,
        jump: ab.sounds?.jump,
        hurt: ab.sounds?.hurt,
        die: ab.sounds?.die,
        charge: ab.firing?.chargeSound,
        fire: ab.firing?.fireSound,
        empty: ab.firing?.emptySound,
      } as const;
      for (const role of Object.keys(roleVal) as (keyof typeof roleVal)[]) {
        const asset = filesMap[role];
        const configured = roleVal[role];
        if (!asset?.file || typeof configured !== 'string' || !configured.trim()) continue;
        const safe = safeBundlePath(configured.trim() || actorSoundWavPath(project, role));
        if (safe && !plain.some((p) => p.path === safe)) {
          plain.push({ path: safe, source: asset.file });
        }
      }
    }
  }

  // Inline Armageddon sky-beam WAVs (e.g. BeamGeddon without sibling donor weapons).
  if (project.armageddon?.enabled) {
    for (const slot of project.armageddon.payloads ?? []) {
      const ib = slot.inlineBeam;
      if (!ib?.soundPath || !ib.soundFile) continue;
      const safe = safeBundlePath(ib.soundPath);
      if (safe && !plain.some((p) => p.path === safe)) {
        plain.push({ path: safe, source: ib.soundFile });
      }
    }
  }

  // WAVs a carried block plays by path (M6). The four roles above are the
  // editor's own; a bundle's sample that is neither is written where its code
  // names it, because the claim's `sounds` list and this file are one contract.
  for (const carriedSound of project.carriedLua?.art?.soundFiles ?? []) {
    const safe = safeBundlePath(carriedSound.path);
    if (safe && carriedSound.file) plain.push({ path: safe, source: carriedSound.file });
  }

  // Any other custom sprite assets
  for (const cs of Object.values(project.customSprites ?? {})) {
    // `customSprites` is free-form data, so its path is the one place a `..`
    // could reach a ZIP entry. Normalise it, and skip an entry that had nothing
    // usable left rather than writing a file nothing can name.
    const safe = safeBundlePath(cs.path);
    if (cs.file && safe) addSheet(safe, cs.file);
  }

  return {
    lua: generateLuaCode(luaProject, { bundleWeapons }),
    plain,
    sheets,
    resolvedProject: luaProject,
  };
}

/** Text stays text; a `File`/`Blob` is read once. */
async function fileBytes(content: BundleFileContent): Promise<string | Uint8Array> {
  if (typeof content === 'string' || content instanceof Uint8Array) return content;
  return new Uint8Array(await content.arrayBuffer());
}


/** Optional wfws library bundle, supplied by fixture tools only. */
export interface WfwsLibraries {
  modToml: string;
  spriteBuilderLua: string;
  swingLua?: string;
  airstrikeLua?: string;
  armageddonLua?: string;
  actorFiringLua?: string;
  firingLua?: string;
  trailLua?: string;
  sheets?: { path: string; url: string }[];
}

/** Optional inputs for fixture round trips. The app passes `{}`. */
export interface PackLibraries {
  wfws?: WfwsLibraries;
}

/**
 * Every file a bundle is made of, keyed by the path inside the ZIP.
 *
 * **This is the one emitter.** A single-weapon export is `emitPackFiles` of a pack
 * of one (`singleWeaponPack`), so the pack path cannot drift from what an export
 * writes: the manifest is the same function either way, and
 * `tools/check_pack_roundtrip.ts` compares them file for file.
 *
 * The libraries are optional arguments rather than imports so this module stays
 * free of Vite's `?raw`. The app passes `{}`, so a normal export writes no
 * `wf-lib/`; fixture tools may pass a library when testing a legacy round trip.
 *
 * The order is the layout the engine expects: the bundle folder, one module per
 * component under `weapons/` and the shared `mod.toml`, then any library bundle
 * the caller supplied. **No `profiles/` file is written.** A bundle's profile
 * only adds a separate selection of its own to the mod loader's Bundled profiles
 * list; it never places the weapons in the player's profile, and the author's own
 * test profile already lists them.
 */
export async function emitPackFiles(
  pack: PackProject,
  libraries: PackLibraries,
  fetchBytes: (url: string) => Promise<Uint8Array | null> = async () => null,
): Promise<Map<string, string | Uint8Array>> {
  const packFolder = sanitizeModFolder(pack.id);
  const files = new Map<string, string | Uint8Array>();
  const put = async (path: string, content: BundleFileContent) => {
    const safe = safeBundlePath(path);
    if (!safe) return;
    files.set(safe, await fileBytes(content));
  };

  // A pack of more than one weapon names each weapon's `weps/` folder: one
  // bundle has one `weps/`, and two records both called `weapon.wep` would
  // collapse to a single file. Everything else is already per weapon, because the
  // art paths carry the weapon's own slug (`sprites/<slug>/`), so a pack of one
  // is written exactly as it was before packs existed.
  const weapons =
    pack.weapons.length > 1
      ? pack.weapons.map((project) => ({ ...project, packSlug: sanitizeModFolder(project.id) }))
      : pack.weapons;
  const emitted: PackProject = { ...pack, weapons };

  const parts: WeaponBundlePart[] = [];
  for (const project of emitted.weapons) {
    parts.push(await weaponBundlePart(project, emitted.weapons));
  }

  const resolvedEmitted: PackProject = {
    ...emitted,
    weapons: parts.map((part, i) => part.resolvedProject ?? emitted.weapons[i]),
  };
  const modToml = generatePackToml(emitted);
  const mapEntry = generateActorMapEntry(resolvedEmitted);

  // One file per picture, over the **whole pack**: four weapons left on the
  // fallback art are one sheet, not four, and the bytes have to match before the
  // alias may rewrite a path. `modToml` is the combined manifest, so the frame
  // count a declaration asks for is the one compared.
  const sheets = parts.flatMap((part) => part.sheets);
  const loaded = await Promise.all(
    sheets.map(async (sheet) => ({
      path: sheet.path,
      bytes: new Uint8Array(await sheet.source.arrayBuffer()),
    })),
  );
  const pinnedPaths = new Set<string>();
  const carriedLibFiles = new Map<string, string>();
  const folderPrefixRe = /(["'])(sprites\/[^"']+\/)\1/g;
  for (let index = 0; index < emitted.weapons.length; index += 1) {
    const project = emitted.weapons[index];
    for (const mod of project.carriedLua?.modules ?? []) {
      if (mod.disabled) continue;
      for (const assetPath of mod.assetPaths ?? []) pinnedPaths.add(assetPath);
      const safe = safeBundlePath(mod.path);
      if (safe && !carriedLibFiles.has(safe)) carriedLibFiles.set(safe, mod.text);
    }
    const carriedSprites = project.carriedLua?.art?.sprites ?? [];
    if (carriedSprites.length > 0) {
      const luaText = parts[index].lua;
      const folderPrefixes = new Set<string>();
      folderPrefixRe.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = folderPrefixRe.exec(luaText)) !== null) {
        folderPrefixes.add(match[2]);
      }
      if (folderPrefixes.size > 0) {
        for (const spritePath of carriedSprites) {
          for (const prefix of folderPrefixes) {
            if (spritePath.startsWith(prefix)) {
              pinnedPaths.add(spritePath);
              break;
            }
          }
        }
      }
    }
  }
  const deduped = dedupeSheets(loaded, modToml, pinnedPaths.size > 0 ? pinnedPaths : undefined);
  const alias = deduped.alias;
  const withAliases = (lua: string) =>
    alias.size > 0 ? compactSpriteLists(applySheetAliases(lua, alias)) : lua;

  // The bundle's own icon, one per bundle: `mod_icon` names a single file, so it
  // lives in the bundle's folder rather than in any weapon's. Written before the
  // manifest is validated, so a declared `mod_icon` always has its file.
  const bundleIconPath = packIconBundlePath(pack);
  if (pack.iconFile && bundleIconPath) {
    await put(`${packFolder}/${bundleIconPath}`, pack.iconFile);
  }

  for (const part of parts) {
    for (const entry of part.plain) await put(`${packFolder}/${entry.path}`, entry.source);
  }
  for (const file of deduped.files) await put(`${packFolder}/${file.path}`, file.bytes);

  await put(
    `${packFolder}/mod.toml`,
    collapseSpriteSections(alias.size > 0 ? applySheetAliases(modToml, alias) : modToml),
  );
  for (const [modPath, modText] of carriedLibFiles) {
    await put(`${packFolder}/${modPath}`, modText);
  }
  for (let index = 0; index < emitted.weapons.length; index += 1) {
    const project = emitted.weapons[index];
    await put(
      `${packFolder}/weapons/${sanitizeModFolder(project.id)}.lua`,
      withAliases(parts[index].lua),
    );
  }
  if (mapEntry) {
    await put(`${packFolder}/${mapEntry.entryPath}`, withAliases(mapEntry.entryLua));
    for (const mod of mapEntry.modules) {
      await put(`${packFolder}/${mod.path}`, withAliases(mod.lua));
    }
  }

  // Optional library emission for fixture tools. The app passes `{}`, so normal
  // exports never write `wf-lib/` and cannot overwrite an installed SDK. The
  // bundle's `mod.toml` still declares its dependencies (`wfws.sdk`, `wf.sdk`).
  const wfws = libraries.wfws;
  if (wfws) {
    await put('wf-lib/wfws_sdk/mod.toml', wfws.modToml);
    await put('wf-lib/wfws_sdk/lib/wfws_sprite_builder.lua', wfws.spriteBuilderLua);
    if (wfws.swingLua) {
      await put('wf-lib/wfws_sdk/lib/wfws_swing.lua', wfws.swingLua);
    }
    if (wfws.airstrikeLua) {
      await put('wf-lib/wfws_sdk/lib/wfws_airstrike.lua', wfws.airstrikeLua);
    }
    if (wfws.armageddonLua) {
      await put('wf-lib/wfws_sdk/lib/wfws_armageddon.lua', wfws.armageddonLua);
    }
    if (wfws.actorFiringLua) {
      await put('wf-lib/wfws_sdk/lib/wfws_actor_firing.lua', wfws.actorFiringLua);
    }
    if (wfws.firingLua) {
      await put('wf-lib/wfws_sdk/lib/wfws_firing.lua', wfws.firingLua);
    }
    if (wfws.trailLua) {
      await put('wf-lib/wfws_sdk/lib/wfws_trail.lua', wfws.trailLua);
    }
    if (wfws.sheets) {
      for (const sheet of wfws.sheets) {
        const bytes = await fetchBytes(sheet.url);
        if (bytes) await put(sheet.path, bytes);
      }
    }
  }

  // Last: the invariants that decide whether the bundle loads, so a broken pack
  // is refused here with the path named rather than in the loader.
  validateBundle(files, emitted, String(files.get(`${packFolder}/mod.toml`) ?? modToml), packFolder);
  return files;
}

/**
 * The invariants that decide whether the bundle loads at all, checked before a
 * byte leaves the editor (`P3` of `reqs/pack_export_plan.md`). The engine refuses
 * the **whole** bundle for one bad component, so a named error here is the
 * difference between "this export is broken" and "one of these N weapons broke it,
 * and it is this one".
 *
 * Two halves:
 *
 *  - **Structure**: ids unique and namespaced under the bundle's own id (which is
 *    what keeps them off an installed bundle: that bundle's id is unique, so its
 *    namespace is taken), every `entry` a file in the bundle, every declared
 *    `[sprites."…"]` a file too, and
 *    no path declared twice (a repeated table is not a merge, it is a TOML error,
 *    and the engine then loses the declaration and `wa.on.draw` fails).
 *  - **Code**: every weapon's generated Lua through `checkLua`. Only `error`
 *    findings refuse the export, because only those mean the file raises at load:
 *    `lockstep-rng` (the sandbox nils `math.random`), `undeclared-require`,
 *    `module-wa`, `lua-ast`, `lua-nul`, `lua-size`. A warning or an advisory is
 *    the author's call and stays a toast, the way it always was.
 */
export function validateBundle(
  files: Map<string, string | Uint8Array>,
  pack: PackProject,
  modToml: string,
  folder: string,
): void {
  const problems: string[] = [];
  const present = (path: string) => files.has(`${folder}/${safeBundlePath(path) ?? path}`);
  const seen = new Set<string>();
  const seenFolders = new Map<string, string>();
  const placeable = pack.weapons.filter(actorMapPlacementActive);
  if (placeable.length > 0) {
    const featureId = `${pack.id}.map`;
    if (placeable.some((project) => project.id === featureId)) {
      problems.push(__t('`{id}` is used by both a weapon and the map feature', { id: featureId }));
    }
    seen.add(featureId);
    if (!isUnderNamespace(featureId, pack.id)) {
      problems.push(
        __t("{id} isn't under the bundle id ({bundle}), so an installed bundle could already claim it", {
          id: featureId,
          bundle: pack.id,
        }),
      );
    }
    const kindSeen = new Set<string>();
    for (const project of placeable) {
      const kind = actorMapKindId(project);
      if (!isUnderNamespace(kind, pack.id)) {
        problems.push(
          __t("{id} isn't under the bundle id ({bundle}), so another installed bundle could claim the map kind", {
            id: kind,
            bundle: pack.id,
          }),
        );
      }
      if (kindSeen.has(kind)) {
        problems.push(__t('map kind {id} is declared twice', { id: kind }));
      }
      kindSeen.add(kind);
      if (!new RegExp(`\\[\\[components\\.map_objects\\]\\][\\s\\S]*?\\bid = "${kind.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(modToml)) {
        problems.push(__t('map kind {id} is missing from mod.toml', { id: kind }));
      }
    }
  } else if (modToml.includes('[[components.map_objects]]')) {
    problems.push(__t('map objects are declared without an enabled actor map placement'));
  }
  if (pack.id.length > ID_MAX) {
    problems.push(__t('{id} exceeds {max} characters', { id: pack.id, max: ID_MAX }));
  }
  for (const project of pack.weapons) {
    if (seen.has(project.id)) problems.push(__t('{id} is declared twice', { id: project.id }));
    seen.add(project.id);
    if (project.id.length > ID_MAX && project.id !== pack.id) {
      problems.push(__t('{id} exceeds {max} characters', { id: project.id, max: ID_MAX }));
    }
    const weaponDir = sanitizeModFolder(project.id).toLowerCase();
    const existingOwner = seenFolders.get(weaponDir);
    if (existingOwner && existingOwner !== project.id) {
      problems.push(
        __t('`{id}` shares output folder `{folder}` with {owner}', {
            id: project.id,
            folder: weaponDir,
            owner: existingOwner,
          }),
      );
    } else {
      seenFolders.set(weaponDir, project.id);
    }
    // The bundle id is the namespace: an id under it cannot collide with an
    // installed bundle, because that bundle's own id is unique and this one is
    // different. Nothing here tests for a fixed prefix, because a prefix is not
    // what the engine checks; `isUnderNamespace` is what keeps `px.rocket` out of
    // a bundle called `lucia.arsenal`.
    if (!isUnderNamespace(project.id, pack.id)) {
      problems.push(
        __t("{id} isn't under the bundle id ({bundle}), so an installed bundle could already claim it", {
            id: project.id || '(no id)',
            bundle: pack.id,
          }),
      );
    }
  }
  for (const match of modToml.matchAll(/entry = "([^"]+)"/g)) {
    const path = match[1];
    if (!present(path)) problems.push(__t("`{path}` isn't in the bundle", { path }));
  }
  const modIconMatch = /^mod_icon = "([^"]+)"/m.exec(modToml);
  if (modIconMatch && !present(modIconMatch[1])) {
    problems.push(__t("declared mod_icon `{path}` isn't in the bundle", { path: modIconMatch[1] }));
  }
  for (const match of modToml.matchAll(/^[ \t]*icon = "([^"]+)"/gm)) {
    const path = match[1];
    if (path.includes('/') && !present(path)) {
      problems.push(__t("declared icon `{path}` isn't in the bundle", { path }));
    }
  }
  const declared = new Map<string, number>();
  for (const match of modToml.matchAll(/\[sprites\."([^"]+)"\]/g)) {
    const path = match[1];
    if (!present(path)) problems.push(__t("declared sheet `{path}` isn't in the bundle", { path }));
    declared.set(path, (declared.get(path) ?? 0) + 1);
  }
  for (const [path, count] of declared) {
    if (count > 1) problems.push(__t('`{path}` is declared {count} times', { path, count }));
  }

  const depsMatch = /^dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(modToml);
  const manifestDeps = depsMatch
    ? [...depsMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
    : [];
  const prefix = `${folder}/`;
  const localLuaModules: string[] = [];
  for (const filePath of files.keys()) {
    if (filePath.startsWith(prefix) && filePath.endsWith('.lua')) {
      localLuaModules.push(filePath.slice(prefix.length, -4));
    }
  }

  // The code half: read each weapon's module out of the bundle it is about to be
  // written into, so what is checked is what the engine will run.
  for (const project of pack.weapons) {
    const path = `${folder}/weapons/${sanitizeModFolder(project.id)}.lua`;
    const source = files.get(path);
    if (typeof source !== 'string') {
      problems.push(__t('`{path}` was not generated', { path }));
      continue;
    }
    const wepMatch = /\bwep\s*=\s*"([^"]+\.wep)"/i.exec(source);
    if (wepMatch && !present(wepMatch[1])) {
      problems.push(__t("{name}: `{path}` isn't in the bundle", { name: project.name || project.id, path: wepMatch[1] }));
    }
    for (const soundsMatch of source.matchAll(/\bsounds\s*=\s*\{([^}]*)\}/g)) {
      for (const s of soundsMatch[1].matchAll(/"([^"]+)"/g)) {
        const wav = s[1];
        if (wav.startsWith('soundbank/')) continue;
        if (!present(wav)) {
          problems.push(__t("{name}: declared sound `{path}` isn't in the bundle", { name: project.name || project.id, path: wav }));
        }
      }
    }
    for (const spritesMatch of source.matchAll(/\bsprites\s*=\s*\{([^}]*)\}/g)) {
      for (const s of spritesMatch[1].matchAll(/(["'])([^"']+)\1/g)) {
        const spritePath = s[2];
        if (!spritePath.includes('/') || spritePath.startsWith('wf-lib/')) continue;
        if (!present(spritePath)) {
          problems.push(__t("{name}: declared sprite `{path}` isn't in the bundle", { name: project.name || project.id, path: spritePath }));
        }
      }
    }
    if (source.includes('air.strike(') && !source.includes('wf-lib/wfws_airstrike')) {
      problems.push(
        __t('{name}: calls `air.strike` without requiring `wf-lib/wfws_airstrike`', {
            name: project.name || project.id,
          }),
      );
    }
    if (
      /\bfiring\.(?:launch|actor|sequence|homing|fuse|beam)\b/.test(source) &&
      !source.includes('wf-lib/wfws_firing')
    ) {
      problems.push(
        __t('{name}: calls `firing.*` without requiring `wf-lib/wfws_firing`', {
            name: project.name || project.id,
          }),
      );
    }
    const availableRequires = availableRequiresForCheck(source, manifestDeps, localLuaModules);
    const blocking = checkLua(source, { mode: 'module', availableRequires }).filter(
      (finding) => finding.severity === 'error',
    );
    if (blocking.length > 0) {
      const lines = [...new Set(blocking.map((finding) => finding.line))].join(', ');
      const rules = [...new Set(blocking.map((finding) => finding.rule))].join(', ');
      problems.push(
        __t('{name}: {count} blocking finding(s) at line {lines} ({rules})', {
            name: project.name || project.id,
            count: blocking.length,
            lines,
            rules,
          }),
      );
    }
  }
  if (placeable.length > 0) {
    const featureBlock = /\[\[components\]\]\s*\nid = "([^"]+)"\s*\ntype = "([^"]+)"/g;
    let hasMapFeature = false;
    for (const match of modToml.matchAll(featureBlock)) {
      if (match[1] === `${pack.id}.map` && match[2] === 'feature') hasMapFeature = true;
    }
    if (!hasMapFeature) {
      problems.push(__t('the map actor feature component is missing or is not a feature'));
    }
    const mapPart = generateActorMapEntry(pack);
    if (mapPart) {
      const paths = [mapPart.entryPath, ...mapPart.modules.map((mod) => mod.path)];
      for (const path of paths) {
        const filePath = `${folder}/${path}`;
        const source = files.get(filePath);
        if (typeof source !== 'string') {
          problems.push(__t('`{path}` was not generated', { path }));
          continue;
        }
        const availableRequires = availableRequiresForCheck(source, manifestDeps, localLuaModules);
        const blocking = checkLua(source, { mode: 'module', availableRequires }).filter(
          (finding) => finding.severity === 'error',
        );
        if (blocking.length > 0) {
          const lines = [...new Set(blocking.map((finding) => finding.line))].join(', ');
          const rules = [...new Set(blocking.map((finding) => finding.rule))].join(', ');
          problems.push(
            __t('{name}: {count} blocking finding(s) at line {lines} ({rules})', {
              name: path,
              count: blocking.length,
              lines,
              rules,
            }),
          );
        }
      }
    }
  }
  // Custom Armageddon bundle payload targets must exist, not be self, and be supported.
  for (const w of pack.weapons) {
    if (!w.armageddon?.enabled) continue;
    const siblings = pack.weapons.filter((other) => other.id !== w.id);
    for (const slot of w.armageddon.payloads ?? []) {
      if (slot.source !== 'bundle') continue;
      if (slot.inlineBeam && !siblings.some((other) => other.id === slot.weaponId)) continue;
      if (!slot.weaponId) {
        problems.push(__t('{id}: Armageddon bundle payload has no weapon selected', { id: w.id }));
        continue;
      }
      if (slot.weaponId === w.id) {
        problems.push(__t('{id}: Armageddon bundle payload cannot reference itself', { id: w.id }));
        continue;
      }
      const cls = classifyArmageddonSlot(slot, siblings);
      if (cls.kind === 'unsupported') {
        problems.push(
          __t('{id}: Armageddon payload "{weaponId}" is {reason}', {
            id: w.id,
            weaponId: slot.weaponId,
            reason: __t(cls.label).toLowerCase(),
          }),
        );
      }
    }
  }
  // Actor Firing bundle payload targets must exist, not be self, and be supported.
  for (const w of pack.weapons) {
    if (!w.actorBase?.enabled || !w.actorBase.firing?.enabled) continue;
    const siblings = pack.weapons.filter((other) => other.id !== w.id);
    for (const slot of w.actorBase.firing.payloads ?? []) {
      if (slot.source !== 'bundle') continue;
      if (!slot.weaponId) {
        problems.push(__t('{id}: Actor Firing bundle payload has no weapon selected', { id: w.id }));
        continue;
      }
      if (slot.weaponId === w.id) {
        problems.push(__t('{id}: Actor Firing bundle payload cannot reference itself', { id: w.id }));
        continue;
      }
      const cls = classifyActorFiringSlot(slot, siblings);
      if (cls.kind === 'unsupported') {
        problems.push(
          __t('{id}: Actor Firing payload "{weaponId}" is {reason}', {
            id: w.id,
            weaponId: slot.weaponId,
            reason: __t(cls.label).toLowerCase(),
          }),
        );
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(__t('this bundle would not load: {problems}', { problems: problems.join('; ') }));
  }
}
