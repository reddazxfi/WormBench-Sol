import type { WeaponProject } from '../types/weapon';
import { stockDonor } from './stockDonors';
import { TARGET_WORMBENCH_1_0 } from './targetVersion';

/**
 * Whether this record is one WA places or throws as a herd (`fires.type = 2`).
 *
 * The editor's `fireType` alone cannot tell: Sheep and Dynamite are thrown
 * records with a missile body, so they load as `power`. The donor's decoded
 * `fires.herd` says the record is the placed family, and a `.wep` baseline
 * carries the same field.
 */
export function supportsHerding(project: WeaponProject): boolean {
  if (TARGET_WORMBENCH_1_0) return false;
  if (project.fireType === 'drop') return true;
  const baseline = project.useWepFile ? project.wepBaseline : project.donorBaseline;
  if (baseline?.recordOverrides?.['fires.herd'] !== undefined) return true;
  return stockDonor(project.based_on)?.recordOverrides?.['fires.herd'] !== undefined;
}

/**
 * `fires.herd` as the engine accepts it: `true` or `false`.
 *
 * An older bundle stored the record's herd count here (`herd = 3`), and the
 * engine refuses the whole install for it: `fires.herd is true or false, got
 * Integer(3)`. Any nonzero or non-empty value means on, so a project or an
 * import that still carries the count keeps its herd instead of failing.
 */
export function herdFlag(value: unknown): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : undefined;
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    return !(text === '' || text === '0' || text === 'false');
  }
  return true;
}
