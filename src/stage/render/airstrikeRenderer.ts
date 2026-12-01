import type { AirstrikeConfig, ExplosionEffectConfig } from '../../types/weapon';
import { DEFAULT_EXPLOSION_EFFECT } from '../../data/explosionPresets';
import {
  drawPxExplosionBurst,
  type PxExplosionSheets,
} from '../../utils/previewRenderers/pxExplosionRenderer';
import { resolvePreviewSpriteStrip } from '../../utils/sheetFrames';
import type { UnifiedAirstrikePlan } from '../sim/airstrikeSim';

function drawPlaneSilhouette(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: 1 | -1,
  bankDeg: number,
  scale: number,
  stockSprite: string,
  gunAngleRad: number,
  alpha: number,
  isStrafe: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.rotate(((bankDeg * dir) * Math.PI) / 180);
  if (dir < 0) ctx.scale(-1, 1);
  const s = Math.max(0.45, Math.min(2.2, scale));
  ctx.scale(s, s);

  const hullColor =
    stockSprite === 'airjetb'
      ? '#38bdf8'
      : stockSprite === 'airjeto'
        ? '#fb923c'
        : stockSprite === 'postbox'
          ? '#ef4444'
          : stockSprite === 'shptruck' || stockSprite === 'cpttruck'
            ? '#eab308'
            : '#cbd5e1';

  if (stockSprite === 'postbox' || stockSprite === 'shptruck' || stockSprite === 'cpttruck') {
    ctx.fillStyle = hullColor;
    ctx.strokeStyle = '#0c0a09';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-17, -9, 34, 17, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(5, -6, 8, 6);
  } else {
    ctx.fillStyle = hullColor;
    ctx.strokeStyle = '#0c0a09';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(21, 1);
    ctx.lineTo(7, -5);
    ctx.lineTo(-10, -5);
    ctx.lineTo(-18, -12);
    ctx.lineTo(-21, -12);
    ctx.lineTo(-17, -2);
    ctx.lineTo(-20, 4);
    ctx.lineTo(13, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.ellipse(6, -2.5, 5, 2.3, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(251,146,60,0.85)';
    ctx.beginPath();
    ctx.moveTo(-19, 0);
    ctx.lineTo(-27, -2.5);
    ctx.lineTo(-24, 1);
    ctx.lineTo(-27, 3.5);
    ctx.closePath();
    ctx.fill();
  }

  if (isStrafe) {
    ctx.save();
    ctx.translate(4, 6);
    ctx.rotate(gunAngleRad * dir);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(0, -1.5, 9, 3);
    ctx.restore();
  }
  ctx.restore();
}

export function renderUnifiedAirstrike(
  ctx: CanvasRenderingContext2D,
  plan: UnifiedAirstrikePlan,
  air: AirstrikeConfig,
  opts: {
    shotTick: number;
    planeImg: HTMLImageElement | null;
    cursorX: number;
    cursorY: number;
    showGuides: boolean;
    pxSheets?: PxExplosionSheets;
    tintCache?: Map<string, HTMLCanvasElement>;
  },
): void {
  const { sim } = plan;
  const { shotTick, planeImg, cursorX, cursorY, showGuides, pxSheets, tintCache } = opts;

  if (showGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(cursorX, cursorY, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(cursorX - 22, cursorY);
    ctx.lineTo(cursorX + 22, cursorY);
    ctx.moveTo(cursorX, cursorY - 22);
    ctx.lineTo(cursorX, cursorY + 22);
    ctx.stroke();

    if (sim.configuredCount > 0 && sim.hasPlane) {
      const wx0 = sim.dropWindowStartX;
      const wx1 = sim.dropWindowEndX;
      const bandW = Math.max(4, wx1 - wx0);
      ctx.fillStyle = 'rgba(244,63,94,0.06)';
      ctx.fillRect(wx0, sim.skyY - 12, bandW, sim.groundY - sim.skyY + 12);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.beginPath();
      ctx.moveTo(wx0, sim.skyY - 12);
      ctx.lineTo(wx0, sim.skyY + 12);
      ctx.moveTo(wx1, sim.skyY - 12);
      ctx.lineTo(wx1, sim.skyY + 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (shotTick < 0) return;

  const frameIdx = Math.min(sim.frames.length - 1, Math.max(0, shotTick));
  const f = sim.frames[frameIdx];

  // Direct payload click pulse ring (`entry.mode === 'payload'`)
  if (!sim.hasPlane && f) {
    const pulse = Math.min(1, shotTick / 18);
    ctx.save();
    ctx.strokeStyle = `rgba(249,115,22,${(1 - pulse) * 0.85})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(f.x, f.y, 6 + pulse * 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(249,115,22,0.85)';
    ctx.beginPath();
    ctx.arc(f.x, f.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Strafe laser/bullet tracers + custom strafe trail color
  for (const s of sim.demoProjectiles) {
    if (!s.isStrafe) continue;
    const age = shotTick - s.spawnFrame;
    if (age < 0 || age > 12) continue;
    const trailHex = air.strafe.trailEnabled ? air.strafe.trailColor || '#fde047' : '#fde047';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.max(0, 1 - age / 12);
    ctx.strokeStyle = trailHex;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(s.x0, s.y0);
    ctx.lineTo(s.tx, s.ty);
    ctx.stroke();
    ctx.restore();
  }

  // Strafe aim line during slow/release
  if (
    f &&
    f.hasPlane &&
    air.release.mode === 'strafe' &&
    (f.phase === 'slow' || f.phase === 'release')
  ) {
    ctx.save();
    ctx.strokeStyle = 'rgba(250,204,21,0.35)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(f.x, f.y + 4);
    ctx.lineTo(cursorX, cursorY);
    ctx.stroke();
    ctx.restore();
  }

  // Active aircraft (`fadeAlpha` is 0..255 in `AirstrikeSimResult`)
  if (f && f.hasPlane && f.fadeAlpha > 2) {
    const alpha = Math.max(0, Math.min(1, f.fadeAlpha / 255));
    if (planeImg && planeImg.complete && planeImg.naturalWidth > 0) {
      const strip = resolvePreviewSpriteStrip(
        planeImg.naturalWidth,
        planeImg.naturalHeight,
        air.plane?.frames,
        { columns: 1 },
      );
      const framesCount = Math.max(1, strip.frames);
      const fps = air.plane?.fps ?? 12;
      const rawIdx = fps > 0 ? Math.floor((f.tick * fps) / 50) : 0;
      const idx =
        air.plane?.play === 'once'
          ? Math.min(framesCount - 1, rawIdx)
          : air.plane?.play === 'pingpong' && framesCount >= 3
            ? (() => {
                const span = 2 * framesCount - 2;
                const m = rawIdx % span;
                return m >= framesCount ? span - m : m;
              })()
            : rawIdx % framesCount;

      const sc = Math.max(0.4, Math.min(2, air.plane?.scale ?? 1));
      const drawW = strip.cellW * sc;
      const drawH = strip.cellH * sc;
      const sx = strip.orientation === 'horizontal' ? idx * strip.cellW : 0;
      const sy = strip.orientation === 'vertical' ? idx * strip.cellH : 0;

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.globalAlpha = alpha;
      ctx.rotate(((f.bankDeg * sim.dir) * Math.PI) / 180);
      const faceFlip = air.plane?.facingFlip ? sim.dir > 0 : sim.dir < 0;
      if (faceFlip) ctx.scale(-1, 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        planeImg,
        sx,
        sy,
        strip.cellW,
        strip.cellH,
        -drawW / 2,
        -drawH / 2,
        drawW,
        drawH,
      );
      ctx.restore();
    } else {
      drawPlaneSilhouette(
        ctx,
        f.x,
        f.y,
        sim.dir,
        f.bankDeg,
        air.plane?.scale ?? 1,
        air.plane?.stockSprite ?? 'airstrike',
        f.gunAngleRad,
        alpha,
        air.release.mode === 'strafe',
      );
    }
  }

  // Terrain crash explosion (full `px_effects` burst when configured on the plane)
  if (sim.crashPoint && shotTick >= sim.crashPoint.tick) {
    const age = shotTick - sim.crashPoint.tick;
    const boomFx = air.plane?.boomFxBurst;
    const crashExpCfg: ExplosionEffectConfig = {
      ...DEFAULT_EXPLOSION_EFFECT,
      enabled: true,
      mode: 'effect',
      preset: 'custom',
      style: 'classic',
      color: boomFx?.color || '#ff7a2f',
      radius: boomFx?.radius || air.plane.boomRadius || 48,
      smoke: boomFx?.smoke ?? true,
    };
    if (
      boomFx?.enabled &&
      pxSheets &&
      tintCache &&
      age <= crashExpCfg.live + 14
    ) {
      drawPxExplosionBurst(ctx, {
        cx: sim.crashPoint.x,
        cy: sim.crashPoint.y,
        scale: 1,
        frame: age,
        seed: 7919,
        config: crashExpCfg,
        sheets: pxSheets,
        tintCache,
      });
    } else if (age < 32) {
      const t = age / 32;
      const maxR =
        air.plane.boomMode === 'custom'
          ? Math.max(18, Math.min(72, air.plane.boomRadius || 42))
          : Math.max(18, Math.min(60, (air.plane.boomDamage / 100) * 36));
      const r = 6 + t * maxR;
      const burstHex =
        air.plane.boomFxBurst?.enabled
          ? air.plane.boomFxBurst.color || '#ff7a2f'
          : '#f97316';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.fillStyle = burstHex;
      ctx.beginPath();
      ctx.arc(sim.crashPoint.x, sim.crashPoint.y, r * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.5 * (1 - t * 0.6);
      ctx.beginPath();
      ctx.arc(sim.crashPoint.x, sim.crashPoint.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}
