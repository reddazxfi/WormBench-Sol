import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import type { RibbonTrailConfig } from '../types/weapon';
import { assetUrl } from '../utils/assetUrl';
import { getCachedCanvas, quantizeTintHex, setCachedCanvas, tintedSheet } from '../utils/sheetTint';
import frozenWormSrc from '../../spec/wicestnd.png';
import { t as __t, Rich, useLocale } from '../i18n';

const TICK_MS = 20; // 50 Hz WormBench simulation tick

const TRAIL_SHEETS = {
  beam: assetUrl('assets/effects/beam.png'),
  glow: assetUrl('assets/effects/beam_glow.png'),
  beam_soft: assetUrl('assets/effects/beam_soft.png'),
  glow_soft: assetUrl('assets/effects/beam_glow_soft.png'),
  beam_plasma: assetUrl('assets/effects/beam_plasma.png'),
  glow_plasma: assetUrl('assets/effects/beam_glow_plasma.png'),
};

function trailRainbowHex(hue: number): string {
  const bucket = Math.round((((hue % 1) + 1) % 1) * 48) / 48;
  const rad = bucket * Math.PI * 2;
  const ch = (offset: number) =>
    Math.max(0, Math.min(255, Math.round(180 + 75 * Math.sin(rad + offset))))
      .toString(16)
      .padStart(2, '0');
  return `#${ch(0)}${ch(2.0943951)}${ch(4.1887902)}`;
}

function trailNoiseAt(idx: number): number {
  const h = (((idx % 256) + 1) * 1103515245 + 12345) % 2147483648;
  return h / 1073741824 - 1;
}

interface RibbonTrailPreviewProps {
  config: RibbonTrailConfig;
  /** The weapon bursts into clusters, so the preview can show the split. */
  hasClusters?: boolean;
  /** The flight builder gives its fragments the `bit` role (`sb.role`). */
  bitIdentity?: boolean;
}

interface Pos {
  nx: number;
  ny: number;
}

const SINGLE_FLIGHT = 72;
const SPLIT_TICK = 34;
const CLUSTER_BITS = [
  { endX: 0.24, endY: 0.80, arcH: 0.14, flight: 38 },
  { endX: 0.58, endY: 0.82, arcH: 0.19, flight: 42 },
  { endX: 0.76, endY: 0.77, arcH: 0.22, flight: 46 },
  { endX: 0.89, endY: 0.68, arcH: 0.17, flight: 50 },
] as const;

function singlePosAt(f: number): Pos {
  const u = Math.min(1, Math.max(0, f / SINGLE_FLIGHT));
  // Smooth ballistic arc from bottom-left launch to mid-right impact
  return {
    nx: 0.1 + u * 0.8,
    ny: 0.78 - Math.sin(u * Math.PI) * 0.56 - u * 0.08,
  };
}

function splitMainPosAt(f: number): Pos {
  const u = Math.min(1, Math.max(0, f / SPLIT_TICK));
  return {
    nx: 0.1 + u * 0.36,
    ny: 0.78 - 0.48 * u - Math.sin(u * Math.PI) * 0.18,
  };
}

function splitBitPosAt(bit: (typeof CLUSTER_BITS)[number], bf: number): Pos {
  const u = Math.min(1, Math.max(0, bf / bit.flight));
  return {
    nx: 0.46 + (bit.endX - 0.46) * u,
    ny: 0.30 + (bit.endY - 0.30) * u - Math.sin(u * Math.PI) * bit.arcH,
  };
}

interface BitState {
  points: Pos[];
  headPos: Pos;
  inFlight: boolean;
  postLandingTick: number;
}

/**
 * Live 50 Hz preview of `wf-lib/effects/trail`: samples an arcing projectile
 * every `every` game frames up to `max` points, draws additive `beam.png` and
 * `beam_glow.png` quads along the segments, then sheds the tail at `vanish`
 * frames per point after impact so fading behaviour is visible immediately.
 *
 * The head stops moving at the impact, which is what a round that is hit or
 * lands standing still does: it gets no further missile frame, so the tail is
 * all that is left to animate. It posts one point every `vanish` frames so the
 * retract follows the module's own `trail.remaining`.
 *
 * A cluster weapon splits at `SPLIT_TICK` into four bits that fan out from the
 * split point. The `target` choice decides which parts actually get a ribbon:
 * bits need the flight builder's bit role to be recognised (`bitIdentity`);
 * `Every Part` trails both, `Main Round` only the round, and `Cluster Bits`
 * only the fragments. Without the builder and `Cluster Bits` nothing is
 * trailed, which is what the generator emits.
 */
