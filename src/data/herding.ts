import type { WeaponProject } from '../types/weapon';
import { stockDonor } from './stockDonors';

/**
 * Whether this record is one WA places or throws as a herd (`fires.type = 2`).
 *
 * The editor's `fireType` alone cannot tell: Sheep and Dynamite are thrown
 * records with a missile body, so they load as `power`. The donor's decoded
 * `fires.herd` says the record is the placed family, and a `.wep` baseline
 * carries the same field.
 */
export function supportsHerding(project: WeaponProject): boolean {
  if (project.fireType === 'drop') return true;
  const baseline = project.useWepFile ? project.wepBaseline : project.donorBaseline;
  if (baseline?.recordOverrides?.['fires.herd'] !== undefined) return true;
  return stockDonor(project.based_on)?.recordOverrides?.['fires.herd'] !== undefined;
}
