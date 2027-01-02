import type {
  ArmageddonBeamRules,
  ArmageddonConfig,
  ArmageddonMineRules,
  ArmageddonPayloadSlot,
  ArmageddonPayloadSource,
  WeaponProject,
} from '../types/weapon';
import { ARMAGEDDON_SUBTYPE } from './recordSchema';
import { recordField } from '../utils/recordField';

export const ARMAGEDDON_MAX_PAYLOADS = 3;
export const ARMAGEDDON_MAX_CONCURRENT_BEAMS = 24;
export const ARMAGEDDON_STOCK_MINE_ID = 'stock.mine';
export const UTILITY_SUBTYPE = 19;

export const DEFAULT_ARMAGEDDON_MINE_RULES: ArmageddonMineRules = {
  fuse: 400,
  arm: 0,
  damage: 50,
  radius: 48,
  dudProof: false,
  triggered: false,
  terrainKeepSpeedPct: 60,
  gravityPct: 100,
  windPct: 100,
};

export const DEFAULT_ARMAGEDDON_BEAM_RULES: ArmageddonBeamRules = {
  sequenceMode: 'ignore',
  maxSequenceShots: 5,
  penetrationPct: 50,
};

export function createDefaultPayloadSlot(
  id: string,
  source: ArmageddonPayloadSource = 'meteor',
  weaponId = '',
  weight = 100,
): ArmageddonPayloadSlot {
  return {
    id,
    source,
    weaponId,
    weight,
  };
}

export const DEFAULT_ARMAGEDDON: ArmageddonConfig = {
  enabled: false,
  count: 100,
  intervalMs: 166,
  intervalJitterMs: 100,
  startDelayMs: 0,
  spawnHeight: 696,
  marginX: 0,
  angleFromDeg: -45,
  angleToDeg: 45,
  speed: 20,
  speedVariation: 4,
  soundId: 44,
  soundChancePct: 50,
  focusCamera: true,
  cameraShake: true,
  cameraShakePx: 14,
  stopOnTurnEnd: false,
  payloads: [createDefaultPayloadSlot('slot-1', 'meteor', '', 100)],
};

export interface ArmageddonPreset {
  id: string;
  label: string;
  desc: string;
  patch: Partial<ArmageddonConfig>;
}

export const ARMAGEDDON_PRESETS: ArmageddonPreset[] = [
  {
    id: 'stock_rain',
    label: 'Stock Rain',
    desc: '100 meteors across -45 to +45 deg, 166 ms base + 100 ms jitter.',
    patch: {
      count: 100,
      intervalMs: 166,
      intervalJitterMs: 100,
      spawnHeight: 696,
      angleFromDeg: -45,
      angleToDeg: 45,
      speed: 20,
      speedVariation: 4,
      soundId: 44,
      soundChancePct: 50,
    },
  },
  {
    id: 'vertical_barrage',
    label: 'Vertical Barrage',
    desc: 'Tight straight-down bombardment.',
    patch: {
      count: 60,
      intervalMs: 120,
      intervalJitterMs: 40,
      spawnHeight: 696,
      angleFromDeg: -8,
      angleToDeg: 8,
      speed: 24,
      speedVariation: 3,
    },
  },
  {
    id: 'slanted_storm',
    label: 'Slanted Storm',
    desc: 'Sweeping diagonal shower from the upper left.',
    patch: {
      count: 80,
      intervalMs: 110,
      intervalJitterMs: 60,
      spawnHeight: 696,
      angleFromDeg: 20,
      angleToDeg: 55,
      speed: 22,
      speedVariation: 4,
    },
  },
  {
    id: 'minegeddon',
    label: 'Minegeddon',
    desc: 'Heavy rain of armed mines with quick fuse and bounce.',
    patch: {
      count: 35,
      intervalMs: 220,
      intervalJitterMs: 120,
      spawnHeight: 696,
      angleFromDeg: -30,
      angleToDeg: 30,
      speed: 14,
      speedVariation: 4,
      payloads: [
        {
          id: 'slot-1',
          source: 'stock',
          weaponId: ARMAGEDDON_STOCK_MINE_ID,
          weight: 100,
          mineRules: {
            fuse: 1200,
            arm: 0,
            damage: 50,
            radius: 48,
            dudProof: true,
            triggered: true,
            terrainKeepSpeedPct: 70,
            gravityPct: 100,
            windPct: 100,
          },
        },
      ],
    },
  },
  {
    id: 'mixed_chaos',
    label: 'Mixed Chaos',
    desc: 'Balanced mix of meteors, grenades, and bouncing mines.',
    patch: {
      count: 50,
      intervalMs: 180,
      intervalJitterMs: 100,
      spawnHeight: 696,
      angleFromDeg: -40,
      angleToDeg: 40,
      speed: 18,
      speedVariation: 5,
      payloads: [
        createDefaultPayloadSlot('slot-1', 'meteor', '', 50),
        createDefaultPayloadSlot('slot-2', 'stock', 'stock.grenade', 30),
        {
          id: 'slot-3',
          source: 'stock',
          weaponId: ARMAGEDDON_STOCK_MINE_ID,
          weight: 20,
          mineRules: { ...DEFAULT_ARMAGEDDON_MINE_RULES, triggered: false, dudProof: true },
        },
      ],
    },
  },
];

