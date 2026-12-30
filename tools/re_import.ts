/**
 * CLI tool that re-imports WormBench API 5 mod bundles through the exact same
 * importer and pack emitter pipeline the app uses (`readBundles`, `readWeapons`,
 * `importBundlePack`, `retargetWeaponArt`, `emitPackFiles`), with optional
 * multi-bundle merging and `--raw` passthrough for hand-written Lua mods.
 *
 * Usage:
 *   bun run tools/re_import.ts <inputDir...> --out <outputDir> [options]
 *
 * Options:
 *   --scan                  Treat each inputDir as a parent folder of bundles
 *   --merge                 Merge all bundles into one pack at --out
 *   --pack-id <id>          Bundle id for merged pack (default: slug of pack-name)
 *   --pack-name <name>      Display name for merged pack (default: "Merged Pack")
 *   --author <author>       Bundle author for merged pack (default: "WormBench Author")
 *   --version <ver>         Bundle version for merged pack (default: "1.0.0")
 *   --raw <a,b,...>         Comma-separated folder names or bundle IDs to merge verbatim
 *   --no-map-actors         Disable actorBase.map on imported weapons before emitting
 *   --wbcheck               Run wbcheck.exe on the output bundle(s)
 *   --dry-run               Run import and validation without writing files to disk
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { PackProject, WeaponProject } from '../src/types/weapon';
import { readBundles, readWeapons, type ModFile } from '../src/utils/modLib/scan';
import { importBundlePack } from '../src/utils/modLib/importPack';
import { parseToml, type TomlValue } from '../src/utils/modLib/modToml';
import { emitPackFiles } from '../src/utils/packExporter';
import { adoptWeaponId, retargetWeaponArt, slugFromName, weaponFolder } from '../src/utils/pack';
import { sanitizeModFolder } from '../src/utils/luaGenerator';
import { checkLua } from '../src/utils/luaCheck';
import { isUnderNamespace, slugId } from '../src/utils/weaponId';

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

interface CliOptions {
  inputs: string[];
  out: string;
  scan: boolean;
  merge: boolean;
  packId?: string;
  packName?: string;
  author?: string;
  version?: string;
  raw: Set<string>;
  noMapActors: boolean;
  wbcheck: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    inputs: [],
    out: '',
    scan: false,
    merge: false,
    raw: new Set<string>(),
    noMapActors: false,
    wbcheck: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--scan') opts.scan = true;
    else if (arg === '--merge') opts.merge = true;
    else if (arg === '--no-map-actors') opts.noMapActors = true;
    else if (arg === '--wbcheck') opts.wbcheck = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--out' && i + 1 < argv.length) opts.out = argv[++i];
    else if (arg === '--pack-id' && i + 1 < argv.length) opts.packId = argv[++i];
    else if (arg === '--pack-name' && i + 1 < argv.length) opts.packName = argv[++i];
    else if (arg === '--author' && i + 1 < argv.length) opts.author = argv[++i];
    else if (arg === '--version' && i + 1 < argv.length) opts.version = argv[++i];
    else if (arg === '--raw' && i + 1 < argv.length) {
      for (const item of argv[++i].split(',')) {
        const trimmed = item.trim();
        if (trimmed) opts.raw.add(trimmed.toLowerCase());
      }
    } else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: bun run tools/re_import.ts <inputDir...> --out <outputDir> [options]

Options:
  --scan                  Treat each inputDir as a parent directory of bundles
  --merge                 Merge all bundles into one pack at --out
  --pack-id <id>          Bundle id for merged pack
  --pack-name <name>      Display name for merged pack
  --author <author>       Bundle author for merged pack
  --version <ver>         Bundle version for merged pack
  --raw <a,b,...>         Comma-separated folder names or bundle IDs to merge verbatim
  --no-map-actors         Disable actorBase.map on imported weapons before emitting
  --wbcheck               Run wbcheck.exe on the output bundle(s)
  --dry-run               Run import and validation without writing files to disk`);
      process.exit(0);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      opts.inputs.push(arg);
    }
  }
  if (opts.inputs.length === 0) {
    throw new Error('Missing input directory. Pass one or more bundle paths (or parent dir with --scan).');
  }
  if (!opts.out && !opts.dryRun) {
    throw new Error('Missing --out <outputDir> (or pass --dry-run).');
  }
  return opts;
}

function sanitizeEmDash(text: string): string {
  return text.replace(/\s*\u2014\s*/g, ', ');
}

