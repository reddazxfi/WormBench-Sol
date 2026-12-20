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
import { CLIP_EASES } from '../src/data/aimClip';
import { AIRSTRIKE_PRESETS, STOCK_PLANE_SPRITES } from '../src/data/airstrike';
import {
  BEAM_ART_STYLES,
  BEAM_HIT_KINDS,
  BEAM_PRE_BUFFER_PRESETS,
  BEAM_PRESETS,
} from '../src/data/beam';
import { CONTACT_AURA_KINDS, CONTACT_AURA_TARGETS } from '../src/data/contactAura';
import { DIG_LAND_TARGETS } from '../src/data/digLand';
import { EMITTER_PRESETS } from '../src/data/emitter';
import { EXPLOSION_PRESETS } from '../src/data/explosionPresets';
import { BEAM_SEQUENCE_PRESETS, FIRE_SEQUENCE_PRESETS } from '../src/data/fireSequence';
import { FIRE_SUBTYPES } from '../src/data/fireSubtypes';
import { FLIGHT_TRAIL_PRESETS } from '../src/data/flightTrail';
import { MINE_LAUNCH_PRESETS } from '../src/data/mineLaunch';
import { ACTOR_BASE_PRESETS } from '../src/data/actorBase';
import {
  MUZZLE_BURST_PRESETS,
  MUZZLE_PARTICLE_ARTS,
  MUZZLE_PARTICLE_PRESETS,
} from '../src/data/muzzleFlash';
import {
  MISSILE_ANIM_HINT,
  MISSILE_ANIM_TYPES,
  RECORD_FIELDS,
  RECORD_GROUPS,
} from '../src/data/recordSchema';
import { INTERVAL_PRESETS, SOUND_PRIORITIES } from '../src/data/soundPresets';
import { BEHAVIOR_ART_DEFS, MISSILE_ANIM_OPTIONS } from '../src/data/spriteBuilder';
import { STAMP_CARDINALS, STAMP_HIT_KINDS } from '../src/data/terrainStamp';
import type { WeaponProject } from '../src/types/weapon';

const STRICT = process.argv.includes('--strict');
const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const LOCALE_ROOT = join(SRC, 'i18n', 'locales');
const MAX_KEYS_PER_FILE = 250;