function clampNum(val: unknown, fallback: number, lo: number, hi: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

export function cloneArmageddonPayload(slot: ArmageddonPayloadSlot): ArmageddonPayloadSlot {
  return {
    ...slot,
    mineRules: slot.mineRules ? { ...slot.mineRules } : undefined,
    beamRules: slot.beamRules ? { ...slot.beamRules } : undefined,
    inlineBeam: slot.inlineBeam
      ? {
          ...slot.inlineBeam,
          beam: {
            ...slot.inlineBeam.beam,
            targets: { ...slot.inlineBeam.beam.targets },
            chargeSound: { ...slot.inlineBeam.beam.chargeSound },
            launchSound: { ...slot.inlineBeam.beam.launchSound },
            impactSound: { ...slot.inlineBeam.beam.impactSound },
            ...(slot.inlineBeam.beam.fire ? { fire: { ...slot.inlineBeam.beam.fire } } : {}),
            ...(slot.inlineBeam.beam.preBuffer ? { preBuffer: { ...slot.inlineBeam.beam.preBuffer } } : {}),
            ...(slot.inlineBeam.beam.impactBurst ? { impactBurst: { ...slot.inlineBeam.beam.impactBurst } } : {}),
          },
          ...(slot.inlineBeam.explosionEffect ? { explosionEffect: { ...slot.inlineBeam.explosionEffect } } : {}),
        }
      : undefined,
  };
}

export function cloneArmageddonConfig(cfg: ArmageddonConfig): ArmageddonConfig {
  return {
    ...cfg,
    payloads: cfg.payloads.map(cloneArmageddonPayload),
  };
}

export function mergeArmageddonConfig(
  raw?: Partial<ArmageddonConfig> | null,
): ArmageddonConfig {
  const src = raw ?? {};
  const angleFromDeg = clampNum(src.angleFromDeg, DEFAULT_ARMAGEDDON.angleFromDeg, -75, 75);
  const angleToDeg = clampNum(src.angleToDeg, DEFAULT_ARMAGEDDON.angleToDeg, -75, 75);
  const rawPayloads =
    Array.isArray(src.payloads) && src.payloads.length > 0
      ? src.payloads.slice(0, ARMAGEDDON_MAX_PAYLOADS)
      : DEFAULT_ARMAGEDDON.payloads;
  const payloads = rawPayloads.map((p, i) => ({
    id: p.id || `slot-${i + 1}`,
    source: (p.source === 'bundle' || p.source === 'stock' ? p.source : 'meteor') as ArmageddonPayloadSource,
    weaponId: p.weaponId ?? '',
    weight: Math.max(0, Math.round(clampNum(p.weight, 100, 0, 1000))),
    speedScale: p.speedScale !== undefined ? clampNum(p.speedScale, 1, 0.1, 3) : undefined,
    overridePower: p.overridePower !== undefined ? clampNum(p.overridePower, 0, 0, 200) : undefined,
    overrideFuse: p.overrideFuse !== undefined ? clampNum(p.overrideFuse, 0, 0, 60000) : undefined,
    overrideClusterCount:
      p.overrideClusterCount !== undefined
        ? Math.round(clampNum(p.overrideClusterCount, 0, 0, 50))
        : undefined,
    overrideClusterPower:
      p.overrideClusterPower !== undefined
        ? Math.round(clampNum(p.overrideClusterPower, 0, 0, 200))
        : undefined,
    overrideClusterFuse:
      p.overrideClusterFuse !== undefined
        ? Math.round(clampNum(p.overrideClusterFuse, 0, 0, 60000))
        : undefined,
    mineRules: p.mineRules ? { ...p.mineRules } : undefined,
    beamRules: p.beamRules ? { ...p.beamRules } : undefined,
    inlineBeam: p.inlineBeam
      ? {
          ...p.inlineBeam,
          beam: { ...p.inlineBeam.beam },
          ...(p.inlineBeam.explosionEffect ? { explosionEffect: { ...p.inlineBeam.explosionEffect } } : {}),
        }
      : undefined,
  }));

  return {
    enabled: src.enabled === true,
    count: Math.round(clampNum(src.count, DEFAULT_ARMAGEDDON.count, 1, 300)),
    intervalMs: Math.round(clampNum(src.intervalMs, DEFAULT_ARMAGEDDON.intervalMs, 20, 2000)),
    intervalJitterMs: Math.round(clampNum(src.intervalJitterMs, DEFAULT_ARMAGEDDON.intervalJitterMs, 0, 1000)),
    startDelayMs: Math.round(clampNum(src.startDelayMs, DEFAULT_ARMAGEDDON.startDelayMs ?? 0, 0, 10000)),
    spawnHeight: Math.round(clampNum(src.spawnHeight, DEFAULT_ARMAGEDDON.spawnHeight, 64, 1500)),
    marginX: Math.round(clampNum(src.marginX, DEFAULT_ARMAGEDDON.marginX ?? 0, 0, 600)),
    angleFromDeg: Math.min(angleFromDeg, angleToDeg),
    angleToDeg: Math.max(angleFromDeg, angleToDeg),
    speed: clampNum(src.speed, DEFAULT_ARMAGEDDON.speed, 1, 60),
    speedVariation: clampNum(src.speedVariation, DEFAULT_ARMAGEDDON.speedVariation, 0, 30),
    soundId: Math.round(clampNum(src.soundId, DEFAULT_ARMAGEDDON.soundId, 0, 200)),
    soundChancePct: Math.round(clampNum(src.soundChancePct, DEFAULT_ARMAGEDDON.soundChancePct, 0, 100)),
    focusCamera: src.focusCamera !== false,
    cameraShake: src.cameraShake !== false,
    cameraShakePx: Math.round(clampNum(src.cameraShakePx, DEFAULT_ARMAGEDDON.cameraShakePx ?? 14, 1, 48)),
    stopOnTurnEnd: src.stopOnTurnEnd === true,
    payloads,
  };
}

/** Whether the weapon is a scripted turn utility (`utility.effect = "scripted"`). */
export function isScriptedUtility(project: WeaponProject): boolean {
  if (project.fireType !== 'special') return false;
  if (Number(project.specialSubtype) !== UTILITY_SUBTYPE) return false;
  const eff = recordField(project, 'utility.effect', undefined);
  return eff === 'scripted' || eff === undefined;
}

/** Whether Custom Armageddon controls belong on this weapon. */
export function supportsCustomArmageddon(project: WeaponProject): boolean {
  if (project.armageddon?.enabled) return true;
  if (project.fireType !== 'special') return false;
  return Number(project.specialSubtype) === ARMAGEDDON_SUBTYPE || Number(project.specialSubtype) === UTILITY_SUBTYPE;
}

/** Whether Custom Armageddon Lua takeover is active on this weapon. */
export function customArmageddonActive(project: WeaponProject): boolean {
  return project.armageddon?.enabled === true;
}

export type ArmageddonPayloadKind = 'missile' | 'mine' | 'beam' | 'unsupported';

export interface ArmageddonPayloadClassification {
  kind: ArmageddonPayloadKind;
  label: string;
  warnings: string[];
}

/**
 * Classifies a sibling bundle weapon (or stock ID) for use as a falling
 * Armageddon payload and generates per-slot adaptation warnings describing
 * every change made relative to the original weapon.
 */
export function classifyArmageddonWeapon(weapon: WeaponProject): ArmageddonPayloadClassification {
  const warnings: string[] = [];

  if (weapon.fireType === 'beam') {
    const seqCount = weapon.fireSequence?.enabled ? Math.max(1, weapon.fireSequence.count ?? 1) : 1;
    warnings.push(
      'Adapted for sky fire: forces Hurts Owner = true (spare_shooter = false), disables live worm aim, and reverse-traces from sky spawnpoint to water for 50% range penetration.',
    );
    if (seqCount > 5) {
      warnings.push(
        `Fire Sequence capped: original fires ${seqCount} shots, Armageddon caps sky beam sequences at 5 shots per spawn (or ignores sequence if set).`,
      );
    } else if (seqCount > 1) {
      warnings.push(
        `Fire Sequence notice: original fires ${seqCount} shots. Set Sequence Mode to "Keep (capped at 5)" or "Ignore" below.`,
      );
    }
    const hasOnFire =
      (weapon.enableCustomLua && /\bon_fire\s*=/.test(weapon.customLuaSnippet || '')) ||
      weapon.carriedLua?.hooks?.some((h) => h.key === 'on_fire' && !h.disabled);
    if (hasOnFire) {
      warnings.push('Original weapon on_fire hook is bypassed; only its beam visuals, hurt layer, and impact settings are copied.');
    }
    return { kind: 'beam', label: 'Beam', warnings };
  }

  if (weapon.fireType === 'drop' && !weapon.body?.fuse) {
    warnings.push(
      'Spawned via wa.mines.spawn using mine record settings plus Minegeddon rules (1.1 triggered / terrain_keep_speed_pct supported).',
    );
    const hasMineHook =
      (weapon.enableCustomLua && /\b(on_place|on_proximity)\s*=/.test(weapon.customLuaSnippet || '')) ||
      weapon.carriedLua?.hooks?.some((h) => (h.key === 'on_place' || h.key === 'on_proximity') && !h.disabled);
    if (hasMineHook) {
      warnings.push('Custom on_place and on_proximity Lua hooks on the original mine do not run for Armageddon drops.');
    }
    return { kind: 'mine', label: 'Mine', warnings };
  }

  if (
    weapon.fireType === 'power' ||
    (weapon.fireType === 'drop' && !!weapon.body?.fuse) ||
    weapon.fireType === 'hitscan' && !!weapon.fireSequence?.enabled
  ) {
    const hasOnFire =
      (weapon.enableCustomLua && /\bon_fire\s*=/.test(weapon.customLuaSnippet || '')) ||
      weapon.carriedLua?.hooks?.some((h) => h.key === 'on_fire' && !h.disabled);
    if (hasOnFire) {
      warnings.push(
        'Launched via wa.weapons.launch (added to mod.toml launches): original on_fire triggers are bypassed while flight art, trails, and on_explode still run.',
      );
    } else {
      warnings.push(
        'Launched via wa.weapons.launch (added to mod.toml launches): flight art, trails, and on_explode run as authored.',
      );
    }
    if (weapon.fireType === 'hitscan') {
      warnings.push('Only the weapon projectile record is launched; hitscan gun burst timing does not run.');
    }
    return { kind: 'missile', label: 'Missile', warnings };
  }

  return {
    kind: 'unsupported',
    label: 'Unsupported',
    warnings: [
      `"${weapon.name}" (${weapon.fireType}) cannot be launched as an Armageddon payload. Pick a missile, thrown weapon, placed weapon with fuse, mine, or beam.`,
    ],
  };
}

/** Classifies a payload slot against the current pack's sibling weapons. */
export function classifyArmageddonSlot(
  slot: ArmageddonPayloadSlot,
  bundleWeapons: WeaponProject[] = [],
): ArmageddonPayloadClassification {
  if (slot.source === 'meteor') {
    return {
      kind: 'missile',
      label: 'Meteor',
      warnings: [],
    };
  }
  if (slot.source === 'stock') {
    if (slot.weaponId === ARMAGEDDON_STOCK_MINE_ID) {
      return {
        kind: 'mine',
        label: 'Stock Mine',
        warnings: [],
      };
    }
    return {
      kind: 'missile',
      label: 'Stock Missile',
      warnings: [],
    };
  }
  const target = bundleWeapons.find((w) => w.id === slot.weaponId);
  if (!target) {
    if (slot.inlineBeam) {
      return {
        kind: 'beam',
        label: 'Sky beam (inline)',
        warnings: [],
      };
    }
    return {
      kind: 'unsupported',
      label: 'Missing',
      warnings: [
        slot.weaponId
          ? `Bundle weapon "${slot.weaponId}" was not found in this pack.`
          : 'Select a weapon from this bundle.',
      ],
    };
  }
  return classifyArmageddonWeapon(target);
}

/** Computes normalized percentage shares for payload slots (sums to 100 when total > 0). */
export function payloadShares(payloads: ArmageddonPayloadSlot[]): number[] {
  const total = payloads.reduce((sum, p) => sum + Math.max(0, p.weight || 0), 0);
  if (total <= 0) return payloads.map(() => 0);
  return payloads.map((p) => (Math.max(0, p.weight || 0) / total) * 100);
}
