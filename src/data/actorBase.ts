import type {
  ActorAiActiveOn,
  ActorAiAggroOn,
  ActorAiConfig,
  ActorAiDirMode,
  ActorAiEngageMode,
  ActorAiMode,
  ActorAiVertMode,
  ActorAiWallAction,
  ActorArtConfig,
  ActorArtRotMode,
  ActorArtStateSpec,
  ActorBaseConfig,
  ActorBodyShape,
  ActorGrabMode,
  ActorHitByConfig,
  ActorHitsConfig,
  ActorLayer,
  ActorMapFacing,
  ActorMapPlacementConfig,
  ActorMapTeam,
  ActorPhysicsProfile,
  ActorPushedByConfig,
  ActorSoundsConfig,
  ActorStateKey,
  WeaponProject,
} from '../types/weapon';
import { stockDonor } from './stockDonors';
import { DEFAULT_ROAM_TILT } from './spriteBuilder';
import { TARGET_WORMBENCH_1_0 } from './targetVersion';

export const DEFAULT_ACTOR_HITS: ActorHitsConfig = {
  land: true,
  worms: false,
  mines: false,
  crates: false,
  objects: true,
  missiles: false,
};

export const DEFAULT_ACTOR_HIT_BY: ActorHitByConfig = {
  worms: true,
  missiles: true,
  arrows: true,
  mines: true,
  actors: true,
  bullets: true,
  melee: true,
  fire: true,
  dragon_ball: true,
  blasts: true,
};

export const DEFAULT_ACTOR_PUSHED_BY: ActorPushedByConfig = {
  worms: 1,
  missiles: 1,
  arrows: 1,
  mines: 1,
  actors: 1,
};

export const DEFAULT_ACTOR_AI: ActorAiConfig = {
  mode: 'none',
  walkEveryMin: 35,
  walkEveryMax: 100,
  walkDurationMin: 30,
  walkDurationMax: 80,
  walkSpeed: 2,
  stepHeight: 4,
  direction: 'weighted',
  rightBias: 50,
  onWall: 'jump',
  jumpAngleDeg: 25,
  jumpSpeed: 6,
  edgeJumpAngleDeg: 0,
  edgeJumpSpeed: 0,
  jumpVx: 2.0,
  jumpVy: -4.8,
  moveEveryMin: 20,
  moveEveryMax: 55,
  moveDurationMin: 30,
  moveDurationMax: 70,
  speedX: 2.6,
  speedY: 2.0,
  dirY: 'weighted',
  upBias: 45,
  upWeight: 0.72,
  downWeight: 1.15,
  damping: 0.94,
  hoverBob: 0.3,
  waterClearance: 28,
  activeOn: 'always',
  senseEvery: 5,
  detectRadius: 220,
  los: false,
  aggroOn: 'moved',
  alertTicks: 0,
  maxHomeDist: 400,
  maxChaseDist: 440,
  maxChaseTicks: 160,
  chaseSpeed: 0,
  chaseGain: 0,
  giveupCooldown: 140,
  rehomeAfterTicks: 250,
  engageMode: 'none',
  triggerRadius: 26,
  orbitRadius: 34,
  orbitSpeed: 3.2,
  orbitTicks: 100,
  thenExplode: true,
  standoffMin: 90,
  standoffMax: 160,
};

export const DEFAULT_ACTOR_ART: ActorArtConfig = {
  rot: 'upright',
  turnRate: 1.0,
  tiltUp: 25,
  tiltDown: 25,
  tiltRest: 90,
  offsetX: 0,
  offsetY: 0,
  states: {},
};

export const DEFAULT_ACTOR_SOUNDS: ActorSoundsConfig = {
  detect: undefined,
  chase: undefined,
  chaseEvery: 15,
  walk: undefined,
  walkEvery: 14,
  jump: undefined,
  hurt: undefined,
  die: undefined,
};

export const ACTOR_MAP_TEAMS: ActorMapTeam[] = [
  'Neutral',
  'Red',
  'Blue',
  'Green',
  'Yellow',
  'Purple',
  'Cyan',
];

export const ACTOR_MAP_FACINGS: ActorMapFacing[] = ['auto', 'left', 'right'];

export const ACTOR_MAP_CLEAR_WITH: string[] = ['', 'bees', 'sentries', 'mines', 'drums', 'magnets'];

export const DEFAULT_ACTOR_MAP_PLACEMENT: ActorMapPlacementConfig = {
  enabled: !TARGET_WORMBENCH_1_0,
  kindId: '',
  label: '',
  category: 'Actors',
  description: '',
  health: null,
  team: 'Neutral',
  facing: 'auto',
  clearWith: '',
};

export const DEFAULT_ACTOR_BASE: ActorBaseConfig = {
  enabled: false,
  spriteMode: 'custom',
  spriteFrames: 1,
  spriteFps: 10,
  loop: true,
  origin: 'bottom',
  scale: 1,
  teamColorMod: true,
  physics: 'gravity',
  gravity: 1,
  persist: true,
  drown: true,
  grab: 'object',
  magnetic: 0,
  bodyShape: 'worm',
  bodyLayer: 'object',
  hits: { ...DEFAULT_ACTOR_HITS },
  hitByAll: true,
  hitBy: { ...DEFAULT_ACTOR_HIT_BY },
  pushedBy: { ...DEFAULT_ACTOR_PUSHED_BY },
  stampMask: false,
  maskRope: false,
  planterIgnore: true,
  speed: 4,
  scaleByPower: false,
  standoff: 16,
  offsetX: 0,
  offsetY: 0,
  health: 50,
  lifetimeTicks: 0,
  explodeOnDeath: true,
  deathDamage: 50,
  includeTouchedStub: false,
  includeContactStub: false,
  sleepIdle: false,
  collectsCrates: false,
};

