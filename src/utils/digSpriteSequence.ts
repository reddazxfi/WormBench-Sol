/**
 * Native digging walks the record's `dig` sprite chain: `dive_sprite` while the
 * bit is still dropping, then `sprite_1..3` as it chews through terrain. The
 * stock Mole Bomb is the reference (158 dive, 159 and 160 digging), but the
 * editor should not assume those exact ids: every donor can carry its own.
 */
import type { DigActionConfig, WeaponProject } from '../types/weapon';

/**
 * The native dig chain that belongs to the active projectile. A cluster bit
 * carries its own `clustlet.dig` block, and imported Mole Bombs keep the
 * 158/159/160 chain there while `digConfig` stays at its zeroed default. Read
 * the bit chain first so the stage and Hold preview show the mole, not the
 * sheep the bit happens to fly on.
 */
export function effectiveDigConfig(
  project: Pick<WeaponProject, 'digConfig' | 'body'> | undefined,
): DigActionConfig | undefined {
  if (!project) return undefined;
  const cluster = project.body?.clustlet;
  const clusterDig = cluster?.dig;
  const clusterIds = digSpriteIds(clusterDig);
  const ownIds = digSpriteIds(project.digConfig);
  if (clusterIds.length > 0 && (cluster?.bit_action === 'dig' || ownIds.length === 0)) {
    return clusterDig;
  }
  return project.digConfig;
}

/** The nonzero sprites of a dig chain, in play order, without duplicates. */
export function digSpriteIds(config: DigActionConfig | undefined): number[] {
  if (!config) return [];
  const ids = [config.dive_sprite, config.sprite_1, config.sprite_2, config.sprite_3];
  const out: number[] = [];
  for (const id of ids) {
    const value = Number(id);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (!out.includes(value)) out.push(value);
  }
  return out;
}

/**
 * The dig sprite for a tick after the bit first touches terrain. The chain is
 * spread over the native dig window (about 24 ticks) so a three-sprite donor
 * reads 158, 159, 160 in that order instead of flashing only the dive pose.
 */
export function digSpriteIdAt(config: DigActionConfig | undefined, tick: number): number | undefined {
  const ids = digSpriteIds(config);
  if (ids.length === 0) return undefined;
  const at = Math.max(0, Math.floor(Number.isFinite(tick) ? tick : 0));
  const phase = Math.max(3, Math.ceil(24 / ids.length));
  return ids[Math.min(ids.length - 1, Math.floor(at / phase))];
}