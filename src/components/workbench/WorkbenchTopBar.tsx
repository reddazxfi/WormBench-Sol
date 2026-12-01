import React, { useMemo, useRef, useState } from 'react';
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
import type { WorkbenchPanelDef, WorkbenchWindowId } from './workbenchPanels';

interface WorkbenchTopBarProps {
  project: WeaponProject;
  waIconMap?: Record<string, string>;
  panels: WorkbenchPanelDef[];
  openWindowIds: WorkbenchWindowId[];
  onOpenWindow: (id: WorkbenchWindowId) => void;
  cameraPreset: CameraPreset;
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
}

const CAM_PRESETS: { id: CameraPreset; label: string; title: string }[] = [
  { id: 'stage', label: 'Stage', title: 'Full unified range overview' },
  { id: 'worm', label: 'Worm', title: 'Close-up on shooter grip, poses, muzzle & melee scan box' },
  { id: 'targets', label: 'Targets', title: 'Focus target worms, craters, blast rings & stamps' },
  { id: 'sky', label: 'Sky', title: 'Frame sky corridor for Air Strikes & Armageddon' },
  { id: 'pixel', label: '1:1', title: 'True 1:1 game pixel scale' },
];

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
}) => {
  const localInputRef = useRef<HTMLInputElement>(null);
  const inputRef = searchInputRef ?? localInputRef;
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return panels;
    return panels.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.hint.toLowerCase().includes(q) ||
        p.keywords.some((k) => k.includes(q)),
    );
  }, [panels, query]);

  const kindLabel = weaponKindLabel(project);
  const slotLabel = (project.slot || project.based_on || 'grenade').replace(/^stock\./, '');

  return (
    <header
      className="z-40 flex h-10 shrink-0 items-center justify-between gap-1.5 border-b px-2 backdrop-blur-md"
      style={{
        backgroundColor: 'var(--wb-chrome)',
        borderColor: 'var(--wb-border)',
      }}
    >
      {/* Left: Brand + Active Weapon Pill + Quick-Find */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onToggleLeft}
          title={leftOpen ? 'Collapse tool rail' : 'Show tool rail'}
          aria-label={leftOpen ? 'Collapse tool rail' : 'Show tool rail'}
          className="hidden lg:inline-flex rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          {leftOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}
        </button>

        <div className="flex shrink-0 items-center gap-2 pr-1">
          <img
            src={assetUrl('assets/wormbench-sol-icon.png')}
            alt="WormBench Sol"
            width={28}
            height={28}
            className="h-7 w-7 rounded-md shadow-xs"
            style={{ imageRendering: 'pixelated' }}
          />
          <span className="hidden font-heading text-sm font-bold tracking-tight text-stone-900 dark:text-stone-100 sm:inline">
            WormBench Sol
          </span>
        </div>

        <div className="h-5 w-px bg-stone-200 dark:bg-stone-700/80 hidden sm:block" aria-hidden="true" />

        <button
          type="button"
          onClick={() => onOpenWindow('loadout')}
          title="Open Weapon Loadout window"
          className="flex min-w-0 items-center gap-2 rounded-lg border border-stone-200/90 bg-stone-50/80 px-2 py-1 text-left transition-colors hover:border-forge-400 dark:border-stone-700/80 dark:bg-stone-950/70 dark:hover:border-forge-500 cursor-pointer"
        >
          <WeaponIconThumb project={project} size="xs" waIconMap={waIconMap} />
          <span className="max-w-36 truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
            {project.name || project.id}
          </span>
          <span className="hidden font-mono text-[10px] text-stone-500 dark:text-stone-400 md:inline">
            {kindLabel} · {slotLabel}
          </span>
        </button>

        {/* Quick-Find (Ctrl+K) */}
        <div className="relative hidden md:block">
          <div className="flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50/90 px-2 py-1 focus-within:border-forge-500 dark:border-stone-700/80 dark:bg-stone-950/85 dark:focus-within:border-forge-400">
            <Search className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setSearchOpen(false), 160)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && results.length > 0) {
                  onOpenWindow(results[0].id);
                  setQuery('');
                  setSearchOpen(false);
                } else if (e.key === 'Escape') {
                  setSearchOpen(false);
                  inputRef.current?.blur();
                }
              }}
              placeholder="Quick-Find knob or tool (Ctrl+K)"
              className="w-44 xl:w-56 bg-transparent text-[11px] text-stone-900 placeholder:text-stone-400 focus:outline-hidden dark:text-stone-100 dark:placeholder:text-stone-500"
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
              className="absolute left-0 top-full z-50 mt-1.5 w-80 overflow-hidden rounded-xl border shadow-2xl backdrop-blur-md"
              style={{
                backgroundColor: 'var(--wb-panel)',
                borderColor: 'var(--wb-border)',
              }}
            >
              <div className="border-b px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400" style={{ borderColor: 'var(--wb-border)' }}>
                Workbench Windows ({results.length})
              </div>
              <div className="max-h-64 overflow-y-auto p-1">
                {results.length === 0 ? (
                  <div className="px-2.5 py-3 text-xs text-stone-500 dark:text-stone-400">
                    No matching window or setting.
                  </div>
                ) : (
                  results.map((p) => {
                    const Icon = p.icon;
                    const isOpen = openWindowIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onOpenWindow(p.id);
                          setQuery('');
                          setSearchOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-forge-500/10 cursor-pointer"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-forge-600 dark:text-forge-400" aria-hidden="true" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                              {p.label}
                            </div>
                            <div className="truncate text-[10px] text-stone-500 dark:text-stone-400">
                              {p.hint}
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
      </div>

      {/* Right: Camera Presets + Zoom + Overlays + Fire + Theme + Bundle Toggle */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="hidden xl:flex items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-100/90 p-0.5 dark:border-stone-700/80 dark:bg-stone-950/90">
          {CAM_PRESETS.map((cam) => (
            <button
              key={cam.id}
              type="button"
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
            className="px-1.5 py-1 text-stone-800 hover:text-forge-600 dark:text-stone-200 dark:hover:text-forge-300 cursor-pointer"
          >
            {Math.round(cameraZoom * 100)}%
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

        <div className="hidden md:flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleGrid}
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
          <button
            type="button"
            onClick={onResetCamera}
            title="Fit whole stage"
            aria-label="Fit whole stage"
            className="xl:hidden rounded-md border border-stone-200 bg-white p-1.5 text-stone-500 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={onFire}
          title="Fire / replay weapon sequence (Space)"
          className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-stone-950 shadow-xs transition-colors hover:bg-amber-400 cursor-pointer whitespace-nowrap"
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
          title={rightOpen ? 'Collapse bundle sidebar' : 'Show bundle sidebar'}
          aria-label={rightOpen ? 'Collapse bundle sidebar' : 'Show bundle sidebar'}
          className="hidden lg:inline-flex rounded-md border border-stone-200 bg-white p-1.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 cursor-pointer"
        >
          {rightOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
        </button>
      </div>
    </header>
  );
};
