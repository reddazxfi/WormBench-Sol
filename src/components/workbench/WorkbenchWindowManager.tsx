import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Pin,
  PinOff,
  X,
} from 'lucide-react';
import type { PackProject, WeaponProject } from '../../types/weapon';
import type { CameraPreset } from '../../stage/types';
import type { FlightRoleMode } from '../../stage/sim/projectileSim';
import type { RecordTabId } from '../../data/recordTabs';
import {
  supportsRibbonTrail,
  supportsExplosionEffect,
  RibbonTrailCard,
  ExplosionEffectCard,
  CustomSoundsCard,
} from '../EffectsCards';
import { CONTACT_AURA_UI_ENABLED, supportsContactAura } from '../../data/contactAura';
import { supportsCollisionEffect } from '../../data/collisionEffects';
import { supportsDigLand } from '../../data/digLand';
import { supportsEmitter } from '../../data/emitter';
import { supportsOwnerRide } from '../../data/ownerRide';
import { supportsTerrainStamp } from '../../data/terrainStamp';
import { supportsMineLaunch } from '../../data/mineLaunch';
import { actorBaseActive } from '../../data/actorBase';
import { ActorBaseCard } from '../ActorBaseCard';
import { ActorSpritesCard } from '../ActorSpritesCard';
import { ActorFiringCard } from '../ActorFiringCard';
import { ActorSoundsCard } from '../ActorSoundsCard';
import { ContactAuraCard } from '../ContactAuraCard';
import { DigLandCard } from '../DigLandCard';
import { ImpactCard } from '../ImpactCard';
import { OwnerRideCard } from '../OwnerRideCard';
import { WeaponSettings } from '../WeaponSettings';
import { WeaponOptionsPanel } from '../WeaponOptionsPanel';
import { HoldPreview, type FlightSlotRole } from '../HoldPreview';
import { RecordEditor } from '../RecordEditor';
import { FireSequenceCard } from '../FireSequenceCard';
import { EmitterCard } from '../EmitterCard';
import { TerrainStampCard } from '../TerrainStampCard';
import { MineLaunchCard } from '../MineLaunchCard';
import { LuaPreviewModal } from '../LuaPreviewModal';
import { CarriedLuaPanel } from '../CarriedLuaPanel';
import { BundleDependencies } from '../BundleDependencies';
import {
  iconForWorkbenchWindow,
  type WorkbenchPanelDef,
  type WorkbenchWindowId,
} from './workbenchPanels';
import { t as __t, useLocale } from '../../i18n';

export interface FloatingWindowState {
  id: WorkbenchWindowId;
  x: number;
  y: number;
  z: number;
  width?: number;
  height?: number;
  pinnedHeight?: number;
  collapsed?: boolean;
  pinned?: boolean;
}

export const FLOATING_HUD_CLEARANCE = 76;

interface WorkbenchPanelBodyProps {
  id: WorkbenchWindowId;
  pack: PackProject;
  project: WeaponProject;
  activeIndex: number;
  previewRole?: FlightRoleMode;
  onChangePreviewRole?: (role: FlightRoleMode) => void;
  subTab?: string;
  onChangeSubTab?: (subTab: string) => void;
  onSelectWeapon: (index: number) => void;
  onUpdateWeapon: (patch: Partial<WeaponProject>) => void;
  onOpenWindow: (
    id: WorkbenchWindowId,
    opts?: { subTab?: string; focusCamera?: boolean },
  ) => void;
  onFocusStage: (preset: CameraPreset) => void;
  onTriggerExplosion?: () => void;
  codeJumpTarget?: { sectionId: string; nonce: number } | null;
}

