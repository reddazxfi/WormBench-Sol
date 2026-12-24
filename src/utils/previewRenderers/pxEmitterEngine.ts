import type { EmitterConfig } from '../../types/weapon';
import { EMITTER_PRESETS } from '../../data/emitter';
import { emitterReachWidths, emitterTrailWidths } from '../previewSettings';
import { getCachedCanvas, hexOf, parseHexColour, quantizeTintHex, setCachedCanvas, tintedSheet } from '../sheetTint';
import type { PxExplosionSheets } from './pxExplosionRenderer';

interface EmitterBolt {
  ray: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  curve: EmitterConfig['reachCurve'];
  bulge: number;
  speed: number;
  progress: number;
  noise: number;
  noiseValues: number[];
  segments: number;
  coreW: number;
  glowW: number;
  holdLeft: number;
  fadeLeft: number;
  fade: number;
  alpha: number;
  done: boolean;
  degenerate: boolean;
  mx: number;
  my: number;
  ctrlX: number;
  ctrlY: number;
  cx: number;
  cy: number;
  rad: number;
  a0: number;
  da: number;
}

export interface PxEmitterSim {
  t: number;
  clock: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dead: boolean;
  shed: number;
  sparkPhase: number;
  bolts: EmitterBolt[];
  cooldowns: number[];
  trail: { x: number; y: number }[];
  ringNoise: number[];
  ownerFireDeg: number;
  flying: boolean;
}

interface RibbonPoint {
  x: number;
  y: number;
  width: number;
  alpha: number;
  colour: string;
}

