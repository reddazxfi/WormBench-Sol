import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Grid3X3,
  Maximize2,
  Minus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  Shield,
  Sun,
  Target,
  X,
  Zap,
} from 'lucide-react';
import type { WeaponProject } from '../../types/weapon';
import { assetUrl } from '../../utils/assetUrl';
import { weaponKindLabel } from '../PackRail';
import type { CameraPreset } from '../../stage/types';
import { WeaponIconThumb } from './WeaponIconThumb';
import type { WorkbenchPanelDef, WorkbenchSubTabDef, WorkbenchWindowId } from './workbenchPanels';

interface WorkbenchTopBarProps {
  project: WeaponProject;
  waIconMap?: Record<string, string>;
  panels: WorkbenchPanelDef[];
  openWindowIds: WorkbenchWindowId[];
  onOpenWindow: (
    id: WorkbenchWindowId,
    opts?: { subTab?: string; focusCamera?: boolean },
  ) => void;
  cameraPreset: CameraPreset | null;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  cameraZoom: number;
  onAdjustZoom: (delta: number) => void;
  onResetCamera: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showGuides: boolean;
  onToggleGuides: () => void;
  showWall: boolean;
  onToggleWall: () => void;
  onFire: () => void;
  isDark: boolean;
  onToggleDark: () => void;
  leftOpen: boolean;
  onToggleLeft: () => void;
  rightOpen: boolean;
  onToggleRight: () => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  mobileSearchSignal?: number;
}