export interface ActorBasePreset {
  id: string;
  label: string;
  hint: string;
  patch: Partial<ActorBaseConfig>;
}

export const ACTOR_BASE_PRESETS: ActorBasePreset[] = [
  {
    id: 'sentry_turret',
    label: 'Sentry / Turret',
    hint: 'Grounded turret base (bottom origin, 50 HP, team tint, planter passage, blasts on death).',
    patch: {
      spriteMode: 'custom',
      origin: 'bottom',
      teamColorMod: true,
      physics: 'gravity',
      gravity: 1,
      persist: true,
      drown: true,
      grab: 'object',
      bodyShape: 'worm',
      bodyLayer: 'object',
      hits: { land: true, worms: false, mines: false, crates: false, objects: true, missiles: false },
      hitByAll: false,
      hitBy: {
        worms: false,
        missiles: true,
        arrows: true,
        mines: true,
        actors: true,
        bullets: true,
        melee: true,
        fire: true,
        dragon_ball: true,
        blasts: true,
      },
      stampMask: true,
      maskRope: false,
      planterIgnore: true,
      speed: 2,
      scaleByPower: false,
      standoff: 16,
      offsetX: 0,
      offsetY: 0,
      health: 50,
      lifetimeTicks: 0,
      explodeOnDeath: true,
      deathDamage: 50,
      sleepIdle: true,
    },
  },
  {
    id: 'floating_drone',
    label: 'Floating Drone / Bee',
    hint: 'Gravity-free flying actor (center origin, 25 HP, hits worms and land, projectile grab).',
    patch: {
      spriteMode: 'custom',
      origin: 'center',
      teamColorMod: true,
      physics: 'flying',
      gravity: 0,
      persist: true,
      drown: true,
      grab: 'projectile',
      bodyShape: 'missile',
      bodyLayer: 'object',
      hits: { land: true, worms: true, mines: false, crates: false, objects: false, missiles: false },
      hitByAll: true,
      hitBy: { ...DEFAULT_ACTOR_HIT_BY },
      stampMask: false,
      maskRope: false,
      planterIgnore: false,
      speed: 10,
      scaleByPower: true,
      standoff: 20,
      offsetX: 0,
      offsetY: -4,
      health: 25,
      lifetimeTicks: 0,
      explodeOnDeath: true,
      deathDamage: 25,
      includeTouchedStub: true,
      includeContactStub: true,
      sleepIdle: false,
    },
  },
  {
    id: 'mine_deployable',
    label: 'Mine-Physics Deployable',
    hint: 'Uses WA native mine physics (rebound, slope settling, friction) with custom HP and death blast.',
    patch: {
      spriteMode: 'custom',
      origin: 'center',
      teamColorMod: false,
      physics: 'mine',
      gravity: 1,
      persist: true,
      drown: true,
      grab: 'object',
      bodyShape: 'missile',
      bodyLayer: 'object',
      hits: { land: true, worms: true, mines: false, crates: true, objects: true, missiles: false },
      hitByAll: true,
      hitBy: { ...DEFAULT_ACTOR_HIT_BY },
      stampMask: false,
      maskRope: false,
      planterIgnore: true,
      speed: 12,
      scaleByPower: true,
      standoff: 20,
      offsetX: 0,
      offsetY: -3,
      health: 30,
      lifetimeTicks: 0,
      explodeOnDeath: true,
      deathDamage: 45,
      sleepIdle: false,
    },
  },
  {
    id: 'solid_prop',
    label: 'Solid Platform / Prop',
    hint: 'Indestructible terrain-stamped prop (0 HP, walk-grid mask, rope catches, survives blasts).',
    patch: {
      spriteMode: 'custom',
      origin: 'bottom',
      teamColorMod: false,
      physics: 'gravity',
      gravity: 1,
      persist: true,
      drown: false,
      grab: 'none',
      bodyShape: 'worm',
      bodyLayer: 'object',
      hits: { land: true, worms: false, mines: false, crates: false, objects: true, missiles: false },
      hitByAll: false,
      hitBy: {
        worms: false,
        missiles: false,
        arrows: false,
        mines: false,
        actors: false,
        bullets: false,
        melee: false,
        fire: false,
        dragon_ball: false,
        blasts: false,
      },
      stampMask: true,
      maskRope: true,
      planterIgnore: true,
      speed: 0,
      scaleByPower: false,
      standoff: 18,
      offsetX: 0,
      offsetY: 0,
      health: 0,
      lifetimeTicks: 0,
      explodeOnDeath: false,
      deathDamage: 0,
      sleepIdle: true,
    },
  },
  {
    id: 'walking_guard',
    label: 'Walking Guard AI',
    hint: TARGET_WORMBENCH_1_0
      ? 'Patrolling grounded unit using a custom PNG/GIF strip, weighted walk intervals, wall turnaround, and moved-target aggro.'
      : 'Patrolling grounded unit using native worm sprites, weighted walk intervals, wall turnaround, and moved-target aggro.',
    patch: {
      spriteMode: TARGET_WORMBENCH_1_0 ? 'custom' : 'none',
      origin: 'center',
      teamColorMod: true,
      physics: 'gravity',
      gravity: 1,
      persist: true,
      drown: true,
      grab: 'object',
      bodyShape: 'worm',
      bodyLayer: 'object',
      hits: { land: true, worms: false, mines: false, crates: false, objects: true, missiles: false },
      hitByAll: true,
      hitBy: { ...DEFAULT_ACTOR_HIT_BY },
      stampMask: false,
      maskRope: false,
      planterIgnore: true,
      speed: 3,
      scaleByPower: false,
      standoff: 16,
      offsetX: 0,
      offsetY: 0,
      health: 40,
      lifetimeTicks: 0,
      explodeOnDeath: true,
      deathDamage: 35,
      sleepIdle: false,
      ai: {
        ...DEFAULT_ACTOR_AI,
        mode: 'walk',
        walkSpeed: 2,
        stepHeight: 4,
        direction: 'weighted',
        rightBias: 70,
        onWall: 'jump',
        jumpAngleDeg: 25,
        jumpSpeed: 6,
        edgeJumpAngleDeg: 0,
        edgeJumpSpeed: 0,
        aggroOn: 'moved',
        detectRadius: 210,
        engageMode: 'explode',
        triggerRadius: 32,
      },
      art: {
        ...DEFAULT_ACTOR_ART,
        rot: 'upright',
        turnRate: 1.0,
        states: TARGET_WORMBENCH_1_0
          ? {}
          : {
              idle: { sprite: 'wbrth1', frames: 20, fps: 14 },
              walk: { sprite: 'wwalk', frames: 15, fps: 20 },
              jump: { sprite: 'wflylnk', frames: 7, fps: 25 },
              chase: { sprite: 'wwalk', frames: 15, fps: 25 },
            },
      },
    },
  },
  {
    id: 'bee_drone_ai',
    label: 'Flying Bee Drone AI',
    hint: 'Gravity-free flier with asymmetric climb weight, home range limits, smooth turning, orbit attack, and blast.',
    patch: {
      spriteMode: 'custom',
      origin: 'center',
      teamColorMod: true,
      physics: 'flying',
      gravity: 0,
      persist: true,
      drown: true,
      grab: 'projectile',
      bodyShape: 'worm',
      bodyLayer: 'object',
      hits: { land: true, worms: true, mines: false, crates: false, objects: false, missiles: false },
      hitByAll: true,
      hitBy: { ...DEFAULT_ACTOR_HIT_BY },
      stampMask: false,
      maskRope: false,
      planterIgnore: true,
      speed: 7,
      scaleByPower: false,
      standoff: 18,
      offsetX: 0,
      offsetY: -4,
      health: 25,
      lifetimeTicks: 0,
      explodeOnDeath: true,
      deathDamage: 35,
      sleepIdle: false,
      ai: {
        ...DEFAULT_ACTOR_AI,
        mode: 'fly',
        aggroOn: 'moved',
        detectRadius: 235,
        maxHomeDist: 410,
        maxChaseDist: 440,
        maxChaseTicks: 150,
        rehomeAfterTicks: 250,
        engageMode: 'orbit',
        orbitRadius: 42,
        orbitTicks: 55,
        thenExplode: true,
      },
      art: {
        ...DEFAULT_ACTOR_ART,
        rot: 'roam',
        turnRate: 0.25,
      },
    },
  },
];

