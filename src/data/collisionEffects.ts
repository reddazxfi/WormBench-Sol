import type {
  CollisionEffectConfig,
  CollisionMask,
  CollisionScope,
  CollisionTriggersConfig,
  ExplosionEffectConfig,
  WeaponProject,
} from '../types/weapon';
import { actorBaseActive } from './actorBase';
import { TARGET_WORMBENCH_1_0 } from './targetVersion';
import { takeoverMissileActive } from './airstrike';
import { DEFAULT_EXPLOSION_EFFECT } from './explosionPresets';
import { fireSequenceMissileActive } from './fireSequence';

export const DEFAULT_COLLISION_IMPACT: ExplosionEffectConfig = {
  ...DEFAULT_EXPLOSION_EFFECT,
  enabled: true,
  mode: 'effect',
  target: 'all',
  sound: 'none',
  damageType: 'blast',
  poisonPower: 0,
  preset: 'custom',
  radius: 24,
  thickness: 10,
  core: 0,
  noise: 0.6,
  duration: 12,
  fade: 0.65,
  grow: 1.5,
  live: 14,
  segments: 24,
  ellipseX: 1,
  ellipseY: 1,
  rebuffer: false,
  smoke: false,
  waExplosion: false,
  rainbow: false,
  fireSpawn: {
    enabled: false,
    count: 5,
    durationMs: 2000,
    damage: 1,
    upPower: 40,
    vy: -3.2,
  },
};

export const DEFAULT_COLLISION_EFFECT: CollisionEffectConfig = {
  enabled: false,
  scope: 'main',
  triggers: {
    land: true,
    worms: true,
    objects: false,
  },
  limit: 5,
  keepSpeedPct: 85,
  minSpeed: 0.35,
  impact: { ...DEFAULT_COLLISION_IMPACT },
  spawnClusters: {
    enabled: false,
    count: 1,
  },
};

const VALID_SCOPES = new Set<CollisionScope>(['main', 'clusters', 'both']);

const numOr = (v: unknown, fb: number) =>
  v !== undefined && v !== null && Number.isFinite(Number(v)) ? Number(v) : fb;

export function mergeCollisionImpactConfig(
  raw?: Partial<ExplosionEffectConfig> | null,
): ExplosionEffectConfig {
  const base = { ...DEFAULT_COLLISION_IMPACT };
  const merged = raw ? { ...base, ...raw } : base;
  return {
    ...merged,
    enabled: raw?.enabled ?? base.enabled,
    mode: 'effect',
    target: 'all',
    damageType: 'blast',
    poisonPower: 0,
    excludeOwner: false,
    waExplosion: !!merged.waExplosion,
    fireSpawn: {
      enabled: false,
      count: 5,
      durationMs: 2000,
      damage: 1,
      upPower: 40,
      vy: -3.2,
      ...(base.fireSpawn ?? {}),
      ...(raw?.fireSpawn ?? {}),
    },
    sound:
      merged.sound === 'default' ||
      merged.sound === 'none' ||
      (typeof merged.sound === 'number' && Number.isFinite(merged.sound))
        ? merged.sound
        : 'none',
  };
}