function isTextFile(path: string): boolean {
  return /\.(lua|toml)$/i.test(path);
}

/**
 * Walk a bundle root into ModFile entries, skipping any nested duplicate bundle
 * directory containing its own `mod.toml` (e.g. `machinebeam/machinebeam/`) and
 * root-level `test_*.lua` harnesses unless referenced by `mod.toml` entry fields.
 */
function readBundleTree(bundleDir: string): { files: ModFile[]; skipped: string[] } {
  const skipped: string[] = [];
  const rootManifestPath = join(bundleDir, 'mod.toml');
  const referencedEntries = new Set<string>();
  if (existsSync(rootManifestPath)) {
    const doc = parseToml(readFileSync(rootManifestPath, 'utf8'));
    for (const comp of doc.components) {
      if (typeof comp.entry === 'string' && comp.entry.trim()) {
        referencedEntries.add(comp.entry.trim().replace(/\\/g, '/'));
      }
    }
  }

  const out: ModFile[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const rel = relative(bundleDir, full).split('\\').join('/');
      const st = statSync(full);
      if (st.isDirectory()) {
        if (existsSync(join(full, 'mod.toml'))) {
          skipped.push(`skipped nested bundle duplicate: ${rel}`);
          continue;
        }
        walk(full);
      } else {
        const isRootTest = !rel.includes('/') && /^test_.*\.lua$/i.test(name);
        if (isRootTest && !referencedEntries.has(rel)) {
          skipped.push(`skipped root test harness: ${rel}`);
          continue;
        }
        if (isTextFile(rel)) {
          out.push({ path: rel, text: readFileSync(full, 'utf8') });
        } else {
          out.push({ path: rel, text: '', bytes: new Uint8Array(readFileSync(full)) });
        }
      }
    }
  };
  walk(bundleDir);
  out.sort((a, b) => a.path.localeCompare(b.path));
  return { files: out, skipped };
}

function discoverBundleDirs(inputs: string[], scan: boolean): string[] {
  const dirs: string[] = [];
  for (const rawInput of inputs) {
    const full = resolve(rawInput);
    if (!existsSync(full) || !statSync(full).isDirectory()) {
      throw new Error(`Input directory does not exist: ${full}`);
    }
    if (scan) {
      const children = readdirSync(full)
        .map((name) => join(full, name))
        .filter((p) => statSync(p).isDirectory() && existsSync(join(p, 'mod.toml')))
        .sort((a, b) => basename(a).localeCompare(basename(b)));
      dirs.push(...children);
    } else {
      if (!existsSync(join(full, 'mod.toml'))) {
        throw new Error(`No mod.toml found in ${full} (did you mean --scan?)`);
      }
      dirs.push(full);
    }
  }
  return dirs;
}

function writeBundleFiles(outDir: string, files: Map<string, string | Uint8Array>): void {
  if (existsSync(outDir)) {
    rmSync(outDir, { recursive: true, force: true });
  }
  mkdirSync(outDir, { recursive: true });
  for (const [relPath, content] of files) {
    const full = join(outDir, relPath);
    mkdirSync(dirname(full), { recursive: true });
    if (typeof content === 'string') {
      writeFileSync(full, content, 'utf8');
    } else {
      writeFileSync(full, content);
    }
  }
}

function stripPackPrefix(files: Map<string, string | Uint8Array>, packFolder: string): Map<string, string | Uint8Array> {
  const prefix = `${packFolder}/`;
  const out = new Map<string, string | Uint8Array>();
  for (const [path, content] of files) {
    if (path.startsWith(prefix)) {
      out.set(path.slice(prefix.length), content);
    } else {
      out.set(path, content);
    }
  }
  return out;
}

function tomlString(s: string): string {
  return JSON.stringify(sanitizeEmDash(s));
}

