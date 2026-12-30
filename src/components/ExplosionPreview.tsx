import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExplosionEffectConfig } from '../types/weapon';
import { assetUrl } from '../utils/assetUrl';
import { getCachedCanvas, quantizeTintHex, setCachedCanvas, tintedSheet } from '../utils/sheetTint';
import { burstFade } from '../utils/previewSettings';
import frozenWormSrc from '../../spec/wicestnd.png';
import { t as __t, Rich, useLocale } from '../i18n';

/**
 * 50 Hz playback of the effects SDK's `px_effects` burst, which is what the
 * engine draws for the electric mine (`DrawExplosion` + `DrawEllipse` in
 * `utils_red/px_effects.c`).
 *
 * The game draws the ring and the squashed lens as `wa.draw.ribbon` passes over
 * the SDK's own sheets, `beam.png` for the sharp core and `beam_glow.png` for
 * the soft halo, both additive, so the art is white-on-black. This preview
 * draws the same sheets the same way: each polygon edge becomes a textured quad
 * stretched along the edge, tinted by the effect colour and composited with
 * `lighter`. The smoke uses the SDK's `cloud.png`.
 */
const TICK_MS = 20; // WA's game frame is 20 ms.

/** The SDK's sheets, copied from `spec/lua_sdk/wf_sdk/sprites/px_effects/`. */
const SHEETS = {
  beam: assetUrl('assets/effects/beam.png'),
  glow: assetUrl('assets/effects/beam_glow.png'),
  beam_soft: assetUrl('assets/effects/beam_soft.png'),
  glow_soft: assetUrl('assets/effects/beam_glow_soft.png'),
  beam_plasma: assetUrl('assets/effects/beam_plasma.png'),
  glow_plasma: assetUrl('assets/effects/beam_glow_plasma.png'),
  orb: assetUrl('assets/effects/glow.png'),
  star: assetUrl('assets/effects/star.png'),
  cloud: assetUrl('assets/effects/cloud.png'),
};

function rainbowHex(frame: number): string {
  const rad = ((frame * 0.045) % 1) * Math.PI * 2;
  const ch = (offset: number) =>
    Math.max(0, Math.min(255, Math.round(180 + 75 * Math.sin(rad + offset))))
      .toString(16)
      .padStart(2, '0');
  return `#${ch(0)}${ch(2.0943951)}${ch(4.1887902)}`;
}