const EffectsWindowContent: React.FC<{
  project: WeaponProject;
  onChange: (patch: Partial<WeaponProject>) => void;
  onFocusStage: (preset: CameraPreset) => void;
  onTriggerExplosion?: () => void;
  subTab?: string;
  onChangeSubTab?: (tab: string) => void;
}> = ({ project, onChange, onFocusStage, onTriggerExplosion, subTab, onChangeSubTab }) => {
  const tabs: {
    id: 'trail' | 'explosion' | 'impact' | 'emitter' | 'stamp' | 'dig' | 'aura' | 'ride' | 'mine';
    label: string;
    active: boolean;
  }[] = [];
  if (supportsRibbonTrail(project)) {
    tabs.push({ id: 'trail', label: 'Ribbon Trail', active: !!project.ribbonTrail?.enabled });
  }
  if (supportsExplosionEffect(project)) {
    tabs.push({ id: 'explosion', label: 'Explosion FX', active: !!project.explosionEffect?.enabled });
  }
  if (supportsCollisionEffect(project)) {
    tabs.push({ id: 'impact', label: 'Impact', active: !!project.collisionEffect?.enabled });
  }
  if (supportsEmitter(project)) {
    tabs.push({ id: 'emitter', label: 'Emitter', active: !!project.emitter?.enabled });
  }
  const actorBaseOn = actorBaseActive(project);
  if (supportsMineLaunch(project) && !actorBaseOn) {
    tabs.push({ id: 'mine', label: 'Thrown Mine', active: !!project.mineLaunch?.enabled });
  }
  if (supportsTerrainStamp(project) && !actorBaseOn) {
    tabs.push({ id: 'stamp', label: 'Terrain Stamp', active: !!project.terrainStamp?.enabled });
  }
  if (supportsDigLand(project) && !actorBaseOn) {
    tabs.push({ id: 'dig', label: 'Dig Land', active: !!project.digLand?.enabled });
  }
  if (CONTACT_AURA_UI_ENABLED && supportsContactAura(project)) {
    tabs.push({ id: 'aura', label: 'Contact Aura', active: !!project.contactAura?.enabled });
  }
  if (supportsOwnerRide(project) && !actorBaseOn) {
    tabs.push({ id: 'ride', label: 'Owner Ride', active: !!project.ownerRide?.enabled });
  }
  const [fallbackSub, setFallbackSub] = useState<
    'trail' | 'explosion' | 'impact' | 'emitter' | 'stamp' | 'dig' | 'aura' | 'ride' | 'mine'
  >(tabs[0]?.id ?? 'trail');

  const requested =
    (subTab as
      | 'trail'
      | 'explosion'
      | 'impact'
      | 'emitter'
      | 'stamp'
      | 'dig'
      | 'aura'
      | 'ride'
      | 'mine'
      | undefined) ?? fallbackSub;
  const cur = tabs.some((t) => t.id === requested) ? requested : tabs[0]?.id;

  if (tabs.length === 0) {
    return (
      <p className="p-2 text-xs text-stone-500 dark:text-stone-400">
        No library effects apply to this fire type. Enable Lua Airstrike Takeover with a Missile payload to attach trails, explosions, emitters, and stamps.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label={__t("FX library tabs")}
        className="flex flex-wrap gap-1 rounded-lg border border-stone-200 bg-stone-100/90 p-1 dark:border-stone-700 dark:bg-stone-950/70"
      >
        {tabs.map((t) => {
          const selected = cur === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                if (!onChangeSubTab) setFallbackSub(t.id);
                onChangeSubTab?.(t.id);
              }}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                selected
                  ? 'bg-white text-forge-700 shadow-xs dark:bg-stone-800 dark:text-forge-300'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
              }`}
            >
              {__t(t.label)}
              {t.active && <span className="ml-1 text-amber-500">{__t("· on")}</span>}
            </button>
          );
        })}
      </div>
      {cur === 'trail' && (
        <RibbonTrailCard
          project={project}
          onChange={onChange}
          hidePreview
          onFocusStage={() => onFocusStage('stage')}
        />
      )}
      {cur === 'explosion' && (
        <ExplosionEffectCard
          project={project}
          onChange={onChange}
          hidePreview
          onFocusStage={() => onFocusStage('targets')}
          onTriggerExplosion={onTriggerExplosion}
        />
      )}
      {cur === 'impact' && (
        <ImpactCard
          project={project}
          onChange={onChange}
          hidePreview
          onOpenExplosionTab={() => {
            if (!onChangeSubTab) setFallbackSub('explosion');
            onChangeSubTab?.('explosion');
          }}
        />
      )}
      {cur === 'emitter' && (
        <EmitterCard
          project={project}
          onChange={onChange}
          hidePreview
          onFocusStage={() => onFocusStage('stage')}
        />
      )}
      {cur === 'mine' && <MineLaunchCard project={project} onChange={onChange} />}
      {cur === 'stamp' && <TerrainStampCard project={project} onChange={onChange} />}
      {cur === 'dig' && <DigLandCard project={project} onChange={onChange} />}
      {cur === 'aura' && <ContactAuraCard project={project} onChange={onChange} />}
      {cur === 'ride' && <OwnerRideCard project={project} onChange={onChange} />}
    </div>
  );
};

const CodeWindowContent: React.FC<{
  pack: PackProject;
  project: WeaponProject;
  activeIndex: number;
  onSelectWeapon: (idx: number) => void;
  onUpdateWeapon: (patch: Partial<WeaponProject>) => void;
  subTab?: string;
  onChangeSubTab?: (tab: string) => void;
  jumpTarget?: { sectionId: string; nonce: number } | null;
}> = ({
  pack,
  project,
  activeIndex,
  onSelectWeapon,
  onUpdateWeapon,
  subTab,
  onChangeSubTab,
  jumpTarget = null,
}) => {
  const valid = ['files', 'callbacks', 'carried', 'deps'] as const;
  type CodeTab = (typeof valid)[number];
  const [fallbackSub, setFallbackSub] = useState<CodeTab>('files');

  const sub: CodeTab =
    subTab && (valid as readonly string[]).includes(subTab) ? (subTab as CodeTab) : fallbackSub;

  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label={__t("Lua and export tabs")}
        className="flex flex-wrap gap-1 rounded-lg border border-stone-200 bg-stone-100/90 p-1 dark:border-stone-700 dark:bg-stone-950/70"
      >
        {(
          [
            { id: 'files', label: 'Lua / TOML' },
            { id: 'callbacks', label: 'Custom Hooks' },
            { id: 'carried', label: 'Carried Lua' },
            { id: 'deps', label: 'Dependencies' },
          ] as { id: CodeTab; label: string; active?: boolean }[]
        ).map((t) => {
          const selected = sub === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                if (!onChangeSubTab) setFallbackSub(t.id);
                onChangeSubTab?.(t.id);
              }}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                selected
                  ? 'bg-white text-forge-700 shadow-xs dark:bg-stone-800 dark:text-forge-300'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
              }`}
            >
              {__t(t.label)}
              {t.active && <span className="ml-1 text-amber-500">{__t('· on')}</span>}
            </button>
          );
        })}
      </div>

      {sub === 'files' && (
        <div className="h-[clamp(240px,46vh,520px)]">
          <LuaPreviewModal
            project={project}
            pack={pack}
            activeWeaponIndex={activeIndex}
            onSelectWeapon={onSelectWeapon}
            inline
            jumpTarget={jumpTarget}
          />
        </div>
      )}
      {sub === 'callbacks' && (
        <RecordEditor
          project={project}
          onChange={onUpdateWeapon}
          activeSubTab="callbacks"
          onSelectSubTab={() => {}}
          hideToolbar
          hidePreview
        />
      )}
      {sub === 'carried' && <CarriedLuaPanel project={project} onChange={onUpdateWeapon} />}
      {sub === 'deps' && <BundleDependencies project={project} onChange={onUpdateWeapon} />}
    </div>
  );
};

