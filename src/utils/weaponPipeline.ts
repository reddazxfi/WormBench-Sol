import type { WeaponProject } from '../types/weapon';
import type { WorkbenchWindowId } from '../components/workbench/workbenchPanels';
import { CONTACT_AURA_UI_ENABLED, supportsContactAura } from '../data/contactAura';
import { supportsCollisionEffect } from '../data/collisionEffects';
import { supportsDigLand } from '../data/digLand';
import { supportsEmitter } from '../data/emitter';
import { supportsFireSequence } from '../data/fireSequence';
import { supportsMineLaunch } from '../data/mineLaunch';
import { supportsOwnerRide } from '../data/ownerRide';
import { supportsTerrainStamp } from '../data/terrainStamp';
import {
  supportsExplosionEffect,
  supportsRibbonTrail,
} from '../data/effectsSupport';

export interface ActiveModuleItem {
  id: string;
  label: string;
  windowId: WorkbenchWindowId;
  subTab?: string;
  luaSectionId?: string;
  hiddenByMode?: boolean;
  disablePatch: Partial<WeaponProject>;
}

export interface ConfigWarning {
  id: string;
  severity: 'warning' | 'info';
  title: string;
  detail: string;
  windowId: WorkbenchWindowId;
  subTab?: string;
  fixLabel?: string;
  fixPatch?: Partial<WeaponProject>;
}

const MODE_TAKEOVER_IDS = new Set([
  'beam',
  'melee',
  'airstrike',
  'armageddon',
  'mine_launch',
]);

