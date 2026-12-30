import type {
  BeamArtStyle,
  BeamDepthBand,
  BeamPathKind,
  ContactAuraBeamConfig,
  ContactAuraConfig,
  ContactAuraExplosionAt,
  ContactAuraExplosionConfig,
  ContactAuraExplosionMode,
  ContactAuraHitKind,
  ContactAuraTarget,
  WeaponProject,
} from '../types/weapon';
import { fireSequenceMissileActive } from './fireSequence';
import { actorBaseActive } from './actorBase';

/**
 * Controls visibility of the Contact Aura card in the editor UI (`wfws.sdk`
 * `wf-lib/wfws_scripts`).
 */
export const CONTACT_AURA_UI_ENABLED = true;

/** Bulldozer push speed (`0.6 * sqrt(15)`) rounded cleanly for the editor UI. */
export const BULLDOZER_PUSH = 2.32;

export const DEFAULT_CONTACT_AURA_EXPLOSION: ContactAuraExplosionConfig = {
  enabled: false,
  mode: 'explode',
  at: 'target',
  damage: 25,
  radius: 32,
  pushPct: 100,
  terrainRadius: 0,
  id: 100,
  below: true,
  skipDirectHit: false,
};

export const DEFAULT_CONTACT_AURA_BEAM: ContactAuraBeamConfig = {
  enabled: false,
  artStyle: 'classic',
  path: 'jagged',
  points: 12,
  noise: 10,
  bulge: 18,
  growFrames: 2,
  holdFrames: 4,
  fadeFrames: 10,
  coreWidth: 5,
  glowWidth: 14,
  glowAlpha: 0.55,
  color: '#5ad7ff',
  rainbow: false,
  flicker: true,
  tipOrb: true,
  depth: 'FRONT',
};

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
  onlyWhenMoving: false,
  explosion: { ...DEFAULT_CONTACT_AURA_EXPLOSION },
  beam: { ...DEFAULT_CONTACT_AURA_BEAM },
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

/** Placed mine (`fireType === 'drop'` without timer fuse) tracked via `on_place` + `AURA.attach_mine`. */
export function isContactAuraMine(project: WeaponProject): boolean {
  return project.fireType === 'drop' && !project.body?.fuse;
}

export function supportsContactAura(project: WeaponProject): boolean {
  return (
    project.fireType === 'power' ||
    project.fireType === 'drop' ||
    (project.fireType === 'cursor' &&
      !project.teleport &&
      !!project.airstrike?.enabled &&
      (project.airstrike.payload?.kind ?? 'missile') === 'missile') ||
    fireSequenceMissileActive(project) ||
    actorBaseActive(project)
  );
}

const VALID_TARGET = new Set<ContactAuraTarget>(['main', 'bit', 'all']);
const VALID_KIND = new Set<ContactAuraHitKind>(['prod', 'bullet', 'drill', 'fire', 'arrow', 'taze']);
const VALID_EXP_MODE = new Set<ContactAuraExplosionMode>(['explode', 'blast']);
const VALID_EXP_AT = new Set<ContactAuraExplosionAt>(['target', 'source']);
const VALID_BEAM_STYLE = new Set<BeamArtStyle>(['classic', 'soft', 'plasma']);
const VALID_BEAM_PATH = new Set<BeamPathKind>(['straight', 'arc', 'jagged']);
const VALID_BEAM_DEPTH = new Set<BeamDepthBand>(['OBJECTS', 'EFFECTS', 'FRONT']);

const numOr = (v: unknown, fb: number) =>
  v !== undefined && v !== null && Number.isFinite(Number(v)) ? Number(v) : fb;

export function mergeContactAuraExplosion(
  raw?: Partial<ContactAuraExplosionConfig>,
): ContactAuraExplosionConfig {
  const mode: ContactAuraExplosionMode =
    raw?.mode && VALID_EXP_MODE.has(raw.mode) ? raw.mode : DEFAULT_CONTACT_AURA_EXPLOSION.mode;
  const at: ContactAuraExplosionAt =
    raw?.at && VALID_EXP_AT.has(raw.at) ? raw.at : DEFAULT_CONTACT_AURA_EXPLOSION.at;
  return {
    enabled: !!raw?.enabled,
    mode,
    at,
    damage: Math.max(0, Math.min(10000, Math.round(numOr(raw?.damage, DEFAULT_CONTACT_AURA_EXPLOSION.damage)))),
    radius: Math.max(1, Math.min(8192, numOr(raw?.radius, DEFAULT_CONTACT_AURA_EXPLOSION.radius))),
    pushPct: Math.max(0, Math.min(1000, Math.round(numOr(raw?.pushPct, DEFAULT_CONTACT_AURA_EXPLOSION.pushPct)))),
    terrainRadius: Math.max(0, Math.min(200, Math.round(numOr(raw?.terrainRadius, DEFAULT_CONTACT_AURA_EXPLOSION.terrainRadius)))),
    id: Math.max(0, Math.min(10000, Math.round(numOr(raw?.id, DEFAULT_CONTACT_AURA_EXPLOSION.id)))),
    below: raw?.below !== false,
    skipDirectHit: !!raw?.skipDirectHit,
  };
}

