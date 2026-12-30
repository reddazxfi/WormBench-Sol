import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, FileCode2 } from 'lucide-react';
import type { FlightRoleArt, MissileAnimType, PackArtAsset, WeaponProject } from '../../types/weapon';
import type { FlightRoleMode } from '../../stage/sim/projectileSim';
import type { CarriedPreviewInfo } from '../../utils/carriedPreview';
import {
  DEFAULT_DIG_ROLE_ART,
  DEFAULT_ROAM_ROLE_ART,
  DEFAULT_ROAM_TILT,
  DEFAULT_ROLE_ART,
  bitActionOf,
} from '../../data/spriteBuilder';
import { takeoverMissileActive } from '../../data/airstrike';
import { recordField } from '../../utils/recordField';
import { stockSpritePreviewFor } from '../../utils/stockSpritePreview';
import { digSpriteIdAt, digSpriteIds, effectiveDigConfig } from '../../utils/digSpriteSequence';
import { resolvePreviewSpriteStrip } from '../../utils/sheetFrames';
import { resolveWeaponMode } from '../../utils/weaponMode';
import { assetUrl } from '../../utils/assetUrl';
import {
  drawFlightSprite,
  drawNativeStrip,
  drawPackArtProjectile,
  evaluateFlightSpritePose,
  type FlightTrajectorySample,
} from '../../stage/render/flightSpriteRenderer';
import normalIconSrc from '../../../spec/normal.png';
import homingIconSrc from '../../../spec/hmissil1.png';
import clustersIconSrc from '../../../spec/clusters.png';
import homingClustletsIconSrc from '../../../spec/homing_clustlets.png';
import roamIconSrc from '../../../spec/sspsheep1.png';
import digIconSrc from '../../../spec/dig.png';
import { t as __t, tc as __tc, useLocale } from '../../i18n';

interface WorkbenchRolePreviewStripProps {
  project: WeaponProject;
  previewRole: FlightRoleMode;
  onSelectRole: (role: FlightRoleMode) => void;
  carriedPreview?: CarriedPreviewInfo | null;
  onOpenCarriedNotice?: () => void;
}

type RoleId = Exclude<FlightRoleMode, 'auto'>;

interface RoleSpec {
  id: RoleId;
  label: string;
  icon: string;
  badge: string;
  title: string;
  kind: 'spb' | 'native' | 'super-native' | 'dig-native' | 'roam-native';
  roleCfg?: Pick<
    FlightRoleArt,
    'anim' | 'frames' | 'fps' | 'pingpong' | 'animSpeed' | 'spinRate' | 'scale' | 'mirror'
  >;
  isDig?: boolean;
  isRoamCycle?: boolean;
  url?: string;
  altUrl?: string;
  altFrames?: number;
  frames?: number;
  fps?: number;
  packAsset?: PackArtAsset;
  columns?: number;
  recordAnim?: number;
  digIds?: number[];
  digConfig?: ReturnType<typeof effectiveDigConfig>;
}

const CANVAS_SIZE = 48;
const DEFAULT_FALLBACK_URL = assetUrl('assets/defaults/default_hand_grenade.png');

function spbAnimLabel(anim: MissileAnimType | undefined, fallback: 'Spin' | 'Roam' | 'Track' = 'Spin'): string {
  switch (anim) {
    case 'track':
      return __tc('role.badge', 'Track');
    case 'rotation':
      return __tc('role.badge', 'Spin');
    case 'slow':
      return __tc('role.badge', 'Slow');
    case 'medium':
      return __tc('role.badge', 'Med');
    case 'fast':
      return __tc('role.badge', 'Fast');
    case 'roam':
      return __tc('role.badge', 'Roam');
    case 'none':
      return __tc('role.badge', 'Still');
    default:
      if (fallback === 'Roam') return __tc('role.badge', 'Roam');
      if (fallback === 'Track') return __tc('role.badge', 'Track');
      return __tc('role.badge', 'Spin');
  }
}

function spbBadge(anim: MissileAnimType | undefined, fallback: 'Spin' | 'Roam' | 'Track' = 'Spin'): string {
  return `SPB · ${spbAnimLabel(anim, fallback)}`;
}

function nativeAnimBadge(animNum: number): string {
  const mode = Math.round(animNum);
  if (mode === 2) return __tc('role.badge', 'Track');
  if (mode === 4) return __tc('role.badge', 'Upright');
  return __tc('role.badge', 'Spin');
}

