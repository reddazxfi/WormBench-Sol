import type { WeaponProject } from '../types/weapon';
import { ARMAGEDDON_SUBTYPE } from '../data/recordSchema';
import { supportsMineLaunch } from '../data/mineLaunch';
import { actorBaseActive } from '../data/actorBase';

export type ResolvedWeaponFamily =
  | 'actor_base'
  | 'thrown_mine'
  | 'beam'
  | 'melee'
  | 'airstrike'
  | 'teleport'
  | 'hitscan'
  | 'drop'
  | 'spray'
  | 'armageddon'
  | 'special_tool'
  | 'arrow'
  | 'projectile';

export interface ResolvedWeaponMode {
  family: ResolvedWeaponFamily;
  isBeam: boolean;
  isMelee: boolean;
  isAirstrike: boolean;
  isTeleport: boolean;
  isHitscan: boolean;
  isDrop: boolean;
  isFlame: boolean;
  isArmageddon: boolean;
  isSpecialTool: boolean;
  isArrow: boolean;
  isThrownMine: boolean;
  isActorBase: boolean;
  /** Whether the corner per-role sprite preview strip applies. */
  supportsRoleStrip: boolean;
  /** Whether the HUD role picker select applies. */
  supportsRolePicker: boolean;
}

/**
 * Single source of truth for the effective weapon family and exclusive mode
 * flags derived from `fireType`, `teleport`, `specialSubtype`, `mineLaunch`,
 * and `actorBase`.
 */
export function resolveWeaponMode(project: WeaponProject): ResolvedWeaponMode {
  const fireType = project.fireType;
  const isBeam = fireType === 'beam';
  const isMelee = fireType === 'melee';
  const isAirstrike = fireType === 'cursor' && !project.teleport;
  const isTeleport = fireType === 'cursor' && !!project.teleport;
  const isHitscan = fireType === 'hitscan';
  const isDrop = fireType === 'drop';
  const isFlame = fireType === 'spray';
  const isArrow = fireType === 'arrow';
  const isArmageddon =
    (fireType === 'special' && project.specialSubtype === ARMAGEDDON_SUBTYPE) ||
    project.armageddon?.enabled === true;
  const isSpecialTool = fireType === 'special' && !isArmageddon;
  const isThrownMine = !!project.mineLaunch?.enabled && supportsMineLaunch(project);
  const isActorBase = actorBaseActive(project);

  let family: ResolvedWeaponFamily;
  if (isActorBase) family = 'actor_base';
  else if (isThrownMine) family = 'thrown_mine';
  else if (isBeam) family = 'beam';
  else if (isMelee) family = 'melee';
  else if (isAirstrike) family = 'airstrike';
  else if (isTeleport) family = 'teleport';
  else if (isHitscan) family = 'hitscan';
  else if (isDrop) family = 'drop';
  else if (isFlame) family = 'spray';
  else if (isArmageddon) family = 'armageddon';
  else if (isSpecialTool) family = 'special_tool';
  else if (isArrow) family = 'arrow';
  else family = 'projectile';

  const supportsRoleStrip =
    !isActorBase &&
    !isThrownMine &&
    (fireType === 'power' || fireType === 'arrow' || isAirstrike);
  const supportsRolePicker =
    !isActorBase &&
    !isThrownMine &&
    (fireType === 'power' || isAirstrike);

  return {
    family,
    isBeam,
    isMelee,
    isAirstrike,
    isTeleport,
    isHitscan,
    isDrop,
    isFlame,
    isArmageddon,
    isSpecialTool,
    isArrow,
    isThrownMine,
    isActorBase,
    supportsRoleStrip,
    supportsRolePicker,
  };
}
