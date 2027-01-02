import type { AirstrikeConfig, WeaponProject } from '../../types/weapon';
import { nativeAirstrikeConfig } from '../../data/airstrike';
import { bitActionOf } from '../../data/spriteBuilder';
import { decodeRecordId, stockSpriteName } from '../../data/stockSprites';
import { recordField } from '../recordField';

export interface AirstrikeTakeoverAssessment {
  eligible: boolean;
  recommended: boolean;
  reasons: string[];
  suggestedDonor: string;
}

export interface AirstrikeTakeoverResult {
  project: WeaponProject;
  applied: boolean;
  assessment: AirstrikeTakeoverAssessment;
}

/**
 * Assess whether a cursor air strike should fall back from WA's native strike
 * record to Lua airstrike takeover (`wfws_airstrike.lua`).
 *
 * Native WA air strikes have several hard limits: they drop `dig` / `roam`
 * wiring on the primary payload and cluster bits, pin `homing` targets to the
 * sky drop point, ignore `cluster_homing_sprite`, never bind launched rounds to
 * `ctx.id` (so Sprite Builder flight sheets cannot classify them), and never
 * fire `on_explode`, trails, or custom explosion/interval WAV hooks.
 */
export function assessAirstrikeTakeover(project: WeaponProject): AirstrikeTakeoverAssessment {
  const eligible =
    project.fireType === 'cursor' && !project.teleport && !project.airstrike?.enabled;
  const bitAction = bitActionOf(project);
  const reasons: string[] = [];

  if (project.action === 'dig') {
    reasons.push('primary payload uses dig (native air strike misses mole dig wiring)');
  }
  if (project.action === 'homing') {
    reasons.push(
      'primary payload uses homing (native air strike pins homing target to sky drop point; takeover homes toward click)',
    );
  }
  if (project.action === 'roam') {
    reasons.push('primary payload uses roam (native air strike drops animal roam wiring)');
  }
  if (project.burst === 'clusters' && bitAction === 'dig') {
    reasons.push(
      'cluster bits use dig (native air strike +0x14 slab cannot wire cluster dig)',
    );
  }
  if (project.burst === 'clusters' && bitAction === 'homing') {
    reasons.push(
      'cluster bits use homing (native air strike cannot map cluster_homing_sprite or homing bits reliably)',
    );
  }
  if (project.burst === 'clusters' && bitAction === 'roam') {
    reasons.push(
      'cluster bits use roam (native air strike cannot wire roaming cluster bits)',
    );
  }
  if (project.packArt?.cluster_homing_sprite?.file) {
    reasons.push(
      'custom cluster_homing_sprite art is ignored on native air strikes',
    );
  }
  if (
    project.missileSprite?.enabled ||
    project.bitFlight?.mode === 'builder' ||
    Object.keys(project.behaviorArt ?? {}).length > 0
  ) {
    reasons.push(
      'Sprite Builder flight/behavior art requires airstrike takeover because native strike missiles never map to ctx.id',
    );
  }
  if (
    project.customSounds?.explosionEnabled ||
    project.customSounds?.intervalEnabled ||
    project.explosionEffect?.enabled ||
    project.ribbonTrail?.enabled ||
    project.emitter?.enabled ||
    project.terrainStamp?.enabled ||
    project.digLand?.enabled ||
    project.collisionEffect?.enabled
  ) {
    reasons.push(
      'custom Lua FX/audio hooks (on_explode, trails, emitter, stamp, dig land, collision, or WAVs) cannot fire on native air strikes',
    );
  }

  let suggestedDonor = 'bazooka';
  if (project.action === 'dig') suggestedDonor = 'mole_bomb';
  else if (project.action === 'homing') suggestedDonor = 'homing_missile';
  else if (project.action === 'roam') suggestedDonor = 'sheep';
  else if (project.burst === 'clusters') suggestedDonor = 'cluster_bomb';
  else if (project.body?.fuse) suggestedDonor = 'grenade';

  return {
    eligible,
    recommended: eligible && reasons.length > 0,
    reasons,
    suggestedDonor,
  };
}

/**
 * Convert an eligible native cursor air strike to Lua airstrike takeover
 * (`wfws_airstrike.lua`) when recommended by `assessAirstrikeTakeover` or when
 * `opts.force` is true. Preserves `strike.plane_sound`, transfers any custom
 * `packArt.strike_plane` sheet into `airstrike.plane.sheet`, keeps
 * `stopOnTurnEnd = false`, and selects an appropriate `projectileDonor`.
 */
export function applyAirstrikeTakeover(
  project: WeaponProject,
  opts?: { force?: boolean },
): AirstrikeTakeoverResult {
  const assessment = assessAirstrikeTakeover(project);
  if (!assessment.eligible || (!assessment.recommended && !opts?.force)) {
    return { project, applied: false, assessment };
  }

  const cfg: AirstrikeConfig = nativeAirstrikeConfig(project);
  cfg.stopOnTurnEnd = false;
  cfg.direction = cfg.entry.mode === 'payload' ? 'none' : 'arrows';

  const planeSound = Number(recordField(project, 'strike.plane_sound', 0));
  if (Number.isFinite(planeSound) && planeSound > 0) {
    cfg.plane.soundEnter = { id: Math.round(planeSound) };
  }

  const nextPackArt = { ...(project.packArt ?? {}) };
  const planeArt = nextPackArt.strike_plane;
  if (planeArt?.file) {
    cfg.plane.spriteMode = 'custom';
    cfg.plane.sheet = {
      file: planeArt.file,
      fileName: planeArt.fileName ?? planeArt.file.name,
      previewUrl: planeArt.previewUrl,
    };
    cfg.plane.frames = planeArt.frames || 1;
    cfg.plane.fps = planeArt.fps || 15;
    cfg.plane.play = planeArt.play === 'pingpong' ? 'pingpong' : 'loop';
    delete nextPackArt.strike_plane;
  } else if (cfg.entry.mode !== 'payload' && !cfg.plane.stockSprite) {
    const rawPlaneId = Number(recordField(project, 'strike.plane', 87));
    const decoded = Number.isFinite(rawPlaneId) ? decodeRecordId(rawPlaneId).id : 87;
    cfg.plane.stockSprite = stockSpriteName(decoded) || 'airjetg';
  }

  if (cfg.payload.kind === 'missile') {
    cfg.payload.projectileDonor = assessment.suggestedDonor;
  }

  return {
    project: {
      ...project,
      airstrike: cfg,
      packArt: nextPackArt,
    },
    applied: true,
    assessment,
  };
}