export const WorkbenchPanelBody: React.FC<WorkbenchPanelBodyProps> = React.memo(({
  id,
  pack,
  project,
  activeIndex,
  previewRole = 'auto',
  onChangePreviewRole,
  subTab,
  onChangeSubTab,
  onSelectWeapon,
  onUpdateWeapon,
  onOpenWindow,
  onFocusStage,
  onTriggerExplosion,
  codeJumpTarget = null,
}) => {
  useLocale();
  if (id === 'loadout') {
    return (
      <div className="space-y-3 wb-compact">
        <WeaponSettings
          project={project}
          bundleId={pack.id}
          lockIdNamespace={pack.weapons.length > 1}
          onChange={onUpdateWeapon}
        />
        <WeaponOptionsPanel project={project} onChange={onUpdateWeapon} />
      </div>
    );
  }
  if (id === 'hold') {
    return <HoldPreview project={project} onChange={onUpdateWeapon} hidePreview section="hold" />;
  }
  if (id === 'flight') {
    const flightSub =
      subTab && ['primary', 'homing', 'clusters', 'homing_bit', 'roam', 'dig'].includes(subTab)
        ? (subTab as FlightSlotRole)
        : previewRole === 'auto'
          ? 'primary'
          : previewRole;
    return (
      <HoldPreview
        project={project}
        onChange={onUpdateWeapon}
        hidePreview
        section="flight"
        activeFlightRole={flightSub}
        onActiveFlightRoleChange={(role: FlightSlotRole) => {
          onChangeSubTab?.(role);
          onChangePreviewRole?.(role);
        }}
      />
    );
  }
  if (id === 'fire_sequence') {
    return <FireSequenceCard project={project} onChange={onUpdateWeapon} compact />;
  }
  if (id === 'effects') {
    return (
      <EffectsWindowContent
        project={project}
        onChange={onUpdateWeapon}
        onFocusStage={onFocusStage}
        onTriggerExplosion={onTriggerExplosion}
        subTab={subTab}
        onChangeSubTab={onChangeSubTab}
      />
    );
  }
  if (id === 'audio') {
    return <CustomSoundsCard project={project} onChange={onUpdateWeapon} />;
  }
  if (id === 'code') {
    return (
      <CodeWindowContent
        pack={pack}
        project={project}
        activeIndex={activeIndex}
        onSelectWeapon={onSelectWeapon}
        onUpdateWeapon={onUpdateWeapon}
        subTab={subTab}
        onChangeSubTab={onChangeSubTab}
        jumpTarget={codeJumpTarget}
      />
    );
  }
  if (id === 'actor') {
    return (
      <ActorBaseCard
        project={project}
        onChange={onUpdateWeapon}
        onOpenActorSprites={() => onOpenWindow('actor_sprites')}
        onOpenActorSounds={() => onOpenWindow('actor_sounds')}
      />
    );
  }
  if (id === 'actor_sprites') {
    return (
      <ActorSpritesCard
        project={project}
        onChange={onUpdateWeapon}
        onOpenActorSettings={() => onOpenWindow('actor')}
      />
    );
  }
  if (id === 'actor_firing') {
    return (
      <ActorFiringCard
        project={project}
        bundleWeapons={pack.weapons}
        onChange={onUpdateWeapon}
        onOpenActorSprites={() => onOpenWindow('actor_sprites')}
        onOpenActorSounds={() => onOpenWindow('actor_sounds')}
      />
    );
  }
  if (id === 'actor_sounds') {
    return (
      <ActorSoundsCard
        project={project}
        onChange={onUpdateWeapon}
        onOpenActorSettings={() => onOpenWindow('actor')}
        onOpenActorFiring={() => onOpenWindow('actor_firing')}
      />
    );
  }
  return (
    <RecordEditor
      project={project}
      bundleWeapons={pack.weapons}
      onChange={onUpdateWeapon}
      activeSubTab={id as RecordTabId}
      onSelectSubTab={(tab) => onOpenWindow(tab)}
      onOpenHoldBuilder={() => onOpenWindow('hold')}
      onOpenFlightBuilder={(role) => onOpenWindow('flight', role ? { subTab: role } : undefined)}
      hideToolbar
      hidePreview
      onFocusStage={(preset) => onFocusStage(preset ?? 'stage')}
    />
  );
});
WorkbenchPanelBody.displayName = 'WorkbenchPanelBody';