const CAM_PRESETS: { id: CameraPreset; label: string; title: string }[] = [
  { id: 'stage', label: 'Stage', title: 'Full unified range overview' },
  { id: 'worm', label: 'Worm', title: 'Close-up on shooter grip, poses, muzzle & melee scan box' },
  { id: 'targets', label: 'Targets', title: 'Focus target worms, craters, blast rings & stamps' },
  { id: 'sky', label: 'Sky', title: 'Frame sky corridor for Air Strikes & Armageddon' },
  { id: 'pixel', label: '1:1', title: 'True 1:1 game pixel scale' },
];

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
  cameraPreset,
  onSelectCameraPreset,
  cameraZoom,
  onAdjustZoom,
  onResetCamera,
  showGrid,
  onToggleGrid,
  showGuides,
  onToggleGuides,
  showWall,
  onToggleWall,
  onFire,
  isDark,
  onToggleDark,
  leftOpen,
  onToggleLeft,
  rightOpen,
  onToggleRight,
  searchInputRef,
  mobileSearchSignal = 0,
}) => {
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
      const matchedSubs = q && p.subTabs
        ? p.subTabs.filter(
            (sub) =>
              sub.label.toLowerCase().includes(q) ||
              sub.id.toLowerCase().includes(q) ||
              sub.keywords.some((k) => k.includes(q)),
          )
        : [];
      for (const sub of matchedSubs) {
        out.push({
          key: `${p.id}:${sub.id}`,
          panel: p,
          subTab: sub,
          label: `${p.label} -> ${sub.label}`,
          hint: `Jump directly to ${sub.label} inside ${p.label}`,
        });
      }
      const directMatch =
        !q ||
        p.label.toLowerCase().includes(q) ||
        p.hint.toLowerCase().includes(q) ||
        p.keywords.some((k) => k.includes(q));
      if (directMatch && (matchedSubs.length === 0 || p.label.toLowerCase().includes(q))) {
        out.push({
          key: p.id,
          panel: p,
          label: p.label,
          hint: p.hint,
        });
      }
    }
    return out;
  }, [panels, query]);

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
  const zoomPct = Math.round(cameraZoom * 100);

  return (
    <header
      className="relative z-40 flex h-10 shrink-0 items-center justify-between gap-1.5 border-b px-2 backdrop-blur-md"
      style={{
        backgroundColor: 'var(--wb-chrome)',
        borderColor: 'var(--wb-border)',
      }}
    >
      {/* Left: Brand + Active Weapon Pill + Quick-Find */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onToggleLeft}
          aria-pressed={leftOpen}
          title={leftOpen ? 'Collapse tool rail' : 'Show tool rail'}
          aria-label={leftOpen ? 'Collapse tool rail' : 'Show tool rail'}
          className="hidden lg:inline-flex shrink-0 rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          {leftOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}
        </button>

        <div className="flex shrink-0 items-center gap-1.5 pr-0.5">
          <img
            src={assetUrl('assets/wormbench-sol-icon.png')}
            alt="WormBench Sol"
            width={28}
            height={28}
            className="h-7 w-7 rounded-md shadow-xs"
            style={{ imageRendering: 'pixelated' }}
          />
          <span className="hidden font-heading text-sm font-bold tracking-tight text-stone-900 dark:text-stone-100 xl:inline whitespace-nowrap">
            WormBench Sol
          </span>
        </div>

        <div className="hidden h-5 w-px bg-stone-200 dark:bg-stone-700/80 xl:block" aria-hidden="true" />

        <button
          type="button"
          onClick={() => onOpenWindow('loadout')}
          title="Open Weapon Loadout window"
          className="flex min-w-0 shrink overflow-hidden max-w-[150px] sm:max-w-[190px] lg:max-w-[230px] items-center gap-1.5 rounded-lg border border-stone-200/90 bg-stone-50/80 px-2 py-1 text-left transition-colors hover:border-forge-400 dark:border-stone-700/80 dark:bg-stone-950/70 dark:hover:border-forge-500 cursor-pointer"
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
              aria-label="Quick-Find workbench tool or setting"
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
              placeholder="Quick-Find knob or tool (Ctrl+K)"
              className="w-32 lg:w-44 xl:w-56 bg-transparent text-[11px] text-stone-900 placeholder:text-stone-400 focus-visible:outline-none dark:text-stone-100 dark:placeholder:text-stone-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {searchOpen && (
            <div
              id="workbench-quickfind-list"
              role="listbox"
              aria-label="Quick-Find results"
              className="absolute left-0 top-full z-50 mt-1.5 w-80 overflow-hidden rounded-xl border shadow-2xl backdrop-blur-md"
              style={{
                backgroundColor: 'var(--wb-panel)',
                borderColor: 'var(--wb-border)',
              }}
            >
              <div
                className="border-b px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                Workbench Matches ({results.length})
              </div>
              <div className="max-h-64 overflow-y-auto p-1">
                {results.length === 0 ? (
                  <div className="px-2.5 py-3 text-xs text-stone-500 dark:text-stone-400">
                    No matching window or setting.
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
                              {entry.label}
                            </div>
                            <div className="truncate text-[10px] text-stone-500 dark:text-stone-400">
                              {entry.hint}
                            </div>
                          </div>
                        </div>
                        {isOpen && (
                          <span className="shrink-0 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                            Open
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Mobile Quick-Find button (< md) */}
        <button
          type="button"
          onClick={() => {
            setMobileSearchOpen((v) => !v);
            setActiveIdx(0);
            window.requestAnimationFrame(() => mobileInputRef.current?.focus());
          }}
          aria-expanded={mobileSearchOpen}
          aria-label="Quick-Find tool or setting"
          title="Quick-Find tool or setting (Ctrl+K)"
          className="md:hidden shrink-0 rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Right: Camera Presets + Zoom + Fit + Overlays + Fire + Theme + Bundle Toggle */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        {/* Desktop xl+ inline camera preset buttons */}
        <div className="hidden xl:flex items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-100/90 p-0.5 dark:border-stone-700/80 dark:bg-stone-950/90">
          {CAM_PRESETS.map((cam) => (
            <button
              key={cam.id}
              type="button"
              aria-pressed={cameraPreset === cam.id}
              title={cam.title}
              onClick={() => onSelectCameraPreset(cam.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                cameraPreset === cam.id
                  ? 'bg-white text-forge-700 font-semibold shadow-xs dark:bg-stone-800 dark:text-forge-300'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              {cam.label}
            </button>
          ))}
        </div>

        {/* Compact camera preset select for < xl (always available on 390..1279) */}
        <select
          aria-label="Camera preset"
          title="Switch camera preset (Stage, Worm, Targets, Sky, 1:1)"
          value={cameraPreset ?? 'custom'}
          onChange={(e) => {
            const val = e.target.value;
            if (val !== 'custom') onSelectCameraPreset(val as CameraPreset);
          }}
          className="xl:hidden rounded-md border border-stone-200 bg-white px-1.5 py-1 text-[11px] font-semibold text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/70 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
        >
          {CAM_PRESETS.map((cam) => (
            <option key={cam.id} value={cam.id}>
              {cam.label}
            </option>
          ))}
          {cameraPreset === null && <option value="custom">{zoomPct}%</option>}
        </select>

        {/* Zoom controls */}
        <div className="hidden sm:flex items-center rounded-lg border border-stone-200 bg-stone-50/90 font-mono text-[11px] tabular-nums dark:border-stone-700/80 dark:bg-stone-950/90">
          <button
            type="button"
            onClick={() => onAdjustZoom(-0.25)}
            title="Zoom out stage"
            aria-label="Zoom out stage"
            className="px-1.5 py-1 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onResetCamera}
            title="Reset camera framing"
            aria-label={`Reset camera framing (${zoomPct}%)`}
            className="px-1.5 py-1 text-stone-800 hover:text-forge-600 dark:text-stone-200 dark:hover:text-forge-300 cursor-pointer"
          >
            {zoomPct}%
          </button>
          <button
            type="button"
            onClick={() => onAdjustZoom(0.25)}
            title="Zoom in stage"
            aria-label="Zoom in stage"
            className="px-1.5 py-1 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>

        {/* Fit button always reachable below xl (including 390px) */}
        <button
          type="button"
          onClick={onResetCamera}
          title="Fit whole stage"
          aria-label="Fit whole stage"
          className="xl:hidden rounded-md border border-stone-200 bg-white p-1.5 text-stone-500 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        <div className="hidden md:flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleGrid}
            aria-pressed={showGrid}
            title="Toggle 32 px calibration grid"
            aria-label="Toggle 32 px calibration grid"
            className={`rounded-md border p-1.5 transition-colors cursor-pointer ${
              showGrid
                ? 'border-forge-400/70 bg-forge-500/15 text-forge-700 dark:text-forge-300'
                : 'border-stone-200 bg-white text-stone-500 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white'
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onToggleGuides}
            aria-pressed={showGuides}
            title="Toggle aim/blast/hitbox guides"
            aria-label="Toggle aim/blast/hitbox guides"
            className={`rounded-md border p-1.5 transition-colors cursor-pointer ${
              showGuides
                ? 'border-forge-400/70 bg-forge-500/15 text-forge-700 dark:text-forge-300'
                : 'border-stone-200 bg-white text-stone-500 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white'
            }`}
          >
            <Target className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onToggleWall}
            aria-pressed={showWall}
            title="Toggle right test wall"
            aria-label="Toggle right test wall"
            className={`rounded-md border p-1.5 transition-colors cursor-pointer ${
              showWall
                ? 'border-forge-400/70 bg-forge-500/15 text-forge-700 dark:text-forge-300'
                : 'border-stone-200 bg-white text-stone-500 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white'
            }`}
          >
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={onFire}
          title="Fire / replay weapon sequence (Space)"
          className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2 sm:px-2.5 py-1.5 text-xs font-bold text-stone-950 shadow-xs transition-colors hover:bg-amber-400 cursor-pointer whitespace-nowrap"
        >
          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Fire</span>
        </button>

        <button
          type="button"
          onClick={onToggleDark}
          title={isDark ? 'Switch to Sol Daylight (light theme)' : 'Switch to Sol Midnight Cosmos (dark theme)'}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          {isDark ? <Sun className="h-3.5 w-3.5 text-amber-300" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={onToggleRight}
          aria-pressed={rightOpen}
          title={rightOpen ? 'Collapse bundle sidebar' : 'Show bundle sidebar'}
          aria-label={rightOpen ? 'Collapse bundle sidebar' : 'Show bundle sidebar'}
          className="hidden lg:inline-flex rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          {rightOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Mobile Quick-Find Popover (< md) */}
      {mobileSearchOpen && (
        <div
          className="md:hidden absolute inset-x-2 top-11 z-50 overflow-hidden rounded-xl border shadow-2xl backdrop-blur-md"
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
              aria-label="Quick-Find workbench tool or setting"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIdx(0);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Jump to tool, sub-tab, or setting..."
              className="min-w-0 flex-1 bg-transparent text-xs text-stone-900 placeholder:text-stone-400 focus-visible:outline-none dark:text-stone-100"
            />
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              aria-label="Close Quick-Find"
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
                      {entry.label}
                    </div>
                    <div className="truncate text-[10px] text-stone-500 dark:text-stone-400">
                      {entry.hint}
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