export function RibbonTrailPreview({
  config,
  hasClusters = false,
  bitIdentity = false,
}: RibbonTrailPreviewProps) {
  const locale = useLocale();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tintCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const [playing, setPlaying] = useState(true);
  const [showWormRef, setShowWormRef] = useState(true);
  const [replay, setReplay] = useState(0);
  const [tick, setTick] = useState(0);
  const [sheets, setSheets] = useState<Record<string, HTMLImageElement>>({});
  const [frozenWormImg, setFrozenWormImg] = useState<HTMLImageElement | null>(null);

  const maxPts = Math.max(2, Math.min(64, Math.round(config.max || 12)));
  const every = Math.max(1, Math.min(10, Math.round(config.every || 2)));
  const vanish = Math.max(1, Math.min(10, Math.round(config.vanish || 2)));
  const target = config.target ?? 'main';
  const showSplit = hasClusters;
  const mainTrailed = target !== 'bit';
  // `Every Part` trails any missile (no role check); `Cluster Bits` only runs
  // when the builder can tell a frag from the round.
  const bitsTrailed = showSplit && (target === 'all' || (target === 'bit' && bitIdentity));
  const anyTrail = showSplit ? mainTrailed || bitsTrailed : mainTrailed;

  // Flight runs 72 ticks (~1.44s at 50 Hz), then the tail sheds point by point.
  // With clusters it is the split plus the longest bit flight (84 ticks).
  // A number box can hold `0.5`, and rounding that up would shed at half speed.
  const flightTicks = showSplit ? SPLIT_TICK + 50 : SINGLE_FLIGHT;
  const totalTicks = flightTicks + Math.ceil(maxPts * Math.max(1, vanish)) + 18;

  useEffect(() => {
    let cancelled = false;
    const loaded: Record<string, HTMLImageElement> = {};
    let pending = Object.keys(TRAIL_SHEETS).length;
    for (const [key, url] of Object.entries(TRAIL_SHEETS)) {
      const img = new Image();
      img.onload = () => {
        loaded[key] = img;
        pending -= 1;
        if (pending === 0 && !cancelled) setSheets({ ...loaded });
      };
      img.onerror = () => {
        pending -= 1;
        if (pending === 0 && !cancelled) setSheets({ ...loaded });
      };
      img.src = url;
    }
    const wormImage = new Image();
    wormImage.onload = () => {
      if (!cancelled) setFrozenWormImg(wormImage);
    };
    wormImage.src = frozenWormSrc;
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setTick(0);
  }, [config.max, config.every, config.vanish, config.target, hasClusters, bitIdentity, replay]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setTick((t) => (t >= totalTicks ? 0 : t + 1));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [playing, totalTicks]);

  const tinted = useMemo(() => {
    const cache: Record<string, HTMLCanvasElement> = {};
    for (const [key, img] of Object.entries(sheets)) {
      cache[key] = tintedSheet(img, quantizeTintHex(config.color || '#ffffff'));
    }
    return cache;
  }, [sheets, config.color]);

  // Precompute current live/fading point list from 0..tick using exact trail.lua cadence.
  const { mainPoints, mainHeadPos, mainInFlight, bitStates } = useMemo<{
    mainPoints: Pos[];
    mainHeadPos: Pos;
    mainInFlight: boolean;
    bitStates: BitState[];
  }>(() => {
    const sampleTrail = (
      localTick: number,
      endTick: number,
      enabled: boolean,
      posAt: (f: number) => Pos,
    ): Pos[] => {
      const pts: Pos[] = [];
      if (!enabled || localTick <= 0) return pts;
      const simEnd = Math.min(localTick, endTick);
      for (let f = 1; f <= simEnd; f += 1) {
        if (f % every === 0) {
          pts.push(posAt(f));
          if (pts.length > maxPts) pts.shift();
        }
      }
      if (localTick > endTick) {
        const shed = Math.floor((localTick - endTick) / Math.max(1, vanish));
        for (let s = 0; s < shed && pts.length > 0; s += 1) {
          pts.shift();
        }
      }
      return pts;
    };

    if (!showSplit) {
      const pts = sampleTrail(tick, SINGLE_FLIGHT, mainTrailed, singlePosAt);
      return {
        mainPoints: pts,
        mainHeadPos: tick <= SINGLE_FLIGHT ? singlePosAt(tick) : singlePosAt(SINGLE_FLIGHT),
        mainInFlight: tick <= SINGLE_FLIGHT,
        bitStates: [],
      };
    }

    const mPts = sampleTrail(tick, SPLIT_TICK, mainTrailed, splitMainPosAt);
    const bf = tick - SPLIT_TICK;
    const bits: BitState[] = CLUSTER_BITS.map((bit) => {
      const bPts =
        bf > 0 ? sampleTrail(bf, bit.flight, bitsTrailed, (f) => splitBitPosAt(bit, f)) : [];
      return {
        points: bPts,
        headPos: splitBitPosAt(bit, Math.max(0, Math.min(bf, bit.flight))),
        inFlight: bf > 0 && bf <= bit.flight,
        postLandingTick: bf - bit.flight,
      };
    });
    return {
      mainPoints: mPts,
      mainHeadPos: splitMainPosAt(Math.min(tick, SPLIT_TICK)),
      mainInFlight: tick <= SPLIT_TICK,
      bitStates: bits,
    };
  }, [tick, maxPts, every, vanish, showSplit, mainTrailed, bitsTrailed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.clientWidth || 480;
    const height = canvas.clientHeight || 220;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Night sky background matching ExplosionPreview
    const bg = ctx.createRadialGradient(width / 2, height / 2, 10, width / 2, height / 2, width * 0.65);
    bg.addColorStop(0, '#1b2230');
    bg.addColorStop(1, '#0a0d12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Subtle 24px reference grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = 1;
    for (let x = 24; x < width; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
      ctx.stroke();
    }
    for (let y = 24; y < height; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
      ctx.stroke();
    }

    // Subtle trajectory guide dotted arc(s)
    ctx.save();
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    if (!showSplit) {
      ctx.beginPath();
      for (let i = 0; i <= 40; i += 1) {
        const pt = singlePosAt((i / 40) * SINGLE_FLIGHT);
        const gx = pt.nx * width;
        const gy = pt.ny * height;
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.stroke();
    } else {
      ctx.beginPath();
      for (let i = 0; i <= 24; i += 1) {
        const pt = splitMainPosAt((i / 24) * SPLIT_TICK);
        const gx = pt.nx * width;
        const gy = pt.ny * height;
        if (i === 0) ctx.moveTo(gx, gy);
        else ctx.lineTo(gx, gy);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      for (const bit of CLUSTER_BITS) {
        ctx.beginPath();
        for (let i = 0; i <= 20; i += 1) {
          const pt = splitBitPosAt(bit, (i / 20) * bit.flight);
          const gx = pt.nx * width;
          const gy = pt.ny * height;
          if (i === 0) ctx.moveTo(gx, gy);
          else ctx.lineTo(gx, gy);
        }
        ctx.stroke();
      }
    }
    ctx.restore();

    // Scale reference worm in bottom-right corner
    if (showWormRef && frozenWormImg && frozenWormImg.complete && frozenWormImg.naturalWidth > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.imageSmoothingEnabled = false;
      const dx = Math.round(width - 12 - 39);
      const dy = Math.round(height - 16 - 44);
      ctx.drawImage(frozenWormImg, dx, dy);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.font = "10px 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = 'right';
      ctx.fillText(__t('worm ref'), width - 10, height - 5);
      ctx.restore();
    }

    const mode = config.mode ?? 'electric';
    const noiseAmp = Math.max(0, Number(config.noise) || 0);

    const displaced = (rawPts: { x: number; y: number }[], sign: number, phaseOffset: number) =>
      rawPts.map((pt, i) => {
        const n = rawPts.length;
        const f = Math.max(0.1, (i + 1) / (n + 1));
        let disp = 0;
        if (mode === 'wavy' || mode === 'helix') {
          const amp = noiseAmp > 0 ? noiseAmp : 6;
          disp = Math.sin(f * 2.2 * Math.PI * 2 - tick * 0.28 + phaseOffset) * amp * sign * f;
        } else if (mode !== 'straight' && noiseAmp > 0) {
          disp = trailNoiseAt(i + Math.floor(tick / 2) * 7 + phaseOffset * 13) * noiseAmp;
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

    const getSheetTinted = (key: keyof typeof TRAIL_SHEETS, hex: string): HTMLCanvasElement | undefined => {
      const raw = sheets[key];
      if (!raw || !raw.complete || raw.naturalWidth === 0) return undefined;
      const norm = quantizeTintHex(hex);
      const cacheKey = `${raw.src}|${norm}`;
      const hit = getCachedCanvas(tintCacheRef.current, cacheKey);
      if (hit) return hit;
      return setCachedCanvas(tintCacheRef.current, cacheKey, tintedSheet(raw, norm));
    };

    const drawRibbonPass = (
      pxPts: { x: number; y: number }[],
      sheetKey: keyof typeof TRAIL_SHEETS,
      fallbackKey: keyof typeof TRAIL_SHEETS,
      staticSheet: HTMLCanvasElement | undefined,
      baseWidth: number,
    ) => {
      if (baseWidth <= 0 || pxPts.length < 2) return;
      const n = pxPts.length;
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
        const segW = Math.max(0.5, f * baseWidth);
        const sheet = config.rainbow
          ? getSheetTinted(sheetKey, trailRainbowHex(tick * 0.012 + f * 0.35)) ??
            getSheetTinted(fallbackKey, trailRainbowHex(tick * 0.012 + f * 0.35))
          : staticSheet;
        if (!sheet) continue;
        ctx.save();
        ctx.globalAlpha = Math.min(1, f);
        ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
        ctx.rotate(Math.atan2(dy, dx));
        // Slight +0.8px seam bleed avoids subpixel dark gaps on curved quads without bar artifacts.
        ctx.drawImage(sheet, -(len + 0.8) / 2, -segW / 2, len + 0.8, segW);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };

    const coreW = Math.max(0, Number(config.coreWidth) || 0);
    const glowW = Math.max(0, Number(config.glowWidth) || 0);
    const style = config.style ?? 'classic';
    const beamKey: keyof typeof TRAIL_SHEETS =
      style === 'soft' ? 'beam_soft' : style === 'plasma' ? 'beam_plasma' : 'beam';
    const glowKey: keyof typeof TRAIL_SHEETS =
      style === 'soft' ? 'glow_soft' : style === 'plasma' ? 'glow_plasma' : 'glow';
    const beamSheet =
      style === 'soft'
        ? tinted.beam_soft ?? tinted.beam
        : style === 'plasma'
          ? tinted.beam_plasma ?? tinted.beam
          : tinted.beam;
    const glowSheet =
      style === 'soft'
        ? tinted.glow_soft ?? tinted.glow
        : style === 'plasma'
          ? tinted.glow_plasma ?? tinted.glow
          : tinted.glow;

    const drawEntityTrail = (pts: Pos[], phaseOffset: number) => {
      if (pts.length < 2) return;
      const rawPts = pts.map((p) => ({ x: p.nx * width, y: p.ny * height }));
      const strandA = displaced(rawPts, 1, phaseOffset);
      drawRibbonPass(strandA, beamKey, 'beam', beamSheet, coreW);
      if (glowW > 0) drawRibbonPass(strandA, glowKey, 'glow', glowSheet, glowW);
      if (mode === 'helix') {
        const strandB = displaced(rawPts, -1, phaseOffset);
        drawRibbonPass(strandB, beamKey, 'beam', beamSheet, coreW * 0.85);
        if (glowW > 0) drawRibbonPass(strandB, glowKey, 'glow', glowSheet, glowW * 0.85);
      }
    };

    drawEntityTrail(mainPoints, 0);
    for (let i = 0; i < bitStates.length; i += 1) {
      drawEntityTrail(bitStates[i].points, i + 1);
    }

    // Active projectile markers / impact flashes
    const hx = mainHeadPos.nx * width;
    const hy = mainHeadPos.ny * height;
    ctx.globalCompositeOperation = 'source-over';
    const mainEndTick = showSplit ? SPLIT_TICK : SINGLE_FLIGHT;
    if (mainInFlight) {
      ctx.fillStyle = mainTrailed ? '#ffffff' : 'rgba(226, 232, 240, 0.75)';
      ctx.beginPath();
      ctx.arc(hx, hy, mainTrailed ? 3 : 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = mainTrailed ? config.color || '#ffffff' : 'rgba(148, 163, 184, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (tick <= mainEndTick + 10) {
      const p = (tick - mainEndTick) / 10;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - p) * (showSplit ? 0.55 : 0.7)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(hx, hy, 4 + p * (showSplit ? 12 : 16), 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const bit of bitStates) {
      const bx = bit.headPos.nx * width;
      const by = bit.headPos.ny * height;
      if (bit.inFlight) {
        ctx.fillStyle = bitsTrailed ? '#ffffff' : 'rgba(226, 232, 240, 0.75)';
        ctx.beginPath();
        ctx.arc(bx, by, bitsTrailed ? 2.5 : 2.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = bitsTrailed ? config.color || '#ffffff' : 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      } else if (bit.postLandingTick > 0 && bit.postLandingTick <= 10) {
        const p = bit.postLandingTick / 10;
        ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - p) * 0.65})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(bx, by, 3 + p * 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    let statusLabel: string;
    if (!showSplit) {
      statusLabel = !mainTrailed
        ? __t('no trail (needs clusters)')
        : mainInFlight
          ? __t('in flight')
          : __t('fading tail');
    } else if (mainInFlight) {
      statusLabel = mainTrailed ? __t('main round trailed') : __t('main round (no trail)');
    } else if (tick <= flightTicks) {
      if (bitsTrailed && mainTrailed) statusLabel = __t('main + bits trailed');
      else if (bitsTrailed) statusLabel = __t('cluster bits trailed');
      else if (mainTrailed) statusLabel = __t('bits (no trail)');
      else statusLabel = __t('no trail (needs bit role)');
    } else {
      statusLabel = anyTrail ? __t('fading tail') : __t('no trail');
    }

    ctx.fillStyle = 'rgba(226, 232, 240, 0.6)';
    ctx.font = "11px 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = 'left';
    ctx.fillText(statusLabel, 10, height - 10);
  }, [mainPoints, mainHeadPos, mainInFlight, bitStates, tick, showSplit, mainTrailed, bitsTrailed, anyTrail, target, flightTicks, tinted, config.coreWidth, config.glowWidth, config.color, config.style, config.mode, config.noise, showWormRef, frozenWormImg, locale]);

  const shownPts = showSplit
    ? Math.max(mainPoints.length, ...bitStates.map((b) => b.points.length))
    : mainPoints.length;

  return (
    <div className="space-y-2">
      <canvas
        ref={canvasRef}
        aria-label={__t("Live action preview of the ribbon trail using beam and glow sheets")}
        className="h-[220px] w-full rounded-xl border border-stone-300 bg-stone-950 dark:border-stone-700"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPlaying((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-sky-300/80 bg-sky-50/80 px-2.5 py-1 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-700/60 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-900/50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {playing ? <Pause className="h-3 w-3" aria-hidden="true" /> : <Play className="h-3 w-3" aria-hidden="true" />}
            <span>{playing ? __t('Pause') : __t('Play')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReplay((v) => v + 1);
              setPlaying(true);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-amber-300/80 bg-amber-50/80 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>{__t("Replay")}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowWormRef((v) => !v)}
            aria-pressed={showWormRef}
            title={__t("Toggle frozen worm sprite in the corner for 1:1 scale reference.")}
            className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showWormRef
                ? 'border-forge-600 bg-forge-600 text-white'
                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300'
            }`}
          >{__t("Worm")}</button>
        </div>

        <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400 tabular-nums">
          <Rich text="{points}/{max} pts · 50 Hz" vars={{ points: shownPts, max: maxPts }} />
        </span>
      </div>
    </div>
  );
}