interface WorkbenchWindowManagerProps {
  windows: FloatingWindowState[];
  panels: WorkbenchPanelDef[];
  pack: PackProject;
  project: WeaponProject;
  activeIndex: number;
  previewRole?: FlightRoleMode;
  onChangePreviewRole?: (role: FlightRoleMode) => void;
  windowSubTabs?: Partial<Record<WorkbenchWindowId, string>>;
  onChangeWindowSubTab?: (id: WorkbenchWindowId, subTab: string) => void;
  onSelectWeapon: (index: number) => void;
  onUpdateWeapon: (patch: Partial<WeaponProject>) => void;
  onFocusWindow: (id: WorkbenchWindowId) => void;
  onCloseWindow: (id: WorkbenchWindowId) => void;
  onToggleCollapse: (id: WorkbenchWindowId) => void;
  onTogglePin: (id: WorkbenchWindowId) => void;
  onMoveWindow: (id: WorkbenchWindowId, x: number, y: number) => void;
  onResizeWindow: (
    id: WorkbenchWindowId,
    patch: { width?: number; height?: number; x?: number; pinnedHeight?: number },
  ) => void;
  onCommitPinnedHeight?: () => void;
  onOpenWindow: (
    id: WorkbenchWindowId,
    opts?: { subTab?: string; focusCamera?: boolean },
  ) => void;
  onFocusStage: (preset: CameraPreset) => void;
  onTriggerExplosion?: () => void;
  codeJumpTarget?: { sectionId: string; nonce: number } | null;
  mode?: 'floating-only' | 'pinned-only' | 'all';
  highlightedPinnedId?: WorkbenchWindowId | null;
}

