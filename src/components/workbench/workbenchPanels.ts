import type React from 'react';
import {
  Bomb,
  Bot,
  Code2,
  Crosshair,
  FileCode2,
  Flame,
  Hand,
  Image as ImageIcon,
  ListOrdered,
  Plane,
  Rocket,
  Sliders,
  Sparkles,
  Swords,
  Volume2,
  Wrench,
  Zap,
} from 'lucide-react';
import type { WeaponProject } from '../../types/weapon';
import { fireSequenceMissileActive, supportsFireSequence } from '../../data/fireSequence';
import { visibleRecordTabs, type RecordTabId } from '../../data/recordTabs';
import { CONTACT_AURA_UI_ENABLED, supportsContactAura } from '../../data/contactAura';
import { supportsCollisionEffect } from '../../data/collisionEffects';
import { supportsDigLand } from '../../data/digLand';
import { supportsEmitter } from '../../data/emitter';
import { supportsOwnerRide } from '../../data/ownerRide';
import { supportsMineLaunch } from '../../data/mineLaunch';
import { resolveWeaponMode } from '../../utils/weaponMode';
import { supportsTerrainStamp } from '../../data/terrainStamp';
import {
  supportsExplosionEffect,
  supportsExplosionSound,
  supportsIntervalSound,
  supportsLaunchSound,
  supportsRibbonTrail,
} from '../../data/effectsSupport';
import type { CameraPreset } from '../../stage/types';

export type WorkbenchWindowId =
  | 'loadout'
  | 'hold'
  | 'flight'
  | RecordTabId
  | 'fire_sequence'
  | 'effects'
  | 'audio'
  | 'code'
  | 'actor'
  | 'actor_sprites'
  | 'actor_firing'
  | 'actor_sounds';

export interface WorkbenchSubTabDef {
  id: string;
  label: string;
  keywords: string[];
}

export interface WorkbenchPanelDef {
  id: WorkbenchWindowId;
  label: string;
  short: string;
  group: 'Weapon' | 'Record' | 'FX' | 'Output';
  icon: React.ElementType;
  hint: string;
  defaultSize: 'compact' | 'wide';
  cameraPreset?: CameraPreset;
  activeDot?: boolean;
  keywords: string[];
  subTabs?: WorkbenchSubTabDef[];
}

const MINE_LAUNCH_HIDDEN_TABS = new Set<RecordTabId>(['missile', 'action', 'burst', 'sprite']);