const TRACK_SYNTH_TRAJ: FlightTrajectorySample[] = Array.from({ length: 181 }, () => ({
  vx: 4,
  vy: -4,
  grounded: false,
}));

const SPIN_SYNTH_TRAJ: FlightTrajectorySample[] = Array.from({ length: 181 }, () => ({
  vx: 4,
  vy: 0,
  grounded: false,
}));

const ROAM_SYNTH_TRAJ: FlightTrajectorySample[] = Array.from({ length: 41 }, (_, i) => {
  const phase = i % 40;
  if (phase >= 16 && phase <= 31) {
    return { vx: 3.5, vy: -5.2 + (phase - 16) * 0.65, grounded: true };
  }
  return { vx: 3.5, vy: 0, grounded: true };
});

const ROAM_HOP_OFFSETS: number[] = Array.from({ length: 40 }, (_, phase) =>
  phase >= 16 && phase <= 31 ? -Math.sin(((phase - 16) / 15) * Math.PI) * 5 : 0,
);

function getSyntheticTraj(
  mode: 'track' | 'spin' | 'roam',
  tick: number,
): { traj: FlightTrajectorySample[]; hopOffsetY: number } {
  if (mode === 'track') return { traj: TRACK_SYNTH_TRAJ, hopOffsetY: 0 };
  if (mode === 'roam') {
    return { traj: ROAM_SYNTH_TRAJ, hopOffsetY: ROAM_HOP_OFFSETS[tick % 40] ?? 0 };
  }
  return { traj: SPIN_SYNTH_TRAJ, hopOffsetY: 0 };
}

