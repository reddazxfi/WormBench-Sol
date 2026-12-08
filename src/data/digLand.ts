import type { DigLandConfig, DigLandTarget, WeaponProject } from '../types/weapon';
import { fireSequenceMissileActive } from './fireSequence';

export const DEFAULT_DIG_LAND: DigLandConfig = {
  enabled: false,
  target: 'main',
  radius: 14,
  every: 1,
  delay: 0,
};

export const DIG_LAND_TARGETS: {
  id: DigLandTarget;
  label: string;
  hint: string;
}[] = [
  {
    id: 'main',
    label: 'Main round',
    hint: 'Only the primary projectile carves terrain',
  },
  {
    id: 'bit',
    label: 'Cluster bits',
    hint: 'Only spawned cluster fragments carve terrain',
  },
  {
    id: 'all',
    label: 'Every round',
    hint: 'Primary projectile and all cluster fragments carve terrain',
  },
];

const VALID_TARGET = new Set<DigLandTarget>(['main', 'bit', 'all']);

const numOr = (v: unknown, fb: number) =>
  v !== undefined && v !== null && Number.isFinite(Number(v)) ? Number(v) : fb;

export function mergeDigLandConfig(
  raw?: Partial<DigLandConfig> | null,
): DigLandConfig {
  const target: DigLandTarget =
    raw?.target && VALID_TARGET.has(raw.target) ? raw.target : DEFAULT_DIG_LAND.target;
  return {
    enabled: !!raw?.enabled,
    target,
    radius: Math.max(1, Math.min(200, Math.round(numOr(raw?.radius, DEFAULT_DIG_LAND.radius)))),
    every: Math.max(1, Math.min(250, Math.round(numOr(raw?.every, DEFAULT_DIG_LAND.every)))),
    delay: Math.max(0, Math.min(250, Math.round(numOr(raw?.delay, DEFAULT_DIG_LAND.delay)))),
  };
}

/** Flying projectiles (including air strike bombs and fire-sequence missiles) can carve terrain on flight frames. */
export function supportsDigLand(project: WeaponProject): boolean {
  if (project.canister) return false;
  if (project.melee?.enabled) return false;
  return (
    project.fireType === 'power' ||
    (project.fireType === 'drop' && !!project.body?.fuse) ||
    (project.fireType === 'cursor' &&
      !project.teleport &&
      !!project.airstrike?.enabled &&
      (project.airstrike.payload?.kind ?? 'missile') === 'missile') ||
    fireSequenceMissileActive(project)
  );
}