const unescapeLiteral = (raw: string) =>
  raw.replace(/\\(['"\\nrt])/g, (_m, c: string) =>
    c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c,
  );

// Legacy allowlist of dynamic strings that reach `__t(expr)` through non-table
// helpers or computed props (retained so previously tracked keys stay valid).
const MANUAL_DATA_TABLE_KEYS = new Set([
  '6-role flight sprite builder (main, bits, homing, roam, dig) & brush particle trail',
  'Action', 'Aiming', 'Armageddon Shower', 'Audio', 'Beam Active', 'Buf',
  'Close-up on shooter grip, poses, muzzle & melee scan box', 'Custom Audio', 'FX',
  'FX Libraries', 'Fire Sequential', 'Flame Stream', 'Flight Sprites & Trail',
  'Focus target worms, craters, blast rings & stamps',
  'Frame sky corridor for Air Strikes & Armageddon', 'Full unified range overview',
  'Generated Lua, mod.toml, custom callbacks, carried Lua & dependencies',
  'Held art grip, buffer/fire pose strips, worm_sprites, swing clip & muzzle flash',
  'Hold', 'Hold & Worm Poses', 'Inspecting Aim Pose', 'Inspecting Buffer Pose',
  'Inspecting Firing Pose', 'Loadout', 'Lua', 'Lua & Bundle Export', 'Melee Swing',
  'Multi-shot cadence, wind-up buffer, custom intervals, pellets & spread',
  'Name, ID, panel icon, fire type, donor template, ammo, delay & options',
  'PCM WAV audio for launch, explosions and flight interval', 'Payload', 'Physics',
  'Pre-Buffer Charge', 'Ready', 'Scan WA DATA\\Level\\', 'Seq', 'Sky', 'Sprites',
  'Stage', 'Teleport Target', 'Timed Fuse', 'True 1:1 game pixel scale', 'Wind-Up Buffer',
  "A worm the pierce damages also gets `worm:poison(n)`. Mines, crates and barrels are damaged as before but are never poisoned.",
  "Also attach to dropped missile rounds",
  "Bundle & Export",
  "Damage dealt to whatever is inside the search square. With the Percent kind it is a percentage of the worm's health instead.",
  "Explosion Burst → Replace Game Blast",
  "Half-extent of the square around the impact point, in pixels: anything whose centre is inside it is hit. PX's javelin uses 20.",
  "How much of the round's speed the target is thrown with. PX's javelin uses half (50%).",
  "Pierce Targets is on, but nothing will pierce yet:",
  "The kind the hit is reported as: WA's own names plus the scripted taze. Taze is the electrical one: the pierce arms the hurt first, so px.electric holds the worm in the sparking pose and throws it when the hold releases, the same way the burst card's electrical type works.",
  "Replace Game Blast",
  "Search Radius",
  "Spare the worm that fired",
  "nothing guarantees the custom code stays put",
  "Effects & Libraries → Emitter",
  "(0 = silent)",
  "Limit Aim",
  "Quiet (4), gives way first",
  "Normal (8), the engine default",
  "Loud (10), cuts ambient voices",
  "Lead (16), only other leads cut it",
  "Explosion FX",
  "Custom Sounds",
  "Firing & Burst",
  "Explosion Burst",
  "Every Part",
  "Main Round",
  "Total Shots",
  "Pellets / Shot",
  "Spread Cone",
  "Initial Buffer",
  "Subsequent Interval",
  "Shot Interval",
  "Launch Velocity",
  "Muzzle Standoff",
  "Muzzle Offset X",
  "Muzzle Offset Y",
  "Velocity Jitter X",
  "Velocity Jitter Y",
  "Fixed Fuse Timer",
  "Number of trigger shots in the volley.",
  "Rounds launched simultaneously on each shot (like 5 for a shotgun spread).",
  "Full angular spread cone in degrees around the worm aim angle.",
  "Animation / charge windup delay before shot 1 fires (300 ms is 15 frames at 50 Hz). Plays While Buffering sprite.",
  "Time between shot 1 and shot 2, shot 2 and shot 3, etc. (20 ms = 1 frame at 50 Hz).",
  "Milliseconds between native WA gun shots (min 20 ms = 1 frame).",
  "Launch speed along the aim vector in pixels/frame.",
  "Forward spawn push in pixels so rounds don't clip the firing worm.",
  "Horizontal origin offset from worm center before standoff.",
  "Vertical origin offset from worm center (-3 is roughly weapon height).",
  "Optional Cartesian horizontal velocity jitter (+/-) per round.",
  "Optional Cartesian vertical velocity jitter (+/-) per round.",
  "Detonation timer in milliseconds applied to every launched round.",
  "Native Gun Burst",
  "300ms Buffer → 20ms Stream",
  "Spin-Up Ramp",
  "Homing Salvo",
  "WA native gun timing (12 rounds, 60 ms, 4° spread) with nested missile payload.",
  "Holds 300 ms animation buffer before shot 1, then fires 10 rapid rounds every 20 ms.",
  "Custom per-shot cooldowns (240 → 160 → 100 → 60 → 40 → 20 ms) like a revving minigun.",
  "Native click-to-mark homing burst of 6 missiles with Space early detonation.",
  "hand-drawn grenade",
]);

function extractDynamicDataKeys(): {
  all: Set<string>;
  schema: Set<string>;
  presets: Set<string>;
  components: Set<string>;
} {
  const schema = new Set<string>();
  const presets = new Set<string>();
  const components = new Set<string>();

  const add = (bucket: Set<string>, value: string | undefined) => {
    if (!value) return;
    const trimmed = value.trim();
    if (trimmed.length < 2 || !/[A-Za-z]/.test(trimmed)) return;
    bucket.add(value);
  };

  // 1. Record schema & tabs (src/data/recordSchema.ts, fireSubtypes.ts, recordTabs.tsx)
  for (const t of MISSILE_ANIM_TYPES) add(schema, t.label);
  add(schema, MISSILE_ANIM_HINT);
  for (const g of RECORD_GROUPS) add(schema, g.label);
  for (const f of RECORD_FIELDS) {
    add(schema, f.label);
    add(schema, f.description);
  }
  for (const s of FIRE_SUBTYPES) add(schema, s.label);

  const recordTabsSrc = readFileSync(join(SRC, 'data', 'recordTabs.tsx'), 'utf8');
  for (const m of recordTabsSrc.matchAll(/\b(?:label|hint)\s*:\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    add(schema, unescapeLiteral(m[2]));
  }

  // 2. Data preset/option tables (src/data/*)
  for (const e of CLIP_EASES) add(presets, e.label);
  for (const s of STOCK_PLANE_SPRITES) {
    add(presets, s.label);
    add(presets, s.hint);
  }
  for (const p of AIRSTRIKE_PRESETS) {
    add(presets, p.label);
    add(presets, p.summary);
  }
  for (const s of BEAM_ART_STYLES) {
    add(presets, s.label);
    add(presets, s.desc);
  }
  for (const p of BEAM_PRE_BUFFER_PRESETS) {
    add(presets, p.label);
    add(presets, p.desc);
  }
  for (const k of BEAM_HIT_KINDS) {
    add(presets, k.label);
    add(presets, k.desc);
  }
  for (const p of BEAM_PRESETS) {
    add(presets, p.name);
    add(presets, p.tagline);
  }
  for (const t of CONTACT_AURA_TARGETS) {
    add(presets, t.label);
    add(presets, t.hint);
  }
  for (const k of CONTACT_AURA_KINDS) {
    add(presets, k.label);
    add(presets, k.hint);
  }
  for (const t of DIG_LAND_TARGETS) {
    add(presets, t.label);
    add(presets, t.hint);
  }
  for (const p of Object.values(EMITTER_PRESETS)) {
    add(presets, p.label);
    add(presets, p.hint);
  }
  for (const p of Object.values(EXPLOSION_PRESETS)) {
    add(presets, p.label);
    add(presets, p.hint);
  }
  for (const p of [...FIRE_SEQUENCE_PRESETS, ...BEAM_SEQUENCE_PRESETS]) {
    add(presets, p.name);
    add(presets, p.desc);
  }
  for (const p of FLIGHT_TRAIL_PRESETS) {
    add(presets, p.name);
    add(presets, p.hint);
  }
  for (const p of MINE_LAUNCH_PRESETS) {
    add(presets, p.label);
    add(presets, p.hint);
  }
  for (const p of ACTOR_BASE_PRESETS) {
    add(presets, p.label);
    add(presets, p.hint);
  }
  for (const a of MUZZLE_PARTICLE_ARTS) {
    add(presets, a.label);
    add(presets, a.hint);
  }
  for (const p of [...MUZZLE_PARTICLE_PRESETS, ...MUZZLE_BURST_PRESETS]) {
    add(presets, p.name);
    add(presets, p.hint);
  }
  for (const p of SOUND_PRIORITIES) add(presets, p.label);
  for (const p of INTERVAL_PRESETS) add(presets, p.label);
  for (const o of MISSILE_ANIM_OPTIONS) {
    add(presets, o.name);
    add(presets, o.sub);
  }
  for (const d of BEHAVIOR_ART_DEFS) {
    add(presets, d.label);
    add(presets, d.description);
  }
  for (const k of STAMP_HIT_KINDS) {
    add(presets, k.label);
    add(presets, k.hint);
  }
  for (const c of STAMP_CARDINALS) add(presets, c.label);

  // 3. Component-local UI option/preset/role/slope/tab arrays & RecordEditor field helpers
  const objPropRe =
    /\b(label|name|sub|desc|description|hint|title|tagline|slopeLabel|short|summary)\s*:\s*(['"])((?:\\.|(?!\2)[^\\])*)\2/g;
  const nonUiRe = /^(?:sprites\/|assets\/|weps\/|wf\.|wfws\.|px\.|stock\.|0x|[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)+$)/i;

  for (const file of walk(join(SRC, 'components'))) {
    const norm = file.replace(/\\/g, '/');
    const src = readFileSync(file, 'utf8');

    for (const m of src.matchAll(objPropRe)) {
      const prop = m[1];
      const val = unescapeLiteral(m[3]);
      if (nonUiRe.test(val) || /^[0-9.:×x%\s+-]+$/.test(val)) continue;
      // WepImportModal defines exported WeaponProject fixtures, not UI labels
      if (norm.endsWith('/WepImportModal.tsx') && (prop === 'name' || prop === 'description')) continue;
      // Keep stock missile sprite names English (only Hidden placeholder is UI copy)
      if (norm.endsWith('/RecordEditor.tsx') && prop === 'name' && val !== 'Hidden (Use Custom Sprite Builder)') continue;
      add(components, val);
    }

    // RecordEditor / ActorBaseCard field helpers
    if (norm.endsWith('/RecordEditor.tsx')) {
      const helperRe =
        /\b(numField|animField|bitAnimField|roamNum|bitNum|bitRoamNum|bitDigNum)\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)/g;
      const strRe = /(['"])((?:\\.|(?!\1)[^\\])*)\1/g;
      for (const hm of src.matchAll(helperRe)) {
        for (const sm of hm[2].matchAll(strRe)) {
          const val = unescapeLiteral(sm[2]);
          if (
            (val.includes(' ') && val.length >= 3) ||
            (val.length >= 4 && /^[A-Z]/.test(val) && !val.includes('.') && !val.includes('_'))
          ) {
            add(schema, val);
          }
        }
      }
    }
    if (norm.endsWith('/ActorBaseCard.tsx')) {
      const strRe = /(['"])((?:\\.|(?!\1)[^\\])*)\1/g;
      for (const hm of src.matchAll(/\b(?:num|aiNum)\(\s*['"][^;]+?\)\s*\}/g)) {
        const strs = [...hm[0].matchAll(strRe)].map((sm) => unescapeLiteral(sm[2]));
        if (strs[1]) add(schema, strs[1]);
        if (strs[3]) add(schema, strs[3]);
      }
    }

    // Sidebar ARCHETYPE_BADGE values
    if (norm.endsWith('/Sidebar.tsx')) {
      const badgeBlock = src.match(/const ARCHETYPE_BADGE[\s\S]*?\};/);
      if (badgeBlock) {
        for (const bm of badgeBlock[0].matchAll(/:\s*(['"])([^'"]+)\1/g)) {
          add(components, bm[2]);
        }
      }
    }

    // WorkbenchLeftRail GROUP_ORDER & workbenchPanels.ts short ternary labels
    if (norm.endsWith('/WorkbenchLeftRail.tsx')) {
      for (const g of ['Weapon', 'Record', 'FX', 'Output']) add(components, g);
    }
    if (norm.endsWith('/workbenchPanels.ts')) {
      const shortBlock = src.match(/short:\s*rt\.id[\s\S]*?group:/);
      if (shortBlock) {
        for (const sm of shortBlock[0].matchAll(/[?:]\s*(['"])([A-Za-z][A-Za-z0-9 -]*)\1/g)) {
          add(components, sm[2]);
        }
      }
    }

    // SimpleModeWorkspace JSX props passed to SimpleControls (__t) and { label, ctx } presets/options (__tc)
    if (norm.endsWith('/SimpleModeWorkspace.tsx')) {
      const openRe = /<(?:SimpleSlider|SimpleSwitch|SimpleSegmented|SimpleSection)\b/g;
      let om: RegExpExecArray | null;
      while ((om = openRe.exec(src)) !== null) {
        let i = om.index + om[0].length;
        let depth = 0;
        let quote: string | null = null;
        while (i < src.length) {
          const ch = src[i];
          if (quote) {
            if (ch === '\\') { i += 2; continue; }
            if (ch === quote) quote = null;
          } else {
            if (ch === '"' || ch === "'" || ch === '`') quote = ch;
            else if (ch === '{') depth++;
            else if (ch === '}') depth--;
            else if (ch === '>' && depth === 0) break;
          }
          i++;
        }
        const tagText = src.slice(om.index, i + 1);
        let j = om[0].length;
        while (j < tagText.length) {
          const pm = tagText.slice(j).match(/^(?:label|hint|title|subtitle)\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|\{\s*'((?:\\.|[^'\\])*)'\s*\}|\{\s*"((?:\\.|[^"\\])*)"\s*\})/);
          if (pm) {
            add(components, unescapeLiteral(pm[1] ?? pm[2] ?? pm[3] ?? pm[4]));
            j += pm[0].length;
            continue;
          }
          if (tagText[j] === '{') {
            let d = 1;
            j++;
            let q: string | null = null;
            while (j < tagText.length && d > 0) {
              const c = tagText[j];
              if (q) {
                if (c === '\\') { j += 2; continue; }
                if (c === q) q = null;
              } else {
                if (c === '"' || c === "'" || c === '`') q = c;
                else if (c === '{') d++;
                else if (c === '}') d--;
              }
              j++;
            }
            continue;
          }
          j++;
        }
      }
      const ctxObjRe =
        /\{[^{}]*\blabel\s*:\s*(['"])((?:\\.|(?!\1)[^\\])*)\1[^{}]*\bctx\s*:\s*(['"])((?:\\.|(?!\3)[^\\])*)\3[^{}]*\}|\{[^{}]*\bctx\s*:\s*(['"])((?:\\.|(?!\5)[^\\])*)\5[^{}]*\blabel\s*:\s*(['"])((?:\\.|(?!\7)[^\\])*)\7[^{}]*\}/g;
      for (const cm of src.matchAll(ctxObjRe)) {
        const lbl = unescapeLiteral(cm[2] ?? cm[8]);
        const ctx = unescapeLiteral(cm[4] ?? cm[6]);
        add(components, `${ctx}::${lbl}`);
      }
    }
  }

  const all = new Set<string>([...MANUAL_DATA_TABLE_KEYS, ...schema, ...presets, ...components]);
  return { all, schema, presets, components };
}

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

const dynamicKeys = extractDynamicDataKeys();
const DATA_TABLE_KEYS = dynamicKeys.all;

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
    /(?:__t|\bt)\(\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1\s*[,)]/g,
    /<Rich\b[^>]*\btext=\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1/g,
    /(?:__tc|\btc)\(\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1\s*,\s*(['"])((?:\\.|(?!\3)[\s\S])*)\3/g,
    /\btn\(\s*[^,]+,\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1/g,
    /\bcount\(\s*[^,]+,\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1/g,
  ];
  const unescapeLit = (raw: string) =>
    raw.replace(/\\(['"\\nrt])/g, (_m, c: string) =>
      c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c,
    );
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const m2 = unescapeLit(match[2]);
      const m4 = match[4] !== undefined ? unescapeLit(match[4]) : undefined;
      const key = m2 + (m4 !== undefined ? '::' + m4 : '');
      const line = source.slice(0, match.index ?? 0).split('\n').length;
      sites.push({ key, file: file.replace(ROOT + '\\', '').replace(/\\/g, '/'), line, domain: domainOf(file) });
      siteKeys.add(key);
      if (m4 !== undefined) siteKeys.add(m4);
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
  const runtimeCat = await def.load();
  const runtimeKeys = new Set(Object.keys(runtimeCat.messages ?? {}));
  const missedInIndex = [...data.messages.keys()].filter((k) => !runtimeKeys.has(k));
  if (missedInIndex.length > 0) {
    problems.push(`${def.id}/index.ts: ${missedInIndex.length} key(s) in JSON files are not spread into runtime catalog (e.g. ${JSON.stringify(missedInIndex[0])})`);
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
    { id: 'level-uroven', test: (k, v) => /\(level\)|level sheet/i.test(k) && /уровн/i.test(v), hint: 'horizontal Level is горизонт or горизонтальный' },
    { id: 'additive-blend', test: (k, v) => /^add \(glows/i.test(k) && /добавить/i.test(v), hint: 'additive blend is сложение, not добавить' },
    { id: 'keyframe-key', test: (k, v) => /^(add (return )?key|remove this key|key)$/i.test(k) && /ключ|клавиш/i.test(v), hint: 'animation Key is кадр or точка, not ключ' },
    { id: 'hand-to-round', test: (k, v) => /^hand to the round$/i.test(k) && /рука к/i.test(v), hint: 'use Передать снаряду' },
    { id: 'voice-golos', test: (k, v) => /voice priority/i.test(k) && /приоритет голоса/i.test(v), hint: 'audio voice is канал, not голос' },
    { id: 'worm-cherv', test: (_k, v) => /черв(?!як|яч)/i.test(v), hint: 'use червяк / червяки consistently (not червь / черви)' },
    { id: 'cluster-bit', test: (k, v) => !/\bbat\b|bitmask|8-bit|16-bit|32-bit/i.test(k) && /кластерн\S*\s+бит|(?<![а-яё])битов(?![а-яё])|(?<![а-яё])битами(?![а-яё])/i.test(v), hint: 'cluster bit is осколок, not бит' },
    { id: 'scan-box-korobka', test: (_k, v) => /коробк/i.test(v), hint: 'melee scan box is зона удара / рамка, not коробка' },
    { id: 'roam-ferment', test: (_k, v) => /бродяч|блуждан|брожен/i.test(v), hint: 'roam is ходьба / ходячее животное, not бродячее/блуждание/брожение' },
    { id: 'canister-granata', test: (k, v) => /canister/i.test(k) && /гранат/i.test(v), hint: 'gas canister is газовый баллон, not граната' },
    { id: 'prebuffer-before', test: (k, v) => /pre-?buffer/i.test(k) && /до накоплен/i.test(v), hint: 'pre-buffer is предзаряд, not до накопления' },
  ],
  es: [
    { id: 'bundle-paquete', test: (k, v) => /\bbundle\b/i.test(k) && /paquete|conjunto/i.test(v), hint: 'keep bundle' },
    { id: 'knockback-retroceso', test: (k, v) => /knockback/i.test(k) && /retroceso/i.test(v), hint: 'use empuje' },
    { id: 'homing-return', test: (k, v) => /homing|\bhome\b/i.test(k) && /retorno|volver/i.test(v), hint: 'homing is guiado, not retorno' },
    { id: 'level-nivel', test: (k, v) => /\(level\)|level sheet/i.test(k) && /\bnivel\b|\bmarca\b/i.test(v), hint: 'horizontal Level is horizontal' },
    { id: 'keyframe-key', test: (k, v) => /^(add (return )?key|remove this key|key)$/i.test(k) && !/fotograma/i.test(v) && /clave|tecla/i.test(v), hint: 'animation Key is fotograma, not bare clave/tecla' },
    { id: 'countdown', test: (_k, v) => /cuenta atrás/i.test(v), hint: 'use cuenta regresiva' },
    { id: 'right-drag', test: (_k, v) => /arrastre derecho/i.test(v), hint: 'use clic derecho' },
    { id: 'roam-vagar', test: (k, v) => /roam/i.test(k) && /vagar|vagabundeo|errante/i.test(v), hint: 'use caminar / caminata' },
    { id: 'hand-to-round', test: (k, v) => /^hand to the round$/i.test(k) && /mano al/i.test(v), hint: 'use Entregar al proyectil' },
    { id: 'voice-voz', test: (k, v) => /voice priority/i.test(k) && /prioridad de voz/i.test(v), hint: 'use Prioridad de canal' },
    { id: 'crackle-noise', test: (k, v) => /^crackle noise$/i.test(k) && /chisporroteo/i.test(v), hint: 'use Ruido' },
  ],
  'pt-BR': [
    { id: 'bundle-pacote', test: (k, v) => /\bbundle\b/i.test(k) && /pacote|conjunto/i.test(v), hint: 'keep bundle' },
    { id: 'knockback-recuo', test: (k, v) => /knockback/i.test(k) && /recuo/i.test(v), hint: 'use repulsão' },
    { id: 'homing-return', test: (k, v) => /homing|\bhome\b/i.test(k) && /retorno|voltar/i.test(v), hint: 'homing is guiado, not retorno' },
    { id: 'level-nivel', test: (k, v) => /\(level\)|level sheet/i.test(k) && /\bnível\b|\bmarca\b/i.test(v), hint: 'horizontal Level is horizontal' },
    { id: 'keyframe-key', test: (k, v) => /^(add (return )?key|remove this key|key)$/i.test(k) && !/quadro/i.test(v) && /chave|tecla/i.test(v), hint: 'animation Key is quadro, not bare chave/tecla' },
    { id: 'right-drag', test: (_k, v) => /arrastar direito/i.test(v), hint: 'use clique direito' },
    { id: 'roam-vagar', test: (k, v) => /roam/i.test(k) && /vagar|vagueio|errante/i.test(v), hint: 'use caminhar / caminhada' },
    { id: 'hand-to-round', test: (k, v) => /^hand to the round$/i.test(k) && /mão no/i.test(v), hint: 'use Passar ao projétil' },
    { id: 'voice-voz', test: (k, v) => /voice priority/i.test(k) && /prioridade de voz/i.test(v), hint: 'use Prioridade de canal' },
    { id: 'worm-verme', test: (_k, v) => /\bvermes?\b/i.test(v), hint: 'use minhoca / minhocas (feminine) consistently' },
    { id: 'spanish-leak', test: (_k, v) => /\bpatrulla\b|\bhereda\b|teleteledirigid/i.test(v), hint: 'fix Spanish leak or typo (patrulha, herda, teleguiado)' },
    { id: 'bit-de-cacho', test: (_k, v) => /bit(?:s)?\s+de\s+cacho|\bclustlets?\b/i.test(v), hint: 'use fragmento / fragmentos' },
    { id: 'retreat-recuo', test: (k, v) => /retreat/i.test(k) && /\brecuo\b|\bretirada\b/i.test(v), hint: 'retreat time is tempo de fuga' },
    { id: 'flinch-careta', test: (_k, v) => /\bcareta\b/i.test(v), hint: 'flinch is reação de impacto, not careta' },
    { id: 'pellets-bagos', test: (_k, v) => /\bbagos\b/i.test(v), hint: 'pellets are balins, not bagos' },
    { id: 'taze-hold', test: (_k, v) => /empunhadura el[eé]trica/i.test(v), hint: 'electric taze hold is paralisia elétrica, not empunhadura' },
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
const allKeys = [...new Set([...siteKeys, ...DATA_TABLE_KEYS])].filter((key) => !key.includes('::'));
const counts = new Map<string, { total: number; done: number }>();
const domainFiles = new Map<string, Set<string>>();
domainFiles.set('shell.workbench', new Set(MANUAL_DATA_TABLE_KEYS));
domainFiles.set('data.schema', dynamicKeys.schema);
domainFiles.set('data.presets', dynamicKeys.presets);
domainFiles.set('data.components', dynamicKeys.components);
for (const file of walk(SRC)) {
  const source = readFileSync(file, 'utf8');
  const domain = domainOf(file);
  if (!domainFiles.has(domain)) domainFiles.set(domain, new Set());
  for (const match of source.matchAll(/(?:__t|\bt)\(\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1\s*[,)]/g)) {
    if (match[2].includes('::')) continue;
    domainFiles.get(domain)!.add(match[2]);
  }
  for (const match of source.matchAll(/(?:__tc|\btc)\(\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1\s*,\s*(['"])((?:\\.|(?!\3)[\s\S])*)\3/g)) {
    domainFiles.get(domain)!.add(unescapeLiteral(match[4]));
  }
  for (const match of source.matchAll(/<Rich\b[^>]*\btext=\s*(['"])((?:\\.|(?!\1)[\s\S])*)\1/g)) {
    domainFiles.get(domain)!.add(match[2]);
  }
}
for (const { def, data } of locales) {
  const row = def.id === 'en'
    ? { total: allKeys.length, done: allKeys.length }
    : { total: allKeys.length, done: allKeys.filter((key) => data.messages.has(key) || key in data.plurals).length };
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

// ---- font licensing & GDPR guard ------------------------------------------
const indexHtml = readFileSync(join(ROOT, 'index.html'), 'utf8');
const indexCss = readFileSync(join(SRC, 'index.css'), 'utf8');
if (/fonts\.(googleapis|gstatic)\.com/i.test(indexHtml + '\n' + indexCss)) {
  problems.push('index.html or src/index.css still references Google Fonts CDN');
}
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
};
const fontPkgs = Object.keys(pkg.dependencies ?? {}).filter((name) => /^@fontsource/.test(name));
const oflPath = join(ROOT, 'licenses', 'OFL.txt');
const pubOflPath = join(ROOT, 'public', 'licenses', 'OFL.txt');
const noticesPath = join(ROOT, 'THIRD-PARTY-NOTICES.md');
const pubNoticesPath = join(ROOT, 'public', 'licenses', 'THIRD-PARTY-NOTICES.md');
for (const reqPath of [oflPath, pubOflPath, noticesPath, pubNoticesPath]) {
  if (!existsSync(reqPath)) problems.push(`missing font license/notice file: ${reqPath}`);
}
if (existsSync(oflPath) && existsSync(pubOflPath)) {
  const a = readFileSync(oflPath, 'utf8');
  const b = readFileSync(pubOflPath, 'utf8');
  if (!a.includes('SIL OPEN FONT LICENSE Version 1.1')) {
    problems.push('licenses/OFL.txt is missing SIL OPEN FONT LICENSE Version 1.1 text');
  }
  if (a !== b) problems.push('public/licenses/OFL.txt drifted from licenses/OFL.txt');
}
if (existsSync(noticesPath) && existsSync(pubNoticesPath)) {
  const a = readFileSync(noticesPath, 'utf8');
  const b = readFileSync(pubNoticesPath, 'utf8');
  if (a !== b) problems.push('public/licenses/THIRD-PARTY-NOTICES.md drifted from THIRD-PARTY-NOTICES.md');
  if (!a.includes('SIL OPEN FONT LICENSE Version 1.1')) {
    problems.push('THIRD-PARTY-NOTICES.md must include full SIL OPEN FONT LICENSE Version 1.1 text');
  }
  for (const fontPkg of fontPkgs) {
    if (!a.includes(fontPkg)) {
      problems.push(`THIRD-PARTY-NOTICES.md does not list installed font package ${fontPkg}`);
    }
  }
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
