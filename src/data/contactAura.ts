import type {
  ContactAuraConfig,
  ContactAuraHitKind,
  ContactAuraTarget,
  WeaponProject,
} from '../types/weapon';
import { fireSequenceMissileActive } from './fireSequence';

/**
 * Hidden in the editor UI until `wfws.sdk` 1.3.0 (`wf-lib/wfws_scripts`) ships
 * in the standard WormBench distribution. Flip to `true` to expose the card.
 */
export const CONTACT_AURA_UI_ENABLED = false;

/** Bulldozer push speed (`0.6 * sqrt(15)`) rounded cleanly for the editor UI. */
export const BULLDOZER_PUSH = 2.32;

export const DEFAULT_CONTACT_AURA: ContactAuraConfig = {
  enabled: false,
  target: 'main',
  radius: 10,
  damage: 1,
  push: BULLDOZER_PUSH,
  lift: 0,
  interval: 1,
  hitCooldown: 0,
  kind: 'prod',
  worms: true,
  mines: true,
  crates: true,
  oil: true,
  actors: true,
  spareShooter: true,
};

export const CONTACT_AURA_TARGETS: {
  id: ContactAuraTarget;
  label: string;
  hint: string;
}[] = [
  { id: 'main', label: 'Main round', hint: 'Only the primary projectile carries the aura' },
  { id: 'bit', label: 'Cluster bits', hint: 'Only child cluster fragments carry the aura' },
  { id: 'all', label: 'Every round', hint: 'Primary projectile and all cluster fragments carry the aura' },
];

export const CONTACT_AURA_KINDS: {
  id: ContactAuraHitKind;
  label: string;
  hint: string;
}[] = [
  { id: 'prod', label: 'Prod', hint: 'Neutral script shove: pushes without gun/fire side effects' },
  { id: 'bullet', label: 'Bullet', hint: 'Hitscan bullet hit kind' },
  { id: 'drill', label: 'Drill', hint: 'Pneumatic Drill hit kind' },
  { id: 'fire', label: 'Fire', hint: 'Flame kind: oil drums and crates ignite as with flame weapons' },
  { id: 'arrow', label: 'Arrow', hint: 'Longbow arrow hit kind' },
  { id: 'taze', label: 'Taze', hint: 'Electrical hit: arms px.electric so hit worms play the shocking pose' },
];

export function supportsContactAura(project: WeaponProject): boolean {
  return (
    project.fireType === 'power' ||
    (project.fireType === 'cursor' &&
      !project.teleport &&
      !!project.airstrike?.enabled &&
      (project.airstrike.payload?.kind ?? 'missile') === 'missile') ||
    fireSequenceMissileActive(project)
  );
}

const VALID_TARGET = new Set<ContactAuraTarget>(['main', 'bit', 'all']);
const VALID_KIND = new Set<ContactAuraHitKind>(['prod', 'bullet', 'drill', 'fire', 'arrow', 'taze']);

export function mergeContactAuraConfig(
  raw?: Partial<ContactAuraConfig>,
): ContactAuraConfig {
  const num = (v: unknown, fb: number) =>
    v !== undefined && v !== null && Number.isFinite(Number(v)) ? Number(v) : fb;
  const target: ContactAuraTarget =
    raw?.target && VALID_TARGET.has(raw.target) ? raw.target : DEFAULT_CONTACT_AURA.target;
  const kind: ContactAuraHitKind =
    raw?.kind && VALID_KIND.has(raw.kind) ? raw.kind : DEFAULT_CONTACT_AURA.kind;
  return {
    enabled: !!raw?.enabled,
    target,
    radius: Math.max(0, Math.min(200, num(raw?.radius, DEFAULT_CONTACT_AURA.radius))),
    damage: Math.max(0, Math.min(10000, Math.round(num(raw?.damage, DEFAULT_CONTACT_AURA.damage)))),
    push: Math.max(-40, Math.min(40, num(raw?.push, DEFAULT_CONTACT_AURA.push))),
    lift: Math.max(-30, Math.min(30, num(raw?.lift, DEFAULT_CONTACT_AURA.lift))),
    interval: Math.max(1, Math.min(250, Math.round(num(raw?.interval, DEFAULT_CONTACT_AURA.interval)))),
    hitCooldown: Math.max(0, Math.min(500, Math.round(num(raw?.hitCooldown, DEFAULT_CONTACT_AURA.hitCooldown)))),
    kind,
    worms: raw?.worms !== false,
    mines: raw?.mines !== false,
    crates: raw?.crates !== false,
    oil: raw?.oil !== false,
    actors: raw?.actors !== false,
    spareShooter: raw?.spareShooter !== false,
  };
}
