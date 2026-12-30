import React, { useMemo, useRef, useState } from 'react';
import {
  Bomb,
  Crosshair,
  Download,
  Flame,
  Image as ImageIcon,
  Layers,
  Play,
  Plane,
  Radio,
  Rocket,
  Sliders,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  AirstrikeConfig,
  CollisionMask,
  ExplosionPreset,
  FireType,
  HoldConfig,
  MissileAction,
  WeaponProject,
} from '../../types/weapon';
import { recordField } from '../../utils/recordField';
import { fitPanelIconFile } from '../../utils/panelIconFit';
import { imagePixelSize } from '../../utils/imagePixelSize';
import { slugId } from '../../utils/weaponId';
import { WeaponIconThumb } from '../workbench/WeaponIconThumb';
import {
  DEFAULT_BEAM,
  applyBeamHoldDefaults,
  cloneBeamConfig,
  mergeBeamConfig,
} from '../../data/beam';
import { DEFAULT_MELEE } from '../../data/melee';
import { DEFAULT_AIM_CLIP } from '../../data/aimClip';
import {
  DEFAULT_AIRSTRIKE,
  STOCK_PLANE_SPRITES,
  cloneAirstrikeConfig,
  mergeAirstrikeConfig,
} from '../../data/airstrike';
import { DEFAULT_EXPLOSION_EFFECT, EXPLOSION_PRESETS } from '../../data/explosionPresets';
import { DEFAULT_DIG_LAND, mergeDigLandConfig, supportsDigLand } from '../../data/digLand';
import { DEFAULT_OWNER_RIDE, mergeOwnerRideConfig, supportsOwnerRide } from '../../data/ownerRide';
import { DEFAULT_TERRAIN_STAMP, supportsTerrainStamp } from '../../data/terrainStamp';
import { DEFAULT_CUSTOM_SOUNDS } from '../../data/soundPresets';
import {
  supportsExplosionEffect,
  supportsExplosionSound,
  supportsLaunchSound,
  supportsRibbonTrail,
} from '../EffectsCards';
import {
  SimpleSection,
  SimpleSegmented,
  SimpleSlider,
  SimpleSwitch,
} from './SimpleControls';
import { SpriteHoldGizmo } from './SpriteHoldGizmo';
import { SpriteFlightGizmo } from './SpriteFlightGizmo';
import { t as __t, tc as __tc } from '../../i18n';

export type SimpleTabId = 'basics' | 'gameplay' | 'art' | 'effects';

interface SimpleModeWorkspaceProps {
  project: WeaponProject;
  waIconMap?: Record<string, string>;
  singleWeaponPack: boolean;
  onChange: (patch: Partial<WeaponProject>) => void;
  onTriggerFire: () => void;
  onTriggerExplosion: () => void;
  onExportZip: () => void;
  onSwitchToAdvanced: () => void;
}

interface WeaponTemplateDef {
  id: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (p: WeaponProject) => boolean;
  apply: (p: WeaponProject) => Partial<WeaponProject>;
}

function resetOtherModes(
  p: WeaponProject,
  keep: 'none' | 'beam' | 'melee' | 'airstrike',
): Partial<WeaponProject> {
  return {
    teleport: false,
    specialSubtype: 0,
    canister: undefined,
    ...(p.actorBase ? { actorBase: { ...p.actorBase, enabled: false } } : {}),
    ...(p.mineLaunch ? { mineLaunch: { ...p.mineLaunch, enabled: false } } : {}),
    ...(p.armageddon ? { armageddon: { ...p.armageddon, enabled: false } } : {}),
    ...(p.fireSequence ? { fireSequence: { ...p.fireSequence, enabled: false } } : {}),
    ...(keep === 'beam'
      ? {}
      : { beam: p.beam ? { ...p.beam, enabled: false } : undefined }),
    ...(keep === 'melee'
      ? {}
      : {
          melee: { ...(p.melee ?? DEFAULT_MELEE), enabled: false },
          aimClip: { ...(p.aimClip ?? DEFAULT_AIM_CLIP), enabled: false },
        }),
    ...(keep === 'airstrike'
      ? {}
      : { airstrike: p.airstrike ? { ...p.airstrike, enabled: false } : undefined }),
  };
}

const WEAPON_TEMPLATES: WeaponTemplateDef[] = [
  {
    id: 'rocket',
    label: 'Rocket',
    hint: 'Chargeable launcher, explodes on hit',
    icon: Rocket,
    match: (p) =>
      p.fireType === 'power' &&
      !p.melee?.enabled &&
      p.action === 'none' &&
      p.burst === 'nothing' &&
      p.based_on === 'bazooka',
    apply: (p) => ({
      based_on: 'bazooka',
      slot: 'bazooka',
      panel_icon: p.customIconFile ? p.panel_icon : 'bazooka',
      fireType: 'power',
      useWepFile: false,
      action: 'none',
      burst: 'nothing',
      ...resetOtherModes(p, 'none'),
      recordOverrides: {
        'fires.launch_power_pct': 0,
        'missile.explosion.power': 50,
        'missile.fuse': 0,
      },
    }),
  },
  {
    id: 'grenade',
    label: 'Grenade',
    hint: 'Bouncy throw with a 3 second fuse',
    icon: Bomb,
    match: (p) =>
      p.fireType === 'power' &&
      !p.melee?.enabled &&
      p.action === 'bounce' &&
      p.burst === 'nothing',
    apply: (p) => ({
      based_on: 'grenade',
      slot: 'grenade',
      panel_icon: p.customIconFile ? p.panel_icon : 'grenade',
      fireType: 'power',
      useWepFile: false,
      action: 'bounce',
      burst: 'nothing',
      ...resetOtherModes(p, 'none'),
      recordOverrides: {
        'fires.launch_power_pct': 0,
        'missile.fuse': 3000,
        'missile.explosion.power': 50,
      },
    }),
  },
  {
    id: 'cluster',
    label: 'Cluster Bomb',
    hint: 'Splits into bouncing fragments',
    icon: Sparkles,
    match: (p) => p.fireType === 'power' && !p.melee?.enabled && p.burst === 'clusters',
    apply: (p) => ({
      based_on: 'cluster_bomb',
      slot: 'cluster_bomb',
      panel_icon: p.customIconFile ? p.panel_icon : 'cluster_bomb',
      fireType: 'power',
      useWepFile: false,
      action: 'bounce',
      burst: 'clusters',
      ...resetOtherModes(p, 'none'),
      recordOverrides: {},
    }),
  },
  {
    id: 'homing',
    label: 'Homing Missile',
    hint: 'Locks onto your target cursor',
    icon: Crosshair,
    match: (p) => p.fireType === 'power' && !p.melee?.enabled && p.action === 'homing',
    apply: (p) => ({
      based_on: 'homing_missile',
      slot: 'homing_missile',
      panel_icon: p.customIconFile ? p.panel_icon : 'homing_missile',
      fireType: 'power',
      useWepFile: false,
      action: 'homing',
      burst: 'nothing',
      ...resetOtherModes(p, 'none'),
      recordOverrides: {},
    }),
  },
  {
    id: 'gun',
    label: 'Firearm / Gun',
    hint: 'Instant bullets with spread and recoil',
    icon: Radio,
    match: (p) => p.fireType === 'hitscan' && !p.melee?.enabled,
    apply: (p) => ({
      based_on: 'uzi',
      slot: 'uzi',
      panel_icon: p.customIconFile ? p.panel_icon : 'uzi',
      fireType: 'hitscan',
      useWepFile: false,
      action: 'none',
      burst: 'nothing',
      ...resetOtherModes(p, 'none'),
      recordOverrides: {},
    }),
  },
  {
    id: 'beam',
    label: 'Laser Beam',
    hint: 'Instant glowing ray that carves terrain',
    icon: Zap,
    match: (p) => p.fireType === 'beam' && !p.melee?.enabled,
    apply: (p) => ({
      based_on: 'handgun',
      slot: 'handgun',
      panel_icon: p.customIconFile ? p.panel_icon : 'handgun',
      fireType: 'beam',
      useWepFile: false,
      action: 'none',
      burst: 'nothing',
      ...resetOtherModes(p, 'beam'),
      beam: {
        ...cloneBeamConfig(p.beam ? mergeBeamConfig(p.beam) : DEFAULT_BEAM),
        enabled: true,
      },
      hold: applyBeamHoldDefaults(p.hold),
      recordOverrides: {},
    }),
  },
  {
    id: 'melee',
    label: 'Melee Swing',
    hint: 'Close-range bat, sword, or hammer',
    icon: Swords,
    match: (p) => p.fireType === 'melee' || !!p.melee?.enabled,
    apply: (p) => ({
      based_on: 'sheep_launcher',
      slot: 'baseball_bat',
      panel_icon: p.customIconFile ? p.panel_icon : 'baseball_bat',
      fireType: 'melee',
      useWepFile: false,
      action: 'none',
      burst: 'nothing',
      ...resetOtherModes(p, 'melee'),
      hold: {
        ...p.hold,
        enabled: true,
      },
      melee: {
        ...(p.melee ?? DEFAULT_MELEE),
        enabled: true,
      },
      aimClip: {
        ...(p.aimClip ?? DEFAULT_AIM_CLIP),
        enabled: true,
      },
      recordOverrides: {},
    }),
  },
  {
    id: 'mine',
    label: 'Proximity Mine',
    hint: 'Drops at feet and triggers nearby worms',
    icon: Flame,
    match: (p) => p.fireType === 'drop' && !p.melee?.enabled,
    apply: (p) => ({
      based_on: 'mine',
      slot: 'mine',
      panel_icon: p.customIconFile ? p.panel_icon : 'mine',
      fireType: 'drop',
      useWepFile: false,
      action: 'none',
      burst: 'nothing',
      ...resetOtherModes(p, 'none'),
      recordOverrides: {},
    }),
  },
  {
    id: 'airstrike',
    label: 'Air Strike',
    hint: 'Plane flies across and drops bombs',
    icon: Plane,
    match: (p) => p.fireType === 'cursor' && !p.melee?.enabled,
    apply: (p) => ({
      based_on: 'air_strike',
      slot: 'air_strike',
      panel_icon: p.customIconFile ? p.panel_icon : 'air_strike',
      fireType: 'cursor',
      useWepFile: false,
      action: 'none',
      burst: 'nothing',
      ...resetOtherModes(p, 'airstrike'),
      airstrike: {
        ...cloneAirstrikeConfig(DEFAULT_AIRSTRIKE),
        enabled: true,
      },
      recordOverrides: {},
    }),
  },
];