function formatTomlValue(v: TomlValue): string {
  if (typeof v === 'string') return tomlString(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[${v.map(formatTomlValue).join(', ')}]`;
  if (v && typeof v === 'object') {
    const pairs = Object.entries(v).map(([k, val]) => `${k} = ${formatTomlValue(val as TomlValue)}`);
    return `{ ${pairs.join(', ')} }`;
  }
  return '""';
}

function formatSpriteSection(path: string, decl: Record<string, TomlValue>): string {
  const lines = [`[sprites.${JSON.stringify(path)}]`];
  for (const [k, v] of Object.entries(decl)) {
    lines.push(`${k} = ${formatTomlValue(v)}`);
  }
  return lines.join('\n');
}

function deriveRawSlug(compId: string, compName: string, entryPath: string): string {
  const last = compId.includes('.') ? compId.slice(compId.lastIndexOf('.') + 1) : compId;
  if (!last || /^new_weapon$/i.test(last)) {
    return slugFromName(compName || basename(entryPath, '.lua'));
  }
  return slugId(last) || slugFromName(compName);
}

interface RawAddition {
  bundleDir: string;
  bundleId: string;
  bundleAuthor: string;
  bundleFolder: string;
  dependencies: string[];
  componentsToml: string[];
  spriteSections: Map<string, Record<string, TomlValue>>;
  files: Map<string, string | Uint8Array>;
  report: string[];
}

function prepareRawBundle(
  bundleDir: string,
  packId: string,
  takenFolders: Set<string>,
  skipFiles: string[],
): RawAddition {
  const folderName = basename(bundleDir);
  const manifestText = readFileSync(join(bundleDir, 'mod.toml'), 'utf8');
  const doc = parseToml(manifestText);
  const bundleId = typeof doc.values.id === 'string' ? doc.values.id : folderName;
  const bundleAuthor = typeof doc.values.author === 'string' ? doc.values.author : 'WormBench Author';
  const deps = Array.isArray(doc.values.dependencies)
    ? doc.values.dependencies.filter((d): d is string => typeof d === 'string')
    : [];

  const { files, skipped } = readBundleTree(bundleDir);
  skipFiles.push(...skipped);
  const byPath = new Map<string, ModFile>();
  for (const f of files) byPath.set(f.path, f);

  const outFiles = new Map<string, string | Uint8Array>();
  const spriteSections = new Map<string, Record<string, TomlValue>>();
  const componentsToml: string[] = [];
  const report: string[] = [];

  for (const comp of doc.components) {
    const rawId = typeof comp.id === 'string' ? comp.id : bundleId;
    const compName = typeof comp.name === 'string' ? comp.name : rawId;
    const entry = typeof comp.entry === 'string' ? comp.entry.replace(/\\/g, '/') : '';
    const compType = typeof comp.type === 'string' ? comp.type : 'weapon';
    if (compType !== 'weapon' || !entry) {
      report.push(`  [raw skip] non-weapon or missing entry: ${rawId}`);
      continue;
    }

    const baseSlug = deriveRawSlug(rawId, compName, entry);
    let slug = baseSlug;
    let attempt = 2;
    while (takenFolders.has(slug.toLowerCase())) {
      slug = `${baseSlug}_${attempt}`;
      attempt += 1;
    }
    takenFolders.add(slug.toLowerCase());
    const newId = `${packId}.${slug}`;
    const newEntry = `weapons/${slug}.lua`;

    const entryFile = byPath.get(entry);
    if (!entryFile) {
      throw new Error(`Raw bundle ${folderName} is missing entry file: ${entry}`);
    }
    let lua = entryFile.text;

    // Collect local sprite/sound path references in Lua, icon, and [sprites.*].
    // Supports string concatenation constants like `local SPR_DIR = "sprites/foo/"` + `SPR_DIR .. "bar.png"`.
    const consts = new Map<string, string>();
    for (const m of lua.matchAll(/\blocal\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(["'])((?:sprites|sounds)\/[^"']*)\2/g)) {
      consts.set(m[1], m[3]);
    }
    for (const m of lua.matchAll(/\blocal\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Za-z_][A-Za-z0-9_]*)\s*\.\.\s*(["'])([^"']+)\3/g)) {
      const base = consts.get(m[2]);
      if (base !== undefined) consts.set(m[1], base + m[4]);
    }

    const refs = new Set<string>();
    for (const val of consts.values()) {
      if (/\.(png|wav|ogg|jpg|jpeg)$/i.test(val)) refs.add(val);
    }
    for (const m of lua.matchAll(/(["'])((?:sprites|sounds)\/[^"']+\.(?:png|wav|ogg|jpg|jpeg))\1/gi)) {
      refs.add(m[2]);
    }
    const rawIcon = typeof comp.icon === 'string' ? comp.icon.replace(/\\/g, '/') : '';
    if (rawIcon && (rawIcon.startsWith('sprites/') || rawIcon.startsWith('sounds/'))) {
      refs.add(rawIcon);
    }

    // Build source -> target asset mapping, disambiguating basename collisions across source folders.
    const assetMap = new Map<string, string>();
    const usedTargetPaths = new Set<string>();
    const sortedRefs = [...refs].sort();
    for (const ref of sortedRefs) {
      if (!byPath.has(ref)) continue;
      const parts = ref.split('/');
      if (parts.length < 3) continue;
      const kind = parts[0]; // sprites | sounds
      const srcFolder = parts[1];
      const tail = parts.slice(2).join('/');
      let target = `${kind}/${slug}/${tail}`;
      if (usedTargetPaths.has(target)) {
        const safeSrc = slugId(srcFolder);
        const dirPart = tail.includes('/') ? tail.slice(0, tail.lastIndexOf('/') + 1) : '';
        const basePart = tail.includes('/') ? tail.slice(tail.lastIndexOf('/') + 1) : tail;
        target = `${kind}/${slug}/${dirPart}${safeSrc}_${basePart}`;
      }
      usedTargetPaths.add(target);
      assetMap.set(ref, target);
      const fileObj = byPath.get(ref)!;
      outFiles.set(target, fileObj.bytes ?? fileObj.text);
    }

    // Rewrite references in Lua: first specific file paths, then folder prefix constants.
    for (const [src, dst] of [...assetMap.entries()].sort((a, b) => b[0].length - a[0].length)) {
      if (src !== dst) {
        lua = lua.split(src).join(dst);
      }
    }
    // Rewrite directory prefix constants like `local SPR_DIR = "sprites/old/"` when all files moved uniformly.
    for (const [constName, val] of consts) {
      if (!val.endsWith('/')) continue;
      const m = /^(sprites|sounds)\/([^/]+)\/$/.exec(val);
      if (!m) continue;
      const kind = m[1];
      const oldFolder = m[2];
      if (oldFolder === slug) continue;
      const re = new RegExp(`(\\blocal\\s+${constName}\\s*=\\s*["'])${kind}/${oldFolder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(["'])`, 'g');
      lua = lua.replace(re, `$1${kind}/${slug}/$2`);
    }

    const mappedIcon = rawIcon ? (assetMap.get(rawIcon) ?? rawIcon) : '';
    const desc = typeof comp.description === 'string' ? sanitizeEmDash(comp.description) : '';
    const authors =
      Array.isArray(comp.authors) && comp.authors.length > 0
        ? comp.authors.filter((a): a is string => typeof a === 'string')
        : bundleAuthor && bundleAuthor !== 'WormBench Author'
          ? [bundleAuthor]
          : [];

    const blockLines = [
      '[[components]]',
      `id = ${tomlString(newId)}`,
      'type = "weapon"',
      `name = ${tomlString(compName)}`,
    ];
    if (authors.length > 0) blockLines.push(`authors = ${formatTomlValue(authors)}`);
    if (desc) blockLines.push(`description = ${tomlString(desc)}`);
    blockLines.push(`entry = ${tomlString(newEntry)}`);
    if (mappedIcon) blockLines.push(`icon = ${tomlString(mappedIcon)}`);
    if (comp.default_position && typeof comp.default_position === 'object') {
      blockLines.push(`default_position = ${formatTomlValue(comp.default_position)}`);
    }
    componentsToml.push(blockLines.join('\n'));

    // Copy sprite declarations for mapped assets.
    for (const [srcPath, decl] of Object.entries(doc.spriteDecls)) {
      const targetPath = assetMap.get(srcPath);
      if (targetPath && Object.keys(decl).length > 0) {
        spriteSections.set(targetPath, decl);
      }
    }

    outFiles.set(newEntry, lua);

    const luaFindings = checkLua(lua, { mode: 'module' });
    const errCount = luaFindings.filter((f) => f.severity === 'error').length;
    const warnCount = luaFindings.filter((f) => f.severity === 'warning').length;
    report.push(
      `  [raw] ${rawId} -> ${newId} ("${compName}") | ${assetMap.size} asset(s) | checkLua: ${errCount} err, ${warnCount} warn`,
    );
    for (const f of luaFindings) {
      if (f.severity === 'error' || f.severity === 'warning') {
        report.push(`    ${f.severity}[${f.rule}] L${f.line}: ${f.message}`);
      }
    }
  }

  return {
    bundleDir,
    bundleId,
    bundleAuthor,
    bundleFolder: folderName,
    dependencies: deps,
    componentsToml,
    spriteSections,
    files: outFiles,
    report,
  };
}

function mergeRawIntoManifest(baseToml: string, rawAdditions: RawAddition[]): string {
  if (rawAdditions.length === 0) return baseToml;

  // Merge dependencies into the top-level `dependencies = [...]` line (or insert one before first [[components]]).
  const doc = parseToml(baseToml);
  const existingDeps = Array.isArray(doc.values.dependencies)
    ? doc.values.dependencies.filter((d): d is string => typeof d === 'string')
    : [];
  const mergedDeps = new Set<string>(existingDeps);
  for (const raw of rawAdditions) {
    for (const dep of raw.dependencies) mergedDeps.add(dep);
  }
  const depLine = `dependencies = [${[...mergedDeps].map((d) => JSON.stringify(d)).join(', ')}]`;
  let out = baseToml;
  if (/^dependencies\s*=\s*\[[^\]]*\]/m.test(out)) {
    out = out.replace(/^dependencies\s*=\s*\[[^\]]*\]/m, depLine);
  } else {
    out = out.replace(/\n(\[\[components\]\])/, `\n${depLine}\n\n$1`);
  }

  const existingSprites = new Set<string>(Object.keys(doc.spriteDecls));
  const extraBlocks: string[] = [];
  for (const raw of rawAdditions) {
    for (const block of raw.componentsToml) {
      extraBlocks.push(block);
    }
    for (const [path, decl] of raw.spriteSections) {
      if (!existingSprites.has(path)) {
        existingSprites.add(path);
        extraBlocks.push(formatSpriteSection(path, decl));
      }
    }
  }

  return `${out.trimEnd()}\n\n${extraBlocks.join('\n\n')}\n`;
}

