import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  HelpCircle,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Redo2,
  Search,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import type { WeaponProject } from '../../types/weapon';
import { assetUrl } from '../../utils/assetUrl';
import { weaponKindLabel } from '../PackRail';
import { WeaponIconThumb } from './WeaponIconThumb';
import { LanguagePicker } from '../LanguagePicker';
import type { WorkbenchPanelDef, WorkbenchSubTabDef, WorkbenchWindowId } from './workbenchPanels';
import { t as __t, tc as __tc, useLocale } from '../../i18n';

interface WorkbenchTopBarProps {
  project: WeaponProject;
  waIconMap?: Record<string, string>;
  panels: WorkbenchPanelDef[];
  openWindowIds: WorkbenchWindowId[];
  onOpenWindow: (
    id: WorkbenchWindowId,
    opts?: { subTab?: string; focusCamera?: boolean },
  ) => void;
  pinDockOpen: boolean;
  pinnedCount: number;
  onTogglePinDock: () => void;
  isDark: boolean;
  onToggleDark: () => void;
  leftOpen: boolean;
  onToggleLeft: () => void;
  rightOpen: boolean;
  onToggleRight: () => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  mobileSearchSignal?: number;
  onOpenHelp: () => void;
  editorMode: 'simple' | 'advanced';
  onChangeEditorMode: (mode: 'simple' | 'advanced') => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}

interface QuickFindEntry {
  key: string;
  panel: WorkbenchPanelDef;
  subTab?: WorkbenchSubTabDef;
  label: string;
  hint: string;
}

