import { WeaponProject } from '../../types/weapon';
import { COLLISION_FLAGS } from '../../data/recordSchema';
import { maskLuaCode, scanBlockEnd } from '../luaText';

/**
 * The claim hooks whose key is a single function the editor also emits a part of,
 * so a carried one has to be inlined into that function rather than written as a
 * second key: `on_explode` (burst + stamp) and `on_fire` (launch WAV + burst).
 */
export const MERGEABLE_HOOKS = new Set(['on_explode', 'on_fire']);

export function sanitizeModFolder(id: string): string {
  const parts = id.trim().split('.');
  const last = parts[parts.length - 1] || 'custom_weapon';
  return last.toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'custom_weapon';
}

export function luaQuote(str: string): string {
  // `JSON.stringify(undefined)` is `undefined`, not a string, so a missing value
  // would reach the manifest as the bare word `undefined` and make the whole
  // bundle unparseable. Nothing that lands in a manifest is a value the engine
  // can do without: an absent one is the empty string.
  return JSON.stringify(str ?? '');
}

/**
 * A plain object as Lua table rows. Used for `recordExtra`: the tables a bundle
 * declared, written back with the engine's own key names. `null` means the
 * reader could not follow a value, so the key is left out rather than written
 * as `nil` (which would be a no-op inside a table constructor anyway).
 */
export function luaTableRows(value: unknown, indent: string): string[] {
  const rows: string[] = [];
  if (!value || typeof value !== 'object') return rows;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry === null || entry === undefined) continue;
    const name = /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : `[${luaQuote(key)}]`;
    if (Array.isArray(entry)) {
      rows.push(`${indent}${name} = { ${entry.map((item) => luaValue(item)).join(', ')} },`);
    } else if (typeof entry === 'object') {
      rows.push(`${indent}${name} = {`);
      rows.push(...luaTableRows(entry, `${indent}  `));
      rows.push(`${indent}},`);
    } else {
      rows.push(`${indent}${name} = ${luaValue(entry)},`);
    }
  }
  return rows;
}

/**
 * A value as one Lua expression. Arrays and tables are written inline, so a
 * record table the reader produced (a list of numbers, a list of tables) is
 * carried through instead of being flattened to `nil`.
 */
export function luaInline(value: unknown): string {
  if (Array.isArray(value)) {
    const items = value.map((item) => luaInline(item));
    return `{ ${items.join(', ')} }`;
  }
  if (value && typeof value === 'object') {
    const rows: string[] = [];
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === null || entry === undefined) continue;
      const name = /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : `[${luaQuote(key)}]`;
      rows.push(`${name} = ${luaInline(entry)}`);
    }
    return `{ ${rows.join(', ')} }`;
  }
  return luaValue(value);
}

/**
 * One Lua access path: `rec.missile.sprite`, or `rec["odd-key"].x` when a
 * segment is not an identifier. Building the path as text and joining with `.`
 * produced `rec.["odd-key"]`, which is a syntax error in the whole module, so
 * each segment decides its own form here.
 */
export function luaPath(root: string, segments: string[]): string {
  let out = root;
  for (const segment of segments) {
    out += /^[A-Za-z_][A-Za-z0-9_]*$/.test(segment)
      ? `.${segment}`
      : `[${luaQuote(segment)}]`;
  }
  return out;
}

/**
 * `{ missile: { sprite: 51 } }` -> `rec.missile.sprite = 51`, with a guard for
 * every parent table so a group the generated record did not create still
 * exists. Arrays and tables are written inline; a key that is not an identifier
 * is bracketed at every level it appears in.
 */
