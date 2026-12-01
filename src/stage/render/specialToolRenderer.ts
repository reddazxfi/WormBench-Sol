import type { WeaponProject } from '../../types/weapon';

/**
 * Stylised native previews for the special tool subtypes that have no
 * projectile. WA runs these as hands-on actions, so the stage needs its own
 * punch / swing / drill / parachute / jetpack / utility read instead of
 * falling through to a generic missile arc.
 */
export function renderSpecialToolPreview(
  ctx: CanvasRenderingContext2D,
  project: WeaponProject,
  tick: number,
  aimDeg: number,
  facing: 1 | -1,
  x: number,
  y: number,
): void {
  const subtype = Number(project.specialSubtype ?? 1);
  const t = Math.max(0, tick);
  const rad = (-aimDeg * Math.PI) / 180;
  const dx = Math.cos(rad) * facing;
  const dy = Math.sin(rad);
  ctx.save();
  ctx.imageSmoothingEnabled = false;

  if (subtype === 1) {
    // Fire Punch: a short flame cone, then a hit flash at fist range.
    const reach = 26 + Math.min(1, t / 8) * 22;
    const fx = x + dx * reach;
    const fy = y + dy * reach;
    if (t < 18) {
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createRadialGradient(fx, fy, 2, fx, fy, 20);
      grad.addColorStop(0, 'rgba(255,247,180,0.95)');
      grad.addColorStop(0.45, 'rgba(249,115,22,0.7)');
      grad.addColorStop(1, 'rgba(239,68,68,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(fx, fy, 20, 0, Math.PI * 2);
      ctx.fill();
    }
    if (t >= 6 && t < 22) {
      const p = (t - 6) / 16;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx, fy, 4 + p * 26, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (subtype === 2) {
    // Baseball Bat: a bat line sweeping through the aim arc.
    const sweep = Math.sin(Math.min(1, t / 14) * Math.PI) * 1.4 - 0.7;
    const angle = Math.atan2(dy, dx) + sweep;
    const bx = x + Math.cos(angle) * 38;
    const by = y + Math.sin(angle) * 38;
    ctx.strokeStyle = '#d6a35c';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(angle) * 12, y + Math.sin(angle) * 12);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(angle) * 14, y + Math.sin(angle) * 14);
    ctx.lineTo(bx, by);
    ctx.stroke();
  } else if (subtype === 8) {
    // Pneumatic Drill: a drilling bit under the worm with dust puffs.
    const depth = 10 + Math.min(24, t * 0.8);
    ctx.fillStyle = '#a8a29e';
    ctx.beginPath();
    ctx.moveTo(x - 5, y + 10);
    ctx.lineTo(x + 5, y + 10);
    ctx.lineTo(x, y + 10 + depth);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#57534e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (let i = 0; i < 4; i += 1) {
      const p = ((t + i * 7) % 24) / 24;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.fillStyle = '#d6d3d1';
      ctx.beginPath();
      ctx.arc(x + (i % 2 === 0 ? -1 : 1) * (6 + p * 10), y + 12 + p * 8, 2 + p * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (subtype === 12) {
    // Parachute: canopy above the worm and suspension lines.
    const sway = Math.sin(t * 0.12) * 3;
    ctx.strokeStyle = '#e7e5e4';
    ctx.lineWidth = 1;
    for (const lx of [-13, -5, 5, 13]) {
      ctx.beginPath();
      ctx.moveTo(x + lx + sway, y - 20);
      ctx.lineTo(x + lx * 0.45, y - 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(x + sway, y - 26, 20, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x + sway, y - 26, 20, Math.PI, 0);
    ctx.stroke();
  } else if (subtype === 23) {
    // Jet Pack: lift flame and exhaust sparks.
    const lift = Math.sin(t * 0.16) * 2;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i += 1) {
      const p = ((t + i * 6) % 18) / 18;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.fillStyle = i === 0 ? '#fde047' : i === 1 ? '#fb923c' : '#ef4444';
      ctx.beginPath();
      ctx.ellipse(x - 6 + i * 6, y + 8 + p * 16 + lift, 3.4 - p * 1.5, 7 - p * 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (subtype === 19) {
    // Utility: expanding rings around the worm, tinted by the chosen effect.
    const effect = String(project.recordOverrides?.['utility.effect'] ?? 'low_gravity');
    const color =
      effect === 'fast_walk'
        ? '#38bdf8'
        : effect === 'low_gravity'
          ? '#a78bfa'
          : effect === 'laser_sight'
            ? '#f87171'
            : '#34d399';
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.75;
    for (let i = 0; i < 3; i += 1) {
      const p = ((t + i * 12) % 36) / 36;
      ctx.globalAlpha = Math.max(0, 0.8 - p * 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y - 4, 8 + p * 34, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    // Unknown special: a small aiming spark rather than a fake missile.
    const pulse = 1 + Math.sin(t * 0.2) * 0.3;
    ctx.fillStyle = 'rgba(251,191,36,0.85)';
    ctx.beginPath();
    ctx.arc(x + dx * 22, y + dy * 22, 3 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}