function buildRoleSpecs(project: WeaponProject): RoleSpec[] {
  const specs: RoleSpec[] = [];
  const msCfg = project.missileSprite;
  const isAirstrike = project.fireType === 'cursor' && !project.teleport;
  const spbMainOn = isAirstrike ? takeoverMissileActive(project) : !!msCfg?.enabled;
  const behaviorArt = project.behaviorArt ?? {};
  const bitFlight = project.bitFlight ?? DEFAULT_ROLE_ART;

  const isAirstrikeMinePayload =
    isAirstrike &&
    (project.airstrike?.enabled
      ? project.airstrike.payload.kind === 'mine'
      : Number(recordField(project, 'strike.munition', -1)) === 0);
  const mainRecordSprite =
    project.fireType === 'arrow' && project.recordOverrides?.['missile.sprite'] === undefined
      ? 'arrow'
      : isAirstrikeMinePayload
        ? 'mine'
        : recordField(project, 'missile.sprite', project.body.sprite);
  const mainStock = stockSpritePreviewFor(mainRecordSprite);
  const mainPack = project.packArt?.strike_sprite;
  const mainRecordAnim = Number(recordField(project, 'missile.animation', 0));

  // 1. Main
  if (spbMainOn && msCfg) {
    specs.push({
      id: 'primary',
      label: 'Main',
      icon: normalIconSrc,
      badge: spbBadge(msCfg.anim),
      title: 'Primary projectile (Sprite Builder)',
      kind: 'spb',
      roleCfg: msCfg,
      isRoamCycle: msCfg.anim === 'roam',
      url: msCfg.sheetPreview || DEFAULT_FALLBACK_URL,
    });
  } else {
    const url = mainPack?.previewUrl || mainStock?.url || DEFAULT_FALLBACK_URL;
    specs.push({
      id: 'primary',
      label: 'Main',
      icon: normalIconSrc,
      badge: mainPack || mainStock ? nativeAnimBadge(mainRecordAnim) : __tc('role.badge', 'Default'),
      title: 'Primary projectile (Native sprite)',
      kind: 'native',
      url,
      frames: mainPack?.frames ?? mainStock?.frames ?? 1,
      fps: mainPack?.fps ?? mainStock?.fps ?? 15,
      packAsset: mainPack,
      columns: isAirstrike && mainPack ? 8 : 1,
      recordAnim: mainRecordAnim,
    });
  }

  // 2. Primary Homing
  if (!isAirstrike && project.action === 'homing') {
    const homingRole =
      behaviorArt.homing ??
      (spbMainOn ? { ...DEFAULT_ROLE_ART, mode: 'inherit' as const } : DEFAULT_ROLE_ART);
    if (spbMainOn && msCfg && homingRole.mode === 'builder') {
      specs.push({
        id: 'homing',
        label: 'Home',
        icon: homingIconSrc,
        badge: spbBadge(homingRole.anim),
        title: 'Homing guidance (Sprite Builder)',
        kind: 'spb',
        roleCfg: homingRole,
        isRoamCycle: homingRole.anim === 'roam',
        url: homingRole.sheetPreview || DEFAULT_FALLBACK_URL,
      });
    } else if (spbMainOn && msCfg && homingRole.mode === 'inherit') {
      specs.push({
        id: 'homing',
        label: 'Home',
        icon: homingIconSrc,
        badge: spbBadge(msCfg.anim),
        title: 'Homing guidance (Inherits Main SPB)',
        kind: 'spb',
        roleCfg: msCfg,
        isRoamCycle: msCfg.anim === 'roam',
        url: msCfg.sheetPreview || DEFAULT_FALLBACK_URL,
      });
    } else {
      const hStock = stockSpritePreviewFor(recordField(project, 'missile.homing.sprite', ''));
      const hAnim = Number(recordField(project, 'missile.homing.animation', mainRecordAnim));
      const fallbackUrl = mainPack?.previewUrl || mainStock?.url || DEFAULT_FALLBACK_URL;
      specs.push({
        id: 'homing',
        label: 'Home',
        icon: homingIconSrc,
        badge: hStock ? nativeAnimBadge(hAnim) : __tc('role.badge', 'Native'),
        title: 'Homing guidance (Native sprite)',
        kind: 'native',
        url: hStock?.url || fallbackUrl,
        frames: hStock?.frames ?? (mainPack?.frames ?? mainStock?.frames ?? 1),
        fps: hStock?.fps ?? (mainPack?.fps ?? mainStock?.fps ?? 15),
        packAsset: !hStock ? mainPack : undefined,
        recordAnim: hAnim,
      });
    }
  }

  // 3. Cluster Bits
  const clustersOn = project.burst === 'clusters';
  let bitSpbOwner: { cfg: RoleSpec['roleCfg']; url: string } | null = null;
  if (clustersOn) {
    if (spbMainOn && msCfg && bitFlight.mode === 'builder') {
      const bitUrl = bitFlight.sheetPreview || DEFAULT_FALLBACK_URL;
      bitSpbOwner = { cfg: bitFlight, url: bitUrl };
      specs.push({
        id: 'clusters',
        label: 'Bits',
        icon: clustersIconSrc,
        badge: spbBadge(bitFlight.anim),
        title: 'Cluster bits (Sprite Builder)',
        kind: 'spb',
        roleCfg: bitFlight,
        isRoamCycle: bitFlight.anim === 'roam',
        url: bitUrl,
      });
    } else if (spbMainOn && msCfg && bitFlight.mode === 'inherit') {
      const mainUrl = msCfg.sheetPreview || DEFAULT_FALLBACK_URL;
      bitSpbOwner = { cfg: msCfg, url: mainUrl };
      specs.push({
        id: 'clusters',
        label: 'Bits',
        icon: clustersIconSrc,
        badge: spbBadge(msCfg.anim),
        title: 'Cluster bits (Inherits Main SPB)',
        kind: 'spb',
        roleCfg: msCfg,
        isRoamCycle: msCfg.anim === 'roam',
        url: mainUrl,
      });
    } else {
      const cPack = project.packArt?.cluster_sprite;
      const cStock = stockSpritePreviewFor(
        recordField(project, 'clusters.bit.sprite', project.body.clustlet.sprite),
      );
      const cAnim = Number(
        recordField(project, 'clusters.bit.animation', project.body.clustlet.animation ?? 0),
      );
      specs.push({
        id: 'clusters',
        label: 'Bits',
        icon: clustersIconSrc,
        badge: cPack || cStock ? nativeAnimBadge(cAnim) : __tc('role.badge', 'Default'),
        title: 'Cluster bits (Native sprite)',
        kind: 'native',
        url: cPack?.previewUrl || cStock?.url || DEFAULT_FALLBACK_URL,
        frames: cPack?.frames ?? cStock?.frames ?? 1,
        fps: cPack?.fps ?? cStock?.fps ?? 15,
        packAsset: cPack,
        recordAnim: cAnim,
      });
    }
  }

  // 4. Homing Cluster Bits
  const bitAction = bitActionOf(project);
  if (clustersOn && bitAction === 'homing') {
    const homingBitRole =
      behaviorArt.homing_bit ??
      (spbMainOn && bitSpbOwner ? { ...DEFAULT_ROLE_ART, mode: 'inherit' as const } : DEFAULT_ROLE_ART);
    if (spbMainOn && msCfg && homingBitRole.mode === 'builder') {
      specs.push({
        id: 'homing_bit',
        label: 'HomeBit',
        icon: homingClustletsIconSrc,
        badge: spbBadge(homingBitRole.anim),
        title: 'Homing cluster bits (Sprite Builder)',
        kind: 'spb',
        roleCfg: homingBitRole,
        isRoamCycle: homingBitRole.anim === 'roam',
        url: homingBitRole.sheetPreview || DEFAULT_FALLBACK_URL,
      });
    } else if (spbMainOn && msCfg && homingBitRole.mode === 'inherit' && bitSpbOwner) {
      specs.push({
        id: 'homing_bit',
        label: 'HomeBit',
        icon: homingClustletsIconSrc,
        badge: spbBadge(bitSpbOwner.cfg?.anim ?? 'rotation'),
        title: 'Homing cluster bits (Inherits Bits SPB)',
        kind: 'spb',
        roleCfg: bitSpbOwner.cfg,
        isRoamCycle: bitSpbOwner.cfg?.anim === 'roam',
        url: bitSpbOwner.url,
      });
    } else {
      const hbPack = project.packArt?.cluster_homing_sprite;
      const hbStock = stockSpritePreviewFor(
        recordField(project, 'clusters.bit.homing.sprite', project.body.clustlet.homing_sprite ?? 0),
      );
      const hbAnim = Number(
        recordField(
          project,
          'clusters.bit.homing.animation',
          project.body.clustlet.homing_animation ?? project.body.clustlet.animation ?? 0,
        ),
      );
      specs.push({
        id: 'homing_bit',
        label: 'HomeBit',
        icon: homingClustletsIconSrc,
        badge: hbPack || hbStock ? nativeAnimBadge(hbAnim) : __tc('role.badge', 'Native'),
        title: 'Homing cluster bits (Native sprite)',
        kind: 'native',
        url: hbPack?.previewUrl || hbStock?.url || DEFAULT_FALLBACK_URL,
        frames: hbPack?.frames ?? hbStock?.frames ?? 1,
        fps: hbPack?.fps ?? hbStock?.fps ?? 15,
        packAsset: hbPack,
        recordAnim: hbAnim,
      });
    }
  }

  // 5. Roam / Super Sheep
  if (!isAirstrike && project.action === 'roam') {
    const roamRole = behaviorArt.roam ?? { ...DEFAULT_ROAM_ROLE_ART, mode: 'inherit' as const };
    const hasNativeTakeoff =
      !project.roamConfig?.grounded &&
      (Number(project.roamConfig?.flight_1 || 0) > 0 ||
        Number(project.roamConfig?.flight_2 || 0) > 0 ||
        !!project.roamSheets?.flight1?.preview ||
        !!project.roamSheets?.flight2?.preview);
    const hasFlightTakeoff =
      !project.roamConfig?.grounded &&
      (hasNativeTakeoff || roamRole.mode === 'builder');

    if (hasFlightTakeoff) {
      if (spbMainOn && msCfg && roamRole.mode === 'builder') {
        specs.push({
          id: 'roam',
          label: 'Super',
          icon: roamIconSrc,
          badge: spbBadge(roamRole.anim, 'Roam'),
          title: 'Super Sheep flight (Sprite Builder)',
          kind: 'spb',
          roleCfg: roamRole,
          isRoamCycle: roamRole.anim === 'roam',
          url: roamRole.sheetPreview || DEFAULT_FALLBACK_URL,
        });
      } else if (spbMainOn && msCfg && roamRole.mode === 'inherit') {
        specs.push({
          id: 'roam',
          label: 'Super',
          icon: roamIconSrc,
          badge: spbBadge(msCfg.anim),
          title: 'Super Sheep flight (Inherits Main SPB)',
          kind: 'spb',
          roleCfg: msCfg,
          isRoamCycle: msCfg.anim === 'roam',
          url: msCfg.sheetPreview || DEFAULT_FALLBACK_URL,
        });
      } else {
        const up1 = project.roamSheets?.flight1;
        const up2 = project.roamSheets?.flight2;
        const st1 = stockSpritePreviewFor(project.roamConfig?.flight_1);
        const st2 = stockSpritePreviewFor(project.roamConfig?.flight_2);
        const primaryUrl = up1?.preview || up2?.preview || st1?.url || st2?.url || DEFAULT_FALLBACK_URL;
        const altUrl = up1?.preview && up2?.preview ? up2.preview : (!up1 && !up2 && st1?.url && st2?.url && st1.url !== st2.url ? st2.url : undefined);
        specs.push({
          id: 'roam',
          label: 'Super',
          icon: roamIconSrc,
          badge: __tc('role.badge', 'Super'),
          title: 'Super Sheep flight (cycles directional sheet)',
          kind: 'super-native',
          url: primaryUrl,
          altUrl,
          frames: up1?.frames ?? up2?.frames ?? st1?.frames ?? st2?.frames ?? 32,
          altFrames: up2?.frames ?? st2?.frames,
          fps: up1?.fps ?? up2?.fps ?? st1?.fps ?? st2?.fps ?? 24,
        });
      }
    } else if (spbMainOn && msCfg) {
      specs.push({
        id: 'roam',
        label: 'Roam',
        icon: roamIconSrc,
        badge: spbBadge(msCfg.anim, 'Roam'),
        title: 'Grounded roam walk and jump (Sprite Builder)',
        kind: 'spb',
        roleCfg: msCfg,
        isRoamCycle: true,
        url: msCfg.sheetPreview || DEFAULT_FALLBACK_URL,
      });
    } else {
      specs.push({
        id: 'roam',
        label: 'Roam',
        icon: roamIconSrc,
        badge: __tc('role.badge', 'Walk/Hop'),
        title: 'Grounded roam walk and jump (Native sprite)',
        kind: 'roam-native',
        url: mainPack?.previewUrl || mainStock?.url || DEFAULT_FALLBACK_URL,
        frames: mainPack?.frames ?? mainStock?.frames ?? 1,
        fps: mainPack?.fps ?? mainStock?.fps ?? 15,
        packAsset: mainPack,
        recordAnim: mainRecordAnim,
      });
    }
  }

  // 6. Dig
  const hasDig =
    (!isAirstrike && project.action === 'dig') || (clustersOn && bitAction === 'dig');
  if (hasDig) {
    const digRole = behaviorArt.dig ?? DEFAULT_DIG_ROLE_ART;
    const digUsesBitSheet =
      project.action !== 'dig' && clustersOn && bitAction === 'dig';
    const owner = digUsesBitSheet && bitSpbOwner ? bitSpbOwner : msCfg ? { cfg: msCfg, url: msCfg.sheetPreview || DEFAULT_FALLBACK_URL } : null;
    if (spbMainOn && owner && digRole.mode !== 'native') {
      const ownerFrames = owner.cfg?.frames ?? 1;
      specs.push({
        id: 'dig',
        label: 'Dig',
        icon: digIconSrc,
        badge: spbBadge(digRole.anim, 'Track'),
        title: 'Digging state (Sprite Builder)',
        kind: 'spb',
        roleCfg: {
          ...digRole,
          frames: digRole.frames > 1 ? digRole.frames : ownerFrames,
        },
        isDig: true,
        isRoamCycle: digRole.anim === 'roam',
        url: owner.url,
      });
    } else {
      const digConfig = effectiveDigConfig(project);
      const digIds = digSpriteIds(digConfig);
      const firstDigMeta = digIds.length > 0 ? stockSpritePreviewFor(digIds[0]) : undefined;
      specs.push({
        id: 'dig',
        label: 'Dig',
        icon: digIconSrc,
        badge: digIds.length > 0 ? __tc('role.badge', 'Native') : __tc('role.badge', 'Default'),
        title: 'Digging state (Native sprites)',
        kind: 'dig-native',
        url: firstDigMeta?.url || mainPack?.previewUrl || mainStock?.url || DEFAULT_FALLBACK_URL,
        digIds,
        digConfig,
      });
    }
  }

  return specs;
}