function rand01(seed: number, index: number): number {
  let x = (seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x / 0x100000000;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function rainbowRgb(hue: number): { r: number; g: number; b: number } {
  const rad = (((hue % 1) + 1) % 1) * Math.PI * 2;
  return {
    r: 180 + 75 * Math.sin(rad),
    g: 180 + 75 * Math.sin(rad + 2.0943951),
    b: 180 + 75 * Math.sin(rad + 4.1887902),
  };
}

function trailNoise(index: number): number {
  const h = ((index % 257) * 1103515245 + 12345) % 2147483648;
  return h / 1073741824 - 1;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function setupBolt(bolt: EmitterBolt): void {
  const dx = bolt.toX - bolt.fromX;
  const dy = bolt.toY - bolt.fromY;
  const dist = Math.hypot(dx, dy);
  if (dist <= 0.0001) {
    bolt.degenerate = true;
    return;
  }
  const px = -dy / dist;
  const py = dx / dist;
  bolt.mx = (bolt.fromX + bolt.toX) / 2;
  bolt.my = (bolt.fromY + bolt.toY) / 2;
  if (bolt.curve === 'line') return;
  if (bolt.curve === 'bezier') {
    bolt.ctrlX = bolt.mx + px * bolt.bulge;
    bolt.ctrlY = bolt.my + py * bolt.bulge;
    return;
  }
  const chord = dist * 0.5;
  let s = bolt.bulge;
  let ux = px;
  let uy = py;
  if (bolt.curve === 'arc' && s < 0) {
    s = -s;
    ux = -px;
    uy = -py;
  }
  if (Math.abs(s) < 0.001) s = s < 0 ? -0.001 : 0.001;
  const rad = (chord * chord + s * s) / (2 * s);
  bolt.cx = bolt.mx - ux * (rad - s);
  bolt.cy = bolt.my - uy * (rad - s);
  bolt.rad = rad;
  bolt.a0 = Math.atan2(bolt.fromY - bolt.cy, bolt.fromX - bolt.cx);
  const a1 = Math.atan2(bolt.toY - bolt.cy, bolt.toX - bolt.cx);
  bolt.da = wrapAngle(a1 - bolt.a0);
}

function boltPoint(bolt: EmitterBolt, t: number): { x: number; y: number } {
  if (bolt.degenerate) return { x: bolt.fromX, y: bolt.fromY };
  if (bolt.curve === 'line') {
    return {
      x: bolt.fromX + (bolt.toX - bolt.fromX) * t,
      y: bolt.fromY + (bolt.toY - bolt.fromY) * t,
    };
  }
  if (bolt.curve === 'bezier') {
    const u = 1 - t;
    return {
      x: u * u * bolt.fromX + 2 * u * t * bolt.ctrlX + t * t * bolt.toX,
      y: u * u * bolt.fromY + 2 * u * t * bolt.ctrlY + t * t * bolt.toY,
    };
  }
  const a = bolt.a0 + bolt.da * t;
  return { x: bolt.cx + bolt.rad * Math.cos(a), y: bolt.cy + bolt.rad * Math.sin(a) };
}

function cosmetics(cfg: EmitterConfig) {
  const base = (EMITTER_PRESETS[cfg.preset] ?? EMITTER_PRESETS.electric).fx;
  const preset = {
    ...base,
    bolts: {
      ...base.bolts,
      direction: cfg.reachDirection ?? base.bolts.direction,
      spread: cfg.reachSpread ?? base.bolts.spread,
    },
  };
  return {
    preset,
    count: cfg.reach ? Math.max(0, Math.min(8, Math.round(cfg.reachCount))) : 0,
    distance: Math.max(0, cfg.reachDistance),
    speed: Math.max(0.001, Math.min(1, cfg.reachSpeed / 100)),
    bulge: cfg.reachBulge,
    noise: Math.max(0, cfg.reachNoise),
    segments: Math.max(1, Math.min(255, Math.round(cfg.reachSegments))),
    ...emitterReachWidths(cfg),
  };
}

function ringWidths(cfg: EmitterConfig): { coreW: number; glowW: number } {
  let pxCore = cfg.ring.radius / 10;
  if (pxCore < 2.3) pxCore = 2.3;
  const pxGlow = pxCore * 3;
  if (pxCore > 5.5) pxCore = 5.5;
  const core = Math.max(3.2, pxCore);
  return {
    coreW: cfg.ring.coreWidth > 0 ? cfg.ring.coreWidth : core * 2,
    glowW: cfg.ring.glowWidth > 0 ? cfg.ring.glowWidth : pxGlow * 2,
  };
}

function cooldownFor(cos: ReturnType<typeof cosmetics>, seed: number, ray: number): number {
  const [lo, hi] = cos.preset.bolts.cooldown;
  return Math.round(lo + (hi - lo) * rand01(seed, ray));
}

export function createPxEmitterSim(
  cfg: EmitterConfig,
  x: number,
  y: number,
  ownerFireDeg: number,
  seed = 1337,
): PxEmitterSim {
  const cos = cosmetics(cfg);
  const sim: PxEmitterSim = {
    t: 0,
    clock: 0,
    x,
    y,
    vx: 0,
    vy: 0,
    dead: false,
    shed: 0,
    sparkPhase: 0,
    bolts: [],
    cooldowns: [],
    trail: [],
    ringNoise: [],
    ownerFireDeg,
    flying: false,
  };
  for (let i = 1; i <= Math.max(1, cos.count); i += 1) {
    const [lo, hi] = cos.preset.bolts.first;
    sim.cooldowns[i] =
      Math.round(lo + (hi - lo) * rand01(seed, i)) + (i - 1) * cos.preset.bolts.stagger;
  }
  const ringSegments = Math.max(8, Math.round(cfg.ring.segments));
  for (let i = 0; i < ringSegments; i += 1) sim.ringNoise[i] = rand01(seed, i + 500) * 2 - 1;
  return sim;
}

export function stepPxEmitterSim(
  sim: PxEmitterSim,
  cfg: EmitterConfig,
  nextX: number,
  nextY: number,
  vx: number,
  vy: number,
  ownerFireDeg: number,
  flying: boolean,
  alive: boolean,
  seed = 1337,
): void {
  sim.t += 1;
  sim.clock += 1;
  sim.vx = vx;
  sim.vy = vy;
  sim.ownerFireDeg = ownerFireDeg;
  sim.flying = flying;

  if (alive) {
    sim.x = nextX;
    sim.y = nextY;
    sim.dead = false;
  } else {
    sim.dead = true;
    sim.shed += 1;
  }

  if (sim.t % 2 === 0) {
    const ringSegments = Math.max(8, Math.round(cfg.ring.segments));
    sim.ringNoise.length = ringSegments;
    for (let i = 0; i < ringSegments; i += 1) {
      sim.ringNoise[i] = rand01(seed + sim.t, i + 500) * 2 - 1;
    }
  }

  const cos = cosmetics(cfg);
  const spark = cos.preset.spark;
  sim.sparkPhase += spark.rate;
  if (sim.sparkPhase > 1 + spark.pause) sim.sparkPhase = 0;

  for (let i = sim.bolts.length - 1; i >= 0; i -= 1) {
    const bolt = sim.bolts[i];
    if (!bolt.done) {
      bolt.progress = Math.min(1, bolt.progress + bolt.speed);
      if (bolt.progress >= 1) bolt.done = true;
      if ((sim.t + bolt.ray) % 2 === 0) {
        bolt.noiseValues = bolt.noiseValues.map(
          (_, k) => rand01(seed + sim.t, k + bolt.ray * 31) * 2 - 1,
        );
      }
    } else if (bolt.holdLeft > 0) {
      bolt.holdLeft -= 1;
    } else if (bolt.fade > 0 && bolt.fadeLeft > 1) {
      bolt.fadeLeft -= 1;
      bolt.alpha = bolt.fadeLeft / bolt.fade;
    } else {
      sim.bolts.splice(i, 1);
      if (bolt.ray > 0) sim.cooldowns[bolt.ray] = cooldownFor(cos, seed + sim.t, bolt.ray);
    }
  }

  if (!sim.dead) {
    for (let i = 1; i <= cos.count; i += 1) {
      if (sim.bolts.some((b) => b.ray === i)) continue;
      sim.cooldowns[i] = (sim.cooldowns[i] ?? 0) - 1;
      if (sim.cooldowns[i] > 0) continue;
      const from = { x: sim.x, y: sim.y };
      let to: { x: number; y: number };
      const { direction, spread, down } = cos.preset.bolts;
      if (down && direction === 90 && spread === 0) {
        const [lo, hi] = down;
        const depth = Math.round(lo + (hi - lo) * rand01(seed + sim.t, i * 7));
        const side = Math.round(
          (rand01(seed + sim.t, i * 13) * 2 - 1) * (cos.preset.bolts.downSide ?? 0),
        );
        to = { x: from.x + side, y: from.y + depth };
      } else {
        const angle = ((direction + (rand01(seed + sim.t, i * 17) - 0.5) * spread) * Math.PI) / 180;
        const distance = down
          ? down[0] + (down[1] - down[0]) * rand01(seed + sim.t, i * 7)
          : Math.sqrt(rand01(seed + sim.t, i * 17 + 1)) * cos.distance;
        to = { x: from.x + Math.cos(angle) * distance, y: from.y + Math.sin(angle) * distance };
      }
      const bolt: EmitterBolt = {
        ray: i,
        fromX: from.x,
        fromY: from.y,
        toX: to.x,
        toY: to.y,
        curve: cfg.reachCurve,
        bulge: cos.bulge,
        speed: cos.speed,
        progress: 0,
        noise: cos.noise,
        noiseValues: Array.from(
          { length: cos.segments + 1 },
          (_, k) => rand01(seed + sim.t, k + i) * 2 - 1,
        ),
        segments: cos.segments,
        coreW: cos.coreW,
        glowW: cos.glowW,
        holdLeft: cos.preset.bolts.hold ?? 0,
        fadeLeft: cos.preset.bolts.fade ?? 0,
        fade: cos.preset.bolts.fade ?? 0,
        alpha: 1,
        done: false,
        degenerate: false,
        mx: 0,
        my: 0,
        ctrlX: 0,
        ctrlY: 0,
        cx: 0,
        cy: 0,
        rad: 0,
        a0: 0,
        da: 0,
      };
      setupBolt(bolt);
      sim.bolts.push(bolt);
    }
  }

  if (cfg.trail.enabled) {
    const every = Math.max(1, Math.round(cfg.trail.every));
    const max = Math.max(2, Math.round(cfg.trail.max));
    const vanish = 2;
    if (!sim.dead) {
      const moving = Math.abs(sim.vx) >= 0.15 || Math.abs(sim.vy) >= 0.15;
      if (moving && sim.t % every === 0) {
        const last = sim.trail[sim.trail.length - 1];
        const same = last && (last.x - sim.x) ** 2 + (last.y - sim.y) ** 2 <= 0.01;
        if (!same) sim.trail.push({ x: sim.x, y: sim.y });
        while (sim.trail.length > max) sim.trail.shift();
      }
    } else if (sim.shed > 0 && sim.shed % vanish === 0 && sim.trail.length > 0) {
      sim.trail.shift();
    }
  }
}

export interface DrawPxEmitterOptions {
  sim: PxEmitterSim;
  cfg: EmitterConfig;
  sheets: PxExplosionSheets;
  sparks: HTMLImageElement[];
  tintCache: Map<string, HTMLCanvasElement>;
}

/**
 * Exact `fx.emitter` (`px_effects`) world-space renderer ported verbatim from `EmitterPreview.tsx`:
 * renders ribbon trail (`wavy`/`helix`/`electric`/`straight`), 3-pass `glow` (`cell * size * passes`),
 * 10-frame animated `spark`, `Beam/Glow` reach bolts with `dome * t * (1-t) + 0.15`, and 3-pass `ring`
 * (`0.85` dimmed flare + core + unclamped halo).
 */
export function drawPxEmitterState(
  ctx: CanvasRenderingContext2D,
  opts: DrawPxEmitterOptions,
): void {
  const { sim, cfg, sheets, sparks, tintCache } = opts;
  const clock = sim.clock;
  const rainbow = cfg.rainbow;
  const clockColour = (): string => {
    if (!rainbow) return cfg.color;
    const { r, g, b } = rainbowRgb(clock * 0.012);
    return hexOf(r, g, b);
  };
  const partColour = (part: { rainbow: boolean; color?: string }) =>
    rainbow || part.rainbow ? rainbowRgb(clock * 0.012) : parseHexColour(part.color ?? cfg.color);

  const tint = (
    key: string,
    image: HTMLImageElement | null | undefined,
    colour: string,
  ): HTMLCanvasElement | undefined => {
    if (!image || !image.complete || image.naturalWidth === 0) return undefined;
    const id = `${key}:${quantizeTintHex(colour)}`;
    const hit = getCachedCanvas(tintCache, id);
    if (hit) return hit;
    const canvas = setCachedCanvas(tintCache, id, tintedSheet(image, quantizeTintHex(colour)));
    
    
    return canvas;
  };

  const emStyle = cfg.style ?? 'classic';
  const ribbon = (points: RibbonPoint[], sheetKey: 'beam' | 'glow', closed: boolean): void => {
    const resolvedKey =
      emStyle === 'soft'
        ? (`${sheetKey}_soft` as const)
        : emStyle === 'plasma'
          ? (`${sheetKey}_plasma` as const)
          : sheetKey;
     const image = sheets[resolvedKey] ?? sheets[sheetKey];
 if (!image || points.length < 2) return;
 ctx.save();
 ctx.globalCompositeOperation = 'lighter';
 const base = ctx.getTransform();
 const count = closed ? points.length : points.length - 1;
 for (let i = 0; i < count; i += 1) {
 const a = points[i];
 const b = points[(i + 1) % points.length];
 const dx = b.x - a.x;
 const dy = b.y - a.y;
 const length = Math.hypot(dx, dy);
 const alpha = clamp01((a.alpha + b.alpha) / 2);
 const lineWidth = Math.max(0.4, (a.width + b.width) / 2);
 if (length < 0.05 || alpha <= 0.005 || lineWidth <= 0) continue;
 const quad = tint(`emitter-${resolvedKey}`, image, a.colour);
 if (!quad) continue;
 const cos = dx / length;
 const sin = dy / length;
 ctx.setTransform(base);
 ctx.transform(cos, sin, -sin, cos, (a.x + b.x) / 2, (a.y + b.y) / 2);
 ctx.globalAlpha = alpha;
 ctx.drawImage(quad, -(length + 0.6) / 2, -lineWidth / 2, length + 0.6, lineWidth);
 }
 ctx.setTransform(base);
 ctx.restore();
};

  // 1. Emitter's own ribbon trail
  if (cfg.trail.enabled && sim.trail.length >= 2) {
    const n = sim.trail.length;
    const noise = Math.max(0, cfg.trail.noise);
    const tMode = cfg.trail.mode ?? 'electric';
    const { coreW, glowW } = emitterTrailWidths(cfg.trail);
    const buildTrail = (sign: number) =>
      sim.trail.map((point, index) => {
        let x = point.x;
        let y = point.y;
        const f = Math.max(0.1, (index + 1) / (n + 1));
        let disp = 0;
        if (tMode === 'wavy' || tMode === 'helix') {
          const amp = noise > 0 ? noise : 6;
          disp = Math.sin(f * 2.2 * Math.PI * 2 - clock * 0.28) * amp * sign * f;
        } else if (tMode !== 'straight' && noise > 0) {
          disp = trailNoise(index + Math.floor(clock / 2) * 7) * noise;
        }
        if (disp !== 0) {
          const before = sim.trail[index - 1] ?? point;
          const after = sim.trail[index + 1] ?? point;
          const dx = after.x - before.x;
          const dy = after.y - before.y;
          const len = Math.hypot(dx, dy);
          if (len > 0.0001) {
            x -= (dy / len) * disp;
            y += (dx / len) * disp;
          }
        }
        const { r, g, b } = rainbowRgb(clock * 0.012 + f * 0.35);
        const colour = rainbow || cfg.trail.rainbow ? hexOf(r, g, b) : cfg.trail.color;
        return { x, y, width: f * coreW, alpha: f, colour };
      });
    const points = buildTrail(1);
    if (coreW > 0) ribbon(points, 'beam', false);
    if (glowW > 0) {
      ribbon(
        points.map((p) => ({ ...p, width: p.alpha * glowW })),
        'glow',
        false,
      );
    }
    if (tMode === 'helix') {
      const pointsB = buildTrail(-1);
      if (coreW > 0) ribbon(pointsB.map((p) => ({ ...p, width: p.width * 0.85 })), 'beam', false);
      if (glowW > 0) {
        ribbon(
          pointsB.map((p) => ({ ...p, width: p.alpha * glowW * 0.85 })),
          'glow',
          false,
        );
      }
    }
  }

  if (!sim.dead) {
    const colour = clockColour();
    const cos = cosmetics(cfg);

    // 2. Halo or spinning star glow (`glow.passes` additive passes)
    if (cfg.glow) {
      const gShape = cfg.glowShape ?? 'orb';
      const isStarGlow = gShape === 'star' || gShape === 'spin_star';
      const glowImg = isStarGlow ? (sheets.star ?? sheets.orb) : sheets.orb;
      const quad = glowImg ? tint(isStarGlow ? 'em-star-glow' : 'em-blob', glowImg, colour) : undefined;
      const glow = cos.preset.glow;
      if (quad) {
        const size = Math.max(6, glow.cell * glow.size * (isStarGlow ? 1.55 : 1));
        const rot = gShape === 'spin_star' ? clock * (cfg.glowSpin ?? 0.14) : 0;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < glow.passes; i += 1) {
          ctx.save();
          ctx.translate(sim.x, sim.y);
          if (rot !== 0) ctx.rotate(rot);
          ctx.globalAlpha = isStarGlow ? 0.5 : 0.3;
          ctx.drawImage(quad, -size / 2, -size / 2, size, size);
          ctx.restore();
        }
        ctx.restore();
      }
    }

    // 3. 10-frame spark sprite
    if (cfg.spark && sparks.length > 0 && sim.sparkPhase <= 1) {
      const preset = cos.preset.spark;
      const index = Math.min(
        sparks.length - 1,
        Math.max(0, Math.floor(sim.sparkPhase * Math.min(sparks.length, preset.frames))),
      );
      const image = sparks[index];
      const quad = image ? tint(`em-spark-${index}`, image, colour) : undefined;
      if (quad) {
        const size = preset.cell * preset.size;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 1;
        ctx.drawImage(quad, sim.x - size / 2, sim.y - size / 2, size, size);
        ctx.restore();
      }
    }

    // 4. Bolts (each a beam pass and a glow pass, pinched with PX dome)
    for (const bolt of sim.bolts) {
      const build = (width: number): RibbonPoint[] => {
        const points: RibbonPoint[] = [];
        const n = bolt.segments;
        const dome = width * 0.5;
        for (let i = 1; i <= n + 1; i += 1) {
          const t = ((i - 1) / n) * bolt.progress;
          const p = boltPoint(bolt, t);
          const ahead = boltPoint(bolt, t + 0.02);
          const tx = ahead.x - p.x;
          const ty = ahead.y - p.y;
          const len = Math.hypot(tx, ty);
          const jx = len > 0 ? -ty / len : 0;
          const jy = len > 0 ? tx / len : 0;
          const j = (bolt.noiseValues[(i - 1) % Math.max(1, bolt.noiseValues.length)] ?? 0) * bolt.noise;
          const f = clamp01(dome * t * (1 - t) + 0.15);
          points.push({
            x: p.x + jx * j,
            y: p.y + jy * j,
            width: f * width,
            alpha: f * bolt.alpha,
            colour,
          });
        }
        return points;
      };
      if (bolt.coreW > 0) ribbon(build(bolt.coreW), 'beam', false);
      if (bolt.glowW > 0) ribbon(build(bolt.glowW), 'glow', false);
    }

    // 5. Ring (3-pass flare + core + unclamped halo)
    if (cfg.ring.enabled && cfg.ring.radius > 0) {
      const ring = cfg.ring;
      const widths = ringWidths(cfg);
      const segments = Math.max(8, Math.min(255, Math.round(ring.segments)));
      const ex = Math.max(0.05, ring.ellipseX);
      const ey = Math.max(0.05, ring.ellipseY);
      const followFireAngle = cfg.followFireAngle !== false;
      const moving = sim.vx !== 0 || sim.vy !== 0;
      const ownerFireDeg = sim.ownerFireDeg;
      const degrees =
        ring.track && moving
          ? (Math.atan2(sim.vy, sim.vx) * 180) / Math.PI + ring.angle
          : followFireAngle
            ? ownerFireDeg + ring.angle + (ring.track ? 0 : ring.speed * sim.t)
            : ring.angle + ring.speed * sim.t;
      const angle = (degrees * Math.PI) / 180;
      const cosRot = Math.cos(angle);
      const sinRot = Math.sin(angle);
      const ringRgb = partColour(ring);
      const rColour = hexOf(ringRgb.r, ringRgb.g, ringRgb.b);
      const ringIsStar = ring.shape === 'star';
      const ringStarPts = Math.max(3, Math.min(12, Math.round(ring.starPoints ?? 5)));
      const build = (
        radiusScale: number,
        styleWidth: (w: number) => number,
        tintColour: string,
        noiseScale = 1,
      ) => {
        const points: RibbonPoint[] = [];
        for (let i = 0; i <= segments; i += 1) {
          const j =
            (sim.ringNoise[i % Math.max(1, sim.ringNoise.length)] ?? 0) * ring.noise * noiseScale;
          const a = i * ((Math.PI * 2) / segments);
          const starMul = ringIsStar ? 1 + 0.34 * Math.cos(a * ringStarPts) : 1;
          const ux = Math.cos(a) * ex * starMul;
          const uy = Math.sin(a) * ey * starMul;
          const rx = ux * cosRot - uy * sinRot;
          const ry = ux * sinRot + uy * cosRot;
          const r = (Math.max(1, ring.radius) + j) * radiusScale;
          const t = i / segments;
          const f = ring.thin ? clamp01(4 * t * (1 - t) + 0.15) : 1;
          points.push({
            x: sim.x + rx * r,
            y: sim.y + ry * r,
            width: styleWidth(f),
            alpha: f,
            colour: tintColour,
          });
        }
        return points;
      };
      const flare = hexOf(ringRgb.r * 0.72, ringRgb.g * 0.72, ringRgb.b * 0.72);
      if (!ring.thin) {
        ribbon(build(0.85, (f) => f * widths.coreW, flare, 0.5), 'beam', false);
      }
      ribbon(build(1, (f) => f * widths.coreW, rColour, 1), 'beam', false);
      if (widths.glowW > 0 && !ring.thin) {
        ribbon(build(1, (f) => f * widths.glowW, flare, 1), 'glow', false);
      }
    }
  }
}