function msToSec(ms: number): number {
  return Math.round((ms / 1000) * 10) / 10;
}

function formatSec(sec: number): string {
  return `${sec % 1 === 0 ? sec.toFixed(0) : sec.toFixed(1)} s`;
}

function readContactMask(project: WeaponProject): CollisionMask {
  const raw = recordField(project, 'missile.ends_on_contact', undefined);
  if (raw && typeof raw === 'object') return raw as CollisionMask;
  return { land: true, worms: true, mines: true, crates: true, water: false };
}

function hasAnyWormFlag(mask: CollisionMask): boolean {
  return Boolean(
    mask.worms ||
      mask.worms_normal ||
      mask.worms_acting ||
      mask.worms_jumping ||
      mask.worms_roping ||
      mask.worms_frozen ||
      mask.worms_frozen_moving,
  );
}

function normalizeMaskWithWorms(mask: CollisionMask, wormsOn: boolean): CollisionMask {
  const next: CollisionMask = { ...mask };
  delete next.worms_normal;
  delete next.worms_acting;
  delete next.worms_jumping;
  delete next.worms_roping;
  delete next.worms_frozen;
  delete next.worms_frozen_moving;
  next.worms = wormsOn;
  return next;
}

export const SimpleModeWorkspace: React.FC<SimpleModeWorkspaceProps> = ({
  project,
  waIconMap,
  singleWeaponPack,
  onChange,
  onTriggerFire,
  onTriggerExplosion,
  onExportZip,
  onSwitchToAdvanced,
}) => {
  const [activeTab, setActiveTab] = useState<SimpleTabId>('basics');
  const [iconNote, setIconNote] = useState<string | null>(null);

  const iconInputRef = useRef<HTMLInputElement>(null);
  const holdInputRef = useRef<HTMLInputElement>(null);
  const flightInputRef = useRef<HTMLInputElement>(null);
  const planeInputRef = useRef<HTMLInputElement>(null);
  const launchSoundRef = useRef<HTMLInputElement>(null);
  const blastSoundRef = useRef<HTMLInputElement>(null);

  const setOverrides = (
    patch: Record<string, unknown>,
    extra?: Partial<WeaponProject>,
  ) => {
    onChange({
      ...(extra ?? {}),
      recordOverrides: {
        ...(project.recordOverrides ?? {}),
        ...patch,
      },
    });
  };

  const updateHold = (patch: Partial<HoldConfig>) => {
    onChange({
      hold: {
        ...project.hold,
        ...patch,
      },
    });
  };

  const handleNameChange = (nextName: string) => {
    const patch: Partial<WeaponProject> = { name: nextName };
    if (singleWeaponPack) {
      const leaf = slugId(nextName, 'my_weapon').replace(/\./g, '_');
      const curParts = (project.id || 'wfws.my_weapon').split('.');
      const prefix = curParts.length > 1 ? curParts.slice(0, -1).join('.') : 'wfws';
      patch.id = `${prefix}.${leaf}`;
    }
    onChange(patch);
  };

  const handleIconUpload = async (file: File) => {
    try {
      const fitted = await fitPanelIconFile(file);
      setIconNote(
        fitted.resized
          ? __t('Auto-fitted to 32x32 panel icon.')
          : __t('32x32 panel icon loaded.'),
      );
      onChange({
        panel_icon: 'custom',
        customIconFile: fitted.file,
        customIconPreview: fitted.dataUrl,
      });
    } catch {
      setIconNote(__t('Could not read that image file.'));
    }
  };

  const handleHoldArtUpload = async (file: File) => {
    const preview = URL.createObjectURL(file);
    try {
      const dims = await imagePixelSize(preview);
      const isStrip =
        dims.height > dims.width &&
        dims.width > 0 &&
        dims.height % dims.width === 0;
      const detectedFrames = isStrip ? Math.max(1, Math.round(dims.height / dims.width)) : 1;
      onChange({
        hold: {
          ...project.hold,
          enabled: true,
          sheet: file.name,
          sheetFile: file,
          sheetPreview: preview,
          sheetWidth: dims.width,
          sheetHeight: dims.height,
          frames: detectedFrames,
          sheetFrames: undefined,
          animate: detectedFrames > 1,
          fps: detectedFrames > 1 ? 15 : project.hold.fps || 15,
        },
      });
    } catch {
      URL.revokeObjectURL(preview);
    }
  };

  const handleFlightArtUpload = async (file: File) => {
    const preview = URL.createObjectURL(file);
    try {
      const dims = await imagePixelSize(preview);
      const isStrip =
        dims.height > dims.width &&
        dims.width > 0 &&
        dims.height % dims.width === 0;
      const detectedFrames = isStrip ? Math.max(1, Math.round(dims.height / dims.width)) : 1;
      onChange({
        missileSprite: {
          ...project.missileSprite,
          enabled: true,
          mode: 'custom',
          sheet: file.name,
          sheetFile: file,
          sheetPreview: preview,
          frames: detectedFrames,
          animate: detectedFrames > 1,
          anim: project.missileSprite.anim === 'none' ? 'track' : project.missileSprite.anim,
        },
      });
    } catch {
      URL.revokeObjectURL(preview);
    }
  };

  const air = mergeAirstrikeConfig(project.airstrike);
  const updateAirstrike = (
    patch: Partial<AirstrikeConfig>,
    overridesPatch?: Record<string, unknown>,
  ) => {
    const nextAir = mergeAirstrikeConfig({
      ...air,
      enabled: true,
      ...patch,
    });
    if (overridesPatch) {
      setOverrides(overridesPatch, { airstrike: nextAir });
    } else {
      onChange({ airstrike: nextAir });
    }
  };

  const handlePlaneArtUpload = async (file: File) => {
    const previewUrl = URL.createObjectURL(file);
    try {
      const dims = await imagePixelSize(previewUrl);
      const isStrip =
        dims.height > dims.width &&
        dims.width > 0 &&
        dims.height % dims.width === 0;
      const detectedFrames = isStrip ? Math.max(1, Math.round(dims.height / dims.width)) : 1;
      updateAirstrike({
        plane: {
          ...air.plane,
          spriteMode: 'custom',
          sheet: {
            file,
            fileName: file.name,
            previewUrl,
            width: dims.width,
            height: dims.height,
          },
          frames: detectedFrames,
        },
      });
    } catch {
      URL.revokeObjectURL(previewUrl);
    }
  };

  const handleSoundUpload = (role: 'launch' | 'explosion', file: File) => {
    const previewUrl = URL.createObjectURL(file);
    const base = { ...DEFAULT_CUSTOM_SOUNDS, ...(project.customSounds ?? {}) };
    if (role === 'launch') {
      onChange({
        customSounds: {
          ...base,
          launchEnabled: true,
          launch: { file, fileName: file.name, previewUrl, size: file.size },
        },
      });
    } else {
      onChange({
        customSounds: {
          ...base,
          explosionEnabled: true,
          explosion: { file, fileName: file.name, previewUrl, size: file.size },
        },
      });
    }
  };

  const activeTemplateId = useMemo(
    () => WEAPON_TEMPLATES.find((tpl) => tpl.match(project))?.id ?? '',
    [project],
  );

  // Derived gameplay values (always via recordField + ??)
  const fireType: FireType = project.fireType;
  const launchPowerPct = Number(recordField(project, 'fires.launch_power_pct', 0) ?? 0);
  const chargeWithSpace = launchPowerPct === 0;

  const fuseMs = Number(recordField(project, 'missile.fuse', 0) ?? 0);
  const countdownMs = Number(recordField(project, 'missile.countdown', 0) ?? 0);
  const explodeOnSpace = Boolean(recordField(project, 'missile.explode_on_space', false));
  const showFuseNumbers = countdownMs > 0;
  const triggerMode: 'impact' | 'timer' | 'space' = explodeOnSpace
    ? 'space'
    : fuseMs > 0 || countdownMs > 0
      ? 'timer'
      : 'impact';
  const effectiveTimerMs = fuseMs > 0 ? fuseMs : countdownMs > 0 ? countdownMs : 3000;

  const blastPower = Number(recordField(project, 'missile.explosion.power', 50) ?? 50);
  const blastPushPct = Number(recordField(project, 'missile.explosion.push_pct', 100) ?? 100);
  const speedPct = Number(recordField(project, 'missile.speed_pct', 100) ?? 100);
  const gravityPct = Number(recordField(project, 'missile.gravity_pct', 100) ?? 100);
  const windPct = Number(recordField(project, 'missile.wind_pct', 0) ?? 0);

  // Bounce simplified values
  const rawBounceRest = Number(recordField(project, 'bounce.bounciness', 50) ?? 50);
  const simpleBounciness = Math.max(0, Math.min(100, Math.round((rawBounceRest / 80) * 100)));
  const maxBounces = Number(recordField(project, 'bounce.max_bounces', 0) ?? 0);
  const bounceExplodePower = Number(recordField(project, 'bounce.explosion.power', 0) ?? 0);

  // Homing simplified values
  const homingType = Number(recordField(project, 'homing.type', 1) ?? 1);
  const homingArmMs = Number(recordField(project, 'homing.arm_time', 800) ?? 800);
  const homingDurMs = Number(recordField(project, 'homing.duration', 3000) ?? 3000);

  // Cluster simplified values
  const clusterCount = Number(recordField(project, 'clusters.count', 5) ?? 5);
  const clusterSpread = Number(recordField(project, 'clusters.spread', 60) ?? 60);
  const clusterDamage = Number(recordField(project, 'clusters.bit.explosion.power', 30) ?? 30);
  const clusterAction: 'none' | 'bounce' | 'homing' =
    project.body.clustlet.bit_action === 'homing'
      ? 'homing'
      : project.body.clustlet.bit_action === 'bounce'
        ? 'bounce'
        : 'none';

  // Fire payload simplified values
  const fireDurationMs = Number(recordField(project, 'fire.duration', 2500) ?? 2500);
  const fireGenerations = Number(recordField(project, 'fire.generations', 6) ?? 6);

  // Contact mask
  const contactMask = readContactMask(project);

  // Turn rules
  const shotsPerTurn = Number(recordField(project, 'shots', 1) ?? 1);
  const retreatMs = Number(recordField(project, 'retreat_time', 3000) ?? 3000);
  const endsTurn = Boolean(recordField(project, 'ends_turn', true));

  // Gun values
  const gunBullets = Number(recordField(project, 'gun.bullets', 10) ?? 10);
  const gunDamage = Number(recordField(project, 'gun.damage', 5) ?? 5);
  const gunSpread = Number(recordField(project, 'gun.spread', 12) ?? 12);
  const gunIntervalMs = Number(recordField(project, 'gun.shot_interval_ms', 80) ?? 80);

  // Mine values
  const minePower = Number(recordField(project, 'mine.explosion.power', 45) ?? 45);
  const mineProximity = Number(recordField(project, 'mine.proximity', 50) ?? 50);
  const mineFuseMs = Number(recordField(project, 'mine.fuse', 3000) ?? 3000);
  const mineArmMs = Number(recordField(project, 'mine.arm', 1000) ?? 1000);

  // Air strike values
  const strikeBombs = project.airstrike?.enabled
    ? air.release.count
    : Number(recordField(project, 'strike.missiles', 5) ?? 5);
  const strikeSpacing = project.airstrike?.enabled
    ? air.release.spacing
    : Number(recordField(project, 'strike.spacing', 40) ?? 40);
  const strikeUsesMines =
    !!project.airstrike?.enabled && air.payload.kind === 'mine';
  const strikeBlastPower = strikeUsesMines ? air.payload.mine.damage : blastPower;

  // Beam & Melee configs
  const beam = mergeBeamConfig(project.beam);
  const melee = { ...DEFAULT_MELEE, ...(project.melee ?? {}) };

  // Effects configs
  const showTrail = supportsRibbonTrail(project);
  const showExplosion = supportsExplosionEffect(project);
  const showDig = supportsDigLand(project);
  const showRide = supportsOwnerRide(project);
  const showStamp = supportsTerrainStamp(project);
  const showLaunchSnd = supportsLaunchSound(project);
  const showBlastSnd = supportsExplosionSound(project);
  const digLand = mergeDigLandConfig(project.digLand);
  const ownerRide = mergeOwnerRideConfig(project.ownerRide);
  const terrainStamp = { ...DEFAULT_TERRAIN_STAMP, ...(project.terrainStamp ?? {}) };
  const explosionFx = { ...DEFAULT_EXPLOSION_EFFECT, ...(project.explosionEffect ?? {}) };
  const customSounds = { ...DEFAULT_CUSTOM_SOUNDS, ...(project.customSounds ?? {}) };

  const TABS: { id: SimpleTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'basics', label: 'Basics', icon: Layers },
    { id: 'gameplay', label: 'Gameplay', icon: Sliders },
    { id: 'art', label: 'Art', icon: ImageIcon },
    { id: 'effects', label: 'Effects', icon: Sparkles },
  ];

  return (
    <aside
      aria-label={__t('Simple Weapon Creator')}
      className="flex h-full min-h-0 flex-col bg-stone-50/95 dark:bg-stone-950/95"
    >
      {/* Top 4-tab switcher */}
      <div
        className="flex shrink-0 items-center border-b px-3 py-2"
        style={{
          backgroundColor: 'var(--wb-chrome)',
          borderColor: 'var(--wb-border)',
        }}
      >
        <div
          role="tablist"
          aria-label={__t('Simple editor sections')}
          className="grid w-full grid-cols-4 gap-1 rounded-lg bg-stone-200/70 p-1 dark:bg-stone-900"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-stone-950 shadow-xs dark:bg-stone-800 dark:text-stone-50'
                    : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{__t(tab.label)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main scrolling form body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-6">
        {/* ================= BASICS TAB ================= */}
        {activeTab === 'basics' && (
          <>
            <SimpleSection
              title="Identity"
              subtitle="Name your weapon and pick an icon for the in-game weapon panel."
            >
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => iconInputRef.current?.click()}
                  title={__t('Upload custom 32x32 weapon icon')}
                  className="group relative flex h-14 w-14 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-stone-300 bg-white shadow-xs transition-colors hover:border-forge-500 dark:border-stone-700 dark:bg-stone-900 cursor-pointer"
                >
                  <WeaponIconThumb project={project} size="md" waIconMap={waIconMap} />
                  <span className="absolute inset-x-0 bottom-0 bg-stone-950/70 py-0.5 text-center text-[9px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
                    {__t('Change')}
                  </span>
                </button>
                <input
                  ref={iconInputRef}
                  type="file"
                  accept="image/png,image/gif,image/webp,image/jpeg"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleIconUpload(f);
                    e.target.value = '';
                  }}
                />

                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <label
                      htmlFor="simple-weapon-name"
                      className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400"
                    >
                      {__t('Weapon Name')}
                    </label>
                    <input
                      id="simple-weapon-name"
                      type="text"
                      value={project.name}
                      onChange={(e) => handleNameChange(e.target.value)}
                      placeholder={__t('e.g. Super Banana Rocket')}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-stone-900 placeholder:text-stone-400 focus:border-forge-500 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                    />
                  </div>
                  {iconNote && (
                    <p className="text-[11px] text-sky-700 dark:text-sky-300">{iconNote}</p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="simple-weapon-desc"
                  className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400"
                >
                  {__t('Short Description')}
                </label>
                <input
                  id="simple-weapon-desc"
                  type="text"
                  value={project.description}
                  onChange={(e) => onChange({ description: e.target.value })}
                  placeholder={__t('Optional note shown in the mod list')}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-forge-500 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                />
              </div>
            </SimpleSection>

            <SimpleSection
              title="Start From a Template"
              subtitle="Pick how your weapon works at its core. You can tweak every detail in Gameplay."
            >
              <div className="grid grid-cols-3 gap-2">
                {WEAPON_TEMPLATES.map((tpl) => {
                  const Icon = tpl.icon;
                  const active = activeTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onChange(tpl.apply(project))}
                      className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-forge-500 bg-forge-500/10 text-stone-950 dark:border-forge-400 dark:bg-forge-500/15 dark:text-stone-50'
                          : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50 dark:border-stone-800 dark:bg-stone-900/80 dark:text-stone-300 dark:hover:border-stone-700'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 ${
                          active
                            ? 'text-forge-600 dark:text-forge-400'
                            : 'text-stone-500 dark:text-stone-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-bold leading-tight">{__t(tpl.label)}</span>
                      <span className="text-[10px] leading-snug text-stone-500 dark:text-stone-400">
                        {__t(tpl.hint)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </SimpleSection>

            <SimpleSection
              title="Ammo & Crates"
              subtitle="How often players can use this weapon in a match."
            >
              <SimpleSwitch
                id="simple-ammo-inf"
                label="Infinite Ammo"
                hint="Turn off to limit how many uses a team starts with."
                checked={project.defaults.ammo < 0}
                onChange={(inf) =>
                  onChange({
                    defaults: {
                      ...project.defaults,
                      ammo: inf ? -1 : 3,
                    },
                  })
                }
              />

              {project.defaults.ammo >= 0 && (
                <SimpleSlider
                  id="simple-ammo-count"
                  label="Starting Uses"
                  value={project.defaults.ammo}
                  min={0}
                  max={9}
                  step={1}
                  formatValue={(v) => (v === 0 ? __t('Crate only') : `${v}`)}
                  onChange={(v) =>
                    onChange({
                      defaults: { ...project.defaults, ammo: v },
                    })
                  }
                />
              )}

              <SimpleSlider
                id="simple-crate-chance"
                label="Crate Drop Chance"
                hint="How likely this weapon is to show up inside weapon crates."
                value={project.defaults.crateChance}
                min={0}
                max={50}
                step={1}
                formatValue={(v) => (v === 0 ? __tc('simple.crate', 'Never') : `${v}%`)}
                presets={[
                  { label: 'Never', value: 0, ctx: 'simple.crate' },
                  { label: 'Rare', value: 5, ctx: 'simple.crate' },
                  { label: 'Common', value: 15, ctx: 'simple.crate' },
                  { label: 'Very High', value: 35, ctx: 'simple.crate' },
                ]}
                onChange={(v) =>
                  onChange({
                    defaults: { ...project.defaults, crateChance: v },
                  })
                }
              />
            </SimpleSection>
          </>
        )}

        {/* ================= GAMEPLAY TAB ================= */}
        {activeTab === 'gameplay' && (
          <>
            {/* ---- PROJECTILE (POWER) ---- */}
            {fireType === 'power' && (
              <>
                <SimpleSection title="Firing & Power">
                  <SimpleSwitch
                    id="simple-charge-space"
                    label="Hold Space to Charge Power"
                    hint="Like a Bazooka or Grenade. Turn off to always launch at a fixed strength."
                    checked={chargeWithSpace}
                    onChange={(on) =>
                      setOverrides({ 'fires.launch_power_pct': on ? 0 : 100 })
                    }
                  />

                  {!chargeWithSpace && (
                    <SimpleSlider
                      id="simple-fixed-power"
                      label="Fixed Launch Strength"
                      value={launchPowerPct}
                      min={20}
                      max={200}
                      step={5}
                      formatValue={(v) => `${v}%`}
                      presets={[
                        { label: 'Lob', value: 50, ctx: 'simple.launch' },
                        { label: 'Normal', value: 100, ctx: 'simple.launch' },
                        { label: 'Fast', value: 150, ctx: 'simple.launch' },
                      ]}
                      onChange={(v) => setOverrides({ 'fires.launch_power_pct': v })}
                    />
                  )}

                  <SimpleSlider
                    id="simple-flight-speed"
                    label="Flight Speed"
                    value={speedPct}
                    min={25}
                    max={250}
                    step={5}
                    formatValue={(v) => `${v}%`}
                    presets={[
                      { label: 'Slow', value: 60, ctx: 'simple.speed' },
                      { label: 'Normal', value: 100, ctx: 'simple.speed' },
                      { label: 'Fast', value: 160, ctx: 'simple.speed' },
                    ]}
                    onChange={(v) => setOverrides({ 'missile.speed_pct': v })}
                  />
                </SimpleSection>

                <SimpleSection title="When It Explodes">
                  <SimpleSegmented
                    value={triggerMode}
                    options={[
                      { value: 'impact', label: 'On Impact' },
                      { value: 'timer', label: 'Timer' },
                      { value: 'space', label: 'Press Space' },
                    ]}
                    onChange={(mode) => {
                      if (mode === 'impact') {
                        setOverrides({
                          'missile.fuse': 0,
                          'missile.countdown': 0,
                          'missile.explode_on_space': false,
                        });
                      } else if (mode === 'timer') {
                        setOverrides({
                          'missile.fuse': effectiveTimerMs,
                          'missile.countdown': effectiveTimerMs,
                          'missile.explode_on_space': false,
                        });
                      } else {
                        setOverrides({
                          'missile.fuse': 0,
                          'missile.countdown': 0,
                          'missile.explode_on_space': true,
                        });
                      }
                    }}
                  />

                  {triggerMode === 'timer' && (
                    <div className="space-y-3 pt-1">
                      <SimpleSlider
                        id="simple-fuse-sec"
                        label="Timer Length"
                        value={msToSec(effectiveTimerMs)}
                        min={0.5}
                        max={5}
                        step={0.5}
                        formatValue={formatSec}
                        presets={[
                          { label: '1 s', value: 1 },
                          { label: '3 s', value: 3 },
                          { label: '5 s', value: 5 },
                        ]}
                        onChange={(sec) => {
                          const ms = Math.round(sec * 1000);
                          setOverrides({
                            'missile.fuse': ms,
                            ...(showFuseNumbers ? { 'missile.countdown': ms } : {}),
                          });
                        }}
                      />

                      <SimpleSwitch
                        id="simple-fuse-numbers"
                        label="Show Countdown Numbers"
                        hint="Displays 3, 2, 1 above the projectile like a Grenade."
                        checked={showFuseNumbers}
                        onChange={(on) =>
                          setOverrides({
                            'missile.countdown': on ? effectiveTimerMs : 0,
                          })
                        }
                      />
                    </div>
                  )}

                  {triggerMode === 'space' && (
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">
                      {__t('Press Space again while the projectile is flying to detonate it on demand.')}
                    </p>
                  )}
                </SimpleSection>

                <SimpleSection title="Explosion Strength">
                  <SimpleSlider
                    id="simple-blast-power"
                    label="Blast Power (Damage & Crater)"
                    value={blastPower}
                    min={0}
                    max={150}
                    step={5}
                    formatValue={(v) => (v === 0 ? __t('No blast') : `${v}`)}
                    presets={[
                      { label: 'Mine (45)', value: 45 },
                      { label: 'Bazooka (50)', value: 50 },
                      { label: 'Dynamite (75)', value: 75 },
                      { label: 'Holy (105)', value: 105 },
                    ]}
                    onChange={(v) => setOverrides({ 'missile.explosion.power': v })}
                  />

                  <SimpleSlider
                    id="simple-blast-push"
                    label="Knockback Force"
                    value={blastPushPct}
                    min={0}
                    max={250}
                    step={10}
                    formatValue={(v) => `${v}%`}
                    presets={[
                      { label: 'None', value: 0, ctx: 'simple.knockback' },
                      { label: 'Normal', value: 100, ctx: 'simple.knockback' },
                      { label: 'Launch!', value: 200, ctx: 'simple.knockback' },
                    ]}
                    onChange={(v) => setOverrides({ 'missile.explosion.push_pct': v })}
                  />
                </SimpleSection>

                <SimpleSection title="Gravity & Wind">
                  <SimpleSlider
                    id="simple-gravity"
                    label="Weight / Gravity"
                    value={gravityPct}
                    min={0}
                    max={200}
                    step={5}
                    formatValue={(v) => (v === 0 ? __t('Zero-G') : `${v}%`)}
                    presets={[
                      { label: 'Zero-G', value: 0 },
                      { label: 'Moon', value: 35, ctx: 'simple.gravity' },
                      { label: 'Normal', value: 100, ctx: 'simple.gravity' },
                      { label: 'Heavy', value: 180, ctx: 'simple.gravity' },
                    ]}
                    onChange={(v) => setOverrides({ 'missile.gravity_pct': v })}
                  />

                  <SimpleSwitch
                    id="simple-wind-on"
                    label="Affected by Wind"
                    hint="Turn on for Bazooka-style wind drift. Off flies straight through wind."
                    checked={windPct !== 0}
                    onChange={(on) =>
                      setOverrides({ 'missile.wind_pct': on ? 100 : 0 })
                    }
                  />

                  {windPct !== 0 && (
                    <SimpleSlider
                      id="simple-wind-pct"
                      label="Wind Pull"
                      value={windPct}
                      min={10}
                      max={200}
                      step={10}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => setOverrides({ 'missile.wind_pct': v })}
                    />
                  )}
                </SimpleSection>

                <SimpleSection title="Flight Behavior">
                  <SimpleSegmented<MissileAction>
                    value={project.action}
                    options={[
                      { value: 'none', label: 'Direct', ctx: 'simple.flight' },
                      { value: 'bounce', label: 'Bouncy', ctx: 'simple.flight' },
                      { value: 'homing', label: 'Homing', ctx: 'simple.flight' },
                      { value: 'roam', label: 'Roam', ctx: 'simple.flight' },
                      { value: 'dig', label: 'Dig', ctx: 'simple.flight' },
                    ]}
                    onChange={(nextAction) => {
                      const patch: Record<string, unknown> = {};
                      if (nextAction === 'bounce' && project.action !== 'bounce') {
                        patch['bounce.bounciness'] = 50;
                        patch['bounce.terrain_keep_speed_pct'] = 88;
                      }
                      if (nextAction === 'homing' && project.action !== 'homing') {
                        patch['homing.type'] = 1;
                        patch['homing.arm_time'] = 800;
                        patch['homing.duration'] = 3000;
                      }
                      setOverrides(patch, { action: nextAction });
                    }}
                  />

                  {project.action === 'bounce' && (
                    <div className="space-y-3 rounded-xl border border-stone-200 bg-white/80 p-3 dark:border-stone-800 dark:bg-stone-900/60">
                      <SimpleSlider
                        id="simple-bounciness"
                        label="Bounciness"
                        value={simpleBounciness}
                        min={0}
                        max={100}
                        step={5}
                        formatValue={(v) => `${v}%`}
                        presets={[
                          { label: 'Dull', value: 25, ctx: 'simple.bounce' },
                          { label: 'Grenade', value: 60, ctx: 'simple.bounce' },
                          { label: 'Super Ball', value: 95, ctx: 'simple.bounce' },
                        ]}
                        onChange={(pct) => {
                          const bounceVal = Math.round((pct / 100) * 80);
                          const keepSpeed = Math.round(72 + (pct / 100) * 26);
                          setOverrides({
                            'bounce.bounciness': bounceVal,
                            'bounce.terrain_keep_speed_pct': keepSpeed,
                          });
                        }}
                      />

                      <SimpleSwitch
                        id="simple-max-bounces-on"
                        label="Explode After Fixed Bounces"
                        checked={maxBounces > 0}
                        onChange={(on) =>
                          setOverrides({ 'bounce.max_bounces': on ? 3 : 0 })
                        }
                      />

                      {maxBounces > 0 && (
                        <SimpleSlider
                          id="simple-max-bounces"
                          label="Bounces Before Exploding"
                          value={maxBounces}
                          min={1}
                          max={10}
                          step={1}
                          onChange={(v) => setOverrides({ 'bounce.max_bounces': v })}
                        />
                      )}

                      <SimpleSwitch
                        id="simple-bounce-boom-on"
                        label="Mini-Explosion on Every Bounce"
                        checked={bounceExplodePower > 0}
                        onChange={(on) =>
                          setOverrides({ 'bounce.explosion.power': on ? 25 : 0 })
                        }
                      />

                      {bounceExplodePower > 0 && (
                        <SimpleSlider
                          id="simple-bounce-boom"
                          label="Bounce Blast Power"
                          value={bounceExplodePower}
                          min={10}
                          max={80}
                          step={5}
                          onChange={(v) => setOverrides({ 'bounce.explosion.power': v })}
                        />
                      )}
                    </div>
                  )}

                  {project.action === 'homing' && (
                    <div className="space-y-3 rounded-xl border border-stone-200 bg-white/80 p-3 dark:border-stone-800 dark:bg-stone-900/60">
                      <SimpleSegmented
                        label="Target Behavior"
                        value={homingType === 2 ? 'dodge' : 'chase'}
                        options={[
                          { value: 'chase', label: 'Chase Target' },
                          { value: 'dodge', label: 'Dodge Target' },
                        ]}
                        onChange={(mode) =>
                          setOverrides({ 'homing.type': mode === 'dodge' ? 2 : 1 })
                        }
                      />
                      <SimpleSlider
                        id="simple-homing-arm"
                        label="Start Tracking After"
                        value={msToSec(homingArmMs)}
                        min={0.2}
                        max={3}
                        step={0.2}
                        formatValue={formatSec}
                        onChange={(sec) =>
                          setOverrides({ 'homing.arm_time': Math.round(sec * 1000) })
                        }
                      />
                      <SimpleSlider
                        id="simple-homing-dur"
                        label="Tracking Fuel Time"
                        value={msToSec(homingDurMs)}
                        min={1}
                        max={8}
                        step={0.5}
                        formatValue={formatSec}
                        onChange={(sec) =>
                          setOverrides({ 'homing.duration': Math.round(sec * 1000) })
                        }
                      />
                    </div>
                  )}

                  {project.action === 'roam' && (
                    <div className="space-y-3 rounded-xl border border-stone-200 bg-white/80 p-3 dark:border-stone-800 dark:bg-stone-900/60">
                      <SimpleSlider
                        id="simple-roam-speed"
                        label="Walk Speed"
                        value={project.roamConfig.walk_speed ?? 2}
                        min={1}
                        max={8}
                        step={1}
                        onChange={(v) =>
                          onChange({
                            roamConfig: { ...project.roamConfig, walk_speed: v },
                          })
                        }
                      />
                      <SimpleSlider
                        id="simple-roam-jump"
                        label="Jump Strength"
                        value={project.roamConfig.jump_speed ?? 4}
                        min={0}
                        max={12}
                        step={1}
                        onChange={(v) =>
                          onChange({
                            roamConfig: { ...project.roamConfig, jump_speed: v },
                          })
                        }
                      />
                      <SimpleSwitch
                        id="simple-roam-fly"
                        label="Can Fly (Super Sheep Style)"
                        hint="Press Space again while walking to take off and steer in mid-air."
                        checked={!project.roamConfig.grounded}
                        onChange={(canFly) =>
                          onChange({
                            roamConfig: { ...project.roamConfig, grounded: !canFly },
                          })
                        }
                      />
                    </div>
                  )}

                  {project.action === 'dig' && (
                    <div className="space-y-2 rounded-xl border border-stone-200 bg-white/80 p-3 dark:border-stone-800 dark:bg-stone-900/60">
                      <p className="text-xs leading-relaxed text-stone-600 dark:text-stone-300">
                        {__t('Burrows downward through hills like a Mole Bomb and explodes when it exits terrain or hits a worm.')}
                      </p>
                    </div>
                  )}
                </SimpleSection>

                <SimpleSection title="Extra Detonation Payload">
                  <SimpleSegmented
                    value={project.burst}
                    options={[
                      { value: 'nothing', label: 'Just Explode', ctx: 'simple.payload' },
                      { value: 'clusters', label: 'Clusters', ctx: 'simple.payload' },
                      { value: 'fire', label: 'Fire', ctx: 'simple.payload' },
                    ]}
                    onChange={(nextBurst) => {
                      const patch: Record<string, unknown> = {};
                      if (nextBurst === 'clusters' && project.burst !== 'clusters') {
                        patch['clusters.count'] = clusterCount;
                        patch['clusters.spread'] = clusterSpread;
                        patch['clusters.bit.explosion.power'] = clusterDamage;
                      }
                      if (nextBurst === 'fire' && project.burst !== 'fire') {
                        patch['fire.duration'] = fireDurationMs;
                        patch['fire.generations'] = fireGenerations;
                      }
                      setOverrides(patch, { burst: nextBurst });
                    }}
                  />

                  {project.burst === 'clusters' && (
                    <div className="space-y-3 rounded-xl border border-stone-200 bg-white/80 p-3 dark:border-stone-800 dark:bg-stone-900/60">
                      <SimpleSlider
                        id="simple-cluster-count"
                        label="Cluster Pieces"
                        value={clusterCount}
                        min={2}
                        max={12}
                        step={1}
                        onChange={(v) => setOverrides({ 'clusters.count': v })}
                      />
                      <SimpleSlider
                        id="simple-cluster-spread"
                        label="Spray Angle"
                        value={clusterSpread}
                        min={15}
                        max={180}
                        step={5}
                        formatValue={(v) => `${v}°`}
                        onChange={(v) => setOverrides({ 'clusters.spread': v })}
                      />
                      <SimpleSlider
                        id="simple-cluster-dmg"
                        label="Piece Blast Power"
                        value={clusterDamage}
                        min={10}
                        max={100}
                        step={5}
                        onChange={(v) =>
                          setOverrides({ 'clusters.bit.explosion.power': v })
                        }
                      />
                      <SimpleSegmented
                        label="Piece Behavior"
                        value={clusterAction}
                        options={[
                          { value: 'none', label: 'Impact', ctx: 'simple.piece' },
                          { value: 'bounce', label: 'Bounce', ctx: 'simple.piece' },
                          { value: 'homing', label: 'Homing', ctx: 'simple.piece' },
                        ]}
                        onChange={(mode) =>
                          onChange({
                            body: {
                              ...project.body,
                              clustlet: {
                                ...project.body.clustlet,
                                bit_action: mode,
                                contact: mode === 'bounce' ? 'bounce' : 'impact',
                                homing: mode === 'homing' ? 'lock' : 'off',
                              },
                            },
                          })
                        }
                      />
                    </div>
                  )}

                  {project.burst === 'fire' && (
                    <div className="space-y-3 rounded-xl border border-stone-200 bg-white/80 p-3 dark:border-stone-800 dark:bg-stone-900/60">
                      <SimpleSlider
                        id="simple-fire-dur"
                        label="Burn Duration"
                        value={msToSec(fireDurationMs)}
                        min={0.5}
                        max={6}
                        step={0.5}
                        formatValue={formatSec}
                        onChange={(sec) =>
                          setOverrides({ 'fire.duration': Math.round(sec * 1000) })
                        }
                      />
                      <SimpleSlider
                        id="simple-fire-gen"
                        label="Flame Spread"
                        value={fireGenerations}
                        min={1}
                        max={15}
                        step={1}
                        onChange={(v) => setOverrides({ 'fire.generations': v })}
                      />
                    </div>
                  )}
                </SimpleSection>

                <SimpleSection
                  title="Detonates When Touching"
                  subtitle="Choose which things trigger an immediate hit."
                >
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      {
                        key: 'land',
                        label: 'Terrain',
                        checked: Boolean(contactMask.land),
                        toggle: (checked: boolean) =>
                          setOverrides({
                            'missile.ends_on_contact': { ...contactMask, land: checked },
                          }),
                      },
                      {
                        key: 'worms',
                        label: 'Worms',
                        checked: hasAnyWormFlag(contactMask),
                        toggle: (checked: boolean) =>
                          setOverrides({
                            'missile.ends_on_contact': normalizeMaskWithWorms(
                              contactMask,
                              checked,
                            ),
                          }),
                      },
                      {
                        key: 'objects',
                        label: 'Mines & Crates',
                        checked: Boolean(contactMask.mines || contactMask.crates),
                        toggle: (checked: boolean) =>
                          setOverrides({
                            'missile.ends_on_contact': {
                              ...contactMask,
                              mines: checked,
                              crates: checked,
                              canisters: checked,
                            },
                          }),
                      },
                      {
                        key: 'water',
                        label: 'Water',
                        checked: Boolean(contactMask.water),
                        toggle: (checked: boolean) =>
                          setOverrides({
                            'missile.ends_on_contact': { ...contactMask, water: checked },
                          }),
                      },
                    ].map((item) => (
                      <label
                        key={item.key}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          item.checked
                            ? 'border-forge-400/80 bg-forge-500/10 text-stone-900 dark:border-forge-500/70 dark:text-stone-100'
                            : 'border-stone-200 bg-white text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={item.checked}
                          onChange={(e) => item.toggle(e.target.checked)}
                          className="h-3.5 w-3.5 rounded accent-forge-600"
                        />
                        <span>{__t(item.label)}</span>
                      </label>
                    ))}
                  </div>
                </SimpleSection>
              </>
            )}

            {/* ---- FIREARM (HITSCAN) ---- */}
            {fireType === 'hitscan' && (
              <SimpleSection title="Gun & Bullets">
                <SimpleSlider
                  id="simple-gun-bullets"
                  label="Bullets per Pull"
                  value={gunBullets}
                  min={1}
                  max={25}
                  step={1}
                  presets={[
                    { label: 'Single (1)', value: 1 },
                    { label: 'Burst (5)', value: 5 },
                    { label: 'Uzi (10)', value: 10 },
                    { label: 'Minigun (20)', value: 20 },
                  ]}
                  onChange={(v) => setOverrides({ 'gun.bullets': v })}
                />
                <SimpleSlider
                  id="simple-gun-dmg"
                  label="Damage per Bullet"
                  value={gunDamage}
                  min={1}
                  max={60}
                  step={1}
                  formatValue={(v) => `${v} HP`}
                  onChange={(v) => setOverrides({ 'gun.damage': v })}
                />
                <SimpleSlider
                  id="simple-gun-spread"
                  label="Accuracy Spread"
                  value={gunSpread}
                  min={0}
                  max={45}
                  step={1}
                  formatValue={(v) => (v === 0 ? __tc('simple.spread', 'Pinpoint') : `${v}°`)}
                  onChange={(v) => setOverrides({ 'gun.spread': v })}
                />
                <SimpleSlider
                  id="simple-gun-rate"
                  label="Delay Between Bullets"
                  value={gunIntervalMs}
                  min={20}
                  max={300}
                  step={10}
                  formatValue={(v) => `${v} ms`}
                  presets={[
                    { label: 'Rapid', value: 40, ctx: 'simple.fireRate' },
                    { label: 'Uzi', value: 80, ctx: 'simple.fireRate' },
                    { label: 'Slow', value: 180, ctx: 'simple.fireRate' },
                  ]}
                  onChange={(v) => setOverrides({ 'gun.shot_interval_ms': v })}
                />
              </SimpleSection>
            )}

            {/* ---- LASER BEAM ---- */}
            {fireType === 'beam' && (
              <SimpleSection title="Laser Beam">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="simple-beam-color"
                    className="text-xs font-semibold text-stone-800 dark:text-stone-200"
                  >
                    {__t('Beam Color')}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="simple-beam-color"
                      type="color"
                      value={beam.color || '#5ad7ff'}
                      onChange={(e) =>
                        onChange({
                          beam: { ...beam, enabled: true, color: e.target.value, rainbow: false },
                        })
                      }
                      className="h-7 w-10 cursor-pointer rounded border border-stone-300 bg-transparent dark:border-stone-700"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          beam: { ...beam, enabled: true, rainbow: !beam.rainbow },
                        })
                      }
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        beam.rainbow
                          ? 'bg-forge-600 text-white'
                          : 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300'
                      }`}
                    >
                      {__t('Rainbow')}
                    </button>
                  </div>
                </div>

                <SimpleSegmented
                  label="Beam Style"
                  value={beam.path}
                  options={[
                    { value: 'straight', label: 'Straight Laser', ctx: 'simple.beamStyle' },
                    { value: 'arc', label: 'Curved Arc', ctx: 'simple.beamStyle' },
                    { value: 'jagged', label: 'Lightning', ctx: 'simple.beamStyle' },
                  ]}
                  onChange={(path) =>
                    onChange({
                      beam: {
                        ...beam,
                        enabled: true,
                        path,
                        noise: path === 'jagged' ? Math.max(10, beam.noise) : beam.noise,
                      },
                    })
                  }
                />

                <SimpleSlider
                  id="simple-beam-dmg"
                  label="Damage"
                  value={beam.damageMax}
                  min={5}
                  max={100}
                  step={5}
                  formatValue={(v) => `${v} HP`}
                  onChange={(v) =>
                    onChange({
                      beam: { ...beam, enabled: true, damageMin: v, damageMax: v },
                    })
                  }
                />

                <SimpleSlider
                  id="simple-beam-width"
                  label="Beam Thickness"
                  value={beam.coreWidth}
                  min={6}
                  max={64}
                  step={2}
                  formatValue={(v) => `${v} px`}
                  onChange={(v) =>
                    onChange({
                      beam: {
                        ...beam,
                        enabled: true,
                        coreWidth: v,
                        glowWidth: Math.round(v * 2.2),
                        width: Math.max(8, Math.round(v * 0.7)),
                      },
                    })
                  }
                />

                <SimpleSlider
                  id="simple-beam-range"
                  label="Beam Reach"
                  value={beam.range}
                  min={150}
                  max={900}
                  step={25}
                  formatValue={(v) => `${v} px`}
                  onChange={(v) =>
                    onChange({
                      beam: { ...beam, enabled: true, range: v },
                    })
                  }
                />

                <SimpleSlider
                  id="simple-beam-dur"
                  label="Active Duration"
                  value={Math.round(((beam.holdFrames + beam.fadeFrames) / 50) * 10) / 10}
                  min={0.2}
                  max={2}
                  step={0.1}
                  formatValue={formatSec}
                  onChange={(sec) => {
                    const total = Math.max(8, Math.round(sec * 50));
                    const holdFrames = Math.round(total * 0.6);
                    const fadeFrames = Math.max(4, total - holdFrames);
                    onChange({
                      beam: { ...beam, enabled: true, holdFrames, fadeFrames },
                    });
                  }}
                />

                <SimpleSwitch
                  id="simple-beam-cut"
                  label="Carve Crater on Terrain Hit"
                  checked={beam.terrainCut}
                  onChange={(terrainCut) =>
                    onChange({
                      beam: { ...beam, enabled: true, terrainCut },
                    })
                  }
                />

                {beam.terrainCut && (
                  <SimpleSlider
                    id="simple-beam-cut-rad"
                    label="Crater Size"
                    value={beam.cutRadius}
                    min={6}
                    max={48}
                    step={2}
                    formatValue={(v) => `${v} px`}
                    onChange={(cutRadius) =>
                      onChange({
                        beam: { ...beam, enabled: true, cutRadius },
                      })
                    }
                  />
                )}
              </SimpleSection>
            )}

            {/* ---- MELEE ---- */}
            {fireType === 'melee' && (
              <SimpleSection title="Melee Strike">
                <SimpleSlider
                  id="simple-melee-dmg"
                  label="Strike Damage"
                  value={melee.damage}
                  min={5}
                  max={100}
                  step={5}
                  formatValue={(v) => `${v} HP`}
                  presets={[
                    { label: 'Poke (15)', value: 15 },
                    { label: 'Bat (30)', value: 30 },
                    { label: 'Heavy (55)', value: 55 },
                  ]}
                  onChange={(damage) =>
                    onChange({
                      melee: { ...melee, enabled: true, damage, hits: undefined },
                    })
                  }
                />
                <SimpleSlider
                  id="simple-melee-push"
                  label="Knockback Power"
                  value={melee.pushVx}
                  min={2}
                  max={24}
                  step={1}
                  onChange={(pushVx) =>
                    onChange({
                      melee: {
                        ...melee,
                        enabled: true,
                        pushMode: 'fixed',
                        pushVx,
                        pushPower: pushVx,
                        hits: undefined,
                      },
                    })
                  }
                />
                <SimpleSlider
                  id="simple-melee-lift"
                  label="Upward Launch"
                  value={melee.pushVy}
                  min={0}
                  max={20}
                  step={1}
                  onChange={(pushVy) =>
                    onChange({
                      melee: { ...melee, enabled: true, pushVy, hits: undefined },
                    })
                  }
                />
                <SimpleSlider
                  id="simple-melee-reach"
                  label="Reach Distance"
                  value={melee.radius}
                  min={16}
                  max={80}
                  step={2}
                  formatValue={(v) => `${v} px`}
                  onChange={(radius) =>
                    onChange({
                      melee: { ...melee, enabled: true, radius },
                    })
                  }
                />
                <SimpleSlider
                  id="simple-melee-width"
                  label="Swing Arc Width"
                  value={melee.width}
                  min={8}
                  max={48}
                  step={2}
                  formatValue={(v) => `${v} px`}
                  onChange={(width) =>
                    onChange({
                      melee: { ...melee, enabled: true, width },
                    })
                  }
                />
                <SimpleSwitch
                  id="simple-melee-taze"
                  label="Electric Shock Hit"
                  hint="Zaps the struck worm with electric sparks before launching."
                  checked={melee.kind === 'taze'}
                  onChange={(on) =>
                    onChange({
                      melee: { ...melee, enabled: true, kind: on ? 'taze' : 'normal' },
                    })
                  }
                />
              </SimpleSection>
            )}

            {/* ---- MINE (DROP) ---- */}
            {fireType === 'drop' && (
              <SimpleSection title="Proximity Mine">
                <SimpleSlider
                  id="simple-mine-power"
                  label="Explosion Power"
                  value={minePower}
                  min={15}
                  max={120}
                  step={5}
                  presets={[
                    { label: 'Mine (45)', value: 45 },
                    { label: 'Dynamite (75)', value: 75 },
                    { label: 'Mega (105)', value: 105 },
                  ]}
                  onChange={(v) => setOverrides({ 'mine.explosion.power': v })}
                />
                <SimpleSlider
                  id="simple-mine-prox"
                  label="Trigger Distance"
                  value={mineProximity}
                  min={15}
                  max={120}
                  step={5}
                  formatValue={(v) => `${v} px`}
                  onChange={(v) => setOverrides({ 'mine.proximity': v })}
                />
                <SimpleSlider
                  id="simple-mine-fuse"
                  label="Fuse After Triggered"
                  value={msToSec(mineFuseMs)}
                  min={0}
                  max={5}
                  step={0.5}
                  formatValue={(s) => (s === 0 ? __tc('simple.time', 'Instant') : formatSec(s))}
                  onChange={(sec) =>
                    setOverrides({ 'mine.fuse': Math.round(sec * 1000) })
                  }
                />
                <SimpleSlider
                  id="simple-mine-arm"
                  label="Arming Delay"
                  value={msToSec(mineArmMs)}
                  min={0}
                  max={5}
                  step={0.5}
                  formatValue={formatSec}
                  onChange={(sec) =>
                    setOverrides({ 'mine.arm': Math.round(sec * 1000) })
                  }
                />
              </SimpleSection>
            )}

            {/* ---- AIR STRIKE (CURSOR) ---- */}
            {fireType === 'cursor' && (
              <SimpleSection title="Air Strike">
                <SimpleSlider
                  id="simple-strike-count"
                  label="Bombs Dropped"
                  value={strikeBombs}
                  min={1}
                  max={12}
                  step={1}
                  onChange={(v) =>
                    updateAirstrike(
                      { release: { ...air.release, count: v } },
                      { 'strike.missiles': v },
                    )
                  }
                />
                <SimpleSlider
                  id="simple-strike-spacing"
                  label="Drop Spacing"
                  value={strikeSpacing}
                  min={15}
                  max={120}
                  step={5}
                  formatValue={(v) => `${v} px`}
                  onChange={(v) =>
                    updateAirstrike(
                      { release: { ...air.release, spacing: v } },
                      { 'strike.spacing': v },
                    )
                  }
                />
                <SimpleSlider
                  id="simple-strike-power"
                  label="Bomb Blast Power"
                  value={strikeBlastPower}
                  min={15}
                  max={120}
                  step={5}
                  onChange={(v) =>
                    strikeUsesMines
                      ? updateAirstrike(
                          {
                            payload: {
                              ...air.payload,
                              mine: { ...air.payload.mine, damage: v },
                            },
                          },
                          { 'missile.explosion.power': v },
                        )
                      : setOverrides({ 'missile.explosion.power': v })
                  }
                />
                <SimpleSegmented
                  label="Payload Dropped"
                  value={strikeUsesMines ? 'mine' : 'missile'}
                  options={[
                    { value: 'missile', label: 'Standard Bombs' },
                    { value: 'mine', label: 'Drop Mines' },
                  ]}
                  onChange={(kind) =>
                    updateAirstrike({
                      payload: {
                        ...air.payload,
                        kind: kind === 'mine' ? 'mine' : 'missile',
                      },
                    })
                  }
                />
              </SimpleSection>
            )}

            {/* ---- OTHER RARE TYPES ---- */}
            {fireType !== 'power' &&
              fireType !== 'hitscan' &&
              fireType !== 'beam' &&
              fireType !== 'melee' &&
              fireType !== 'drop' &&
              fireType !== 'cursor' && (
                <SimpleSection
                  title="Special Weapon Type"
                  subtitle="This weapon uses a specialized donor format. Pick a template in Basics or open Advanced Mode to edit its custom record fields."
                >
                  <button
                    type="button"
                    onClick={onSwitchToAdvanced}
                    className="rounded-lg bg-forge-600 px-3 py-2 text-xs font-semibold text-white hover:bg-forge-700 cursor-pointer"
                  >
                    {__t('Open in Advanced Mode')}
                  </button>
                </SimpleSection>
              )}

            {/* ---- TURN RULES (SHARED) ---- */}
            <SimpleSection title="Turn Rules">
              <SimpleSlider
                id="simple-shots-turn"
                label="Shots per Turn"
                value={shotsPerTurn}
                min={1}
                max={5}
                step={1}
                onChange={(v) => setOverrides({ shots: v })}
              />
              <SimpleSlider
                id="simple-retreat"
                label="Run-Away Time"
                value={msToSec(retreatMs)}
                min={0}
                max={5}
                step={0.5}
                formatValue={formatSec}
                onChange={(sec) =>
                  setOverrides({ retreat_time: Math.round(sec * 1000) })
                }
              />
              <SimpleSwitch
                id="simple-ends-turn"
                label="Ends Your Turn After Firing"
                hint="Turn off to let the worm keep moving and pick another weapon."
                checked={endsTurn}
                onChange={(on) => setOverrides({ ends_turn: on })}
              />
            </SimpleSection>
          </>
        )}

        {/* ================= ART TAB (VISUAL SPRITE BUILDER) ================= */}
        {activeTab === 'art' && (
          <>
            <SimpleSection
              title="Held in Worm's Hand"
              subtitle="Upload a PNG of your weapon, then drag, rotate, and resize it directly on the worm."
            >
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => holdInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-forge-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-forge-700 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {project.hold.sheetPreview
                      ? __t('Replace Weapon Image')
                      : __t('Upload Weapon PNG')}
                  </span>
                </button>
                <input
                  ref={holdInputRef}
                  type="file"
                  accept="image/png,image/gif,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleHoldArtUpload(f);
                    e.target.value = '';
                  }}
                />

                {project.hold.enabled && (
                  <button
                    type="button"
                    onClick={() =>
                      updateHold({
                        enabled: false,
                        sheet: '',
                        sheetFile: undefined,
                        sheetPreview: undefined,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-600 hover:border-rose-400 hover:text-rose-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{__t('Use Default Art')}</span>
                  </button>
                )}
              </div>

              {project.hold.enabled ? (
                <div className="space-y-3">
                  <SpriteHoldGizmo
                    hold={project.hold}
                    basedOn={project.based_on}
                    onChangeHold={updateHold}
                  />

                  <SimpleSwitch
                    id="simple-hold-thrown"
                    label="Disappear From Hand When Fired"
                    hint="Turn on for thrown weapons like grenades. Turn off for launchers and guns."
                    checked={project.hold.thrown}
                    onChange={(thrown) =>
                      updateHold({
                        thrown,
                        keepWhileFiring: !thrown,
                        fireModeCustomized: true,
                      })
                    }
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-stone-300 bg-white/70 p-4 text-center dark:border-stone-700 dark:bg-stone-900/50">
                  <p className="text-xs font-medium text-stone-600 dark:text-stone-300">
                    {__t('Currently using the stock worm pose for this template.')}
                  </p>
                  <button
                    type="button"
                    onClick={() => updateHold({ enabled: true })}
                    className="mt-2 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:border-forge-500 hover:text-forge-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 cursor-pointer"
                  >
                    {__t('Open Visual Position Editor')}
                  </button>
                </div>
              )}
            </SimpleSection>

            {fireType === 'cursor' && (
              <SimpleSection
                title="Plane / Carrier Image"
                subtitle="Pick a stock aircraft or upload a PNG for the plane flying across the sky."
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => planeInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-forge-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-forge-700 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {air.plane.spriteMode === 'custom' && air.plane.sheet?.previewUrl
                        ? __t('Replace Plane PNG')
                        : __t('Upload Plane PNG')}
                    </span>
                  </button>
                  <input
                    ref={planeInputRef}
                    type="file"
                    accept="image/png,image/gif,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handlePlaneArtUpload(f);
                      e.target.value = '';
                    }}
                  />

                  {air.plane.spriteMode === 'custom' && (
                    <button
                      type="button"
                      onClick={() =>
                        updateAirstrike({
                          plane: {
                            ...air.plane,
                            spriteMode: 'stock',
                            sheet: undefined,
                          },
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-600 hover:border-rose-400 hover:text-rose-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{__t('Use Stock Plane')}</span>
                    </button>
                  )}
                </div>

                {air.plane.spriteMode === 'custom' && air.plane.sheet?.previewUrl ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3 rounded-xl border border-stone-200 bg-white/80 p-2.5 dark:border-stone-800 dark:bg-stone-900/60">
                      <img
                        src={air.plane.sheet.previewUrl}
                        alt={air.plane.sheet.fileName || __t('Custom plane sprite')}
                        className="h-12 w-16 rounded border border-stone-200 bg-stone-100 object-contain [image-rendering:pixelated] dark:border-stone-700 dark:bg-stone-950"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-stone-800 dark:text-stone-100">
                          {air.plane.sheet.fileName || __t('Custom Plane PNG')}
                        </div>
                        {air.plane.frames > 1 && (
                          <div className="text-[11px] text-stone-500 dark:text-stone-400">
                            {__t('{count} animation frames detected', {
                              count: air.plane.frames,
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    <SimpleSlider
                      id="simple-plane-scale"
                      label="Plane Size"
                      value={air.plane.scale}
                      min={0.4}
                      max={2.5}
                      step={0.1}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                      onChange={(scale) =>
                        updateAirstrike({
                          plane: { ...air.plane, scale },
                        })
                      }
                    />
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="simple-stock-plane"
                        className="text-xs font-semibold text-stone-700 dark:text-stone-300"
                      >
                        {__t('Stock Aircraft')}
                      </label>
                      <select
                        id="simple-stock-plane"
                        value={air.plane.stockSprite}
                        onChange={(e) =>
                          updateAirstrike({
                            plane: {
                              ...air.plane,
                              spriteMode: 'stock',
                              stockSprite: e.target.value,
                            },
                          })
                        }
                        className="w-full cursor-pointer rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
                      >
                        {STOCK_PLANE_SPRITES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {__t(s.label)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <SimpleSlider
                      id="simple-plane-scale"
                      label="Plane Size"
                      value={air.plane.scale}
                      min={0.4}
                      max={2.5}
                      step={0.1}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                      onChange={(scale) =>
                        updateAirstrike({
                          plane: { ...air.plane, scale },
                        })
                      }
                    />
                  </div>
                )}
              </SimpleSection>
            )}

            {(fireType === 'power' || fireType === 'cursor') && (
              <SimpleSection
                title="Flying Projectile Image"
                subtitle="Upload a picture for the rocket, bomb, or object flying through the air."
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => flightInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 shadow-xs transition-colors hover:border-forge-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {project.missileSprite.sheetPreview
                        ? __t('Replace Projectile PNG')
                        : __t('Upload Projectile PNG')}
                    </span>
                  </button>
                  <input
                    ref={flightInputRef}
                    type="file"
                    accept="image/png,image/gif,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFlightArtUpload(f);
                      e.target.value = '';
                    }}
                  />

                  {project.missileSprite.enabled && project.missileSprite.mode === 'custom' && (
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          missileSprite: {
                            ...project.missileSprite,
                            enabled: false,
                            mode: 'stock',
                            sheet: '',
                            sheetFile: undefined,
                            sheetPreview: undefined,
                          },
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-600 hover:border-rose-400 hover:text-rose-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{__t('Reset')}</span>
                    </button>
                  )}
                </div>

                {project.missileSprite.enabled && project.missileSprite.mode === 'custom' ? (
                  <div className="space-y-3">
                    <SpriteFlightGizmo
                      sheetPreview={project.missileSprite.sheetPreview}
                      frames={project.missileSprite.frames}
                      anim={project.missileSprite.anim}
                      spinRate={project.missileSprite.spinRate ?? 1}
                      scale={project.missileSprite.scale ?? 1}
                      globalSize={project.missileSprite.size ?? 1}
                      angle={project.missileSprite.angle ?? 0}
                      offsetX={project.missileSprite.offsetX ?? 0}
                      offsetY={project.missileSprite.offsetY ?? 0}
                      onChangeTransform={(patch) =>
                        onChange({
                          missileSprite: {
                            ...project.missileSprite,
                            enabled: true,
                            mode: 'custom',
                            ...patch,
                          },
                        })
                      }
                    />

                    {project.missileSprite.sheetPreview && project.missileSprite.frames > 1 && (
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">
                        {__t('{count} animation frames detected', {
                          count: project.missileSprite.frames,
                        })}
                      </div>
                    )}

                    <SimpleSegmented
                      label="How It Moves In Flight"
                      value={
                        project.missileSprite.anim === 'rotation'
                          ? 'rotation'
                          : project.missileSprite.anim === 'none'
                            ? 'none'
                            : 'track'
                      }
                      options={[
                        { value: 'track', label: 'Point Forward' },
                        { value: 'rotation', label: 'Spin', ctx: 'simple.flightAnim' },
                        { value: 'none', label: 'Stay Upright' },
                      ]}
                      onChange={(anim) =>
                        onChange({
                          missileSprite: {
                            ...project.missileSprite,
                            anim,
                            spin: anim === 'rotation',
                          },
                        })
                      }
                    />

                    {project.missileSprite.anim === 'rotation' && (
                      <SimpleSlider
                        id="simple-flight-spin-rate"
                        label="Spin Strength"
                        hint="Controls how fast the projectile spins through the air."
                        value={project.missileSprite.spinRate ?? 1}
                        min={0.2}
                        max={4.0}
                        step={0.1}
                        formatValue={(v) => `${v.toFixed(1)}x`}
                        presets={[
                          { label: 'Gentle', value: 0.5, ctx: 'simple.spin' },
                          { label: 'Normal', value: 1.0, ctx: 'simple.spin' },
                          { label: 'Fast', value: 2.0, ctx: 'simple.spin' },
                          { label: 'Turbo', value: 3.5, ctx: 'simple.spin' },
                        ]}
                        onChange={(spinRate) =>
                          onChange({
                            missileSprite: { ...project.missileSprite, spinRate },
                          })
                        }
                      />
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-stone-300 bg-white/70 p-4 text-center dark:border-stone-700 dark:bg-stone-900/50">
                    <p className="text-xs font-medium text-stone-600 dark:text-stone-300">
                      {__t('Currently using the stock projectile art for this template.')}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          missileSprite: {
                            ...project.missileSprite,
                            enabled: true,
                            mode: 'custom',
                          },
                        })
                      }
                      className="mt-2 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:border-forge-500 hover:text-forge-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 cursor-pointer"
                    >
                      {__t('Open Visual Projectile Editor')}
                    </button>
                  </div>
                )}
              </SimpleSection>
            )}
          </>
        )}

        {/* ================= EFFECTS TAB (UNCLE-FRIENDLY LUA LIBRARIES) ================= */}
        {activeTab === 'effects' && (
          <>
            {showTrail && (
              <SimpleSection
                title="Glowing Ribbon Trail"
                subtitle="Leaves a colored streak behind the flying projectile."
              >
                <SimpleSwitch
                  id="simple-trail-on"
                  label="Enable Glowing Trail"
                  checked={project.ribbonTrail.enabled}
                  onChange={(enabled) =>
                    onChange({
                      ribbonTrail: { ...project.ribbonTrail, enabled },
                    })
                  }
                />

                {project.ribbonTrail.enabled && (
                  <div className="space-y-3 rounded-xl border border-stone-200 bg-white/80 p-3 dark:border-stone-800 dark:bg-stone-900/60">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="simple-trail-color"
                        className="text-xs font-semibold text-stone-700 dark:text-stone-300"
                      >
                        {__t('Trail Color')}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="simple-trail-color"
                          type="color"
                          value={project.ribbonTrail.color || '#ff8800'}
                          onChange={(e) =>
                            onChange({
                              ribbonTrail: {
                                ...project.ribbonTrail,
                                color: e.target.value,
                                rainbow: false,
                              },
                            })
                          }
                          className="h-7 w-10 cursor-pointer rounded border border-stone-300 dark:border-stone-700"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ribbonTrail: {
                                ...project.ribbonTrail,
                                rainbow: !project.ribbonTrail.rainbow,
                              },
                            })
                          }
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                            project.ribbonTrail.rainbow
                              ? 'bg-forge-600 text-white'
                              : 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300'
                          }`}
                        >
                          {__t('Rainbow')}
                        </button>
                      </div>
                    </div>

                    <SimpleSlider
                      id="simple-trail-width"
                      label="Thickness"
                      value={project.ribbonTrail.coreWidth}
                      min={2}
                      max={24}
                      step={1}
                      formatValue={(v) => `${v} px`}
                      onChange={(coreWidth) =>
                        onChange({
                          ribbonTrail: {
                            ...project.ribbonTrail,
                            coreWidth,
                            glowWidth: Math.round(coreWidth * 2.5),
                          },
                        })
                      }
                    />

                    <SimpleSlider
                      id="simple-trail-len"
                      label="Trail Length"
                      value={project.ribbonTrail.max}
                      min={6}
                      max={40}
                      step={2}
                      onChange={(max) =>
                        onChange({
                          ribbonTrail: { ...project.ribbonTrail, max },
                        })
                      }
                    />
                  </div>
                )}
              </SimpleSection>
            )}

            {showExplosion && (
              <SimpleSection
                title="Custom Explosion Look"
                subtitle="Adds a dramatic shockwave ring, flash, or poison cloud when it detonates."
              >
                <SimpleSwitch
                  id="simple-exp-on"
                  label="Enable Custom Explosion"
                  checked={explosionFx.enabled}
                  onChange={(enabled) =>
                    onChange({
                      explosionEffect: { ...explosionFx, enabled },
                    })
                  }
                />

                {explosionFx.enabled && (
                  <div className="space-y-3 rounded-xl border border-stone-200 bg-white/80 p-3 dark:border-stone-800 dark:bg-stone-900/60">
                    <div className="grid grid-cols-2 gap-1.5">
                      {(Object.keys(EXPLOSION_PRESETS) as ExplosionPreset[]).map((key) => {
                        const preset = EXPLOSION_PRESETS[key];
                        const active = explosionFx.preset === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() =>
                              onChange({
                                explosionEffect: {
                                  ...explosionFx,
                                  ...preset.patch,
                                  preset: key,
                                  enabled: true,
                                },
                              })
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
                              active
                                ? 'border-forge-500 bg-forge-500/15 text-forge-800 dark:text-forge-200'
                                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'
                            }`}
                          >
                            {__t(preset.label)}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="simple-exp-color"
                        className="text-xs font-semibold text-stone-700 dark:text-stone-300"
                      >
                        {__t('Burst Color')}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="simple-exp-color"
                          type="color"
                          value={explosionFx.color || '#6496dc'}
                          onChange={(e) =>
                            onChange({
                              explosionEffect: { ...explosionFx, color: e.target.value },
                            })
                          }
                          className="h-7 w-10 cursor-pointer rounded border border-stone-300 dark:border-stone-700"
                        />
                        <button
                          type="button"
                          onClick={onTriggerExplosion}
                          className="rounded-md bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-500/30 dark:text-amber-200 cursor-pointer"
                        >
                          {__t('Preview Blast')}
                        </button>
                      </div>
                    </div>

                    <SimpleSlider
                      id="simple-exp-rad"
                      label="Visual Size"
                      value={explosionFx.radius}
                      min={12}
                      max={160}
                      step={4}
                      formatValue={(v) => `${v} px`}
                      onChange={(radius) =>
                        onChange({
                          explosionEffect: { ...explosionFx, radius },
                        })
                      }
                    />
                  </div>
                )}
              </SimpleSection>
            )}

            {(showDig || showRide || showStamp) && (
              <SimpleSection
                title="Special Tricks"
                subtitle="Fun one-click modifiers for your projectile."
              >
                {showDig && (
                  <div className="space-y-2">
                    <SimpleSwitch
                      id="simple-dig-land"
                      label="Tunnel Through Terrain"
                      hint="Carves a tunnel straight through hills as it flies."
                      checked={digLand.enabled}
                      onChange={(enabled) =>
                        onChange({
                          digLand: { ...digLand, enabled },
                        })
                      }
                    />
                    {digLand.enabled && (
                      <div className="pl-2">
                        <SimpleSlider
                          id="simple-dig-rad"
                          label="Tunnel Width"
                          value={digLand.radius}
                          min={6}
                          max={40}
                          step={2}
                          formatValue={(v) => `${v} px`}
                          onChange={(radius) =>
                            onChange({
                              digLand: { ...digLand, enabled: true, radius },
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                )}

                {showRide && (
                  <SimpleSegmented
                    label="Worm Movement Trick"
                    value={
                      !ownerRide.enabled
                        ? 'off'
                        : ownerRide.mode === 'teleport'
                          ? 'teleport'
                          : 'ride'
                    }
                    options={[
                      { value: 'off', label: 'Off' },
                      { value: 'ride', label: 'Ride Shot' },
                      { value: 'teleport', label: 'Teleport on Hit' },
                    ]}
                    onChange={(choice) => {
                      if (choice === 'off') {
                        onChange({
                          ownerRide: { ...ownerRide, enabled: false },
                        });
                      } else {
                        onChange({
                          ownerRide: {
                            ...ownerRide,
                            enabled: true,
                            mode: choice,
                          },
                        });
                      }
                    }}
                  />
                )}

                {showStamp && (
                  <SimpleSwitch
                    id="simple-stamp"
                    label="Stamp Projectile Into Terrain"
                    hint="Leaves your projectile picture permanently embedded into the landscape on hit."
                    checked={terrainStamp.enabled}
                    onChange={(enabled) =>
                      onChange({
                        terrainStamp: { ...terrainStamp, enabled },
                      })
                    }
                  />
                )}
              </SimpleSection>
            )}

            {(showLaunchSnd || showBlastSnd) && (
              <SimpleSection
                title="Custom Sounds (WAV)"
                subtitle="Upload your own sound effects to play when firing or exploding."
              >
                <div className="space-y-2">
                  {showLaunchSnd && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 dark:border-stone-800 dark:bg-stone-900">
                      <div className="flex min-w-0 items-center gap-2">
                        <Volume2 className="h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                            {__t('Launch Sound')}
                          </div>
                          <div className="truncate text-[11px] text-stone-500 dark:text-stone-400">
                            {customSounds.launchEnabled && customSounds.launch?.fileName
                              ? customSounds.launch.fileName
                              : __t('Default game sound')}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => launchSoundRef.current?.click()}
                          className="rounded-md bg-stone-100 px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-200 cursor-pointer"
                        >
                          {__t('Upload WAV')}
                        </button>
                        {customSounds.launchEnabled && (
                          <button
                            type="button"
                            onClick={() =>
                              onChange({
                                customSounds: {
                                  ...customSounds,
                                  launchEnabled: false,
                                  launch: undefined,
                                },
                              })
                            }
                            aria-label={__t('Remove launch sound')}
                            className="rounded-md p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <input
                        ref={launchSoundRef}
                        type="file"
                        accept=".wav,audio/wav"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleSoundUpload('launch', f);
                          e.target.value = '';
                        }}
                      />
                    </div>
                  )}

                  {showBlastSnd && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 dark:border-stone-800 dark:bg-stone-900">
                      <div className="flex min-w-0 items-center gap-2">
                        <Volume2 className="h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                            {__t('Explosion Sound')}
                          </div>
                          <div className="truncate text-[11px] text-stone-500 dark:text-stone-400">
                            {customSounds.explosionEnabled && customSounds.explosion?.fileName
                              ? customSounds.explosion.fileName
                              : __t('Default game sound')}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => blastSoundRef.current?.click()}
                          className="rounded-md bg-stone-100 px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-200 cursor-pointer"
                        >
                          {__t('Upload WAV')}
                        </button>
                        {customSounds.explosionEnabled && (
                          <button
                            type="button"
                            onClick={() =>
                              onChange({
                                customSounds: {
                                  ...customSounds,
                                  explosionEnabled: false,
                                  explosion: undefined,
                                },
                              })
                            }
                            aria-label={__t('Remove explosion sound')}
                            className="rounded-md p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <input
                        ref={blastSoundRef}
                        type="file"
                        accept=".wav,audio/wav"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleSoundUpload('explosion', f);
                          e.target.value = '';
                        }}
                      />
                    </div>
                  )}
                </div>
              </SimpleSection>
            )}
          </>
        )}
      </div>

      {/* Sticky Footer: Test Fire + Export + Advanced escape hatch */}
      <div
        className="shrink-0 border-t px-4 py-3 space-y-2"
        style={{
          backgroundColor: 'var(--wb-chrome)',
          borderColor: 'var(--wb-border)',
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onTriggerFire}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-900 transition-colors hover:bg-amber-500/25 dark:text-amber-200 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>{__t('Test Fire')}</span>
          </button>

          <button
            type="button"
            onClick={onExportZip}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-forge-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-forge-700 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{__t('Export Mod (.zip)')}</span>
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
          <span>{__t('Need emitters, sequences, or custom Lua?')}</span>
          <button
            type="button"
            onClick={onSwitchToAdvanced}
            className="font-semibold text-forge-700 hover:underline dark:text-forge-400 cursor-pointer"
          >
            {__t('Switch to Advanced')}
          </button>
        </div>
      </div>
    </aside>
  );
};