export function buildWorkbenchPanels(project: WeaponProject): WorkbenchPanelDef[] {
  const { isThrownMine: mineLaunchActive, isActorBase: actorBaseOn } = resolveWeaponMode(project);
  const fireSeqMissile = fireSequenceMissileActive(project);
  const recordTabs = visibleRecordTabs(
    project.burst,
    project.body?.clustlet?.bit_action ?? 'none',
    project.fireType,
    project.teleport,
    project.body?.fuse,
    fireSeqMissile,
    project.specialSubtype,
    !!project.canister,
    !!project.armageddon?.enabled,
  );

  const panels: WorkbenchPanelDef[] = [
    {
      id: 'loadout',
      label: 'Weapon Loadout',
      short: 'Loadout',
      group: 'Weapon',
      icon: Sliders,
      hint: 'Name, ID, panel icon, fire type, donor template, ammo, delay & options',
      defaultSize: 'wide',
      keywords: ['name', 'id', 'icon', 'kind', 'firetype', 'donor', 'slot', 'ammo', 'delay', 'crate', 'retreat', 'options', 'wep'],
    },
    {
      id: 'hold',
      label: 'Hold & Worm Poses',
      short: 'Hold',
      group: 'Weapon',
      icon: Hand,
      hint: 'Held art grip, buffer/fire pose strips, worm_sprites, swing clip & muzzle flash',
      defaultSize: 'wide',
      cameraPreset: 'worm',
      activeDot: !!project.hold?.enabled || !!project.wormSprites?.enabled || !!project.muzzleFlash?.enabled,
      keywords: ['hold', 'hand', 'grip', 'radius', 'rotation', 'scale', 'buffer', 'firing', 'clamp', 'extrahand', 'worm_sprites', 'swing', 'aimclip', 'muzzle', 'flash'],
    },
    ...(!mineLaunchActive && !actorBaseOn
      ? [
          {
            id: 'flight' as const,
            label: 'Flight Sprites & Trail',
            short: 'Flight',
            group: 'Weapon' as const,
            icon: Rocket,
            hint: '6-role flight sprite builder (main, bits, homing, roam, dig) & brush particle trail',
            defaultSize: 'wide' as const,
            cameraPreset: 'stage' as const,
            activeDot: !!project.missileSprite?.enabled || !!project.missileSprite?.trail?.enabled,
            keywords: ['flight', 'sprite builder', 'spin', 'track', 'roam', '699', 'dig', 'homing', 'particle trail', 'brush', 'smoke'],
            subTabs: [
              { id: 'primary', label: 'Primary Round', keywords: ['main', 'primary', 'normal', 'flight', 'missile', 'spin'] },
              { id: 'homing', label: 'Homing Flight', keywords: ['homing', 'guidance', 'seek'] },
              { id: 'clusters', label: 'Cluster Bits', keywords: ['bits', 'clusters', 'clustlet'] },
              { id: 'homing_bit', label: 'Homing Bits', keywords: ['homebit', 'homing bit', 'cluster homing'] },
              { id: 'roam', label: 'Roam / Sheep', keywords: ['roam', 'sheep', '699', 'grounded', 'tilt'] },
              { id: 'dig', label: 'Digging', keywords: ['dig', 'mole', 'burrow', 'tunnel'] },
            ],
          },
        ]
      : []),
  ];

  // Dynamic Record tools directly from visibleRecordTabs
  for (const rt of recordTabs) {
    if (rt.id === 'callbacks') continue; // Hosted inside 'code' (Lua & Export)
    if (actorBaseOn) continue;
    if (mineLaunchActive && MINE_LAUNCH_HIDDEN_TABS.has(rt.id)) continue;
    const defaultSize: 'compact' | 'wide' =
      rt.id === 'airstrike' || rt.id === 'melee' || rt.id === 'beam' || rt.id === 'beam_prebuffer' || rt.id === 'beam_explosion'
        ? 'wide'
        : 'compact';
    const cameraPreset: CameraPreset | undefined =
      rt.id === 'airstrike'
        ? 'sky'
        : rt.id === 'melee'
          ? 'worm'
          : rt.id === 'beam_explosion'
            ? 'targets'
            : undefined;
    const activeDot =
      (rt.id === 'airstrike' && !!project.airstrike?.enabled) ||
      (rt.id === 'action' && project.action !== 'none') ||
      (rt.id === 'burst' && project.burst !== 'nothing') ||
      (rt.id === 'beam_prebuffer' && !!project.beam?.preBuffer?.enabled) ||
      (rt.id === 'beam_explosion' && !!project.explosionEffect?.enabled);

    panels.push({
      id: rt.id,
      label: rt.label,
      short:
        rt.id === 'missile'
          ? 'Physics'
          : rt.id === 'action'
            ? 'Action'
            : rt.id === 'burst'
              ? 'Payload'
              : rt.id === 'sprite'
                ? 'Sprites'
                : rt.id === 'beam'
                  ? 'Beam'
                  : rt.id === 'beam_prebuffer'
                    ? 'Pre-Buf'
                    : rt.id === 'beam_explosion'
                      ? 'Impact'
                      : rt.id === 'airstrike'
                        ? 'Strike'
                        : rt.id === 'melee'
                          ? 'Melee'
                          : rt.id === 'gun'
                            ? 'Firearm'
                            : rt.id === 'flame'
                              ? 'Flame'
                              : rt.id === 'armageddon'
                                ? 'Meteor'
                                : 'Setup',
      group: 'Record',
      icon: rt.icon ?? Bomb,
      hint: rt.hint,
      defaultSize,
      cameraPreset,
      activeDot,
      keywords: [
        rt.label.toLowerCase(),
        rt.hint.toLowerCase(),
        rt.id,
        ...(rt.id === 'missile' ? ['damage', 'gravity', 'wind', 'fuse', 'countdown', 'speed', 'push', 'collision'] : []),
        ...(rt.id === 'action' ? ['bounce', 'homing', 'roam', 'sheep', 'dig', 'mole', 'mask'] : []),
        ...(rt.id === 'burst' ? ['cluster', 'clustlet', 'bit', 'napalm', 'fire', 'poison'] : []),
        ...(rt.id === 'beam' ? ['beam', 'cone', 'ray', 'kinks', 'torch', 'drill', 'cut'] : []),
        ...(rt.id === 'beam_prebuffer' ? ['prebuffer', 'pre_buffer', 'charge', 'converge', 'orb', 'motes'] : []),
        ...(rt.id === 'melee' ? ['melee', 'scan', 'strike', 'lift', 'taze', 'poison'] : []),
        ...(rt.id === 'airstrike' ? ['airstrike', 'plane', 'flyover', 'strafe', 'crash', 'drop'] : []),
      ],
    });
  }

  if (supportsFireSequence(project)) {
    panels.push({
      id: 'fire_sequence',
      label: 'Fire Sequential',
      short: 'Seq',
      group: 'FX',
      icon: ListOrdered,
      hint: 'Multi-shot cadence, wind-up buffer, custom intervals, pellets & spread',
      defaultSize: 'wide',
      activeDot: !!project.fireSequence?.enabled,
      keywords: ['sequence', 'sequential', 'cadence', 'interval', 'cooldown', 'pellets', 'spread', 'burst', 'timed'],
    });
  }

  const hasFxLibs =
    supportsRibbonTrail(project) ||
    supportsExplosionEffect(project) ||
    supportsCollisionEffect(project) ||
    supportsEmitter(project) ||
    (!actorBaseOn && supportsMineLaunch(project)) ||
    (!actorBaseOn && supportsTerrainStamp(project)) ||
    (!actorBaseOn && supportsDigLand(project)) ||
    (!actorBaseOn && supportsOwnerRide(project)) ||
    (CONTACT_AURA_UI_ENABLED && supportsContactAura(project));
  if (hasFxLibs) {
    panels.push({
      id: 'effects',
      label: 'Libraries',
      short: 'Libs',
      group: 'FX',
      icon: Sparkles,
      hint: CONTACT_AURA_UI_ENABLED
        ? 'Ribbon trail, explosion burst/blast, impact bounce, live emitter, terrain stamp, dig land, owner ride & contact aura'
        : 'Ribbon trail, explosion burst/blast, impact bounce, live emitter, terrain stamp, dig land & owner ride',
      defaultSize: 'wide',
      cameraPreset: 'targets',
      activeDot:
        !!project.ribbonTrail?.enabled ||
        !!project.explosionEffect?.enabled ||
        !!project.collisionEffect?.enabled ||
        !!project.emitter?.enabled ||
        !!project.mineLaunch?.enabled ||
        !!project.terrainStamp?.enabled ||
        !!project.digLand?.enabled ||
        !!project.ownerRide?.enabled ||
        (CONTACT_AURA_UI_ENABLED && !!project.contactAura?.enabled),
      keywords: [
        'impact',
        'bounce',
        'restitution',
        'ribbon',
        'trail',
        'rainbow',
        'explosion',
        'shockwave',
        'blast',
        'poison',
        'taze',
        'electric',
        'emitter',
        'bolts',
        'ring',
        'stamp',
        'pierce',
        'clearance',
        'dig',
        'tunnel',
        'carve',
        'cut',
        'ride',
        'teleport',
        'rodeo',
        'owner',
        'mine',
        'throw',
        'thrown',
        'fuse',
        'proximity',
        ...(CONTACT_AURA_UI_ENABLED
          ? ['aura', 'contact aura', 'damage aura', 'bulldozer', 'knockback', 'magnet', 'turret']
          : []),
      ],
      subTabs: [
        ...(supportsRibbonTrail(project)
          ? [{ id: 'trail', label: 'Ribbon Trail', keywords: ['ribbon', 'trail', 'rainbow', 'vanish', 'noise'] }]
          : []),
        ...(supportsExplosionEffect(project)
          ? [{ id: 'explosion', label: 'Explosion FX', keywords: ['explosion', 'shockwave', 'blast', 'poison', 'taze', 'electric'] }]
          : []),
        ...(supportsEmitter(project)
          ? [{ id: 'emitter', label: 'Emitter', keywords: ['emitter', 'bolts', 'ring', 'muzzle', 'round'] }]
          : []),
        ...(supportsMineLaunch(project) && !actorBaseOn
          ? [
              {
                id: 'mine',
                label: 'Thrown Mine',
                keywords: ['mine', 'throw', 'thrown', 'fuse', 'proximity', 'launcher', 'land', 'trigger'],
              },
            ]
          : []),
        ...(supportsTerrainStamp(project) && !actorBaseOn
          ? [{ id: 'stamp', label: 'Terrain Stamp', keywords: ['stamp', 'pierce', 'clearance', 'buried'] }]
          : []),
        ...(supportsDigLand(project) && !actorBaseOn
          ? [{ id: 'dig', label: 'Dig Land', keywords: ['dig', 'land', 'cut', 'tunnel', 'carve', 'circle', 'every'] }]
          : []),
        ...(CONTACT_AURA_UI_ENABLED && supportsContactAura(project)
          ? [{ id: 'aura', label: 'Contact Aura', keywords: ['aura', 'damage aura', 'contact aura', 'hit mask', 'bulldozer', 'knockback', 'shove', 'ram', 'push', 'magnet', 'turret', 'actor'] }]
          : []),
        ...(supportsOwnerRide(project) && !actorBaseOn
          ? [{ id: 'ride', label: 'Owner Ride', keywords: ['ride', 'rodeo', 'teleport', 'warp', 'dismount', 'owner'] }]
          : []),
      ],
    });
  }

  if (
    supportsLaunchSound(project) ||
    supportsExplosionSound(project) ||
    supportsIntervalSound(project)
  ) {
    panels.push({
      id: 'audio',
      label: 'Custom Audio',
      short: 'Audio',
      group: 'FX',
      icon: Volume2,
      hint: 'PCM WAV audio for launch, explosions and flight interval',
      defaultSize: 'compact',
      activeDot: !!(
        project.customSounds?.launchEnabled ||
        project.customSounds?.explosionEnabled ||
        project.customSounds?.intervalEnabled
      ),
      keywords: ['audio', 'sound', 'wav', 'priority', 'launch', 'interval'],
    });
  }

  panels.push({
    id: 'code',
    label: 'Lua & Bundle Export',
    short: 'Lua',
    group: 'Output',
    icon: FileCode2,
    hint: 'Generated Lua, mod.toml, custom callbacks, carried Lua & dependencies',
    defaultSize: 'wide',
    activeDot: !!project.enableCustomLua || !!project.carriedLua?.preamble?.length || !!project.carriedLua?.hooks?.length,
    keywords: ['lua', 'code', 'mod.toml', 'callbacks', 'hooks', 'carried', 'dependencies', 'wbcheck'],
    subTabs: [
      { id: 'files', label: 'Lua / TOML', keywords: ['lua', 'mod.toml', 'wbcheck', 'preview'] },
      { id: 'callbacks', label: 'Custom Hooks', keywords: ['callbacks', 'hooks', 'on_explode', 'on_fire', 'snippet'] },
      { id: 'carried', label: 'Carried Lua', keywords: ['carried', 'closure', 'preamble', 'registrations'] },
      { id: 'deps', label: 'Dependencies', keywords: ['dependencies', 'requires', 'extra'] },
    ],
  });

  panels.push({
    id: 'actor',
    label: 'Actor Base Maker',
    short: 'Actor',
    group: 'Output',
    icon: Bot,
    hint: 'Persistent Lua actor base (turret, sentry, drone, AI critter, or prop) via wa.actors.spawn',
    defaultSize: 'wide',
    activeDot: actorBaseOn,
    keywords: ['actor', 'turret', 'sentry', 'bee', 'drone', 'ai', 'patrol', 'walk', 'fly', 'persistent', 'spawn', 'body', 'mask', 'hp'],
  });

  if (actorBaseOn) {
    panels.push({
      id: 'actor_sprites',
      label: 'Actor Sprites',
      short: 'Actor Sprites',
      group: 'Output',
      icon: ImageIcon,
      hint: 'Actor display sprite, origin anchor, sprite offsets, rotation, head/turret gizmo, and state-driven sprites',
      defaultSize: 'wide',
      cameraPreset: 'stage',
      activeDot:
        !!project.actorBase?.spritePreviewUrl ||
        !!project.actorBase?.head?.enabled ||
        Object.keys(project.actorBase?.art?.states ?? {}).length > 0,
      keywords: ['actor', 'sprites', 'origin', 'offset', 'scale', 'tint', 'rotation', 'turn', 'states', 'art', 'head', 'turret'],
    });
    panels.push({
      id: 'actor_firing',
      label: 'Actor Firing',
      short: 'Actor Firing',
      group: 'Output',
      icon: Crosshair,
      hint: 'Turret & shooter payloads, Pyroman ballistic lobbing, burst firing, cooldowns, and ammo per turn',
      defaultSize: 'wide',
      cameraPreset: 'stage',
      activeDot: !!project.actorBase?.firing?.enabled,
      keywords: ['actor', 'firing', 'turret', 'shoot', 'ballistic', 'lob', 'burst', 'beam', 'sentry', 'ak47', 'standoff', 'cooldown', 'ammo'],
    });
    panels.push({
      id: 'actor_sounds',
      label: 'Actor Sounds',
      short: 'Actor Sounds',
      group: 'Output',
      icon: Volume2,
      hint: 'Stock sound IDs and custom WAV uploads for enemy detection, aggro, movement, hurt, death, and firing',
      defaultSize: 'wide',
      activeDot: !!(
        project.actorBase?.sounds?.enemyDetect !== undefined ||
        project.actorBase?.sounds?.detect !== undefined ||
        project.actorBase?.sounds?.chase !== undefined ||
        project.actorBase?.sounds?.walk !== undefined ||
        project.actorBase?.sounds?.jump !== undefined ||
        project.actorBase?.sounds?.hurt !== undefined ||
        project.actorBase?.sounds?.die !== undefined ||
        project.actorBase?.firing?.chargeSound !== undefined ||
        project.actorBase?.firing?.fireSound !== undefined ||
        project.actorBase?.firing?.emptySound !== undefined
      ),
      keywords: ['actor', 'sounds', 'audio', 'wav', 'detect', 'aggro', 'enemy', 'chase', 'walk', 'jump', 'hurt', 'die', 'charge', 'fire', 'empty'],
    });
  }

  return panels;
}

export function iconForWorkbenchWindow(id: WorkbenchWindowId): React.ElementType {
  switch (id) {
    case 'loadout':
      return Sliders;
    case 'hold':
      return Hand;
    case 'flight':
      return Rocket;
    case 'fire_sequence':
      return ListOrdered;
    case 'effects':
      return Sparkles;
    case 'audio':
      return Volume2;
    case 'code':
      return FileCode2;
    case 'actor':
      return Bot;
    case 'actor_sprites':
      return ImageIcon;
    case 'actor_firing':
      return Crosshair;
    case 'actor_sounds':
      return Volume2;
    case 'airstrike':
      return Plane;
    case 'beam':
      return Zap;
    case 'beam_prebuffer':
      return Sparkles;
    case 'beam_explosion':
      return Flame;
    case 'melee':
      return Swords;
    case 'gun':
      return Crosshair;
    case 'flame':
    case 'armageddon':
      return Flame;
    case 'gun_mine':
      return Wrench;
    case 'callbacks':
      return Code2;
    default:
      return Bomb;
  }
}