function drawRoleSpec(
  canvas: HTMLCanvasElement,
  spec: RoleSpec,
  project: WeaponProject,
  tick: number,
  imgCache: Map<string, HTMLImageElement>,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  ctx.imageSmoothingEnabled = false;

  const msCfg = project.missileSprite;
  const cx = CANVAS_SIZE / 2;
  const cy = CANVAS_SIZE / 2;

  if (spec.kind === 'spb' && spec.roleCfg) {
    const img = spec.url ? imgCache.get(spec.url) : undefined;
    if (img && img.complete && img.naturalWidth > 0) {
      const animMode = spec.roleCfg.anim || 'rotation';
      const trajKind =
        spec.isRoamCycle || animMode === 'roam'
          ? 'roam'
          : animMode === 'track'
            ? 'track'
            : 'spin';
      const synthTick = trajKind === 'roam' ? (tick % 40) : (tick % 180);
      const { traj, hopOffsetY } = getSyntheticTraj(trajKind, synthTick);
      const pose = evaluateFlightSpritePose(
        traj,
        synthTick,
        spec.roleCfg,
        {
          size: msCfg?.size ?? 1,
          angle: msCfg?.angle ?? 0,
          offsetX: 0,
          offsetY: 0,
          roamTilt: msCfg?.roamTilt ?? DEFAULT_ROAM_TILT,
        },
        !!spec.isDig,
      );
      const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, pose.frames, {
        columns: 1,
      });
      const maxDim = Math.max(12, Math.max(strip.cellW, strip.cellH) * pose.scaleMult);
      const fit = Math.min(1, (CANVAS_SIZE - 8) / maxDim);
      drawFlightSprite(
        ctx,
        img,
        { ...pose, scaleMult: pose.scaleMult * fit },
        cx,
        cy + hopOffsetY,
      );
    }
  } else if (spec.kind === 'super-native') {
    const useAlt = spec.altUrl && Math.floor(tick / 4) % 2 === 1;
    const chosenUrl = useAlt ? spec.altUrl : spec.url;
    const img = chosenUrl ? imgCache.get(chosenUrl) : undefined;
    if (img && img.complete && img.naturalWidth > 0) {
      const frames = useAlt ? (spec.altFrames ?? spec.frames ?? 32) : (spec.frames ?? 32);
      const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, frames, {
        columns: spec.columns ?? 1,
      });
      const maxDim = Math.max(12, Math.max(strip.cellW, strip.cellH));
      const fit = Math.min(1, (CANVAS_SIZE - 8) / maxDim);
      drawNativeStrip(ctx, img, {
        x: cx,
        y: cy,
        tick,
        frames: strip.frames,
        fps: spec.fps ?? 24,
        animate: true,
        scale: fit,
      });
    }
  } else if (spec.kind === 'dig-native') {
    const digTick = tick % 28;
    const digId = spec.digConfig ? digSpriteIdAt(spec.digConfig, digTick) : undefined;
    const digMeta = digId !== undefined ? stockSpritePreviewFor(digId) : undefined;
    const chosenUrl = digMeta?.url || spec.url;
    const img = chosenUrl ? imgCache.get(chosenUrl) : undefined;
    if (img && img.complete && img.naturalWidth > 0) {
      const frames = digMeta?.frames ?? 1;
      const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, frames, {
        columns: spec.columns ?? 1,
      });
      const maxDim = Math.max(12, Math.max(strip.cellW, strip.cellH));
      const fit = Math.min(1, (CANVAS_SIZE - 8) / maxDim);
      const synth = getSyntheticTraj('spin', digTick);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(fit, fit);
      drawPackArtProjectile(ctx, img, {
        x: 0,
        y: 0,
        vx: 4,
        vy: 0,
        tick: digTick,
        traj: synth.traj,
        frames,
        fps: digMeta?.fps ?? 15,
        recordAnimation: 4,
        animate: frames > 1,
        columns: 1,
      });
      ctx.restore();
    }
  } else {
    const img = spec.url ? imgCache.get(spec.url) : undefined;
    if (img && img.complete && img.naturalWidth > 0) {
      const isRoam = spec.kind === 'roam-native';
      const recAnim = spec.recordAnim ?? 0;
      const synthMode = isRoam ? 'roam' : recAnim === 2 ? 'track' : 'spin';
      const synthTick = synthMode === 'roam' ? (tick % 40) : (tick % 180);
      const { traj, hopOffsetY } = getSyntheticTraj(synthMode, synthTick);
      const frames = spec.frames ?? 1;
      const strip = resolvePreviewSpriteStrip(img.naturalWidth, img.naturalHeight, frames, {
        columns: spec.columns ?? 1,
      });
      const maxDim = Math.max(12, Math.max(strip.cellW, strip.cellH));
      const fit = Math.min(1, (CANVAS_SIZE - 8) / maxDim);

      ctx.save();
      ctx.translate(cx, cy + hopOffsetY);
      ctx.scale(fit, fit);
      if (isRoam && frames >= 8) {
        drawNativeStrip(ctx, img, {
          x: 0,
          y: 0,
          vx: 3.5,
          vy: 0,
          tick: synthTick,
          frames,
          fps: spec.fps ?? 15,
          directional: true,
        });
      } else {
        drawPackArtProjectile(ctx, img, {
          x: 0,
          y: 0,
          vx: synthMode === 'track' ? 4 : 3.5,
          vy: synthMode === 'track' ? -4 : 0,
          tick: synthTick,
          traj,
          asset: spec.packAsset,
          frames,
          fps: spec.fps ?? 15,
          recordAnimation: recAnim,
          columns: spec.columns ?? 1,
        });
      }
      ctx.restore();
    }
  }
}

