import type { WeaponProject } from '../types/weapon';
import { takeoverMissileActive } from './airstrike';
import { fireSequenceMissileActive } from './fireSequence';
import { supportsMineLaunch } from './mineLaunch';
import { actorBaseActive } from './actorBase';

/** A missile or placed/thrown mine family has entities for `wa.on.missile_frame` or `fx.tracker` to sample. */
export function supportsRibbonTrail(project: WeaponProject): boolean {
  if (project.canister) return false;
  return (
    project.fireType === 'power' ||
    project.fireType === 'drop' ||
    takeoverMissileActive(project) ||
    fireSequenceMissileActive(project) ||
    (!!project.mineLaunch?.enabled && supportsMineLaunch(project)) ||
    actorBaseActive(project)
  );
}

/**
 * WA blasts a thrown/launched missile and a placed/thrown mine. A native strike's
 * bombs are created from the strike's own record copy, not a weapon slot, so
 * the claim's `on_explode` never runs for them; Lua airstrike takeover and
 * `wf-lib/wfws_firing` launch missiles through this claim's `projectile` table so
 * `on_explode` runs, and thrown mines track detonation via `wa.mines`.
 */
export function supportsExplosionEffect(project: WeaponProject): boolean {
  if (project.canister) return false;
  return (
    project.fireType === 'power' ||
    project.fireType === 'drop' ||
    project.fireType === 'beam' ||
    takeoverMissileActive(project) ||
    fireSequenceMissileActive(project) ||
    (!!project.mineLaunch?.enabled && supportsMineLaunch(project)) ||
    actorBaseActive(project)
  );
}

/** A missile or mine: WA blasts it, so `on_explode` runs. */
export function supportsExplosionSound(project: WeaponProject): boolean {
  return supportsExplosionEffect(project) && project.fireType !== 'beam';
}

/**
 * `on_fire` is WA's fire dispatch, so the launch WAV needs nothing but a weapon
 * WA actually fires. A melee claim does fire now (a ghost shot WA ends the turn
 * for), but a launch WAV rides an `on_fire` hook, and giving a melee one would
 * put a hand-written body in front of the ghost it needs WA to build. Its swing
 * sounds the strikes instead (`melee.hitSound` / `missSound`).
 */
export function supportsLaunchSound(project: WeaponProject): boolean {
  return project.fireType !== 'melee';
}

/** Only a round WA flies has `wa.on.missile_frame` samples to tick against. */
export function supportsIntervalSound(project: WeaponProject): boolean {
  if (project.canister) return false;
  return (
    project.fireType === 'power' ||
    (project.fireType === 'drop' && !!project.body.fuse) ||
    takeoverMissileActive(project) ||
    fireSequenceMissileActive(project)
  );
}
