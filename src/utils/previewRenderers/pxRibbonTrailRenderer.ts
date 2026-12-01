import type { RibbonTrailConfig } from '../../types/weapon';
import { assetUrl } from '../assetUrl';
import { normalizeTintHex, tintedSheet } from '../sheetTint';
import { pxRainbowHex } from './pxExplosionRenderer';

export const PX_TRAIL_SHEETS = {
  beam: assetUrl('assets/effects/beam.png'),
  glow: assetUrl('assets/effects/beam_glow.png'),
  beam_soft: assetUrl('assets/effects/beam_soft.png'),
  glow_soft: assetUrl('assets/effects/beam_glow_soft.png'),
  beam_plasma: assetUrl('assets/effects/beam_plasma.png'),
  glow_plasma: assetUrl('assets/effects/beam_glow_plasma.png'),
} as const;

export type PxTrailSheetKey = keyof typeof PX_TRAIL_SHEETS;
export type PxTrailSheets = Partial<Record<PxTrailSheetKey, HTMLImageElement | null | undefined>>;

function trailNoiseAt(idx: number): number {
  const h = (((idx % 256) + 1) * 1103515245 + 12345) % 2147483648;
  return h / 1073741824 - 1;
}

export interface DrawPxRibbonTrailOptions {
  points: { x: number; y: number }[];
  tick: number;
  config: RibbonTrailConfig;
  sheets: PxTrailSheets;
  tintCache: Map<string, HTMLCanvasElement>;
}

/**
 * Exact `wf-lib/effects/trail` ribbon renderer ported from `RibbonTrailPreview.tsx`:
 * supports `classic` / `soft` / `plasma` sheets, `electric` / `straight` / `wavy` /
 * dual-strand `helix`, `trailNoiseAt`, additive `beam` + `glow` passes, and `rainbow`.
 */
export function drawPxRibbonTrail(
  ctx: CanvasRenderingContext2D,
  opts: DrawPxRibbonTrailOptions,
): void {
  const { points: rawPts, tick, config, sheets, tintCache } = opts;
  if (rawPts.length < 2) return;

  const baseHex = config.rainbow
    ? pxRainbowHex(tick * 2)
    : normalizeTintHex(config.color || '#ffffff');

  const getTinted = (key: PxTrailSheetKey, hex = baseHex): HTMLCanvasElement | undefined => {
    const raw = sheets[key];
    if (!raw || !raw.complete || raw.naturalWidth === 0) return undefined;
    const norm = normalizeTintHex(hex);
    const cacheKey = `${raw.src}|${norm}`;
    let hit = tintCache.get(cacheKey);
    if (!hit) {
      if (tintCache.size > 240) tintCache.clear();
      hit = tintedSheet(raw, norm);
      tintCache.set(cacheKey, hit);
    }
    return hit;
  };

  const mode = config.mode ?? 'electric';
  const noiseAmp = Math.max(0, Number(config.noise) || 0);

  const displaced = (sign: number) =>
    rawPts.map((pt, i) => {
      const n = rawPts.length;
      const f = Math.max(0.1, (i + 1) / (n + 1));
      let disp = 0;
      if (mode === 'wavy' || mode === 'helix') {
        const amp = noiseAmp > 0 ? noiseAmp : 6;
        disp = Math.sin(f * 2.2 * Math.PI * 2 - tick * 0.28) * amp * sign * f;
      } else if (mode !== 'straight' && noiseAmp > 0) {
        disp = trailNoiseAt(i + Math.floor(tick / 2) * 7) * noiseAmp;
      }
      if (disp === 0) return pt;
      const a = rawPts[i - 1] ?? pt;
      const b = rawPts[i + 1] ?? pt;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len <= 0.0001) return pt;
      return { x: pt.x - (dy / len) * disp, y: pt.y + (dx / len) * disp };
    });

  const drawRibbonPass = (
    pxPts: { x: number; y: number }[],
    sheetKey: PxTrailSheetKey,
    fallbackKey: PxTrailSheetKey,
    baseWidth: number,
  ) => {
    if (baseWidth <= 0 || pxPts.length < 2) return;
    const n = pxPts.length;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n - 1; i += 1) {
      const a = pxPts[i];
      const b = pxPts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.1) continue;
      // Matches trail.lua: `local f = math.max(0.1, (i + 1) / (n + 1))`
      const f = Math.max(0.1, (i + 2) / (n + 1));
      const segHex = config.rainbow ? pxRainbowHex(tick * 2 + f * 30) : baseHex;
      const sheet = getTinted(sheetKey, segHex) ?? getTinted(fallbackKey, segHex);
      if (!sheet) continue;
      const segW = Math.max(0.5, f * baseWidth);
      ctx.save();
      ctx.globalAlpha = Math.min(1, f);
      ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
      ctx.rotate(Math.atan2(dy, dx));
      // Slight +0.8px seam bleed avoids subpixel dark gaps on curved quads without bar artifacts.
      ctx.drawImage(sheet, -(len + 0.8) / 2, -segW / 2, len + 0.8, segW);
      ctx.restore();
    }
    ctx.restore();
  };

  const coreW = Math.max(0, Number(config.coreWidth) || 0);
  const glowW = Math.max(0, Number(config.glowWidth) || 0);
  const style = config.style ?? 'classic';
  const beamKey: PxTrailSheetKey =
    style === 'soft' ? 'beam_soft' : style === 'plasma' ? 'beam_plasma' : 'beam';
  const glowKey: PxTrailSheetKey =
    style === 'soft' ? 'glow_soft' : style === 'plasma' ? 'glow_plasma' : 'glow';

  const strandA = displaced(1);
  drawRibbonPass(strandA, beamKey, 'beam', coreW);
  if (glowW > 0) drawRibbonPass(strandA, glowKey, 'glow', glowW);
  if (mode === 'helix') {
    const strandB = displaced(-1);
    drawRibbonPass(strandB, beamKey, 'beam', coreW * 0.85);
    if (glowW > 0) drawRibbonPass(strandB, glowKey, 'glow', glowW * 0.85);
  }
}