export function mergeCollisionEffectConfig(
  raw?: Partial<CollisionEffectConfig> | null,
): CollisionEffectConfig {
  const scope: CollisionScope =
    raw?.scope && VALID_SCOPES.has(raw.scope) ? raw.scope : DEFAULT_COLLISION_EFFECT.scope;
  const triggers: CollisionTriggersConfig = {
    land: raw?.triggers?.land ?? DEFAULT_COLLISION_EFFECT.triggers.land,
    worms: raw?.triggers?.worms ?? DEFAULT_COLLISION_EFFECT.triggers.worms,
    objects: raw?.triggers?.objects ?? DEFAULT_COLLISION_EFFECT.triggers.objects,
  };
  const rawClusters = raw?.spawnClusters;
  const clusterCount = Math.max(
    1,
    Math.min(40, Math.round(numOr(rawClusters?.count, DEFAULT_COLLISION_EFFECT.spawnClusters.count))),
  );
  return {
    enabled: !!raw?.enabled,
    scope,
    triggers,
    limit: Math.max(0, Math.min(50, Math.round(numOr(raw?.limit, DEFAULT_COLLISION_EFFECT.limit)))),
    keepSpeedPct: Math.max(
      0,
      Math.min(200, Math.round(numOr(raw?.keepSpeedPct, DEFAULT_COLLISION_EFFECT.keepSpeedPct))),
    ),
    minSpeed: Math.max(
      0,
      Math.min(20, Math.round(numOr(raw?.minSpeed, DEFAULT_COLLISION_EFFECT.minSpeed) * 100) / 100),
    ),
    impact: mergeCollisionImpactConfig(raw?.impact),
    spawnClusters: {
      enabled: !!rawClusters?.enabled,
      count: clusterCount,
    },
  };
}

/**
 * Missile families that WA creates as slot-owned `MissileEntity` instances,
 * so `wa.on.missile_contact(..., { weapons = { ctx.id } })` delivers their
 * contacts. Excludes native air strikes (no weapon slot on bombs), placed/thrown
 * mines, actor bases, canisters, melee, beams, hitscan guns, sprays, and specials.
 */
export function supportsCollisionEffect(project: WeaponProject): boolean {
  if (TARGET_WORMBENCH_1_0) return false;
  if (project.canister) return false;
  if (project.melee?.enabled) return false;
  if (project.mineLaunch?.enabled) return false;
  if (actorBaseActive(project)) return false;
  return (
    project.fireType === 'power' ||
    (project.fireType === 'drop' && !!project.body?.fuse) ||
    takeoverMissileActive(project) ||
    fireSequenceMissileActive(project)
  );
}

type CollisionBoolKey = Exclude<keyof CollisionMask, 'extra_bits'>;

const WORM_KEYS: CollisionBoolKey[] = [
  'worms_normal',
  'worms_acting',
  'worms_jumping',
  'worms_roping',
  'worms_frozen',
  'worms_frozen_moving',
];

const OBJECT_ENDS_KEYS: CollisionBoolKey[] = [
  'objects',
  'crates',
  'donor_cards',
  'mines',
  'graves',
  'missiles',
  'arrows',
];

const OBJECT_BOUNCE_KEYS: CollisionBoolKey[] = [
  'objects',
  'crates',
  'donor_cards',
  'mines',
  'graves',
];

/**
 * Builds the `bounce.hits` mask required for `triggers` on top of any existing
 * donor/edited mask, ensuring targets we bounce off don't pass through.
 */
export function applyCollisionBounceHits(
  base: CollisionMask | undefined,
  triggers: CollisionTriggersConfig,
): CollisionMask {
  const next: CollisionMask = { ...(base ?? {}) };
  if (triggers.land) {
    next.land = true;
  }
  if (triggers.worms) {
    delete next.worms;
    for (const k of WORM_KEYS) next[k] = true;
  }
  if (triggers.objects) {
    for (const k of OBJECT_BOUNCE_KEYS) next[k] = true;
  }
  return next;
}

/**
 * Strips any contact-ending targets that the Impact card bounces off, so WA
 * does not detonate the round before it can bounce.
 */
export function applyCollisionEndsOnContact(
  base: CollisionMask | undefined,
  triggers: CollisionTriggersConfig,
): CollisionMask {
  const next: CollisionMask = { ...(base ?? {}) };
  if (triggers.land) {
    delete next.land;
  }
  if (triggers.worms) {
    delete next.worms;
    for (const k of WORM_KEYS) delete next[k];
  }
  if (triggers.objects) {
    for (const k of OBJECT_ENDS_KEYS) delete next[k];
  }
  return next;
}