export function recordAssignments(extra: Record<string, unknown>): string[] {
  const lines: string[] = [];
  const ensured = new Set<string>();

  const ensure = (path: string[]) => {
    for (let i = 1; i <= path.length; i += 1) {
      const target = luaPath('rec', path.slice(0, i));
      if (ensured.has(target)) continue;
      ensured.add(target);
      lines.push(`    ${target} = ${target} or {}`);
    }
  };

  const walk = (value: Record<string, unknown>, path: string[]) => {
    for (const [key, entry] of Object.entries(value)) {
      if (entry === null || entry === undefined) continue;
      const next = [...path, key];
      // A nested table is walked so each leaf is its own assignment (and the
      // guards are written once); everything else, arrays included, is one
      // expression.
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        walk(entry as Record<string, unknown>, next);
        continue;
      }
      ensure(path);
      lines.push(`    ${luaPath('rec', next)} = ${luaInline(entry)}`);
    }
  };

  walk(extra, []);
  return lines;
}

export function luaValue(value: unknown): string {
  if (typeof value === 'string') return luaQuote(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' && Number.isFinite(value)) return formatNumber(value);
  return 'nil';
}

export const WORM_GROUP_KEYS = [
  'worms_normal',
  'worms_acting',
  'worms_jumping',
  'worms_roping',
  'worms_frozen',
  'worms_frozen_moving',
] as const;

/** The groups the `worms` shortcut stands for (bit 60 = normal|acting|jumping|roping). */
export const WORM_SHORTCUT_KEYS = WORM_GROUP_KEYS.filter(
  (key) => (COLLISION_FLAGS.worms & COLLISION_FLAGS[key]) !== 0
);

/** A named collision-target table (`ends_on_contact`, `bounce.hits`, ...).
 *  Only `true` entries are written; `extra_bits` preserves imported bits the
 *  editor does not name. Returns null when the mask selects nothing, which is
 *  the engine's `{}` (clear every inherited target) rather than "inherit". */
export function luaMaskTable(mask: Record<string, unknown> | undefined): string | null {
  if (!mask) return null;
  // Only the shortcut's own groups overlap it; the frozen groups are separate
  // bits and may sit next to `worms`.
  const hasIndividualWorms = WORM_SHORTCUT_KEYS.some((key) => mask[key] === true);
  const parts: string[] = [];
  const written = new Set<string>();
  const write = (key: string) => {
    if (written.has(key)) return;
    written.add(key);
    parts.push(`${key} = true`);
  };
  for (const [key, value] of Object.entries(mask)) {
    if (key === 'extra_bits' || value !== true) continue;
    if (key === 'worms') {
      // The engine rejects `worms` together with any individual worm group.
      // Expand the shortcut instead of dropping it so the mask keeps meaning.
      if (hasIndividualWorms) WORM_SHORTCUT_KEYS.forEach(write);
      else write('worms');
      continue;
    }
    write(key);
  }
  const extra = Number((mask as { extra_bits?: unknown }).extra_bits);
  if (Number.isFinite(extra) && extra !== 0) parts.push(`extra_bits = ${extra}`);
  return `{ ${parts.join(', ')} }`;
}

export function formatNumber(value: number, digits = 4): string {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  return safe.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
}

/** `#rrggbb` (or `rrggbb`) to the 0-255 components the trail module takes. */
/** Degrees to radians, for the ring's spin and start angle. */
export function radians(degrees: number): string {
  return formatNumber((Number(degrees) || 0) * (Math.PI / 180));
}

/**
 * Maps UI depth band names to valid WormBench `wa.depth.*` constants.
 * `wa.depth.BEHIND` does not exist in the engine (reads nil); `BEHIND` ("Behind
 * Worms") maps to `wa.depth.OBJECTS` (0xE0000, behind worms 0xD0000 and effects
 * 0xC0000 while staying in front of terrain 0x180000).
 */
export function luaDepthExpr(depth: string): string {
  switch (depth) {
    case 'FRONT':
      return 'wa.depth.FRONT';
    case 'EFFECTS':
      return 'wa.depth.EFFECTS';
    case 'WORMS':
      return 'wa.depth.WORMS';
    case 'OBJECTS':
    case 'BEHIND':
      return 'wa.depth.OBJECTS';
    case 'TERRAIN':
      return 'wa.depth.TERRAIN';
    case 'BEHIND_TERRAIN':
      return 'wa.depth.BEHIND_TERRAIN';
    default:
      return 'wa.depth.EFFECTS';
  }
}

export function hexToRgb(color: string): { r: number; g: number; b: number } {
  const hex = (color || '').replace('#', '').trim();
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return { r: 255, g: 255, b: 255 };
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

export function parseHexColorInt(hex: string | undefined, fallback = 0x5AD7FF): number {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  const n = Number.parseInt(cleaned, 16);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Safe, high-performance O(N) parser to extract `on_explode` from custom Lua snippets.
 * Guaranteed never to stall or hang the main thread (zero ReDoS, bounded iterations).
 */
export interface ParsedCustomLua {
  paramName: string;
  onExplodeBody: string;
  remainingSnippet: string;
  hasOnExplode: boolean;
}

export function parseCustomLua(snippet: string): ParsedCustomLua {
  if (!snippet || !snippet.trim() || snippet.length > 200_000) {
    return { paramName: 'ev', onExplodeBody: '', remainingSnippet: snippet || '', hasOnExplode: false };
  }

  // Fast check before doing regex
  if (snippet.indexOf('on_explode') === -1) {
    return { paramName: 'ev', onExplodeBody: '', remainingSnippet: snippet, hasOnExplode: false };
  }

  // Locate on_explode =. The masked copy has the same length, so an index is
  // the same in both, and a commented-out `-- on_explode =` no longer wins.
  const masked = maskLuaCode(snippet);
  const declMatch = masked.match(/(?:^|\n)[ \t]*on_explode\s*=/);
  if (!declMatch || declMatch.index === undefined) {
    return { paramName: 'ev', onExplodeBody: '', remainingSnippet: snippet, hasOnExplode: false };
  }

  const matchStart = declMatch.index + (declMatch[0].startsWith('\n') ? 1 : 0);
  const afterEquals = matchStart + declMatch[0].length - (declMatch[0].startsWith('\n') ? 1 : 0);
  const rest = snippet.slice(afterEquals);

  // Look for either function(param) or { ... on = function(param)
  const fnMatch = rest.match(/^[ \t]*(?:\{[ \t\r\n]*(?:[a-zA-Z0-9_]+[ \t]*=[ \t]*[^,]+,[ \t\r\n]*)*\bon[ \t]*=[ \t]*)?function[ \t]*\([ \t]*([a-zA-Z0-9_]*)[ \t]*\)/);
  if (!fnMatch) {
    return { paramName: 'ev', onExplodeBody: '', remainingSnippet: snippet, hasOnExplode: true };
  }

  const isTable = rest.trimStart().startsWith('{');
  const paramName = fnMatch[1] || 'ev';
  const fnBodyStart = afterEquals + fnMatch[0].length;

  // Scan forward for matching `end` using `scanBlockEnd` over the masked text:
  // a keyword in a comment or a string is not a block, and bare `do ... end` or
  // `repeat ... until` blocks inside the body must match too.
  const foundEnd = scanBlockEnd(masked, fnBodyStart);
  const fnBodyEnd = foundEnd === -1 ? snippet.length : foundEnd;

  const onExplodeBody = snippet.slice(fnBodyStart, fnBodyEnd).trim();

  // Find the end of the entire on_explode statement
  let stmtEnd = foundEnd === -1 ? snippet.length : foundEnd + 3; // past 'end'
  const afterEnd = snippet.slice(stmtEnd);

  if (isTable) {
    const braceIdx = afterEnd.indexOf('}');
    if (braceIdx !== -1 && braceIdx < 100) {
      stmtEnd += braceIdx + 1;
    }
  }

  // Skip trailing whitespace or comma
  while (stmtEnd < snippet.length && /[ \t\r\n,]/.test(snippet[stmtEnd])) {
    const ch = snippet[stmtEnd];
    stmtEnd += 1;
    if (ch === ',') break;
  }

  const before = snippet.slice(0, matchStart).trim();
  const after = snippet.slice(stmtEnd).trim();
  const remainingSnippet = [before, after].filter(Boolean).join('\n');

  return {
    paramName,
    onExplodeBody,
    remainingSnippet,
    hasOnExplode: true,
  };
}

/**
 * The body of a claim hook literal, and the name the bundle gave its parameter.
 *
 * The carried hook is kept as the literal it was (`function(ev) ... end`, or the
 * `{ on = function(ev) ... end }` table form), because that is what the bundle
 * wrote and what its declarations agree with. To merge it into the handler the
 * editor emits, the body is what matters: `on_explode` has one `on` slot, so the
 * carried statements go between our burst and our stamp rather than becoming a
 * second key.
 *
 * The closing `end` is found on the masked copy, so a body whose last statement
 * is a comment saying "end" still ends where the block does.
 */
export function hookBodyOf(text: string): { param: string; body: string } {
  const masked = maskLuaCode(text);
  const at = masked.indexOf('function');
  if (at < 0) return { param: 'ev', body: '' };
  const open = masked.indexOf('(', at);
  const close = open < 0 ? -1 : masked.indexOf(')', open);
  if (open < 0 || close < 0) return { param: 'ev', body: '' };
  const param = text.slice(open + 1, close).split(',')[0]?.trim() || 'ev';
  // `end` is a keyword, so the last whole-word one in the masked copy closes
  // the outermost block: partial matches like `send` or `blend` do not count.
  let end = -1;
  const endRe = /\bend\b/g;
  let em: RegExpExecArray | null;
  while ((em = endRe.exec(masked)) !== null) end = em.index;
  if (end <= close) return { param, body: '' };
  return { param, body: text.slice(close + 1, end).trim() };
}

export function reindentCode(code: string, targetIndent: string): string[] {
  const lines = code.split('\n');
  if (lines.length === 0) return [];
  if (lines.length === 1) return [`${targetIndent}${lines[0].trim()}`];

  let subIndent = Infinity;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const match = line.match(/^[ \t]*/);
    const len = match ? match[0].length : 0;
    if (len < subIndent) subIndent = len;
  }

  if (!lines[0].startsWith(' ') && subIndent !== Infinity && subIndent > 0) {
    return lines.map((line, idx) => {
      if (!line.trim()) return '';
      if (idx === 0) return `${targetIndent}${line.trim()}`;
      return `${targetIndent}${line.slice(subIndent)}`;
    });
  }

  let minIndent = Infinity;
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = line.match(/^[ \t]*/);
    const len = match ? match[0].length : 0;
    if (len < minIndent) minIndent = len;
  }
  if (minIndent === Infinity) minIndent = 0;

  return lines.map((line) => {
    if (!line.trim()) return '';
    return `${targetIndent}${line.slice(minIndent)}`;
  });
}

/**
 * The names an emitted weapon file binds, and what it binds them to.
 *
 * M2/M3's carry has to know this before it decides what to copy: a bundle's
 * `local fx = require("wf-lib/effects/px_effects")` against the file's own `fx`
 * is one declaration, not two, and the same name bound to a *different* module is
 * the shadowing case the plan calls out. The answer comes from the generator
 * itself (`generateLuaCode` on the project without its carried blocks), so the
 * list cannot drift from what is really emitted.
 *
 * A `require` binding maps to its module id; every other local maps to `''`.
 */
export function declaredNames(code: string): Map<string, string> {
  // Line by line, because every one of these is a one-line declaration in the
  // emitted file, and because `maskLuaCode` blanks a string's contents: the
  // module id has to be read from the original text at the masked line.
  const maskedLines = maskLuaCode(code).split('\n');
  const rawLines = code.split('\n');
  const out = new Map<string, string>();
  const bind = (name: string, module: string) => {
    // A module-level `local zap` followed by an install-time
    // `zap = require("…")` is one binding: the later assignment is what says
    // which module the name is, so it upgrades a plain local.
    if (!out.has(name) || (out.get(name) === '' && module !== '')) out.set(name, module);
  };
  const moduleAfter = (raw: string): string => {
    const at = raw.search(/require\s*\(/);
    if (at === -1) return '';
    const quote = raw.indexOf('"', at);
    const single = raw.indexOf("'", at);
    const open = quote === -1 ? single : single === -1 ? quote : Math.min(quote, single);
    if (open === -1) return '';
    const close = raw.indexOf(raw[open], open + 1);
    return close === -1 ? '' : raw.slice(open + 1, close);
  };
  for (let i = 0; i < maskedLines.length; i += 1) {
    const masked = maskedLines[i];
    const raw = rawLines[i] ?? '';
    // `local x = require("M")`, and `x = require("M")` (a module-level
    // declaration followed by an install-time assignment, which is how a bundle
    // whose module reads `wa` at load is written: lesson 21).
    const requireLocal = /^[ 	]*local[ 	]+([A-Za-z_][A-Za-z0-9_]*)[ 	]*=[ 	]*require[ 	]*\(/.exec(masked);
    if (requireLocal) {
      bind(requireLocal[1], moduleAfter(raw));
      continue;
    }
    const requireAssign = /^[ 	]*([A-Za-z_][A-Za-z0-9_]*)[ 	]*=[ 	]*require[ 	]*\(/.exec(masked);
    if (requireAssign) {
      bind(requireAssign[1], moduleAfter(raw));
      continue;
    }
    const localFunction = /^[ 	]*local[ 	]+function[ 	]+([A-Za-z_][A-Za-z0-9_]*)/.exec(masked);
    if (localFunction) {
      bind(localFunction[1], '');
      continue;
    }
    const local = /^[ \t]*local[ \t]+([^=\n]+)/.exec(masked);
    if (!local) continue;
    for (const part of local[1].split(',')) {
      const name = part.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)/);
      if (name) bind(name[1], '');
    }
  }
  return out;
}


/** A safe `.wep` filename for the exported bundle. */
export function sanitizeWepFileName(name: string): string {
  const base = (name || 'weapon.wep').replace(/\\/g, '/').split('/').pop() || 'weapon.wep';
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_') || 'weapon.wep';
  return cleaned.toLowerCase().endsWith('.wep') ? cleaned : `${cleaned}.wep`;
}

/** Bundle-relative path of the imported `.wep`, or null when `copy_from` is
 *  the firing source. The engine reads `wep` relative to the bundle root. */
export function wepBundlePath(project: WeaponProject): string | null {
  if (!project.useWepFile || !project.wepFile) return null;
  const file = sanitizeWepFileName(project.wepFileName || project.wepFile.name);
  // One bundle has one `weps/` folder, so a weapon inside a pack of more than one
  // names its own: two records both called `weapon.wep` would otherwise be one
  // file, and one of the two weapons would load the other's record.
  const slug = project.packSlug ? `${sanitizeModFolder(project.packSlug)}/` : '';
  return `weps/${slug}${file}`;
}

/**
 * A bundle-relative path with every `.`/`..`/empty segment dropped and `/` as the
 * separator. A path that reaches the ZIP is data (an import, `customSprites`), so
 * `../../x.png` must not become an entry pointing outside the mod folder; the
 * engine refuses `..` at load too (`inside_pack`), so normalising here can only
 * agree with it. Returns null when nothing usable is left.
 */
export function safeBundlePath(path: string): string | null {
  const segments = String(path || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment && segment !== '.' && segment !== '..');
  return segments.length > 0 ? segments.join('/') : null;
}

/**
 * The stock slot a weapon replaces on the panel.
 *
 * It is where the component's `default_position` points. An empty slot placed the
 * component on `F1` (the first position, the Bazooka), so an export without a
 * slot disagreed with the record the weapon copies and a re-import moved the
 * weapon to the Bazooka. The record the weapon copies is the honest fallback,
 * because a weapon always replaces something; `grenade` only when nothing else is
 * known.
 */
export function effectiveSlot(project: WeaponProject): string {
  const raw = project.slot || project.based_on || 'grenade';
  return raw.replace(/^stock\./, '') || 'grenade';
}
