import type { ExplosionEffectConfig } from '../../types/weapon';
import { assetUrl } from '../assetUrl';
import { burstFade } from '../previewSettings';
import { getCachedCanvas, normalizeTintHex, quantizeTintHex, setCachedCanvas, tintedSheet } from '../sheetTint';

/** The SDK's sheets, copied from `spec/lua_sdk/wf_sdk/sprites/px_effects/`. */
export const PX_EXPLOSION_SHEETS = {
  beam: assetUrl('assets/effects/beam.png'),
  glow: assetUrl('assets/effects/beam_glow.png'),
  beam_soft: assetUrl('assets/effects/beam_soft.png'),
  glow_soft: assetUrl('assets/effects/beam_glow_soft.png'),
  beam_plasma: assetUrl('assets/effects/beam_plasma.png'),
  glow_plasma: assetUrl('assets/effects/beam_glow_plasma.png'),
  orb: assetUrl('assets/effects/glow.png'),
  star: assetUrl('assets/effects/star.png'),
  cloud: assetUrl('assets/effects/cloud.png'),
} as const;

export type PxExplosionSheetKey = keyof typeof PX_EXPLOSION_SHEETS;
export type PxExplosionSheets = Partial<Record<PxExplosionSheetKey, HTMLImageElement | null | undefined>>;

export function pxRainbowHex(frame: number): string {
  // 48 hue buckets per rotation
 const bucket = Math.round(frame * 0.045 * 48) / 48;
 const rad = (((bucket % 1) + 1) % 1) * Math.PI * 2;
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

export interface DrawPxExplosionOptions {
  cx: number;
  cy: number;
  scale?: number;
  frame: number;
  seed?: number;
  config: ExplosionEffectConfig;
  sheets: PxExplosionSheets;
  tintCache: Map<string, HTMLCanvasElement>;
}

/**
 * Exact 50 Hz `px_effects` burst renderer shared between `ExplosionPreview`
 * and `UnifiedStageCanvas` (four zero-overlap additive ribbon passes, inner
 * elliptical/star lens, rebuffer timing modes, center orb/star glow, and
 * 14-particle additive cloud smoke).
 */
export function drawPxExplosionBurst(
  ctx: CanvasRenderingContext2D,
  opts: DrawPxExplosionOptions,
): void {
  const { cx, cy, scale = 1, frame, seed = 1337, config, sheets, tintCache } = opts;
  const live = Math.max(1, Math.round(config.live));
  const total = live + 14;
  if (frame < 0 || frame > total) return;

  const radius = Math.max(1, config.radius);
  const grow = Math.max(0, config.grow);
  const ellipseX = Math.max(0.05, config.ellipseX);
  const ellipseY = Math.max(0.05, config.ellipseY);
  const age = Math.min(frame, live + 1);
  const fade = burstFade(config);
  const duration = Math.max(1, Math.round(config.duration));
  const rbMode = config.rebuffer ? (config.rebufferMode ?? 'px') : 'none';
  const rebufferAt = Math.max(2, Math.round(config.rebufferAt ?? 16));
  const rebuffered = rbMode !== 'none' && age >= rebufferAt;
  const noise = rebuffered ? Math.max(1.8, config.noise * 1.6) : config.noise;
  const activeHex = config.rainbow ? pxRainbowHex(age) : normalizeTintHex(config.color || '#ffffff');
  const color = parseHex(activeHex);

  const getTinted = (key: PxExplosionSheetKey, hex = activeHex): HTMLCanvasElement | undefined => {
    const raw = sheets[key];
    if (!raw || !raw.complete || raw.naturalWidth === 0) return undefined;
    const norm = quantizeTintHex(hex);
    const cacheKey = `${raw.src}|${norm}`;
    let hit = getCachedCanvas(tintCache, cacheKey);
    if (!hit) {
      hit = setCachedCanvas(tintCache, cacheKey, tintedSheet(raw, norm));
      
      
    }
    return hit;
  };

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

  const ribbon = (
    points: { x: number; y: number }[],
    sheet: HTMLCanvasElement | undefined,
    lineWidth: number,
    alpha: number,
  ) => {
    if (!sheet || lineWidth <= 0 || alpha <= 0) return;
    ctx.save();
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
    ctx.restore();
  };

  // Smoke lives under the ring, as the SDK draws it first, and outlives `live` until `particle.life`.
  if (config.smoke) {
    const particles = smokeParticles(seed, color.r, color.g, color.b);
    const drag = 0.1;
    const cloud = getTinted('cloud');
    ctx.save();
    for (const particle of particles) {
      if (age >= particle.life) continue;
      const travel = (1 - Math.pow(1 - drag, age)) / drag;
      const px = cx + (particle.x + particle.vx * travel) * scale;
      const py = cy + (particle.y + particle.vy * travel) * scale;
      const alpha = 1 - age / particle.life;
      const size = Math.max(2, particle.size * scale);
      if (cloud) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;
        ctx.drawImage(cloud, px - size / 2, py - size / 2, size, size);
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
    ctx.restore();
  }

  if (frame <= live && env > 0) {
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
      noiseValues.push(randRange(seed, epoch, i, -1, 1));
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
        points.push({ x: cx + Math.cos(aa) * rx * scale, y: cy + Math.sin(aa) * ry * scale });
      }
      return points;
    };

    const style = config.style ?? 'classic';
    if (shape !== 'none') {
      const beamSheet =
        style === 'soft'
          ? getTinted('beam_soft') ?? getTinted('beam')
          : style === 'plasma'
            ? getTinted('beam_plasma') ?? getTinted('beam')
            : getTinted('beam');
      const glowSheet =
        style === 'soft'
          ? getTinted('glow_soft') ?? getTinted('glow')
          : style === 'plasma'
            ? getTinted('glow_plasma') ?? getTinted('glow')
            : getTinted('glow');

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
      const glowKey: PxExplosionSheetKey = glowCfg.shape === 'orb' ? 'orb' : 'star';
      const rawGlow = sheets[glowKey];
      const glowColor =
        !config.rainbow && glowCfg.color && glowCfg.color.trim() ? glowCfg.color.trim() : activeHex;
      const tintedGlow = getTinted(glowKey, glowColor);
      if (tintedGlow && rawGlow && rawGlow.complete && rawGlow.naturalWidth > 0) {
        const glowScale = Math.max(0.1, glowCfg.scale ?? 2.1);
        const glowExpand = Math.max(0, glowCfg.expand ?? 1.0);
        const glowRadius = radius * (1 + grow * progress * glowExpand);
        const glowSz = glowRadius * glowScale * scale;
        const glowSpin = glowCfg.spin ?? spin;
        const glowRot = glowCfg.shape === 'spin_star' ? age * glowSpin : 0;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(cx, cy);
        ctx.rotate(glowRot);
        ctx.globalAlpha = Math.min(1, envDraw * 0.9);
        ctx.drawImage(tintedGlow, -glowSz / 2, -glowSz / 2, glowSz, glowSz);
        ctx.restore();

        if (glowCfg.inner ?? true) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.translate(cx, cy);
          ctx.rotate(-glowRot * 1.3);
          ctx.globalAlpha = Math.min(1, envDraw * 0.8);
          const innerSz = glowSz * 0.5;
          ctx.drawImage(rawGlow, -innerSz / 2, -innerSz / 2, innerSz, innerSz);
          ctx.restore();
        }
      }
    }
  }
}
