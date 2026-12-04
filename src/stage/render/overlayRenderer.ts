import type { WeaponProject } from '../../types/weapon';
import { GROUND_Y, SHOOTER_POS, WORLD_H, WORLD_W } from '../types';
import type { BeamSimPlan } from '../sim/beamSim';
import type { MeleeSimSnapshot } from '../sim/meleeSim';
import type { TrajPoint } from '../sim/projectileSim';

export function renderCalibrationGrid(
  ctx: CanvasRenderingContext2D,
  gridColor: string,
  camZoom: number,
): void {
  const step = 32;
  ctx.save();
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1 / camZoom;
  ctx.beginPath();
  for (let x = -320; x <= WORLD_W + 420; x += step) {
    ctx.moveTo(x + 0.5, -240);
    ctx.lineTo(x + 0.5, WORLD_H + 300);
  }
  for (let y = -240; y <= WORLD_H + 300; y += step) {
    ctx.moveTo(-320, y + 0.5);
    ctx.lineTo(WORLD_W + 420, y + 0.5);
  }
  ctx.stroke();

  // Ground datum line
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
  ctx.lineWidth = 1.2 / camZoom;
  ctx.beginPath();
  ctx.moveTo(-320, GROUND_Y + 0.5);
  ctx.lineTo(WORLD_W + 420, GROUND_Y + 0.5);
  ctx.stroke();
  ctx.restore();
}

export function renderAimClampArc(
  ctx: CanvasRenderingContext2D,
  project: WeaponProject,
  facing: 1 | -1,
  camZoom: number,
  shooter: { x: number; y: number } = SHOOTER_POS,
): void {
  const clamp = project.hold?.aimClamp;
  if (!clamp?.enabled) return;
  const upRad = (-Math.max(0, Math.min(90, Number(clamp.up) || 0)) * Math.PI) / 180;
  const downRad = (Math.max(0, Math.min(90, Number(clamp.down) || 0)) * Math.PI) / 180;
  ctx.save();
  ctx.translate(shooter.x, shooter.y);
  ctx.scale(facing, 1);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.48)';
  ctx.lineWidth = 1.4 / camZoom;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, 44, upRad, downRad);
  ctx.stroke();
  ctx.restore();
}

export function renderBeamHurtGuide(
  ctx: CanvasRenderingContext2D,
  plan: BeamSimPlan,
  facing: 1 | -1,
  camZoom: number,
): void {
  const { beam, primaryRay } = plan;
  if (beam.hurtMode === 'none') return;
  const nx = -primaryRay.dy * facing;
  const ny = primaryRay.dx * facing;
  const tanHalf = Math.tan((beam.coneAngleDeg * Math.PI) / 180);
  const w0 = beam.hurtMode === 'cone' ? beam.muzzleWidth : beam.width;
  const w1 =
    beam.hurtMode === 'cone'
      ? beam.muzzleWidth + primaryRay.maxDist * tanHalf
      : beam.width;
  const ex = primaryRay.ox + primaryRay.dx * primaryRay.maxDist;
  const ey = primaryRay.oy + primaryRay.dy * primaryRay.maxDist;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(primaryRay.ox + nx * w0, primaryRay.oy + ny * w0);
  ctx.lineTo(ex + nx * w1, ey + ny * w1);
  ctx.lineTo(ex - nx * w1, ey - ny * w1);
  ctx.lineTo(primaryRay.ox - nx * w0, primaryRay.oy - ny * w0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(251, 191, 36, 0.08)';
  ctx.fill();
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
  ctx.lineWidth = 1.2 / camZoom;
  ctx.stroke();
  ctx.restore();
}

export function renderMeleeScanGuide(
  ctx: CanvasRenderingContext2D,
  snap: MeleeSimSnapshot,
  camZoom: number,
): void {
  ctx.save();
  const isHit = snap.activeHit !== null;
  ctx.fillStyle = isHit ? 'rgba(244, 63, 94, 0.22)' : 'rgba(244, 63, 94, 0.09)';
  ctx.strokeStyle = isHit ? 'rgba(251, 113, 133, 0.95)' : 'rgba(244, 63, 94, 0.65)';
  ctx.lineWidth = (isHit ? 2 : 1.3) / camZoom;
  ctx.setLineDash(isHit ? [] : [4, 4]);
  ctx.fillRect(
    snap.scanCenterX - snap.halfW,
    snap.scanCenterY - snap.halfH,
    snap.halfW * 2,
    snap.halfH * 2,
  );
  ctx.strokeRect(
    snap.scanCenterX - snap.halfW,
    snap.scanCenterY - snap.halfH,
    snap.halfW * 2,
    snap.halfH * 2,
  );
  ctx.restore();
}

export function renderProjectileGuide(
  ctx: CanvasRenderingContext2D,
  traj: TrajPoint[],
  impactIdx: number,
  blastRadius: number,
  stampEnabled: boolean,
  camZoom: number,
): void {
  if (traj.length < 2) return;
  const imp = traj[impactIdx] ?? traj[traj.length - 1];
  ctx.save();
  ctx.setLineDash([4, 6]);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
  ctx.lineWidth = 1.4 / camZoom;
  ctx.beginPath();
  ctx.moveTo(traj[0].x, traj[0].y);
  for (let i = 1; i <= impactIdx; i += 1) {
    ctx.lineTo(traj[i].x, traj[i].y);
  }
  ctx.stroke();

  ctx.strokeStyle = stampEnabled
    ? 'rgba(56, 189, 248, 0.62)'
    : 'rgba(251, 191, 36, 0.4)';
  ctx.lineWidth = 1.3 / camZoom;
  ctx.beginPath();
  ctx.arc(imp.x, imp.y, stampEnabled ? 18 : blastRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
