/**
 * Best-effort visual readout of sprites drawn by carried Lua (`wa.actors.spawn`,
 * `wa.draw.quad`, `wa.draw.brush`, `wa.draw.sprite`).
 *
 * Read-only: never mutates `project` or exported Lua so byte-identical round
 * trips remain intact. Used by the stage projectile fallback, the Sprites role
 * strip, the top-left Carried warning pill, and the Carried Lua notice modal.
 */
import type { CustomSpriteAsset, WeaponProject } from '../types/weapon';
import { maskLuaCode } from './luaText';
import { matchingBrace, resolveStringExpr, stringConstants } from './modLib/luaStrings';

export interface CarriedVisualSource {
  path: string;
  name: string;
  previewUrl: string;
  frames: number;
  fps: number;
  play: 'loop' | 'pingpong';
  kind: 'actor' | 'draw' | 'asset';
  hookLabel: string;
}

export interface CarriedPreviewInfo {
  primary: CarriedVisualSource | null;
  visuals: CarriedVisualSource[];
  hooks: string[];
  registrations: string[];
  origin?: string;
}

interface ScanCandidate {
  rawPath: string;
  kind: 'actor' | 'draw';
  hookLabel: string;
  priority: number;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function lookupCustomSprite(
  rawPath: string,
  customSprites: Record<string, CustomSpriteAsset>,
): CustomSpriteAsset | undefined {
  const norm = normalizePath(rawPath);
  if (customSprites[rawPath]) return customSprites[rawPath];
  if (customSprites[norm]) return customSprites[norm];
  const base = norm.split('/').pop()?.toLowerCase();
  if (!base) return undefined;
  for (const [key, asset] of Object.entries(customSprites)) {
    const keyNorm = normalizePath(key);
    if (keyNorm === norm) return asset;
  }
  for (const asset of Object.values(customSprites)) {
    const assetBase = (asset.name || asset.path.split('/').pop() || '').toLowerCase();
    if (assetBase === base) return asset;
  }
  return undefined;
}

function extractTableFieldExpr(tableText: string, fieldNames: string[]): string | undefined {
  const masked = maskLuaCode(tableText);
  const open = masked.indexOf('{');
  if (open < 0) return undefined;
  const close = matchingBrace(masked, open);
  if (close < 0) return undefined;

  let depth = 0;
  let start = open + 1;
  const fields: [number, number][] = [];
  for (let i = open + 1; i < close; i += 1) {
    const ch = masked[i];
    if (ch === '{' || ch === '(' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ')' || ch === ']') depth -= 1;
    else if ((ch === ',' || ch === ';') && depth === 0) {
      fields.push([start, i]);
      start = i + 1;
    }
  }
  if (start < close) fields.push([start, close]);

  for (const [from, to] of fields) {
    const chunkMasked = masked.slice(from, to);
    const assign = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*/.exec(chunkMasked);
    if (!assign) continue;
    if (!fieldNames.includes(assign[1])) continue;
    return tableText.slice(from + assign[0].length, to).trim();
  }
  return undefined;
}

function scanBlockCalls(
  text: string,
  constants: Map<string, string>,
  hookLabel: string,
  basePriority: number,
  out: ScanCandidate[],
): void {
  const masked = maskLuaCode(text);
  const patterns: {
    regex: RegExp;
    kind: 'actor' | 'draw';
    fields: string[];
    priorityBoost: number;
  }[] = [
    {
      regex: /\bwa\.actors\.spawn\s*\(?\s*\{/g,
      kind: 'actor',
      fields: ['sprite', 'sheet'],
      priorityBoost: 20,
    },
    {
      regex: /\bwa\.draw\.quad\s*\(?\s*\{/g,
      kind: 'draw',
      fields: ['sheet', 'sprite'],
      priorityBoost: 15,
    },
    {
      regex: /\bwa\.draw\.brush\s*\(?\s*\{/g,
      kind: 'draw',
      fields: ['sprite', 'sheet'],
      priorityBoost: 15,
    },
  ];

  for (const { regex, kind, fields, priorityBoost } of patterns) {
    for (const match of masked.matchAll(regex)) {
      const open = match.index! + match[0].length - 1;
      const close = matchingBrace(masked, open);
      if (close < 0) continue;
      const tableText = text.slice(open, close + 1);
      const expr = extractTableFieldExpr(tableText, fields);
      if (!expr) continue;
      const resolved = resolveStringExpr(expr, constants);
      if (!resolved) continue;
      out.push({
        rawPath: resolved,
        kind,
        hookLabel: `${hookLabel} (${kind === 'actor' ? 'wa.actors.spawn' : 'wa.draw'})`,
        priority: basePriority + priorityBoost,
      });
    }
  }

  for (const match of masked.matchAll(/\bwa\.draw\.sprite\s*\(\s*([^,)\n]+)/g)) {
    const start = match.index! + match[0].length - match[1].length;
    const expr = text.slice(start, start + match[1].length).trim();
    const resolved = resolveStringExpr(expr, constants);
    if (!resolved) continue;
    out.push({
      rawPath: resolved,
      kind: 'draw',
      hookLabel: `${hookLabel} (wa.draw.sprite)`,
      priority: basePriority + 12,
    });
  }
}

export function extractCarriedPreview(project: WeaponProject): CarriedPreviewInfo | null {
  const carried = project.carriedLua;
  if (!carried) return null;

  const activePreamble = (carried.preamble ?? []).filter((b) => !b.disabled);
  const activePrologue = (carried.prologue ?? []).filter((b) => !b.disabled);
  const activeHooks = (carried.hooks ?? []).filter((h) => !h.disabled);
  const activeRegs = (carried.registrations ?? []).filter((r) => !r.disabled);
  const artSprites = carried.art?.sprites ?? [];

  if (
    activeHooks.length === 0 &&
    activeRegs.length === 0 &&
    artSprites.length === 0
  ) {
    return null;
  }

  const combinedText = [
    ...activePreamble.map((b) => b.text),
    ...activePrologue.map((b) => b.text),
    ...activeHooks.map((h) => h.text),
    ...activeRegs.map((r) => r.text),
  ].join('\n');

  const constants = stringConstants(combinedText);
  const candidates: ScanCandidate[] = [];

  for (const reg of activeRegs) {
    const basePriority =
      reg.event === 'missile_frame' ? 100 : reg.event === 'draw' ? 90 : 40;
    scanBlockCalls(reg.text, constants, `wa.on.${reg.event}`, basePriority, candidates);
  }
  for (const hook of activeHooks) {
    const basePriority =
      hook.key === 'on_fire' ? 70 : hook.key === 'on_explode' ? 50 : 30;
    scanBlockCalls(hook.text, constants, hook.key, basePriority, candidates);
  }
  for (const block of [...activePrologue, ...activePreamble]) {
    scanBlockCalls(block.text, constants, block.origin, 10, candidates);
  }

  const customSprites = project.customSprites ?? {};
  const visuals: CarriedVisualSource[] = [];
  const seenPaths = new Set<string>();

  candidates.sort((a, b) => b.priority - a.priority);
  for (const candidate of candidates) {
    const asset = lookupCustomSprite(candidate.rawPath, customSprites);
    if (!asset?.previewUrl) continue;
    const key = normalizePath(asset.path || candidate.rawPath);
    if (seenPaths.has(key)) continue;
    seenPaths.add(key);
    visuals.push({
      path: key,
      name: asset.name || key.split('/').pop() || key,
      previewUrl: asset.previewUrl,
      frames: Math.max(1, asset.frames || 1),
      fps: Math.max(1, asset.fps || 15),
      play: asset.play === 'pingpong' ? 'pingpong' : 'loop',
      kind: candidate.kind,
      hookLabel: candidate.hookLabel,
    });
  }

  // Secondary fallback: when the weapon hides WA's missile sprite (`0`) and
  // call-site scanning could not resolve a dynamic expression, surface any
  // non-icon, non-worm-pose carried sprite sheet.
  const missileSpriteVal = project.recordOverrides?.['missile.sprite'] ?? project.body?.sprite;
  const hidesMissileSprite = Number(missileSpriteVal) === 0;
  if (visuals.length === 0 && hidesMissileSprite && artSprites.length > 0) {
    const wormPoseNames = new Set(
      Object.values(project.wormSprites?.poses ?? {})
        .map((pose) => pose?.file?.name?.toLowerCase())
        .filter((name): name is string => !!name),
    );
    const iconName = project.customIconFile?.name?.toLowerCase();
    for (const rawPath of artSprites) {
      const asset = lookupCustomSprite(rawPath, customSprites);
      if (!asset?.previewUrl) continue;
      const base = (asset.name || rawPath.split('/').pop() || '').toLowerCase();
      if (iconName && base === iconName) continue;
      if (/(?:^|[_-])ico(?:n)?\./i.test(base)) continue;
      if (wormPoseNames.has(base)) continue;
      const key = normalizePath(asset.path || rawPath);
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);
      visuals.push({
        path: key,
        name: asset.name || key.split('/').pop() || key,
        previewUrl: asset.previewUrl,
        frames: Math.max(1, asset.frames || 1),
        fps: Math.max(1, asset.fps || 15),
        play: asset.play === 'pingpong' ? 'pingpong' : 'loop',
        kind: 'asset',
        hookLabel: 'carried Lua art',
      });
    }
  }

  return {
    primary: visuals[0] ?? null,
    visuals,
    hooks: [...new Set(activeHooks.map((h) => h.key))],
    registrations: [...new Set(activeRegs.map((r) => `wa.on.${r.event}`))],
    origin: carried.origin,
  };
}