function runWbcheck(bundleDir: string): { ok: boolean; output: string } {
  const wbcheck = WBCHECK_CANDIDATES.find((p) => existsSync(p));
  if (!wbcheck) {
    return { ok: false, output: 'wbcheck.exe not found in known locations' };
  }
  const res = spawnSync(wbcheck, ['--format', 'pretty', bundleDir], { encoding: 'utf8' });
  const output = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim();
  return { ok: res.status === 0, output };
}

function remapIntraPackRefs(
  weapons: WeaponProject[],
  idMap: Map<string, string>,
): WeaponProject[] {
  const mapId = (id: string) => idMap.get(id) ?? id;
  const mapList = (list?: string[]) => list?.map(mapId);
  return weapons.map((entry) => ({
    ...entry,
    ...(entry.requires ? { requires: mapList(entry.requires) } : {}),
    ...(entry.conflicts ? { conflicts: mapList(entry.conflicts) } : {}),
    ...(entry.launches ? { launches: mapList(entry.launches) } : {}),
    ...(entry.armageddon?.payloads?.some((p) => p.source === 'bundle' && p.weaponId)
      ? {
          armageddon: {
            ...entry.armageddon,
            payloads: entry.armageddon.payloads.map((p) =>
              p.source === 'bundle' && p.weaponId ? { ...p, weaponId: mapId(p.weaponId) } : p,
            ),
          },
        }
      : {}),
    ...(entry.actorBase?.firing?.payloads?.some((p) => p.source === 'bundle' && p.weaponId)
      ? {
          actorBase: {
            ...entry.actorBase,
            firing: {
              ...entry.actorBase.firing,
              payloads: entry.actorBase.firing.payloads.map((p) =>
                p.source === 'bundle' && p.weaponId ? { ...p, weaponId: mapId(p.weaponId) } : p,
              ),
            },
          },
        }
      : {}),
  }));
}