export function getActiveWeaponModules(project: WeaponProject): ActiveModuleItem[] {
  const items: ActiveModuleItem[] = [];
  const actorOn = !!project.actorBase?.enabled;
  const mineOn = !!project.mineLaunch?.enabled;
  const isArmaHost =
    project.fireType === 'special' &&
    (Number(project.specialSubtype) === 24 || Number(project.specialSubtype) === 19);

  if (project.beam?.enabled) {
    const hidden = project.fireType !== 'beam' || actorOn;
    items.push({
      id: 'beam',
      label: 'Beam',
      windowId: 'beam',
      luaSectionId: 'beam',
      hiddenByMode: hidden,
      disablePatch: { beam: { ...project.beam, enabled: false } },
    });
    if (project.beam.preBuffer?.enabled) {
      items.push({
        id: 'beam_prebuffer',
        label: 'Pre-Buffer',
        windowId: 'beam_prebuffer',
        luaSectionId: 'beam',
        hiddenByMode: hidden,
        disablePatch: {
          beam: {
            ...project.beam,
            preBuffer: { ...project.beam.preBuffer, enabled: false },
          },
        },
      });
    }
  }

  if (project.melee?.enabled) {
    items.push({
      id: 'melee',
      label: 'Melee',
      windowId: 'melee',
      luaSectionId: 'hold',
      hiddenByMode: project.fireType !== 'melee' || actorOn,
      disablePatch: { melee: { ...project.melee, enabled: false } },
    });
  }

  if (project.airstrike?.enabled) {
    items.push({
      id: 'airstrike',
      label: 'Airstrike',
      windowId: 'airstrike',
      luaSectionId: 'airstrike',
      hiddenByMode: project.fireType !== 'cursor' || !!project.teleport || actorOn,
      disablePatch: { airstrike: { ...project.airstrike, enabled: false } },
    });
  }

  if (project.armageddon?.enabled) {
    items.push({
      id: 'armageddon',
      label: 'Armageddon',
      windowId: 'armageddon',
      luaSectionId: 'armageddon',
      hiddenByMode: !isArmaHost || actorOn,
      disablePatch: { armageddon: { ...project.armageddon, enabled: false } },
    });
  }

  if (project.actorBase?.enabled) {
    items.push({
      id: 'actor_base',
      label: 'Actor Base',
      windowId: 'actor',
      luaSectionId: 'actor',
      disablePatch: { actorBase: { ...project.actorBase, enabled: false } },
    });
    if (project.actorBase.firing?.enabled) {
      items.push({
        id: 'actor_firing',
        label: 'Actor Firing',
        windowId: 'actor_firing',
        luaSectionId: 'actor_firing',
        disablePatch: {
          actorBase: {
            ...project.actorBase,
            firing: { ...project.actorBase.firing, enabled: false },
          },
        },
      });
    }
  }

  if (project.mineLaunch?.enabled) {
    items.push({
      id: 'mine_launch',
      label: 'Thrown Mine',
      windowId: 'effects',
      subTab: 'mine',
      luaSectionId: 'mine_launch',
      hiddenByMode: !supportsMineLaunch(project) || actorOn,
      disablePatch: { mineLaunch: { ...project.mineLaunch, enabled: false } },
    });
  }

  if (project.hold?.enabled) {
    items.push({
      id: 'hold',
      label: 'Hold Art',
      windowId: 'hold',
      luaSectionId: 'hold',
      disablePatch: { hold: { ...project.hold, enabled: false } },
    });
  }

  if (project.wormSprites?.enabled) {
    items.push({
      id: 'worm_sprites',
      label: 'Worm Poses',
      windowId: 'hold',
      luaSectionId: 'claim',
      disablePatch: { wormSprites: { ...project.wormSprites, enabled: false } },
    });
  }

  if (project.missileSprite?.enabled && project.missileSprite?.mode === 'custom') {
    items.push({
      id: 'flight',
      label: 'Flight Art',
      windowId: 'flight',
      luaSectionId: 'flight',
      hiddenByMode: actorOn || mineOn,
      disablePatch: {
        missileSprite: { ...project.missileSprite, enabled: false },
      },
    });
  }

  if (project.missileSprite?.trail?.enabled) {
    items.push({
      id: 'flight_trail',
      label: 'Particle Trail',
      windowId: 'flight',
      luaSectionId: 'flight',
      hiddenByMode: actorOn || mineOn,
      disablePatch: {
        missileSprite: {
          ...project.missileSprite,
          trail: { ...project.missileSprite.trail, enabled: false },
        },
      },
    });
  }

  if (project.muzzleFlash?.enabled) {
    items.push({
      id: 'muzzle_flash',
      label: 'Muzzle FX',
      windowId: 'hold',
      luaSectionId: 'muzzle_flash',
      disablePatch: { muzzleFlash: { ...project.muzzleFlash, enabled: false } },
    });
  }

  if (project.ribbonTrail?.enabled) {
    items.push({
      id: 'ribbon_trail',
      label: 'Ribbon Trail',
      windowId: 'effects',
      subTab: 'trail',
      luaSectionId: 'ribbon_trail',
      hiddenByMode: !supportsRibbonTrail(project),
      disablePatch: { ribbonTrail: { ...project.ribbonTrail, enabled: false } },
    });
  }

  if (project.explosionEffect?.enabled) {
    items.push({
      id: 'explosion_fx',
      label: 'Explosion FX',
      windowId: project.fireType === 'beam' ? 'beam_explosion' : 'effects',
      subTab: project.fireType === 'beam' ? undefined : 'explosion',
      luaSectionId: 'explosion_fx',
      hiddenByMode: !supportsExplosionEffect(project),
      disablePatch: { explosionEffect: { ...project.explosionEffect, enabled: false } },
    });
  }

  if (project.burst === 'clusters' && project.fireConfig?.enabled) {
    items.push({
      id: 'payload_fire',
      label: 'Spreading Fire (Lua)',
      windowId: 'burst',
      luaSectionId: 'explode',
      hiddenByMode: actorOn || !!project.melee?.enabled,
      disablePatch: { fireConfig: { ...project.fireConfig, enabled: false } },
    });
  }

  if (project.collisionEffect?.enabled) {
    items.push({
      id: 'collision_fx',
      label: 'Impact',
      windowId: 'effects',
      subTab: 'impact',
      luaSectionId: 'impact',
      hiddenByMode: !supportsCollisionEffect(project),
      disablePatch: { collisionEffect: { ...project.collisionEffect, enabled: false } },
    });
  }

  if (project.emitter?.enabled) {
    items.push({
      id: 'emitter',
      label: 'Emitter',
      windowId: 'effects',
      subTab: 'emitter',
      luaSectionId: 'emitter',
      hiddenByMode: !supportsEmitter(project),
      disablePatch: { emitter: { ...project.emitter, enabled: false } },
    });
  }

  if (project.terrainStamp?.enabled) {
    items.push({
      id: 'terrain_stamp',
      label: 'Terrain Stamp',
      windowId: 'effects',
      subTab: 'stamp',
      luaSectionId: 'terrain_stamp',
      hiddenByMode: !supportsTerrainStamp(project) || actorOn,
      disablePatch: { terrainStamp: { ...project.terrainStamp, enabled: false } },
    });
  }

  if (project.digLand?.enabled) {
    items.push({
      id: 'dig_land',
      label: 'Dig Land',
      windowId: 'effects',
      subTab: 'dig',
      luaSectionId: 'dig_land',
      hiddenByMode: !supportsDigLand(project) || actorOn,
      disablePatch: { digLand: { ...project.digLand, enabled: false } },
    });
  }

  if (CONTACT_AURA_UI_ENABLED && project.contactAura?.enabled) {
    items.push({
      id: 'contact_aura',
      label: 'Contact Aura',
      windowId: 'effects',
      subTab: 'aura',
      luaSectionId: 'contact_aura',
      hiddenByMode: !supportsContactAura(project),
      disablePatch: { contactAura: { ...project.contactAura, enabled: false } },
    });
  }

  if (project.ownerRide?.enabled) {
    items.push({
      id: 'owner_ride',
      label: 'Owner Ride',
      windowId: 'effects',
      subTab: 'ride',
      luaSectionId: 'owner_ride',
      hiddenByMode: !supportsOwnerRide(project) || actorOn,
      disablePatch: { ownerRide: { ...project.ownerRide, enabled: false } },
    });
  }

  if (project.fireSequence?.enabled) {
    items.push({
      id: 'fire_sequence',
      label: 'Fire Sequence',
      windowId: 'fire_sequence',
      luaSectionId: 'fire_sequence',
      hiddenByMode: !supportsFireSequence(project),
      disablePatch: { fireSequence: { ...project.fireSequence, enabled: false } },
    });
  }

  if (
    project.customSounds?.launchEnabled ||
    project.customSounds?.explosionEnabled ||
    project.customSounds?.intervalEnabled
  ) {
    items.push({
      id: 'custom_sounds',
      label: 'Custom WAVs',
      windowId: 'audio',
      luaSectionId: 'sounds',
      disablePatch: {
        customSounds: {
          ...project.customSounds,
          launchEnabled: false,
          explosionEnabled: false,
          intervalEnabled: false,
        },
      },
    });
  }

  return items;
}