export const WorkbenchWindowManager: React.FC<WorkbenchWindowManagerProps> = React.memo(({
  windows,
  panels,
  pack,
  project,
  activeIndex,
  previewRole = 'auto',
  onChangePreviewRole,
  windowSubTabs,
  onChangeWindowSubTab,
  onSelectWeapon,
  onUpdateWeapon,
  onFocusWindow,
  onCloseWindow,
  onToggleCollapse,
  onTogglePin,
  onMoveWindow,
  onResizeWindow,
  onCommitPinnedHeight,
  onOpenWindow,
  onFocusStage,
  onTriggerExplosion,
  codeJumpTarget = null,
  mode = 'floating-only',
  highlightedPinnedId = null,
}) => {
  useLocale();
  const dragRef = useRef<{
    id: WorkbenchWindowId;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const resizeRef = useRef<{
    id: WorkbenchWindowId;
    edge: 'right' | 'left' | 'bottom' | 'corner';
    startX: number;
    startY: number;
    origX: number;
    origW: number;
    origH: number;
  } | null>(null);
  const pinnedResizeRef = useRef<{
    id: WorkbenchWindowId;
    startY: number;
    origH: number;
  } | null>(null);

  const floating = mode === 'pinned-only' ? [] : windows.filter((w) => !w.pinned);
  const pinned = mode === 'floating-only' ? [] : windows.filter((w) => w.pinned);

  return (
    <>
      {/* Floating Draggable Workbench Windows */}
      {floating.map((win) => {
        const meta = panels.find((p) => p.id === win.id);
        const Icon = meta?.icon ?? iconForWorkbenchWindow(win.id);
        const defaultW = meta?.defaultSize === 'wide' ? 620 : 400;
        const wPx = win.width ?? defaultW;
        const isWide = wPx >= 500;

        const startResize = (
          edge: 'right' | 'left' | 'bottom' | 'corner',
          e: React.PointerEvent<HTMLElement>,
        ) => {
          e.stopPropagation();
          onFocusWindow(win.id);
          const winEl = e.currentTarget.closest('[data-workbench-window]') as HTMLElement | null;
          const rect = winEl?.getBoundingClientRect();
          resizeRef.current = {
            id: win.id,
            edge,
            startX: e.clientX,
            startY: e.clientY,
            origX: win.x,
            origW: rect ? rect.width : wPx,
            origH: rect ? rect.height : 420,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        };

        const moveResize = (e: React.PointerEvent<HTMLElement>) => {
          const r = resizeRef.current;
          if (!r || r.id !== win.id) return;
          const dx = e.clientX - r.startX;
          const dy = e.clientY - r.startY;
          if (r.edge === 'right') {
            onResizeWindow(win.id, { width: r.origW + dx });
          } else if (r.edge === 'left') {
            const nextW = Math.max(340, r.origW - dx);
            const nextX = r.origX + (r.origW - nextW);
            onResizeWindow(win.id, { width: nextW, x: nextX });
          } else if (r.edge === 'bottom') {
            onResizeWindow(win.id, { height: r.origH + dy });
          } else {
            onResizeWindow(win.id, { width: r.origW + dx, height: r.origH + dy });
          }
        };

        const endResize = () => {
          resizeRef.current = null;
        };

        return (
          <div
            key={win.id}
            role="dialog"
            aria-label={__t(meta?.label ?? win.id)}
            style={{
              left: win.x,
              top: win.y,
              zIndex: win.z,
              width: `min(${wPx}px, calc(100% - 24px))`,
              height: win.collapsed ? undefined : win.height ? `${win.height}px` : undefined,
              maxHeight: win.collapsed
                ? undefined
                : `calc(100% - ${Math.round(win.y) + FLOATING_HUD_CLEARANCE}px)`,
            }}
            onPointerDown={() => onFocusWindow(win.id)}
            className="absolute flex flex-col overflow-hidden rounded-xl border shadow-2xl"
            data-workbench-window={win.id}
          >
            <div
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                dragRef.current = {
                  id: win.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: win.x,
                  origY: win.y,
                };
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = dragRef.current;
                if (!d || d.id !== win.id) return;
                onMoveWindow(
                  win.id,
                  d.origX + (e.clientX - d.startX),
                  d.origY + (e.clientY - d.startY),
                );
              }}
              onPointerUp={() => {
                dragRef.current = null;
              }}
              className="flex cursor-grab items-center justify-between gap-2 border-b px-3 py-2 active:cursor-grabbing"
              style={{
                backgroundColor: 'var(--wb-panel-header)',
                borderColor: 'var(--wb-border)',
              }}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden="true" />
                <Icon className="h-3.5 w-3.5 shrink-0 text-forge-600 dark:text-forge-400" aria-hidden="true" />
                <span className="truncate text-xs font-bold text-stone-900 dark:text-stone-100">
                  {__t(meta?.label ?? win.id)}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    onResizeWindow(win.id, { width: isWide ? 400 : 620, height: undefined })
                  }
                  title={isWide ? __t('Compact width') : __t('Expand width')}
                  aria-label={isWide ? __t('Compact window width') : __t('Expand window width')}
                  className="rounded p-1 text-stone-400 hover:bg-stone-200/70 hover:text-stone-800 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer"
                >
                  {isWide ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePin(win.id)}
                  title={__t("Pin window to side dock (never covers stage)")}
                  aria-label={__t("Pin {label} to side dock", { label: __t(meta?.label ?? win.id) })}
                  className="rounded p-1 text-stone-400 hover:bg-stone-200/70 hover:text-forge-600 dark:hover:bg-stone-800 dark:hover:text-forge-300 cursor-pointer"
                >
                  <Pin className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onToggleCollapse(win.id)}
                  title={win.collapsed ? __t('Expand window') : __t('Roll up window')}
                  aria-label={win.collapsed ? __t('Expand window') : __t('Roll up window')}
                  className="rounded p-1 text-stone-400 hover:bg-stone-200/70 hover:text-stone-800 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer"
                >
                  {win.collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onCloseWindow(win.id)}
                  title={__t("Close window")}
                  aria-label={__t("Close {label}", { label: __t(meta?.label ?? win.id) })}
                  className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {!win.collapsed && (
              <>
                <div
                  className="min-h-0 flex-1 overflow-y-auto p-3.5 wb-compact wb-win-body"
                  style={{ backgroundColor: 'var(--wb-panel)' }}
                >
                  <WorkbenchPanelBody
                    id={win.id}
                    pack={pack}
                    project={project}
                    activeIndex={activeIndex}
                    previewRole={previewRole}
                    onChangePreviewRole={onChangePreviewRole}
                    subTab={windowSubTabs?.[win.id]}
                    onChangeSubTab={(sub) => onChangeWindowSubTab?.(win.id, sub)}
                    onSelectWeapon={onSelectWeapon}
                    onUpdateWeapon={onUpdateWeapon}
                    onOpenWindow={onOpenWindow}
                    onFocusStage={onFocusStage}
                    onTriggerExplosion={onTriggerExplosion}
                    codeJumpTarget={codeJumpTarget}
                  />
                </div>

                {/* Edge & Corner Resize Handles */}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={__t("Resize left edge")}
                  onPointerDown={(e) => startResize('left', e)}
                  onPointerMove={moveResize}
                  onPointerUp={endResize}
                  className="absolute bottom-3 left-0 top-9 z-10 w-1.5 cursor-ew-resize hover:bg-forge-400/25"
                />
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={__t("Resize right edge")}
                  onPointerDown={(e) => startResize('right', e)}
                  onPointerMove={moveResize}
                  onPointerUp={endResize}
                  className="absolute bottom-3 right-0 top-9 z-10 w-1.5 cursor-ew-resize hover:bg-forge-400/25"
                />
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label={__t("Resize bottom edge")}
                  onPointerDown={(e) => startResize('bottom', e)}
                  onPointerMove={moveResize}
                  onPointerUp={endResize}
                  className="absolute bottom-0 left-2 right-4 z-10 h-1.5 cursor-ns-resize hover:bg-forge-400/25"
                />
                <div
                  role="separator"
                  aria-label={__t("Resize window corner")}
                  title={__t("Drag to resize window")}
                  onPointerDown={(e) => startResize('corner', e)}
                  onPointerMove={moveResize}
                  onPointerUp={endResize}
                  className="absolute bottom-0 right-0 z-20 flex h-4 w-4 cursor-nwse-resize items-end justify-end p-0.5 text-stone-400/70 hover:text-forge-400"
                >
                  <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M10 3L3 10M10 7L7 10" strokeLinecap="round" />
                  </svg>
                </div>
              </>
            )}
          </div>
        );
      })}

      {/* Dedicated Non-Occluding Pin Dock Column Cards */}
      {pinned.map((win) => {
        const meta = panels.find((p) => p.id === win.id);
        const Icon = meta?.icon ?? iconForWorkbenchWindow(win.id);
        const isCollapsed = !!win.collapsed;
        const isHighlighted = highlightedPinnedId === win.id;
        return (
          <section
            key={win.id}
            data-pinned-window={win.id}
            aria-label={__t("Docked {label}", { label: __t(meta?.label ?? win.id) })}
            className={`flex shrink-0 flex-col overflow-hidden rounded-xl border shadow-sm transition-shadow ${
              isHighlighted ? 'ring-2 ring-forge-500/75 dark:ring-forge-400/75' : ''
            }`}
            style={{
              backgroundColor: 'var(--wb-panel)',
              borderColor: 'var(--wb-border)',
            }}
          >
            <div
              onClick={() => onToggleCollapse(win.id)}
              className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 select-none ${
                isCollapsed ? '' : 'border-b'
              }`}
              style={{
                backgroundColor: 'var(--wb-panel-header)',
                borderColor: 'var(--wb-border)',
              }}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <Icon className="h-3.5 w-3.5 shrink-0 text-forge-600 dark:text-forge-400" aria-hidden="true" />
                <span className="truncate text-xs font-bold text-stone-900 dark:text-stone-100">
                  {__t(meta?.label ?? win.id)}
                </span>
              </div>
              <div
                className="flex shrink-0 items-center gap-0.5"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => onToggleCollapse(win.id)}
                  title={isCollapsed ? __t('Expand pinned panel') : __t('Collapse pinned panel')}
                  aria-label={isCollapsed ? __t("Expand {label}", { label: __t(meta?.label ?? win.id) }) : __t("Collapse {label}", { label: __t(meta?.label ?? win.id) })}
                  className="rounded p-1 text-stone-400 hover:bg-stone-200/70 hover:text-stone-800 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer"
                >
                  {isCollapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePin(win.id)}
                  title={__t("Unpin back to floating window")}
                  aria-label={__t("Unpin {label}", { label: __t(meta?.label ?? win.id) })}
                  className="rounded p-1 text-forge-600 hover:bg-stone-200/70 dark:text-forge-300 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <PinOff className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onCloseWindow(win.id)}
                  title={__t("Close window")}
                  aria-label={__t("Close docked {label}", { label: __t(meta?.label ?? win.id) })}
                  className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            {!isCollapsed && (
              <>
                <div
                  data-pinned-body={win.id}
                  className={
                    win.pinnedHeight !== undefined
                      ? 'overflow-y-auto p-3.5 wb-compact wb-win-body'
                      : 'max-h-[52vh] overflow-y-auto p-3.5 wb-compact wb-win-body'
                  }
                  style={
                    win.pinnedHeight !== undefined
                      ? { height: `${win.pinnedHeight}px` }
                      : undefined
                  }
                >
                  <WorkbenchPanelBody
                    id={win.id}
                    pack={pack}
                    project={project}
                    activeIndex={activeIndex}
                    previewRole={previewRole}
                    onChangePreviewRole={onChangePreviewRole}
                    subTab={windowSubTabs?.[win.id]}
                    onChangeSubTab={(sub) => onChangeWindowSubTab?.(win.id, sub)}
                    onSelectWeapon={onSelectWeapon}
                    onUpdateWeapon={onUpdateWeapon}
                    onOpenWindow={onOpenWindow}
                    onFocusStage={onFocusStage}
                    onTriggerExplosion={onTriggerExplosion}
                    codeJumpTarget={codeJumpTarget}
                  />
                </div>
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label={__t("Resize {label} height", { label: __t(meta?.label ?? win.id) })}
                  title={__t("Drag to resize panel height (double-click to reset)")}
                  onDoubleClick={() => {
                    onResizeWindow(win.id, { pinnedHeight: undefined });
                    onCommitPinnedHeight?.();
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const bodyEl = e.currentTarget.previousElementSibling as HTMLElement | null;
                    const rect = bodyEl?.getBoundingClientRect();
                    pinnedResizeRef.current = {
                      id: win.id,
                      startY: e.clientY,
                      origH: rect ? rect.height : win.pinnedHeight ?? 320,
                    };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    const r = pinnedResizeRef.current;
                    if (!r || r.id !== win.id) return;
                    onResizeWindow(win.id, { pinnedHeight: r.origH + (e.clientY - r.startY) });
                  }}
                  onPointerUp={() => {
                    if (pinnedResizeRef.current) {
                      pinnedResizeRef.current = null;
                      onCommitPinnedHeight?.();
                    }
                  }}
                  onPointerCancel={() => {
                    if (pinnedResizeRef.current) {
                      pinnedResizeRef.current = null;
                      onCommitPinnedHeight?.();
                    }
                  }}
                  className="group flex h-2.5 shrink-0 cursor-ns-resize items-center justify-center border-t hover:bg-forge-500/12"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <span className="h-1 w-9 rounded-full bg-stone-300 transition-colors group-hover:bg-forge-500 dark:bg-stone-700 dark:group-hover:bg-forge-400" />
                </div>
              </>
            )}
          </section>
        );
      })}
    </>
  );
});
WorkbenchWindowManager.displayName = 'WorkbenchWindowManager';
