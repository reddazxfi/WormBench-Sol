import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Copy,
  FolderPlus,
  Plus,
  Trash2,
} from 'lucide-react';
import type { PackProject, WeaponProject } from '../../types/weapon';
import { sanitizeModFolder } from '../../utils/luaGenerator';
import { renamespaceWeapons } from '../../utils/pack';
import { slugId } from '../../utils/weaponId';
import { weaponKindLabel } from '../PackRail';
import { BundleIconThumb } from './BundleIconThumb';
import { WeaponIconThumb } from './WeaponIconThumb';
import { CONTACT_AURA_UI_ENABLED } from '../../data/contactAura';
import type { WorkbenchWindowId } from './workbenchPanels';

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
  width?: number;
}

const inputCls =
  'w-full rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] text-stone-900 focus:border-forge-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/50 dark:border-stone-700/80 dark:bg-stone-950/90 dark:text-stone-100';

export const WorkbenchRightSidebar: React.FC<WorkbenchRightSidebarProps> = ({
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
  width,
}) => {
  const many = pack.weapons.length > 1;
  const [profileExpanded, setProfileExpanded] = useState(false);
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
    project.ribbonTrail?.enabled,
    project.explosionEffect?.enabled,
    project.emitter?.enabled,
    project.terrainStamp?.enabled,
    CONTACT_AURA_UI_ENABLED && project.contactAura?.enabled,
    project.muzzleFlash?.enabled,
    project.missileSprite?.trail?.enabled,
  ].filter(Boolean).length;

  return (
    <aside
      aria-label="Bundle and weapon manager"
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
        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-400">
          Bundle &amp; Weapons
        </span>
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
                <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                  Bundle ID (Namespace)
                </label>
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
                <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                  Bundle Name
                </label>
                <input
                  type="text"
                  value={pack.name}
                  onChange={(e) => onUpdatePack({ name: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                    Author
                  </label>
                  <input
                    type="text"
                    value={pack.author}
                    onChange={(e) => onUpdatePack({ author: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                    Version
                  </label>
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
                  <span>Weapon &amp; Bundle ID</span>
                  <button
                    type="button"
                    onClick={onCopyId}
                    className="inline-flex items-center gap-0.5 text-forge-600 hover:underline dark:text-forge-400 cursor-pointer"
                  >
                    <Copy className="h-2.5 w-2.5" />
                    <span>Copy</span>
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
                  <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                    Author
                  </label>
                  <input
                    type="text"
                    value={project.author}
                    onChange={(e) => onUpdateWeapon({ author: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                    Version
                  </label>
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

          <button
            type="button"
            onClick={() => setProfileExpanded((v) => !v)}
            className="flex w-full items-center justify-between rounded-md border border-stone-200/80 bg-stone-50/70 px-2 py-1 text-[10px] font-semibold text-stone-600 hover:text-stone-900 dark:border-stone-800 dark:bg-stone-950/50 dark:text-stone-400 dark:hover:text-stone-200 cursor-pointer"
          >
            <span>Profile, Replaces &amp; Meta</span>
            {profileExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>

          {profileExpanded && (
            <div className="space-y-2 rounded-lg border border-stone-200/80 bg-stone-50/60 p-2 dark:border-stone-800 dark:bg-stone-950/40">
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                  Profile Name
                </label>
                <input
                  type="text"
                  value={pack.profileName ?? ''}
                  placeholder={pack.name || project.name}
                  onChange={(e) => onUpdatePack({ profileName: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                  Replaces Bundles
                </label>
                <input
                  type="text"
                  value={replacesText}
                  placeholder="px.ports, other.bundle"
                  onChange={(e) => {
                    setReplacesDraft(e.target.value);
                    onUpdatePack({ replaces: parseReplaces(e.target.value) });
                  }}
                  onBlur={() => setReplacesDraft(null)}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                  Profile Description
                </label>
                <input
                  type="text"
                  value={pack.description ?? ''}
                  placeholder={`${pack.name} test profile.`}
                  onChange={(e) => onUpdatePack({ description: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>
          )}
        </section>

        {/* 2. WEAPON LIST WITH PREVIEW ICONS */}
        <section className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--wb-border)' }}>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Weapons ({pack.weapons.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onImportWeapon}
                title="Import weapon from installed mod into this bundle"
                className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 hover:border-forge-400 hover:text-forge-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-forge-300 cursor-pointer"
              >
                <FolderPlus className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={onAddWeapon}
                title="Add blank weapon to bundle"
                className="inline-flex items-center gap-0.5 rounded-md border border-forge-400/60 bg-forge-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-forge-700 hover:bg-forge-500/25 dark:text-forge-300 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>Add</span>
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
              title="Duplicate active weapon"
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white py-1 text-[10px] font-semibold text-stone-700 hover:border-stone-300 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
            >
              <Copy className="h-3 w-3" />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              onClick={() => onMoveWeapon(activeIndex, -1)}
              disabled={!many || activeIndex === 0}
              title="Move up"
              className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 disabled:opacity-35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onMoveWeapon(activeIndex, 1)}
              disabled={!many || activeIndex >= pack.weapons.length - 1}
              title="Move down"
              className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 disabled:opacity-35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onRemoveWeapon(activeIndex)}
              disabled={!many}
              title="Remove active weapon"
              className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 hover:border-rose-400 hover:text-rose-600 disabled:opacity-35 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-rose-400 cursor-pointer disabled:cursor-not-allowed"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </section>

        {/* 3. CLICKABLE ACTIVE WEAPON TELEMETRY */}
        <section className="space-y-1.5 border-t pt-3" style={{ borderColor: 'var(--wb-border)' }}>
          <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
            Active Snapshot
          </span>
          <div className="divide-y divide-stone-200/70 rounded-lg border border-stone-200/80 bg-stone-50/70 text-[11px] dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-950/60">
            <button
              type="button"
              onClick={() => onOpenWindow('loadout', { focusCamera: true })}
              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left hover:bg-forge-500/8 cursor-pointer"
            >
              <span className="text-stone-500 dark:text-stone-400">Kind / Donor</span>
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
              <span className="text-stone-500 dark:text-stone-400">Primary Record</span>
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
              <span className="text-stone-500 dark:text-stone-400">Active FX</span>
              <span className={`font-mono ${fxCount > 0 ? 'text-amber-600 dark:text-amber-300 font-semibold' : 'text-stone-400'}`}>
                {fxCount > 0 ? `${fxCount} active` : 'None'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenWindow('code', { focusCamera: true })}
              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left hover:bg-forge-500/8 cursor-pointer"
            >
              <span className="text-stone-500 dark:text-stone-400">Lua Check</span>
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
                    : 'Clean'}
              </span>
            </button>
          </div>
        </section>
      </div>
    </aside>
  );
};
