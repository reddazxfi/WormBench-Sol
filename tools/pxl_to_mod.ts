/**
 * Headless CLI tool that converts Project X `.pxl` weapon libraries directly
 * into WormBench API 5 mod bundles for automated porting agents.
 *
 * Uses the exact same reader, importer, and exporter pipeline as the editor:
 *   `parsePxlLibrary` -> `importPxlWeapon` -> optional airstrike takeover
 *   fallback (`applyAirstrikeTakeover`) -> `emitPackFiles(pack, {})` ->
 *   `checkLua` / optional `wbcheck.exe` / optional round-trip audit.
 *
 * Usage:
 *   bun run tools/pxl_to_mod.ts <pxlFile...> [options]
 *
 * Options:
 *   --libs <dir>              Directory to search for companion .pxl libs (repeatable)
 *   --list                    Inspect weapons, scripts, and takeover hints without exporting
 *   --weapon <selector>       Select weapon by index, #index, itemName, id, or name (repeatable/comma-sep)
 *   --all                     Export all non-heading weapons in the primary .pxl (default if no --weapon)
 *   --out <dir>               Output mod folder (writes mod.toml, weapons/, sprites/, sounds/ directly)
 *   --namespace <ns>          Weapon ID namespace (default: wfws, or derived from --pack-id)
 *   --pack-id <id>            Bundle ID override
 *   --pack-name <name>        Bundle display name override
 *   --author <author>         Bundle author override
 *   --version <ver>           Bundle version override (default: 0.1.0)
 *   --slot <stockSlot>        Single-weapon panel slot override
 *   --donor <stockDonor>      Single-weapon donor template override
 *   --takeover <mode>         Airstrike takeover fallback: auto | always | never (default: auto)
 *   --no-attach-sounds        Do not auto-attach offered CSoundFile WAVs to sound roles
 *   --extras-dir <dir>        Dump report.json, raw PX scripts, and unattached WAVs to a separate dir
 *   --wbcheck                 Validate output bundle with wbcheck.exe
 *   --roundtrip               Re-import emitted bundle and verify stability
 *   --allow-errors            Exit 0 even if checkLua reports errors
 *   --dry-run                 Convert and validate without writing --out
 *   --json                    Emit structured JSON report to stdout
 *   --help, -h                Show usage
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { CustomSoundAsset, PackProject, WeaponProject } from '../src/types/weapon';
import type { PxlLibrary, PxlWeapon } from '../src/types/pxl';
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
import {
  missingLibraryRequires,
  parsePxlLibrary,
  pxlArtToFile,
  resolvePxlArt,
} from '../src/utils/pxl/loadPxl';
import { importPxlWeapon } from '../src/utils/pxl/importPxlWeapon';
import {
  applyAirstrikeTakeover,
  assessAirstrikeTakeover,
  type AirstrikeTakeoverAssessment,
} from '../src/utils/pxl/airstrikeFallback';
import { adoptWeaponId, retargetWeaponArt, syncPackToSoleWeapon } from '../src/utils/pack';
import { sanitizeModFolder } from '../src/utils/luaGenerator';
import { emitPackFiles } from '../src/utils/packExporter';
import { checkLua, type LuaFinding } from '../src/utils/luaCheck';
import { readBundles, readWeapons, type ModFile } from '../src/utils/modLib/scan';
import { importBundlePack } from '../src/utils/modLib/importPack';
import { slugId } from '../src/utils/weaponId';

const WBCHECK_CANDIDATES = [
  process.env.WBCHECK,
  process.env.WFCHECK,
  'C:/Users/lucia/Documents/GitHub/WormBench-Luna/compiler-cli/target/release/wbcheck.exe',
  'C:/Users/lucia/Documents/GitHub/WormBench-Luna/compiler-cli/wbcheck.exe',
  'C:/Users/lucia/Documents/GitHub/Worm-Forge-Lua-Editor/compiler-cli/target/release/wbcheck.exe',
  'C:/Users/lucia/Documents/GitHub/Worm-Forge-Lua-Editor/compiler-cli/wbcheck.exe',
  'C:/Users/lucia/Documents/GitHub/Worm-Forge-Lua-Editor/compiler-cli/target/release/wfcheck.exe',
  'C:/Users/lucia/Documents/GitHub/Worm-Forge-Lua-Editor/compiler-cli/wfcheck.exe',
  'C:/Users/lucia/WormBench-code/compiler-cli/wbcheck.exe',
].filter((p): p is string => Boolean(p));

const SCRIPT_HOOK_KEYWORDS = [
  'OnExplode',
  'OnFire',
  'OnHit',
  'OnTick',
  'OnStep',
  'OnCreate',
  'OnDestroy',
  'OnBounce',
  'OnWater',
  'OnKey',
  'CreateExplosion',
  'CreateFire',
  'CreateObject',
  'SpawnWorm',
  'SetGravity',
  'SetWind',
  'Poison',
  'Freeze',
  'DrawSprite',
  'PlaySound',
  'SetDamage',
  'Detonate',
] as const;

type TakeoverMode = 'auto' | 'always' | 'never';

interface CliOptions {
  pxlFiles: string[];
  libs: string[];
  list: boolean;
  weapons: string[];
  all: boolean;
  out: string;
  namespace?: string;
  packId?: string;
  packName?: string;
  author?: string;
  version?: string;
  slot?: string;
  donor?: string;
  takeover: TakeoverMode;
  attachSounds: boolean;
  extrasDir?: string;
  wbcheck: boolean;
  roundtrip: boolean;
  allowErrors: boolean;
  dryRun: boolean;
  json: boolean;
}

interface ScriptHints {
  scriptCount: number;
  scriptNames: string[];
  hasCustomScriptLogic: boolean;
  detectedHooks: string[];
}

interface WeaponReport {
  index: number;
  itemName: string;
  sourceId: string;
  name: string;
  exportedId: string;
  fireType: string;
  basedOn: string;
  slot: string;
  action: string;
  burst: string;
  takeoverApplied: boolean;
  takeover: AirstrikeTakeoverAssessment;
  attachedSounds: Record<string, string>;
  unattachedSounds: string[];
  summary: string[];
  warnings: string[];
}

interface WbcheckResult {
  ran: boolean;
  executable?: string;
  exitCode?: number | null;
  output?: string;
}

interface RoundtripResult {
  ran: boolean;
  ok: boolean;
  diffFiles: string[];
  warnings: string[];
  error?: string;
}

interface ListEntry {
  index: number;
  itemName: string;
  id: string;
  name: string;
  fireType: string;
  basedOn: string;
  action: string;
  burst: string;
  icon?: string;
  offeredSounds: string[];
  takeover: AirstrikeTakeoverAssessment;
  summary: string[];
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    pxlFiles: [],
    libs: [],
    list: false,
    weapons: [],
    all: false,
    out: '',
    takeover: 'auto',
    attachSounds: true,
    wbcheck: false,
    roundtrip: false,
    allowErrors: false,
    dryRun: false,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--list') opts.list = true;
    else if (arg === '--all') opts.all = true;
    else if (arg === '--no-attach-sounds') opts.attachSounds = false;
    else if (arg === '--wbcheck') opts.wbcheck = true;
    else if (arg === '--roundtrip') opts.roundtrip = true;
    else if (arg === '--allow-errors') opts.allowErrors = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--libs' && i + 1 < argv.length) opts.libs.push(argv[++i]);
    else if (arg === '--weapon' && i + 1 < argv.length) {
      for (const part of argv[++i].split(',')) {
        const trimmed = part.trim();
        if (trimmed) opts.weapons.push(trimmed);
      }
    } else if (arg === '--out' && i + 1 < argv.length) opts.out = argv[++i];
    else if (arg === '--namespace' && i + 1 < argv.length) opts.namespace = argv[++i];
    else if (arg === '--pack-id' && i + 1 < argv.length) opts.packId = argv[++i];
    else if (arg === '--pack-name' && i + 1 < argv.length) opts.packName = argv[++i];
    else if (arg === '--author' && i + 1 < argv.length) opts.author = argv[++i];
    else if (arg === '--version' && i + 1 < argv.length) opts.version = argv[++i];
    else if (arg === '--slot' && i + 1 < argv.length) opts.slot = argv[++i];
    else if (arg === '--donor' && i + 1 < argv.length) opts.donor = argv[++i];
    else if (arg === '--extras-dir' && i + 1 < argv.length) opts.extrasDir = argv[++i];
    else if (arg === '--takeover' && i + 1 < argv.length) {
      const mode = argv[++i].trim().toLowerCase();
      if (mode !== 'auto' && mode !== 'always' && mode !== 'never') {
        throw new Error(`Invalid --takeover mode "${mode}". Expected auto, always, or never.`);
      }
      opts.takeover = mode;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      opts.pxlFiles.push(arg);
    }
  }

  if (opts.pxlFiles.length === 0) {
    throw new Error('Missing input .pxl file path.');
  }
  if (!opts.list && !opts.out && !opts.dryRun) {
    throw new Error('Missing --out <dir> (or pass --list / --dry-run).');
  }
  return opts;
}

function printHelp(): void {
  console.log(`Usage: bun run tools/pxl_to_mod.ts <pxlFile...> [options]

Options:
  --libs <dir>              Directory to search for companion .pxl libs (repeatable)
  --list                    Inspect weapons, scripts, and takeover hints without exporting
  --weapon <selector>       Select weapon by index, #index, itemName, id, or name (repeatable/comma-sep)
  --all                     Export all non-heading weapons in the primary .pxl (default if no --weapon)
  --out <dir>               Output mod directory
  --namespace <ns>          Weapon ID namespace (default: wfws, or derived from --pack-id)
  --pack-id <id>            Bundle ID override
  --pack-name <name>        Bundle display name override
  --author <author>         Bundle author override
  --version <ver>           Bundle version override (default: 0.1.0)
  --slot <stockSlot>        Single-weapon panel slot override
  --donor <stockDonor>      Single-weapon donor template override
  --takeover <mode>         Airstrike takeover fallback: auto | always | never (default: auto)
  --no-attach-sounds        Disable heuristic WAV auto-attachment
  --extras-dir <dir>        Write report.json, raw PX scripts, and unattached WAVs here
  --wbcheck                 Validate output bundle with wbcheck.exe
  --roundtrip               Re-import emitted bundle and compare file digests
  --allow-errors            Exit 0 even if checkLua finds errors
  --dry-run                 Run conversion and checks without writing --out
  --json                    Emit JSON report to stdout`);
}

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return ab;
}

function stripCComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

function scanScriptHints(lib: PxlLibrary): ScriptHints {
  const detected = new Set<string>();
  for (const script of lib.scripts) {
    const clean = stripCComments(script.text);
    for (const kw of SCRIPT_HOOK_KEYWORDS) {
      if (new RegExp(`\\b${kw}\\b`).test(clean)) {
        detected.add(kw);
      }
    }
  }
  const detectedHooks = [...detected];
  return {
    scriptCount: lib.scripts.length,
    scriptNames: lib.scripts.map((s) => s.name),
    hasCustomScriptLogic: detectedHooks.length > 0,
    detectedHooks,
  };
}

function loadLibrariesWithRequires(opts: CliOptions): {
  primaryLib: PxlLibrary;
  allLibs: PxlLibrary[];
  autoLoadedLibraries: string[];
  missingRequires: string[];
} {
  const allLibs: PxlLibrary[] = [];
  const loadedPaths = new Set<string>();
  const autoLoadedLibraries: string[] = [];

  for (const rawPath of opts.pxlFiles) {
    const full = resolve(rawPath);
    if (!existsSync(full) || !statSync(full).isFile()) {
      throw new Error(`Input .pxl file not found: ${full}`);
    }
    const lib = parsePxlLibrary(toArrayBuffer(readFileSync(full)), basename(full));
    allLibs.push(lib);
    loadedPaths.add(full.toLowerCase());
  }

  const primaryLib = allLibs[0];
  const primaryDir = dirname(resolve(opts.pxlFiles[0]));
  const searchDirs = [primaryDir, ...opts.libs.map((d) => resolve(d))];

  // Build lowercase filename -> full path map for each search directory once.
  const dirIndex: Map<string, string>[] = [];
  const seenDirs = new Set<string>();
  for (const dir of searchDirs) {
    const norm = dir.toLowerCase();
    if (seenDirs.has(norm) || !existsSync(dir)) continue;
    seenDirs.add(norm);
    try {
      if (!statSync(dir).isDirectory()) continue;
      const entries = new Map<string, string>();
      for (const name of readdirSync(dir)) {
        if (name.toLowerCase().endsWith('.pxl')) {
          entries.set(name.toLowerCase(), join(dir, name));
        }
      }
      dirIndex.push(entries);
    } catch {
      // Unreadable directory: skip quietly
    }
  }

  for (let pass = 0; pass < 4; pass += 1) {
    const missing = new Set<string>();
    for (const lib of allLibs) {
      for (const req of missingLibraryRequires(lib, allLibs)) {
        missing.add(req);
      }
    }
    if (missing.size === 0) break;

    let loadedAny = false;
    for (const req of missing) {
      const targetName = (req.toLowerCase().endsWith('.pxl') ? req : `${req}.pxl`).toLowerCase();
      let foundPath: string | undefined;
      for (const entries of dirIndex) {
        foundPath = entries.get(targetName);
        if (foundPath) break;
      }
      if (!foundPath || loadedPaths.has(foundPath.toLowerCase())) continue;
      try {
        const lib = parsePxlLibrary(toArrayBuffer(readFileSync(foundPath)), basename(foundPath));
        allLibs.push(lib);
        loadedPaths.add(foundPath.toLowerCase());
        autoLoadedLibraries.push(basename(foundPath));
        loadedAny = true;
      } catch {
        // Ignore unreadable/corrupt companion libs and leave them in missingRequires
      }
    }
    if (!loadedAny) break;
  }

  const remaining = new Set<string>();
  for (const lib of allLibs) {
    for (const req of missingLibraryRequires(lib, allLibs)) {
      remaining.add(req);
    }
  }

  return {
    primaryLib,
    allLibs,
    autoLoadedLibraries,
    missingRequires: [...remaining],
  };
}

function buildBaseWeaponProject(donorSlot = 'grenade'): WeaponProject {
  const donor = stockDonor(donorSlot) ?? stockDonor('grenade')!;
  const baseSlot = (donor.based_on || donorSlot || 'grenade').replace(/^stock\./, '');
  return {
    ...(donor as WeaponProject),
    id: 'wfws.pxl_weapon',
    name: 'PXL Weapon',
    description: '',
    version: '0.1.0',
    author: 'WormBench Author',
    slot: baseSlot,
    based_on: baseSlot,
    panel_icon: baseSlot,
    fireType: donor.fireType ?? 'power',
    specialSubtype: donor.specialSubtype ?? 0,
    teleport: false,
    defaults: {
      ammo: 3,
      delay: 0,
      crateChance: 15,
      crateType: 'weapon',
      afterUse: 'retreat',
    },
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
      aimClamp: { enabled: false, up: 60, down: 60 },
    },
    packArt: {},
    customSprites: {},
    enableCustomLua: false,
    customLuaSnippet: '',
    useWepFile: false,
  };
}

function mergeImportedWeapon(
  base: WeaponProject,
  parsed: Partial<WeaponProject>,
): WeaponProject {
  const body = parsed.body
    ? {
        ...base.body,
        ...parsed.body,
        clustlet: {
          ...base.body.clustlet,
          ...(parsed.body.clustlet ?? {}),
        },
      }
    : base.body;
  const defaults = parsed.defaults ? { ...base.defaults, ...parsed.defaults } : base.defaults;
  const recordOverrides = parsed.recordOverrides ?? base.recordOverrides;
  const action = parsed.action ?? base.action;
  const burst = parsed.burst ?? base.burst;
  const missileSprite = parsed.missileSprite
    ? { ...base.missileSprite, ...parsed.missileSprite }
    : base.missileSprite;
  const roamConfig = parsed.roamConfig ?? base.roamConfig;
  const digConfig = parsed.digConfig ?? base.digConfig;
  const fireConfig = parsed.fireConfig ?? base.fireConfig;
  const specialSubtype = parsed.specialSubtype ?? base.specialSubtype;
  const useWepFile = !!parsed.useWepFile && !!parsed.wepFile;

  return {
    ...base,
    ...parsed,
    body,
    defaults,
    recordOverrides,
    action,
    burst,
    missileSprite,
    roamConfig,
    digConfig,
    fireConfig,
    specialSubtype,
    enableCustomLua: parsed.enableCustomLua ?? false,
    customLuaSnippet: parsed.customLuaSnippet ?? '',
    useWepFile,
    wepFile: parsed.wepFile,
    wepFileName: parsed.wepFileName,
    wepBaseline:
      parsed.wepBaseline ??
      (parsed.wepFile
        ? {
            body: { ...body, clustlet: { ...body.clustlet } },
            action,
            burst,
            recordOverrides: { ...recordOverrides },
            missileSprite: { ...missileSprite },
            roamConfig: { ...roamConfig },
            digConfig: { ...digConfig },
            fireConfig: { ...fireConfig },
            specialSubtype,
          }
        : undefined),
    donorBaseline:
      parsed.donorBaseline ??
      stockDonorBaseline(parsed.based_on ?? base.based_on) ??
      base.donorBaseline,
  };
}

function selectWeapons(realWeapons: PxlWeapon[], selectors: string[], all: boolean): { index: number; weapon: PxlWeapon }[] {
  if (all || selectors.length === 0) {
    return realWeapons.map((weapon, index) => ({ index, weapon }));
  }

  const picked: { index: number; weapon: PxlWeapon }[] = [];
  const seen = new Set<number>();
  for (const raw of selectors) {
    const sel = raw.trim();
    const indexMatch = /^#?(\d+)$/.exec(sel);
    if (indexMatch) {
      const idx = Number(indexMatch[1]);
      if (idx >= 0 && idx < realWeapons.length && !seen.has(idx)) {
        seen.add(idx);
        picked.push({ index: idx, weapon: realWeapons[idx] });
      } else if (idx < 0 || idx >= realWeapons.length) {
        throw new Error(`Weapon index out of range: ${sel} (available: 0..${Math.max(0, realWeapons.length - 1)})`);
      }
      continue;
    }

    const lower = sel.toLowerCase();
    const matchIdx = realWeapons.findIndex(
      (w) =>
        w.itemName.toLowerCase() === lower ||
        (w.id && w.id.toLowerCase() === lower) ||
        w.name.toLowerCase() === lower,
    );
    if (matchIdx < 0) {
      throw new Error(
        `Weapon selector "${sel}" matched no weapon. Available: ${realWeapons
          .slice(0, 20)
          .map((w, i) => `${i}:${w.name}`)
          .join(', ')}${realWeapons.length > 20 ? ', ...' : ''}`,
      );
    }
    if (!seen.has(matchIdx)) {
      seen.add(matchIdx);
      picked.push({ index: matchIdx, weapon: realWeapons[matchIdx] });
    }
  }
  return picked;
}

function classifySoundRole(
  fileName: string,
  canExplode: boolean,
): 'explosion' | 'launch' | 'interval' | undefined {
  if (/(impact|expl|boom|hit|deton|blast|bang)/i.test(fileName)) {
    return canExplode ? 'explosion' : undefined;
  }
  if (/(fire|launch|shoot|shot|throw|cast|release|whip|swing)/i.test(fileName)) {
    return 'launch';
  }
  if (/(loop|fly|flight|hum|buzz|whir|tick|beep|siren)/i.test(fileName)) {
    return 'interval';
  }
  return undefined;
}

function attachOfferedSounds(
  project: WeaponProject,
  offeredSounds: string[],
  primaryLib: PxlLibrary,
  allLibs: PxlLibrary[],
  forceExplodeEligible: boolean,
): { project: WeaponProject; attached: Record<string, string>; unattached: string[] } {
  const attached: Record<string, string> = {};
  const unattached: string[] = [];
  if (offeredSounds.length === 0) return { project, attached, unattached };

  const customSounds = {
    ...DEFAULT_CUSTOM_SOUNDS,
    ...(project.customSounds ?? {}),
  };
  const canExplode =
    forceExplodeEligible ||
    project.fireType === 'power' ||
    project.fireType === 'drop' ||
    !!project.airstrike?.enabled;

  for (const wavName of offeredSounds) {
    const resolved = resolvePxlArt(wavName, allLibs, primaryLib.key);
    if (!resolved || resolved.art.kind !== 'sound') {
      unattached.push(wavName);
      continue;
    }
    const role = classifySoundRole(resolved.art.name, canExplode);
    if (!role) {
      unattached.push(wavName);
      continue;
    }
    const alreadySet =
      (role === 'explosion' && (customSounds.explosionEnabled || customSounds.explosion?.file)) ||
      (role === 'launch' && (customSounds.launchEnabled || customSounds.launch?.file)) ||
      (role === 'interval' && (customSounds.intervalEnabled || customSounds.interval?.file));
    if (alreadySet) {
      unattached.push(wavName);
      continue;
    }

    const file = pxlArtToFile(resolved.art);
    const asset: CustomSoundAsset = {
      file,
      fileName: file.name,
      size: file.size,
    };
    if (role === 'explosion') {
      customSounds.explosionEnabled = true;
      customSounds.explosion = asset;
    } else if (role === 'launch') {
      customSounds.launchEnabled = true;
      customSounds.launch = asset;
    } else {
      customSounds.intervalEnabled = true;
      customSounds.interval = asset;
    }
    attached[role] = resolved.art.name;
  }

  return {
    project: {
      ...project,
      customSounds,
    },
    attached,
    unattached,
  };
}

function stripPackPrefix(
  files: Map<string, string | Uint8Array>,
  packFolder: string,
): Map<string, string | Uint8Array> {
  const prefix = `${packFolder}/`;
  const out = new Map<string, string | Uint8Array>();
  for (const [rel, content] of files) {
    out.set(rel.startsWith(prefix) ? rel.slice(prefix.length) : rel, content);
  }
  return out;
}

function writeFilesToDir(dir: string, files: Map<string, string | Uint8Array>): void {
  if (existsSync(dir)) {
    rmSync(dir, { recursive: true, force: true });
  }
  mkdirSync(dir, { recursive: true });
  for (const [rel, content] of files) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    if (typeof content === 'string') writeFileSync(full, content, 'utf8');
    else writeFileSync(full, content);
  }
}

function findWbcheck(): string | undefined {
  for (const candidate of WBCHECK_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function runWbcheck(bundleDir: string): WbcheckResult {
  const executable = findWbcheck();
  if (!executable) {
    return {
      ran: false,
      output: 'wbcheck.exe not found (set WBCHECK env var or build compiler-cli)',
    };
  }
  const proc = spawnSync(executable, ['--format', 'pretty', bundleDir], {
    encoding: 'utf8',
  });
  const output = `${proc.stdout ?? ''}${proc.stderr ?? ''}`.trim();
  return {
    ran: true,
    executable,
    exitCode: proc.status,
    output,
  };
}

async function runRoundtrip(
  emitted: Map<string, string | Uint8Array>,
  packId: string,
): Promise<RoundtripResult> {
  try {
    const modFiles: ModFile[] = [...emitted.entries()].map(([path, content]) =>
      typeof content === 'string'
        ? { path, text: content }
        : { path, text: '', bytes: content },
    );
    const bundles = readBundles(modFiles);
    const bundle = bundles.find((b) => b.id === packId) ?? bundles[0];
    if (!bundle) {
      return {
        ran: true,
        ok: false,
        diffFiles: [],
        warnings: [],
        error: 'Emitted bundle could not be read back by readBundles',
      };
    }
    const weapons = readWeapons([bundle], modFiles).filter((w) => w.record);
    const reimported = await importBundlePack(bundle, weapons, modFiles);
    const second = await emitPackFiles(reimported.pack, {});
    const allPaths = new Set([...emitted.keys(), ...second.keys()]);
    const diffFiles: string[] = [];
    for (const p of [...allPaths].sort()) {
      const a = emitted.get(p);
      const b = second.get(p);
      if (a === undefined || b === undefined) {
        diffFiles.push(p);
      } else if (typeof a === 'string' && typeof b === 'string') {
        if (a !== b) diffFiles.push(p);
      } else if (a instanceof Uint8Array && b instanceof Uint8Array) {
        if (a.byteLength !== b.byteLength) {
          diffFiles.push(p);
        } else {
          for (let i = 0; i < a.byteLength; i += 1) {
            if (a[i] !== b[i]) {
              diffFiles.push(p);
              break;
            }
          }
        }
      } else {
        diffFiles.push(p);
      }
    }
    return {
      ran: true,
      ok: diffFiles.length === 0,
      diffFiles,
      warnings: reimported.warnings,
    };
  } catch (err) {
    return {
      ran: true,
      ok: false,
      diffFiles: [],
      warnings: [],
      error: (err as Error).message,
    };
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const { primaryLib, allLibs, autoLoadedLibraries, missingRequires } =
    loadLibrariesWithRequires(opts);
  const scriptHints = scanScriptHints(primaryLib);
  const realWeapons = primaryLib.weapons.filter((w) => !w.isSectionHeading);

  if (opts.list) {
    const entries: ListEntry[] = [];
    for (let i = 0; i < realWeapons.length; i += 1) {
      const w = realWeapons[i];
      const imported = importPxlWeapon(w, primaryLib, allLibs);
      const base = buildBaseWeaponProject(imported.project?.based_on || 'grenade');
      const merged = imported.project ? mergeImportedWeapon(base, imported.project) : base;
      const takeover = assessAirstrikeTakeover(merged);
      entries.push({
        index: i,
        itemName: w.itemName,
        id: w.id || '',
        name: w.name,
        fireType: merged.fireType,
        basedOn: merged.based_on,
        action: merged.action,
        burst: merged.burst,
        icon: w.icon,
        offeredSounds: imported.offeredSounds,
        takeover,
        summary: imported.summary,
      });
    }

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            mode: 'list',
            library: primaryLib.fileName,
            autoLoadedLibraries,
            missingRequires,
            scriptHints,
            weaponCount: entries.length,
            weapons: entries,
          },
          null,
          2,
        ),
      );
      return;
    }

    console.log(
      `${primaryLib.fileName}: ${entries.length} weapon(s), ${primaryLib.art.length} art/sound item(s), ${primaryLib.scripts.length} script(s)`,
    );
    if (autoLoadedLibraries.length > 0) {
      console.log(`Auto-loaded companion libs: ${autoLoadedLibraries.join(', ')}`);
    }
    if (missingRequires.length > 0) {
      console.log(`Missing requires: ${missingRequires.join(', ')}`);
    }
    if (scriptHints.hasCustomScriptLogic) {
      console.log(`Script hints (custom logic detected): ${scriptHints.detectedHooks.join(', ')}`);
    }
    for (const e of entries) {
      const takeoverTag = e.takeover.recommended
        ? ` [takeover recommended: ${e.takeover.reasons.length} reason(s)]`
        : '';
      console.log(
        `  #${e.index} ${e.name} (${e.fireType}/${e.basedOn}, action=${e.action}, burst=${e.burst})${takeoverTag}`,
      );
    }
    return;
  }

  const selected = selectWeapons(realWeapons, opts.weapons, opts.all);
  if (selected.length === 0) {
    throw new Error(`No non-heading weapons found in ${primaryLib.fileName}.`);
  }

  const libSlug = slugId(primaryLib.fileName.replace(/\.pxl$/i, ''), 'pxl_pack');
  const namespace =
    opts.namespace ||
    (opts.packId ? opts.packId.split('.')[0] : '') ||
    'wfws';
  const defaultPackId =
    selected.length === 1
      ? `${namespace}.${slugId(selected[0].weapon.id || selected[0].weapon.name, 'pxl_weapon')}`
      : `${namespace}.${libSlug}`;
  const packId = opts.packId || defaultPackId;
  const packName =
    opts.packName ||
    (selected.length === 1 ? selected[0].weapon.name : primaryLib.fileName.replace(/\.pxl$/i, ''));
  const author = opts.author || 'WormBench Author';
  const version = opts.version || '0.1.0';

  const basePack: PackProject = {
    id: packId,
    name: packName,
    author,
    version,
    weapons: [],
  };

  const weaponReports: WeaponReport[] = [];
  const allUnattachedSoundNames = new Set<string>();

  for (const { index, weapon } of selected) {
    const imported = importPxlWeapon(weapon, primaryLib, allLibs);
    if (!imported.success || !imported.project) {
      throw new Error(`Failed to import weapon "${weapon.name}": ${imported.error ?? 'unknown error'}`);
    }

    const donorOverride = selected.length === 1 && opts.donor ? opts.donor.replace(/^stock\./, '') : undefined;
    const baseProject = buildBaseWeaponProject(donorOverride || imported.project.based_on || 'grenade');
    let project = mergeImportedWeapon(baseProject, imported.project);

    // Apply namespace override
    const leafSlug = slugId(weapon.id || weapon.name, 'pxl_weapon');
    const wantedId = selected.length === 1 && opts.packId ? opts.packId : `${namespace}.${leafSlug}`;
    const prevFolder = sanitizeModFolder(project.id);
    project = { ...project, id: wantedId, author, version };
    if (prevFolder !== sanitizeModFolder(project.id)) {
      project = retargetWeaponArt(project, prevFolder, sanitizeModFolder(project.id));
    }

    if (selected.length === 1 && opts.slot) {
      project = { ...project, slot: opts.slot.replace(/^stock\./, '') };
    }
    if (donorOverride) {
      const customDonor = stockDonorBaseline(donorOverride);
      project = {
        ...project,
        based_on: donorOverride,
        ...(customDonor ? { donorBaseline: customDonor } : {}),
      };
    }

    // First-pass takeover assessment/application (before sound attachment)
    let takeoverApplied = false;
    let takeoverAssessment = assessAirstrikeTakeover(project);
    if (opts.takeover === 'auto' || opts.takeover === 'always') {
      const res = applyAirstrikeTakeover(project, { force: opts.takeover === 'always' });
      project = res.project;
      takeoverApplied = res.applied;
      takeoverAssessment = res.assessment;
    }

    // Optional heuristic WAV attachment from CSoundFile entries
    let attachedSounds: Record<string, string> = {};
    let unattachedSounds: string[] = [];
    if (opts.attachSounds) {
      const forceExplodeEligible =
        opts.takeover === 'auto' && project.fireType === 'cursor' && !project.teleport;
      const sndRes = attachOfferedSounds(
        project,
        imported.offeredSounds,
        primaryLib,
        allLibs,
        forceExplodeEligible,
      );
      project = sndRes.project;
      attachedSounds = sndRes.attached;
      unattachedSounds = sndRes.unattached;

      // Re-run auto takeover if attaching explosion/interval WAV now requires it
      if (opts.takeover === 'auto' && !takeoverApplied) {
        const res = applyAirstrikeTakeover(project);
        if (res.applied) {
          project = res.project;
          takeoverApplied = true;
          takeoverAssessment = res.assessment;
        }
      }
    } else {
      unattachedSounds = [...imported.offeredSounds];
    }
    for (const s of unattachedSounds) allUnattachedSoundNames.add(s);

    const id = adoptWeaponId(basePack, project.id);
    if (id !== project.id) {
      const oldFolder = sanitizeModFolder(project.id);
      project = retargetWeaponArt({ ...project, id }, oldFolder, sanitizeModFolder(id));
    }

    basePack.weapons.push(project);
    const warnings: string[] = [];
    if (takeoverAssessment.recommended && !takeoverApplied && opts.takeover === 'never') {
      warnings.push(
        `airstrike takeover recommended but disabled (--takeover never): ${takeoverAssessment.reasons.join('; ')}`,
      );
    }
    if (unattachedSounds.length > 0) {
      warnings.push(`unattached offered WAV(s): ${unattachedSounds.join(', ')}`);
    }

    weaponReports.push({
      index,
      itemName: weapon.itemName,
      sourceId: weapon.id || '',
      name: weapon.name,
      exportedId: project.id,
      fireType: project.fireType,
      basedOn: project.based_on,
      slot: project.slot,
      action: project.action,
      burst: project.burst,
      takeoverApplied,
      takeover: takeoverAssessment,
      attachedSounds,
      unattachedSounds,
      summary: imported.summary,
      warnings,
    });
  }

  const finalPack = basePack.weapons.length === 1 ? syncPackToSoleWeapon(basePack) : basePack;
  const emitted = await emitPackFiles(finalPack, {});
  const packFolder = sanitizeModFolder(finalPack.id);
  const stripped = stripPackPrefix(emitted, packFolder);

  // Run checkLua over every emitted weapon module
  const luaFindings: Record<string, LuaFinding[]> = {};
  let errorCount = 0;
  let warningCount = 0;
  for (const [relPath, content] of stripped) {
    if (!relPath.startsWith('weapons/') || !relPath.endsWith('.lua') || typeof content !== 'string') {
      continue;
    }
    const findings = checkLua(content);
    if (findings.length > 0) {
      luaFindings[relPath] = findings;
      for (const f of findings) {
        if (f.severity === 'error') errorCount += 1;
        else warningCount += 1;
      }
    }
  }

  // Write output bundle (if requested)
  let wroteOut = false;
  if (!opts.dryRun && opts.out) {
    writeFilesToDir(resolve(opts.out), stripped);
    wroteOut = true;
  }

  // Run wbcheck (using temp dir if dry-run)
  let wbcheck: WbcheckResult = { ran: false };
  if (opts.wbcheck) {
    if (wroteOut && opts.out) {
      wbcheck = runWbcheck(resolve(opts.out));
    } else {
      const tmp = mkdtempSync(join(tmpdir(), 'pxl-to-mod-wbcheck-'));
      try {
        writeFilesToDir(tmp, stripped);
        wbcheck = runWbcheck(tmp);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  }

  // Run optional round-trip verification
  let roundtrip: RoundtripResult = { ran: false, ok: true, diffFiles: [], warnings: [] };
  if (opts.roundtrip) {
    roundtrip = await runRoundtrip(emitted, finalPack.id);
  }

  const report = {
    mode: 'export',
    library: primaryLib.fileName,
    autoLoadedLibraries,
    missingRequires,
    scriptHints,
    pack: {
      id: finalPack.id,
      name: finalPack.name,
      author: finalPack.author,
      version: finalPack.version,
      weaponCount: finalPack.weapons.length,
    },
    outDir: wroteOut ? resolve(opts.out) : undefined,
    dryRun: opts.dryRun,
    fileCount: stripped.size,
    files: [...stripped.keys()].sort(),
    weapons: weaponReports,
    luaCheck: {
      errors: errorCount,
      warnings: warningCount,
      findings: luaFindings,
    },
    wbcheck,
    roundtrip,
  };

  // Optional extras dump (raw PX scripts, unattached WAVs, report.json)
  if (opts.extrasDir) {
    const extrasRoot = resolve(opts.extrasDir);
    mkdirSync(extrasRoot, { recursive: true });
    writeFileSync(join(extrasRoot, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
    if (primaryLib.scripts.length > 0) {
      const scriptsDir = join(extrasRoot, 'scripts');
      mkdirSync(scriptsDir, { recursive: true });
      for (const s of primaryLib.scripts) {
        const safeName = basename(s.name).replace(/[^A-Za-z0-9._-]/g, '_') || 'script.txt';
        writeFileSync(join(scriptsDir, safeName), s.text, 'utf8');
      }
    }
    const extraSounds = primaryLib.art.filter(
      (a) => a.kind === 'sound' && allUnattachedSoundNames.has(a.name),
    );
    if (extraSounds.length > 0) {
      const sndDir = join(extrasRoot, 'unattached_sounds');
      mkdirSync(sndDir, { recursive: true });
      for (const s of extraSounds) {
        const safeName = basename(s.name).replace(/[^A-Za-z0-9._-]/g, '_') || 'sound.wav';
        writeFileSync(join(sndDir, safeName), s.bytesOf());
      }
    }
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `${wroteOut ? 'Wrote' : 'Checked'} ${finalPack.id} (${finalPack.weapons.length} weapon(s), ${stripped.size} file(s))${wroteOut ? ` -> ${resolve(opts.out)}` : ''}`,
    );
    if (autoLoadedLibraries.length > 0) {
      console.log(`Auto-loaded companion libs: ${autoLoadedLibraries.join(', ')}`);
    }
    if (missingRequires.length > 0) {
      console.log(`Missing requires: ${missingRequires.join(', ')}`);
    }
    for (const w of weaponReports) {
      const takeoverLabel = w.takeoverApplied
        ? ' [airstrike takeover applied]'
        : w.takeover.recommended
          ? ' [airstrike takeover recommended]'
          : '';
      console.log(`  - ${w.name} -> ${w.exportedId} (${w.fireType}/${w.basedOn})${takeoverLabel}`);
      if (w.warnings.length > 0) {
        for (const msg of w.warnings) console.log(`      warn: ${msg}`);
      }
    }
    console.log(`checkLua: ${errorCount} error(s), ${warningCount} warning(s)`);
    if (wbcheck.ran) {
      console.log(`wbcheck: exit ${wbcheck.exitCode} (${wbcheck.executable})`);
      if (wbcheck.output) console.log(wbcheck.output);
    } else if (opts.wbcheck && wbcheck.output) {
      console.log(`wbcheck: skipped (${wbcheck.output})`);
    }
    if (roundtrip.ran) {
      console.log(
        `roundtrip: ${roundtrip.ok ? 'OK (byte identical)' : `DIFF (${roundtrip.diffFiles.length} file(s): ${roundtrip.diffFiles.slice(0, 6).join(', ')})`}${roundtrip.error ? ` error=${roundtrip.error}` : ''}`,
      );
    }
  }

  const failedLua = !opts.allowErrors && errorCount > 0;
  const failedWbcheck = wbcheck.ran && wbcheck.exitCode !== 0;
  const failedRoundtrip = roundtrip.ran && !roundtrip.ok;
  if (failedLua || failedWbcheck || failedRoundtrip) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`pxl_to_mod error: ${(err as Error).message}`);
  process.exit(1);
});