export function supportsActorBase(project: WeaponProject): boolean {
  if (project.canister || project.melee?.enabled) return false;
  return project.fireType === 'power' || project.fireType === 'hitscan' || project.fireType === 'drop';
}

export function actorBaseActive(project: WeaponProject): boolean {
  return !!project.actorBase?.enabled && supportsActorBase(project);
}

function clampNum(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clampInt(value: number, min: number, max: number): number {
  return Math.round(clampNum(value, min, max));
}

function normalizePhysics(v: unknown): ActorPhysicsProfile {
  return v === 'flying' || v === 'mine' || v === 'gravity' ? v : 'gravity';
}

function normalizeBodyShape(v: unknown): ActorBodyShape {
  return v === 'sprite' || v === 'mask_png' || v === 'worm' || v === 'missile' || v === 'none'
    ? v
    : 'worm';
}

function normalizeGrab(v: unknown): ActorGrabMode {
  return v === 'object' || v === 'worm' || v === 'projectile' || v === 'none' ? v : 'object';
}

function normalizeLayer(v: unknown): ActorLayer {
  return v === 'missile' || v === 'object' ? v : 'object';
}

const ACTOR_STATE_KEYS: ActorStateKey[] = ['idle', 'walk', 'jump', 'fly', 'chase', 'orbit', 'hurt'];

export function mergeActorAiConfig(raw?: Partial<ActorAiConfig> | null): ActorAiConfig {
  const s = raw ?? {};
  const mode: ActorAiMode =
    s.mode === 'walk' || s.mode === 'fly' || s.mode === 'walk_fly' ? s.mode : 'none';
  const dir: ActorAiDirMode =
    s.direction === 'left' || s.direction === 'right' || s.direction === 'random' ? s.direction : 'weighted';
  const dirY: ActorAiVertMode =
    s.dirY === 'up' || s.dirY === 'down' || s.dirY === 'hover' || s.dirY === 'random' ? s.dirY : 'weighted';
  const onWall: ActorAiWallAction = s.onWall === 'jump' || s.onWall === 'stop' ? s.onWall : 'turn';
  const activeOn: ActorAiActiveOn =
    s.activeOn === 'enemy_turn' || s.activeOn === 'own_turn' || s.activeOn === 'after_retreat'
      ? s.activeOn
      : 'always';
  const aggroOn: ActorAiAggroOn =
    s.aggroOn === 'always' || s.aggroOn === 'turn_owner' || s.aggroOn === 'damaged' ? s.aggroOn : 'moved';
  const engageMode: ActorAiEngageMode =
    s.engageMode === 'explode' || s.engageMode === 'orbit' || s.engageMode === 'dive' || s.engageMode === 'standoff'
      ? s.engageMode
      : 'none';

  const walkEveryMin = clampInt(Number(s.walkEveryMin ?? DEFAULT_ACTOR_AI.walkEveryMin), 0, 1000);
  const walkEveryMax = Math.max(walkEveryMin, clampInt(Number(s.walkEveryMax ?? DEFAULT_ACTOR_AI.walkEveryMax), 0, 1000));
  const walkDurationMin = clampInt(Number(s.walkDurationMin ?? DEFAULT_ACTOR_AI.walkDurationMin), 1, 1000);
  const walkDurationMax = Math.max(walkDurationMin, clampInt(Number(s.walkDurationMax ?? DEFAULT_ACTOR_AI.walkDurationMax), 1, 1000));
  const moveEveryMin = clampInt(Number(s.moveEveryMin ?? DEFAULT_ACTOR_AI.moveEveryMin), 0, 1000);
  const moveEveryMax = Math.max(moveEveryMin, clampInt(Number(s.moveEveryMax ?? DEFAULT_ACTOR_AI.moveEveryMax), 0, 1000));
  const moveDurationMin = clampInt(Number(s.moveDurationMin ?? DEFAULT_ACTOR_AI.moveDurationMin), 1, 1000);
  const moveDurationMax = Math.max(moveDurationMin, clampInt(Number(s.moveDurationMax ?? DEFAULT_ACTOR_AI.moveDurationMax), 1, 1000));

  return {
    ...DEFAULT_ACTOR_AI,
    ...s,
    mode,
    walkEveryMin,
    walkEveryMax,
    walkDurationMin,
    walkDurationMax,
    walkSpeed: clampNum(Number(s.walkSpeed ?? DEFAULT_ACTOR_AI.walkSpeed), 0.1, 20),
    stepHeight: clampInt(Number(s.stepHeight ?? DEFAULT_ACTOR_AI.stepHeight), 1, 32),
    direction: dir,
    rightBias: clampInt(Number(s.rightBias ?? DEFAULT_ACTOR_AI.rightBias), 0, 100),
    onWall,
    jumpAngleDeg: clampNum(Number(s.jumpAngleDeg ?? DEFAULT_ACTOR_AI.jumpAngleDeg), 0, 85),
    jumpSpeed: clampNum(Number(s.jumpSpeed ?? DEFAULT_ACTOR_AI.jumpSpeed), 0, 20),
    edgeJumpAngleDeg: clampNum(Number(s.edgeJumpAngleDeg ?? DEFAULT_ACTOR_AI.edgeJumpAngleDeg), 0, 85),
    edgeJumpSpeed: clampNum(Number(s.edgeJumpSpeed ?? DEFAULT_ACTOR_AI.edgeJumpSpeed), 0, 20),
    jumpVx: clampNum(Number(s.jumpVx ?? DEFAULT_ACTOR_AI.jumpVx), 0, 20),
    jumpVy: clampNum(Number(s.jumpVy ?? DEFAULT_ACTOR_AI.jumpVy), -20, 0),
    moveEveryMin,
    moveEveryMax,
    moveDurationMin,
    moveDurationMax,
    speedX: clampNum(Number(s.speedX ?? DEFAULT_ACTOR_AI.speedX), 0.1, 20),
    speedY: clampNum(Number(s.speedY ?? DEFAULT_ACTOR_AI.speedY), 0.1, 20),
    dirY,
    upBias: clampInt(Number(s.upBias ?? DEFAULT_ACTOR_AI.upBias), 0, 100),
    upWeight: clampNum(Number(s.upWeight ?? DEFAULT_ACTOR_AI.upWeight), 0.1, 3),
    downWeight: clampNum(Number(s.downWeight ?? DEFAULT_ACTOR_AI.downWeight), 0.1, 3),
    damping: clampNum(Number(s.damping ?? DEFAULT_ACTOR_AI.damping), 0.5, 1),
    hoverBob: clampNum(Number(s.hoverBob ?? DEFAULT_ACTOR_AI.hoverBob), 0, 5),
    waterClearance: clampInt(Number(s.waterClearance ?? DEFAULT_ACTOR_AI.waterClearance), 0, 200),
    activeOn,
    senseEvery: clampInt(Number(s.senseEvery ?? DEFAULT_ACTOR_AI.senseEvery), 1, 60),
    detectRadius: clampInt(Number(s.detectRadius ?? DEFAULT_ACTOR_AI.detectRadius), 0, 2000),
    los: s.los ?? DEFAULT_ACTOR_AI.los,
    aggroOn,
    alertTicks: clampInt(Number(s.alertTicks ?? DEFAULT_ACTOR_AI.alertTicks), 0, 300),
    maxHomeDist: clampInt(Number(s.maxHomeDist ?? DEFAULT_ACTOR_AI.maxHomeDist), 0, 4000),
    maxChaseDist: clampInt(Number(s.maxChaseDist ?? DEFAULT_ACTOR_AI.maxChaseDist), 0, 4000),
    maxChaseTicks: clampInt(Number(s.maxChaseTicks ?? DEFAULT_ACTOR_AI.maxChaseTicks), 0, 5000),
    chaseSpeed: clampNum(Number(s.chaseSpeed ?? DEFAULT_ACTOR_AI.chaseSpeed), 0, 30),
    chaseGain: clampNum(Number(s.chaseGain ?? DEFAULT_ACTOR_AI.chaseGain), 0, 6),
    giveupCooldown: clampInt(Number(s.giveupCooldown ?? DEFAULT_ACTOR_AI.giveupCooldown), 0, 2000),
    rehomeAfterTicks: clampInt(Number(s.rehomeAfterTicks ?? DEFAULT_ACTOR_AI.rehomeAfterTicks), 0, 5000),
    engageMode,
    triggerRadius: clampInt(Number(s.triggerRadius ?? DEFAULT_ACTOR_AI.triggerRadius), 4, 300),
    orbitRadius: clampInt(Number(s.orbitRadius ?? DEFAULT_ACTOR_AI.orbitRadius), 8, 300),
    orbitSpeed: clampNum(Number(s.orbitSpeed ?? DEFAULT_ACTOR_AI.orbitSpeed), 0.2, 20),
    orbitTicks: clampInt(Number(s.orbitTicks ?? DEFAULT_ACTOR_AI.orbitTicks), 0, 2000),
    thenExplode: s.thenExplode ?? DEFAULT_ACTOR_AI.thenExplode,
    standoffMin: clampInt(Number(s.standoffMin ?? DEFAULT_ACTOR_AI.standoffMin), 10, 1000),
    standoffMax: clampInt(Number(s.standoffMax ?? DEFAULT_ACTOR_AI.standoffMax), 10, 1000),
  };
}

export function mergeActorArtConfig(raw?: Partial<ActorArtConfig> | null): ActorArtConfig {
  const s = raw ?? {};
  const rot: ActorArtRotMode = s.rot === 'direction' || s.rot === 'roam' ? s.rot : 'upright';
  const states: Partial<Record<ActorStateKey, ActorArtStateSpec>> = {};
  if (s.states) {
    for (const key of ACTOR_STATE_KEYS) {
      const entry = s.states[key];
      if (entry && (entry.sprite.trim() !== '' || !!entry.file || !!entry.previewUrl)) {
        const trimmed = entry.sprite.trim();
        const isBareStock =
          trimmed !== '' &&
          !trimmed.includes('/') &&
          !trimmed.includes('\\') &&
          !trimmed.includes('.');
        if (TARGET_WORMBENCH_1_0 && isBareStock && !entry.file && !entry.previewUrl) {
          continue;
        }
        states[key] = {
          sprite: trimmed,
          frames: entry.frames !== undefined ? clampInt(Number(entry.frames), 1, 256) : undefined,
          fps: entry.fps !== undefined ? clampInt(Number(entry.fps), 1, 50) : undefined,
          scale: entry.scale !== undefined ? clampNum(Number(entry.scale), 0.1, 8) : undefined,
          ...(entry.feetY !== undefined && Number.isFinite(Number(entry.feetY))
            ? { feetY: Math.max(0, Math.round(Number(entry.feetY))) }
            : {}),
          ...(entry.cellW !== undefined && Number.isFinite(Number(entry.cellW)) && Number(entry.cellW) > 0
            ? { cellW: Math.max(1, Math.round(Number(entry.cellW))) }
            : {}),
          ...(entry.cellH !== undefined && Number.isFinite(Number(entry.cellH)) && Number(entry.cellH) > 0
            ? { cellH: Math.max(1, Math.round(Number(entry.cellH))) }
            : {}),
          ...(entry.file ? { file: entry.file } : {}),
          ...(entry.previewUrl ? { previewUrl: entry.previewUrl } : {}),
          ...(entry.fileName ? { fileName: entry.fileName } : {}),
        };
      }
    }
  }
  return {
    rot,
    turnRate: clampNum(Number(s.turnRate ?? DEFAULT_ACTOR_ART.turnRate), 0.1, 1.0),
    tiltUp: clampNum(Number(s.tiltUp ?? DEFAULT_ACTOR_ART.tiltUp), 0, 90),
    tiltDown: clampNum(Number(s.tiltDown ?? DEFAULT_ACTOR_ART.tiltDown), 0, 90),
    tiltRest: clampNum(Number(s.tiltRest ?? DEFAULT_ACTOR_ART.tiltRest), 0, 180),
    offsetX: clampNum(Number(s.offsetX ?? DEFAULT_ACTOR_ART.offsetX), -120, 120),
    offsetY: clampNum(Number(s.offsetY ?? DEFAULT_ACTOR_ART.offsetY), -120, 120),
    states,
  };
}

export function mergeActorSoundsConfig(raw?: Partial<ActorSoundsConfig> | null): ActorSoundsConfig {
  const s = raw ?? {};
  const clean = (v: number | string | undefined): number | string | undefined => {
    if (typeof v === 'number') return v > 0 ? Math.round(v) : undefined;
    if (typeof v === 'string') return v.trim() !== '' ? v.trim() : undefined;
    return undefined;
  };
  return {
    detect: clean(s.detect),
    chase: clean(s.chase),
    chaseEvery: clampInt(Number(s.chaseEvery ?? DEFAULT_ACTOR_SOUNDS.chaseEvery), 1, 500),
    walk: clean(s.walk),
    walkEvery: clampInt(Number(s.walkEvery ?? DEFAULT_ACTOR_SOUNDS.walkEvery), 1, 500),
    jump: clean(s.jump),
    hurt: clean(s.hurt),
    die: clean(s.die),
  };
}

export function actorArtNeedsAssets(art?: ActorArtConfig | null): boolean {
  if (TARGET_WORMBENCH_1_0) return false;
  if (!art) return false;
  return Object.values(art.states).some(
    (st) => !!st?.sprite && !st.sprite.includes('/') && !st.sprite.includes('\\') && !st.sprite.includes('.'),
  );
}

export function bodyShapeAllowsStampMask(shape: ActorBodyShape): boolean {
  return shape === 'worm' || shape === 'missile';
}

export function mergeActorMapConfig(
  raw?: Partial<ActorMapPlacementConfig> | null,
): ActorMapPlacementConfig {
  const s = raw ?? {};
  const team = ACTOR_MAP_TEAMS.includes(s.team as ActorMapTeam)
    ? (s.team as ActorMapTeam)
    : DEFAULT_ACTOR_MAP_PLACEMENT.team;
  const facing = ACTOR_MAP_FACINGS.includes(s.facing as ActorMapFacing)
    ? (s.facing as ActorMapFacing)
    : DEFAULT_ACTOR_MAP_PLACEMENT.facing;
  let health: number | null = null;
  if (s.health !== null && s.health !== undefined && String(s.health).trim() !== '') {
    const parsed = Number(s.health);
    if (Number.isFinite(parsed)) health = clampInt(parsed, 0, 10000);
  }
  const label = typeof s.label === 'string' ? s.label : '';
  const kindId = typeof s.kindId === 'string' ? s.kindId.trim() : '';
  const category = typeof s.category === 'string' ? s.category.trim() : '';
  const description = typeof s.description === 'string' ? s.description : '';
  const clearWithRaw = typeof s.clearWith === 'string' ? s.clearWith.trim().toLowerCase() : '';
  const clearWith = ACTOR_MAP_CLEAR_WITH.includes(clearWithRaw) ? clearWithRaw : '';
  return {
    enabled: s.enabled === undefined ? DEFAULT_ACTOR_MAP_PLACEMENT.enabled : s.enabled === true,
    kindId,
    label,
    category: category || DEFAULT_ACTOR_MAP_PLACEMENT.category,
    description,
    health,
    team,
    facing,
    clearWith,
  };
}

/** Stable Map Studio kind id for an actor, under its own component id. */
export function actorMapKindId(project: WeaponProject): string {
  const custom = mergeActorMapConfig(project.actorBase?.map).kindId;
  return custom || `${project.id}.map`;
}

/** Whether this actor exports Map Studio placement metadata and a spawner. */
export function actorMapPlacementActive(project: WeaponProject): boolean {
  if (TARGET_WORMBENCH_1_0) return false;
  return actorBaseActive(project) && mergeActorMapConfig(project.actorBase?.map).enabled;
}

/** Map parameter values the export declares (also the runtime defaults). */
export function actorMapDefaultHealth(project: WeaponProject): number {
  const map = mergeActorMapConfig(project.actorBase?.map);
  if (map.health !== null) return map.health;
  const base = mergeActorBaseConfig(project.actorBase);
  return Math.max(0, Math.min(10000, Math.round(base.health)));
}

export function mergeActorBaseConfig(raw?: Partial<ActorBaseConfig> | null): ActorBaseConfig {
  const src: Partial<ActorBaseConfig> = raw ?? {};
  const physics = normalizePhysics(src.physics);
  const bodyShape = normalizeBodyShape(src.bodyShape);
  const spriteMode = src.spriteMode === 'none' ? 'none' : 'custom';
  const origin = src.origin === 'center' ? 'center' : 'bottom';
  const stampAllowed = bodyShapeAllowsStampMask(bodyShape);
  const hitsSrc = src.hits ?? DEFAULT_ACTOR_HITS;
  const hitBySrc = src.hitBy ?? DEFAULT_ACTOR_HIT_BY;
  const pushedSrc = src.pushedBy ?? DEFAULT_ACTOR_PUSHED_BY;

  return {
    ...DEFAULT_ACTOR_BASE,
    ...src,
    enabled: src.enabled === true,
    spriteMode,
    spriteFrames: clampInt(Number(src.spriteFrames ?? DEFAULT_ACTOR_BASE.spriteFrames), 1, 256),
    spriteFps: clampInt(Number(src.spriteFps ?? DEFAULT_ACTOR_BASE.spriteFps), 1, 50),
    loop: src.loop ?? DEFAULT_ACTOR_BASE.loop,
    origin,
    scale: clampNum(Number(src.scale ?? DEFAULT_ACTOR_BASE.scale), 0.1, 8),
    teamColorMod: src.teamColorMod ?? DEFAULT_ACTOR_BASE.teamColorMod,
    physics,
    gravity: clampNum(Number(src.gravity ?? (physics === 'flying' ? 0 : DEFAULT_ACTOR_BASE.gravity)), 0, 5),
    persist: src.persist ?? DEFAULT_ACTOR_BASE.persist,
    drown: src.drown ?? DEFAULT_ACTOR_BASE.drown,
    grab: normalizeGrab(src.grab),
    magnetic: clampNum(Number(src.magnetic ?? DEFAULT_ACTOR_BASE.magnetic), 0, 5),
    bodyShape,
    bodyLayer: normalizeLayer(src.bodyLayer),
    hits: {
      land: hitsSrc.land ?? DEFAULT_ACTOR_HITS.land,
      worms: hitsSrc.worms ?? DEFAULT_ACTOR_HITS.worms,
      mines: hitsSrc.mines ?? DEFAULT_ACTOR_HITS.mines,
      crates: hitsSrc.crates ?? DEFAULT_ACTOR_HITS.crates,
      objects: hitsSrc.objects ?? DEFAULT_ACTOR_HITS.objects,
      missiles: hitsSrc.missiles ?? DEFAULT_ACTOR_HITS.missiles,
    },
    hitByAll: src.hitByAll ?? DEFAULT_ACTOR_BASE.hitByAll,
    hitBy: {
      worms: hitBySrc.worms ?? DEFAULT_ACTOR_HIT_BY.worms,
      missiles: hitBySrc.missiles ?? DEFAULT_ACTOR_HIT_BY.missiles,
      arrows: hitBySrc.arrows ?? DEFAULT_ACTOR_HIT_BY.arrows,
      mines: hitBySrc.mines ?? DEFAULT_ACTOR_HIT_BY.mines,
      actors: hitBySrc.actors ?? DEFAULT_ACTOR_HIT_BY.actors,
      bullets: hitBySrc.bullets ?? DEFAULT_ACTOR_HIT_BY.bullets,
      melee: hitBySrc.melee ?? DEFAULT_ACTOR_HIT_BY.melee,
      fire: hitBySrc.fire ?? DEFAULT_ACTOR_HIT_BY.fire,
      dragon_ball: hitBySrc.dragon_ball ?? DEFAULT_ACTOR_HIT_BY.dragon_ball,
      blasts: hitBySrc.blasts ?? DEFAULT_ACTOR_HIT_BY.blasts,
    },
    pushedBy: {
      worms: clampNum(Number(pushedSrc.worms ?? 1), 0, 1),
      missiles: clampNum(Number(pushedSrc.missiles ?? 1), 0, 1),
      arrows: clampNum(Number(pushedSrc.arrows ?? 1), 0, 1),
      mines: clampNum(Number(pushedSrc.mines ?? 1), 0, 1),
      actors: clampNum(Number(pushedSrc.actors ?? 1), 0, 1),
    },
    stampMask: stampAllowed ? (src.stampMask ?? DEFAULT_ACTOR_BASE.stampMask) : false,
    maskRope: stampAllowed ? (src.maskRope ?? DEFAULT_ACTOR_BASE.maskRope) : false,
    planterIgnore: src.planterIgnore ?? DEFAULT_ACTOR_BASE.planterIgnore,
    speed: clampNum(Number(src.speed ?? DEFAULT_ACTOR_BASE.speed), 0, 60),
    scaleByPower: src.scaleByPower ?? DEFAULT_ACTOR_BASE.scaleByPower,
    standoff: clampNum(Number(src.standoff ?? DEFAULT_ACTOR_BASE.standoff), 0, 120),
    offsetX: clampNum(Number(src.offsetX ?? DEFAULT_ACTOR_BASE.offsetX), -120, 120),
    offsetY: clampNum(Number(src.offsetY ?? DEFAULT_ACTOR_BASE.offsetY), -120, 120),
    health: clampInt(Number(src.health ?? DEFAULT_ACTOR_BASE.health), 0, 10000),
    lifetimeTicks: clampInt(Number(src.lifetimeTicks ?? DEFAULT_ACTOR_BASE.lifetimeTicks), 0, 30000),
    explodeOnDeath: src.explodeOnDeath ?? DEFAULT_ACTOR_BASE.explodeOnDeath,
    deathDamage: clampInt(Number(src.deathDamage ?? DEFAULT_ACTOR_BASE.deathDamage), 0, 10000),
    includeTouchedStub: src.includeTouchedStub ?? DEFAULT_ACTOR_BASE.includeTouchedStub,
    includeContactStub: src.includeContactStub ?? DEFAULT_ACTOR_BASE.includeContactStub,
    sleepIdle: src.sleepIdle ?? DEFAULT_ACTOR_BASE.sleepIdle,
    collectsCrates: src.collectsCrates ?? DEFAULT_ACTOR_BASE.collectsCrates,
    ...(src.ai ? { ai: mergeActorAiConfig(src.ai) } : {}),
    ...(src.art ? { art: mergeActorArtConfig(src.art) } : {}),
    ...(src.sounds ? { sounds: mergeActorSoundsConfig(src.sounds) } : {}),
    map: mergeActorMapConfig(src.map),
  };
}

export const STOCK_ROAMING_ACTOR_SOURCES: { slot: string; name: string }[] = [
  { slot: 'sheep', name: 'Sheep' },
  { slot: 'super_sheep', name: 'Super Sheep' },
  { slot: 'aqua_sheep', name: 'Aqua Sheep' },
  { slot: 'old_woman', name: 'Old Woman' },
  { slot: 'mad_cow', name: 'Mad Cow' },
  { slot: 'salvation_army', name: 'Salvation Army' },
  { slot: 'skunk', name: 'Skunk' },
  { slot: 'mole_bomb', name: 'Mole Bomb' },
];

/**
 * A preview URL owned by the Actor Base copy. Copies that point at a role or
 * missile sheet would otherwise share that role's object URL, and clearing the
 * Actor Base art revokes it out from under the original preview too.
 */
function ownPreviewUrl(file: File | undefined, fallback?: string): string | undefined {
  if (file && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(file);
  }
  return fallback && !fallback.startsWith('blob:') ? fallback : undefined;
}

/**
 * Copies a roaming weapon's movement physics, jump sound, damage/fuse, and
 * sprite / Sprite Builder settings into an `ActorBaseConfig` patch. Pass
 * `stockSlot` to copy a stock WA roaming animal, or omit it to copy the
 * current weapon project's own roaming configuration (e.g. an imported `.wep`
 * / `.pxl` weapon like Remote Roller).
 */
export function roamingToActorPatch(
  project: WeaponProject,
  stockSlot?: string,
): Partial<ActorBaseConfig> {
  const donor = stockSlot ? stockDonor(stockSlot) : undefined;
  const roam: Partial<NonNullable<WeaponProject['roamConfig']>> =
    (stockSlot
      ? donor?.roamConfig
      : project.roamConfig ?? project.donorBaseline?.roamConfig) ?? {};
  const body = stockSlot ? donor?.body : project.body;
  const baseAi = mergeActorAiConfig(project.actorBase?.ai);
  const baseArt = mergeActorArtConfig(project.actorBase?.art);
  const baseSounds = mergeActorSoundsConfig(project.actorBase?.sounds);

  const hasRoamBuilderFlight =
    !stockSlot &&
    project.behaviorArt?.roam?.mode === 'builder' &&
    (!!project.behaviorArt.roam.sheetPreview || !!project.behaviorArt.roam.sheetFile);
  const hasRoamFlightStrip =
    !stockSlot && (!!project.roamSheets?.flight1?.preview || !!project.roamSheets?.flight1?.file);
  const hasStockFlight = !roam.grounded && Number(roam.flight_1 ?? 0) > 0;
  const hasFlightArt = hasRoamBuilderFlight || hasRoamFlightStrip || hasStockFlight;

  const nextAi: ActorAiConfig = mergeActorAiConfig({
    ...baseAi,
    mode: hasFlightArt ? 'walk_fly' : 'walk',
    walkSpeed: Number(roam.walk_speed ?? baseAi.walkSpeed) || baseAi.walkSpeed,
    stepHeight: Number(roam.step_height ?? baseAi.stepHeight) || baseAi.stepHeight,
    jumpAngleDeg: Number(roam.jump_angle_deg ?? baseAi.jumpAngleDeg),
    jumpSpeed: Number(roam.jump_speed ?? baseAi.jumpSpeed),
    edgeJumpAngleDeg: Number(roam.edge_jump_angle_deg ?? 0),
    edgeJumpSpeed: Number(roam.edge_jump_speed ?? 0),
    onWall: Number(roam.jump_speed ?? 0) > 0 ? 'jump' : 'turn',
  });

  const nextSounds: ActorSoundsConfig = {
    ...baseSounds,
    ...(Number(roam.jump_sound ?? 0) > 0 ? { jump: Number(roam.jump_sound) } : {}),
  };

  const nextStates: Partial<Record<ActorStateKey, ActorArtStateSpec>> = { ...baseArt.states };
  if (hasRoamBuilderFlight && project.behaviorArt?.roam) {
    const r = project.behaviorArt.roam;
    const flyState: ActorArtStateSpec = {
      sprite: '',
      file: r.sheetFile,
      previewUrl: ownPreviewUrl(r.sheetFile, r.sheetPreview),
      frames: Math.max(1, Math.round(r.frames || 1)),
      fps: Math.max(1, Math.round(r.fps || 15)),
    };
    nextStates.chase = flyState;
    nextStates.fly = flyState;
  } else if (hasRoamFlightStrip && project.roamSheets?.flight1) {
    const f1 = project.roamSheets.flight1;
    const flyState: ActorArtStateSpec = {
      sprite: '',
      file: f1.file,
      previewUrl: ownPreviewUrl(f1.file, f1.preview),
      frames: Math.max(1, Math.round(f1.frames || 32)),
      fps: 15,
    };
    nextStates.chase = flyState;
    nextStates.fly = flyState;
  } else if (hasStockFlight) {
    const flyState: ActorArtStateSpec = {
      sprite: String(roam.flight_1),
      frames: 32,
      fps: 15,
    };
    nextStates.chase = flyState;
    nextStates.fly = flyState;
  }

  let spritePatch: Partial<ActorBaseConfig> = {};
  let artPatch: Partial<ActorArtConfig> = { states: nextStates };

  const ms = !stockSlot ? project.missileSprite : undefined;
  const packBody = !stockSlot ? project.packArt?.strike_sprite : undefined;
  const hasPackBody = !!(packBody?.previewUrl || packBody?.file);
  const stockSpriteRaw = stockSlot
    ? (donor?.recordOverrides?.['missile.sprite'] ?? donor?.body?.sprite)
    : (project.recordOverrides?.['missile.sprite'] ?? project.body?.sprite);

  if (ms?.enabled && (ms.sheetPreview || ms.sheetFile)) {
    const rot: ActorArtRotMode =
      ms.anim === 'track' ? 'direction' : ms.anim === 'roam' ? 'roam' : 'upright';
    spritePatch = {
      spriteMode: 'custom',
      spriteFile: ms.sheetFile,
      spritePreviewUrl: ownPreviewUrl(ms.sheetFile, ms.sheetPreview),
      spriteFrames: Math.max(1, Math.round(ms.frames || 1)),
      spriteFps: Math.max(1, Math.round(ms.fps || 15)),
      scale: ms.size ?? 1,
    };
    artPatch = {
      ...artPatch,
      rot,
      tiltUp: Math.abs(ms.roamTilt?.up ?? DEFAULT_ROAM_TILT.up),
      tiltDown: Math.abs(ms.roamTilt?.down ?? DEFAULT_ROAM_TILT.down),
      tiltRest: ms.roamTilt?.rest ?? DEFAULT_ROAM_TILT.rest,
    };
  } else if (hasPackBody && packBody) {
    spritePatch = {
      spriteMode: 'custom',
      spriteFile: packBody.file,
      spritePreviewUrl: ownPreviewUrl(packBody.file, packBody.previewUrl),
      spriteFrames: Math.max(1, Math.round(packBody.frames || 1)),
      spriteFps: Math.max(1, Math.round(packBody.fps || 15)),
    };
  } else if (stockSpriteRaw !== undefined && String(stockSpriteRaw) !== '' && String(stockSpriteRaw) !== '0') {
    const walkState: ActorArtStateSpec = { sprite: String(stockSpriteRaw) };
    nextStates.idle = walkState;
    nextStates.walk = walkState;
    spritePatch = {
      spriteMode: 'none',
    };
  }

  const damageVal = Number(body?.damage ?? 0);
  const fuseTicks =
    body?.fuse && Number(body?.fuse_time_ms ?? 0) > 0
      ? Math.round(Number(body.fuse_time_ms) / 20)
      : undefined;

  return {
    physics: 'gravity',
    gravity: 1,
    origin: 'bottom',
    ...spritePatch,
    ...(damageVal > 0 ? { deathDamage: Math.round(damageVal) } : {}),
    ...(fuseTicks !== undefined ? { lifetimeTicks: fuseTicks } : {}),
    ai: nextAi,
    art: mergeActorArtConfig({ ...baseArt, ...artPatch }),
    sounds: nextSounds,
  };
}
