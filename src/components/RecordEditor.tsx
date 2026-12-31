import React, { useMemo, useState } from 'react';
import {
  WeaponProject,
  CollisionMask,
  ClustletConfig,
  HomingKind,
  MissileAction,
  RoamActionConfig,
  DigActionConfig,
} from '../types/weapon';
import {
  ARMAGEDDON_METEOR_PREFIX,
  ARMAGEDDON_SUBTYPE,
  COLLISION_FLAGS,
  isArmageddonDonor,
  MISSILE_ANIM_HINT,
  MISSILE_ANIM_TYPES,
} from '../data/recordSchema';
import { StockSpriteInput, StockSpriteThumb } from './StockSpriteInput';
import { TRAIL_SPRITES } from '../data/stockSprites';
import {
  Code2,
  Crosshair,
  Plane,
  Wrench,
  Volume2,
  Sliders,
  HelpCircle,
  Navigation,
  Flame,
  Clock,
  CircleDot,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { bitActionOf, visibleRecordTabs, type RecordTabId } from '../data/recordTabs';
import { bitBuilderMode, primaryBuilderOn } from '../data/spriteBuilder';
import { mergeCollisionEffectConfig, supportsCollisionEffect } from '../data/collisionEffects';
import { fireSequenceMissileActive } from '../data/fireSequence';
import { FIRE_SUBTYPES, fireSubtypeLabel } from '../data/fireSubtypes';
import { PackSpriteUpload } from './PackSpriteUpload';
import { NumberInput, useNumberDraft } from './NumberInput';
import { MeleeCard } from './MeleeCard';
import { CanisterCard } from './CanisterCard';
import { AirstrikeCard } from './AirstrikeCard';
import { ArmageddonCard } from './ArmageddonCard';
import { BeamCard } from './BeamCard';
import { BeamPreBufferCard } from './BeamPreBufferCard';
import { ExplosionEffectCard } from './EffectsCards';
import { LuaFindings } from './LuaFindings';
import { checkLua, fixLockstepRng } from '../utils/luaCheck';
import { recordField } from '../utils/recordField';
import { supportsHerding } from '../data/herding';
import { t as __t, Rich, useLocale } from '../i18n';

type CollisionTargetKey = Exclude<keyof CollisionMask, 'extra_bits'>;

const COLLISION_TARGETS: { id: CollisionTargetKey; label: string; desc: string }[] = [
  { id: 'land', label: 'Terrain', desc: 'Solid map landscape' },
  { id: 'worms', label: 'All Worms', desc: 'Shortcut for standing, acting, jumping, and roping worms' },
  { id: 'worms_normal', label: 'Standing Worms', desc: 'Worms standing still or walking' },
  { id: 'worms_acting', label: 'Acting Worms', desc: 'Worms firing, swinging, or recovering' },
  { id: 'worms_jumping', label: 'Jumping Worms', desc: 'Worms mid-jump, backflipping, or using Jet Pack' },
  { id: 'worms_roping', label: 'Roping Worms', desc: 'Worms swinging on Ninja Rope or Bungee' },
  { id: 'worms_frozen', label: 'Frozen Worms', desc: 'Stationary frozen worms' },
  { id: 'worms_frozen_moving', label: 'Sliding Frozen', desc: 'Frozen worms sliding or falling' },
  { id: 'mines', label: 'Mines', desc: 'Live or dud proximity mines' },
  { id: 'crates', label: 'Crates', desc: 'Weapon, utility, and health crates' },
  { id: 'donor_cards', label: 'Donor Cards', desc: 'Dropped donor cards' },
  { id: 'graves', label: 'Graves', desc: 'Dead worm tombstones' },
  { id: 'missiles', label: 'Other Missiles', desc: 'Other airborne projectiles' },
  { id: 'arrows', label: 'Arrows', desc: 'Longbow arrows' },
  { id: 'objects', label: 'Drums & Objects', desc: 'Oil drums and physical scene objects' },
  { id: 'water', label: 'Water', desc: 'Water level at bottom of map' },
  { id: 'canisters', label: 'Canisters', desc: 'Legacy crate canisters' },
];

// `worms` is a native shortcut for ordinary movement groups. The engine rejects
// a mask that selects the shortcut and any individual group together.
const WORM_GROUP_KEYS = [
  'worms_normal',
  'worms_acting',
  'worms_jumping',
  'worms_roping',
  'worms_frozen',
  'worms_frozen_moving',
] as const;

const WORM_SHORTCUT_KEYS = WORM_GROUP_KEYS.filter(
  (key) => (COLLISION_FLAGS.worms & COLLISION_FLAGS[key]) !== 0
);

function toggleMaskValue(mask: CollisionMask, key: CollisionTargetKey): CollisionMask {
  const next: CollisionMask = { ...mask };
  const isChecked = !!next[key];
  if (key === 'worms') {
    if (isChecked) {
      delete next.worms;
    } else {
      for (const group of WORM_SHORTCUT_KEYS) delete next[group];
      next.worms = true;
    }
  } else if ((WORM_GROUP_KEYS as readonly string[]).includes(key)) {
    if (next.worms) {
      for (const group of WORM_SHORTCUT_KEYS) next[group] = true;
      delete next.worms;
    }
    next[key] = !isChecked;
  } else {
    next[key] = !isChecked;
  }
  return next;
}

const SPECIAL_SUBTYPES: { value: number; label: string }[] = [
  { value: 1, label: '1, Fire Punch' },
  { value: 2, label: '2, Baseball Bat' },
  { value: 8, label: '8, Pneumatic Drill' },
  { value: 12, label: '12, Parachute' },
  { value: 19, label: '19, Turn Utility' },
  { value: 23, label: '23, Jet Pack' },
  { value: 24, label: '24, Armageddon' },
  { value: 0, label: '0, Other / Inherited' },
];

const UTILITY_EFFECTS: { value: string; label: string }[] = [
  { value: 'low_gravity', label: 'Low Gravity' },
  { value: 'fast_walk', label: 'Fast Walk' },
  { value: 'laser_sight', label: 'Laser Sight' },
  { value: 'invisibility', label: 'Invisibility' },
  { value: 'damage_x2', label: 'Double Damage (x2)' },
  { value: 'crate_spy', label: 'Crate Spy' },
  { value: 'double_turn_time', label: 'Double Turn Time' },
  { value: 'crate_shower', label: 'Crate Shower' },
  { value: 'scripted', label: 'Custom Scripted (Lua)' },
];

const STOCK_MISSILE_SPRITES = [
  { id: '0', name: 'Hidden (Use Custom Sprite Builder)' },
  { id: 'bazooka', name: 'Bazooka Rocket' },
  { id: 'grenade', name: 'Grenade' },
  { id: 'cluster', name: 'Cluster Bomb' },
  { id: 'banana', name: 'Banana / Super Banana' },
  { id: 'mortar', name: 'Mortar Shell' },
  { id: 'homing', name: 'Homing Missile' },
  { id: 'pigeon', name: 'Homing Pigeon' },
  { id: 'sheep', name: 'Sheep' },
  { id: 'dynamite', name: 'Dynamite Stick' },
  { id: 'mine', name: 'Proximity Mine' },
  { id: 'petrolbm', name: 'Petrol Bomb' },
  { id: 'holy_grenade', name: 'Holy Hand Grenade' },
  { id: 'arrow', name: 'Bow Arrow' },
];

const DEFAULT_BIT_ROAM: RoamActionConfig = {
  walk_speed: 2,
  step_height: 4,
  terrain_offset: -10,
  edge_jump_angle_deg: 0,
  edge_jump_speed: 0,
  edge_jump_sound: 0,
  jump_angle_deg: 25,
  jump_speed: 6,
  jump_sound: 50,
  gas_start_delay_ms: 0,
  gas_poison_power: 0,
  gas_animal_sprite: 0,
  flight_1: 0,
  flight_2: 0,
  hits: { land: true, worms: true, mines: true, crates: true, water: true },
  flight_hits: { land: true, worms: true, mines: true, crates: true, water: true },
};

const DEFAULT_BIT_DIG: DigActionConfig = {
  sound: 90,
  dive_sprite: 0,
  sprite_1: 0,
  sprite_2: 0,
  sprite_3: 0,
};

interface RecordEditorProps {
  project: WeaponProject;
  bundleWeapons?: WeaponProject[];
  onChange: (updated: Partial<WeaponProject>) => void;
  activeSubTab: RecordTabId;
  onSelectSubTab: (tab: RecordTabId) => void;
  onOpenHoldBuilder?: () => void;
  onOpenFlightBuilder?: (role?: 'primary' | 'clusters') => void;
  hideToolbar?: boolean;
  hidePreview?: boolean;
  onFocusStage?: (preset?: 'stage' | 'worm' | 'targets' | 'sky' | 'pixel') => void;
}

export function buildTooltip(desc?: string, code?: string): string | undefined {
  const parts: string[] = [];
  if (desc) parts.push(__t(desc));
  if (code) parts.push(`Field: ${code}`);
  return parts.length > 0 ? parts.join('\n') : undefined;
}

export const TooltipLabel: React.FC<{
  label: string;
  code?: string;
  desc?: string;
  htmlFor?: string;
}> = ({ label, code, desc, htmlFor }) => {
  const tip = buildTooltip(desc, code);
  return (
    <div className="mb-1 flex items-center justify-between gap-1">
      <label
        htmlFor={htmlFor}
        className="truncate text-xs font-semibold text-stone-700 dark:text-stone-300 cursor-pointer"
        title={tip}
      >
        {__t(label)}
      </label>
      {tip && (
        <span
          tabIndex={0}
          role="tooltip"
          className="-m-1.5 shrink-0 cursor-help p-1.5 text-stone-400 transition-colors hover:text-stone-600 dark:hover:text-stone-200"
          title={tip}
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      )}
    </div>
  );
};

/**
 * The record pages' number box. The draft handling lives in `NumberInput.tsx`
 * so an emptied box never writes a `0` into the project; this is only the
 * larger unit-suffixed styling the workbench uses.
 */
export const UnitNumberInput: React.FC<
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
    unit?: string;
    value: number | string | undefined | null;
    onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
  }
