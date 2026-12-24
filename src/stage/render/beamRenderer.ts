import type {
  BeamArtStyle,
  BeamSpriteRole,
  ContactAuraBeamConfig,
  WeaponProject,
} from '../../types/weapon';
import { mergeBeamPreBufferConfig } from '../../data/beam';
import { DEFAULT_EXPLOSION_EFFECT } from '../../data/explosionPresets';
import { getCachedCanvas, normalizeTintHex, quantizeTintHex, setCachedCanvas, tintedSheet } from '../../utils/sheetTint';
import {
  drawPxExplosionBurst,
  type PxExplosionSheets,
} from '../../utils/previewRenderers/pxExplosionRenderer';
import { DEFAULT_STAGE_LAYOUT, type StageLayout } from '../types';
import {
  beamEaseGrow,
  beamKinkAt,
  beamKinks,
  JAG_N,
  rainbowHexAt,
  traceBeamRay,
  traceBeamRayFromOrigin,
  type BeamSimPlan,
} from '../sim/beamSim';

export type BeamAssetSheets = Partial<
  Record<BeamArtStyle, Partial<Record<BeamSpriteRole, HTMLImageElement>>>
>;

function hash01(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Deterministic per-shot angular jitter in degrees for single-pellet spread beams. */
export function beamShotJitterDeg(
  shotIdx: number,
  pellets: number,
  spreadDeg: number,
): number {
  if (spreadDeg <= 0 || pellets > 1 || shotIdx < 0) return 0;
  return (hash01(shotIdx * 97 + 13) * 2 - 1) * (spreadDeg * 0.5);
}

function hslToHex(hDeg: number, s = 0.9, l = 0.62): string {
  const h = ((hDeg % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const hex = (v: number) =>
    Math.max(0, Math.min(255, Math.round((v + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function getTinted(
 cache: Map<string, HTMLCanvasElement>,
 img: HTMLImageElement | undefined,
 hex: string,
): HTMLCanvasElement | null {
 if (!img || !img.complete || img.naturalWidth === 0) return null;
 const norm = quantizeTintHex(hex);
 const key = `${img.src}|${norm}`;
 const found = getCachedCanvas(cache, key);
 if (found) return found;
 return setCachedCanvas(cache, key, tintedSheet(img, norm));
}

function highlightHex(hex: string, amount = 0.45): string {
  const norm = normalizeTintHex(hex);
  const n = Number.parseInt(norm.slice(1), 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  const mix = (c: number) =>
    Math.max(0, Math.min(255, Math.round(c + (255 - c) * amount)))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

function drawRibbonStrip(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number; frac: number; d?: number }[],
  wStart: number,
  wEnd: number,
  widthScale: number,
  sheet: HTMLCanvasElement | null,
  strokeColor: string,
  passAlpha: number,
  fadePx = 0,
  headPx = 0,
  uFrom = 0,
  uTo = 1,
): void {
  if (points.length < 2 || passAlpha <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = false;

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const sdx = b.x - a.x;
    const sdy = b.y - a.y;
    const len = Math.hypot(sdx, sdy);
    if (len < 0.2) continue;
    const ang = Math.atan2(sdy, sdx);
    const midFrac = (a.frac + b.frac) * 0.5;
    const midD = ((a.d ?? 0) + (b.d ?? 0)) * 0.5;
    const k =
      fadePx > 0
        ? smooth(Math.max(0, Math.min(1, Math.min(midD, headPx - midD) / fadePx)))
        : 1;
    let w = Math.max(0.5, (wStart + (wEnd - wStart) * midFrac) * widthScale);
    if (fadePx > 0) w *= 0.45 + 0.55 * k;
    ctx.globalAlpha = Math.max(0, Math.min(1, passAlpha * (fadePx > 0 ? k : 1)));

    if (sheet) {
      const span = Math.max(1, points.length - 1);
      const ua = uFrom + (uTo - uFrom) * (i / span);
      const ub = uFrom + (uTo - uFrom) * ((i + 1) / span);
      const sw = sheet.width;
      const lo = Math.min(ua, ub) * sw;
      const hi = Math.max(ua, ub) * sw;
      const sliceW = Math.max(0.5, hi - lo);
      ctx.save();
      ctx.translate((a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
      ctx.rotate(ang);
      if (ua > ub) ctx.scale(-1, 1);
      ctx.drawImage(sheet, lo, 0, sliceW, sheet.height, -len * 0.5, -w * 0.5, len, w);
      ctx.restore();
    } else {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(1, w * 0.28);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function renderUnifiedBeam(
  ctx: CanvasRenderingContext2D,
  project: WeaponProject,
  plan: BeamSimPlan,
  opts: {
    shotTick: number;
    ambientTick: number;
    aimDeg: number;
    facing: 1 | -1;
    showWall: boolean;
    inspectBufferPose: boolean;
    sheets: BeamAssetSheets;
    pxSheets: PxExplosionSheets;
    tintCache: Map<string, HTMLCanvasElement>;
    layout?: StageLayout;
    detached?: boolean;
  },
): void {
  const {
    shotTick,
    ambientTick,
    aimDeg,
    facing,
    showWall,
    inspectBufferPose,
    sheets,
    pxSheets,
    tintCache,
    layout = DEFAULT_STAGE_LAYOUT,
    detached = false,
  } = opts;
  const { beam, firstWaitFrames, dispatchFrames, pellets, spreadDeg, beamLife, primaryRay } = plan;

  const bf = shotTick >= 0 ? (detached ? shotTick : shotTick - 6) : -99;
  const isBuffering = (shotTick >= 0 && bf >= 0 && bf < firstWaitFrames) || inspectBufferPose;
  const clockTick = shotTick >= 0 ? shotTick : ambientTick;

  const mainStyle = sheets[beam.artStyle] ?? sheets.classic ?? {};
  const mainHex = beam.rainbow
    ? hslToHex((clockTick * 14.4) % 360)
    : normalizeTintHex(beam.color);

  const drawBufferOrb = (
    ox: number,
    oy: number,
    p: number,
    stepFrame: number,
    orbImg: HTMLImageElement | undefined,
    colorHex: string,
    sc: number,
    motes: number,
  ) => {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = false;
    const pulseScale = 0.85 + 0.15 * Math.sin(stepFrame * 0.65);
    const orbR = (4 + p * Math.min(20, Math.max(4, beam.coreWidth) * 0.35 + 6)) * pulseScale * sc;
    const hiHex = highlightHex(colorHex, 0.45);
    const orbHalo = getTinted(tintCache, orbImg, colorHex);
    const orbCore = getTinted(tintCache, orbImg, hiHex);
    if (orbHalo && orbCore) {
      ctx.globalAlpha = 0.55 + 0.35 * p;
      ctx.drawImage(orbHalo, ox - orbR * 1.8, oy - orbR * 1.8, orbR * 3.6, orbR * 3.6);
      ctx.globalAlpha = 0.75 + 0.25 * p;
      ctx.drawImage(orbCore, ox - orbR * 0.9, oy - orbR * 0.9, orbR * 1.8, orbR * 1.8);
    } else {
      ctx.globalAlpha = 0.55 + 0.35 * p;
      ctx.fillStyle = colorHex;
      ctx.fillRect(
        Math.round(ox - orbR),
        Math.round(oy - orbR),
        Math.max(2, Math.round(orbR * 2)),
        Math.max(2, Math.round(orbR * 2)),
      );
      ctx.globalAlpha = 0.75 + 0.25 * p;
      ctx.fillStyle = hiHex;
      ctx.fillRect(
        Math.round(ox - orbR * 0.5),
        Math.round(oy - orbR * 0.5),
        Math.max(1, Math.round(orbR)),
        Math.max(1, Math.round(orbR)),
      );
    }
    const count = Math.max(0, Math.min(12, Math.round(motes)));
    for (let i = 0; i < count; i += 1) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + stepFrame * 0.28;
      const r = (1 - p) * 26 * sc + 3 * sc;
      const mx = ox + Math.cos(ang) * r;
      const my = oy + Math.sin(ang) * r;
      if (orbHalo) {
        const mSz = 9 * sc;
        ctx.globalAlpha = 0.85;
        ctx.drawImage(orbHalo, mx - mSz * 0.5, my - mSz * 0.5, mSz, mSz);
      } else {
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = colorHex;
        ctx.fillRect(
          Math.round(mx - 1),
          Math.round(my - 1),
          Math.max(2, Math.round(2.5 * sc)),
          Math.max(2, Math.round(2.5 * sc)),
        );
      }
    }
    ctx.restore();
  };

  // 1. Pre-Buffer Charge Animation (`wfws_firing.lua` draw_buffer_orb 1:1)
  if (isBuffering && (firstWaitFrames > 0 || inspectBufferPose)) {
    const p = inspectBufferPose
      ? 0.55 + 0.35 * Math.sin(ambientTick * 0.22)
      : Math.max(0, Math.min(1, (bf + 1) / Math.max(1, firstWaitFrames)));
    const { ox, oy, dx, dy, maxDist } = primaryRay;
    const pbCfg = beam.preBuffer?.enabled ? mergeBeamPreBufferConfig(beam.preBuffer) : null;

    if (!pbCfg) {
      const stepFrame = inspectBufferPose ? ambientTick : Math.max(0, bf);
      const sightCore = getTinted(tintCache, mainStyle.core, mainHex);
      if (maxDist >= 2) {
        drawRibbonStrip(
          ctx,
          [
            { x: ox, y: oy, frac: 0 },
            { x: ox + dx * maxDist, y: oy + dy * maxDist, frac: 1 },
          ],
          2,
          2,
          1,
          sightCore,
          mainHex,
          0.35,
        );
      }
      drawBufferOrb(ox, oy, p, stepFrame, mainStyle.orb, mainHex, 1, 6);
    } else {
      const pbOx = plan.preBufferRay.ox;
      const pbOy = plan.preBufferRay.oy;
      const pbStyleKey: BeamArtStyle =
        pbCfg.artStyle === 'inherit' ? beam.artStyle : pbCfg.artStyle;
      const pbStyle = sheets[pbStyleKey] ?? mainStyle;
      const pbHex = pbCfg.rainbow
        ? hslToHex((clockTick * 14.4) % 360)
        : pbCfg.color.trim()
          ? normalizeTintHex(pbCfg.color)
          : mainHex;
      let pbAlpha = pbCfg.alphaStart + (pbCfg.alphaEnd - pbCfg.alphaStart) * p;
      const stepFrame = inspectBufferPose ? ambientTick : Math.max(0, bf);
      if (pbCfg.pulse > 0) {
        pbAlpha *= 1 - pbCfg.pulse * 0.45 + pbCfg.pulse * 0.45 * Math.sin(stepFrame * 0.55);
      }
      if (pbCfg.flicker > 0) {
        pbAlpha *= 1 - pbCfg.flicker * 0.5 + hash01(clockTick * 29 + 7) * pbCfg.flicker;
      }
      pbAlpha = Math.max(0, Math.min(1, pbAlpha));

      const drawLen = pbCfg.reach === 'grow' ? plan.preBufferDist * p : plan.preBufferDist;
      const wScale = 1 + (pbCfg.endWidthScale - 1) * p;

      if (pbCfg.showBeam && drawLen >= 2 && pbAlpha > 0.01) {
        const coreTint = getTinted(tintCache, pbStyle.core, pbHex);
        const glowTint = getTinted(tintCache, pbStyle.glow, pbHex);
        const hotHex = highlightHex(pbHex, 0.55);
        const hotTint = getTinted(tintCache, pbStyle.core, hotHex);
        const nx = -dy;
        const ny = dx;
        const segs = Math.min(64, Math.max(2, pbCfg.points * 2));
        const jagStep = Math.floor(stepFrame / 2);
        const jagVals = beamKinks(jagStep * 37 + 131, JAG_N);
        const glowEnd = pbCfg.tipWidth > 0 ? Math.max(pbCfg.glowWidth, pbCfg.tipWidth * 1.6) : pbCfg.glowWidth;

        const drawPbStrip = (lat0: number, lat1: number) => {
          const pts: { x: number; y: number; frac: number }[] = [];
          for (let i = 0; i <= segs; i += 1) {
            const t = i / segs;
            const d = drawLen * t;
            let lat = lat0 + (lat1 - lat0) * t;
            if (pbCfg.path === 'arc' && pbCfg.bulge !== 0) {
              lat -= Math.sin(t * Math.PI) * pbCfg.bulge;
            } else if (pbCfg.path === 'jagged' && pbCfg.noise > 0 && t > 0 && t < 1) {
              lat += beamKinkAt(jagVals, t) * Math.sin(t * Math.PI) * pbCfg.noise;
            }
            pts.push({
              x: pbOx + dx * d + nx * lat,
              y: pbOy + dy * d + ny * lat,
              frac: t,
            });
          }
          if (pbCfg.glowWidth > 0) {
            drawRibbonStrip(ctx, pts, pbCfg.glowWidth, glowEnd, wScale, glowTint, pbHex, pbAlpha * 0.55);
          }
          if (pbCfg.coreWidth > 0) {
            drawRibbonStrip(ctx, pts, pbCfg.coreWidth, pbCfg.tipWidth, wScale, coreTint, pbHex, pbAlpha);
            if (pbCfg.coreWidth * wScale >= 3) {
              drawRibbonStrip(
                ctx,
                pts,
                Math.max(0.5, pbCfg.coreWidth * 0.42),
                Math.max(0.5, pbCfg.tipWidth * 0.42),
                wScale,
                hotTint,
                hotHex,
                pbAlpha * 0.78,
              );
            }
          }
        };

        if (pbCfg.reach === 'converge') {
          const spread = pbCfg.convergeSpread * (1 - p);
          drawPbStrip(spread * 0.25, spread);
          drawPbStrip(-spread * 0.25, -spread);
        } else {
          drawPbStrip(0, 0);
        }
      }

      if (pbCfg.showOrb) {
        drawBufferOrb(
          pbOx,
          pbOy,
          p,
          stepFrame,
          pbStyle.orb,
          pbHex,
          Math.max(0.25, pbCfg.orbScale),
          pbCfg.orbMotes,
        );
      }
    }
  }

  // 2. Discharged Active Beams (`BeamPreview.tsx` 1:1)
  if (shotTick < 0) return;

  const tipW = beam.tipWidth > 0 ? beam.tipWidth : beam.coreWidth;
  const glowEndW =
    beam.tipWidth > 0
      ? Math.max(beam.glowWidth, beam.tipWidth * 1.35)
      : beam.glowWidth;

  for (let s = 0; s < dispatchFrames.length; s += 1) {
    const age = bf - dispatchFrames[s];
    if (age < 0 || age >= beamLife) continue;

    for (let p = 0; p < pellets; p += 1) {
      const angOff =
        spreadDeg > 0
          ? pellets > 1
            ? (p / (pellets - 1) - 0.5) * spreadDeg
            : beamShotJitterDeg(s, pellets, spreadDeg)
          : 0;

      let ray;
      if (detached) {
        const rad = (angOff * Math.PI) / 180;
        const c = Math.cos(rad);
        const sn = Math.sin(rad);
        const sdx = primaryRay.dx * c - primaryRay.dy * sn;
        const sdy = primaryRay.dx * sn + primaryRay.dy * c;
        ray = traceBeamRayFromOrigin(
          beam,
          primaryRay.ox,
          primaryRay.oy,
          sdx,
          sdy,
          showWall,
          undefined,
          beam.hurtMode === 'first',
          layout,
        );
      } else {
        ray = traceBeamRay(
          beam,
          aimDeg + angOff,
          facing,
          showWall,
          undefined,
          beam.hurtMode === 'first',
          layout,
        );
      }
      const growFrac =
        beam.growFrames > 0 ? beamEaseGrow((age + 1) / beam.growFrames, beam.growEase) : 1;
      const headNow = Math.max(1, ray.maxDist * growFrac);
      if (headNow <= 1) continue;

      const instKey = s * 100 + p;
      const instColorHex = beam.rainbow
        ? hslToHex(((clockTick + s * 37 + p * 19) * 11) % 360)
        : mainHex;
      const coreTint = getTinted(tintCache, mainStyle.core, instColorHex);
      const glowTint = getTinted(tintCache, mainStyle.glow, instColorHex);
      const endTint = getTinted(tintCache, mainStyle.end, instColorHex);
      const hotTint = getTinted(tintCache, mainStyle.core, '#ffffff');

      const { ox, oy, dx, dy } = ray;
      const nx = -dy;
      const ny = dx;

      const fadeAge = age - (beam.growFrames + beam.holdFrames);
      let alpha = 1;
      let tailFrac = 0;
      let widthScale = 1;
      let extraNoise = 0;

      if (fadeAge >= 0 && beam.fadeFrames > 0) {
        const t = (fadeAge + 1) / beam.fadeFrames;
        if (beam.fadeMode === 'fade') {
          alpha = Math.max(0, 1 - t);
        } else if (beam.fadeMode === 'retract') {
          tailFrac = Math.min(0.98, t);
          alpha = Math.max(0.15, 1 - t * 0.5);
        } else if (beam.fadeMode === 'dissolve') {
          alpha = Math.max(0, 1 - t);
          widthScale = Math.max(0.15, 1 - t * 0.65);
          extraNoise = t * 14;
        }
      }

      if (beam.flicker) {
        const pulse = 0.88 + hash01((clockTick + instKey) * 19 + 7) * 0.24;
        alpha *= Math.min(1, pulse);
      }

      const startDist = headNow * tailFrac;
      const segs = Math.min(64, Math.max(2, beam.points * 3));
      const jagStep = Math.floor(age / 2);
      const jagVals = beamKinks(s * 131 + p * 977 + jagStep * 37, JAG_N);
      const pts: { x: number; y: number; frac: number; d: number }[] = [];

      for (let i = 0; i <= segs; i += 1) {
        const u = i / segs;
        const d = startDist + (headNow - startDist) * u;
        let lat = 0;
        const jagAt = (ta: number, amp: number) => {
          if (amp <= 0 || ta <= 0 || ta >= 1) return 0;
          return beamKinkAt(jagVals, ta) * Math.sin(ta * Math.PI) * amp;
        };
        if (beam.path === 'arc') {
          const ta = ray.maxDist > 0 ? Math.min(1, d / ray.maxDist) : u;
          lat -= Math.sin(ta * Math.PI) * beam.bulge;
        } else if (beam.path === 'jagged') {
          lat += jagAt(u, beam.noise + extraNoise);
        } else if (extraNoise > 0) {
          lat += jagAt(u, extraNoise);
        }
        pts.push({
          x: ox + dx * d + nx * lat,
          y: oy + dy * d + ny * lat,
          frac: u,
          d,
        });
      }

      // Outer glow pass with inward `end_sprite` caps (`k0..k1`)
      if (beam.glowWidth > 0) {
        const capLen = Math.min(96, Math.max(12, Math.max(beam.glowWidth, glowEndW) * 0.6));
        let k0 = 0;
        let k1 = pts.length - 1;
        if (endTint && headNow > capLen * 2.5) {
          while (k0 < pts.length - 1 && pts[k0].d < capLen) k0 += 1;
          k1 = k0;
          while (k1 < pts.length - 1 && pts[k1].d <= headNow - capLen) k1 += 1;
          if (k1 - k0 < 1) {
            k0 = 0;
            k1 = pts.length - 1;
          }
        }
        const hasCaps = k0 > 0 || k1 < pts.length - 1;
        drawRibbonStrip(
          ctx,
          pts.slice(k0, k1 + 1),
          beam.glowWidth,
          glowEndW,
          widthScale,
          glowTint,
          instColorHex,
          alpha * 0.55,
        );
        if (hasCaps && endTint) {
          if (k0 > 0) {
            drawRibbonStrip(
              ctx,
              pts.slice(0, k0 + 1),
              beam.glowWidth,
              glowEndW,
              widthScale,
              endTint,
              instColorHex,
              alpha * 0.55,
              0,
              0,
              1,
              0,
            );
          }
          if (k1 < pts.length - 1) {
            drawRibbonStrip(
              ctx,
              pts.slice(k1),
              beam.glowWidth,
              glowEndW,
              widthScale,
              endTint,
              instColorHex,
              alpha * 0.55,
              0,
              0,
              0,
              1,
            );
          }
        }
      }

      const coreFadePx = Math.min(
        Math.min(96, Math.max(12, Math.max(beam.glowWidth, glowEndW) * 0.6)),
        Math.max(8, headNow * 0.1),
      );
      drawRibbonStrip(
        ctx,
        pts,
        beam.coreWidth,
        tipW,
        widthScale,
        coreTint,
        instColorHex,
        alpha,
        coreFadePx,
        headNow,
      );
      drawRibbonStrip(
        ctx,
        pts,
        Math.max(1.5, beam.coreWidth * 0.44),
        Math.max(1.5, tipW * 0.44),
        widthScale,
        hotTint,
        '#ffffff',
        alpha * 0.72,
        coreFadePx,
        headNow,
      );

      // Secondary lightning fork branches (`(1 - rootFrac) * headNow * 0.3`)
      if (beam.branches > 0 && pts.length > 4) {
        for (let b = 0; b < beam.branches; b += 1) {
          const anchorIdx = Math.max(
            1,
            Math.min(
              pts.length - 2,
              Math.floor(hash01(instKey * 17 + b * 53) * (pts.length - 2)) + 1,
            ),
          );
          const root = pts[anchorIdx];
          const rootFrac = root.frac;
          const side = b % 2 === 0 ? 1 : -1;
          const reach = (1 - rootFrac) * headNow * 0.3;
          const vx = nx * side + dx * 0.5;
          const vy = ny * side + dy * 0.5;
          const forkKinks = beamKinks(instKey * 71 + b * 193, 6);
          const fPts: { x: number; y: number; frac: number }[] = [
            { x: root.x, y: root.y, frac: 0 },
          ];
          const steps = 5;
          for (let fi = 1; fi <= steps; fi += 1) {
            const frac = fi / steps;
            const j =
              beamKinkAt(forkKinks, frac) * Math.sin(frac * Math.PI) * Math.max(2, beam.noise * 0.4);
            fPts.push({
              x: root.x + vx * reach * frac - vy * j,
              y: root.y + vy * reach * frac + vx * j,
              frac,
            });
          }
          drawRibbonStrip(
            ctx,
            fPts,
            Math.max(3, Math.min(24, beam.coreWidth * 0.55)),
            Math.max(1, Math.min(24, beam.coreWidth * 0.55) * 0.2),
            widthScale,
            coreTint,
            instColorHex,
            alpha * 0.75,
          );
        }
      }

      // Tip flare (`draw_tip_flare`: outer tinted orb + inner white orb, nearest-neighbor)
      const tipPt = pts[pts.length - 1];
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.imageSmoothingEnabled = false;
      const tipR = Math.max(8, tipW * 0.9);
      const orbTint = getTinted(tintCache, mainStyle.orb, instColorHex);
      const orbWhite = getTinted(tintCache, mainStyle.orb, '#ffffff');
      if (orbTint && orbWhite) {
        const outerR = tipR * 1.05;
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.85));
        ctx.drawImage(orbTint, tipPt.x - outerR, tipPt.y - outerR, outerR * 2, outerR * 2);
        const innerR = tipR * 0.55;
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.95));
        ctx.drawImage(orbWhite, tipPt.x - innerR, tipPt.y - innerR, innerR * 2, innerR * 2);
      } else {
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.85));
        ctx.fillStyle = instColorHex;
        ctx.fillRect(
          Math.round(tipPt.x - tipR),
          Math.round(tipPt.y - tipR),
          Math.max(2, Math.round(tipR * 2)),
          Math.max(2, Math.round(tipR * 2)),
        );
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.95));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(
          Math.round(tipPt.x - tipR * 0.45),
          Math.round(tipPt.y - tipR * 0.45),
          Math.max(1, Math.round(tipR * 0.9)),
          Math.max(1, Math.round(tipR * 0.9)),
        );
      }
      ctx.restore();

      // Impact explosion effect: full `px_effects` ExplosionEffectConfig or legacy beam.impactBurst
      if (headNow >= ray.maxDist - 4) {
        const impactAge = Math.max(0, age - beam.growFrames);
        const expFx = project.explosionEffect;
        if (expFx?.enabled) {
          drawPxExplosionBurst(ctx, {
            cx: tipPt.x,
            cy: tipPt.y,
            scale: 1,
            frame: impactAge,
            seed: 1337 + s * 97 + p * 17,
            config: expFx,
            sheets: pxSheets,
            tintCache,
          });
        } else if (beam.impactBurst?.enabled) {
          const ib = beam.impactBurst;
          drawPxExplosionBurst(ctx, {
            cx: tipPt.x,
            cy: tipPt.y,
            scale: 1,
            frame: impactAge,
            seed: 1337 + s * 97 + p * 17,
            config: {
              ...DEFAULT_EXPLOSION_EFFECT,
              enabled: true,
              mode: 'effect',
              preset: 'custom',
              style: beam.artStyle,
              shape: ib.shape,
              radius: Math.min(80, ib.radius),
              thickness: 4,
              core: 0,
              live: 24,
              duration: 18,
              grow: 2.2,
              noise: 0.4,
              segments: 28,
              ellipseX: 1,
              ellipseY: 1,
              smoke: false,
              rainbow: false,
              color: ib.color?.trim() ? ib.color : instColorHex,
              rebuffer: ib.rebufferMode !== 'none',
              rebufferMode: ib.rebufferMode,
              rebufferAt: ib.rebufferAt ?? 12,
              starPoints: ib.starPoints ?? 5,
              spin: ib.spin ?? 0.18,
              centerGlow: ib.centerGlow,
            },
            sheets: pxSheets,
            tintCache,
          });
        }
      }

      // Flame tongue preview (`wa.fire.spawn`)
      if (beam.fire?.enabled && headNow > 4) {
        const fireAlpha = Math.max(0.25, alpha);
        const drawFlameTongue = (fx: number, fy: number, idx: number, sc = 1) => {
          const wob = (hash01(clockTick * 13 + idx * 37 + instKey) - 0.5) * 4;
          const h = (8 + ((clockTick * 3 + idx * 5) % 6)) * sc;
          const w = 3.2 * sc;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = Math.min(1, fireAlpha * 0.85);
          ctx.fillStyle = '#ff9e2c';
          ctx.beginPath();
          ctx.moveTo(fx - w, fy);
          ctx.quadraticCurveTo(fx + wob * 0.5, fy - h, fx + w, fy);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#fff3a1';
          ctx.beginPath();
          ctx.arc(fx, fy - h * 0.25, w * 0.55, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        };
        if (
          (beam.fire.mode === 'impact' || beam.fire.mode === 'both') &&
          headNow >= ray.maxDist - 4
        ) {
          const cnt = Math.min(5, Math.max(2, Math.round(beam.fire.count * 0.6)));
          for (let f = 0; f < cnt; f += 1) {
            const oxF = (f - (cnt - 1) / 2) * 5;
            drawFlameTongue(
              tipPt.x + oxF,
              tipPt.y + (hash01(f * 19 + clockTick) - 0.5) * 4,
              f + 1,
              1.05,
            );
          }
        }
        if (beam.fire.mode === 'trajectory' || beam.fire.mode === 'both') {
          const stepPx = Math.max(16, beam.fire.step);
          let acc = stepPx * 0.6;
          let idx = 100;
          for (let i = 1; i < pts.length; i += 1) {
            const p0 = pts[i - 1];
            const p1 = pts[i];
            acc += Math.hypot(p1.x - p0.x, p1.y - p0.y);
            if (acc >= stepPx) {
              acc -= stepPx;
              drawFlameTongue(p1.x, p1.y, idx, 0.85);
              idx += 1;
            }
          }
        }
      }

      // Impact sparks (`beam.impactSparks`): matches `draw_impact_sparks` NN streaks
      if (beam.impactSparks && headNow >= ray.maxDist - 4) {
        const backAng = Math.atan2(-dy, -dx);
        const hiSparkHex = highlightHex(instColorHex, 0.45);
        const hiCoreTint = getTinted(tintCache, mainStyle.core, hiSparkHex);
        const sparkAlpha = Math.max(0.25, alpha);
        for (let sp = 1; sp <= 8; sp += 1) {
          const ang = backAng + (hash01((clockTick + instKey) * 7 + sp * 43) - 0.5) * 2.1;
          const dist = 6 + (((clockTick + instKey) * 3 + sp * 7) % 24);
          const rx = Math.cos(ang);
          const ry = Math.sin(ang);
          const sx = tipPt.x + rx * dist;
          const sy = tipPt.y + ry * dist;
          const isBright = sp % 2 === 1;
          drawRibbonStrip(
            ctx,
            [
              { x: sx, y: sy, frac: 0 },
              { x: sx - rx * 12, y: sy - ry * 12, frac: 1 },
            ],
            10,
            4,
            1,
            isBright ? hiCoreTint : coreTint,
            isBright ? hiSparkHex : instColorHex,
            sparkAlpha,
          );
        }
      }
    }
  }
}

export interface ContactAuraBeamInstance {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  born: number;
  seed: number;
}

/**
 * Contact Aura hit beams (`scripts.contact_aura.beam`), drawn from the aura
 * source (flying round, cluster bit, or air strike bomb) TO the struck worm.
 * Mirrors the SDK painter: additive glow + core ribbon, per-vertex jagged
 * kinks, rainbow tint and tip orb, with grow/hold/fade timing in 50 Hz ticks.
 */
export function renderContactAuraBeams(
  ctx: CanvasRenderingContext2D,
  cfg: ContactAuraBeamConfig,
  beams: readonly ContactAuraBeamInstance[],
  opts: {
    tick: number;
    sheets: BeamAssetSheets;
    tintCache: Map<string, HTMLCanvasElement>;
  },
): void {
  if (beams.length === 0) return;
  const style = opts.sheets[cfg.artStyle] ?? opts.sheets.classic ?? {};
  const life = Math.max(1, cfg.growFrames + cfg.holdFrames + cfg.fadeFrames);
  const n = Math.max(2, Math.min(32, Math.round(cfg.points)));
  const coreW = Math.max(1, cfg.coreWidth);
  const glowW = Math.max(0, cfg.glowWidth);
  const glowAlpha = Math.max(0, Math.min(1, cfg.glowAlpha));
  const baseHex = normalizeTintHex(cfg.color);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = false;

  for (const b of beams) {
    const age = opts.tick - b.born;
    if (age < 0 || age >= life) continue;

    let alpha = 1;
    const fadeAge = age - (cfg.growFrames + cfg.holdFrames);
    if (fadeAge >= 0 && cfg.fadeFrames > 0) {
      alpha = Math.max(0, 1 - (fadeAge + 1) / cfg.fadeFrames);
    }
    if (cfg.flicker) {
      const fl = 0.5 + 0.5 * hash01(b.seed + age * 19);
      alpha *= 0.7 + 0.3 * fl;
    }
    if (alpha <= 0.001) continue;

    const dx = b.x1 - b.x0;
    const dy = b.y1 - b.y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) continue;
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;

    const growFrac = cfg.growFrames > 0 ? Math.min(1, (age + 1) / cfg.growFrames) : 1;
    const headDist = Math.max(1, dist * growFrac);
    const hx = b.x0 + ux * headDist;
    const hy = b.y0 + uy * headDist;

    const colorHex = cfg.rainbow
      ? hslToHex((((opts.tick * 11 + b.seed * 7) % 360) + 360) % 360)
      : baseHex;
    const coreTint = getTinted(opts.tintCache, style.core, colorHex);
    const glowTint = getTinted(opts.tintCache, style.glow, colorHex);

    const jagVals =
      cfg.path === 'jagged'
        ? beamKinks(b.seed + (cfg.flicker ? Math.floor(age / 2) : 0) * 97, n)
        : null;
    const pts: { x: number; y: number; frac: number; d: number }[] = [];
    for (let i = 0; i < n; i += 1) {
      const t = n > 1 ? i / (n - 1) : 0;
      const d = headDist * t;
      let off = 0;
      if (cfg.path === 'arc') off = Math.sin(t * Math.PI) * cfg.bulge * growFrac;
      else if (cfg.path === 'jagged') off = (jagVals?.[i] ?? 0) * cfg.noise;
      pts.push({
        x: b.x0 + ux * d + nx * off,
        y: b.y0 + uy * d + ny * off,
        frac: t,
        d,
      });
    }

    if (glowW > 0) {
      drawRibbonStrip(ctx, pts, glowW, glowW, 1, glowTint, colorHex, alpha * glowAlpha);
    }
    if (coreW > 0) {
      drawRibbonStrip(ctx, pts, coreW, coreW, 1, coreTint, colorHex, alpha);
    }

    if (cfg.tipOrb) {
      const orbR = Math.max(5, coreW * 1.4);
      const orbTint = getTinted(opts.tintCache, style.orb, colorHex);
      const orbWhite = getTinted(opts.tintCache, style.orb, '#ffffff');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (orbTint) {
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.75));
        ctx.drawImage(orbTint, hx - orbR * 1.4, hy - orbR * 1.4, orbR * 2.8, orbR * 2.8);
      }
      if (orbWhite) {
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.95));
        ctx.drawImage(orbWhite, hx - orbR * 0.7, hy - orbR * 0.7, orbR * 1.4, orbR * 1.4);
      } else {
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.fillStyle = colorHex;
        ctx.beginPath();
        ctx.arc(hx, hy, orbR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  ctx.restore();
}
export { rainbowHexAt };