export const WorkbenchRolePreviewStrip: React.FC<WorkbenchRolePreviewStripProps> = React.memo(({
  project,
  previewRole,
  onSelectRole,
  carriedPreview,
  onOpenCarriedNotice,
}) => {
  const locale = useLocale();
  const [collapsed, setCollapsed] = useState(false);
  const tickRef = useRef(0);
  const dirtyRef = useRef(true);
  const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const canvasMapRef = useRef<Map<RoleId, HTMLCanvasElement>>(new Map());
  const carriedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const latestRef = useRef<{
    specs: RoleSpec[];
    project: WeaponProject;
    carriedPreview?: CarriedPreviewInfo | null;
  }>({
    specs: [],
    project,
    carriedPreview,
  });

  const supported = resolveWeaponMode(project).supportsRoleStrip;

  const specs = useMemo(
    () => (supported ? buildRoleSpecs(project) : []),
    [supported, project, locale],
  );

  latestRef.current = { specs, project, carriedPreview };
  dirtyRef.current = true;

  // Preload all referenced sprite URLs
  useEffect(() => {
    if (!supported && !carriedPreview?.primary) return;
    const urls = new Set<string>();
    for (const s of specs) {
      if (s.url) urls.add(s.url);
      if (s.altUrl) urls.add(s.altUrl);
      if (s.digIds) {
        for (const id of s.digIds) {
          const meta = stockSpritePreviewFor(id);
          if (meta?.url) urls.add(meta.url);
        }
      }
    }
    if (carriedPreview?.primary?.previewUrl) {
      urls.add(carriedPreview.primary.previewUrl);
    }

    let cancelled = false;
    for (const url of urls) {
      if (imgCacheRef.current.has(url)) continue;
      const img = new Image();
      img.onload = () => {
        if (!cancelled) dirtyRef.current = true;
      };
      img.onerror = () => {
        if (!cancelled) dirtyRef.current = true;
      };
      img.src = url;
      imgCacheRef.current.set(url, img);
    }
    return () => {
      cancelled = true;
    };
  }, [supported, specs, carriedPreview?.primary?.previewUrl]);

  // Single shared 50 Hz RAF loop drawing all mounted role mini-canvases
  useEffect(() => {
    if ((!supported && !carriedPreview?.primary) || collapsed) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let lastDrawnTick = -1;

    const step = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last));
      last = now;
      acc += dt;
      let steps = 0;
      while (acc >= 20 && steps < 3) {
        tickRef.current += 1;
        acc -= 20;
        steps += 1;
      }
      if (steps >= 3) acc = 0;

      const tick = tickRef.current;
      if (dirtyRef.current || tick !== lastDrawnTick) {
        dirtyRef.current = false;
        lastDrawnTick = tick;
        const { specs: curSpecs, project: curProject, carriedPreview: curCarried } = latestRef.current;
        const cache = imgCacheRef.current;
        const canvases = canvasMapRef.current;
        for (const spec of curSpecs) {
          const canvas = canvases.get(spec.id);
          if (canvas) drawRoleSpec(canvas, spec, curProject, tick, cache);
        }
        const carriedCanvas = carriedCanvasRef.current;
        const primary = curCarried?.primary;
        if (carriedCanvas && primary) {
          const cctx = carriedCanvas.getContext('2d');
          if (cctx) {
            cctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
            cctx.imageSmoothingEnabled = false;
            const cimg = cache.get(primary.previewUrl);
            if (cimg && cimg.complete && cimg.naturalWidth > 0) {
              const strip = resolvePreviewSpriteStrip(
                cimg.naturalWidth,
                cimg.naturalHeight,
                primary.frames,
                { columns: 1 },
              );
              const maxDim = Math.max(12, Math.max(strip.cellW, strip.cellH));
              const fit = Math.min(1, (CANVAS_SIZE - 8) / maxDim);
              cctx.save();
              cctx.translate(CANVAS_SIZE / 2, CANVAS_SIZE / 2);
              cctx.scale(fit, fit);
              drawNativeStrip(cctx, cimg, {
                x: 0,
                y: 0,
                tick,
                frames: primary.frames,
                fps: primary.fps,
                play: primary.play,
                animate: primary.frames > 1,
                facing: 1,
              });
              cctx.restore();
            }
          }
        }
      }

      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [supported, collapsed, carriedPreview?.primary?.previewUrl]);

  if ((!supported || specs.length === 0) && !carriedPreview) return null;

  return (
    <div
      role="region"
      aria-label={__t('Per-role sprite preview')}
      className="absolute right-2.5 top-2.5 z-20 hidden sm:flex flex-col items-end gap-1"
    >
      <div
        className="flex flex-col overflow-hidden rounded-xl border shadow-lg"
        style={{
          backgroundColor: 'var(--wb-hud)',
          borderColor: 'var(--wb-border)',
        }}
      >
        <div
          className="flex items-center justify-between gap-2 border-b px-2 py-1"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-300">
            {__t('Sprites')}
          </span>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? __t('Expand sprite role previews') : __t('Collapse sprite role previews')}
            title={collapsed ? __t('Expand sprite role previews') : __t('Collapse sprite role previews')}
            className="rounded p-0.5 text-stone-500 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer"
          >
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {!collapsed && (
          <div className="flex flex-wrap items-stretch justify-end gap-1 p-1.5 max-w-[360px] sm:max-w-[460px]">
            {carriedPreview && (
              <button
                type="button"
                title={__t('Carried Lua graphics or logic may not be modified by editor controls. Click for details.')}
                onClick={() => onOpenCarriedNotice?.()}
                className="group flex w-[68px] flex-col items-center gap-0.5 rounded-lg border border-amber-400/80 bg-amber-50/90 px-1 py-1 text-center transition-colors hover:border-amber-500 hover:bg-amber-100/90 dark:border-amber-500/50 dark:bg-amber-950/45 dark:hover:border-amber-400 dark:hover:bg-amber-900/50 cursor-pointer"
              >
                <div className="flex w-full items-center justify-center gap-0.5">
                  <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span className="truncate text-[10px] font-bold text-amber-900 dark:text-amber-200">
                    {__t('Carried')}
                  </span>
                </div>

                <div className="flex h-11 w-11 items-center justify-center rounded-md bg-stone-900/85 dark:bg-stone-900">
                  {carriedPreview.primary ? (
                    <canvas
                      ref={(el) => {
                        carriedCanvasRef.current = el;
                        if (el) dirtyRef.current = true;
                      }}
                      width={CANVAS_SIZE}
                      height={CANVAS_SIZE}
                      className="h-11 w-11 shrink-0"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  ) : (
                    <FileCode2 className="h-5 w-5 text-amber-400" aria-hidden="true" />
                  )}
                </div>

                <span className="w-full truncate font-mono text-[9px] font-semibold text-amber-800 dark:text-amber-300">
                  {__t('Carried Lua')}
                </span>
              </button>
            )}
            {specs.map((spec) => {
              const selected = previewRole === spec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  aria-pressed={selected}
                  title={__t(spec.title)}
                  onClick={() => onSelectRole(selected ? 'auto' : spec.id)}
                  className={`group flex w-[68px] flex-col items-center gap-0.5 rounded-lg border px-1 py-1 text-center transition-colors cursor-pointer ${
                    selected
                      ? 'border-forge-500 bg-forge-500/15 ring-1 ring-forge-500/60'
                      : 'border-stone-200/90 bg-white/75 hover:border-forge-400/70 dark:border-stone-700/80 dark:bg-stone-950/75 dark:hover:border-forge-500/60'
                  }`}
                >
                  <div className="flex w-full items-center justify-center gap-1">
                    <img
                      src={spec.icon}
                      alt=""
                      width={12}
                      height={12}
                      className="h-3 w-3 shrink-0 object-contain"
                      style={{ imageRendering: 'pixelated' }}
                    />
                    <span className="truncate text-[10px] font-bold text-stone-800 dark:text-stone-100">
                      {__t(spec.label)}
                    </span>
                  </div>

                  <div className="flex h-11 w-11 items-center justify-center rounded-md bg-stone-900/85 dark:bg-stone-900">
                    <canvas
                      ref={(el) => {
                        if (el) {
                          canvasMapRef.current.set(spec.id, el);
                          dirtyRef.current = true;
                        } else {
                          canvasMapRef.current.delete(spec.id);
                        }
                      }}
                      width={CANVAS_SIZE}
                      height={CANVAS_SIZE}
                      className="h-11 w-11 shrink-0"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  </div>

                  <span className="w-full truncate font-mono text-[9px] font-medium text-stone-500 dark:text-stone-400">
                    {spec.badge}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});
WorkbenchRolePreviewStrip.displayName = 'WorkbenchRolePreviewStrip';