async function importSingleBundle(bundleDir: string, noMapActors: boolean) {
  const { files, skipped } = readBundleTree(bundleDir);
  const bundles = readBundles(files);
  if (bundles.length === 0) {
    throw new Error(`No readable bundle found in ${bundleDir}`);
  }
  const bundle = bundles[0];
  const weapons = readWeapons(bundles, files);
  const imported = await importBundlePack(bundle, weapons, files);
  const wepByCompId = new Map(weapons.map((w) => [w.componentId, w]));

  const updatedWeapons = imported.pack.weapons.map((w, idx) => {
    const srcWep = weapons[idx] ?? wepByCompId.get(w.id);
    let next = w;
    if ((!next.authors || next.authors.length === 0) && bundle.author && bundle.author !== 'WormBench Author') {
      next = { ...next, authors: [bundle.author] };
    }
    if (noMapActors && next.actorBase?.map?.enabled) {
      next = { ...next, actorBase: { ...next.actorBase, map: { ...next.actorBase.map, enabled: false } } };
    }
    return { weapon: next, srcId: srcWep?.componentId ?? w.id };
  });

  return {
    bundle,
    imported,
    skipped,
    weapons: updatedWeapons,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const bundleDirs = discoverBundleDirs(opts.inputs, opts.scan);
  if (bundleDirs.length === 0) {
    throw new Error('No bundles found to process.');
  }

  let hasError = false;

  if (opts.merge) {
    const packName = opts.packName || 'Merged Pack';
    const packId = opts.packId || slugFromName(packName);
    const packAuthor = opts.author || 'WormBench Author';
    const packVersion = opts.version || '1.0.0';
    const packFolder = sanitizeModFolder(packId);

    const mergedPack: PackProject = {
      id: packId,
      name: packName,
      author: packAuthor,
      version: packVersion,
      weapons: [],
    };
    const idMap = new Map<string, string>();
    const takenFolders = new Set<string>();
    const rawAdditions: RawAddition[] = [];

    console.log(`Merging ${bundleDirs.length} bundle(s) into "${packName}" (${packId})...`);

    for (const dir of bundleDirs) {
      const folderName = basename(dir);
      const manifestDoc = parseToml(readFileSync(join(dir, 'mod.toml'), 'utf8'));
      const manifestId = typeof manifestDoc.values.id === 'string' ? manifestDoc.values.id : folderName;
      const isRaw =
        opts.raw.has(folderName.toLowerCase()) || opts.raw.has(manifestId.toLowerCase());

      if (isRaw) {
        const skipped: string[] = [];
        const raw = prepareRawBundle(dir, packId, takenFolders, skipped);
        rawAdditions.push(raw);
        console.log(`\n[${folderName}] (${manifestId}) -> RAW passthrough`);
        for (const s of skipped) console.log(`  note: ${s}`);
        for (const line of raw.report) console.log(line);
        continue;
      }

      const res = await importSingleBundle(dir, opts.noMapActors);
      console.log(`\n[${folderName}] (${res.bundle.id}) -> RE-IMPORT`);
      for (const s of res.skipped) console.log(`  note: ${s}`);
      for (const w of res.imported.warnings) console.log(`  WARN: ${w}`);
      for (const n of res.imported.notes) console.log(`  note: ${n}`);

      for (const { weapon, srcId } of res.weapons) {
        const origFolder = weaponFolder(weapon);
        const desired = `${packId}.${origFolder}`;
        let id = adoptWeaponId(mergedPack, desired);
        // Also avoid colliding with any raw folder already reserved.
        let attempt = 2;
        while (takenFolders.has(weaponFolder({ id } as WeaponProject).toLowerCase())) {
          id = `${desired}_${attempt}`;
          attempt += 1;
        }
        const newFolder = weaponFolder({ id } as WeaponProject);
        takenFolders.add(newFolder.toLowerCase());
        idMap.set(srcId, id);
        idMap.set(weapon.id, id);

        let entry: WeaponProject = { ...weapon, id };
        if (origFolder !== newFolder) {
          entry = retargetWeaponArt(entry, origFolder, newFolder);
        }
        if (entry.description) {
          entry = { ...entry, description: sanitizeEmDash(entry.description) };
        }
        if (entry.actorBase?.map?.enabled) {
          const keepKind =
            entry.actorBase.map.kindId && isUnderNamespace(entry.actorBase.map.kindId, packId)
              ? entry.actorBase.map.kindId
              : '';
          entry = { ...entry, actorBase: { ...entry.actorBase, map: { ...entry.actorBase.map, kindId: keepKind } } };
        }
        mergedPack.weapons.push(entry);

        const flags: string[] = [];
        if (entry.melee?.enabled) flags.push('melee');
        if (entry.beam?.enabled) flags.push('beam');
        if (entry.fireSequence?.enabled) flags.push('fire_seq');
        if (entry.actorBase?.enabled) flags.push(entry.actorBase.map?.enabled ? 'actor+map' : 'actor');
        if (entry.armageddon?.enabled) flags.push('armageddon');
        if (entry.airstrike?.enabled) flags.push('airstrike');
        if (entry.carriedLua) flags.push('carried_lua');
        console.log(
          `  [re-import] ${srcId} -> ${id} ("${entry.name}") | donor=${entry.based_on} fireType=${entry.fireType}${flags.length ? ` | ${flags.join(', ')}` : ''}`,
        );
      }
    }

    mergedPack.weapons = remapIntraPackRefs(mergedPack.weapons, idMap);

    let outputFiles: Map<string, string | Uint8Array>;
    if (mergedPack.weapons.length > 0) {
      const emitted = await emitPackFiles(mergedPack, {}, async () => null);
      outputFiles = stripPackPrefix(emitted, packFolder);
    } else {
      outputFiles = new Map<string, string | Uint8Array>();
      outputFiles.set(
        'mod.toml',
        `id = ${JSON.stringify(packId)}\nname = ${JSON.stringify(packName)}\nversion = ${JSON.stringify(packVersion)}\nauthor = ${JSON.stringify(packAuthor)}\napi_version = 5\nformat_version = 2\ndependencies = []\n\n[[components]]\n`,
      );
    }

    // Check Lua on editor-emitted modules.
    for (const [path, content] of outputFiles) {
      if (path.startsWith('weapons/') && path.endsWith('.lua') && typeof content === 'string') {
        const findings = checkLua(content, { mode: 'module' });
        for (const f of findings) {
          if (f.severity === 'error') {
            hasError = true;
            console.log(`  ERROR[${f.rule}] ${path}:${f.line}: ${f.message}`);
          } else if (f.severity === 'warning') {
            console.log(`  WARN[${f.rule}] ${path}:${f.line}: ${f.message}`);
          }
        }
      }
    }

    // Merge raw passthrough bundles into mod.toml and outputFiles.
    if (rawAdditions.length > 0) {
      const baseToml = String(outputFiles.get('mod.toml') ?? '');
      outputFiles.set('mod.toml', mergeRawIntoManifest(baseToml, rawAdditions));
      for (const raw of rawAdditions) {
        for (const [path, content] of raw.files) {
          if (outputFiles.has(path)) {
            console.log(`  WARN: raw file overwrites existing path: ${path}`);
          }
          outputFiles.set(path, content);
        }
      }
    }

    if (opts.dryRun) {
      console.log(`\nDry run complete: ${outputFiles.size} file(s) would be written.`);
    } else {
      const outDir = resolve(opts.out);
      writeBundleFiles(outDir, outputFiles);
      console.log(`\nWrote ${outputFiles.size} file(s) to ${outDir}`);
      if (opts.wbcheck) {
        const wb = runWbcheck(outDir);
        console.log(`\nwbcheck:\n${wb.output}`);
        if (!wb.ok) hasError = true;
      }
    }
  } else {
    // Individual re-import per bundle.
    for (const dir of bundleDirs) {
      const folderName = basename(dir);
      const res = await importSingleBundle(dir, opts.noMapActors);
      const pack: PackProject = {
        ...res.imported.pack,
        weapons: res.weapons.map((w) => w.weapon),
      };
      const packFolder = sanitizeModFolder(pack.id);
      const emitted = await emitPackFiles(pack, {}, async () => null);
      const outputFiles = stripPackPrefix(emitted, packFolder);

      console.log(`\n[${folderName}] (${res.bundle.id}) -> ${outputFiles.size} file(s)`);
      for (const s of res.skipped) console.log(`  note: ${s}`);
      for (const w of res.imported.warnings) console.log(`  WARN: ${w}`);
      for (const n of res.imported.notes) console.log(`  note: ${n}`);
      for (const { weapon, srcId } of res.weapons) {
        console.log(
          `  ${srcId} -> ${weapon.id} ("${weapon.name}") | donor=${weapon.based_on} fireType=${weapon.fireType}${weapon.carriedLua ? ' | carried_lua' : ''}`,
        );
      }

      if (!opts.dryRun) {
        const target = bundleDirs.length === 1 ? resolve(opts.out) : join(resolve(opts.out), folderName);
        writeBundleFiles(target, outputFiles);
        console.log(`  wrote -> ${target}`);
        if (opts.wbcheck) {
          const wb = runWbcheck(target);
          console.log(`  wbcheck:\n${wb.output}`);
          if (!wb.ok) hasError = true;
        }
      }
    }
  }

  if (hasError) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
