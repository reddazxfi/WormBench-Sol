import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Code2,
  Copy,
  FolderPlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { PackProject, WeaponProject } from '../../types/weapon';
import { sanitizeModFolder } from '../../utils/luaGenerator';
import { renamespaceWeapons } from '../../utils/pack';
import { slugId } from '../../utils/weaponId';
import { getActiveWeaponModules, lintWeaponConfig } from '../../utils/weaponPipeline';
import { weaponKindLabel } from '../PackRail';
import { BundleIconThumb } from './BundleIconThumb';
import { WeaponIconThumb } from './WeaponIconThumb';
import { CONTACT_AURA_UI_ENABLED, supportsContactAura } from '../../data/contactAura';
import { supportsCollisionEffect } from '../../data/collisionEffects';
import { supportsDigLand } from '../../data/digLand';
import { supportsEmitter } from '../../data/emitter';
import { supportsFireSequence } from '../../data/fireSequence';
import { supportsOwnerRide } from '../../data/ownerRide';
import { supportsTerrainStamp } from '../../data/terrainStamp';
import {
  supportsExplosionEffect,
  supportsExplosionSound,
  supportsIntervalSound,
  supportsLaunchSound,
  supportsRibbonTrail,
} from '../EffectsCards';
import type { WorkbenchWindowId } from './workbenchPanels';
import { t as __t, useLocale } from '../../i18n';

interface WorkbenchRightSidebarProps {
  pack: PackProject;
  project: WeaponProject;
  activeIndex: number;
  waIconMap?: Record<string, string>;
  luaErrorCount: number;
  luaWarningCount: number;
  onUpdatePack: (patch: Partial<PackProject>) => void;
  onUpdateWeapon: (patch: Partial<WeaponProject>) => void;
  onSelectWeapon: (index: number) => void;
  onAddWeapon: () => void;
  onImportWeapon: () => void;
  onDuplicateWeapon: (index: number) => void;
  onRemoveWeapon: (index: number) => void;
  onMoveWeapon: (index: number, delta: -1 | 1) => void;
  onCopyId: () => void;
  onOpenWindow: (
    id: WorkbenchWindowId,
    opts?: { subTab?: string; focusCamera?: boolean },
  ) => void;
  onJumpToLua?: (sectionId: string) => void;
  width?: number;
}

const inputCls =
  'w-full rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] text-stone-900 focus:border-forge-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/50 dark:border-stone-700/80 dark:bg-stone-950/90 dark:text-stone-100';