> = ({ unit, className = '', value, onChange, onBlur, ...props }) => {
  const { shown, handleChange, handleBlur } = useNumberDraft(value, onChange, onBlur);
  if (!unit) {
    return (
      <input
        type="number"
        {...props}
        value={shown}
        onChange={handleChange}
        onBlur={handleBlur}
        className={`w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white ${className}`}
      />
    );
  }
  return (
    <div className="flex w-full items-stretch overflow-hidden rounded-lg border border-stone-200 bg-white focus-within:border-forge-500 focus-within:ring-2 focus-within:ring-forge-500 dark:border-stone-700 dark:bg-stone-900">
      <input
        type="number"
        {...props}
        value={shown}
        onChange={handleChange}
        onBlur={handleBlur}
        className={`min-w-0 flex-1 bg-transparent px-2.5 py-1.5 font-mono text-xs tabular-nums text-stone-900 focus:outline-hidden disabled:opacity-50 dark:text-white ${className}`}
      />
      <span className="pointer-events-none flex shrink-0 select-none items-center border-l border-stone-200 bg-stone-50 px-2 font-mono text-[11px] text-stone-500 dark:border-stone-700 dark:bg-stone-800/70 dark:text-stone-400">
        {unit}
      </span>
    </div>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  desc?: string;
  code?: string;
  icon?: React.ReactNode;
  right?: React.ReactNode;
}> = ({ title, desc, code, icon, right }) => {
  const tip = buildTooltip(desc, code);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2" title={tip}>
        <h3 className="flex items-center gap-1.5 font-heading text-sm font-semibold tracking-tight text-stone-900 dark:text-stone-100">
          {icon}
          <span>{title}</span>
        </h3>
        {tip && (
          <span
            tabIndex={0}
            role="tooltip"
            title={tip}
            className="-m-1.5 shrink-0 cursor-help p-1.5 text-stone-400 transition-colors hover:text-stone-600 dark:hover:text-stone-200"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      {right}
    </div>
  );
};

export const SubSectionTitle: React.FC<{
  title: string;
  desc?: string;
  code?: string;
  tone?: string;
  right?: React.ReactNode;
}> = ({ title, desc, code, tone = 'text-stone-800 dark:text-stone-200', right }) => {
  const tip = buildTooltip(desc, code);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className={`flex items-center gap-1.5 font-heading text-xs font-semibold tracking-tight ${tone}`} title={tip}>
        <span>{title}</span>
        {tip && (
          <span
            tabIndex={0}
            role="tooltip"
            title={tip}
            className="-m-1.5 shrink-0 cursor-help p-1.5 font-sans font-normal text-stone-400 transition-colors hover:text-stone-600 dark:hover:text-stone-200"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      {right}
    </div>
  );
};

const CheckboxCard: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  code?: string;
  desc?: string;
}> = ({ checked, onChange: onToggle, label, code, desc }) => {
  const tip = buildTooltip(desc, code);
  return (
    <label
      title={tip}
      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50/70 px-3 py-2 transition-colors hover:border-stone-300 dark:border-stone-800 dark:bg-stone-800/40 dark:hover:border-stone-700"
    >
      <span className="flex min-w-0 items-center gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onToggle(e.target.checked)}
          className="h-3.5 w-3.5 shrink-0 rounded text-forge-600 focus:ring-forge-500"
        />
        <span className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
          {label}
        </span>
      </span>
      {tip && (
        <span
          title={tip}
          className="-m-1.5 shrink-0 cursor-help p-1.5 text-stone-400 transition-colors hover:text-stone-600 dark:hover:text-stone-200"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      )}
    </label>
  );
};

export const RecordEditor: React.FC<RecordEditorProps> = ({
  project,
  bundleWeapons,
  onChange,
  activeSubTab,
  onSelectSubTab,
  onOpenHoldBuilder,
  onOpenFlightBuilder,
  hideToolbar = false,
  hidePreview = false,
  onFocusStage,
}) => {
  const [clusterView, setClusterView] = useState<'physics' | 'targets' | 'action' | 'sounds'>('physics');

  const body = project.body;
  const clustlet = body.clustlet;
  const isStrike = project.fireType === 'cursor' && !project.teleport;

  // 0 mines, 1 live worms, 2 missiles (PX calls 2 "general"). The native Worm
  // Strike reads only the flyover header, so its body tabs stay closed.
  const strikeMunitionRaw = isStrike ? recordField(project, 'strike.munition', 2) : 2;
  const strikeMunition =
    strikeMunitionRaw === 'mines'
      ? 0
      : strikeMunitionRaw === 'worms'
        ? 1
        : strikeMunitionRaw === 'missiles'
          ? 2
          : Number(strikeMunitionRaw);
  const isMineStrike = isStrike && strikeMunition === 0;
  const isWormStrike = isStrike && strikeMunition === 1;
  const isNativeMineStrike = isMineStrike && !project.airstrike?.enabled;

  const bitAction = bitActionOf(clustlet);

  const baseTabs = visibleRecordTabs(
    project.burst,
    bitAction,
    project.fireType,
    project.teleport,
    body.fuse,
    fireSequenceMissileActive(project),
    project.specialSubtype,
    !!project.canister,
    !!project.armageddon?.enabled
  );
  // A Worm Strike still uses the flyover header, but WA ignores the dropped
  // body (physics, action, burst, sprite). A native Mine Strike drops mines
  // using the shifted `mine.*` body (+0x50..+0x68), so missile action, burst
  // and sprite tabs do not apply there either. Keep hidden values in the
  // project so switching Munition Type back restores them.
  const visibleTabs = isWormStrike
    ? [
        ...(project.airstrike?.enabled
          ? []
          : baseTabs
              .filter((tab) => tab.id === 'missile')
              .map((tab) => ({
                ...tab,
                label: 'Strike Flyover',
                hint: 'Native Worm Strike flyover: count, spacing, drop speed, plane and sound',
              }))),
        ...baseTabs.filter((tab) => tab.id === 'airstrike' || tab.id === 'callbacks'),
      ]
    : isNativeMineStrike
      ? [
          ...baseTabs
            .filter((tab) => tab.id === 'missile')
            .map((tab) => ({
              ...tab,
              label: 'Strike & Mines',
              hint: 'Native Mine Strike flyover and dropped mine sensor, timers and blast',
            })),
          ...baseTabs.filter((tab) => tab.id === 'airstrike' || tab.id === 'callbacks'),
        ]
      : baseTabs;

  // Normalize any legacy or transitional tab id cleanly so panels never blank out.
  const normalizedTab: RecordTabId = (() => {
    if (activeSubTab === 'collisions') return 'action';
    if (activeSubTab === 'strike') return 'missile';
    if (activeSubTab.startsWith('burst')) return 'burst';
    return visibleTabs.some((t) => t.id === activeSubTab)
      ? activeSubTab
      : visibleTabs[0]?.id ?? 'missile';
  })();

  const updateBody = (patch: Partial<typeof body>) => {
    onChange({ body: { ...body, ...patch } });
  };

  const updateClustlet = (patch: Partial<typeof clustlet>) => {
    onChange({ body: { ...body, clustlet: { ...clustlet, ...patch } } });
  };

  const updateOverride = (path: string, value: any) => {
    const updated = { ...project.recordOverrides };
    if (value === undefined || value === '' || value === null) {
      delete updated[path];
    } else {
      updated[path] = value;
    }
    onChange({ recordOverrides: updated });
  };

  const updateOverrides = (patch: Record<string, any>) => {
    const updated = { ...project.recordOverrides };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === '' || value === null) delete updated[key];
      else updated[key] = value;
    }
    onChange({ recordOverrides: updated });
  };

  // What the record will hold once the bundle loads: the author's override, else
  // the donor's or the .wep's own value, else the fallback. Showing the fallback
  // instead made a field the template sets look unset, and the first edit wrote
  // that wrong value (a Grenade showed 100% launch power and empty bounce masks).
  const field = (path: string, fallback: unknown) => recordField(project, path, fallback);

  const endsOnContactMask: CollisionMask =
    field('missile.ends_on_contact', undefined) || {
      land: true,
      worms: true,
      mines: true,
      crates: true,
      water: true,
    };
  const bounceHitsMask: CollisionMask = field('missile.bounce.hits', undefined) || {};

  const toggleMaskTarget = (path: string, key: CollisionTargetKey, current: CollisionMask) => {
    updateOverride(path, toggleMaskValue(current, key));
  };

  // ---- Armageddon (special subtype 24) -----------------------------------
  const MP = ARMAGEDDON_METEOR_PREFIX;
  const isArmageddonWeapon =
    project.fireType === 'special' && project.specialSubtype === ARMAGEDDON_SUBTYPE;
  // The base template is the record the export claims, so it decides the
  // subtype; the Inventory Slot only places the weapon and does not.
  const armageddonSlot = isArmageddonDonor(project.based_on);
  const meteorAction: MissileAction = project.action ?? 'none';
  const meteorTrailOn = Boolean(field(`${MP}trail.enabled`, false));

  // Switching the meteor action writes the destination group in full: the
  // actions share the donor's record slab, so an unwritten slot would be read
  // back as another action's value.
  const setMeteorAction = (next: MissileAction) => {
    if (next === meteorAction) return;
    const recordOverrides = { ...project.recordOverrides };
    const fill = (rel: string, value: unknown) => {
      recordOverrides[`${MP}${next}.${rel}`] = value;
    };
    if (next === 'bounce') {
      fill('hits', {});
      fill('bounciness', 0);
      fill('max_bounces', 0);
      fill('terrain_keep_speed_pct', 75);
      fill('sound', 0);
      fill('contact_sides', 0);
      fill('extra_reverse_chance_pct', 0);
      fill('explosion.bias', 0);
      fill('explosion.push_pct', 100);
      fill('explosion.power', 0);
      fill('explosion.variation', 0);
    } else if (next === 'homing') {
      fill('sprite', 0);
      fill('animation', 0);
      fill('trail.sprite', 0);
      fill('trail.power', 0);
      fill('trail.speed', 0);
      fill('trail.bubbles_per_second', 0);
      fill('kind', 0);
      fill('arm', 0);
      fill('time', 5000);
    }
    onChange({ action: next, recordOverrides });
  };

  const inputClass =
    'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';
  const selectClass =
    'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

  const numField = (
    path: string,
    label: string,
    fallback: number,
    desc: string,
    opts: { min?: number; max?: number; step?: number; unit?: string; code?: string } = {}
  ) => (
    <div>
      <TooltipLabel label={label} code={opts.code ?? path} desc={desc} />
      <UnitNumberInput
        min={opts.min}
        max={opts.max}
        step={opts.step}
        value={field(path, fallback)}
        onChange={(e) => updateOverride(path, Number(e.target.value))}
        title={buildTooltip(desc, opts.code ?? path)}
        unit={opts.unit}
      />
    </div>
  );

  const animSelect = (
    value: number,
    onChangeValue: (next: number) => void,
    label: string,
    code: string,
    desc: string
  ) => (
    <div>
      <TooltipLabel label={label} code={code} desc={desc} />
      <select
        value={value}
        onChange={(e) => onChangeValue(Number(e.target.value))}
        title={buildTooltip(desc, code)}
        className={selectClass}
      >
        {!MISSILE_ANIM_TYPES.some((type) => type.value === value) && (
          <option value={value}>{value}, {__t('Custom / Inherited')}</option>
        )}
        {MISSILE_ANIM_TYPES.map((type) => (
          <option key={type.value} value={type.value}>
            {type.value}, {__t(type.label)}
          </option>
        ))}
      </select>
    </div>
  );

  const animField = (path: string, label: string, fallback: number) =>
    animSelect(
      Number(field(path, fallback)),
      (next) => updateOverride(path, next),
      label,
      path,
      MISSILE_ANIM_HINT
    );

  const bitAnimField = (
    key: 'animation' | 'homing_animation',
    label: string,
    code: string,
    fallback: number
  ) =>
    animSelect(
      Number((clustlet[key] as number | undefined) ?? fallback),
      (next) => updateClustlet({ [key]: next } as Partial<ClustletConfig>),
      label,
      code,
      MISSILE_ANIM_HINT
    );

  const herdField = (desc: string) => (
    <CheckboxCard
      checked={!!field('fires.herd', false)}
      onChange={(v) => updateOverride('fires.herd', v)}
      label={__t('Herding')}
      code="fires.herd"
      desc={desc}
    />
  );

  const firingSubtypeField = (idPrefix: string) => (
    <div>
      <TooltipLabel
        label={__t("Firing Animation")}
        code="fires.subtype"
        desc={__t("Selects the stock worm firing animation and sound (like a Minigun firing loop or Shotgun pump). Doesn't change projectile physics or custom held art.")}
        htmlFor={`${idPrefix}-subtype`}
      />
      <select
        id={`${idPrefix}-subtype`}
        value={String(project.specialSubtype ?? 0)}
        onChange={(e) => onChange({ specialSubtype: Number(e.target.value) })}
        title={buildTooltip(
          __t('Selects the stock worm firing animation and sound. It never changes projectile physics or custom held art.'),
          'fires.subtype'
        )}
        className={selectClass}
      >
        {fireSubtypeLabel(project.specialSubtype ?? 0) === null && (
          <option value={String(project.specialSubtype ?? 0)}>
            {project.specialSubtype ?? 0}, {__t('Custom / Inherited')}
          </option>
        )}
        {FIRE_SUBTYPES.map((entry) => (
          <option key={entry.value} value={entry.value}>
            {__t(entry.label)}
          </option>
        ))}
      </select>
    </div>
  );

  const roamNum = (
    key:
      | 'walk_speed'
      | 'step_height'
      | 'terrain_offset'
      | 'edge_jump_angle_deg'
      | 'edge_jump_speed'
      | 'edge_jump_sound'
      | 'jump_angle_deg'
      | 'jump_speed'
      | 'jump_sound'
      | 'gas_start_delay_ms'
      | 'gas_poison_power'
      | 'gas_animal_sprite'
      | 'flight_1'
      | 'flight_2',
    label: string,
    code: string,
    desc: string,
    opts: { min?: number; max?: number; step?: number; unit?: string } = {}
  ) => (
    <div>
      <TooltipLabel label={label} code={code} desc={desc} />
      <UnitNumberInput
        min={opts.min}
        max={opts.max}
        step={opts.step}
        value={project.roamConfig[key]}
        onChange={(e) =>
          onChange({ roamConfig: { ...project.roamConfig, [key]: Number(e.target.value) } })
        }
        title={buildTooltip(desc, code)}
        unit={opts.unit}
      />
    </div>
  );

  const renderMaskGrid = (
    isSelected: (key: CollisionTargetKey) => boolean,
    onToggle: (key: CollisionTargetKey) => void
  ) => (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
      {COLLISION_TARGETS.map((flag) => {
        const isChecked = isSelected(flag.id);
        const tip = buildTooltip(flag.desc, flag.id);
        return (
          <label
            key={flag.id}
            title={tip}
            className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1.5 transition-colors ${
              isChecked
                ? 'border-forge-500/60 bg-forge-50/70 font-semibold text-stone-900 dark:border-forge-500/40 dark:bg-forge-950/30 dark:text-stone-100'
                : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 dark:border-stone-800 dark:bg-stone-900/60 dark:text-stone-400 dark:hover:border-stone-700'
            }`}
          >
            <input
              type="checkbox"
              checked={isChecked}
              onChange={() => onToggle(flag.id)}
              className="h-3.5 w-3.5 shrink-0 rounded text-forge-600 focus:ring-forge-500"
            />
            <span className="truncate text-[11px]">{__t(flag.label)}</span>
          </label>
        );
      })}
    </div>
  );

  const roamMaskGrid = (key: 'hits' | 'flight_hits', mask: CollisionMask) =>
    renderMaskGrid(
      (id) => !!mask[id],
      (id) =>
        onChange({
          roamConfig: {
            ...project.roamConfig,
            [key]: toggleMaskValue(mask, id),
          },
        })
    );

  const bitNum = (
    key: keyof ClustletConfig,
    label: string,
    code: string,
    fallback: number,
    desc: string,
    opts: { min?: number; max?: number; step?: number; unit?: string } = {}
  ) => (
    <div>
      <TooltipLabel label={label} code={code} desc={desc} />
      <UnitNumberInput
        min={opts.min}
        max={opts.max}
        step={opts.step}
        value={(clustlet[key] as number | undefined) ?? fallback}
        onChange={(e) =>
          updateClustlet({ [key]: Number(e.target.value) } as Partial<ClustletConfig>)
        }
        title={buildTooltip(desc, code)}
        unit={opts.unit}
      />
    </div>
  );

  const bitMaskGrid = (key: 'ends_on_contact' | 'bounce_hits', mask?: CollisionMask) => {
    const current = mask ?? {};
    return renderMaskGrid(
      (id) => !!current[id],
      (id) =>
        updateClustlet({
          [key]: toggleMaskValue(current, id),
        } as Partial<ClustletConfig>)
    );
  };

  const bitRoamNum = (
    key: keyof RoamActionConfig,
    label: string,
    code: string,
    desc: string,
    opts: { min?: number; max?: number; step?: number; unit?: string } = {}
  ) => {
    const r = clustlet.roam ?? DEFAULT_BIT_ROAM;
    return (
      <div>
        <TooltipLabel label={label} code={code} desc={desc} />
        <UnitNumberInput
          min={opts.min}
          max={opts.max}
          step={opts.step}
          value={(r[key] as number | undefined) ?? 0}
          onChange={(e) =>
            updateClustlet({
              roam: { ...r, [key]: Number(e.target.value) },
            } as Partial<ClustletConfig>)
          }
          title={buildTooltip(desc, code)}
          unit={opts.unit}
        />
      </div>
    );
  };

  const bitRoamMaskGrid = (key: 'hits' | 'flight_hits') => {
    const r = clustlet.roam ?? DEFAULT_BIT_ROAM;
    const mask = r[key] ?? {};
    return renderMaskGrid(
      (id) => !!mask[id],
      (id) =>
        updateClustlet({
          roam: { ...r, [key]: toggleMaskValue(mask, id) },
        } as Partial<ClustletConfig>)
    );
  };

  const bitDigNum = (
    key: keyof DigActionConfig,
    label: string,
    code: string,
    desc: string,
    opts: { min?: number; max?: number; step?: number; unit?: string } = {}
  ) => {
    const d = clustlet.dig ?? DEFAULT_BIT_DIG;
    return (
      <div>
        <TooltipLabel label={label} code={code} desc={desc} />
        <UnitNumberInput
          min={opts.min}
          max={opts.max}
          step={opts.step}
          value={(d[key] as number | undefined) ?? 0}
          onChange={(e) =>
            updateClustlet({
              dig: { ...d, [key]: Number(e.target.value) },
            } as Partial<ClustletConfig>)
          }
          title={buildTooltip(desc, code)}
          unit={opts.unit}
        />
      </div>
    );
  };

  const maskGrid = (path: string, mask: CollisionMask) =>
    renderMaskGrid(
      (id) => !!mask[id],
      (id) => toggleMaskTarget(path, id, mask)
    );

  const tabWhisper = (id: RecordTabId): string | null => {
    if (id === 'airstrike' && project.airstrike?.enabled) {
      return __t('on');
    }
    if (id === 'action' && project.action && project.action !== 'none') {
      return __t(project.action);
    }
    if (id === 'burst' && project.burst && project.burst !== 'nothing') {
      return __t(project.burst);
    }
    if (id === 'callbacks' && project.enableCustomLua) {
      return __t('on');
    }
    return null;
  };

  const bitActionTitle =
    bitAction === 'none'
      ? __t('Impact')
      : bitAction === 'bounce'
        ? __t('Bounce')
        : bitAction === 'homing'
          ? __t('Homing')
          : bitAction === 'roam'
            ? __t('Roam')
            : __t('Dig');

  return (
    <section
      aria-label={__t("Weapon Mechanics Workbench")}
      className={
        hideToolbar
          ? 'overflow-hidden bg-transparent'
          : 'overflow-hidden rounded-xl border border-stone-200/90 bg-white dark:border-stone-800 dark:bg-stone-900'
      }
    >
      {/* Unified Armory Workbench Toolbar */}
      {!hideToolbar && (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 bg-stone-50/70 px-3 dark:border-stone-800 dark:bg-stone-950/50">
        <div
          className="flex flex-wrap items-center gap-1"
          role="tablist"
          aria-label={__t("Weapon mechanics sections")}
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const active = normalizedTab === tab.id;
            const whisper = tabWhisper(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={__t(tab.hint)}
                onClick={() => onSelectSubTab(tab.id)}
                className={`relative inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-stone-950 dark:text-white'
                    : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active
                      ? 'text-forge-600 dark:text-forge-400'
                      : 'text-stone-400 dark:text-stone-500'
                  }`}
                  aria-hidden="true"
                />
                <span>{__t(tab.label)}</span>
                {whisper && (
                  <span className="font-mono text-[10px] font-medium capitalize text-forge-600 dark:text-forge-400">
                    · {whisper}
                  </span>
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-forge-600 dark:bg-forge-400"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Dropped Weapon Mode Switcher (Proximity Mine vs Timed Dynamite) */}
        {project.fireType === 'drop' && (
          <div className="my-1.5 inline-flex items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-100 p-0.5 dark:border-stone-700 dark:bg-stone-900">
            <button
              type="button"
              onClick={() => updateBody({ fuse: false, fuse_time_ms: 0 })}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !body.fuse
                  ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              <CircleDot className={`h-3 w-3 ${!body.fuse ? 'text-forge-600 dark:text-forge-400' : ''}`} aria-hidden="true" />
              <span>{__t("Proximity Mine")}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                updateBody({
                  fuse: true,
                  fuse_time_ms: body.fuse_time_ms > 0 ? body.fuse_time_ms : 5000,
                })
              }
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                body.fuse
                  ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              <Clock className={`h-3 w-3 ${body.fuse ? 'text-forge-600 dark:text-forge-400' : ''}`} aria-hidden="true" />
              <span>{__t("Timed Dynamite")}</span>
            </button>
          </div>
        )}
      </div>
      )}

      {/* Compact Dropped Weapon Mode Switcher when hosted without outer toolbar */}
      {hideToolbar && project.fireType === 'drop' && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-stone-200/80 bg-stone-50/70 px-3 py-1.5 dark:border-stone-800 dark:bg-stone-950/40">
          <span className="text-[11px] font-semibold text-stone-600 dark:text-stone-300">{__t("Dropped Mode")}</span>
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-100 p-0.5 dark:border-stone-700 dark:bg-stone-900">
            <button
              type="button"
              onClick={() => updateBody({ fuse: false, fuse_time_ms: 0 })}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                !body.fuse
                  ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              <CircleDot className={`h-3 w-3 ${!body.fuse ? 'text-forge-600 dark:text-forge-400' : ''}`} aria-hidden="true" />
              <span>{__t("Proximity Mine")}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                updateBody({
                  fuse: true,
                  fuse_time_ms: body.fuse_time_ms > 0 ? body.fuse_time_ms : 5000,
                })
              }
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                body.fuse
                  ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              <Clock className={`h-3 w-3 ${body.fuse ? 'text-forge-600 dark:text-forge-400' : ''}`} aria-hidden="true" />
              <span>{__t("Timed Dynamite")}</span>
            </button>
          </div>
        </div>
      )}

      {/* PANEL 0: Airstrike Takeover (cursor air strikes) */}
      {normalizedTab === 'airstrike' && (
        <div className={hideToolbar ? '' : 'p-4 sm:p-5'}>
          <AirstrikeCard
            project={project}
            onChange={onChange}
            hidePreview={hidePreview}
            onFocusStage={onFocusStage ? () => onFocusStage('sky') : undefined}
          />
        </div>
      )}

      {/* PANEL 0B: Beam / Ray / Cone Weapon */}
      {normalizedTab === 'beam' && (
        <div className={hideToolbar ? '' : 'p-4 sm:p-5'}>
          <BeamCard
            project={project}
            onChange={onChange}
            onOpenHoldBuilder={onOpenHoldBuilder}
            onOpenTab={onSelectSubTab}
            hidePreview={hidePreview}
            onFocusStage={onFocusStage ? () => onFocusStage('stage') : undefined}
          />
        </div>
      )}

      {/* PANEL 0C: Pre-Buffer Beam */}
      {normalizedTab === 'beam_prebuffer' && (
        <div className={hideToolbar ? '' : 'p-4 sm:p-5'}>
          <BeamPreBufferCard
            project={project}
            onChange={onChange}
            hidePreview={hidePreview}
            onFocusStage={onFocusStage ? () => onFocusStage('worm') : undefined}
          />
        </div>
      )}

      {/* PANEL 0D: Beam Impact Explosion Spawner */}
      {normalizedTab === 'beam_explosion' && (
        <div className={hideToolbar ? '' : 'p-4 sm:p-5'}>
          <ExplosionEffectCard
            project={project}
            onChange={onChange}
            hidePreview={hidePreview}
            onFocusStage={onFocusStage ? () => onFocusStage('targets') : undefined}
          />
        </div>
      )}

      {/* PANEL 1: Physics & Blast (or Strike & Bombs) */}
      {normalizedTab === 'missile' && (
        <div className="p-4 sm:p-5 space-y-5">
          {isStrike && project.airstrike?.enabled ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-forge-200 bg-forge-50/70 px-3.5 py-2.5 text-xs text-forge-900 dark:border-forge-800/60 dark:bg-forge-950/30 dark:text-forge-200">
              <span>
<Rich text="<strong>Lua Airstrike Takeover</strong> owns the flyover, aircraft art, and drop cadence." />
                {isWormStrike
                  ? 'The native Worm Strike body is ignored; configure the takeover payload on the Airstrike tab.'
                  : (project.airstrike.payload?.kind ?? 'missile') === 'missile'
                    ? 'The physics and blast controls below configure the launched projectile sub-table.'
                    : `Current payload is "${project.airstrike.payload?.kind}" (the bomb physics below apply only when payload kind is Missile).`}
              </span>
              <button
                type="button"
                onClick={() => onSelectSubTab('airstrike')}
                className="shrink-0 cursor-pointer rounded-md border border-forge-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-forge-700 hover:bg-forge-50 dark:border-forge-700 dark:bg-stone-900 dark:text-forge-300"
              >{__t("Open Airstrike")}</button>
            </div>
          ) : isStrike ? (
            <div className="space-y-3.5 border-b border-stone-200/80 pb-5 dark:border-stone-800">
              <SectionHeader
                title={__t("Air Strike Flyover")}
                code="strike"
                icon={<Plane className="h-4 w-4 text-forge-500" aria-hidden="true" />}
                desc={__t("Native WA aircraft pass and drop pattern. For custom speed curves, strafing, multi-part planes, or full missile effects, switch to the Airstrike tab.")}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {numField('strike.count', 'Munitions Dropped', 5, 'Number of bombs, mines, or worms released across the flyover.', { min: 0, max: 50 })}
                <div>
                  <TooltipLabel
                    label={__t("Munition Type")}
                    code="strike.munition"
                    desc={__t("Whether the aircraft drops proximity Mines, live Worms, or falling Missiles (PX calls the last one General).")}
                  />
                  <select
                    value={String(strikeMunition)}
                    onChange={(e) => updateOverride('strike.munition', Number(e.target.value))}
                    className={selectClass}
                  >
                    <option value="0">{__t("Mines")}</option>
                    <option value="1">{__t("Worms")}</option>
                    <option value="2">{__t("Missiles")}</option>
                  </select>
                </div>
                <StockSpriteInput
                  id="strike-plane"
                  label={__t("Plane Sprite ID")}
                  code="strike.plane"
                  numeric
                  placeholder="86"
                  value={field('strike.plane', 86)}
                  onChange={(v) => {
                    if (v === '') {
                      updateOverride('strike.plane', undefined);
                      return;
                    }
                    const n = Number(v);
                    if (Number.isFinite(n)) updateOverride('strike.plane', n);
                  }}
                  desc={__t("Stock sprite ID or name of the aircraft (default 86).")}
                />
                {numField('strike.spacing', 'Drop Spacing', 0, 'Distance between consecutive dropped munitions.')}
                {numField('strike.munition_speed', 'Drop Forward Speed', 0, 'Horizontal speed multiplier inherited from the aircraft.', { step: 0.01 })}
                {numField('strike.plane_sound', 'Plane Sound ID', 0, 'Native sound ID played for the flyover aircraft.')}
              </div>
              <PackSpriteUpload
                project={project}
                onChange={onChange}
                slot="strike_plane"
                label={__t("Aircraft Plane Sheet")}
                code="plane"
                hint={__t("Optional pack PNG replacing the flyover plane (top-level plane claim key, as in PX SetSpriteOverride 704 / Banana Express).")}
              />
              {isWormStrike && (
                <p className="rounded-lg border border-amber-200 bg-amber-50/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
{__t("Worm Strike drops live worms, so WA does not read the dropped-bomb record body. Only the flyover fields above are used; physics, action, burst and sprite controls do not apply.")}
                </p>
              )}
            </div>
          ) : null}

          {/* A native Mine Strike drops proximity mines from the shifted mine body
              (+0x50..+0x68), not missile physics, action, burst or sprite fields. */}
          {isNativeMineStrike && (
            <div className="space-y-4">
              <SectionHeader
                title={__t("Dropped Mine Setup")}
                code="mine"
                icon={<Wrench className="h-4 w-4 text-forge-500" aria-hidden="true" />}
                desc={__t("Detection radius, arming delay, trigger fuse, blast power, and sensor targets for mines dropped by this strike (shifted +0x50..+0x68).")}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <TooltipLabel label={__t("Detection Radius")} code="mine.proximity" desc={__t("Trigger radius in pixels around each armed mine.")} />
                  <UnitNumberInput
                    min={0}
                    max={150}
                    value={body.proximity ?? 48}
                    onChange={(e) => updateBody({ proximity: Number(e.target.value) })}
                    unit="px"
                  />
                </div>
                <div>
                  <TooltipLabel label={__t("Arming Delay")} code="mine.arm" desc={__t("Arming field on the shifted mine body (stock Mine Strike uses 5; placed Mine uses 4000 ms).")} />
                  <UnitNumberInput
                    min={0}
                    step={1}
                    value={body.arm_delay_ms ?? 5}
                    onChange={(e) => updateBody({ arm_delay_ms: Number(e.target.value) })}
                    unit="ms"
                  />
                </div>
                <div>
                  <TooltipLabel label={__t("Trigger Fuse")} code="mine.fuse" desc={__t("Countdown beep duration after tripping before detonation.")} />
                  <UnitNumberInput
                    min={0}
                    step={250}
                    value={body.trigger_delay_ms ?? 3000}
                    onChange={(e) => updateBody({ trigger_delay_ms: Number(e.target.value) })}
                    unit="ms"
                  />
                </div>
                <div>
                  <TooltipLabel label={__t("Blast Power")} code="mine.explosion.power" desc={__t("Maximum damage and terrain crater radius.")} />
                  <UnitNumberInput
                    min={0}
                    max={500}
                    value={body.damage ?? 50}
                    onChange={(e) => updateBody({ damage: Number(e.target.value) })}
                    unit="dmg"
                  />
                </div>
                {numField('mine.explosion.push_pct', 'Mine Knockback', 100, 'Knockback percentage of the mine blast.', { min: 0, max: 400, unit: '%' })}
                {numField('mine.explosion.bias', 'Mine Blast Bias', 50, 'Vertical elevation bias for the mine explosion.')}
              </div>

              <div className="space-y-2 border-t border-stone-200/80 pt-4 dark:border-stone-800">
                <SubSectionTitle
                  title={__t("Sensor Triggers On")}
                  code="mine.detects"
                  desc={__t("Entities that trip each dropped mine's proximity sensor.")}
                />
                {maskGrid('mine.detects', (field('mine.detects', undefined) || {}) as CollisionMask)}
              </div>

              <p className="rounded-lg border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-stone-600 dark:border-stone-800 dark:bg-stone-900/40 dark:text-stone-400">
                {__t("Mine Strike uses the shifted mine.* body instead of missile.* physics, action, burst, or sprite settings. Switch Munition Type to Missiles to edit falling bomb physics.")}
              </p>
            </div>
          )}

          {/* The native Worm Strike ignores the dropped body and Mine Strike uses
              the mine.* controls above. Keep missile values in the project so
              switching back to Missiles restores them. */}
          {!isWormStrike && !isNativeMineStrike && (
            <>
          <div className="space-y-3.5">
            <SectionHeader
              title={isStrike ? __t('Dropped Bomb Physics & Blast') : __t('Physics & Blast')}
              code="missile"
              desc={__t("Core ballistic physics, fuse timers, blast damage, knockback, and launch settings.")}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {supportsHerding(project)
                ? herdField(__t('Places 1 to 5 bodies from one use. The herd keys pick the count and the HUD shows it.'))
                : firingSubtypeField('missile')}

              {(project.fireType === 'power' || project.fireType === 'drop') && (
                <div>
                  <TooltipLabel
                    label={__t("Launch Power")}
                    code="fires.launch_power_pct"
                    desc={__t("Preset launch speed multiplier. Set to 0 to charge power manually with Space (Bazooka style); values above 100% are allowed.")}
                    htmlFor="fire-launch-power"
                  />
                  <UnitNumberInput
                    id="fire-launch-power"
                    min={0}
                    max={400}
                    value={field('fires.launch_power_pct', 100)}
                    onChange={(e) =>
                      updateOverride('fires.launch_power_pct', Number(e.target.value))
                    }
                    title={buildTooltip(
                      __t('Preset launch speed multiplier. 0 enables holding Space to charge power.'),
                      'fires.launch_power_pct'
                    )}
                    unit="%"
                  />
                </div>
              )}

              <div>
                <TooltipLabel
                  label={__t("Blast Power")}
                  code="missile.explosion.power"
                  desc={__t("Controls both maximum damage and terrain crater radius.")}
                  htmlFor="missile-blast-power"
                />
                <UnitNumberInput
                  id="missile-blast-power"
                  min={0}
                  max={500}
                  value={body.damage}
                  onChange={(e) => updateBody({ damage: Number(e.target.value) })}
                  title={buildTooltip(__t('Controls both maximum damage and terrain crater radius.'), 'missile.explosion.power')}
                  unit="dmg"
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Knockback Force")}
                  code="missile.explosion.push_pct"
                  desc={__t("Explosion push force percentage. 100% is normal knockback; 0% removes push while keeping damage.")}
                  htmlFor="missile-push-pct"
                />
                <UnitNumberInput
                  id="missile-push-pct"
                  min={0}
                  max={400}
                  value={field('missile.explosion.push_pct', 100)}
                  onChange={(e) => updateOverride('missile.explosion.push_pct', Number(e.target.value))}
                  title={buildTooltip(__t('Explosion push force percentage (0% removes knockback).'), 'missile.explosion.push_pct')}
                  unit="%"
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Gravity")}
                  code="missile.gravity_pct"
                  desc={__t("Downward gravity multiplier during flight. 100% is normal WA gravity; Moon Grenade uses 35%.")}
                  htmlFor="missile-gravity-pct"
                />
                <UnitNumberInput
                  id="missile-gravity-pct"
                  min={-200}
                  max={500}
                  value={body.gravity_pct}
                  onChange={(e) => updateBody({ gravity_pct: Number(e.target.value) })}
                  title={buildTooltip(__t('Gravity multiplier (100% = normal, 35% = Moon Grenade).'), 'missile.gravity_pct')}
                  unit="%"
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Wind Sensitivity")}
                  code="missile.wind_pct"
                  desc={__t("How strongly wind drifts the projectile. Bazooka uses 100%, Grenade uses 0%.")}
                  htmlFor="missile-wind-pct"
                />
                <UnitNumberInput
                  id="missile-wind-pct"
                  min={0}
                  max={300}
                  value={body.wind_pct}
                  onChange={(e) => updateBody({ wind_pct: Number(e.target.value) })}
                  title={buildTooltip(__t('Wind response (100% = Bazooka, 0% = Grenade).'), 'missile.wind_pct')}
                  unit="%"
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Fuse Timer")}
                  code="missile.fuse"
                  desc={__t("Milliseconds until detonation. Set to 0 for impact detonation.")}
                  htmlFor="missile-fuse"
                />
                <UnitNumberInput
                  id="missile-fuse"
                  min={0}
                  step={500}
                  value={body.fuse_time_ms}
                  onChange={(e) =>
                    updateBody({ fuse_time_ms: Number(e.target.value), fuse: Number(e.target.value) > 0 })
                  }
                  title={buildTooltip(__t('Milliseconds until detonation (0 = explode on impact).'), 'missile.fuse')}
                  unit="ms"
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Visible Countdown")}
                  code="missile.countdown"
                  desc={__t("Separate countdown shown above the projectile; interaction with Fuse Timer depends on the base weapon.")}
                  htmlFor="missile-countdown"
                />
                <UnitNumberInput
                  id="missile-countdown"
                  min={0}
                  step={500}
                  value={body.countdown_ms}
                  onChange={(e) => updateBody({ countdown_ms: Number(e.target.value) })}
                  title={buildTooltip(__t('Countdown displayed above the projectile.'), 'missile.countdown')}
                  unit="ms"
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Flight Speed")}
                  code="missile.speed_pct"
                  desc={__t("Initial projectile launch speed percentage (100% is default).")}
                  htmlFor="missile-speed-pct"
                />
                <UnitNumberInput
                  id="missile-speed-pct"
                  min={10}
                  max={400}
                  value={field('missile.speed_pct', 100)}
                  onChange={(e) => updateOverride('missile.speed_pct', Number(e.target.value))}
                  title={buildTooltip(__t('Initial projectile speed percentage.'), 'missile.speed_pct')}
                  unit="%"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-stone-200/80 pt-3.5 dark:border-stone-800">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <CheckboxCard
                checked={!!field('missile.explode_on_space', false)}
                onChange={(v) => updateOverride('missile.explode_on_space', v)}
                label={__t("Detonate on Space")}
                code="missile.explode_on_space"
                desc={__t("Allows triggering detonation mid-flight by pressing Space (Super Banana Bomb style).")}
              />
              <CheckboxCard
                checked={!!field('missile.alarm_worms', false)}
                onChange={(v) => updateOverride('missile.alarm_worms', v)}
                label={__t("Panic Nearby Worms")}
                code="missile.alarm_worms"
                desc={__t("Nearby worms gasp and cower shortly before the timed explosion goes off.")}
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t("Blast Shaping & Random Motion")}
              desc={__t("Less common native fields. Left alone they keep the value the template or .wep already carries.")}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {numField('missile.explosion.bias', 'Blast Bias', 0, 'Vertical elevation bias of the main explosion.')}
              {numField('missile.explosion.variation', 'Damage Randomness', 0, 'Random variation applied to explosion damage.')}
              {numField('missile.random_motion', 'Random Flight Wobble', 0, 'Native random-motion parameter (depends on base weapon).')}
              {numField('missile.collision_shape', 'Collision Outline', 0, 'Numeric physical clearance preset; keep inherited unless tested.')}
            </div>
          </div>

          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle title={__t("Pre-Explosion Warning Sound")} code="missile.explosion_sound" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
              <CheckboxCard
                checked={!!field('missile.explosion_sound.enabled', false)}
                onChange={(v) => updateOverride('missile.explosion_sound.enabled', v)}
                label={__t("Play Warning Sound")}
                code="missile.explosion_sound.enabled"
                desc={__t("Plays a sound shortly before a timed explosion goes off.")}
              />
              {numField('missile.explosion_sound.sound', 'Sound ID', 0, 'Native sound ID (0 = none).')}
              {numField('missile.explosion_sound.before', 'Lead Time', 0, 'Milliseconds before detonation to play the sound.', { step: 50, unit: 'ms' })}
            </div>
          </div>
            </>
          )}
        </div>
      )}

      {/* PANEL 2: Missile Action + Collision Targets */}
      {normalizedTab === 'action' && (
        <div className="p-4 sm:p-5 space-y-5">
          <div className="space-y-3.5">
            <SectionHeader
              title={__t("Flight Behaviour")}
              code="missile.action"
              desc={__t("Controls how the projectile moves during flight. Only one action can be active at a time.")}
            />

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
              {(
                [
                  { id: 'none', label: 'Direct Flight', desc: 'Standard ballistic arc; explodes on impact or fuse (Bazooka style).' },
                  { id: 'bounce', label: 'Bounce', desc: 'Bounces off terrain and targets (Grenade, Banana Bomb).' },
                  { id: 'homing', label: 'Homing', desc: 'Steers toward or locks onto the target cursor mid-flight.' },
                  { id: 'roam', label: 'Roam', desc: 'Walks, jumps, or flies along terrain (Sheep, Skunk).' },
                  { id: 'dig', label: 'Dig', desc: 'Burrows through solid land instead of stopping at the surface (Mole Bomb).' },
                ] as const
              ).map((act) => {
                const isSelected = (project.action || 'none') === act.id;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onChange({ action: act.id })}
                    title={buildTooltip(act.desc, act.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-center text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/40 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                    }`}
                  >
                    {__t(act.label)}
                  </button>
                );
              })}
            </div>

            {project.collisionEffect?.enabled &&
              supportsCollisionEffect(project) &&
              mergeCollisionEffectConfig(project.collisionEffect).scope !== 'clusters' &&
              project.action !== 'bounce' && (
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
                  {__t('Impact effect is enabled: export sets action = "bounce", max_bounces, and contact_sides = 31.')}
                </div>
              )}

            {(!project.action || project.action === 'none') && (
              <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500 dark:bg-stone-950/40 dark:text-stone-400">
{__t("Unguided ballistic arc, detonates immediately on impact or when the fuse expires.")}
              </p>
            )}

            {project.action === 'bounce' && (
              <div className="space-y-4 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                <SubSectionTitle title={__t("Bounce Settings")} code="missile.bounce" />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <TooltipLabel
                        label={__t("Bounciness")}
                        code="missile.bounce.bounciness"
                        desc={__t("Extra elasticity above a standard Grenade (0 = Grenade, 60 = Banana Bomb, 80 = Super Banana).")}
                      />
                      <span className="mb-1 font-mono font-bold tabular-nums text-forge-600 dark:text-forge-400">
                        {body.bounce_pct}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={body.bounce_pct}
                      onChange={(e) => updateBody({ bounce_pct: Number(e.target.value) })}
                      className="w-full cursor-pointer accent-forge-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <TooltipLabel
                        label={__t("Speed Kept on Bounce")}
                        code="missile.bounce.terrain_keep_speed_pct"
                        desc={__t("Percentage of velocity preserved when bouncing off terrain.")}
                      />
                      <span className="mb-1 font-mono font-bold tabular-nums text-forge-600 dark:text-forge-400">
                        {field('missile.bounce.terrain_keep_speed_pct', 75)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={field('missile.bounce.terrain_keep_speed_pct', 75)}
                      onChange={(e) =>
                        updateOverride('missile.bounce.terrain_keep_speed_pct', Number(e.target.value))
                      }
                      className="w-full cursor-pointer accent-forge-500"
                    />
                  </div>

                  {(() => {
                    const impactOwnsMain =
                      !!project.collisionEffect?.enabled &&
                      supportsCollisionEffect(project) &&
                      mergeCollisionEffectConfig(project.collisionEffect).scope !== 'clusters';
                    const impactCfg = impactOwnsMain
                      ? mergeCollisionEffectConfig(project.collisionEffect)
                      : null;
                    return (
                      <>
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <TooltipLabel
                              label={__t("Max Bounces")}
                              code="missile.bounce.max_bounces"
                              desc={__t("Detonate after this many bounces. 0 keeps the normal fuse timer.")}
                            />
                            {impactOwnsMain && (
                              <span className="mb-1 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                                {__t("set by Impact")}
                              </span>
                            )}
                          </div>
                          <NumberInput
                            min={0}
                            max={50}
                            disabled={impactOwnsMain}
                            value={impactCfg ? impactCfg.limit : field('missile.bounce.max_bounces', 0)}
                            onChange={(e) => updateOverride('missile.bounce.max_bounces', Number(e.target.value))}
                            className={inputClass}
                          />
                        </div>

                        {numField('missile.bounce.sound', 'Bounce Sound', 0, 'Native sound ID played on bounce (0 = silent).')}
                        {impactOwnsMain ? (
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <TooltipLabel
                                label={__t("Counted Impact Sides")}
                                code="missile.bounce.contact_sides"
                                desc={__t("Native side mask controlling which hit directions count toward Max Bounces or contact blasts.")}
                              />
                              <span className="mb-1 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                                {__t("set by Impact")}
                              </span>
                            </div>
                            <NumberInput
                              min={0}
                              max={31}
                              disabled
                              value={31}
                              onChange={() => {}}
                              className={inputClass}
                            />
                          </div>
                        ) : (
                          numField(
                            'missile.bounce.contact_sides',
                            'Counted Impact Sides',
                            0,
                            'Native side mask controlling which hit directions count toward Max Bounces or contact blasts.'
                          )
                        )}
                      </>
                    );
                  })()}
                  {numField(
                    'missile.bounce.extra_reverse_chance_pct',
                    'Extra Rebound Chance',
                    0,
                    'Chance for an extra horizontal direction flip before normal collision handling.',
                    { min: 0, max: 100, unit: '%' }
                  )}
                </div>

                <CheckboxCard
                  checked={(field('missile.bounce.explosion.power', 0) ?? 0) > 0}
                  onChange={(checked) =>
                    updateOverride(
                      'missile.bounce.explosion.power',
                      checked
                        ? field('missile.bounce.explosion.power', 0) || body.damage || 20
                        : 0
                    )
                  }
                  label={__t("Explode on Each Bounce")}
                  code="missile.bounce.explosion"
                  desc={__t("Triggers a contact blast every time the projectile bounces. Power 0 disables it.")}
                />

                {(field('missile.bounce.explosion.power', 0) ?? 0) > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                    {numField('missile.bounce.explosion.power', 'Contact Blast Power', 20, 'Damage and crater radius per bounce.', { min: 0, max: 500 })}
                    {numField('missile.bounce.explosion.push_pct', 'Contact Knockback', 100, 'Knockback percentage per bounce.', { min: 0, max: 400, unit: '%' })}
                    {numField('missile.bounce.explosion.bias', 'Contact Blast Bias', 0, 'Vertical elevation bias for bounce blasts.')}
                    {numField('missile.bounce.explosion.variation', 'Contact Damage Spread', 0, 'Random variation applied to bounce blasts.')}
                  </div>
                )}
              </div>
            )}

            {project.action === 'homing' && (
              <div className="space-y-4 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                <SubSectionTitle title={__t("Homing Settings")} code="missile.homing" />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <TooltipLabel
                      label={__t("Guidance Mode")}
                      code="missile.homing.kind"
                      desc={__t("How the projectile tracks the cursor target once armed.")}
                    />
                    <select
                      value={body.homing === 'off' ? 'lock' : body.homing}
                      onChange={(e) => updateBody({ homing: e.target.value as HomingKind })}
                      className={selectClass}
                    >
                      <option value="lock">{__t("Lock-On (Direct tracking)")}</option>
                      <option value="dodge">{__t("Dodge (Weaves toward target)")}</option>
                    </select>
                  </div>

                  <div>
                    <TooltipLabel
                      label={__t("Arming Delay")}
                      code="missile.homing.arm"
                      desc={__t("Free-flight delay in milliseconds before homing propulsion kicks in.")}
                    />
                    <UnitNumberInput
                      min={0}
                      step={250}
                      value={body.homing_arm_ms ?? 1000}
                      onChange={(e) => updateBody({ homing_arm_ms: Number(e.target.value) })}
                      unit="ms"
                    />
                  </div>

                  <div>
                    <TooltipLabel
                      label={__t("Guidance Duration")}
                      code="missile.homing.time"
                      desc={__t("Total active homing time in milliseconds (2000–5000 ms is typical; 0 leaves it unguided).")}
                    />
                    <UnitNumberInput
                      min={0}
                      step={500}
                      value={body.homing_time_ms ?? 8000}
                      onChange={(e) => updateBody({ homing_time_ms: Number(e.target.value) })}
                      unit="ms"
                    />
                  </div>
                </div>

                <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                  <SubSectionTitle
                    title={__t("Homing Art & Trail")}
                    desc={__t("Stock art WA draws while the round is guiding. The WFWS builder draws its own sheet when it owns this role, and then these ids are not needed.")}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <StockSpriteInput
                      id="homing-sprite"
                      label={__t("Homing Sprite")}
                      code="missile.homing.sprite"
                      value={field('missile.homing.sprite', '')}
                      onChange={(v) => updateOverride('missile.homing.sprite', v)}
                      desc={__t("Stock sprite shown while homing.")}
                    />
                    {animField('missile.homing.animation', 'Homing Animation Mode', 0)}
                    <StockSpriteInput
                      id="homing-trail-sprite"
                      label={__t("Homing Trail Sprite")}
                      code="missile.homing.trail.sprite"
                      value={field('missile.homing.trail.sprite', '')}
                      onChange={(v) => updateOverride('missile.homing.trail.sprite', v)}
                      options={TRAIL_SPRITES}
                      desc={__t("Stock trail sprite emitted while homing (0 or blank disables it).")}
                    />
                    {numField('missile.homing.trail.power', 'Homing Trail Density', 0, 'Particle density while homing.')}
                    {numField('missile.homing.trail.speed', 'Homing Trail Speed', 0, 'Particle ejection speed while homing.')}
                    {numField('missile.homing.trail.bubbles_per_second', 'Homing Bubbles / sec', 0, 'Underwater bubble rate while homing (0.25 steps).', { min: 0, max: 20, step: 0.25 })}
                  </div>
                  <div className="pt-2">
                    <PackSpriteUpload
                      project={project}
                      onChange={onChange}
                      slot="missile_homing_trail"
                      label={__t("Homing Trail Sheet")}
                      code="missile.homing.trail.sprite"
                      hint={__t("Custom trail particle sheet while homing; density, speed, and bubbles still apply.")}
                    />
                  </div>
                </div>
              </div>
            )}

            {project.action === 'roam' && (
              <div className="space-y-4 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                <SubSectionTitle title={__t("Roaming Animal Settings")} code="missile.roam" />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {roamNum('walk_speed', 'Walk Speed', 'walk_speed', 'Grounded walk speed in pixels/frame (PX 100 = 2.0 px/f).', { min: 0, max: 10, step: 0.02, unit: 'px/f' })}
                  {roamNum('step_height', 'Climb Step Height', 'step_height', 'Maximum vertical terrain step climbed while walking (can be negative).', { step: 1, unit: 'px' })}
                  {roamNum('terrain_offset', 'Ground Sprite Offset', 'terrain_offset', 'Vertical drawing offset in pixels while walking on terrain.', { step: 1, unit: 'px' })}
                </div>

                <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                  <SubSectionTitle title={__t("Edge Jump")} code="roam.edge_jump" />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {roamNum('edge_jump_angle_deg', 'Edge Jump Angle', 'roam.edge_jump.angle_deg', 'Launch angle when leaping off a ledge (negative values can detonate).', { step: 1, unit: 'deg' })}
                    {roamNum('edge_jump_speed', 'Edge Jump Speed', 'roam.edge_jump.speed', 'Nominal edge-jump speed in px/frame (~1/6 variation).', { min: 0, max: 10, step: 0.06, unit: 'px/f' })}
                    {roamNum('edge_jump_sound', 'Edge Jump Sound', 'roam.edge_jump.sound', 'Native sound ID played at ledge jumps (0 = silent).')}
                  </div>
                </div>

                <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                  <SubSectionTitle title={__t("Hop / Jump")} code="roam.jump" />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {roamNum('jump_angle_deg', 'Jump Angle', 'roam.jump.angle_deg', 'Launch angle for regular hops (negative values can detonate).', { step: 1, unit: 'deg' })}
                    {roamNum('jump_speed', 'Jump Speed', 'roam.jump.speed', 'Nominal jump speed in px/frame (~1/6 variation).', { min: 0, max: 10, step: 0.06, unit: 'px/f' })}
                    {roamNum('jump_sound', 'Jump Sound', 'roam.jump.sound', 'Native sound ID played on hop (0 = silent).')}
                  </div>
                </div>

                <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                  <SubSectionTitle title={__t("Gas / Fart")} code="roam.gas" />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {roamNum('gas_start_delay_ms', 'Gas Start Delay', 'roam.gas.start_delay_ms', 'Delay before emitting poison gas (0 leaves gas disabled).', { min: 0, step: 100, unit: 'ms' })}
                    {roamNum('gas_poison_power', 'Poison Strength', 'roam.gas.poison_power', 'Poison strength applied by emitted clouds.', { min: 0 })}
                    <StockSpriteInput
                      id="roam-gas-sprite"
                      label={__t("Gas Pose Sprite")}
                      code="roam.gas.animal_sprite"
                      numeric
                      placeholder="0"
                      value={project.roamConfig?.gas_animal_sprite ?? 0}
                      onChange={(v) =>
                        // Only an id reaches here; the guard keeps a NaN out of the record regardless.
                        Number.isFinite(Number(v)) &&
                        onChange({
                          roamConfig: {
                            ...project.roamConfig,
                            gas_animal_sprite: v === '' ? 0 : Number(v),
                          },
                        })
                      }
                      desc={__t("Stock sprite pose shown while emitting gas (Skunk uses skunk2 / 174). 0 draws nothing new.")}
                    />
                  </div>
                </div>

                <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                  <SubSectionTitle title={__t("Sheep Flight Sprites")} code="sheep" />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <StockSpriteInput
                      id="roam-flight-1"
                      label={__t("Flying Sprite 1")}
                      code="sheep.flight_1"
                      numeric
                      placeholder="0"
                      value={project.roamConfig?.flight_1 ?? 0}
                      onChange={(v) => {
                        if (!Number.isFinite(Number(v))) return;
                        const flight_1 = v === '' ? 0 : Number(v);
                        const flight_2 = project.roamConfig?.flight_2 ?? 0;
                        onChange({
                          roamConfig: {
                            ...project.roamConfig,
                            flight_1,
                            ...(flight_1 === 0 && flight_2 === 0
                              ? { grounded: true }
                              : flight_1 !== 0
                                ? { grounded: false }
                                : {}),
                          },
                        });
                      }}
                      desc={__t("Alternates with Flying Sprite 2 every 5 frames while steering. Replaced by custom sheets uploaded on Hold & Sprite Builder. Setting both flight sprites to 0 grounds the animal (no Space takeoff).")}
                    />
                    <StockSpriteInput
                      id="roam-flight-2"
                      label={__t("Flying Sprite 2")}
                      code="sheep.flight_2"
                      numeric
                      placeholder="0"
                      value={project.roamConfig?.flight_2 ?? 0}
                      onChange={(v) => {
                        if (!Number.isFinite(Number(v))) return;
                        const flight_2 = v === '' ? 0 : Number(v);
                        const flight_1 = project.roamConfig?.flight_1 ?? 0;
                        onChange({
                          roamConfig: {
                            ...project.roamConfig,
                            flight_2,
                            ...(flight_1 === 0 && flight_2 === 0
                              ? { grounded: true }
                              : flight_2 !== 0
                                ? { grounded: false }
                                : {}),
                          },
                        });
                      }}
                      desc={__t("Second flying rotation strip (Super Sheep uses 154/155, Aqua Sheep 156/157). Setting both flight sprites to 0 grounds the animal (no Space takeoff).")}
                    />
                  </div>
                  <CheckboxCard
                    checked={project.roamConfig?.grounded === true}
                    onChange={(grounded) =>
                      onChange({ roamConfig: { ...project.roamConfig, grounded } })
                    }
                    label={__t("Stays on the ground (no Space takeoff)")}
                    code="roamConfig.grounded"
                    desc={__t("Writes 0 to sheep.flight_1/2 and drops roam from the flight builder, so WA never takes off. Turn this off to fly with the builder's sentinel art or the two native sheets.")}
                  />
                </div>

                <div className="space-y-2 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                  <SubSectionTitle title={__t("Walking Collision Targets")} code="roam.hits" />
                  {roamMaskGrid('hits', project.roamConfig.hits)}
                </div>

                <div className="space-y-2 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                  <SubSectionTitle title={__t("Steered Flight Collision Targets")} code="roam.flight_hits" />
                  {roamMaskGrid('flight_hits', project.roamConfig.flight_hits)}
                </div>
              </div>
            )}

            {project.action === 'dig' && (
              <div className="space-y-3 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                <SubSectionTitle title={__t("Burrowing Settings")} code="missile.dig" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                  <div>
                    <TooltipLabel label={__t("Dig Sound")} code="missile.dig.sound" desc={__t("Native sound ID played while burrowing underground.")} />
                    <NumberInput
                      value={project.digConfig.sound}
                      onChange={(e) =>
                        onChange({ digConfig: { ...project.digConfig, sound: Number(e.target.value) } })
                      }
                      className={inputClass}
                    />
                  </div>

                  <StockSpriteInput
                    id="dig-dive-sprite"
                    label={__t("Dive Sprite")}
                    code="missile.dig.dive_sprite"
                    numeric
                    placeholder="0"
                    value={project.digConfig.dive_sprite}
                    onChange={(v) => {
                      if (v === '') {
                        onChange({ digConfig: { ...project.digConfig, dive_sprite: 0 } });
                        return;
                      }
                      const n = Number(v);
                      if (Number.isFinite(n)) {
                        onChange({ digConfig: { ...project.digConfig, dive_sprite: n } });
                      }
                    }}
                    desc={__t("Stock sprite ID shown while diving into terrain.")}
                  />

                  {([1, 2, 3] as const).map((n) => (
                    <StockSpriteInput
                      key={n}
                      id={`dig-sprite-${n}`}
                      label={__t("Digging Frame {n}", { n })}
                      code={`missile.dig.sprite_${n}`}
                      numeric
                      placeholder="0"
                      value={project.digConfig[`sprite_${n}` as 'sprite_1' | 'sprite_2' | 'sprite_3']}
                      onChange={(v) => {
                        const val = v === '' ? 0 : Number(v);
                        if (!Number.isFinite(val)) return;
                        onChange({
                          digConfig: {
                            ...project.digConfig,
                            [`sprite_${n}`]: val,
                          },
                        });
                      }}
                      desc={__t("Native digging sprite frame {n}.", { n })}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-stone-200/80 dark:border-stone-800">
                  {([
                    { slot: 'dig_dive', label: 'Dive Sprite Sheet', code: 'missile.dig.dive_sprite' },
                    { slot: 'dig_1', label: 'Digging Frame 1 Sheet', code: 'missile.dig.sprite_1' },
                    { slot: 'dig_2', label: 'Digging Frame 2 Sheet', code: 'missile.dig.sprite_2' },
                    { slot: 'dig_3', label: 'Digging Frame 3 Sheet', code: 'missile.dig.sprite_3' },
                  ] as const).map((item) => (
                    <PackSpriteUpload
                      key={item.slot}
                      project={project}
                      onChange={onChange}
                      slot={item.slot}
                      label={__t(item.label)}
                      code={item.code}
                      hint={__t("Custom PNG sheet installed directly onto the native digging record field.")}
                      warning={
                        primaryBuilderOn(project) &&
                        (project.behaviorArt?.dig?.mode ?? 'inherit') !== 'native'
                          ? 'Sprite Builder owns digging art: set Dig role to Native in Hold & Sprite Builder to use this sheet.'
                          : undefined
                      }
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Collision Targets (integrated directly below Action) */}
          <div className="space-y-3 border-t border-stone-200/80 pt-5 dark:border-stone-800">
            <SubSectionTitle
              title={__t("Detonates On Contact")}
              code="missile.ends_on_contact"
              desc={__t("Targets whose contact immediately ends flight and triggers the payload.")}
            />
            {maskGrid('missile.ends_on_contact', endsOnContactMask)}
          </div>

          {project.action === 'bounce' && (
            <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
              <SubSectionTitle
                title={__t("Bounces Off")}
                code="missile.bounce.hits"
                desc={__t("Targets the projectile physically bounces off instead of exploding.")}
              />
              {maskGrid('missile.bounce.hits', bounceHitsMask)}
            </div>
          )}
        </div>
      )}

      {/* PANEL 3: Explodes Into */}
      {normalizedTab === 'burst' && (() => {
        const hasClusters = project.burst === 'clusters';
        const hasFire = project.burst === 'fire' || (hasClusters && !!project.fireConfig?.enabled);
        const isPlain = !hasClusters && !hasFire;
        const luaFireTarget: 'main' | 'bit' | 'all' =
          project.fireConfig?.target === 'bit' || project.fireConfig?.target === 'all'
            ? project.fireConfig.target
            : 'main';
        const isNativeAirstrike =
          project.fireType === 'cursor' && !project.teleport && !project.airstrike?.enabled;
        return (
        <div className="p-4 sm:p-5 space-y-5">
          <SectionHeader
            title={__t("Explodes Into")}
            code={hasClusters && hasFire ? 'clusters + wa.fire.spawn' : 'missile.burst'}
            desc={__t("What spawns when the main projectile detonates: a single blast, cluster submunitions, or spreading fire (combines with Cluster Bits via Lua wa.fire.spawn).")}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
            <button
              type="button"
              aria-pressed={isPlain}
              onClick={() =>
                onChange({
                  burst: 'nothing',
                  fireConfig: { ...project.fireConfig, enabled: false },
                })
              }
              title={buildTooltip('Single explosion with no extra submunitions.', '"nothing"')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isPlain
                  ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/40 dark:bg-stone-800 dark:text-white'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
              }`}
            >
              <CircleDot className={`h-3.5 w-3.5 ${isPlain ? 'text-forge-500' : ''}`} aria-hidden="true" />
              <span>{__t('Plain Blast')}</span>
            </button>
            <button
              type="button"
              aria-pressed={hasClusters}
              onClick={() => {
                if (hasClusters) {
                  onChange(
                    hasFire
                      ? { burst: 'fire', fireConfig: { ...project.fireConfig, enabled: false } }
                      : { burst: 'nothing' },
                  );
                } else if (project.burst === 'fire') {
                  onChange({
                    burst: 'clusters',
                    fireConfig: { ...project.fireConfig, enabled: true },
                  });
                } else {
                  onChange({ burst: 'clusters' });
                }
              }}
              title={buildTooltip('Splits into multiple smaller projectiles on detonation.', '"clusters"')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hasClusters
                  ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/40 dark:bg-stone-800 dark:text-white'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
              }`}
            >
              <Sparkles className={`h-3.5 w-3.5 ${hasClusters ? 'text-forge-500' : ''}`} aria-hidden="true" />
              <span>{__t('Cluster Bits')}</span>
            </button>
            <button
              type="button"
              aria-pressed={hasFire}
              onClick={() => {
                if (project.burst === 'fire') {
                  onChange({
                    burst: 'nothing',
                    fireConfig: { ...project.fireConfig, enabled: false },
                  });
                } else if (hasClusters) {
                  onChange({
                    fireConfig: { ...project.fireConfig, enabled: !project.fireConfig?.enabled },
                  });
                } else {
                  onChange({
                    burst: 'fire',
                    fireConfig: { ...project.fireConfig, enabled: false },
                  });
                }
              }}
              title={buildTooltip(
                'Drops napalm flames that ignite and spread across terrain (uses native missile.fire without clustlets, or Lua wa.fire.spawn alongside Cluster Bits).',
                hasClusters ? 'wa.fire.spawn' : '"fire"',
              )}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hasFire
                  ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/40 dark:bg-stone-800 dark:text-white'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
              }`}
            >
              <Flame className={`h-3.5 w-3.5 ${hasFire ? 'text-forge-500' : ''}`} aria-hidden="true" />
              <span>{__t('Spreading Fire')}</span>
            </button>
          </div>

          {isPlain && (
            <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500 dark:bg-stone-950/40 dark:text-stone-400">
{__t("Detonates in a single explosion without spawning extra cluster projectiles or fire.")}
            </p>
          )}

          {project.burst === 'clusters' && (
            <div className="space-y-4">
              {/* Inner Cluster Sub-Navigation Bar */}
              <div className="flex flex-wrap items-center gap-1 border-b border-stone-200/80 pb-3 dark:border-stone-800">
                <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-100 p-0.5 dark:border-stone-800 dark:bg-stone-950/60">
                  <button
                    type="button"
                    onClick={() => setClusterView('physics')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      clusterView === 'physics'
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200'
                    }`}
                  >
                    <Sparkles className={`h-3 w-3 ${clusterView === 'physics' ? 'text-forge-600 dark:text-forge-400' : ''}`} aria-hidden="true" />
                    <span>{__t("Ejection & Bit Physics")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setClusterView('targets')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      clusterView === 'targets'
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200'
                    }`}
                  >
                    <Target className={`h-3 w-3 ${clusterView === 'targets' ? 'text-forge-600 dark:text-forge-400' : ''}`} aria-hidden="true" />
                    <span>{__t("Bit Targets")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setClusterView('action')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      clusterView === 'action'
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200'
                    }`}
                  >
                    <Zap className={`h-3 w-3 ${clusterView === 'action' ? 'text-forge-600 dark:text-forge-400' : ''}`} aria-hidden="true" />
                    <span><Rich text="Bit Action: {action}" vars={{ action: bitActionTitle }} /></span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setClusterView('sounds')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      clusterView === 'sounds'
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200'
                    }`}
                  >
                    <Volume2 className={`h-3 w-3 ${clusterView === 'sounds' ? 'text-forge-600 dark:text-forge-400' : ''}`} aria-hidden="true" />
                    <span>{__t("Bit Sounds")}</span>
                  </button>
                </div>
              </div>

              {clusterView === 'physics' && (
                <div className="space-y-5">
                  {/* Ejection parameters */}
                  <div className="space-y-3">
                    <SubSectionTitle title={__t("Cluster Ejection")} code="clusters" />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <div>
                        <TooltipLabel label={__t("Cluster Count")} code="clusters.count" desc={__t("Number of child projectiles spawned on detonation.")} />
                        <NumberInput
                          min={1}
                          max={20}
                          value={clustlet.count}
                          onChange={(e) => updateClustlet({ count: Number(e.target.value) })}
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <TooltipLabel label={__t("Spread Fan Angle")} code="clusters.spread" desc={__t("Angular fan width in degrees across which bits scatter.")} />
                        <UnitNumberInput
                          min={10}
                          max={180}
                          value={clustlet.spread}
                          onChange={(e) => updateClustlet({ spread: Number(e.target.value) })}
                          unit="deg"
                        />
                      </div>

                      <div>
                        <TooltipLabel label={__t("Ejection Power")} code="clusters.launch_power_pct" desc={__t("Launch speed of ejected cluster bits relative to 24 px/frame.")} />
                        <UnitNumberInput
                          min={0}
                          max={200}
                          value={clustlet.power}
                          onChange={(e) => updateClustlet({ power: Number(e.target.value) })}
                          unit="%"
                        />
                      </div>

                      <div>
                        <TooltipLabel label={__t("Speed Randomness")} code="clusters.power_variation_pct" desc={__t("Random reduction in launch strength per bit.")} />
                        <UnitNumberInput
                          min={0}
                          max={100}
                          value={clustlet.power_variation}
                          onChange={(e) => updateClustlet({ power_variation: Number(e.target.value) })}
                          unit="%"
                        />
                      </div>

                      <div>
                        <TooltipLabel label={__t("Emission Angle")} code="clusters.angle" desc={__t("Native center ejection angle; keep base value unless tuning scatter bias.")} />
                        <UnitNumberInput
                          value={clustlet.angle}
                          onChange={(e) => updateClustlet({ angle: Number(e.target.value) })}
                          unit="native"
                        />
                      </div>

                      <div>
                        <TooltipLabel
                          label={__t("Sprite ID Stride")}
                          code="clusters.bit.sprite_count"
                          desc={__t("Consecutive stock sprite IDs cycled across bits. Use 1 with an uploaded pack sheet.")}
                        />
                        <NumberInput
                          min={0}
                          value={clustlet.sprite_count}
                          onChange={(e) => updateClustlet({ sprite_count: Number(e.target.value) })}
                          className={inputClass}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Child bit physics & blast */}
                  <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
                    <SubSectionTitle title={__t("Child Bit Physics & Blast")} code="clusters.bit" />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <div>
                        <TooltipLabel label={__t("Bit Blast Power")} code="clusters.bit.explosion.power" desc={__t("Damage and crater radius of each cluster bit.")} />
                        <UnitNumberInput
                          min={5}
                          max={150}
                          value={clustlet.damage}
                          onChange={(e) => updateClustlet({ damage: Number(e.target.value) })}
                          unit="dmg"
                        />
                      </div>

                      {bitNum('explosion_push_pct', 'Bit Knockback', 'clusters.bit.explosion.push_pct', 100, 'Knockback percentage of child blasts.', { min: 0, max: 400, unit: '%' })}

                      <div>
                        <TooltipLabel label={__t("Bit Gravity")} code="clusters.bit.gravity_pct" desc={__t("Gravity multiplier applied to cluster bits.")} />
                        <UnitNumberInput
                          min={0}
                          max={200}
                          value={clustlet.gravity_pct}
                          onChange={(e) => updateClustlet({ gravity_pct: Number(e.target.value) })}
                          unit="%"
                        />
                      </div>

                      {bitNum('wind_pct', 'Bit Wind Sensitivity', 'clusters.bit.wind_pct', 100, 'Wind response percentage.', { min: 0, max: 300, unit: '%' })}

                      <div>
                        <TooltipLabel label={__t("Bit Fuse Timer")} code="clusters.bit.fuse" desc={__t("Milliseconds before each bit detonates (0 = impact).")} />
                        <UnitNumberInput
                          min={0}
                          step={250}
                          value={clustlet.fuse}
                          onChange={(e) => updateClustlet({ fuse: Number(e.target.value) })}
                          unit="ms"
                        />
                      </div>

                      {bitNum('countdown_ms', 'Bit Countdown', 'clusters.bit.countdown', 0, 'Separate native countdown timer.', { min: 0, step: 500, unit: 'ms' })}
                      {bitNum('speed_pct', 'Bit Speed', 'clusters.bit.speed_pct', 100, 'Initial launch speed percentage.', { min: 0, max: 300, unit: '%' })}
                      {bitNum('explosion_bias', 'Bit Blast Bias', 'clusters.bit.explosion.bias', 0, 'Vertical elevation bias of child blasts.')}
                      {bitNum('explosion_variation', 'Bit Damage Spread', 'clusters.bit.explosion.variation', 0, 'Random variation applied to child damage.')}

                      {(() => {
                        const bitMode = bitBuilderMode(project);
                        const bitBuilderOwnsBits = bitMode === 'builder' || bitMode === 'inherit';
                        return (
                          <>
                            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white/80 px-3 py-2 dark:border-stone-800 dark:bg-stone-900/60">
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                                  {bitBuilderOwnsBits
                                    ? __t('Managed by Sprite Builder')
                                    : __t('Bit Sprite & Sheet')}
                                </div>
                                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                                  {bitMode === 'inherit'
                                    ? __t('Sprite Builder inherits the primary flight sheet for cluster bits.')
                                    : bitMode === 'builder'
                                      ? __t('Sprite Builder draws dedicated cluster bit art and overrides the native bit sprite.')
                                      : __t('Configure stock bit art below or switch to Sprite Builder for custom animated sheets.')}
                                </p>
                              </div>
                              {onOpenFlightBuilder && (
                                <button
                                  type="button"
                                  onClick={() => onOpenFlightBuilder('clusters')}
                                  className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-700/70 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-900/60 cursor-pointer"
                                >
                                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                  {__t('Open Sprite Builder')}
                                </button>
                              )}
                            </div>

                            {!bitBuilderOwnsBits && (
                              <StockSpriteInput
                                id="cluster-bit-sprite"
                                label={__t("Bit Sprite")}
                                code="clusters.bit.sprite"
                                placeholder="clustlet / 54"
                                value={clustlet.sprite}
                                onChange={(v) => updateClustlet({ sprite: v })}
                                desc={__t("Stock sprite name or numeric ID; replaced automatically if a pack sheet is uploaded.")}
                              />
                            )}

                            <StockSpriteInput
                              id="cluster-bit-trail-sprite"
                              label={__t("Bit Smoke Trail")}
                              code="clusters.bit.trail.sprite"
                              placeholder="smklt25"
                              value={clustlet.trail}
                              onChange={(v) => updateClustlet({ trail: v })}
                              desc={__t("Stock particle smoke trail emitted behind each cluster bit.")}
                            />

                            {!bitBuilderOwnsBits &&
                              bitAnimField('animation', 'Bit Animation Mode', 'clusters.bit.animation', 0)}
                          </>
                        );
                      })()}
                      {bitNum('trail_power', 'Bit Trail Density', 'clusters.bit.trail.power', 0, 'Particle trail emission density.')}
                      {bitNum('trail_speed', 'Bit Trail Speed', 'clusters.bit.trail.speed', 0, 'Particle ejection rate.')}
                      {bitNum('trail_bubbles', 'Bit Bubbles / sec', 'clusters.bit.trail.bubbles_per_second', 0, 'Underwater bubble emission rate.')}
                    </div>
                  </div>

                  {/* Bit Art & Triggers */}
                  <div className="space-y-4 border-t border-stone-200/80 pt-4 dark:border-stone-800">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {!bitBuilderMode(project) && (
                        <PackSpriteUpload
                          project={project}
                          onChange={onChange}
                          slot="cluster_sprite"
                          label={__t("Bit Sprite Sheet")}
                          code="cluster.sprite"
                          hint={__t("Loaded as custom cluster bit art at install (replaces stock sprite).")}
                          onUpload={() => {
                            updateClustlet({ sprite_count: 1 });
                          }}
                          rotate={{
                            onRotate: () => updateClustlet({ animation: 2 }),
                          }}
                        />
                      )}
                      <PackSpriteUpload
                        project={project}
                        onChange={onChange}
                        slot="cluster_trail"
                        label={__t("Bit Trail Sheet")}
                        code="clusters.bit.trail.sprite"
                        hint={__t("Custom trail particle sheet for this weapon's bits; power, speed, and bubbles still apply.")}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <CheckboxCard
                        checked={!!clustlet.explode_on_space}
                        onChange={(v) => updateClustlet({ explode_on_space: v })}
                        label={__t("Detonate Bits on Space")}
                        code="clusters.bit.explode_on_space"
                        desc={__t("Allows detonating airborne cluster bits by pressing Space.")}
                      />
                    </div>
                  </div>
                </div>
              )}

              {clusterView === 'targets' && (
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    <SubSectionTitle
                      title={__t("Bit Detonates On Contact")}
                      code="clusters.bit.ends_on_contact"
                      desc={__t("Targets whose contact immediately ends the bit and triggers its blast.")}
                    />
                    {bitMaskGrid('ends_on_contact', clustlet.ends_on_contact)}
                  </div>

                  {bitAction === 'bounce' && (
                    <div className="space-y-2.5 border-t border-stone-200/80 pt-4 dark:border-stone-800">
                      <SubSectionTitle
                        title={__t("Bit Bounces Off")}
                        code="clusters.bit.bounce.hits"
                        desc={__t("Targets the bit physically bounces off instead of exploding.")}
                      />
                      {bitMaskGrid('bounce_hits', clustlet.bounce_hits)}
                    </div>
                  )}
                </div>
              )}

              {clusterView === 'action' && (
                <div className="space-y-4">
                  <div>
                    <TooltipLabel
                      label={__t("Bit Flight Behaviour")}
                      code="clusters.bit.action"
                      desc={__t("Flight behaviour of each spawned cluster bit.")}
                    />
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                      {(
                        [
                          { id: 'none', label: 'Impact' },
                          { id: 'bounce', label: 'Bounce' },
                          { id: 'homing', label: 'Homing' },
                          { id: 'roam', label: 'Roam' },
                          { id: 'dig', label: 'Dig' },
                        ] as const
                      ).map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() =>
                            updateClustlet({
                              bit_action: act.id,
                              contact: act.id === 'bounce' ? 'bounce' : 'impact',
                              homing:
                                act.id === 'homing'
                                  ? clustlet.homing === 'off'
                                    ? 'lock'
                                    : clustlet.homing
                                  : 'off',
                              ...(act.id === 'roam' && !clustlet.roam
                                ? { roam: { ...DEFAULT_BIT_ROAM } }
                                : {}),
                              ...(act.id === 'dig' && !clustlet.dig
                                ? { dig: { ...DEFAULT_BIT_DIG } }
                                : {}),
                            })
                          }
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            bitAction === act.id
                              ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/40 dark:bg-stone-800 dark:text-white'
                              : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                          }`}
                        >
                          {__t(act.label)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {bitAction === 'none' && (
                    <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500 dark:bg-stone-950/40 dark:text-stone-400">
{__t("Cluster bits fly on a standard ballistic arc and detonate on impact or fuse expiration.")}
                    </p>
                  )}

                  {bitAction === 'bounce' && (
                    <div className="space-y-4 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                      <SubSectionTitle title={__t("Bit Bounce Settings")} code="clusters.bit.bounce" />
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        {bitNum('bounciness', 'Bit Bounciness', 'clusters.bit.bounce.bounciness', 0, '0 matches standard grenade bounciness.', { min: 0, max: 100 })}
                        {bitNum('bounce_terrain_keep_speed_pct', 'Speed Kept on Bounce', 'clusters.bit.bounce.terrain_keep_speed_pct', 75, 'Velocity preserved when bouncing off terrain.', { min: 0, max: 100, unit: '%' })}
                      {(() => {
                        const impactOwnsBits =
                          !!project.collisionEffect?.enabled &&
                          supportsCollisionEffect(project) &&
                          mergeCollisionEffectConfig(project.collisionEffect).scope !== 'main';
                        const impactCfg = impactOwnsBits
                          ? mergeCollisionEffectConfig(project.collisionEffect)
                          : null;
                        return impactOwnsBits && impactCfg ? (
                          <>
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <TooltipLabel
                                  label={__t('Max Bounces')}
                                  code="clusters.bit.bounce.max_bounces"
                                  desc={__t('Detonate on Nth bounce (0 keeps normal fuse timing).')}
                                />
                                <span className="mb-1 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                                  {__t('set by Impact')}
                                </span>
                              </div>
                              <NumberInput
                                min={0}
                                max={50}
                                disabled
                                value={impactCfg.limit}
                                onChange={() => {}}
                                className={inputClass}
                              />
                            </div>
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <TooltipLabel
                                  label={__t('Counted Impact Sides')}
                                  code="clusters.bit.bounce.contact_sides"
                                  desc={__t('Native side mask for bounce limit and contact blasts.')}
                                />
                                <span className="mb-1 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                                  {__t('set by Impact')}
                                </span>
                              </div>
                              <NumberInput
                                min={0}
                                max={31}
                                disabled
                                value={31}
                                onChange={() => {}}
                                className={inputClass}
                              />
                            </div>
                          </>
                        ) : (
                          <>
                            {bitNum('bounces', 'Max Bounces', 'clusters.bit.bounce.max_bounces', 0, 'Detonate on Nth bounce (0 keeps normal fuse timing).', { min: 0, max: 20 })}
                            {bitNum('bounce_contact_sides', 'Counted Impact Sides', 'clusters.bit.bounce.contact_sides', 0, 'Native side mask for bounce limit and contact blasts.')}
                          </>
                        );
                      })()}
                        {bitNum('bounce_extra_reverse_chance_pct', 'Extra Rebound Chance', 'clusters.bit.bounce.extra_reverse_chance_pct', 0, 'Chance for an extra horizontal direction flip.', { min: 0, max: 100, unit: '%' })}
                      </div>

                      <CheckboxCard
                        checked={clustlet.bounce_explode}
                        onChange={(checked) =>
                          updateClustlet({
                            bounce_explode: checked,
                            ...(checked && !clustlet.bounce_power
                              ? { bounce_power: clustlet.damage }
                              : {}),
                          })
                        }
                        label={__t("Explode on Each Bounce")}
                        code="clusters.bit.bounce.explosion"
                        desc={__t("Adds a contact blast whenever the cluster bit bounces.")}
                      />

                      {clustlet.bounce_explode && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          {bitNum('bounce_power', 'Contact Blast Power', 'clusters.bit.bounce.explosion.power', 0, 'Damage and crater radius per bounce.', { min: 0, max: 500 })}
                          {bitNum('bounce_explosion_push_pct', 'Contact Knockback', 'clusters.bit.bounce.explosion.push_pct', 100, 'Knockback percentage per bounce.', { min: 0, max: 400, unit: '%' })}
                          {bitNum('bounce_explosion_bias', 'Contact Blast Bias', 'clusters.bit.bounce.explosion.bias', 0, 'Vertical elevation bias per bounce.')}
                          {bitNum('bounce_explosion_variation', 'Contact Damage Spread', 'clusters.bit.bounce.explosion.variation', 0, 'Random damage variation per bounce.')}
                        </div>
                      )}
                    </div>
                  )}

                  {bitAction === 'homing' && (
                    <div className="space-y-4 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                      <SubSectionTitle title={__t("Bit Homing Settings")} code="clusters.bit.homing" />
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div>
                          <TooltipLabel label={__t("Guidance Mode")} code="clusters.bit.homing.kind" desc={__t("Homing steering style for cluster bits.")} />
                          <select
                            value={clustlet.homing === 'off' ? 'lock' : clustlet.homing}
                            onChange={(e) =>
                              updateClustlet({ homing: e.target.value as ClustletConfig['homing'] })
                            }
                            className={selectClass}
                          >
                            <option value="lock">{__t("Lock-On")}</option>
                            <option value="dodge">{__t("Dodge")}</option>
                          </select>
                        </div>
                        {bitNum('homing_arm_ms', 'Arming Delay', 'clusters.bit.homing.arm', 1000, 'Milliseconds before homing steering begins.', { min: 0, step: 250, unit: 'ms' })}
                        {bitNum('homing_time_ms', 'Guidance Duration', 'clusters.bit.homing.time', 8000, 'How long homing steering lasts.', { min: 0, step: 500, unit: 'ms' })}
                        <StockSpriteInput
                          id="cluster-bit-homing-sprite"
                          label={__t("Homing Sprite ID")}
                          code="clusters.bit.homing.sprite"
                          numeric
                          placeholder="0"
                          value={clustlet.homing_sprite ?? 0}
                          onChange={(v) => {
                            const val = v === '' ? 0 : Number(v);
                            if (Number.isFinite(val)) updateClustlet({ homing_sprite: val });
                          }}
                          desc={__t("Native stock sprite ID shown while homing.")}
                        />
                        {bitAnimField('homing_animation', 'Homing Animation Mode', 'clusters.bit.homing.animation', 0)}
                        <StockSpriteInput
                          id="cluster-bit-homing-trail-sprite"
                          label={__t("Homing Trail ID")}
                          code="clusters.bit.homing.trail.sprite"
                          numeric
                          placeholder="0"
                          value={clustlet.homing_trail_sprite ?? 0}
                          onChange={(v) => {
                            const val = v === '' ? 0 : Number(v);
                            if (Number.isFinite(val)) updateClustlet({ homing_trail_sprite: val });
                          }}
                          desc={__t("Native stock trail sprite ID while homing.")}
                        />
                        {bitNum('homing_trail_power', 'Homing Trail Density', 'clusters.bit.homing.trail.power', 0, 'Particle trail density while homing.')}
                        {bitNum('homing_trail_speed', 'Homing Trail Speed', 'clusters.bit.homing.trail.speed', 0, 'Particle ejection speed while homing.')}
                        {bitNum('homing_trail_bubbles', 'Homing Bubbles / sec', 'clusters.bit.homing.trail.bubbles_per_second', 0, 'Underwater bubble rate while homing.')}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {!isStrike ? (
                          <PackSpriteUpload
                            project={project}
                            onChange={onChange}
                            slot="cluster_homing_sprite"
                            label={__t("Homing Bit Sheet")}
                            code="cluster.homing_sprite"
                            hint={__t("Custom sprite sheet drawn while cluster bits are homing.")}
                            warning={
                              bitBuilderMode(project) === 'builder'
                                ? 'WFWS bit builder owns the bits: edit homing bit art in Hold & Sprite Builder.'
                                : undefined
                            }
                          />
                        ) : (
                          <p className="text-[11px] text-stone-500">
                            {__t("Air strike bits follow the main munition sheet automatically.")}
                          </p>
                        )}
                        <PackSpriteUpload
                          project={project}
                          onChange={onChange}
                          slot="cluster_homing_trail"
                          label={__t("Bit Homing Trail Sheet")}
                          code="clusters.bit.homing.trail.sprite"
                          hint={__t("Custom trail particle sheet while cluster bits are homing; density, speed, and bubbles still apply.")}
                        />
                      </div>
                    </div>
                  )}

                  {bitAction === 'roam' && (
                    <div className="space-y-4 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                      <SubSectionTitle title={__t("Bit Roaming Settings")} code="clusters.bit.roam" />
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        {bitRoamNum('walk_speed', 'Walk Speed', 'clusters.bit.roam.walk_speed', 'Grounded walk speed in pixels/frame (PX 100 = 2.0 px/f).', { min: 0, max: 10, step: 0.02, unit: 'px/f' })}
                        {bitRoamNum('step_height', 'Climb Step Height', 'clusters.bit.roam.step_height', 'Maximum vertical terrain step climbed while walking.', { step: 1, unit: 'px' })}
                        {bitRoamNum('terrain_offset', 'Ground Sprite Offset', 'clusters.bit.roam.terrain_offset', 'Vertical drawing offset while grounded.', { step: 1, unit: 'px' })}
                      </div>

                      <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                        <SubSectionTitle title={__t("Edge Jump")} code="clusters.bit.roam.edge_jump" />
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          {bitRoamNum('edge_jump_angle_deg', 'Edge Jump Angle', 'clusters.bit.roam.edge_jump.angle_deg', 'Launch angle when leaping off a ledge.', { step: 1, unit: 'deg' })}
                          {bitRoamNum('edge_jump_speed', 'Edge Jump Speed', 'clusters.bit.roam.edge_jump.speed', 'Nominal edge-jump speed in px/frame.', { min: 0, max: 10, step: 0.06, unit: 'px/f' })}
                        </div>
                      </div>

                      <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                        <SubSectionTitle title={__t("Hop / Jump")} code="clusters.bit.roam.jump" />
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          {bitRoamNum('jump_angle_deg', 'Jump Angle', 'clusters.bit.roam.jump.angle_deg', 'Launch angle for regular hops.', { step: 1, unit: 'deg' })}
                          {bitRoamNum('jump_speed', 'Jump Speed', 'clusters.bit.roam.jump.speed', 'Nominal jump speed in px/frame.', { min: 0, max: 10, step: 0.06, unit: 'px/f' })}
                        </div>
                      </div>

                      <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                        <SubSectionTitle title={__t("Gas / Fart")} code="clusters.bit.roam.gas" />
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          {bitRoamNum('gas_start_delay_ms', 'Gas Start Delay', 'clusters.bit.roam.gas.start_delay_ms', 'Delay before emitting poison gas (0 leaves gas disabled).', { min: 0, step: 100, unit: 'ms' })}
                          {bitRoamNum('gas_poison_power', 'Poison Strength', 'clusters.bit.roam.gas.poison_power', 'Poison strength applied by emitted clouds.', { min: 0 })}
                          <StockSpriteInput
                            id="bit-roam-gas-sprite"
                            label={__t("Gas Pose Sprite")}
                            code="clusters.bit.roam.gas.animal_sprite"
                            numeric
                            placeholder="0"
                            value={project.body.clustlet.roam?.gas_animal_sprite ?? 0}
                            onChange={(v) =>
                              Number.isFinite(Number(v)) &&
                              updateClustlet({
                                roam: {
                                  ...(project.body.clustlet.roam ?? DEFAULT_BIT_ROAM),
                                  gas_animal_sprite: v === '' ? 0 : Number(v),
                                },
                              })
                            }
                            desc={__t("Stock sprite pose shown while emitting gas (used by Skunk cluster bits).")}
                          />
                        </div>
                      </div>

                      <div className="space-y-2 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                        <SubSectionTitle title={__t("Walking Collision Targets")} code="clusters.bit.roam.hits" />
                        {bitRoamMaskGrid('hits')}
                      </div>

                      <div className="space-y-2 border-t border-stone-200/80 pt-3 dark:border-stone-800">
                        <SubSectionTitle title={__t("Steered Flight Collision Targets")} code="clusters.bit.roam.flight_hits" />
                        {bitRoamMaskGrid('flight_hits')}
                      </div>
                    </div>
                  )}

                  {bitAction === 'dig' && (
                    <div className="space-y-3 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                      <SubSectionTitle title={__t("Bit Digging Settings")} code="clusters.bit.dig" />
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                        {([
                          { key: 'dive_sprite', label: 'Dive Sprite', code: 'clusters.bit.dig.dive_sprite', desc: 'Stock sprite ID shown while diving into terrain.' },
                          { key: 'sprite_1', label: 'Digging Frame 1', code: 'clusters.bit.dig.sprite_1', desc: 'Native digging sprite frame 1.' },
                          { key: 'sprite_2', label: 'Digging Frame 2', code: 'clusters.bit.dig.sprite_2', desc: 'Native digging sprite frame 2.' },
                          { key: 'sprite_3', label: 'Digging Frame 3', code: 'clusters.bit.dig.sprite_3', desc: 'Native digging sprite frame 3.' },
                        ] as const).map((item) => {
                          const d = clustlet.dig ?? DEFAULT_BIT_DIG;
                          return (
                            <StockSpriteInput
                              key={item.key}
                              id={`cluster-bit-dig-${item.key}`}
                              label={__t(item.label)}
                              code={item.code}
                              numeric
                              placeholder="0"
                              value={d[item.key] ?? 0}
                              onChange={(v) => {
                                const val = v === '' ? 0 : Number(v);
                                if (!Number.isFinite(val)) return;
                                updateClustlet({ dig: { ...d, [item.key]: val } });
                              }}
                              desc={__t(item.desc)}
                            />
                          );
                        })}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-stone-200/80 dark:border-stone-800">
                        {([
                          { slot: 'cluster_dig_dive', label: 'Bit Dive Sprite Sheet', code: 'clusters.bit.dig.dive_sprite' },
                          { slot: 'cluster_dig_1', label: 'Bit Digging Frame 1 Sheet', code: 'clusters.bit.dig.sprite_1' },
                          { slot: 'cluster_dig_2', label: 'Bit Digging Frame 2 Sheet', code: 'clusters.bit.dig.sprite_2' },
                          { slot: 'cluster_dig_3', label: 'Bit Digging Frame 3 Sheet', code: 'clusters.bit.dig.sprite_3' },
                        ] as const).map((item) => (
                          <PackSpriteUpload
                            key={item.slot}
                            project={project}
                            onChange={onChange}
                            slot={item.slot}
                            label={__t(item.label)}
                            code={item.code}
                            hint={__t("Custom PNG sheet installed directly onto the cluster bit digging record field.")}
                            warning={
                              primaryBuilderOn(project) &&
                              bitBuilderMode(project) !== null &&
                              (project.behaviorArt?.dig?.mode ?? 'inherit') !== 'native'
                                ? 'Sprite Builder owns bit digging art: set Dig role to Native in Hold & Sprite Builder to use this sheet.'
                                : undefined
                            }
                          />
                        ))}
                      </div>
                    </div>
                  )}

                </div>
              )}

              {clusterView === 'sounds' && (
                <div className="space-y-4">
                  <div className="space-y-3">
                    <SubSectionTitle
                      title={__t("Flight & Blast Sounds")}
                      code="clusters.bit.flight_sound, clusters.bit.explosion_sound"
                      desc={__t("Native WA sample ids for the bit itself: the loop it hums in flight and the warning it plays before a timed blast.")}
                      right={<Volume2 className="h-4 w-4 text-forge-500" aria-hidden="true" />}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      {bitNum('flight_sound', 'Bit Flight Sound', 'clusters.bit.flight_sound', 0, 'Native sound ID looped while the bit flies (0 = silent).', { min: 0 })}
                      {bitNum('explosion_sound', 'Warning Sound ID', 'clusters.bit.explosion_sound.sound', 0, 'Native sound ID played before the bit detonates.', { min: 0 })}
                      {bitNum('explosion_sound_before', 'Warning Lead Time', 'clusters.bit.explosion_sound.before', 0, 'Milliseconds before detonation to play the warning sound.', { min: 0, step: 100, unit: 'ms' })}
                      <div className="flex items-end">
                        <CheckboxCard
                          checked={!!clustlet.explosion_sound_enabled}
                          onChange={(v) => updateClustlet({ explosion_sound_enabled: v })}
                          label={__t("Play Pre-Blast Warning")}
                          code="clusters.bit.explosion_sound.enabled"
                          desc={__t("Plays the warning sound shortly before a timed bit explosion.")}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
                    <SubSectionTitle
                      title={__t("Bit Action Sounds")}
                      code="clusters.bit.bounce.sound, clusters.bit.roam, clusters.bit.dig.sound"
                      desc={__t("Sounds each bit behaviour plays. Values are kept when you switch the bit action, so all four rows stay editable.")}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      {bitNum('bounce_sound', 'Bounce Sound', 'clusters.bit.bounce.sound', 0, 'Native sound ID played on bounce (0 = silent).', { min: 0 })}
                      {bitRoamNum('edge_jump_sound', 'Edge Jump Sound', 'clusters.bit.roam.edge_jump.sound', 'Native sound ID played at ledge jumps (0 = silent).', { min: 0 })}
                      {bitRoamNum('jump_sound', 'Jump Sound', 'clusters.bit.roam.jump.sound', 'Native sound ID played on hop (0 = silent).', { min: 0 })}
                      {bitDigNum('sound', 'Dig Sound', 'clusters.bit.dig.sound', 'Native digging sound ID (0 = silent).', { min: 0 })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {hasFire && (
            <div className="space-y-3 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SubSectionTitle
                  title={__t("Spreading Fire Settings")}
                  code={hasClusters ? 'wa.fire.spawn (Lua)' : 'missile.fire (Native)'}
                />
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    hasClusters
                      ? 'border-amber-400/70 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'border-sky-300/80 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-950/40 dark:text-sky-300'
                  }`}
                >
                  {hasClusters ? __t('Lua path') : __t('Native path')}
                </span>
              </div>

              {hasClusters && isNativeAirstrike && (
                <div className="rounded-lg border border-amber-300/80 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200">
                  {__t('Native air strikes cannot run Lua on_explode. Enable Airstrike Takeover, or turn off Cluster Bits to use native missile.fire.')}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {hasClusters ? (
                  <div>
                    <TooltipLabel
                      label={__t("Triggers On")}
                      code="wa.fire.spawn"
                      desc={__t("Which detonations spawn flames when paired with Cluster Bits.")}
                    />
                    <select
                      value={luaFireTarget}
                      onChange={(e) =>
                        onChange({
                          fireConfig: {
                            ...project.fireConfig,
                            target: e.target.value as 'main' | 'bit' | 'all',
                          },
                        })
                      }
                      className={selectClass}
                    >
                      <option value="main">{__t('Main Round')}</option>
                      <option value="bit">{__t('Cluster Bits')}</option>
                      <option value="all">{__t('Main + Cluster Bits')}</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <TooltipLabel
                      label={__t("Spread Delay")}
                      code="missile.fire.spread_delay_ms"
                      desc={__t("Milliseconds before a flame spawns the next spreading generation.")}
                    />
                    <UnitNumberInput
                      value={project.fireConfig.spread_delay_ms}
                      onChange={(e) =>
                        onChange({ fireConfig: { ...project.fireConfig, spread_delay_ms: Number(e.target.value) } })
                      }
                      unit="ms"
                    />
                  </div>
                )}

                <div>
                  <TooltipLabel
                    label={__t("Burn Duration")}
                    code={hasClusters ? 'duration' : 'missile.fire.burn_time_ms'}
                    desc={__t("Nominal settled burn time before flames go out.")}
                  />
                  <UnitNumberInput
                    value={project.fireConfig.burn_time_ms}
                    onChange={(e) =>
                      onChange({ fireConfig: { ...project.fireConfig, burn_time_ms: Number(e.target.value) } })
                    }
                    unit="ms"
                  />
                </div>

                <div>
                  <TooltipLabel
                    label={hasClusters ? __t("Flame Count") : __t("Spread Generations")}
                    code={hasClusters ? 'count' : 'missile.fire.spread_generations'}
                    desc={
                      hasClusters
                        ? __t("Number of flames spawned by wa.fire.spawn.")
                        : __t("How many times flames can branch outward (0 keeps initial flames only).")
                    }
                  />
                  <NumberInput
                    min={0}
                    max={25}
                    value={project.fireConfig.spread_generations}
                    onChange={(e) =>
                      onChange({ fireConfig: { ...project.fireConfig, spread_generations: Number(e.target.value) } })
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <TooltipLabel
                    label={__t("Fuel Burn Mode")}
                    code={hasClusters ? 'decay_mode' : 'missile.fire.decay_mode'}
                    desc={__t("Controls whether flames decay immediately while burning or hold until the next turn start.")}
                  />
                  <select
                    value={
                      project.fireConfig.decay_mode === 'at_turn_start'
                        ? 'at_turn_start'
                        : 'instant'
                    }
                    onChange={(e) =>
                      onChange({ fireConfig: { ...project.fireConfig, decay_mode: e.target.value as any } })
                    }
                    className={selectClass}
                  >
                    <option value="instant">{__t("Instant (Drains immediately while burning)")}</option>
                    <option value="at_turn_start">{__t("At Turn Start (Holds until turn start)")}</option>
                  </select>
                </div>

                {hasClusters && (
                  <>
                    <div>
                      <TooltipLabel
                        label={__t("Flame Damage")}
                        code="damage"
                        desc={__t("Damage value passed to wa.fire.spawn (WA Petrol Bomb default is 20).")}
                      />
                      <NumberInput
                        min={0}
                        max={200}
                        value={project.fireConfig.damage ?? 20}
                        onChange={(e) =>
                          onChange({
                            fireConfig: {
                              ...project.fireConfig,
                              damage: Number(e.target.value),
                            },
                          })
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <TooltipLabel
                        label={__t("Upward Power")}
                        code="up_power"
                        desc={__t("Upward splash power passed to wa.fire.spawn (default 100).")}
                      />
                      <NumberInput
                        min={0}
                        max={500}
                        value={project.fireConfig.up_power ?? 100}
                        onChange={(e) =>
                          onChange({
                            fireConfig: {
                              ...project.fireConfig,
                              up_power: Number(e.target.value),
                            },
                          })
                        }
                        className={inputClass}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {/* PANEL 4: Sprites, Trail & Native Audio */}
      {normalizedTab === 'sprite' && (
        <div className="p-4 sm:p-5 space-y-5">
          <SectionHeader
            title={__t("Sprites, Trail & Native Audio")}
            code="missile.sprite / trail / sounds"
            icon={<Sliders className="h-4 w-4 text-forge-500" aria-hidden="true" />}
            desc={__t("Built-in stock sprite IDs, particle smoke trails, impact debris, and native sound IDs. Custom PNG missile flight sheets live in Hold & Sprites.")}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Left column: Stock sprite & strike body sheet */}
            <div className="space-y-4">
              {(() => {
                const spriteBuilderOwnsMain = !isStrike && primaryBuilderOn(project);
                return (
                  <div className="space-y-3 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <SubSectionTitle
                        title={
                          spriteBuilderOwnsMain
                            ? __t('Managed by Sprite Builder')
                            : __t('Stock Missile Sprite')
                        }
                        code="missile.sprite (Record 0x14)"
                        desc={
                          spriteBuilderOwnsMain
                            ? __t('Sprite Builder owns primary projectile art and hides the stock sprite automatically.')
                            : __t('Built-in WA projectile art. Choose Hidden when using custom sheets in Hold & Sprites.')
                        }
                      />
                      {!isStrike && onOpenFlightBuilder && (
                        <button
                          type="button"
                          onClick={() => onOpenFlightBuilder('primary')}
                          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-700/70 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-900/60 cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          {__t('Open Sprite Builder')}
                        </button>
                      )}
                    </div>
                    {spriteBuilderOwnsMain ? (
                      <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-200">
                        {__t(
                          'Custom flight art, rotation, offset, and strip animation are controlled in Sprite Builder. Disable Missile Flight Sprite there to restore stock WA record sprite fields.',
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <TooltipLabel
                            label={__t("Stock Sprite Preset")}
                            code="missile.sprite"
                            desc={__t("Choose built-in WA weapon art, or Hidden when drawing custom Sprite Builder frames.")}
                          />
                          <select
                            value={
                              project.recordOverrides['missile.sprite'] !== undefined
                                ? String(project.recordOverrides['missile.sprite'])
                                : project.missileSprite?.hideStock
                                  ? '0'
                                  : project.missileSprite?.stockSprite || String(field('missile.sprite', 'bazooka'))
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '0') {
                                updateOverride('missile.sprite', 0);
                                onChange({
                                  missileSprite: {
                                    ...project.missileSprite,
                                    hideStock: true,
                                  },
                                });
                              } else {
                                updateOverride('missile.sprite', val);
                                onChange({
                                  missileSprite: {
                                    ...project.missileSprite,
                                    stockSprite: val,
                                    hideStock: false,
                                  },
                                });
                              }
                            }}
                            className={selectClass}
                          >
                            {STOCK_MISSILE_SPRITES.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.id === '0' ? __t(s.name) : s.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <StockSpriteInput
                              id="missile-sprite-raw"
                              label={__t("Raw Sprite Name or ID")}
                              code="missile.sprite"
                              placeholder={__t("0 or bazooka")}
                              value={
                                project.recordOverrides['missile.sprite'] !== undefined
                                  ? String(project.recordOverrides['missile.sprite'])
                                  : ''
                              }
                              onChange={(rawVal) => {
                                const val = rawVal.trim();
                                if (val === '') {
                                  updateOverride('missile.sprite', undefined);
                                } else if (!isNaN(Number(val))) {
                                  updateOverride('missile.sprite', Number(val));
                                } else {
                                  updateOverride('missile.sprite', val);
                                }
                              }}
                              desc={__t("Optional numeric sprite ID or internal name override. Leave blank to use the preset above.")}
                            />
                            {project.recordOverrides['missile.sprite'] === undefined && (
                              <StockSpriteThumb
                                value={
                                  project.missileSprite?.enabled && project.missileSprite?.hideStock
                                    ? 0
                                    : field('missile.sprite', project.body.sprite)
                                }
                              />
                            )}
                          </div>
                          {animField('missile.animation', 'Flight Animation', 0)}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* An air strike's own bomb art, or any native weapon whose claim
                  names a pack sheet as its `sprite` (replaces the weapon's
                  record sprite id cleanly without Sprite Builder). */}
              {(isStrike ||
                !(project.missileSprite?.enabled && project.missileSprite?.mode === 'custom') ||
                !!project.packArt?.strike_sprite) && (
                <div className="space-y-3 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
                  <SubSectionTitle
                    title={isStrike ? __t('Strike Munition Art') : __t('Weapon Art Sheet')}
                    code="sprite (body 0x74)"
                    desc={
                      isStrike
                        ? 'Air strikes fire created munitions without a primary launcher missile, so custom bomb art goes here.'
                        : 'Optional pack PNG installed via top-level `sprite` to replace WA\'s stock missile sprite (such as a 32-frame directional or spinning strip) without using Sprite Builder.'
                    }
                  />
                  <PackSpriteUpload
                    project={project}
                    onChange={onChange}
                    slot="strike_sprite"
                    label={isStrike ? __t('Munition Sheet') : __t('Art Sheet')}
                    code="sprite"
                    hint={
                      isStrike
                        ? "Installed on the air strike munition body. 32 direction frames match WA's airmisl order."
                        : 'Installed as the weapon own sprite at load, so the stock missile art is replaced by this sheet wherever the game draws it.'
                    }
                    rotate={{
                      onRotate: () => updateOverride('missile.animation', 2),
                    }}
                  />
                </div>
              )}
            </div>

            {/* Right column: Particle Trail */}
            <div className="space-y-3.5 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SubSectionTitle
                  title={__t("Particle Trail & Debris")}
                  code="missile.trail"
                  desc={__t("Stock smoke, sparks, underwater bubbles, and impact particles.")}
                />
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={!!field('missile.trail.enabled', false)}
                    onChange={(e) => {
                      if (!e.target.checked) {
                        updateOverride('missile.trail.enabled', false);
                        return;
                      }
                      updateOverrides({
                        'missile.trail.enabled': true,
                        ...(field('missile.trail.power', undefined) === undefined
                          ? {
                              'missile.trail.power': 25,
                              'missile.trail.speed': 250,
                              'missile.trail.sprite': 'smklt25',
                            }
                          : {}),
                      });
                    }}
                    className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                  />
                  <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Enable Trail")}</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
{__t("Presets:")}
</span>
                <button
                  type="button"
                  onClick={() =>
                    updateOverrides({
                      'missile.trail.enabled': true,
                      'missile.trail.sprite': 'smklt25',
                      'missile.trail.power': 25,
                      'missile.trail.speed': 250,
                    })
                  }
                  className="rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                >{__t("Smoke")}</button>
                <button
                  type="button"
                  onClick={() =>
                    updateOverrides({
                      'missile.trail.enabled': true,
                      'missile.trail.sprite': 'firehit',
                      'missile.trail.power': 40,
                      'missile.trail.speed': 180,
                    })
                  }
                  className="rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                >{__t("Sparks")}</button>
                <button
                  type="button"
                  onClick={() =>
                    updateOverrides({
                      'missile.trail.enabled': true,
                      'missile.trail.sprite': 'smkdrk20',
                      'missile.trail.power': 50,
                      'missile.trail.speed': 320,
                    })
                  }
                  className="rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                >{__t("Heavy Smoke")}</button>
                <button
                  type="button"
                  onClick={() => updateOverride('missile.trail.enabled', false)}
                  className="rounded-md px-2 py-1 text-[11px] font-medium text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 whitespace-nowrap shrink-0 cursor-pointer"
                >{__t("Clear")}</button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <TooltipLabel label={__t("Trail Density")} code="missile.trail.power" desc={__t("Emission density of trail particles.")} />
                  <NumberInput
                    min={1}
                    max={100}
                    value={field('missile.trail.power', 25)}
                    onChange={(e) => updateOverride('missile.trail.power', Number(e.target.value))}
                    disabled={!field('missile.trail.enabled', false)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <TooltipLabel label={__t("Ejection Speed")} code="missile.trail.speed" desc={__t("Initial ejection speed of trail particles.")} />
                  <NumberInput
                    min={0}
                    max={1000}
                    step={10}
                    value={field('missile.trail.speed', 250)}
                    onChange={(e) => updateOverride('missile.trail.speed', Number(e.target.value))}
                    disabled={!field('missile.trail.enabled', false)}
                    className={inputClass}
                  />
                </div>

                <StockSpriteInput
                  id="trail-sprite"
                  label={__t("Trail Particle Sprite")}
                  code="missile.trail.sprite"
                  value={field('missile.trail.sprite', 'smklt25')}
                  onChange={(v) => updateOverride('missile.trail.sprite', v)}
                  options={TRAIL_SPRITES}
                  disabled={!field('missile.trail.enabled', false)}
                  desc={__t("Stock sprite name or ID; replaced if a custom trail sheet is uploaded. 0 disables the trail.")}
                />

                <div>
                  <TooltipLabel
                    label={__t("Underwater Bubbles / sec")}
                    code="missile.trail.bubbles_per_second"
                    desc={__t("Bubble emission rate when travelling underwater (0 disables bubbles).")}
                  />
                  <NumberInput
                    min={0}
                    max={20}
                    step={0.25}
                    value={field('missile.trail.bubbles_per_second', 0)}
                    onChange={(e) =>
                      updateOverride('missile.trail.bubbles_per_second', Number(e.target.value))
                    }
                    disabled={!field('missile.trail.enabled', false)}
                    className={inputClass}
                  />
                </div>
              </div>

              <PackSpriteUpload
                project={project}
                onChange={onChange}
                slot="missile_trail"
                label={__t("Custom Trail Sheet")}
                code="missile.trail.sprite"
                hint={__t("Replaces the stock trail sprite for this weapon; density and speed above still apply.")}
                onUpload={() => {
                  const updated = { ...project.recordOverrides };
                  updated['missile.trail.enabled'] = true;
                  if (updated['missile.trail.power'] === undefined) {
                    updated['missile.trail.power'] = 25;
                  }
                  if (updated['missile.trail.speed'] === undefined) {
                    updated['missile.trail.speed'] = 250;
                  }
                  onChange({ recordOverrides: updated });
                }}
              />

              <CheckboxCard
                checked={!!field('missile.impact_particles', false)}
                onChange={(v) => updateOverride('missile.impact_particles', v)}
                label={__t("Holy Impact Particles")}
                code="missile.impact_particles"
                desc={__t("Adds a lingering sparkle particle burst on impact and detonation (Holy Hand Grenade style).")}
              />
            </div>
          </div>

          {/* Native Sound & Dive Indices */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t("Native Sound & Dive Indices")}
              code="flight_sound, launch_sound, bounce.sound, dig.dive_sprite"
              desc={__t("Built-in WA sound IDs for launch, flight loops, bounces, and terrain dive sprite.")}
              right={<Volume2 className="h-4 w-4 text-forge-500" aria-hidden="true" />}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <TooltipLabel
                  label={__t("In-Flight Loop Sound")}
                  code="missile.flight_sound"
                  desc={__t("Continuous sound ID looped during flight (95 for a rocket hum, 0 = silent).")}
                />
                <input
                  type="number"
                  min={0}
                  placeholder={__t("95 (0 = silent)")}
                  value={field('missile.flight_sound', '')}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    updateOverride('missile.flight_sound', val === '' ? undefined : Number(val));
                  }}
                  className={inputClass}
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Launch Sound")}
                  code="missile.launch_sound"
                  desc={__t("Sound ID played once when the projectile fires (0 = none).")}
                />
                <input
                  type="number"
                  min={0}
                  placeholder={__t("42 (0 = none)")}
                  value={field('missile.launch_sound', '')}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    updateOverride('missile.launch_sound', val === '' ? undefined : Number(val));
                  }}
                  className={inputClass}
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Bounce Sound")}
                  code="missile.bounce.sound"
                  desc={__t("Sound ID played when bouncing off terrain.")}
                />
                <input
                  type="number"
                  min={0}
                  placeholder="110"
                  value={field('missile.bounce.sound', '')}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    updateOverride('missile.bounce.sound', val === '' ? undefined : Number(val));
                  }}
                  className={inputClass}
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t("Dive Sprite ID")}
                  code="missile.dig.dive_sprite"
                  desc={__t("Stock sprite ID shown while diving or drilling into landscape.")}
                />
                <NumberInput
                  min={0}
                  value={project.digConfig.dive_sprite ?? 0}
                  onChange={(e) =>
                    onChange({
                      digConfig: {
                        ...project.digConfig,
                        dive_sprite: Number(e.target.value),
                      },
                    })
                  }
                  className={inputClass}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PANEL 6a: Flame Thrower (spray family) */}
      {normalizedTab === 'flame' && (
        <div className="p-4 sm:p-5 space-y-5">
          <SectionHeader
            title={__t("Flame Thrower")}
            code="flame_thrower"
            icon={<Flame className="h-4 w-4 text-forge-500" aria-hidden="true" />}
            desc={__t("Spray settings: how many flames one use releases, how each flame spreads and burns, and how the fire decays.")}
          />
          <p className="rounded-lg bg-amber-50/70 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            A spray is WA's own family (fire type 1, method 1). It shares only the flame count
            with the guns; the rest is the fire each flame builds, so gun fields do not apply.
            The stock Flame Thrower releases 56 flames that do not spread, 400 ms apart when
            they do, burning 2000 ms with instant decay.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {numField('flame_thrower.flames', 'Flames per Use', 56, 'Flames released by one trigger pull. The power dial runs from 1 flame to 112.', { min: 1, max: 112 })}
            {numField('flame_thrower.spread_generations', 'Spreading Generations', 0, 'Successive generations each flame sheds. 0 keeps only the first flames, as the stock Flame Thrower does.', { min: 0, max: 16 })}
            {numField('flame_thrower.spread_delay_ms', 'Spread Delay', 400, 'Delay before a flame sheds the next generation. Native fire checks this in 20 ms steps.', { min: 0, max: 5000, step: 20, unit: 'ms' })}
            {numField('flame_thrower.burn_time_ms', 'Burn Time', 2000, 'How long each flame stays alight.', { min: 0, max: 20000, step: 100, unit: 'ms' })}
            <div>
              <TooltipLabel
                label={__t("Fire Decay Mode")}
                code="flame_thrower.decay_mode"
                desc={__t("Instant drains while burning; at_turn_start holds until the next turn start.")}
                htmlFor="flame-decay"
              />
              <select
                id="flame-decay"
                value={String(field('flame_thrower.decay_mode', 0))}
                onChange={(e) => updateOverride('flame_thrower.decay_mode', Number(e.target.value))}
                className={selectClass}
              >
                <option value="0">{__t("Instant (0)")}</option>
                <option value="1">{__t("At Turn Start (1)")}</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* PANEL 6a2: Armageddon (takeover + native meteor for special subtype 24) */}
      {normalizedTab === 'armageddon' && (
        <div className="p-4 sm:p-5 space-y-5">
          <ArmageddonCard
            project={project}
            bundleWeapons={bundleWeapons}
            onChange={onChange}
          />
          {isArmageddonWeapon && (
            <>
          <SectionHeader
            title={__t("Armageddon Meteor")}
            code={`${MP}meteor`}
            icon={<Flame className="h-4 w-4 text-forge-500" aria-hidden="true" />}
            desc={__t("Special subtype 24 keeps the falling meteor in its own record group, four bytes before a missile body. WA reads it only for this subtype.")}
          />
          <p className="rounded-lg border border-amber-200/70 bg-amber-50/70 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
{__t("The stock meteor falls, bounces off the ground, then explodes. Fire subtype 24 is what makes WA read this body, so keep it set on the Special Tool tab.")}
          </p>

          <SubSectionTitle
            title={__t("Meteor Art & Outline")}
            desc={__t("Stock art the engine draws for the falling meteor and its collision outline clearance.")}
            code={`${MP}sprite`}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <StockSpriteInput
              id="meteor-sprite"
              label={__t("Meteor Sprite")}
              code={`${MP}sprite`}
              value={field(`${MP}sprite`, '')}
              onChange={(v) => updateOverride(`${MP}sprite`, v)}
              desc={__t("Stock sprite the engine draws for the meteor.")}
            />
            {animField(`${MP}animation`, 'Meteor Animation Mode', 0)}
            {numField(`${MP}collision_shape`, 'Collision Outline Preset', 0, 'Native numeric collision outline clearance preset.', { min: 0, max: 8 })}
          </div>

          <SubSectionTitle title={__t("Flight")} desc={__t("Launch speed, gravity and the fuse that ends the fall.")} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {numField(`${MP}speed_pct`, 'Initial Speed (%)', 100, 'Multiplier for the meteor launch velocity (100 = normal).', { min: 0, max: 500, unit: '%' })}
            {numField(`${MP}gravity_pct`, 'Gravity (%)', 100, 'Downward acceleration multiplier (100 = normal WA gravity).', { min: 0, max: 500, unit: '%' })}
            {numField(`${MP}wind_pct`, 'Wind Sensitivity (%)', 100, 'Horizontal wind response (100 = full bazooka drift).', { min: 0, max: 500, unit: '%' })}
            {numField(`${MP}random_motion`, 'Random Motion', 0, 'Native random wobble added to the flight path.', { min: 0, max: 100 })}
            {numField(`${MP}fuse`, 'Fuse Timer (ms)', 0, 'Native explosion countdown in milliseconds (0 disables the timer).', { min: 0, max: 60000, step: 50, unit: 'ms' })}
            {numField(`${MP}countdown`, 'Visible Countdown Timer', 0, 'Countdown displayed above the meteor (0 hides it).', { min: 0, max: 60000, step: 50, unit: 'ms' })}
            {numField(`${MP}flight_sound`, 'Flight Sound', 0, 'Native sound id played while the meteor falls (0 = silent).', { min: 0, max: 200 })}
            {numField(`${MP}explosion_sound.sound`, 'Explosion Sound', 0, 'Native sound id played at detonation (0 = silent).', { min: 0, max: 200 })}
            {numField(`${MP}explosion_sound.before`, 'Explosion Sound Delay (ms)', 0, 'Delay between the blast and its sound.', { min: 0, max: 5000, step: 10, unit: 'ms' })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <CheckboxCard
              checked={Boolean(field(`${MP}alarm_worms`, false))}
              onChange={(v) => updateOverride(`${MP}alarm_worms`, v)}
              label={__t("Alarm Worms Nearby")}
              code={`${MP}alarm_worms`}
              desc={__t("Nearby worms gasp shortly before the meteor detonates.")}
            />
            <CheckboxCard
              checked={Boolean(field(`${MP}impact_particles`, false))}
              onChange={(v) => updateOverride(`${MP}impact_particles`, v)}
              label={__t("Holy Impact Particles")}
              code={`${MP}impact_particles`}
              desc={__t("Brief particle trail after impact (Holy Hand Grenade style).")}
            />
            <CheckboxCard
              checked={Boolean(field(`${MP}explode_on_space`, false))}
              onChange={(v) => updateOverride(`${MP}explode_on_space`, v)}
              label={__t("Detonate on Space")}
              code={`${MP}explode_on_space`}
              desc={__t("Lets the player press Space mid-flight to detonate.")}
            />
            <CheckboxCard
              checked={Boolean(field(`${MP}explosion_sound.enabled`, false))}
              onChange={(v) => updateOverride(`${MP}explosion_sound.enabled`, v)}
              label={__t("Play Explosion Sound")}
              code={`${MP}explosion_sound.enabled`}
              desc={__t("Whether WA plays a native sound when the meteor explodes.")}
            />
          </div>

          <SubSectionTitle
            title={__t("Detonate On Contact With")}
            desc={__t("Which entities end the flight and detonate the meteor.")}
            code={`${MP}ends_on_contact`}
          />
          {maskGrid(
            `${MP}ends_on_contact`,
            (field(`${MP}ends_on_contact`, undefined) || {
              land: true,
              worms: true,
              mines: true,
              crates: true,
              water: true,
            }) as CollisionMask
          )}

          <SubSectionTitle
            title={__t("Explosion")}
            desc={__t("Blast power, knockback and the blast sound.")}
            code={`${MP}explosion.power`}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {numField(`${MP}explosion.power`, 'Explosion Power (Radius & Damage)', 0, 'Combined blast damage and terrain cut radius (WA power value).', { min: 0, max: 200 })}
            {numField(`${MP}explosion.push_pct`, 'Knockback Push (%)', 100, 'Knockback percentage applied to worms and objects (100 = normal).', { min: 0, max: 500, unit: '%' })}
            {numField(`${MP}explosion.bias`, 'Blast Bias', 0, 'Vertical blast elevation bias.', { min: -100, max: 100 })}
            {numField(`${MP}explosion.variation`, 'Explosion Variation', 0, 'Random spread added to the blast power.', { min: 0, max: 100 })}
          </div>

          <SubSectionTitle
            title={__t("Meteor Trail")}
            desc={__t("Stock particle trail behind the falling meteor.")}
            code={`${MP}trail.sprite`}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <CheckboxCard
              checked={meteorTrailOn}
              onChange={(v) => updateOverride(`${MP}trail.enabled`, v)}
              label={__t("Enable Visual Trail")}
              code={`${MP}trail.enabled`}
              desc={__t("Writes the trail block when on; leaves the donor trail alone when off.")}
            />
            <StockSpriteInput
              id="meteor-trail-sprite"
              label={__t("Trail Particle Sprite")}
              code={`${MP}trail.sprite`}
              value={field(`${MP}trail.sprite`, '')}
              onChange={(v) => updateOverride(`${MP}trail.sprite`, v)}
              options={TRAIL_SPRITES}
              disabled={!meteorTrailOn}
              desc={__t("Stock trail sprite; 0 disables the trail.")}
            />
            {numField(`${MP}trail.power`, 'Trail Density', 0, 'Emission density of trail particles.', { min: 0, max: 100, step: 5 })}
            {numField(`${MP}trail.speed`, 'Trail Speed', 0, 'Initial ejection speed of trail particles.', { min: 0, max: 1000, step: 10 })}
            {numField(`${MP}trail.bubbles_per_second`, 'Water Bubbles / sec', 0, 'Bubble rate when travelling underwater (0.25 steps).', { min: 0, max: 20, step: 0.25 })}
          </div>

          <SubSectionTitle
            title={__t("Flight Action")}
            desc={__t("Meteor behaviour in flight. The stock Armageddon bounces.")}
            code={`${MP}action`}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <TooltipLabel
                label={__t("Meteor Action")}
                code={`${MP}action`}
                desc={__t("None flies straight, Bounce rebounds off terrain, Homing steers at the target.")}
                htmlFor="meteor-action"
              />
              <select
                id="meteor-action"
                value={meteorAction}
                onChange={(e) => setMeteorAction(e.target.value as MissileAction)}
                className={selectClass}
              >
                <option value="none">{__t("None (0)")}</option>
                <option value="bounce">{__t("Bounce (2)")}</option>
                <option value="homing">{__t("Homing (1)")}</option>
                {meteorAction === 'roam' && <option value="roam">{__t("Roam (3, kept from the record)")}</option>}
                {meteorAction === 'dig' && <option value="dig">{__t("Dig (4, kept from the record)")}</option>}
              </select>
            </div>
          </div>

          {meteorAction === 'bounce' && (
            <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
              <SubSectionTitle
                title={__t("Bounce")}
                desc={__t("How the meteor rebounds, and the small blast a bounce can spawn.")}
                code={`${MP}bounce.hits`}
              />
              {maskGrid(`${MP}bounce.hits`, (field(`${MP}bounce.hits`, undefined) || {}) as CollisionMask)}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {numField(`${MP}bounce.bounciness`, 'Bounciness Boost', 0, 'Extra bounce relative to the Grenade (0 = Grenade).', { min: 0, max: 10, step: 0.1 })}
                {numField(`${MP}bounce.max_bounces`, 'Max Bounces', 0, 'Terrain contacts before detonation (0 keeps the fuse timer).', { min: 0, max: 50 })}
                {numField(`${MP}bounce.terrain_keep_speed_pct`, 'Speed Retained on Bounce (%)', 75, 'Percentage of velocity preserved after hitting terrain.', { min: 0, max: 100, unit: '%' })}
                {numField(`${MP}bounce.sound`, 'Bounce Sound', 0, 'Native sound id played on every bounce (0 = silent).', { min: 0, max: 200 })}
                {numField(`${MP}bounce.contact_sides`, 'Bounce Contact Sides', 0, 'Bitmask of the sides that count as a terrain contact (8 = all sides).', { min: 0, max: 15 })}
                {numField(`${MP}bounce.extra_reverse_chance_pct`, 'Extra Reverse Chance (%)', 0, 'Chance that a bounce also reverses direction.', { min: 0, max: 100, unit: '%' })}
                {numField(`${MP}bounce.explosion.power`, 'Bounce Explosion Power', 0, 'Power of the blast a bounce spawns (0 = no blast).', { min: 0, max: 200 })}
                {numField(`${MP}bounce.explosion.push_pct`, 'Bounce Knockback Push (%)', 0, 'Knockback percentage of the bounce blast.', { min: 0, max: 500, unit: '%' })}
                {numField(`${MP}bounce.explosion.bias`, 'Bounce Blast Bias', 0, 'Vertical bias of the bounce blast.', { min: -100, max: 100 })}
                {numField(`${MP}bounce.explosion.variation`, 'Bounce Explosion Variation', 0, 'Random spread of the bounce blast power.', { min: 0, max: 100 })}
              </div>
            </div>
          )}

          {meteorAction === 'homing' && (
            <div className="space-y-3 border-t border-stone-200/80 pt-3 dark:border-stone-800">
              <SubSectionTitle
                title={__t("Homing")}
                desc={__t("Steering, arming and the art WA draws while the meteor homes in.")}
                code={`${MP}homing.kind`}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <TooltipLabel
                    label={__t("Homing Kind")}
                    code={`${MP}homing.kind`}
                    desc={__t("How the meteor steers once armed.")}
                    htmlFor="meteor-homing-kind"
                  />
                  <select
                    id="meteor-homing-kind"
                    value={String(Number(field(`${MP}homing.kind`, 0)))}
                    onChange={(e) => updateOverride(`${MP}homing.kind`, Number(e.target.value))}
                    className={selectClass}
                  >
                    <option value="0">{__t("Off (0)")}</option>
                    <option value="1">{__t("Lock-on (1)")}</option>
                    <option value="2">{__t("Dodge (2)")}</option>
                  </select>
                </div>
                {numField(`${MP}homing.arm`, 'Arming Delay (ms)', 0, 'Free flight drift before homing propulsion activates.', { min: 0, max: 60000, step: 50, unit: 'ms' })}
                {numField(`${MP}homing.time`, 'Homing Duration (ms)', 5000, 'How long active target steering continues.', { min: 0, max: 60000, step: 50, unit: 'ms' })}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <StockSpriteInput
                  id="meteor-homing-sprite"
                  label={__t("Homing Sprite")}
                  code={`${MP}homing.sprite`}
                  value={field(`${MP}homing.sprite`, '')}
                  onChange={(v) => updateOverride(`${MP}homing.sprite`, v)}
                  desc={__t("Stock sprite shown while homing.")}
                />
                {animField(`${MP}homing.animation`, 'Homing Animation Mode', 0)}
                <StockSpriteInput
                  id="meteor-homing-trail-sprite"
                  label={__t("Homing Trail Sprite")}
                  code={`${MP}homing.trail.sprite`}
                  value={field(`${MP}homing.trail.sprite`, '')}
                  onChange={(v) => updateOverride(`${MP}homing.trail.sprite`, v)}
                  options={TRAIL_SPRITES}
                  desc={__t("Stock trail sprite emitted while homing (0 or blank disables it).")}
                />
                {numField(`${MP}homing.trail.power`, 'Homing Trail Density', 0, 'Particle density while homing.', { min: 0, max: 100, step: 5 })}
                {numField(`${MP}homing.trail.speed`, 'Homing Trail Speed', 0, 'Particle ejection speed while homing.', { min: 0, max: 1000, step: 10 })}
                {numField(`${MP}homing.trail.bubbles_per_second`, 'Homing Bubbles / sec', 0, 'Underwater bubble rate while homing (0.25 steps).', { min: 0, max: 20, step: 0.25 })}
              </div>
            </div>
          )}
            </>
          )}
        </div>
      )}

      {/* PANEL 6b: Firearm Specs */}
      {normalizedTab === 'gun' && (
        <div className="p-4 sm:p-5 space-y-5">
          <SectionHeader
            title={__t("Firearm Specs")}
            code="gun"
            icon={<Crosshair className="h-4 w-4 text-forge-500" aria-hidden="true" />}
            desc={__t("Instant-hit raycast firearm settings: damage, shots fired, spread cones, multi-pellet bursts, and hit targets.")}
          />


          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <TooltipLabel
                label={__t("Damage per Projectile")}
                code="gun.damage"
                desc={__t("Damage dealt per raycast hit (offset 0x5c).")}
                htmlFor="gun-damage"
              />
              <UnitNumberInput
                id="gun-damage"
                min={0}
                max={500}
                value={body.damage}
                onChange={(e) => updateBody({ damage: Number(e.target.value) })}
                title={buildTooltip(__t('Damage dealt per raycast hit.'), 'gun.damage')}
                unit="dmg"
              />
            </div>
            {firingSubtypeField('gun')}
            {numField('gun.bullets', 'Bullets per Trigger', 1, 'Number of sequential shots fired per trigger pull.', { min: 0, max: 50 })}
            {numField('gun.spread_deg', 'Aim Spread Cone', 0, 'Total angular spread cone centered on the aim line.', { min: 0, max: 45, unit: 'deg' })}
            {numField('gun.shot_interval_ms', 'Shot Interval', 0, 'Delay in milliseconds between consecutive shots.', { min: 0, step: 20, unit: 'ms' })}
            {numField('gun.burst_size', 'Pellets per Shot', 0, 'Number of pellets fired at once per shot (like the Shotgun).', { min: 0, max: 50 })}
            {numField('gun.burst_spread_deg', 'Pellet Spread Cone', 0, 'Angular spread cone within a single multi-pellet shot.', { min: 0, max: 90, unit: 'deg' })}
            {numField('gun.impact_effect', 'Impact Effect ID', 0, 'Native visual effect spawned where bullets hit.')}
            {numField('gun.explosion.bias', 'Impact Blast Bias', 0, 'Vertical elevation bias at bullet impact points.')}
            {numField('gun.explosion.push_pct', 'Impact Knockback', 100, 'Knockback percentage applied per bullet hit.', { min: 0, max: 400, unit: '%' })}
            {numField('gun.explosion.variation', 'Impact Damage Spread', 0, 'Random variation applied to bullet impact damage.')}
          </div>

          <div className="space-y-2 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t("Bullet Hit Targets")}
              code="gun.hits"
              desc={__t("Entities and terrain that raycast bullets collide with.")}
            />
            {maskGrid('gun.hits', (field('gun.hits', undefined) || {}) as CollisionMask)}
          </div>
        </div>
      )}

      {/* PANEL 7: Tool & Setup (Mine / Teleport / Arrow / Special) */}
      {normalizedTab === 'gun_mine' && (
        <div className="p-4 sm:p-5 space-y-5">
          {project.fireType === 'drop' && !body.fuse && (
            <>
              <SectionHeader
                title={__t("Proximity Mine Setup")}
                code="mine"
                icon={<Wrench className="h-4 w-4 text-forge-500" aria-hidden="true" />}
                desc={__t("Detection radius, arming timer, trigger fuse, blast power, and sensor targets for dropped proximity mines.")}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <TooltipLabel label={__t("Detection Radius")} code="mine.proximity" desc={__t("Trigger radius in pixels around the armed mine.")} />
                  <UnitNumberInput
                    min={0}
                    max={150}
                    value={body.proximity ?? 25}
                    onChange={(e) => updateBody({ proximity: Number(e.target.value) })}
                    unit="px"
                  />
                </div>
                <div>
                  <TooltipLabel label={__t("Arming Delay")} code="mine.arm" desc={__t("Safety delay after placement before the mine arms.")} />
                  <UnitNumberInput
                    min={0}
                    step={250}
                    value={body.arm_delay_ms ?? 3000}
                    onChange={(e) => updateBody({ arm_delay_ms: Number(e.target.value) })}
                    unit="ms"
                  />
                </div>
                <div>
                  <TooltipLabel label={__t("Trigger Fuse")} code="mine.fuse" desc={__t("Countdown beep duration after tripping before detonation.")} />
                  <UnitNumberInput
                    min={0}
                    step={250}
                    value={body.trigger_delay_ms ?? 2000}
                    onChange={(e) => updateBody({ trigger_delay_ms: Number(e.target.value) })}
                    unit="ms"
                  />
                </div>
                <div>
                  <TooltipLabel label={__t("Blast Power")} code="mine.explosion.power" desc={__t("Maximum damage and terrain crater radius.")} />
                  <UnitNumberInput
                    min={0}
                    max={500}
                    value={body.damage ?? 50}
                    onChange={(e) => updateBody({ damage: Number(e.target.value) })}
                    unit="dmg"
                  />
                </div>
                {numField('mine.explosion.push_pct', 'Mine Knockback', 100, 'Knockback percentage of the mine blast.', { min: 0, max: 400, unit: '%' })}
                {numField('mine.explosion.bias', 'Mine Blast Bias', 0, 'Vertical elevation bias for the mine explosion.')}
                {herdField(__t('Places 1 to 5 mines from one use. The herd keys pick the count and the HUD shows it.'))}
              </div>

              <div className="space-y-2 border-t border-stone-200/80 pt-4 dark:border-stone-800">
                <SubSectionTitle
                  title={__t("Sensor Triggers On")}
                  code="mine.detects"
                  desc={__t("Entities that trip the mine's proximity sensor.")}
                />
                {maskGrid('mine.detects', (field('mine.detects', undefined) || {}) as CollisionMask)}
              </div>
            </>
          )}

          {project.fireType === 'cursor' && project.teleport && (
            <>
              <SectionHeader
                title={__t("Cursor Teleport Setup")}
                code="on_select = { cursor = true }"
                icon={<Navigation className="h-4 w-4 text-forge-500" aria-hidden="true" />}
                desc={__t("Cursor-targeted placement tool without falling strike munitions.")}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                {firingSubtypeField('teleport')}
                <div className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-600 dark:bg-stone-950/40 dark:text-stone-300">
<Rich text="Exports <code>{snippet}</code> so clicking a point on the map triggers selection directly instead of launching aircraft bombs." vars={{ snippet: "on_select = { cursor = true }" }} />
                </div>
              </div>
            </>
          )}

          {project.fireType === 'arrow' && (
            <>
              <SectionHeader
                title={__t("Bow & Arrow Specs")}
                code="arrow"
                icon={<Wrench className="h-4 w-4 text-forge-500" aria-hidden="true" />}
                desc={__t("Direct-hit arrow damage (Longbow family).")}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {numField('arrow.damage', 'Arrow Damage', 0, 'Damage dealt per direct arrow hit.', { min: 0, max: 200, unit: 'dmg' })}
                {firingSubtypeField('arrow')}
              </div>
            </>
          )}

          {project.fireType === 'special' && (
            <>
              <SectionHeader
                title={__t("Special & Utility Tool")}
                code="fires.subtype / special"
                icon={<Wrench className="h-4 w-4 text-forge-500" aria-hidden="true" />}
                desc={__t("Selects the native special tool or utility behaviour and its parameters.")}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <TooltipLabel
                    label={__t("Special Behaviour")}
                    code="fires.subtype"
                    desc={__t("Selects which native special tool or utility behaviour runs.")}
                    htmlFor="special-subtype"
                  />
                  <select
                    id="special-subtype"
                    value={String(project.specialSubtype ?? 1)}
                    onChange={(e) => onChange({ specialSubtype: Number(e.target.value) })}
                    disabled={armageddonSlot}
                    className={selectClass}
                  >
                    {SPECIAL_SUBTYPES.filter(
                      (entry) =>
                        entry.value !== ARMAGEDDON_SUBTYPE ||
                        armageddonSlot ||
                        project.specialSubtype === ARMAGEDDON_SUBTYPE
                    ).map((entry) => (
                      <option key={entry.value} value={entry.value}>
                        {__t(entry.label)}
                      </option>
                    ))}
                  </select>
                  {armageddonSlot ? (
                    <p className="mt-1 text-[10px] leading-snug text-stone-500 dark:text-stone-400">
{__t("Subtype 24 is fixed by the Armageddon base template, which is what makes WA read the meteor body. Pick another Base Template to change the special tool.")}
                    </p>
                  ) : project.specialSubtype !== ARMAGEDDON_SUBTYPE ? (
                    <p className="mt-1 text-[10px] leading-snug text-stone-500 dark:text-stone-400">
{__t("Subtype 24 is the Armageddon meteor body. Pick the Armageddon base template on the Setup tab to switch to it.")}
                    </p>
                  ) : null}
                </div>

                {project.specialSubtype === 1 && (
                  <>
                    {numField('fire_punch.damage', 'Punch Damage', 0, 'Hit damage dealt by Fire Punch.', { min: 0, max: 200, unit: 'dmg' })}
                    {numField('fire_punch.knockback', 'Punch Knockback', 0, 'Knockback velocity in px/frame (0.1 steps).', { min: 0, max: 50, step: 0.1, unit: 'px/f' })}
                  </>
                )}

                {project.specialSubtype === 2 && (
                  <>
                    {numField('baseball_bat.damage', 'Bat Damage', 0, 'Hit damage dealt by Baseball Bat.', { min: 0, max: 200, unit: 'dmg' })}
                    {numField('baseball_bat.knockback_scale', 'Bat Knockback Scale', 1, 'Multiplier on the native launch vector (0.1 steps).', { min: 0, max: 10, step: 0.1, unit: 'x' })}
                  </>
                )}

                {project.specialSubtype === 8 &&
                  numField('drill.duration_ms', 'Drill Duration', 0, 'How long the Pneumatic Drill runs in milliseconds.', { min: 0, max: 20000, step: 100, unit: 'ms' })}

                {project.specialSubtype === 12 &&
                  numField('parachute.wind_pct', 'Parachute Wind Sensitivity', 100, 'Wind response percentage (100% is normal, 0% ignores wind).', { min: 0, max: 400, unit: '%' })}

                {project.specialSubtype === 23 &&
                  numField('jet_pack.fuel', 'Jet Pack Fuel', 0, 'Native fuel amount from 0 to 255 (0 = unlimited).', { min: 0, max: 255 })}

                {project.specialSubtype === 19 && (
                  <div className="sm:col-span-2 lg:col-span-3 space-y-3">
                    <div className="max-w-xs">
                      <TooltipLabel
                        label={__t("Utility Effect")}
                        code="utility.effect"
                        desc={__t("Team effect toggled when used. Choose Custom Scripted when Lua implements the effect.")}
                        htmlFor="utility-effect"
                      />
                      <select
                        id="utility-effect"
                        value={String(field('utility.effect', 'low_gravity'))}
                        onChange={(e) => updateOverride('utility.effect', e.target.value)}
                        className={selectClass}
                      >
                        {UTILITY_EFFECTS.map((effect) => (
                          <option key={effect.value} value={effect.value}>
                            {__t(effect.label)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {String(field('utility.effect', 'low_gravity')) === 'scripted' && (
                      <ArmageddonCard
                        project={project}
                        bundleWeapons={bundleWeapons}
                        onChange={onChange}
                      />
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* PANEL 8: Lua Script */}
      {normalizedTab === 'canister' && (
        <div className="p-4 sm:p-5">
          <CanisterCard project={project} onChange={onChange} />
        </div>
      )}

      {normalizedTab === 'melee' && (
        <div className="p-4 sm:p-5">
          <MeleeCard project={project} onChange={onChange} />
        </div>
      )}

      {normalizedTab === 'callbacks' && (
        <div className="p-4 sm:p-5 space-y-4">
          <SectionHeader
            title={__t("Custom Lua Script")}
            code="on_explode, simulation hooks"
            desc={__t("Run custom Lua logic during game events inside wa.weapons.replace{ ... } (like cutting craters or spawning extra missiles).")}
            right={
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
                  project.enableCustomLua
                    ? 'border-forge-400/70 bg-forge-50/70 dark:border-forge-600/60 dark:bg-forge-950/35'
                    : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800/80 dark:hover:border-stone-600'
                }`}
              >
                <input
                  type="checkbox"
                  checked={project.enableCustomLua || false}
                  onChange={(e) => onChange({ enableCustomLua: e.target.checked })}
                  className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
                />
                <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">{__t("Enable Custom Lua")}</span>
              </label>
            }
          />

          {!project.enableCustomLua ? (
            <div className="space-y-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 p-5 text-center dark:border-stone-700 dark:bg-stone-950/30">
              <Code2 className="mx-auto h-6 w-6 text-stone-400" aria-hidden="true" />
              <div className="text-xs font-semibold text-stone-700 dark:text-stone-300">{__t("Custom Lua Callbacks Disabled")}</div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
                <span>
<Rich text="Injected inside <code>{snippet}</code>" vars={{ snippet: "wa.weapons.replace{ ... }" }} />
</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        customLuaSnippet: `on_explode = function(ev)
  -- Cut three craters in ground below detonation
  for i = 0, 2 do
    local angle = math.rad(20 + 60 * i + wa.random(0, 20))
    local distance = wa.random(60, 85)
    wa.land.cut{
      x = ev.x + distance * wa.math.cos(angle),
      y = ev.y + distance * wa.math.sin(angle),
      shape = "circle",
      radius = wa.random(12, 18),
    }
  end
  wa.log("craters cut below burst")
end,`,
                      })
                    }
                    className="font-mono text-[11px] font-medium text-forge-600 hover:underline dark:text-forge-400 cursor-pointer"
                  >{__t("Template: Moon Grenade")}</button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        customLuaSnippet: `on_explode = function(ev)
  -- Launch 5 child missiles with upward scatter
  for i = 1, 5 do
    local vx = wa.random(-196608, 196608) / 65536
    local vy = wa.random(-655360, -458752) / 65536
    wa.weapons.launch{
      weapon = ${JSON.stringify(project.id)},
      x = ev.x, y = ev.y,
      vx = vx, vy = vy,
      missile = { explosion = { power = 30 }, fuse = 5000 },
    }
  end
end,`,
                      })
                    }
                    className="font-mono text-[11px] font-medium text-forge-600 hover:underline dark:text-forge-400 cursor-pointer"
                  >{__t("Template: Chilli Bomb")}</button>
                </div>
              </div>

              <textarea
                rows={12}
                value={project.customLuaSnippet || ''}
                onChange={(e) => onChange({ customLuaSnippet: e.target.value })}
                className="w-full resize-y select-text rounded-xl border border-stone-800 bg-stone-950 p-4 font-mono text-xs leading-relaxed text-stone-100 placeholder:text-stone-500 focus:outline-hidden focus:ring-2 focus:ring-forge-500"
                placeholder={'on_explode = function(ev) ... end,'}
              />

              {/* The rules the engine and the compiler both enforce, read off
                  the text as written. `wa` and the generated helpers count as
                  declared, so a body that talks to them is not flagged. */}
              <CustomSnippetFindings
                snippet={project.customLuaSnippet || ''}
                onFix={() => onChange({ customLuaSnippet: fixLockstepRng(project.customLuaSnippet || '') })}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
};

const CustomSnippetFindings: React.FC<{
  snippet: string;
  onFix: () => void;
}> = React.memo(({ snippet, onFix }) => {
  useLocale();
  const findings = useMemo(
    () => checkLua(snippet, { mode: 'fragment' }),
    [snippet],
  );
  return (
    <LuaFindings
      findings={findings}
      onFix={(finding) => {
        if (!finding.fix) return;
        onFix();
      }}
    />
  );
});
CustomSnippetFindings.displayName = 'CustomSnippetFindings';
