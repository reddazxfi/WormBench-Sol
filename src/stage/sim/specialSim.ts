import type { WeaponProject } from '../../types/weapon';
import {
  classifyArmageddonSlot,
  mergeArmageddonConfig,
} from '../../data/armageddon';
import { mergeBeamConfig } from '../../data/beam';
import { buildDetachedBeamSimPlan, traceBeamRayFromOrigin, type BeamSimPlan } from './beamSim';
import { recordField } from '../../utils/recordField';
import {
  DEFAULT_STAGE_LAYOUT,
  GROUND_Y,
  LEDGE,
  WALL_TOP_Y,
  WALL_X,
  WORLD_W,
  type StageLayout,
} from '../types';

export interface HitscanRaySample {
  dispatchFrame: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  hitWormId?: number;
}

export interface FlamePuffSample {
  spawnFrame: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
}

export interface MeteorSample {
  spawnFrame: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  impactY: number;
  kind?: 'missile' | 'mine' | 'beam';
  slotIndex?: number;
  weaponId?: string;
  label?: string;
  color?: string;
  blastPower?: number;
  impactFrame?: number;
  impactX?: number;
  points?: { x: number; y: number; vx: number; vy: number }[];
  // Orbital sky beam fields
  dx?: number;
  dy?: number;
  beamRange?: number;
  hitX?: number;
  hitY?: number;
  bufferFrames?: number;
  growFrames?: number;
  holdFrames?: number;
  fadeFrames?: number;
  beamCore?: number;
  beamGlow?: number;
  rainbow?: boolean;
  beamPlan?: BeamSimPlan;
  beamWeapon?: WeaponProject;
}

