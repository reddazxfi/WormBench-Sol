/**
 * Localization guard: scans every `__t`/`tc`/`tn`/`count` call site and checks
 * each locale catalog against it. Exits 1 when something is wrong.
 *
 *   bun run tools/check_i18n.ts
 *   bun run tools/check_i18n.ts --strict
 *
 * Checks:
 * - Unknown keys: a catalog key with no call site anywhere (data-table labels
 *   wrapped at render time are allowlisted below).
 * - Placeholder drift: `{name}` in a translation must match the English key.
 * - Markup: translations must not introduce HTML into a plain-text key.
 * - Coverage: per locale and per domain file, plus a total.
 * - `--strict`: core locales must translate 100% of the known keys.
 * - Banned calques and glossary terms per locale (LocaleLintRules).
 * - Plurals: form counts and `1/2/5/21` resolution for every plural key.
 * - Generated Lua/TOML must be byte-identical in English and Russian, because
 *   the export is a source artifact and never follows the interface language.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES } from '../src/i18n/registry';
import { generateLuaCode } from '../src/utils/luaGenerator';
import { setLocale } from '../src/i18n/core';
import { stockDonor, stockDonorBaseline } from '../src/data/stockDonors';
import { DEFAULT_BODY } from '../src/data/defaults';
import type { WeaponProject } from '../src/types/weapon';

const STRICT = process.argv.includes('--strict');
const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const LOCALE_ROOT = join(SRC, 'i18n', 'locales');
const MAX_KEYS_PER_FILE = 250;

// Strings that reach `__t` through data tables (`__t(cam.label)` and friends)
// instead of a string literal. Keep this list short and explain each family.
const DATA_TABLE_KEYS = new Set([
  '6-role flight sprite builder (main, bits, homing, roam, dig) & brush particle trail',
  'Action', 'Aiming', 'Armageddon Shower', 'Audio', 'Beam Active', 'Buf',
  'Close-up on shooter grip, poses, muzzle & melee scan box', 'Custom Audio', 'FX',
  'FX Libraries', 'Fire Sequential', 'Flame Stream', 'Flight Sprites & Trail',
  'Focus target worms, craters, blast rings & stamps',
  'Frame sky corridor for Air Strikes & Armageddon', 'Full unified range overview',
  'Generated Lua, mod.toml, profile, custom callbacks, carried Lua & dependencies',
  'Held art grip, buffer/fire pose strips, worm_sprites, swing clip & muzzle flash',
  'Hold', 'Hold & Worm Poses', 'Inspecting Aim Pose', 'Inspecting Buffer Pose',
  'Inspecting Firing Pose', 'Loadout', 'Lua', 'Lua & Bundle Export', 'Melee Swing',
  'Multi-shot cadence, wind-up buffer, custom intervals, pellets & spread',
  'Name, ID, panel icon, fire type, donor template, ammo, delay & options',
  'PCM WAV audio for launch, explosions and flight interval', 'Payload', 'Physics',
  'Pre-Buffer Charge', 'Ready', 'Scan WA DATA\\Level\\', 'Seq', 'Sky', 'Sprites',
  'Stage', 'Teleport Target', 'Timed Fuse', 'True 1:1 game pixel scale', 'Wind-Up Buffer',
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || entry.name === 'i18n') continue;
      walk(path, out);
    } else if (/\.tsx?$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

function domainOf(file: string): string {
  const lower = file.toLowerCase().replace(/\\/g, '/');
  if (/recordeditor/.test(lower)) return 'schema';
  if (/beamcard|beamprebuffercard|beampreview/.test(lower)) return 'record';
  if (/airstrikecard|airstrikepreview|projectilesimulation/.test(lower)) return 'record.airstrike';
  if (/meleecard/.test(lower)) return 'record.melee';
  if (/weaponoptions/.test(lower)) return 'record';
  if (/effects|emittercard|terrainstamp|contactaura|firesequence/.test(lower)) return 'effects';
  if (/emitterpreview|explosionpreview|ribbontrailpreview/.test(lower)) return 'effects.layers';
  if (/holdpreview|wormspritespanel|flightroleeditor/.test(lower)) return 'hold';
  if (/modal|pxl|modbrowser|wepimport|bundle|carriedlua|luafindings|packsprit/.test(lower)) return 'modals';
  return 'shell';
}

interface Site {
  key: string;
  file: string;
  line: number;
  domain: string;
}

const sites: Site[] = [];
const siteKeys = new Set<string>();
for (const file of walk(SRC)) {
  const source = readFileSync(file, 'utf8');
  const lines = source.split(/\r?\n/);
  const patterns = [
    /__t\(\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1\s*[,)]/g,
    /\btc\(\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1\s*,\s*(['"])((?:\\.|(?!\3)[\s\S])*)\3/g,
    /\btn\(\s*[^,]+,\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1/g,
    /\bcount\(\s*[^,]+,\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const key = match[2] + (match[4] !== undefined ? '::' + match[4] : '');
      const line = source.slice(0, match.index ?? 0).split('\n').length;
      sites.push({ key, file: file.replace(ROOT + '\\', '').replace(/\\/g, '/'), line, domain: domainOf(file) });
      siteKeys.add(key);
      if (match[4] !== undefined) siteKeys.add(match[4]);
    }
  }
  void lines;
}

interface LocaleData {
  id: string;
  messages: Map<string, string>;
  plurals: Record<string, string[]>;
  files: Map<string, { key: string; value: string }[]>;
  fileKeys: Set<string>;
}

function loadLocale(id: string): LocaleData {
  const dir = join(LOCALE_ROOT, id);
  const messages = new Map<string, string>();
  const files = new Map<string, { key: string; value: string }[]>();
  let plurals: Record<string, string[]> = {};
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
      const data = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      if (name === 'plurals.json') {
        plurals = data as Record<string, string[]>;
        continue;
      }
      const entries = Object.entries(data as Record<string, string>).map(([key, value]) => ({ key, value }));
      files.set(name, entries);
      for (const entry of entries) {
        if (messages.has(entry.key)) {
          problems.push(`${id}/${name}: duplicate key ${JSON.stringify(entry.key)} (already in another file)`);
        }
        messages.set(entry.key, entry.value);
      }
    }
  }
  return { id, messages, plurals, files, fileKeys: new Set(messages.keys()) };
}

const problems: string[] = [];
const locales = LOCALES.map((entry) => ({ def: entry, data: loadLocale(entry.id) }));
const english = locales.find((entry) => entry.def.id === 'en')!;
void english;

// ---- catalog sanity -------------------------------------------------------
for (const { def, data } of locales) {
  if (def.id === 'en') continue;
  for (const [name, entries] of data.files) {
    if (entries.length > MAX_KEYS_PER_FILE) {
      problems.push(`${def.id}/${name}: ${entries.length} keys, split at ${MAX_KEYS_PER_FILE} or fewer`);
    }
  }
  for (const key of data.messages.keys()) {
    if (!siteKeys.has(key) && !DATA_TABLE_KEYS.has(key)) {
      problems.push(`${def.id}: unknown key ${JSON.stringify(key)}`);
    }
  }
}

// ---- per key checks -------------------------------------------------------
const placeholder = /\{(\w+)\}/g;
const placeholders = (text: string) => new Set([...text.matchAll(placeholder)].map((m) => m[1]));
const html = /<\/?[a-z][^>]*>/i;

for (const { def, data } of locales) {
  if (def.id === 'en') continue;
  for (const [key, value] of data.messages) {
    const want = placeholders(key);
    const got = placeholders(value);
    const missing = [...want].filter((name) => !got.has(name));
    const extra = [...got].filter((name) => !want.has(name));
    if (missing.length || extra.length) {
      problems.push(`${def.id}: placeholder drift in ${JSON.stringify(key)}${missing.length ? ` missing ${missing.join(', ')}` : ''}${extra.length ? ` extra ${extra.join(', ')}` : ''}`);
    }
    if (!html.test(key) && html.test(value)) {
      problems.push(`${def.id}: HTML markup in plain-text ${JSON.stringify(key)}`);
    }
    if (value.trim() === '') problems.push(`${def.id}: empty translation for ${JSON.stringify(key)}`);
  }
}

// ---- LocaleLintRules ------------------------------------------------------
type Rule = { id: string; test: (key: string, value: string) => boolean; hint: string };
const localeRules: Record<string, Rule[]> = {
  ru: [
    { id: 'native', test: (_k, v) => /нативн/i.test(v), hint: 'use встроенный or стандартный' },
    { id: 'weapons-genitive', test: (_k, v) => /оружий/i.test(v), hint: 'use оружия' },
    { id: 'units', test: (_k, v) => /(^|[^А-Яа-яA-Za-z])(пкс|гц|мс)(?![А-Яа-яA-Za-z])/i.test(v), hint: 'keep px, Hz, ms untranslated' },
    { id: 'homing-return', test: (k, v) => /homing|\bhome\b/i.test(k) && /возврат|возвращ/i.test(v), hint: 'homing is наведение, not возврат' },
    { id: 'level-uroven', test: (k, v) => /\(level\)/i.test(k) && /уровн/i.test(v), hint: 'horizontal Level is уровень? no: use отметка or горизонт' },
    { id: 'keyframe-key', test: (k, v) => /^(add (return )?key|remove this key|key)$/i.test(k) && /ключ|клавиш/i.test(v), hint: 'animation Key is кадр or точка, not ключ' },
  ],
  es: [
    { id: 'bundle-paquete', test: (k, v) => /\bbundle\b/i.test(k) && /paquete|conjunto/i.test(v), hint: 'keep bundle' },
    { id: 'knockback-retroceso', test: (k, v) => /knockback/i.test(k) && /retroceso/i.test(v), hint: 'use empuje' },
    { id: 'homing-return', test: (k, v) => /homing|\bhome\b/i.test(k) && /retorno|volver/i.test(v), hint: 'homing is guiado, not retorno' },
    { id: 'level-nivel', test: (k, v) => /\(level\)/i.test(k) && /nivel/i.test(v), hint: 'horizontal Level is marca or altura' },
    { id: 'countdown', test: (_k, v) => /cuenta atrás/i.test(v), hint: 'use cuenta regresiva' },
  ],
  'pt-BR': [
    { id: 'bundle-pacote', test: (k, v) => /\bbundle\b/i.test(k) && /pacote|conjunto/i.test(v), hint: 'keep bundle' },
    { id: 'knockback-recuo', test: (k, v) => /knockback/i.test(k) && /recuo/i.test(v), hint: 'use repulsão' },
    { id: 'homing-return', test: (k, v) => /homing|\bhome\b/i.test(k) && /retorno|voltar/i.test(v), hint: 'homing is guiado, not retorno' },
    { id: 'level-nivel', test: (k, v) => /\(level\)/i.test(k) && /nível/i.test(v), hint: 'horizontal Level is marca or altura' },
  ],
};

for (const { def, data } of locales) {
  const rules = localeRules[def.id] ?? [];
  if (!rules.length) continue;
  for (const [key, value] of data.messages) {
    for (const rule of rules) {
      if (rule.test(key, value)) {
        problems.push(`${def.id}: [${rule.id}] ${JSON.stringify(key)} -> ${JSON.stringify(value)} (${rule.hint})`);
      }
    }
  }
}

// ---- plurals --------------------------------------------------------------
const formCount: Record<string, number> = { en: 2, ru: 3, es: 2, 'pt-BR': 2 };
const pluralIndex: Record<string, Partial<Record<Intl.LDMLPluralRule, number>>> = {
  en: { one: 0, other: 1 },
  ru: { one: 0, few: 1, many: 2, other: 2 },
  es: { one: 0, many: 1, other: 1 },
  'pt-BR': { one: 0, many: 1, other: 1 },
};
for (const { def, data } of locales) {
  const rules = new Intl.PluralRules(def.id);
  for (const [key, forms] of Object.entries(data.plurals)) {
    const want = formCount[def.id] ?? 2;
    if (!Array.isArray(forms) || forms.length !== want) {
      problems.push(`${def.id}: plural ${JSON.stringify(key)} has ${Array.isArray(forms) ? forms.length : 'no'} forms, expected ${want}`);
      continue;
    }
    if (forms.some((form) => form.trim() === '')) {
      problems.push(`${def.id}: plural ${JSON.stringify(key)} has an empty form`);
    }
    for (const n of [1, 2, 5, 21]) {
      const cat = rules.select(n);
      const index = pluralIndex[def.id][cat] ?? forms.length - 1;
      if (!forms[index]) problems.push(`${def.id}: plural ${JSON.stringify(key)} has no form for ${n} (${cat})`);
    }
  }
}

// ---- coverage -------------------------------------------------------------
const allKeys = [...siteKeys].filter((key) => !key.includes('::'));
const counts = new Map<string, { total: number; done: number }>();
const domainFiles = new Map<string, Set<string>>();
for (const file of walk(SRC)) {
  const source = readFileSync(file, 'utf8');
  const domain = domainOf(file);
  if (!domainFiles.has(domain)) domainFiles.set(domain, new Set());
  for (const match of source.matchAll(/__t\(\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1\s*[,)]/g)) {
    if (match[2].includes('::')) continue;
    domainFiles.get(domain)!.add(match[2]);
  }
}
for (const { def, data } of locales) {
  const row = def.id === 'en'
    ? { total: allKeys.length, done: allKeys.length }
    : { total: allKeys.length, done: allKeys.filter((key) => data.messages.has(key)).length };
  counts.set(def.id, row);
  if (STRICT && def.tier === 'core' && def.id !== 'en' && row.done < row.total) {
    problems.push(`${def.id}: ${row.total - row.done} missing core keys (${row.done}/${row.total})`);
  }
}

// ---- generated output stays English --------------------------------------
const base = stockDonor('grenade') as Partial<WeaponProject>;
const project = {
  ...(base as WeaponProject),
  id: 'wfws.i18n.guard',
  name: 'Guard',
  version: '0.1.0',
  author: 'Guard',
  based_on: 'stock.grenade',
  slot: 'grenade',
  defaults: { ammo: 1, delay: 0, crateChance: 0, crateType: 'weapon', afterUse: '' },
  fireType: 'power',
  hold: { ...(base.hold ?? {}), enabled: false },
  missileSprite: { ...(base.missileSprite ?? {}), enabled: false },
  body: { ...DEFAULT_BODY, ...(base.body ?? {}) },
  action: 'bounce',
  burst: 'nothing',
  recordOverrides: { ...(base.recordOverrides ?? {}) },
  customSprites: {},
  donorBaseline: stockDonorBaseline('grenade'),
} as unknown as WeaponProject;

await setLocale('en');
const englishLua = generateLuaCode(project);
await setLocale('ru');
const russianLua = generateLuaCode(project);
await setLocale('en');
if (englishLua !== russianLua) {
  problems.push('generated Lua differs between English and Russian locales');
}

// ---- report ---------------------------------------------------------------
for (const { def } of locales) {
  const row = counts.get(def.id)!;
  const pct = row.total ? Math.round((row.done / row.total) * 100) : 100;
  console.log(`${def.id.padEnd(6)} ${String(row.done).padStart(4)}/${row.total} (${String(pct).padStart(3)}%)  ${def.english}`);
  for (const [domain, keys] of [...domainFiles].sort((a, b) => a[0].localeCompare(b[0]))) {
    const done = [...keys].filter((key) => locales.find((entry) => entry.def.id === def.id)!.data.messages.has(key)).length;
    console.log(`  ${domain.padEnd(16)} ${String(done).padStart(4)}/${keys.size}`);
  }
}

for (const problem of problems) console.error(`FAIL ${problem}`);
console.log(problems.length ? `${problems.length} localization problem(s)` : 'ok all localization checks passed');
process.exit(problems.length ? 1 : 0);
