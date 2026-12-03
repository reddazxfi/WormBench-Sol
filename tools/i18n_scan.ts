/**
 * Scans `src/` TSX components for remaining unwrapped English UI copy so
 * translators and extraction passes have an exact, line-numbered worklist.
 *
 *   bun run tools/i18n_scan.ts            # full list + exit 1 if any found
 *   bun run tools/i18n_scan.ts --summary  # per-file counts + samples
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SUMMARY = process.argv.includes('--summary');
const ROOT = process.cwd();
const SRC = join(ROOT, 'src');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || entry.name === 'i18n') continue;
      walk(p, out);
    } else if (/\.tsx$/.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

const SKIP_EXACT = new Set([
  'WormBench Sol Weapon Studio',
  'WormBench',
  'Project X',
  'mod.toml',
  'wbcheck',
]);

const SKIP_RE =
  /^(px|ms|Hz|deg|dB|MiB|KB|WAV|PNG|GIF|SVG|Lua|TOML|JSON|API|WA|PX|ID|FPS|x|×|·|%|X|Y|Z|U|W|H|R|G|B|A|vx|vy|dx|dy|0x[0-9a-f]+|v?\d[\d.\-/:x×%°+ ]*|https?:\/\/\S+)$/i;

function looksEnglish(raw: string): boolean {
  const text = raw.replace(/&(?:amp|lt|gt|quot|apos);/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.length < 2) return false;
  if (SKIP_EXACT.has(text)) return false;
  if (!/[A-Za-z]{2,}/.test(text)) return false;
  if (SKIP_RE.test(text)) return false;
  // Filter TypeScript / JSX expression fragments mistakenly captured across `<T>` generics or ternaries
  if (/^[)\]}:,;.?]+(\s|$)/.test(text) || /^:\s/.test(text) || /\?\s*\($/.test(text) || /:\s*\($/.test(text)) return false;
  if (/\bReact\.|stockSpritePreviewFor|new Promise|=>|\bPartial\b|\bPromise\b|\bNonNullable\b|\bRecord\b|\bReadonlyArray\b/.test(text)) return false;
  if (/^[a-z0-9_.*:/\\-]+$/i.test(text) && (text.includes('_') || text.includes('.') || text.includes('/'))) {
    return false;
  }
  if (/[=<>]|&&|\|\||\breturn\b|\bconst\b|\blet\b|\bfunction\b|\bimport\b|\bexport\b|\binterface\b|\btype\b/.test(text)) {
    return false;
  }
  return true;
}

interface Hit {
  kind: 'TEXT' | 'MIXED' | 'PROP' | 'TERN' | 'DATA';
  line: number;
  text: string;
}

const lineOf = (src: string, idx: number) => src.slice(0, idx).split('\n').length;

const results: { file: string; hits: Hit[] }[] = [];
let total = 0;

for (const file of walk(SRC)) {
  const src = readFileSync(file, 'utf8');
  const retIdx = src.search(/\breturn\s*\(|=>\s*\(\s*</);
  if (retIdx < 0) continue;
  const offset = retIdx;
  const body = src.slice(offset);
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
 const cleaned = body
 .replace(/<Rich\b[\s\S]*?\/>/g, blank)
 .replace(/<(code|kbd|pre)\b[^>]*>[\s\S]*?<\/\1>/g, blank);

  const hits: Hit[] = [];
  const seen = new Set<string>();
  const add = (kind: Hit['kind'], pos: number, text: string) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    const line = lineOf(src, offset + pos);
    const sig = `${kind}:${line}:${clean}`;
    if (seen.has(sig)) return;
    seen.add(sig);
    hits.push({ kind, line, text: clean });
  };

  for (const m of cleaned.matchAll(/>([^<>{}]+)</g)) {
    if (looksEnglish(m[1])) add('TEXT', m.index ?? 0, m[1]);
  }
  for (const m of cleaned.matchAll(/(?:<\/[a-zA-Z0-9]+>|"[^"]*"\s*>)\s*([^<>{}]+)\{/g)) {
    const txt = m[1].trim();
    if (looksEnglish(txt) && !txt.includes(';') && !txt.startsWith(')')) add('MIXED', m.index ?? 0, txt);
  }
  for (const m of cleaned.matchAll(/\}([^<>{}]+)<\/?[a-zA-Z]/g)) {
    const txt = m[1].trim();
    if (looksEnglish(txt) && !txt.includes(';') && !txt.startsWith(')')) add('MIXED', m.index ?? 0, txt);
  }
  for (const m of body.matchAll(/\b(title|aria-label|placeholder|label|desc|hint|alt)=["']([^"']*[A-Za-z]{2,}[^"']*)["']/g)) {
    if (looksEnglish(m[2])) add('PROP', m.index ?? 0, `${m[1]}="${m[2]}"`);
  }
  for (const m of body.matchAll(/\?\s*["']([A-Z][A-Za-z0-9 ,./()\-:+]{1,65})["']\s*:\s*["']([A-Z][A-Za-z0-9 ,./()\-:+]{1,65})["']/g)) {
    add('TERN', m.index ?? 0, `${m[1]} / ${m[2]}`);
  }
  for (const m of body.matchAll(/\{([a-zA-Z_]\w*\.(?:label|title|desc|description|hint|summary|subtitle))\}/g)) {
    if (file.endsWith('LanguagePicker.tsx') && m[1] === 'l.label') continue;
    add('DATA', m.index ?? 0, `{${m[1]}}`);
  }

  if (hits.length) {
    hits.sort((a, b) => a.line - b.line);
    total += hits.length;
    results.push({ file: file.replace(ROOT + '\\', '').replace(/\\/g, '/'), hits });
  }
}

results.sort((a, b) => b.hits.length - a.hits.length);

for (const { file, hits } of results) {
  console.log(`${String(hits.length).padStart(4)}  ${file}`);
  const show = SUMMARY ? hits.slice(0, 5) : hits;
  for (const h of show) {
    console.log(`      L${String(h.line).padEnd(4)} [${h.kind}] ${h.text.slice(0, 95)}`);
  }
  if (SUMMARY && hits.length > 5) {
    console.log(`      ... +${hits.length - 5} more`);
  }
}

console.log(`\n${total} unwrapped UI site(s) across ${results.length} file(s)`);
process.exit(total > 0 ? 1 : 0);
