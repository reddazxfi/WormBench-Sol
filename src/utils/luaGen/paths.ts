import {
  ActorBaseConfig,
  ActorSoundRole,
  ActorStateKey,
  AirstrikePlanePartConfig,
  AirstrikeSoundSpec,
  BehaviorArtKey,
  FlightSpriteSwapConfig,
  FlightSwapRole,
  FlightTrailConfig,
  FlightTrailRoleKey,
  PackArtSlot,
  WeaponProject,
  WormSpritePoseAsset,
  WormSpritePoseKey,
} from '../../types/weapon';
import { stockDonor, stockDonorBaseline } from '../../data/stockDonors';
import { HOLD_FIRE_MODE_SUBTYPES, wepWeaponSpriteToStockDonor } from '../../data/fireSubtypes';
import { resolveStockSprite, stockSpriteId, stockSpriteName } from '../../data/stockSprites';
import { meleeStrikes } from '../../data/melee';
import { airstrikeActive, mergeAirstrikeConfig, takeoverMissileActive } from '../../data/airstrike';
import { BEAM_ART_STYLE_PATHS, beamActive, mergeBeamConfig } from '../../data/beam';
import { mergeFlightTrailConfig } from '../../data/flightTrail';
import { hasHoldFireOverrides } from '../drawHoldLayer';
import { recordField } from '../recordField';
import {
  WORM_SPRITE_POSE_ORDER,
  bitActionOf,
  bitBuilderMode,
  primaryBuilderOn,
} from '../../data/spriteBuilder';
import { sanitizeModFolder } from './helpers';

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
export const PACK_ART_STEM: Record<PackArtSlot, string> = {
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
export const STOCK_SPRITE_LIMIT = 800;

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
export function actorMapPackSprites(project: WeaponProject, cfg: ActorBaseConfig): string[] {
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

/** Bundle path for an uploaded Actor Base or Actor Firing WAV file. */
export function actorSoundWavPath(project: WeaponProject, role: ActorSoundRole): string {
  return `sounds/${sanitizeModFolder(project.id)}/actor_${role}.wav`;
}

/** Pack WAV paths a standalone map actor module must load itself. */
export function actorMapPackSounds(cfg: ActorBaseConfig): string[] {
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
export const HELD_POSE_WEAPON: Record<string, string> = {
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
export const POSE_BY_SPRITE_DONORS = new Set([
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