export function mergeContactAuraBeam(
  raw?: Partial<ContactAuraBeamConfig>,
): ContactAuraBeamConfig {
  const artStyle: BeamArtStyle =
    raw?.artStyle && VALID_BEAM_STYLE.has(raw.artStyle) ? raw.artStyle : DEFAULT_CONTACT_AURA_BEAM.artStyle;
  const path: BeamPathKind =
    raw?.path && VALID_BEAM_PATH.has(raw.path) ? raw.path : DEFAULT_CONTACT_AURA_BEAM.path;
  const depth: BeamDepthBand =
    raw?.depth && VALID_BEAM_DEPTH.has(raw.depth) ? raw.depth : DEFAULT_CONTACT_AURA_BEAM.depth;
  const color = typeof raw?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
    ? raw.color
    : DEFAULT_CONTACT_AURA_BEAM.color;
  return {
    enabled: !!raw?.enabled,
    artStyle,
    path,
    points: Math.max(2, Math.min(32, Math.round(numOr(raw?.points, DEFAULT_CONTACT_AURA_BEAM.points)))),
    noise: Math.max(0, Math.min(40, numOr(raw?.noise, DEFAULT_CONTACT_AURA_BEAM.noise))),
    bulge: Math.max(-80, Math.min(80, numOr(raw?.bulge, DEFAULT_CONTACT_AURA_BEAM.bulge))),
    growFrames: Math.max(0, Math.min(20, Math.round(numOr(raw?.growFrames, DEFAULT_CONTACT_AURA_BEAM.growFrames)))),
    holdFrames: Math.max(0, Math.min(40, Math.round(numOr(raw?.holdFrames, DEFAULT_CONTACT_AURA_BEAM.holdFrames)))),
    fadeFrames: Math.max(1, Math.min(60, Math.round(numOr(raw?.fadeFrames, DEFAULT_CONTACT_AURA_BEAM.fadeFrames)))),
    coreWidth: Math.max(1, Math.min(30, numOr(raw?.coreWidth, DEFAULT_CONTACT_AURA_BEAM.coreWidth))),
    glowWidth: Math.max(0, Math.min(60, numOr(raw?.glowWidth, DEFAULT_CONTACT_AURA_BEAM.glowWidth))),
    glowAlpha: Math.max(0, Math.min(1, numOr(raw?.glowAlpha, DEFAULT_CONTACT_AURA_BEAM.glowAlpha))),
    color,
    rainbow: !!raw?.rainbow,
    flicker: raw?.flicker !== false,
    tipOrb: raw?.tipOrb !== false,
    depth,
  };
}

export function mergeContactAuraConfig(
  raw?: Partial<ContactAuraConfig>,
): ContactAuraConfig {
  const target: ContactAuraTarget =
    raw?.target && VALID_TARGET.has(raw.target) ? raw.target : DEFAULT_CONTACT_AURA.target;
  const kind: ContactAuraHitKind =
    raw?.kind && VALID_KIND.has(raw.kind) ? raw.kind : DEFAULT_CONTACT_AURA.kind;
  return {
    enabled: !!raw?.enabled,
    target,
    radius: Math.max(0, Math.min(200, numOr(raw?.radius, DEFAULT_CONTACT_AURA.radius))),
    damage: Math.max(0, Math.min(10000, Math.round(numOr(raw?.damage, DEFAULT_CONTACT_AURA.damage)))),
    push: Math.max(-40, Math.min(40, numOr(raw?.push, DEFAULT_CONTACT_AURA.push))),
    lift: Math.max(-30, Math.min(30, numOr(raw?.lift, DEFAULT_CONTACT_AURA.lift))),
    interval: Math.max(1, Math.min(250, Math.round(numOr(raw?.interval, DEFAULT_CONTACT_AURA.interval)))),
    hitCooldown: Math.max(0, Math.min(500, Math.round(numOr(raw?.hitCooldown, DEFAULT_CONTACT_AURA.hitCooldown)))),
    kind,
    worms: raw?.worms !== false,
    mines: raw?.mines !== false,
    crates: raw?.crates !== false,
    oil: raw?.oil !== false,
    actors: raw?.actors !== false,
    spareShooter: raw?.spareShooter !== false,
    onlyWhenMoving: !!raw?.onlyWhenMoving,
    explosion: mergeContactAuraExplosion(raw?.explosion),
    beam: mergeContactAuraBeam(raw?.beam),
  };
}