export function lintWeaponConfig(project: WeaponProject): ConfigWarning[] {
  const warnings: ConfigWarning[] = [];
  const fcfg = project.actorBase?.enabled ? project.actorBase.firing : undefined;

  if (
    fcfg?.enabled &&
    fcfg.emptySound !== undefined &&
    fcfg.emptySound !== '' &&
    (fcfg.ammoPerTurn ?? 0) === 0 &&
    (fcfg.maxVolleys ?? 0) === 0
  ) {
    warnings.push({
      id: 'actor_empty_sound_unlimited',
      severity: 'warning',
      title: 'Empty sound will never play',
      detail: 'Actor Firing has unlimited ammo per turn (0) and max volleys (0).',
      windowId: 'actor_firing',
    });
  }

  if (
    fcfg?.enabled &&
    (fcfg.payloads?.length ?? 0) > 1 &&
    fcfg.payloads.every((s) => (s.weight ?? 0) <= 0)
  ) {
    warnings.push({
      id: 'actor_zero_weights',
      severity: 'warning',
      title: 'All actor payload weights are 0',
      detail: 'Weighted selection will always fall back to slot 1.',
      windowId: 'actor_firing',
    });
  }

  if (
    project.armageddon?.enabled &&
    (project.armageddon.payloads?.length ?? 0) > 1 &&
    project.armageddon.payloads.every((s) => (s.weight ?? 0) <= 0)
  ) {
    warnings.push({
      id: 'arma_zero_weights',
      severity: 'warning',
      title: 'All Armageddon weights are 0',
      detail: 'Every payload slot has weight 0, so the fallback slot is used.',
      windowId: 'armageddon',
    });
  }

  if (project.mineLaunch?.enabled && project.fireSequence?.enabled) {
    warnings.push({
      id: 'mine_hides_fire_sequence',
      severity: 'warning',
      title: 'Fire Sequence inactive with Thrown Mine',
      detail: 'Thrown Mine handles its own launch and hides Fire Sequence.',
      windowId: 'fire_sequence',
      fixLabel: 'Disable',
      fixPatch: { fireSequence: { ...project.fireSequence, enabled: false } },
    });
  }

  const modules = getActiveWeaponModules(project);
  for (const m of modules) {
    if (m.hiddenByMode && MODE_TAKEOVER_IDS.has(m.id)) {
      warnings.push({
        id: `hidden_carryover_${m.id}`,
        severity: 'warning',
        title: `${m.label} is enabled but hidden`,
        detail: 'Left over from another weapon mode and not active here.',
        windowId: m.windowId,
        subTab: m.subTab,
        fixLabel: 'Disable',
        fixPatch: m.disablePatch,
      });
    }
  }

  return warnings;
}