/** Park-Miller hashes are stable across redraws, so the ring does not boil. */
function rand01(seed: number, epoch: number, index: number): number {
  let x = (seed ^ Math.imul(epoch + 1, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x / 0x100000000;
}

function randRange(seed: number, epoch: number, index: number, a: number, b: number): number {
  return a + (b - a) * rand01(seed, epoch, index);
}

/** `seg_count` from px_effects.lua: <10 multiplies the radius, else a count. */
function segCount(value: number, radius: number, mul: number): number {
  let n: number;
  if (!value || value <= 0) n = Math.floor(radius * mul);
  else if (value < 10) n = Math.floor(radius * value);
  else n = Math.floor(value);
  return Math.min(255, Math.max(8, n));
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function rgba(r: number, g: number, b: number, alpha: number): string {
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

interface SmokeParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  r: number;
  g: number;
  b: number;
}

/** `make_smoke_parts`: two kinds, seven of each, drag 0.10. */
function smokeParticles(
  seed: number,
  r: number,
  g: number,
  b: number,
  count = 7,
  kinds = 2,
): SmokeParticle[] {
  const parts: SmokeParticle[] = [];
  let index = 0;
  for (let kind = 1; kind <= kinds; kind += 1) {
    for (let i = 0; i < count; i += 1) {
      const spread = 2.0;
      const up: [number, number] = [4.5, 7.0];
      const life: [number, number] = [27, 52];
      const first = kind === 1;
      parts.push({
        x: randRange(seed, 0, index, -4, 4),
        y: randRange(seed, 0, index + 900, -4, 4),
        vx: first
          ? randRange(seed, 0, index + 1800, -spread, spread)
          : randRange(seed, 0, index + 1800, -1.5, 1.5),
        vy: first
          ? -randRange(seed, 0, index + 2700, up[0], up[1])
          : randRange(seed, 0, index + 2700, -2.3, 2.3),
        size: (first ? 32 : 28) + Math.round(randRange(seed, 0, index + 3600, -6, 6)),
        life: Math.round(randRange(seed, 0, index + 4500, life[0], life[1])),
        r: Math.floor(r * (first ? 0.91 : 1)),
        g: Math.floor(g * (first ? 0.92 : 1)),
        b: Math.floor(b * (first ? 0.92 : 1)),
      });
      index += 1;
    }
  }
  return parts;
}

function parseHex(color: string): { r: number; g: number; b: number } {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return { r: 255, g: 255, b: 255 };
  const value = parseInt(match[1], 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

interface ExplosionPreviewProps {
  config: ExplosionEffectConfig;
  /** The weapon bursts into clusters, so the preview can show the split. */
  hasClusters?: boolean;
  /** Beam impact: one burst at the impact point, never a cluster split. */
  isBeam?: boolean;
}

export function ExplosionPreview({
  config,
  hasClusters = false,
  isBeam = false,
}: ExplosionPreviewProps) {
  const locale = useLocale();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [frame, setFrame] = useState(0);
  const [replay, setReplay] = useState(0);
  // 1:1 by default: the game draws the ring in pixels, so the preview shows
  // the same size it will have in game. `Fit` is for radii larger than the canvas.
  const [zoom, setZoom] = useState<'fit' | '1x'>('1x');
  const [showWormRef, setShowWormRef] = useState(true);
  const [sheets, setSheets] = useState<Record<string, HTMLImageElement>>({});
  const [frozenWormImg, setFrozenWormImg] = useState<HTMLImageElement | null>(null);
  const configKey = JSON.stringify(config);
  const target = isBeam ? 'main' : (config.target ?? 'all');
  const showSplit = !isBeam && hasClusters;
  const live = Math.max(1, Math.round(config.live));
  // Cluster bits fan out for 22 frames, then each bit plays the full burst.
  const activeSpan = showSplit ? 22 + live : live;
  const total = activeSpan + 14;

  // The SDK's own art, loaded once.
  useEffect(() => {
    let cancelled = false;
    const loaded: Record<string, HTMLImageElement> = {};
    let pending = Object.keys(SHEETS).length;
    for (const [key, url] of Object.entries(SHEETS)) {
      const image = new Image();
      image.onload = () => {
        loaded[key] = image;
        pending -= 1;
        if (pending === 0 && !cancelled) setSheets({ ...loaded });
      };
      image.onerror = () => {
        pending -= 1;
        if (pending === 0 && !cancelled) setSheets({ ...loaded });
      };
      image.src = url;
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

  // A settings change starts a fresh burst; the loop restarts itself when the
  // envelope and its smoke have finished.
  useEffect(() => {
    setFrame(0);
  }, [configKey, replay, hasClusters, isBeam]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setFrame((current) => (current >= total ? 0 : current + 1));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [playing, total]);

  const tinted = useMemo(() => {
    const cache: Record<string, HTMLCanvasElement> = {};
    for (const [key, image] of Object.entries(sheets)) {
      cache[key] = tintedSheet(image, quantizeTintHex(config.color));
    }
    return cache;
  }, [sheets, config.color]);
  const dynamicTintCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  useEffect(() => {
    dynamicTintCacheRef.current = new Map();
  }, [sheets]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.clientWidth || 520;
    const height = canvas.clientHeight || 240;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const bg = ctx.createRadialGradient(width / 2, height / 2, 8, width / 2, height / 2, width / 2);
    bg.addColorStop(0, '#1b2230');
    bg.addColorStop(1, '#0a0d12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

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

    const radius = Math.max(1, config.radius);
    const grow = Math.max(0, config.grow);
    const ellipseX = Math.max(0.05, config.ellipseX);
    const ellipseY = Math.max(0.05, config.ellipseY);
    // The game draws in pixels. `fit` sizes the canvas to the *initial* ring so
    // the burst starts at a readable size and then grows and clips exactly as it
    // does in game; `1x` is one canvas pixel per game pixel.
    const fitExtent = radius * Math.max(1, ellipseX, ellipseY);
    const scale =
      zoom === '1x'
        ? 1
        : Math.min((width / 2 - 14) / fitExtent, (height / 2 - 14) / fitExtent);
    const cx = width / 2;
    const cy = height / 2;
    const seed = 1337 + replay * 7919;
    const fade = burstFade(config);
    const duration = Math.max(1, Math.round(config.duration));
    const rbMode = config.rebuffer ? (config.rebufferMode ?? 'px') : 'none';
    const rebufferAt = Math.max(2, Math.round(config.rebufferAt ?? 16));
    const getTinted = (key: keyof typeof SHEETS, hex: string): HTMLCanvasElement | undefined => {
      if (hex === config.color) return tinted[key];
      const raw = sheets[key];
      if (!raw) return tinted[key];
      const norm = quantizeTintHex(hex);
      const cacheKey = `${key}|${norm}`;
      const cache = dynamicTintCacheRef.current;
      let hit = getCachedCanvas(cache, cacheKey);
      if (!hit) {
        hit = setCachedCanvas(cache, cacheKey, tintedSheet(raw, norm));
      }
      return hit;
    };

    /** One ribbon pass: a textured quad per polygon edge, additive. */
    const ribbon = (
      points: { x: number; y: number }[],
      sheet: HTMLCanvasElement | undefined,
      lineWidth: number,
      alpha: number,
    ) => {
      if (!sheet || lineWidth <= 0 || alpha <= 0) return;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, alpha);
      for (let i = 0; i < points.length - 1; i += 1) {
        const a = points[i];
        const next = points[i + 1];
        const dx = next.x - a.x;
        const dy = next.y - a.y;
        const length = Math.hypot(dx, dy);
        if (length < 0.01) continue;
        ctx.save();
        ctx.translate((a.x + next.x) / 2, (a.y + next.y) / 2);
        ctx.rotate(Math.atan2(dy, dx));
        // No overlap: the sheets are uniform along their length, so adjacent
        // quads tile seamlessly, and an overlap would double the additive
        // brightness into a bright bar at every joint.
        ctx.drawImage(sheet, -length / 2, -lineWidth / 2, length, lineWidth);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };

    // Frozen worm scale reference (`spec/wicestnd.png`, 60x60 cell, visible worm
    // occupies x=21..38, y=19..43) anchored in the bottom-right corner at the
    // same pixel scale as the ring so users can judge blast size at a glance.
    if (showWormRef && frozenWormImg && frozenWormImg.complete && frozenWormImg.naturalWidth > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.imageSmoothingEnabled = false;
      const dx = Math.round(width - 12 - 39 * scale);
      const dy = Math.round(height - 16 - 44 * scale);
      ctx.drawImage(
        frozenWormImg,
        0,
        0,
        frozenWormImg.naturalWidth,
        frozenWormImg.naturalHeight,
        dx,
        dy,
        frozenWormImg.naturalWidth * scale,
        frozenWormImg.naturalHeight * scale,
      );
      ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.font = "10px 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = 'right';
      ctx.fillText(__t('worm ref'), width - 10, height - 5);
      ctx.restore();
    }

    /** The split pop: a quick grey ring where a part bursts without the effect. */
    const drawSplitPopAt = (px: number, py: number, popFrame: number) => {
      if (popFrame < 0 || popFrame > 10) return;
      const p = popFrame / 10;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `rgba(203, 213, 225, ${(1 - p) * 0.55})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, (5 + p * 14) * Math.max(0.5, scale), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    };

    /** Draws one complete burst (smoke, ring, lens, centre glow) at (bx, by). */
    const drawBurstAt = (bx: number, by: number, burstFrame: number, burstSeed: number) => {
      if (burstFrame < 0) return;
      const age = Math.min(burstFrame, live + 1);
      const rebuffered = rbMode !== 'none' && age >= rebufferAt;
      const noise = rebuffered ? Math.max(1.8, config.noise * 1.6) : config.noise;
      const activeHex = config.rainbow ? rainbowHex(age) : config.color;
      const color = parseHex(activeHex);
      let timer = age * fade;
      let flashBoost = 0;
      if (rebuffered) {
        if (rbMode === 'pulse') {
          timer = (age - rebufferAt) * Math.max(0.1, Math.abs(fade) || 0.65);
          flashBoost = Math.max(0, 0.45 - (age - rebufferAt) * 0.1);
        } else if (rbMode === 'flash') {
          timer = age * fade;
          flashBoost = Math.max(0, 0.65 - (age - rebufferAt) * 0.1);
        } else {
          timer = rebufferAt * fade + (age - rebufferAt) * -0.85;
        }
      }
      const progress = clamp01(timer / duration);
      const env = 1 - progress;
      const envDraw = clamp01(env + flashBoost);

      // Smoke lives under the ring, as the SDK draws it first, and outlives `live` until `particle.life`.
      if (config.smoke) {
        const particles = smokeParticles(burstSeed, color.r, color.g, color.b);
        const drag = 0.1;
        const cloud = getTinted('cloud', activeHex);
        for (const particle of particles) {
          if (age >= particle.life) continue;
          const travel = (1 - Math.pow(1 - drag, age)) / drag;
          const px = bx + (particle.x + particle.vx * travel) * scale;
          const py = by + (particle.y + particle.vy * travel) * scale;
          const alpha = 1 - age / particle.life;
          const size = Math.max(2, particle.size * scale);
          if (cloud) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = alpha;
            ctx.drawImage(cloud, px - size / 2, py - size / 2, size, size);
            ctx.globalAlpha = 1;
          } else {
            const gradient = ctx.createRadialGradient(px, py, 1, px, py, size / 2);
            gradient.addColorStop(0, rgba(particle.r, particle.g, particle.b, alpha * 0.5));
            gradient.addColorStop(1, rgba(particle.r, particle.g, particle.b, 0));
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.arc(px, py, size / 2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      if (burstFrame <= live && env > 0) {
        const currentRadius = radius * (1 + grow * progress);
        const shape = config.shape ?? 'ring';
        const isStar = shape === 'star' || shape === 'spin_star';
        const starPts = Math.max(3, Math.min(12, Math.round(config.starPoints ?? 5)));
        const spin = config.spin ?? 0.16;
        const rot = shape === 'spin_star' ? age * spin : 0;
        let segments = segCount(config.segments, radius, rebuffered ? 1.3 : 1.2);
        if (isStar && segments < starPts * 4) segments = Math.min(255, starPts * 4);
        const epoch = rebuffered ? rebufferAt + Math.floor((age - rebufferAt) / 3) : Math.floor(age / 3);
        const noiseValues: number[] = [];
        for (let i = 0; i < segments; i += 1) {
          noiseValues.push(randRange(burstSeed, epoch, i, -1, 1));
        }

        const ring = (lens: boolean): { x: number; y: number }[] => {
          const points: { x: number; y: number }[] = [];
          const rRot = lens ? -rot : rot;
          for (let i = 0; i <= segments; i += 1) {
            const angle = (i / segments) * Math.PI * 2;
            const jitter = (noiseValues[i % segments] ?? 0) * currentRadius * 0.08 * noise;
            const starMul = isStar ? 1 + 0.38 * Math.cos(angle * starPts) : 1;
            const rx = lens
              ? isStar
                ? currentRadius * 0.68 * starMul + jitter
                : currentRadius * ellipseX + jitter
              : currentRadius * starMul + jitter;
            const ry = lens
              ? isStar
                ? currentRadius * 0.68 * starMul + jitter
                : currentRadius * ellipseY + jitter
              : currentRadius * starMul + jitter;
            const aa = angle + rRot;
            points.push({ x: bx + Math.cos(aa) * rx * scale, y: by + Math.sin(aa) * ry * scale });
          }
          return points;
        };

        const style = config.style ?? 'classic';
        if (shape !== 'none') {
          const beamSheet =
            style === 'soft'
              ? getTinted('beam_soft', activeHex) ?? getTinted('beam', activeHex)
              : style === 'plasma'
                ? getTinted('beam_plasma', activeHex) ?? getTinted('beam', activeHex)
                : getTinted('beam', activeHex);
          const glowSheet =
            style === 'soft'
              ? getTinted('glow_soft', activeHex) ?? getTinted('glow', activeHex)
              : style === 'plasma'
                ? getTinted('glow_plasma', activeHex) ?? getTinted('glow', activeHex)
                : getTinted('glow', activeHex);

          const thickness = Math.max(0.5, config.thickness);
          const core = config.core && config.core > 0 ? config.core : 0;
          const half = core > 0 ? Math.max(core * env, 1.25) : Math.max(0.9 * thickness * env, 1.8);
          const lensHalf = core > 0 ? Math.max(core * env, 1.25) : Math.max(thickness * env, 1.4);
          const ringPoints = ring(false);
          const lensPoints = ring(true);
          ribbon(ringPoints, beamSheet, 2 * half * scale, envDraw);
          ribbon(ringPoints, glowSheet, 2 * thickness * env * scale, envDraw);
          ribbon(lensPoints, beamSheet, 2 * lensHalf * scale, envDraw);
          ribbon(lensPoints, glowSheet, 2 * thickness * env * scale, envDraw);
        }

        const glowCfg = config.centerGlow
          ? config.centerGlow
          : isStar
            ? {
                shape: shape as 'star' | 'spin_star',
                scale: 2.1,
                expand: 1.0,
                spin,
                inner: true,
              }
            : undefined;
        if (glowCfg && glowCfg.shape !== 'none') {
          const glowKey = glowCfg.shape === 'orb' ? 'orb' : 'star';
          const rawGlow = sheets[glowKey];
          const glowColor =
            !config.rainbow && glowCfg.color && glowCfg.color.trim() ? glowCfg.color.trim() : activeHex;
          const tintedGlow = getTinted(glowKey, glowColor);
          if (tintedGlow && rawGlow) {
            const glowScale = Math.max(0.1, glowCfg.scale ?? 2.1);
            const glowExpand = Math.max(0, glowCfg.expand ?? 1.0);
            const glowRadius = radius * (1 + grow * progress * glowExpand);
            const glowSz = glowRadius * glowScale * scale;
            const glowSpin = glowCfg.spin ?? spin;
            const glowRot = glowCfg.shape === 'spin_star' ? age * glowSpin : 0;

            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.translate(bx, by);
            ctx.rotate(glowRot);
            ctx.globalAlpha = Math.min(1, envDraw * 0.9);
            ctx.drawImage(tintedGlow, -glowSz / 2, -glowSz / 2, glowSz, glowSz);
            ctx.restore();

            if (glowCfg.inner ?? true) {
              ctx.save();
              ctx.globalCompositeOperation = 'lighter';
              ctx.translate(bx, by);
              ctx.rotate(-glowRot * 1.3);
              ctx.globalAlpha = Math.min(1, envDraw * 0.8);
              const innerSz = glowSz * 0.5;
              ctx.drawImage(rawGlow, -innerSz / 2, -innerSz / 2, innerSz, innerSz);
              ctx.restore();
            }
          }
        }
      }
    };

    if (!showSplit) {
      drawBurstAt(cx, cy, frame, seed);
    } else {
      // `target === 'bit'` leaves the round untouched (just the split pop) and
      // bursts only the fragments; `main` is the other way round; `all` does both.
      if (target !== 'bit') {
        drawBurstAt(cx, cy, frame, seed);
      } else {
        drawSplitPopAt(cx, cy, frame);
      }
      const bitSpecs = [
        { dx: -Math.min(130, width * 0.25), dy: Math.min(54, height * 0.23), arcH: 34, landFrame: 14 },
        { dx: Math.min(125, width * 0.24), dy: Math.min(48, height * 0.21), arcH: 42, landFrame: 18 },
        { dx: Math.min(28, width * 0.06), dy: -Math.min(52, height * 0.22), arcH: 26, landFrame: 22 },
        { dx: -Math.min(86, width * 0.17), dy: -Math.min(42, height * 0.18), arcH: 30, landFrame: 20 },
      ];
      for (let i = 0; i < bitSpecs.length; i += 1) {
        const spec = bitSpecs[i];
        const bx = Math.max(38, Math.min(width - 38, cx + spec.dx));
        const by = Math.max(38, Math.min(height - 34, cy + spec.dy));
        if (frame < spec.landFrame) {
          const u = frame / spec.landFrame;
          const px = cx + (bx - cx) * u;
          const py = cy + (by - cy) * u - Math.sin(u * Math.PI) * spec.arcH;
          ctx.save();
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = target !== 'main' ? '#ffffff' : 'rgba(226, 232, 240, 0.75)';
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = target !== 'main' ? config.color || '#ffffff' : 'rgba(148, 163, 184, 0.7)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
          ctx.restore();
        } else if (target !== 'main') {
          drawBurstAt(bx, by, frame - spec.landFrame, seed + (i + 1) * 101);
        } else {
          drawSplitPopAt(bx, by, frame - spec.landFrame);
        }
      }
    }

    // Centre mark and a scale readout keep the proportions honest.
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy);
    ctx.lineTo(cx + 5, cy);
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx, cy + 5);
    ctx.stroke();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.font = "11px 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(`${Math.round(currentRadiusForLabel(config, frame))}px`, 10, height - 10);
    if (zoom === 'fit') {
      ctx.fillText(`${scale.toFixed(2)}×`, 10, height - 24);
    }
    if (showSplit) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.6)';
      ctx.fillText(
        target === 'bit'
          ? __t('cluster bits only')
          : target === 'main'
            ? __t('main round only')
            : __t('main + cluster bits'),
        10,
        18,
      );
    }
  }, [frame, configKey, replay, live, config, total, tinted, zoom, showWormRef, frozenWormImg, hasClusters, isBeam, target, showSplit, locale]);

  return (
    <div className="space-y-2">
      <canvas
        ref={canvasRef}
        aria-label={__t("Preview of the effects SDK explosion burst")}
        className="w-full h-[240px] rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-950"
        style={{ imageRendering: 'auto' }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying((value) => !value)}
            className="px-2.5 py-1 text-[11px] font-semibold rounded bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700"
          >
            {playing ? __t('Pause') : __t('Play')}
          </button>
          <button
            type="button"
            onClick={() => {
              setReplay((value) => value + 1);
              setPlaying(true);
            }}
            className="px-2.5 py-1 text-[11px] font-semibold rounded bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700"
          >{__t("Replay")}</button>
          <button
            type="button"
            onClick={() => setZoom((value) => (value === 'fit' ? '1x' : 'fit'))}
            aria-pressed={zoom === '1x'}
            title={__t("Fit sizes the canvas to the starting ring; 1× is one canvas pixel per game pixel.")}
            className={`px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
              zoom === '1x'
                ? 'bg-forge-600 text-white border-forge-600'
                : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700'
            }`}
          >
            {zoom === 'fit' ? __t('Fit') : '1×'}
          </button>
          <button
            type="button"
            onClick={() => setShowWormRef((value) => !value)}
            aria-pressed={showWormRef}
            title={__t("Toggle frozen worm sprite in the corner for 1:1 explosion scale reference.")}
            className={`px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
              showWormRef
                ? 'bg-forge-600 text-white border-forge-600'
                : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700'
            }`}
          >{__t("Worm")}</button>
          <span className="text-[10px] font-mono text-stone-400">
            <Rich text="{frame} / {live} frames · 50 Hz" vars={{ frame: String(Math.min(frame, live)).padStart(2, '0'), live }} />
          </span>
        </div>
        <p className="text-[10px] text-stone-400">
          {__t("Draws the SDK's own `beam`/`beam_glow` sheets additively, as the game does.")}
        </p>
      </div>
    </div>
  );
}

function currentRadiusForLabel(config: ExplosionEffectConfig, frame: number): number {
  const duration = Math.max(1, Math.round(config.duration));
  const progress = clamp01((Math.min(frame, config.live) * burstFade(config)) / duration);
  return Math.max(1, config.radius) * (1 + Math.max(0, config.grow) * progress);
}