export const WorkbenchTopBar: React.FC<WorkbenchTopBarProps> = ({
  project,
  waIconMap,
  panels,
  openWindowIds,
  onOpenWindow,
  pinDockOpen,
  pinnedCount,
  onTogglePinDock,
  isDark,
  onToggleDark,
  leftOpen,
  onToggleLeft,
  rightOpen,
  onToggleRight,
  searchInputRef,
  mobileSearchSignal = 0,
  onOpenHelp,
  editorMode,
  onChangeEditorMode,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
}) => {
  const isSimple = editorMode === 'simple';
  const locale = useLocale();
  const localInputRef = useRef<HTMLInputElement>(null);
  const inputRef = searchInputRef ?? localInputRef;
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (mobileSearchSignal > 0) {
      setMobileSearchOpen(true);
      setActiveIdx(0);
      window.requestAnimationFrame(() => mobileInputRef.current?.focus());
    }
  }, [mobileSearchSignal]);

  const results = useMemo<QuickFindEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: QuickFindEntry[] = [];
    for (const p of panels) {
      const tPanelLabel = __t(p.label);
      const tPanelHint = __t(p.hint);
      const matchedSubs = q && p.subTabs
        ? p.subTabs.filter(
            (sub) =>
              sub.label.toLowerCase().includes(q) ||
              __t(sub.label).toLowerCase().includes(q) ||
              sub.id.toLowerCase().includes(q) ||
              sub.keywords.some((k) => k.includes(q)),
          )
        : [];
      for (const sub of matchedSubs) {
        out.push({
          key: `${p.id}:${sub.id}`,
          panel: p,
          subTab: sub,
          label: `${tPanelLabel} -> ${__t(sub.label)}`,
          hint: __t('Jump directly to {sub} inside {panel}', {
            sub: __t(sub.label),
            panel: tPanelLabel,
          }),
        });
      }
      const directMatch =
        !q ||
        p.label.toLowerCase().includes(q) ||
        tPanelLabel.toLowerCase().includes(q) ||
        p.hint.toLowerCase().includes(q) ||
        tPanelHint.toLowerCase().includes(q) ||
        p.keywords.some((k) => k.includes(q));
      if (
        directMatch &&
        (matchedSubs.length === 0 ||
          p.label.toLowerCase().includes(q) ||
          tPanelLabel.toLowerCase().includes(q))
      ) {
        out.push({
          key: p.id,
          panel: p,
          label: tPanelLabel,
          hint: tPanelHint,
        });
      }
    }
    return out;
  }, [panels, query, locale]);

  const safeActiveIdx = results.length > 0 ? Math.min(activeIdx, results.length - 1) : -1;

  const pickEntry = (entry: QuickFindEntry) => {
    onOpenWindow(entry.panel.id, { subTab: entry.subTab?.id });
    setQuery('');
    setSearchOpen(false);
    setMobileSearchOpen(false);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) {
        setSearchOpen(true);
        setActiveIdx((i) => (i + 1) % results.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) {
        setSearchOpen(true);
        setActiveIdx((i) => (i - 1 + results.length) % results.length);
      }
    } else if (e.key === 'Enter' && safeActiveIdx >= 0 && results[safeActiveIdx]) {
      e.preventDefault();
      pickEntry(results[safeActiveIdx]);
    } else if (e.key === 'Escape') {
      setSearchOpen(false);
      setMobileSearchOpen(false);
      e.currentTarget.blur();
    }
  };

  const kindLabel = weaponKindLabel(project);
  const slotLabel = (project.slot || project.based_on || 'grenade').replace(/^stock\./, '');

  return (
    <header
      className="relative z-40 flex h-10 shrink-0 items-center justify-between gap-1.5 border-b px-2"
      style={{
        backgroundColor: 'var(--wb-chrome)',
        borderColor: 'var(--wb-border)',
      }}
    >
      {/* Left: Brand + Mode Toggle + Active Weapon + Quick-Find */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        {!isSimple && (
          <button
            type="button"
            onClick={onToggleLeft}
            aria-pressed={leftOpen}
            title={leftOpen ? __t('Collapse tool rail') : __t('Show tool rail')}
            aria-label={leftOpen ? __t('Collapse tool rail') : __t('Show tool rail')}
            className="hidden lg:inline-flex shrink-0 rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
          >
            {leftOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}
          </button>
        )}

        <div className="flex shrink-0 items-center gap-1.5 pr-0.5">
          <img
            src={assetUrl('assets/wormbench-sol-icon.png')}
            alt={"WormBench Sol"}
            width={28}
            height={28}
            className="h-7 w-7 rounded-md shadow-xs"
            style={{ imageRendering: 'pixelated' }}
          />
          <span className="hidden font-heading text-sm font-bold tracking-tight text-stone-900 dark:text-stone-100 xl:inline whitespace-nowrap">{"WormBench Sol"}</span>
        </div>

        {/* Simple / Advanced Mode Toggle */}
        <div
          role="radiogroup"
          aria-label={__t('Editor mode')}
          className="inline-flex shrink-0 items-center rounded-lg border border-stone-200 bg-stone-100 p-0.5 dark:border-stone-700 dark:bg-stone-900"
        >
          <button
            type="button"
            role="radio"
            aria-checked={isSimple}
            onClick={() => onChangeEditorMode('simple')}
            title={__t('Simplified weapon creator with sliders and drag-and-rotate sprite editor')}
            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              isSimple
                ? 'bg-forge-600 text-white shadow-xs dark:bg-forge-500'
                : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
            }`}
          >
            {__tc('editor.mode', 'Simple')}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={!isSimple}
            onClick={() => onChangeEditorMode('advanced')}
            title={__t('Full WormBench Sol workbench with all record fields, scripts, and Lua code')}
            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              !isSimple
                ? 'bg-white text-stone-950 shadow-xs dark:bg-stone-800 dark:text-stone-50'
                : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
            }`}
          >
            {__tc('editor.mode', 'Advanced')}
          </button>
        </div>

        <div className="hidden h-5 w-px bg-stone-200 dark:bg-stone-700/80 xl:block" aria-hidden="true" />

        <button
          type="button"
          onClick={() => {
            if (!isSimple) onOpenWindow('loadout');
          }}
          title={isSimple ? project.name || project.id : __t("Open Weapon Loadout window")}
          className={`flex min-w-0 shrink overflow-hidden max-w-[150px] sm:max-w-[190px] lg:max-w-[230px] items-center gap-1.5 rounded-lg border border-stone-200/90 bg-stone-50/80 px-2 py-1 text-left transition-colors dark:border-stone-700/80 dark:bg-stone-950/70 ${
            isSimple
              ? 'cursor-default'
              : 'hover:border-forge-400 dark:hover:border-forge-500 cursor-pointer'
          }`}
        >
          <WeaponIconThumb project={project} size="xs" waIconMap={waIconMap} />
          <span className="min-w-0 truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
            {project.name || project.id}
          </span>
          <span className="hidden max-w-28 shrink-0 truncate font-mono text-[10px] text-stone-500 dark:text-stone-400 lg:inline whitespace-nowrap">
            {kindLabel} · {slotLabel}
          </span>
        </button>

        {/* Quick-Find (Desktop Combobox) */}
        {!isSimple && (
        <div className="relative hidden md:block">
          <div className="flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50/90 px-2 py-1 focus-within:border-forge-500 dark:border-stone-700/80 dark:bg-stone-950/85 dark:focus-within:border-forge-400">
            <Search className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={searchOpen}
              aria-controls="workbench-quickfind-list"
              aria-activedescendant={
                searchOpen && safeActiveIdx >= 0 && results[safeActiveIdx]
                  ? `qf-opt-${results[safeActiveIdx].key}`
                  : undefined
              }
              aria-label={__t("Quick-Find workbench tool or setting")}
              value={query}
              onFocus={() => {
                setSearchOpen(true);
                setActiveIdx(0);
              }}
              onBlur={() => window.setTimeout(() => setSearchOpen(false), 160)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
                setActiveIdx(0);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={__t("Quick-Find knob or tool (Ctrl+K)")}
              className="w-32 lg:w-44 xl:w-56 bg-transparent text-[11px] text-stone-900 placeholder:text-stone-400 focus-visible:outline-none dark:text-stone-100 dark:placeholder:text-stone-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                aria-label={__t("Clear search")}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {searchOpen && (
            <div
              id="workbench-quickfind-list"
              role="listbox"
              aria-label={__t("Quick-Find results")}
              className="absolute left-0 top-full z-50 mt-1.5 w-80 overflow-hidden rounded-xl border shadow-2xl"
              style={{
                backgroundColor: 'var(--wb-panel)',
                borderColor: 'var(--wb-border)',
              }}
            >
              <div
                className="border-b px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                {__t("Workbench Matches ({count})", { count: results.length })}
              </div>
              <div className="max-h-64 overflow-y-auto p-1">
                {results.length === 0 ? (
                  <div className="px-2.5 py-3 text-xs text-stone-500 dark:text-stone-400">
                    {__t("No matching window or setting.")}
                  </div>
                ) : (
                  results.map((entry, idx) => {
                    const Icon = entry.panel.icon;
                    const isOpen = openWindowIds.includes(entry.panel.id);
                    const isActive = idx === safeActiveIdx;
                    return (
                      <button
                        key={entry.key}
                        id={`qf-opt-${entry.key}`}
                        role="option"
                        aria-selected={isActive}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pickEntry(entry)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                          isActive ? 'bg-forge-500/15' : 'hover:bg-forge-500/10'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-forge-600 dark:text-forge-400" aria-hidden="true" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                              {__t(entry.label)}
                            </div>
                            <div className="truncate text-[10px] text-stone-500 dark:text-stone-400">
                              {__t(entry.hint)}
                            </div>
                          </div>
                        </div>
                        {isOpen && (
                          <span className="shrink-0 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-300">{__t("Open")}</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
        )}

        {/* Mobile Quick-Find button (< md) */}
        {!isSimple && (
          <button
            type="button"
            onClick={() => {
              setMobileSearchOpen((v) => !v);
              setActiveIdx(0);
              window.requestAnimationFrame(() => mobileInputRef.current?.focus());
            }}
            aria-expanded={mobileSearchOpen}
            aria-label={__t("Quick-Find tool or setting")}
            title={__t("Quick-Find tool or setting (Ctrl+K)")}
            className="md:hidden shrink-0 rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Right: Undo/Redo + Pin Dock Toggle + Theme + Bundle Sidebar Toggle */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        {onUndo && onRedo && (
          <div className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-stone-200 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-900">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title={__t('Undo (Ctrl+Z)')}
              aria-label={__t('Undo')}
              className="rounded p-1 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-35 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title={__t('Redo (Ctrl+Y)')}
              aria-label={__t('Redo')}
              className="rounded p-1 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-35 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
            >
              <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
        {!isSimple && (
          <button
            type="button"
            onClick={onTogglePinDock}
            aria-pressed={pinDockOpen}
            title={pinDockOpen ? __t('Collapse pinned panels dock') : __t('Show pinned panels dock')}
            aria-label={pinDockOpen ? __t('Collapse pinned panels dock') : __t('Show pinned panels dock')}
            className={`hidden lg:inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              pinDockOpen
                ? 'border-forge-400/70 bg-forge-500/15 text-forge-700 dark:text-forge-300'
                : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800'
            }`}
          >
            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">{__t("Pins")}</span>
            {pinnedCount > 0 && (
              <span className="rounded bg-forge-500/20 px-1 font-mono text-[10px] font-bold text-forge-700 tabular-nums dark:text-forge-300">
                {pinnedCount}
              </span>
            )}
          </button>
        )}

        <LanguagePicker className="hidden sm:block" />

        <button
          type="button"
          onClick={onOpenHelp}
          title={__t("Help, tutorial & shortcuts")}
          aria-label={__t("Open Help and Tutorial")}
          className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden xl:inline">{__t("Help")}</span>
        </button>

        <button
          type="button"
          onClick={onToggleDark}
          title={isDark ? __t('Switch to Sol Daylight (light theme)') : __t('Switch to Sol Midnight Cosmos (dark theme)')}
          aria-label={isDark ? __t('Switch to light theme') : __t('Switch to dark theme')}
          className="rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          {isDark ? <Sun className="h-3.5 w-3.5 text-amber-300" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {!isSimple && (
          <button
            type="button"
            onClick={onToggleRight}
            aria-pressed={rightOpen}
            title={rightOpen ? __t('Collapse bundle sidebar') : __t('Show bundle sidebar')}
            aria-label={rightOpen ? __t('Collapse bundle sidebar') : __t('Show bundle sidebar')}
            className="hidden lg:inline-flex rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
          >
            {rightOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {/* Mobile Quick-Find Popover (< md) */}
      {mobileSearchOpen && (
        <div
          className="md:hidden absolute inset-x-2 top-11 z-50 overflow-hidden rounded-xl border shadow-2xl"
          style={{
            backgroundColor: 'var(--wb-panel)',
            borderColor: 'var(--wb-border)',
          }}
        >
          <div className="flex items-center gap-2 border-b px-2.5 py-2" style={{ borderColor: 'var(--wb-border)' }}>
            <Search className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden="true" />
            <input
              ref={mobileInputRef}
              type="text"
              role="combobox"
              aria-expanded={true}
              aria-controls="workbench-mobile-qf-list"
              aria-label={__t("Quick-Find workbench tool or setting")}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIdx(0);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={__t("Jump to tool, sub-tab, or setting...")}
              className="min-w-0 flex-1 bg-transparent text-xs text-stone-900 placeholder:text-stone-400 focus-visible:outline-none dark:text-stone-100"
            />
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              aria-label={__t("Close Quick-Find")}
              className="rounded p-1 text-stone-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div id="workbench-mobile-qf-list" role="listbox" className="max-h-56 overflow-y-auto p-1">
            {results.map((entry, idx) => {
              const Icon = entry.panel.icon;
              return (
                <button
                  key={entry.key}
                  role="option"
                  aria-selected={idx === safeActiveIdx}
                  type="button"
                  onClick={() => pickEntry(entry)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                    idx === safeActiveIdx ? 'bg-forge-500/15' : 'hover:bg-forge-500/10'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-forge-600 dark:text-forge-400" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                      {__t(entry.label)}
                    </div>
                    <div className="truncate text-[10px] text-stone-500 dark:text-stone-400">
                      {__t(entry.hint)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </header>
  );
};