export const WorkbenchRightSidebar: React.FC<WorkbenchRightSidebarProps> = React.memo(({
  pack,
  project,
  activeIndex,
  waIconMap,
  luaErrorCount,
  luaWarningCount,
  onUpdatePack,
  onUpdateWeapon,
  onSelectWeapon,
  onAddWeapon,
  onImportWeapon,
  onDuplicateWeapon,
  onRemoveWeapon,
  onMoveWeapon,
  onCopyId,
  onOpenWindow,
  onJumpToLua,
  width,
}) => {
  useLocale();
  const many = pack.weapons.length > 1;
  const [replacesDraft, setReplacesDraft] = useState<string | null>(null);
  const [bundleIdDraft, setBundleIdDraft] = useState<string | null>(null);
  const parseReplaces = (text: string) =>
    text
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
  const replaces = (pack.replaces ?? []).join(', ');
  const replacesText =
    replacesDraft !== null &&
    parseReplaces(replacesDraft).join(',') === (pack.replaces ?? []).join(',')
      ? replacesDraft
      : replaces;

  const commitBundleId = (raw: string) => {
    setBundleIdDraft(null);
    if (!raw.replace(/[^a-zA-Z0-9_.-]/g, '').replace(/[._-]/g, '')) return;
    const next = slugId(raw, 'bundle');
    if (next === pack.id) return;
    const renamed = renamespaceWeapons(pack, pack.id, next);
    onUpdatePack({ ...renamed, id: next } as Partial<PackProject>);
  };

  const folder = sanitizeModFolder(pack.id);
  const fxCount = [
    supportsRibbonTrail(project) && project.ribbonTrail?.enabled,
    supportsExplosionEffect(project) && project.explosionEffect?.enabled,
    supportsCollisionEffect(project) && project.collisionEffect?.enabled,
    supportsEmitter(project) && project.emitter?.enabled,
    (supportsLaunchSound(project) ||
      supportsExplosionSound(project) ||
      supportsIntervalSound(project)) &&
      (project.customSounds?.launchEnabled ||
        project.customSounds?.explosionEnabled ||
        project.customSounds?.intervalEnabled),
    supportsTerrainStamp(project) && project.terrainStamp?.enabled,
    supportsDigLand(project) && project.digLand?.enabled,
    CONTACT_AURA_UI_ENABLED &&
      supportsContactAura(project) &&
      project.contactAura?.enabled,
    supportsOwnerRide(project) && project.ownerRide?.enabled,
    supportsFireSequence(project) && project.fireSequence?.enabled,
    project.muzzleFlash?.enabled,
    project.missileSprite?.trail?.enabled,
  ].filter(Boolean).length;
  const activeModules = useMemo(() => getActiveWeaponModules(project), [project]);
  const configWarnings = useMemo(() => lintWeaponConfig(project), [project]);

  return (
    <aside
      aria-label={__t("Bundle and weapon manager")}
      className={`z-20 flex shrink-0 flex-col border-l ${width ? '' : 'w-full lg:w-[276px]'}`}
      style={{
        width: width ? `${width}px` : undefined,
        backgroundColor: 'var(--wb-chrome)',
        borderColor: 'var(--wb-border)',
      }}
    >
      {/* Symmetrical 36px sub-header matching WorkbenchLeftRail */}
      <div
        className="flex h-9 shrink-0 items-center justify-between border-b px-3"
        style={{
          backgroundColor: 'var(--wb-panel-header)',
          borderColor: 'var(--wb-border)',
        }}
      >
        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-400">{__t("Bundle & Weapons")}</span>
        <span className="font-mono text-[10px] text-stone-600 tabular-nums dark:text-stone-400">
          {activeIndex + 1}/{pack.weapons.length}
        </span>
      </div>

      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3">
        {/* 1. BUNDLE IDENTITY & ICON */}
        <section className="space-y-2.5">
          <BundleIconThumb
            pack={pack}
            waIconMap={waIconMap}
            compact
            onUploadIcon={(file, preview) => onUpdatePack({ iconFile: file, iconPreview: preview })}
            onClearIcon={() =>
              onUpdatePack({ iconFile: undefined, iconPreview: undefined, modIcon: undefined })
            }
          />

          <div className="rounded-md border border-stone-200/80 bg-stone-50/80 px-2 py-1 font-mono text-[10px] text-stone-600 truncate dark:border-stone-800 dark:bg-stone-950/60 dark:text-stone-400" title={`WormBench/Mods/${folder}/`}>
            WormBench/Mods/{folder}/
          </div>

          {many ? (
            <div className="space-y-2">
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">{__t("Bundle ID (Namespace)")}</label>
                <input
                  type="text"
                  value={bundleIdDraft ?? pack.id}
                  onChange={(e) => setBundleIdDraft(e.target.value)}
                  onBlur={(e) => commitBundleId(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitBundleId(e.currentTarget.value);
                      e.currentTarget.blur();
                    }
                  }}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">{__t("Bundle Name")}</label>
                <input
                  type="text"
                  value={pack.name}
                  onChange={(e) => onUpdatePack({ name: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">{__t("Author")}</label>
                  <input
                    type="text"
                    value={pack.author}
                    onChange={(e) => onUpdatePack({ author: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">{__t("Version")}</label>
                  <input
                    type="text"
                    value={pack.version}
                    onChange={(e) => onUpdatePack({ version: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div>
                <div className="mb-0.5 flex items-center justify-between text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                  <span>{__t("Weapon & Bundle ID")}</span>
                  <button
                    type="button"
                    onClick={onCopyId}
                    className="inline-flex items-center gap-0.5 text-forge-600 hover:underline dark:text-forge-400 cursor-pointer"
                  >
                    <Copy className="h-2.5 w-2.5" />
                    <span>{__t("Copy")}</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={project.id}
                  onChange={(e) => onUpdateWeapon({ id: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">{__t("Author")}</label>
                  <input
                    type="text"
                    value={project.author}
                    onChange={(e) => onUpdateWeapon({ author: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">{__t("Version")}</label>
                  <input
                    type="text"
                    value={project.version}
                    onChange={(e) => onUpdateWeapon({ version: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">{__t("Replaces Bundles")}</label>
            <input
              type="text"
              value={replacesText}
              placeholder={"px.ports, other.bundle"}
              onChange={(e) => {
                setReplacesDraft(e.target.value);
                onUpdatePack({ replaces: parseReplaces(e.target.value) });
              }}
              onBlur={() => setReplacesDraft(null)}
              className={`${inputCls} font-mono`}
            />
          </div>
        </section>

        {/* 2. WEAPON LIST WITH PREVIEW ICONS */}
        <section className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--wb-border)' }}>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              {__t("Weapons")} ({pack.weapons.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onImportWeapon}
                title={__t("Import weapon from installed mod into this bundle")}
                className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 hover:border-forge-400 hover:text-forge-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-forge-300 cursor-pointer"
              >
                <FolderPlus className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={onAddWeapon}
                title={__t("Add blank weapon to bundle")}
                className="inline-flex items-center gap-0.5 rounded-md border border-forge-400/60 bg-forge-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-forge-700 hover:bg-forge-500/25 dark:text-forge-300 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>{__t("Add")}</span>
              </button>
            </div>
          </div>

          <div className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
            {pack.weapons.map((w, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={`${w.id}-${idx}`}
                  type="button"
                  onClick={() => onSelectWeapon(idx)}
                  className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-forge-500/70 bg-forge-500/12 text-stone-950 dark:border-forge-400/60 dark:bg-forge-500/18 dark:text-white'
                      : 'border-stone-200/70 bg-white/70 text-stone-700 hover:border-stone-300 dark:border-stone-800 dark:bg-stone-950/50 dark:text-stone-300 dark:hover:border-stone-700'
                  }`}
                >
                  <WeaponIconThumb project={w} size="sm" waIconMap={waIconMap} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-semibold leading-tight">
                      {idx + 1}. {w.name || w.id}
                    </div>
                    <div className="truncate font-mono text-[9px] text-stone-500 dark:text-stone-400">
                      {weaponKindLabel(w)} · {(w.slot || w.based_on).replace(/^stock\./, '')}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onDuplicateWeapon(activeIndex)}
              title={__t("Duplicate active weapon")}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white py-1 text-[10px] font-semibold text-stone-700 hover:border-stone-300 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
            >
              <Copy className="h-3 w-3" />
              <span>{__t("Duplicate")}</span>
            </button>
            <button
              type="button"
              onClick={() => onMoveWeapon(activeIndex, -1)}
              disabled={!many || activeIndex === 0}
              title={__t("Move up")}
              className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 disabled:opacity-35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onMoveWeapon(activeIndex, 1)}
              disabled={!many || activeIndex >= pack.weapons.length - 1}
              title={__t("Move down")}
              className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 disabled:opacity-35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onRemoveWeapon(activeIndex)}
              disabled={!many}
              title={__t("Remove active weapon")}
              className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 hover:border-rose-400 hover:text-rose-600 disabled:opacity-35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-rose-400 cursor-pointer disabled:cursor-not-allowed"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </section>

        {/* 3. CLICKABLE ACTIVE WEAPON TELEMETRY */}
        <section className="space-y-1.5 border-t pt-3" style={{ borderColor: 'var(--wb-border)' }}>
          <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">{__t("Active Snapshot")}</span>
          <div className="divide-y divide-stone-200/70 rounded-lg border border-stone-200/80 bg-stone-50/70 text-[11px] dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-950/60">
            <button
              type="button"
              onClick={() => onOpenWindow('loadout', { focusCamera: true })}
              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left hover:bg-forge-500/8 cursor-pointer"
            >
              <span className="text-stone-500 dark:text-stone-400">{__t("Kind / Donor")}</span>
              <span className="font-mono text-stone-900 dark:text-stone-100">
                {weaponKindLabel(project)} · {project.based_on}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenWindow(
                  project.fireType === 'beam'
                    ? 'beam'
                    : project.fireType === 'melee'
                      ? 'melee'
                      : project.fireType === 'cursor' && !project.teleport
                        ? 'airstrike'
                        : 'missile',
                  { focusCamera: true },
                )
              }
              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left hover:bg-forge-500/8 cursor-pointer"
            >
              <span className="text-stone-500 dark:text-stone-400">{__t("Primary Record")}</span>
              <span className="font-mono text-stone-900 capitalize dark:text-stone-100">
                {project.fireType === 'beam'
                  ? `${project.beam?.hurtMode ?? 'corridor'} · ${project.beam?.damageMin ?? 14} HP`
                  : project.fireType === 'melee'
                    ? `${project.melee?.damage ?? 30} HP`
                    : `${project.body.damage ?? 45} HP · ${project.action === 'none' ? 'direct' : project.action}`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenWindow('effects', { focusCamera: true })}
              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left hover:bg-forge-500/8 cursor-pointer"
            >
              <span className="text-stone-500 dark:text-stone-400">{__t("Active FX")}</span>
              <span className={`font-mono ${fxCount > 0 ? 'text-amber-600 dark:text-amber-300 font-semibold' : 'text-stone-400'}`}>
                {fxCount > 0 ? `${fxCount} active` : __t('None')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenWindow('code', { focusCamera: true })}
              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left hover:bg-forge-500/8 cursor-pointer"
            >
              <span className="text-stone-500 dark:text-stone-400">{__t("Lua Check")}</span>
              <span
                className={`font-mono font-semibold ${
                  luaErrorCount > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : luaWarningCount > 0
                      ? 'text-amber-600 dark:text-amber-300'
                      : 'text-forge-600 dark:text-forge-400'
                }`}
              >
                {luaErrorCount > 0
                  ? `${luaErrorCount} error(s)`
                  : luaWarningCount > 0
                    ? `${luaWarningCount} warn`
                    : __t('Clean')}
              </span>
            </button>
          </div>
        </section>

        {/* 4. ACTIVE MODULES / EXPORT PIPELINE */}
        <section className="space-y-1.5 border-t pt-3" style={{ borderColor: 'var(--wb-border)' }}>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              {__t('Active Modules')} ({activeModules.length})
            </span>
          </div>
          {activeModules.length === 0 ? (
            <p className="text-[10px] text-stone-400 dark:text-stone-500">
              {__t('Base record only (no Lua modules enabled).')}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {activeModules.map((m) => (
                <div
                  key={m.id}
                  title={
                    m.hiddenByMode
                      ? __t('Enabled but hidden in the current weapon mode (possible carryover).')
                      : __t('Open {label} settings', { label: m.label })
                  }
                  className={`inline-flex items-center overflow-hidden rounded-md border text-[10px] font-medium ${
                    m.hiddenByMode
                      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-stone-200 bg-stone-50 text-stone-700 dark:border-stone-700 dark:bg-stone-950/60 dark:text-stone-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenWindow(m.windowId, { subTab: m.subTab, focusCamera: true })}
                    className="cursor-pointer px-1.5 py-0.5 hover:bg-forge-500/10"
                  >
                    {__t(m.label)}
                  </button>
                  {m.luaSectionId && onJumpToLua && (
                    <button
                      type="button"
                      onClick={() => onJumpToLua(m.luaSectionId!)}
                      title={__t('Jump to Lua block')}
                      aria-label={__t('Jump to {label} in Lua', { label: m.label })}
                      className="cursor-pointer border-l border-current/15 px-1 py-0.5 hover:bg-forge-500/15"
                    >
                      <Code2 className="h-2.5 w-2.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onUpdateWeapon(m.disablePatch)}
                    title={__t('Disable {label}', { label: m.label })}
                    aria-label={__t('Disable {label}', { label: m.label })}
                    className="cursor-pointer border-l border-current/15 px-1 py-0.5 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <X className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 5. CONFIG WARNINGS */}
        {configWarnings.length > 0 && (
          <section className="space-y-1.5 border-t pt-3" style={{ borderColor: 'var(--wb-border)' }}>
            <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {__t('Config Warnings')} ({configWarnings.length})
            </span>
            <div className="space-y-1.5">
              {configWarnings.map((w) => (
                <div
                  key={w.id}
                  className="rounded-lg border border-amber-200 bg-amber-50/80 p-2 text-[10px] leading-snug text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200"
                >
                  <button
                    type="button"
                    onClick={() => onOpenWindow(w.windowId, { subTab: w.subTab, focusCamera: true })}
                    className="block w-full cursor-pointer text-left font-semibold hover:underline"
                  >
                    {__t(w.title)}
                  </button>
                  <p className="mt-0.5 text-amber-800/85 dark:text-amber-300/85">{__t(w.detail)}</p>
                  {w.fixPatch && (
                    <button
                      type="button"
                      onClick={() => onUpdateWeapon(w.fixPatch!)}
                      className="mt-1 inline-flex cursor-pointer items-center rounded border border-amber-400/70 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-600/60 dark:bg-stone-900 dark:text-amber-200 dark:hover:bg-amber-900/40"
                    >
                      {__t(w.fixLabel ?? 'Fix')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
});
WorkbenchRightSidebar.displayName = 'WorkbenchRightSidebar';
