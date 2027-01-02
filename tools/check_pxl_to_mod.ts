/**
 * Verification tests for `src/utils/pxl/airstrikeFallback.ts` and the
 * `tools/pxl_to_mod.ts` headless PXL-to-mod CLI tool.
 *
 * Run: `bun run tools/check_pxl_to_mod.ts`
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  applyAirstrikeTakeover,
  assessAirstrikeTakeover,
} from '../src/utils/pxl/airstrikeFallback';
import { generateLuaCode } from '../src/utils/luaGenerator';
import { checkLua } from '../src/utils/luaCheck';
import { DEFAULT_BODY, DEFAULT_DIG, DEFAULT_FIRE, DEFAULT_ROAM } from '../src/data/defaults';
import { DEFAULT_EXPLOSION_EFFECT } from '../src/data/explosionPresets';
import { DEFAULT_AIM_CLIP } from '../src/data/aimClip';
import { DEFAULT_MELEE } from '../src/data/melee';
import { DEFAULT_AIRSTRIKE, cloneAirstrikeConfig } from '../src/data/airstrike';
import { DEFAULT_BEAM, cloneBeamConfig } from '../src/data/beam';
import { DEFAULT_TERRAIN_STAMP } from '../src/data/terrainStamp';
import { DEFAULT_CUSTOM_SOUNDS } from '../src/data/soundPresets';
import { DEFAULT_ROLE_ART } from '../src/data/spriteBuilder';
import { stockDonor, stockDonorBaseline } from '../src/data/stockDonors';
import type { WeaponProject } from '../src/types/weapon';

const failures: string[] = [];
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
};

function makeProject(donorSlot: string, patch: Partial<WeaponProject> = {}): WeaponProject {
  const donor = stockDonor(donorSlot) ?? stockDonor('air_strike')!;
  const baseSlot = (donor.based_on || donorSlot).replace(/^stock\./, '');
  const base: WeaponProject = {
    ...(donor as WeaponProject),
    id: 'wfws.test_strike',
    name: 'Test Strike',
    description: '',
    version: '0.1.0',
    author: 'test',
    slot: baseSlot,
    based_on: baseSlot,
    panel_icon: baseSlot,
    fireType: donor.fireType ?? 'cursor',
    specialSubtype: donor.specialSubtype ?? 0,
    teleport: false,
    defaults: { ammo: 2, delay: 0, crateChance: 0, crateType: 'weapon', afterUse: 'retreat' },
    body: {
      ...DEFAULT_BODY,
      ...(donor.body ?? {}),
      clustlet: { ...DEFAULT_BODY.clustlet, ...(donor.body?.clustlet ?? {}) },
    },
    action: donor.action ?? 'none',
    burst: donor.burst ?? 'nothing',
    roamConfig: { ...DEFAULT_ROAM },
    digConfig: { ...DEFAULT_DIG },
    fireConfig: { ...DEFAULT_FIRE },
    recordOverrides: { ...(donor.recordOverrides ?? {}) },
    donorBaseline: stockDonorBaseline(baseSlot),
    missileSprite: {
      enabled: false,
      mode: 'stock',
      stockSprite: baseSlot,
      sheet: '',
      anim: 'rotation',
      frames: 1,
      fps: 15,
      animSpeed: 1,
      spinRate: 1,
      scale: 1,
      mirror: true,
      z: 5,
      animate: false,
      spin: true,
      hideStock: true,
    },
    bitFlight: { ...DEFAULT_ROLE_ART },
    behaviorArt: {},
    roamSheets: { flight1: {}, flight2: {} },
    ribbonTrail: {
      enabled: false,
      max: 12,
      every: 2,
      vanish: 2,
      coreWidth: 8,
      glowWidth: 13,
      noise: 0,
      rainbow: false,
      color: '#ffffff',
      target: 'main',
    },
    explosionEffect: { ...DEFAULT_EXPLOSION_EFFECT },
    aimClip: { ...DEFAULT_AIM_CLIP, keys: DEFAULT_AIM_CLIP.keys.map((k) => ({ ...k })) },
    melee: { ...DEFAULT_MELEE },
    airstrike: cloneAirstrikeConfig(DEFAULT_AIRSTRIKE),
    beam: cloneBeamConfig(DEFAULT_BEAM),
    terrainStamp: { ...DEFAULT_TERRAIN_STAMP },
    customSounds: { ...DEFAULT_CUSTOM_SOUNDS },
    extraDependencies: [],
    hold: {
      enabled: false,
      sheet: '',
      handType: 'mid',
      handRadius: 10,
      weapRadius: -8,
      weapRotation: 0,
      scale: 1,
      handScale: 1,
      frames: 1,
      fps: 15,
      animate: false,
      drawHand: true,
      keepWhileFiring: false,
      thrown: true,
      putAway: false,
      handRad: 10,
      handRadLower: 0,
      handRadUpper: 0,
    },
    packArt: {},
    customSprites: {},
    enableCustomLua: false,
    customLuaSnippet: '',
    useWepFile: false,
  };
  return { ...base, ...patch };
}

// 1. Unit tests for assessAirstrikeTakeover & applyAirstrikeTakeover
{
  const plain = makeProject('air_strike', { fireType: 'cursor', action: 'none', burst: 'nothing' });
  const plainA = assessAirstrikeTakeover(plain);
  check(
    'plain native cursor air strike is eligible but not recommended',
    plainA.eligible && !plainA.recommended && plainA.reasons.length === 0,
    JSON.stringify(plainA),
  );

  const digCluster = makeProject('air_strike', {
    fireType: 'cursor',
    action: 'bounce',
    burst: 'clusters',
    body: {
      ...makeProject('air_strike').body,
      clustlet: {
        ...makeProject('air_strike').body.clustlet,
        bit_action: 'dig',
        count: 4,
      },
    },
  });
  const digClusterRes = applyAirstrikeTakeover(digCluster);
  const digClusterLua = generateLuaCode(digClusterRes.project);
  const digClusterErrors = checkLua(digClusterLua).filter((f) => f.severity === 'error');
  check(
    'digging clustlet strike triggers airstrike takeover',
    digClusterRes.applied &&
      digClusterRes.assessment.recommended &&
      digClusterRes.assessment.reasons.some((r) => r.includes('cluster bits use dig')) &&
      digClusterRes.project.airstrike?.enabled === true &&
      digClusterRes.project.airstrike?.payload.projectileDonor === 'cluster_bomb' &&
      digClusterRes.project.airstrike?.direction === 'arrows',
    JSON.stringify(digClusterRes.assessment),
  );
  check(
    'digging clustlet takeover Lua emits air.install + projectile + action = "dig" with 0 checkLua errors',
    digClusterLua.includes('air.install') &&
      digClusterLua.includes('projectile = {') &&
      digClusterLua.includes('action = "dig"') &&
      digClusterErrors.length === 0,
    JSON.stringify(digClusterErrors),
  );

  const digPrimary = makeProject('air_strike', { fireType: 'cursor', action: 'dig', burst: 'nothing' });
  const digPrimaryA = assessAirstrikeTakeover(digPrimary);
  check(
    'digging primary strike recommends mole_bomb donor',
    digPrimaryA.recommended && digPrimaryA.suggestedDonor === 'mole_bomb',
    JSON.stringify(digPrimaryA),
  );

  const homingPrimary = makeProject('air_strike', { fireType: 'cursor', action: 'homing', burst: 'nothing' });
  const homingPrimaryA = assessAirstrikeTakeover(homingPrimary);
  check(
    'homing primary strike recommends homing_missile donor',
    homingPrimaryA.recommended && homingPrimaryA.suggestedDonor === 'homing_missile',
    JSON.stringify(homingPrimaryA),
  );

  const fakePlane = new File([new Uint8Array([137, 80, 78, 71])], 'plane.png', { type: 'image/png' });
  const fakeBitHoming = new File([new Uint8Array([137, 80, 78, 71])], 'bithom.png', { type: 'image/png' });
  const artStrike = makeProject('air_strike', {
    fireType: 'cursor',
    action: 'none',
    burst: 'clusters',
    packArt: {
      strike_plane: { file: fakePlane, fileName: 'plane.png', frames: 4, fps: 12, play: 'loop' },
      cluster_homing_sprite: { file: fakeBitHoming, fileName: 'bithom.png', frames: 8, fps: 15, play: 'loop' },
    },
  });
  const artRes = applyAirstrikeTakeover(artStrike);
  check(
    'custom strike_plane moves to airstrike.plane.sheet while cluster_homing_sprite stays in packArt',
    artRes.applied &&
      artRes.project.airstrike?.plane.spriteMode === 'custom' &&
      artRes.project.airstrike?.plane.sheet?.fileName === 'plane.png' &&
      !artRes.project.packArt?.strike_plane &&
      artRes.project.packArt?.cluster_homing_sprite?.fileName === 'bithom.png',
  );

  const powerProj = makeProject('grenade', { fireType: 'power' });
  const powerA = assessAirstrikeTakeover(powerProj);
  check(
    'non-cursor power projectile is not eligible for airstrike takeover',
    !powerA.eligible && !powerA.recommended,
    JSON.stringify(powerA),
  );
}

// 2. End-to-end CLI tests against real Project X Libs corpus (skipped if I: not mounted)
const LIBS_DIR = 'I:\\Games\\WA 3.6.31.0 + Project X by 0rang3\\Libs';
const CLI = resolve('tools/pxl_to_mod.ts');

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string; json?: any } {
  const proc = spawnSync('bun', ['run', CLI, ...args], { encoding: 'utf8' });
  let json: any;
  if (args.includes('--json') && proc.stdout.trim()) {
    try {
      json = JSON.parse(proc.stdout);
    } catch {
      json = undefined;
    }
  }
  return {
    status: proc.status,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
    json,
  };
}

if (!existsSync(LIBS_DIR)) {
  console.log(`SKIP  Project X CLI tests: ${LIBS_DIR} is not mounted`);
} else {
  const tmp = mkdtempSync(join(tmpdir(), 'check-pxl-to-mod-'));
  try {
    // --list --json on cweps.pxl
    const listRes = runCli([join(LIBS_DIR, 'cweps.pxl'), '--list', '--json']);
    check(
      'CLI --list --json on cweps.pxl returns 110 real weapons and auto-loads cweps_gfx.pxl',
      listRes.status === 0 &&
        listRes.json?.weaponCount === 110 &&
        Array.isArray(listRes.json?.autoLoadedLibraries) &&
        listRes.json.autoLoadedLibraries.some((n: string) => n.toLowerCase() === 'cweps_gfx.pxl'),
      listRes.stderr || `status=${listRes.status} count=${listRes.json?.weaponCount}`,
    );

    const cliCases: {
      name: string;
      args: string[];
      extraCheck?: (json: any) => boolean;
    }[] = [
      {
        name: 'weapon_javelin_sb.pxl (--wbcheck --roundtrip)',
        args: [
          join(LIBS_DIR, 'weapon_javelin_sb.pxl'),
          '--out', join(tmp, 'javelin'),
          '--wbcheck', '--roundtrip', '--json',
        ],
        extraCheck: (j) => j.roundtrip?.ok === true && j.wbcheck?.exitCode === 0,
      },
      {
        name: 'weapon_tazer.pxl (--wbcheck --roundtrip)',
        args: [
          join(LIBS_DIR, 'weapon_tazer.pxl'),
          '--out', join(tmp, 'tazer'),
          '--wbcheck', '--roundtrip', '--json',
        ],
        extraCheck: (j) => j.roundtrip?.ok === true && j.wbcheck?.exitCode === 0,
      },
      {
        name: 'Gravler Strike auto-takeover (--wbcheck --roundtrip)',
        args: [
          join(LIBS_DIR, 'cweps.pxl'),
          '--weapon', 'Gravler Strike',
          '--out', join(tmp, 'gravler_strike'),
          '--wbcheck', '--roundtrip', '--json',
        ],
        extraCheck: (j) =>
          j.weapons?.[0]?.takeoverApplied === true &&
          j.weapons?.[0]?.action === 'dig' &&
          j.wbcheck?.exitCode === 0 &&
          j.roundtrip?.ok === true,
      },
      {
        name: 'Pigeon Strike auto-takeover (--wbcheck)',
        args: [
          join(LIBS_DIR, 'cweps.pxl'),
          '--weapon', 'Pigeon Strike',
          '--out', join(tmp, 'pigeon_strike'),
          '--wbcheck', '--json',
        ],
        extraCheck: (j) =>
          j.weapons?.[0]?.takeoverApplied === true &&
          j.weapons?.[0]?.action === 'homing' &&
          j.wbcheck?.exitCode === 0,
      },
      {
        name: 'Remote Roller Strike auto-takeover (--wbcheck)',
        args: [
          join(LIBS_DIR, 'cweps.pxl'),
          '--weapon', 'Remote Roller Strike',
          '--out', join(tmp, 'remote_roller_strike'),
          '--wbcheck', '--json',
        ],
        extraCheck: (j) =>
          j.weapons?.[0]?.takeoverApplied === true &&
          j.weapons?.[0]?.action === 'roam' &&
          j.wbcheck?.exitCode === 0,
      },
      {
        name: 'Super Gravedigger power projectile with dig clustlets (--wbcheck)',
        args: [
          join(LIBS_DIR, 'cweps.pxl'),
          '--weapon', 'Super Gravedigger',
          '--out', join(tmp, 'super_gravedigger'),
          '--wbcheck', '--json',
        ],
        extraCheck: (j) =>
          j.weapons?.[0]?.takeoverApplied === false &&
          j.weapons?.[0]?.fireType === 'power' &&
          j.wbcheck?.exitCode === 0,
      },
      {
        name: 'Mortar Strike forced --takeover always (--wbcheck)',
        args: [
          join(LIBS_DIR, 'cweps.pxl'),
          '--weapon', 'Mortar Strike',
          '--takeover', 'always',
          '--out', join(tmp, 'mortar_strike'),
          '--wbcheck', '--json',
        ],
        extraCheck: (j) =>
          j.weapons?.[0]?.takeoverApplied === true &&
          j.wbcheck?.exitCode === 0,
      },
    ];

    for (const c of cliCases) {
      const r = runCli(c.args);
      const ok = r.status === 0 && !!r.json && (!c.extraCheck || c.extraCheck(r.json));
      check(
        c.name,
        ok,
        ok
          ? ''
          : JSON.stringify({
              status: r.status,
              stderr: r.stderr.trim(),
              luaErrors: r.json?.luaCheck?.errors,
              wbcheck: r.json?.wbcheck,
              roundtrip: r.json?.roundtrip,
              takeoverApplied: r.json?.weapons?.[0]?.takeoverApplied,
            }),
      );
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

console.log('');
if (failures.length > 0) {
  console.error(`check_pxl_to_mod: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log('check_pxl_to_mod: all checks passed');
