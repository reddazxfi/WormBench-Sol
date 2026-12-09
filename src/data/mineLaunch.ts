import type { MineLaunchConfig, MineLaunchFuseStart, WeaponProject } from '../types/weapon';

/** Stock `stock.mine` record defaults (`stockDonor('mine').body`). */
export const DEFAULT_ARM_MS = 4000;
export const DEFAULT_FUSE_MS = 3000;
export const DEFAULT_PROXIMITY = 48;
export const DEFAULT_DAMAGE = 50;
export const DEFAULT_KEEP_PCT = 100;

export interface MineLaunchPreset {
  id: string;
  label: string;
  hint: string;
  patch: Partial<MineLaunchConfig>;
}

export const MINE_LAUNCH_PRESETS: MineLaunchPreset[] = [
  {
    id: 'default_mine',
    label: 'Default Mine',
    hint: 'Stock mine timing, radius, and blast (arm 4000 ms, fuse 3000 ms, 48 px, 50 dmg).',
    patch: {
      speed: 14,
      scaleByPower: false,
      standoff: 20,
      offsetX: 0,
      offsetY: -3,
      fuseStart: 'record',
      armMs: DEFAULT_ARM_MS,
      fuseMs: DEFAULT_FUSE_MS,
      proximity: DEFAULT_PROXIMITY,
      damage: DEFAULT_DAMAGE,
      dudProof: false,
      terrainKeepSpeedPct: DEFAULT_KEEP_PCT,
    },
  },
  {
    id: 'uzi_mine',
    label: 'Uzi Mine',
    hint: 'Fast, low-fuse short-arm mine rounds for hitscan bursts.',
    patch: {
      speed: 20,
      scaleByPower: false,
      standoff: 16,
      offsetX: 0,
      offsetY: -3,
      fuseStart: 'land',
      armMs: 1000,
      fuseMs: 2000,
      proximity: 36,
      damage: 15,
      dudProof: false,
      terrainKeepSpeedPct: 80,
    },
  },
];

/**
 * A weapon that can fire stock `MineEntity` rounds through `wa.mines.spawn`:
 * - `power` (e.g. Mine Launcher) and `hitscan` (e.g. Mine Uzi): `on_fire`
 *   replaces WA's stock shot cleanly, keeping full crosshair aim and power bar
 *   with zero extra mine dropped at the feet.
 * - `drop` without a body fuse (stock mine): WA still drops its own mine at
 *   the worm's feet before `on_fire` runs, so this adds an aimed thrown mine
 *   per shot on top.
 */
export function supportsMineLaunch(project: WeaponProject): boolean {
  if (project.fireType === 'power') return !project.canister && !project.melee?.enabled;
  if (project.fireType === 'hitscan') return !project.melee?.enabled;
  if (project.fireType === 'drop') return !project.body.fuse && !project.canister;
  return false;
}

/**
 * Initial card values for a weapon whose `project.mineLaunch` has not been
 * saved yet. A `drop` mine seeds timers, radius, and blast from its own record;
 * `power` / `hitscan` weapons come from the stock mine donor defaults, never the
 * gun body's zeros.
 */
export function seedMineLaunchFor(project: WeaponProject): MineLaunchConfig {
  if (project.fireType !== 'drop') return { ...DEFAULT_MINE_LAUNCH };
  return {
    ...DEFAULT_MINE_LAUNCH,
    armMs: clampInt(Number(project.body.arm_delay_ms ?? DEFAULT_ARM_MS), 0, 60000),
    fuseMs: clampInt(Number(project.body.trigger_delay_ms ?? DEFAULT_FUSE_MS), 0, 60000),
    proximity: clampInt(Number(project.body.proximity ?? DEFAULT_PROXIMITY), 1, 1000),
    damage: clampInt(Number(project.body.damage ?? DEFAULT_DAMAGE), 0, 1000),
  };
}

export const DEFAULT_MINE_LAUNCH: MineLaunchConfig = {
  enabled: false,
  speed: 14,
  scaleByPower: false,
  standoff: 20,
  offsetX: 0,
  offsetY: -3,
  fuseStart: 'record',
  armMs: DEFAULT_ARM_MS,
  fuseMs: DEFAULT_FUSE_MS,
  proximity: DEFAULT_PROXIMITY,
  damage: DEFAULT_DAMAGE,
  dudProof: false,
  terrainKeepSpeedPct: DEFAULT_KEEP_PCT,
};

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(Number(value))));
}

function normalizeFuseStart(value: unknown): MineLaunchFuseStart {
  return value === 'trigger' || value === 'land' || value === 'record' ? value : 'record';
}

/**
 * The launch card with every field filled in from its default. Zero IS a real
 * value here (`arm = 0` is a mine armed at once), so every read is `??`,
 * never `||`.
 */
export function mergeMineLaunchConfig(config: MineLaunchConfig | undefined): MineLaunchConfig {
  const src: Partial<MineLaunchConfig> = config ?? {};
  return {
    ...DEFAULT_MINE_LAUNCH,
    ...src,
    enabled: src.enabled === true,
    speed: Math.max(0, Number(src.speed ?? DEFAULT_MINE_LAUNCH.speed)),
    scaleByPower: src.scaleByPower ?? DEFAULT_MINE_LAUNCH.scaleByPower,
    standoff: Math.max(0, Number(src.standoff ?? DEFAULT_MINE_LAUNCH.standoff)),
    offsetX: Number(src.offsetX ?? DEFAULT_MINE_LAUNCH.offsetX),
    offsetY: Number(src.offsetY ?? DEFAULT_MINE_LAUNCH.offsetY),
    fuseStart: normalizeFuseStart(src.fuseStart),
    armMs: clampInt(src.armMs ?? DEFAULT_MINE_LAUNCH.armMs, 0, 60000),
    fuseMs: clampInt(src.fuseMs ?? DEFAULT_MINE_LAUNCH.fuseMs, 0, 60000),
    proximity: clampInt(src.proximity ?? DEFAULT_MINE_LAUNCH.proximity, 1, 1000),
    damage: clampInt(src.damage ?? DEFAULT_MINE_LAUNCH.damage, 0, 1000),
    dudProof: src.dudProof === true,
    terrainKeepSpeedPct: clampInt(
      src.terrainKeepSpeedPct ?? DEFAULT_MINE_LAUNCH.terrainKeepSpeedPct,
      0,
      1000,
    ),
  };
}
