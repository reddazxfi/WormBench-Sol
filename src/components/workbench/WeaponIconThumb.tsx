import React from 'react';
import {
  Bomb,
  Crosshair,
  Flame,
  Navigation,
  Plane,
  Sparkles,
  Swords,
  Wrench,
  Zap,
} from 'lucide-react';
import type { WeaponProject } from '../../types/weapon';
import { STOCK_BY_ID } from '../../data/stockWeapons';

export interface WeaponIconThumbProps {
  project: WeaponProject;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  waIconMap?: Record<string, string>;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<WeaponIconThumbProps['size']>, string> = {
  xs: 'h-6 w-6 rounded-md',
  sm: 'h-7 w-7 rounded-md',
  md: 'h-8 w-8 rounded-lg',
  lg: 'h-10 w-10 rounded-lg',
};

const IMG_SIZE_CLASSES: Record<NonNullable<WeaponIconThumbProps['size']>, string> = {
  xs: 'h-5 w-5',
  sm: 'h-6 w-6',
  md: 'h-7 w-7',
  lg: 'h-8 w-8',
};

function archetypeAccent(project: WeaponProject): {
  bg: string;
  text: string;
  Icon: React.ElementType;
  tag: string;
} {
  const slotTag = (project.slot || project.based_on || 'wep')
    .replace(/^stock\./, '')
    .slice(0, 3)
    .toUpperCase();

  if (project.fireType === 'beam') {
    return {
      bg: 'bg-amber-500/15 border-amber-400/50 dark:bg-amber-500/20 dark:border-amber-400/40',
      text: 'text-amber-700 dark:text-amber-300',
      Icon: Zap,
      tag: slotTag,
    };
  }
  if (project.fireType === 'melee') {
    return {
      bg: 'bg-rose-500/12 border-rose-400/45 dark:bg-rose-500/18 dark:border-rose-400/40',
      text: 'text-rose-700 dark:text-rose-300',
      Icon: Swords,
      tag: slotTag,
    };
  }
  if (project.fireType === 'cursor') {
    return project.teleport
      ? {
          bg: 'bg-sky-500/15 border-sky-400/45 dark:bg-sky-500/20 dark:border-sky-400/40',
          text: 'text-sky-700 dark:text-sky-300',
          Icon: Navigation,
          tag: slotTag,
        }
      : {
          bg: 'bg-sky-500/15 border-sky-400/45 dark:bg-sky-500/20 dark:border-sky-400/40',
          text: 'text-sky-700 dark:text-sky-300',
          Icon: Plane,
          tag: slotTag,
        };
  }
  if (project.fireType === 'hitscan') {
    return {
      bg: 'bg-forge-500/12 border-forge-400/45 dark:bg-forge-500/20 dark:border-forge-400/40',
      text: 'text-forge-700 dark:text-forge-300',
      Icon: Crosshair,
      tag: slotTag,
    };
  }
  if (project.fireType === 'spray') {
    return {
      bg: 'bg-amber-500/15 border-amber-400/45 dark:bg-amber-500/20 dark:border-amber-400/40',
      text: 'text-amber-700 dark:text-amber-300',
      Icon: Flame,
      tag: slotTag,
    };
  }
  if (project.fireType === 'special' || project.fireType === 'arrow' || (project.fireType === 'drop' && !project.body?.fuse)) {
    return {
      bg: 'bg-stone-200/70 border-stone-300 dark:bg-stone-800 dark:border-stone-600',
      text: 'text-stone-700 dark:text-stone-200',
      Icon: project.fireType === 'special' ? Sparkles : Wrench,
      tag: slotTag,
    };
  }
  return {
    bg: 'bg-forge-500/12 border-forge-400/45 dark:bg-forge-500/20 dark:border-forge-400/40',
    text: 'text-forge-700 dark:text-forge-300',
    Icon: Bomb,
    tag: slotTag,
  };
}

export function resolvePreviewWeaponIcon(
  project: WeaponProject,
  waIconMap?: Record<string, string>,
): string | undefined {
  if (project.customIconPreview) return project.customIconPreview;
  if (!waIconMap) return undefined;
  const baseSlot = project.based_on.replace(/^stock\./, '');
  const stockInfo = STOCK_BY_ID.get(project.slot) ?? STOCK_BY_ID.get(baseSlot);
  const candidates = [
    project.panel_icon,
    stockInfo?.icon,
    project.slot,
    project.based_on.replace(/^stock\./, ''),
  ]
    .filter((v): v is string => !!v)
    .map((v) => v.toLowerCase());

  for (const key of candidates) {
    if (waIconMap[key]) return waIconMap[key];
    if (waIconMap[`${key}.1`]) return waIconMap[`${key}.1`];
  }
  return undefined;
}

/**
 * Pixel-crisp preview icon for a weapon. Resolves uploaded/PXL custom icon first,
 * optional preview-only local WA icon second, and a styled Worms archetype badge last.
 */
export const WeaponIconThumb: React.FC<WeaponIconThumbProps> = ({
  project,
  size = 'md',
  waIconMap,
  className = '',
}) => {
  const src = resolvePreviewWeaponIcon(project, waIconMap);
  const { bg, text, Icon, tag } = archetypeAccent(project);
  const sizeCls = SIZE_CLASSES[size];
  const imgCls = IMG_SIZE_CLASSES[size];

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden border ${
        src
          ? 'border-stone-300/90 bg-stone-100 dark:border-stone-700 dark:bg-stone-950'
          : `${bg}`
      } ${sizeCls} ${className}`}
      title={`${project.name || project.id} (${project.slot || project.based_on})`}
    >
      {src ? (
        <img
          src={src}
          alt=""
          className={`${imgCls} object-contain`}
          style={{ imageRendering: 'pixelated' }}
        />
      ) : (
        <span className={`flex flex-col items-center justify-center leading-none ${text}`}>
          <Icon className={size === 'xs' ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" />
          {size === 'lg' && (
            <span className="mt-0.5 font-mono text-[8px] font-bold tracking-tight">
              {tag}
            </span>
          )}
        </span>
      )}
    </span>
  );
};
