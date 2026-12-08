import type { FlightSwapKey, OwnerRideConfig, WeaponProject } from '../types/weapon';
import { FLIGHT_SWAP_KEYS } from './spriteBuilder';

const VALID_KEYS = new Set<string>(FLIGHT_SWAP_KEYS.map((k) => k.id));

export const DEFAULT_OWNER_RIDE: OwnerRideConfig = {
  enabled: false,
  mode: 'ride',
  visible: true,
  offsetX: 0,
  offsetY: 0,
  terrainGuard: true,
  inheritVelocity: false,
  dismountOnSpace: false,
  dismountKey: 'space',
};

export function mergeOwnerRideConfig(
  raw?: Partial<OwnerRideConfig> | null,
): OwnerRideConfig {
  const rawKey = typeof raw?.dismountKey === 'string' ? raw.dismountKey : '';
  const dismountKey: FlightSwapKey = VALID_KEYS.has(rawKey)
    ? (rawKey as FlightSwapKey)
    : 'space';
  return {
    ...DEFAULT_OWNER_RIDE,
    ...(raw ?? {}),
    mode: raw?.mode === 'teleport' ? 'teleport' : 'ride',
    visible: raw?.visible ?? DEFAULT_OWNER_RIDE.visible,
    offsetX: Number.isFinite(raw?.offsetX) ? Number(raw?.offsetX) : DEFAULT_OWNER_RIDE.offsetX,
    offsetY: Number.isFinite(raw?.offsetY) ? Number(raw?.offsetY) : DEFAULT_OWNER_RIDE.offsetY,
    terrainGuard: raw?.terrainGuard ?? DEFAULT_OWNER_RIDE.terrainGuard,
    inheritVelocity: raw?.inheritVelocity ?? DEFAULT_OWNER_RIDE.inheritVelocity,
    dismountOnSpace: raw?.dismountOnSpace ?? DEFAULT_OWNER_RIDE.dismountOnSpace,
    dismountKey,
  };
}

/** Projectile weapons (excluding canisters and melee) support riding/teleporting. */
export function supportsOwnerRide(project: WeaponProject): boolean {
  if (project.canister) return false;
  if (project.melee?.enabled) return false;
  return project.fireType === 'power';
}