function hash01(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

const SLOT_COLORS = ['#f97316', '#0ea5e9', '#a855f7'];
const GRAVITY_PX_PER_F2 = 0.24;

function terrainYAt(x: number): number {
  if (x >= LEDGE.x && x <= LEDGE.x + LEDGE.w) return LEDGE.y;
  return GROUND_Y;
}

function traceSkyRay(
  sx: number,
  sy: number,
  dx: number,
  dy: number,
  waterY: number,
  showWall: boolean,
  layout: StageLayout,
): { x: number; y: number } | null {
  if (dy <= 0.05) return null;
  const maxDist = Math.max(0, (waterY - sy) / dy);
  const probe = traceBeamRayFromOrigin(
    { ...mergeBeamConfig(undefined), stopOnTerrain: true, range: Math.max(100, maxDist), width: 10, hurtMode: 'first' },
    sx,
    sy,
    dx,
    dy,
    showWall,
    Math.min(780, maxDist),
    true,
    layout,
  );
  if (probe.hitTerrain || probe.hitWormId !== undefined) {
    return { x: probe.impactX, y: probe.impactY };
  }
  return null;
}

export function buildHitscanRays(
  project: WeaponProject,
  aimDeg: number,
  facing: 1 | -1,
  showWall: boolean,
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): HitscanRaySample[] {
  const shooter = layout.shooter;
  const rays: HitscanRaySample[] = [];
  // Native gun fields. gun.bullets is the number of sequential shots per
  // trigger, gun.burst_size the pellets per shot, and the two spread fields
  // are total cones in degrees. The old preview read invented gun.shots and
  // gun.pellets keys, so every imported firearm showed four generic rays.
  const bullets = Math.max(1, Math.min(50, Math.round(Number(recordField(project, 'gun.bullets', 1)))));
  const pellets = Math.max(1, Math.min(40, Math.round(Number(recordField(project, 'gun.burst_size', 1)))));
  const spreadDeg = Math.max(0, Number(recordField(project, 'gun.spread_deg', 0)));
  const pelletSpreadDeg = Math.max(0, Number(recordField(project, 'gun.burst_spread_deg', 0)));
  // Match WA 3.8.1's gun state machine (`setup_PreFiring` 0x517850 ->
  // `handle_PreFiring` 0x517C04 -> `handle_PostFiring` 0x5182B1): 1 tick in
  // state 0x69 to fire, then at least 1 tick in state 0x6A subtracting 20 ms
  // per tick from `gun.shot_interval_ms` until `<= 0` before returning to 0x69.
  // So 0 ms (Uzi/Minigun) = 2 ticks (40 ms), 63 ms (Burst Rifle) = 5 ticks
  // (100 ms), and 500 ms (Handgun) = 26 ticks (520 ms).
  const shotIntervalMs = Math.max(0, Number(recordField(project, 'gun.shot_interval_ms', 0)));
  const intervalFrames = 1 + (shotIntervalMs <= 0 ? 1 : Math.ceil(shotIntervalMs / 20));

  const hits = recordField(project, 'gun.hits', undefined) as
    | Record<string, boolean>
    | undefined;
  const hitsTerrain = hits ? hits.land !== false : true;
  const hitsWorms = hits
    ? Object.entries(hits).some(([key, value]) => value && key.startsWith('worms'))
    : true;

  for (let s = 0; s < bullets; s += 1) {
    const df = s * intervalFrames;
    for (let p = 0; p < pellets; p += 1) {
      const shotSpread = (hash01(s * 31 + 7) - 0.5) * spreadDeg;
      const pelletAngle =
        pellets > 1
          ? (p / (pellets - 1) - 0.5) * pelletSpreadDeg +
            (hash01(s * 131 + p * 17 + 11) - 0.5) * Math.min(2, pelletSpreadDeg)
          : 0;
      const rad = (-(aimDeg + shotSpread + pelletAngle) * Math.PI) / 180;
      const dx = Math.cos(rad) * facing;
      const dy = Math.sin(rad);
      const x0 = shooter.x + dx * 12;
      const y0 = shooter.y + dy * 12;

      let maxDist = 720;
      if (hitsTerrain && showWall && dx > 0.05) {
        const wd = (WALL_X - x0) / dx;
        const wy = y0 + dy * wd;
        if (wd > 0 && wy >= WALL_TOP_Y && wy <= GROUND_Y) {
          maxDist = Math.min(maxDist, wd);
        }
      }
      if (hitsTerrain && dy > 0.05) {
        const gd = (GROUND_Y - y0) / dy;
        if (gd > 0) maxDist = Math.min(maxDist, gd);
      }

      let hitWormId: number | undefined;
      if (hitsWorms) {
        for (const w of layout.targets) {
          const along = (w.x - x0) * dx + (w.y - y0) * dy;
          const perp = Math.abs((w.x - x0) * -dy + (w.y - y0) * dx);
          if (along > 0 && along < maxDist && perp <= 15) {
            maxDist = along;
            hitWormId = w.id;
          }
        }
      }

      rays.push({
        dispatchFrame: df,
        x0,
        y0,
        x1: x0 + dx * maxDist,
        y1: y0 + dy * maxDist,
        hitWormId,
      });
    }
  }
  return rays;
}

export function buildFlameStream(
  aimDeg: number,
  facing: 1 | -1,
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
): FlamePuffSample[] {
  const shooter = layout.shooter;
  const puffs: FlamePuffSample[] = [];
  const rad = (-aimDeg * Math.PI) / 180;
  const dx = Math.cos(rad) * facing;
  const dy = Math.sin(rad);
  for (let i = 0; i < 40; i += 1) {
    const jitter = (hash01(i * 43 + 9) - 0.5) * 0.22;
    const speed = 7.4 + hash01(i * 19 + 3) * 2.2;
    puffs.push({
      spawnFrame: i,
      x0: shooter.x + dx * 12,
      y0: shooter.y + dy * 12,
      vx: (dx + jitter) * speed,
      vy: (dy + jitter * 0.7) * speed,
    });
  }
  return puffs;
}

export function buildArmageddonMeteors(
  project?: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
  layout: StageLayout = DEFAULT_STAGE_LAYOUT,
  showWall = false,
): MeteorSample[] {
  const cfg = project?.armageddon?.enabled
    ? mergeArmageddonConfig(project.armageddon)
    : null;

  if (!cfg) {
    const meteors: MeteorSample[] = [];
    for (let i = 0; i < 12; i += 1) {
      const x0 = 180 + hash01(i * 53 + 11) * (WORLD_W - 360);
      const vx = -1.6 + (hash01(i * 71 + 5) - 0.5) * 2.4;
      const vy = 7.2 + hash01(i * 29 + 17) * 2.8;
      const impactY = terrainYAt(x0);
      meteors.push({
        spawnFrame: i * 5,
        x0,
        y0: -20,
        vx,
        vy,
        impactY,
        kind: 'missile',
        slotIndex: 0,
        color: '#f97316',
        blastPower: Math.round(Number(recordField(project ?? ({} as WeaponProject), 'armageddon.meteor.explosion.power', 45)) || 45),
      });
    }
    return meteors;
  }

  const siblings = project ? bundleWeapons.filter((w) => w.id !== project.id) : [];
  const totalWeight = cfg.payloads.reduce((s, p) => s + Math.max(0, p.weight || 0), 0);
  const pickSlot = (seed: number): number => {
    if (cfg.payloads.length <= 1 || totalWeight <= 0) return 0;
    const roll = hash01(seed) * totalWeight;
    let acc = 0;
    for (let i = 0; i < cfg.payloads.length; i += 1) {
      acc += Math.max(0, cfg.payloads[i].weight || 0);
      if (roll <= acc) return i;
    }
    return cfg.payloads.length - 1;
  };

  // Show up to 24 representative drops in the stage preview loop so fast
  // barrages remain legible while reflecting real cadence, cone, and weights.
  const previewCount = Math.min(24, Math.max(1, cfg.count));
  const drops: MeteorSample[] = [];
  let timerMs = 0;
  const stageHeight = GROUND_Y;
  const spawnVisualY = -28;
  const scaleHeight = Math.max(160, Math.min(cfg.spawnHeight, 360));

  for (let i = 0; i < previewCount; i += 1) {
    const spawnFrame = Math.round(timerMs / 20);
    const jitter = cfg.intervalJitterMs > 0 ? hash01(i * 97 + 13) * cfg.intervalJitterMs : 0;
    timerMs += cfg.intervalMs + jitter;

    const slotIdx = pickSlot(i * 193 + 29);
    const slot = cfg.payloads[slotIdx];
    const cls = classifyArmageddonSlot(slot, siblings);
    const color = SLOT_COLORS[slotIdx % SLOT_COLORS.length];

    const angleFrac = hash01(i * 53 + 11);
    const deg = cfg.angleFromDeg + (cfg.angleToDeg - cfg.angleFromDeg) * angleFrac;
    const rad = (deg * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = Math.max(0.05, Math.cos(rad));
    const speedScale = slot.speedScale ?? 1;
    const speed = (cfg.speed + hash01(i * 71 + 5) * cfg.speedVariation) * speedScale;
    const vx = dx * speed;
    const vy = dy * speed;
    const targetX = 120 + hash01(i * 131 + 17) * (WORLD_W - 240);
    const x0 = targetX - scaleHeight * (vx / vy);

    if (cls.kind === 'beam') {
      const targetWeapon = siblings.find((w) => w.id === slot.weaponId);
      const beamCfg = mergeBeamConfig(targetWeapon?.beam);
      const range = Math.max(80, Math.min(600, beamCfg.range || 350));
      const pen = Math.max(0, Math.min(100, slot.beamRules?.penetrationPct ?? 50)) / 100;
      let hit = traceSkyRay(x0, spawnVisualY, dx, dy, stageHeight, showWall, layout);
      let bdx = dx;
      let bdy = dy;
      let bx0 = x0;
      for (let attempt = 1; !hit && attempt < 8; attempt += 1) {
        const tx = 120 + hash01(i * 173 + attempt * 31) * (WORLD_W - 240);
        const adeg = cfg.angleFromDeg + (cfg.angleToDeg - cfg.angleFromDeg) * hash01(i * 61 + attempt * 19);
        const arad = (adeg * Math.PI) / 180;
        bdx = Math.sin(arad);
        bdy = Math.max(0.05, Math.cos(arad));
        bx0 = tx - scaleHeight * (bdx / bdy);
        hit = traceSkyRay(bx0, spawnVisualY, bdx, bdy, stageHeight, showWall, layout);
      }
      const hx = hit?.x ?? targetX;
      const hy = hit?.y ?? GROUND_Y;
      const ox = hx - bdx * range * pen;
      const oy = hy - bdy * range * pen;
      const beamWeapon: WeaponProject = targetWeapon ?? {
        ...(project ?? ({} as WeaponProject)),
        beam: beamCfg,
      };
      const beamPlan = buildDetachedBeamSimPlan(beamWeapon, ox, oy, bdx, bdy, showWall, layout, {
        sequenceMode: slot.beamRules?.sequenceMode === 'capped' ? 'capped' : 'ignore',
        maxSequenceShots: slot.beamRules?.maxSequenceShots ?? 5,
      });

      drops.push({
        spawnFrame,
        x0: ox,
        y0: oy,
        vx: bdx,
        vy: bdy,
        impactY: hy,
        kind: 'beam',
        slotIndex: slotIdx,
        weaponId: slot.weaponId,
        label: targetWeapon?.name ?? cls.label,
        color: beamCfg.color || color,
        dx: bdx,
        dy: bdy,
        beamRange: range,
        hitX: beamPlan.primaryRay.impactX,
        hitY: beamPlan.primaryRay.impactY,
        bufferFrames: beamPlan.firstWaitFrames,
        growFrames: beamCfg.growFrames > 0 ? Math.max(1, beamCfg.growFrames) : 0,
        holdFrames: Math.max(2, beamCfg.holdFrames || 8),
        fadeFrames: Math.max(2, beamCfg.fadeFrames || 6),
        beamCore: Math.max(2, Math.min(24, (beamCfg.coreWidth || 14) * 0.35)),
        beamGlow: Math.max(6, Math.min(48, (beamCfg.glowWidth || 28) * 0.45)),
        rainbow: !!beamCfg.rainbow,
        beamPlan,
        beamWeapon,
      });
      continue;
    }

    // Ballistic preview with bounce for missiles & mines.
    const isMine = cls.kind === 'mine';
    const sibling = slot.source === 'bundle' ? siblings.find((w) => w.id === slot.weaponId) : undefined;
    const gravPct = isMine
      ? (slot.mineRules?.gravityPct ?? 100)
      : Number(
          recordField(
            sibling ?? project ?? ({} as WeaponProject),
            sibling ? 'missile.gravity_pct' : 'armageddon.meteor.gravity_pct',
            100,
          ),
        ) || 100;
    const g = GRAVITY_PX_PER_F2 * (gravPct / 100);
    const keepPct = isMine
      ? (slot.mineRules?.terrainKeepSpeedPct ?? 60)
      : sibling
        ? Number(recordField(sibling, 'missile.bounce.terrain_keep_speed_pct', 0))
        : Number(recordField(project ?? ({} as WeaponProject), 'armageddon.meteor.bounce.terrain_keep_speed_pct', 75));
    const bounceEnabled = isMine || (sibling ? sibling.action === 'bounce' : project?.action === 'bounce');
    const keep = bounceEnabled ? Math.max(0.15, Math.min(0.95, (keepPct || 60) / 100)) : 0;
    const fuseFrames = isMine
      ? Math.max(10, Math.round((slot.mineRules?.fuse ?? 1200) / 20))
      : Math.max(10, Math.round((slot.overrideFuse ?? 1800) / 20));
    const blastPower = isMine
      ? (slot.mineRules?.damage ?? 50)
      : (slot.overridePower ?? 45);

    const points: { x: number; y: number; vx: number; vy: number }[] = [];
    let px = x0;
    let py = spawnVisualY;
    let pvx = vx * 0.55;
    let pvy = vy * 0.55;
    let impactFrame = 150;
    let impactX = targetX;
    let impactY = terrainYAt(targetX);
    let bounced = 0;

    for (let t = 0; t < 160; t += 1) {
      points.push({ x: px, y: py, vx: pvx, vy: pvy });
      pvy += g;
      px += pvx;
      py += pvy;
      const ground = terrainYAt(px);
      if (py >= ground) {
        py = ground;
        if (bounceEnabled && bounced < 3 && Math.abs(pvy) > 1.2 && t < fuseFrames) {
          pvy = -Math.abs(pvy) * keep;
          pvx *= Math.max(0.4, keep);
          bounced += 1;
        } else {
          impactFrame = t;
          impactX = px;
          impactY = ground;
          break;
        }
      }
      if (isMine && slot.mineRules?.triggered && t >= fuseFrames) {
        impactFrame = t;
        impactX = px;
        impactY = py;
        break;
      }
    }

    drops.push({
      spawnFrame,
      x0,
      y0: spawnVisualY,
      vx: vx * 0.55,
      vy: vy * 0.55,
      impactY,
      impactX,
      impactFrame,
      points,
      kind: isMine ? 'mine' : 'missile',
      slotIndex: slotIdx,
      weaponId: slot.weaponId,
      label: sibling?.name ?? cls.label,
      color,
      blastPower,
    });
  }

  return drops;
}
