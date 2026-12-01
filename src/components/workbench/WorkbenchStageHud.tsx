import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Layers,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  StepForward,
} from 'lucide-react';
import type { PosePreviewMode, StageStatus, StageStatusBus, StageTheme } from '../../stage/types';
import type { FlightRoleMode } from '../../stage/sim/projectileSim';

interface WorkbenchStageHudProps {
  playing: boolean;
  onTogglePlay: () => void;
  onStepFrame: () => void;
  autoLoop: boolean;
  onToggleLoop: () => void;
  onReplay: () => void;
  statusBus: StageStatusBus;
  onScrubFrame: (frame: number) => void;
  posePreview: PosePreviewMode;
  onChangePose: (pose: PosePreviewMode) => void;
  showRolePicker?: boolean;
  previewRole?: FlightRoleMode;
  onChangePreviewRole?: (role: FlightRoleMode) => void;
  aimDeg: number;
  onChangeAim: (deg: number) => void;
  facing: 1 | -1;
  onToggleFacing: () => void;
  activeTheme: StageTheme;
  themes: StageTheme[];
  onSelectTheme: (id: string) => void;
  onOpenThemeModal: () => void;
  openWindowCount: number;
  onCascadeWindows: () => void;
  onHideAllWindows: () => void;
  compactDocked?: boolean;
  cameraZoom?: number;
  onAdjustZoom?: (delta: number) => void;
}

const StageScrubber: React.FC<{
  statusBus: StageStatusBus;
  onScrubFrame: (frame: number) => void;
  compact?: boolean;
}> = ({ statusBus, onScrubFrame, compact = false }) => {
  const [status, setStatus] = useState<StageStatus>(() => statusBus.get());

  useEffect(() => {
    setStatus(statusBus.get());
    return statusBus.subscribe(setStatus);
  }, [statusBus]);

  return (
    <div className={compact ? 'flex shrink-0 items-center gap-1.5 pl-1' : 'hidden md:flex items-center gap-1.5 pl-1'}>
      <input
        type="range"
        aria-label="Scrub 50 Hz frame"
        min={0}
        max={Math.max(1, status.total - 1)}
        value={Math.min(status.total - 1, status.frame)}
        onChange={(e) => onScrubFrame(Number(e.target.value))}
        className={`${compact ? 'w-16' : 'w-20'} cursor-pointer`}
      />
      <span className="font-mono text-[10px] text-stone-500 tabular-nums dark:text-stone-400 whitespace-nowrap">
        F {status.frame}/{status.total}
      </span>
    </div>
  );
};

export const WorkbenchStageHud: React.FC<WorkbenchStageHudProps> = ({
  playing,
  onTogglePlay,
  onStepFrame,
  autoLoop,
  onToggleLoop,
  onReplay,
  statusBus,
  onScrubFrame,
  posePreview,
  onChangePose,
  showRolePicker = false,
  previewRole = 'auto',
  onChangePreviewRole,
  aimDeg,
  onChangeAim,
  facing,
  onToggleFacing,
  activeTheme,
  themes,
  onSelectTheme,
  onOpenThemeModal,
  openWindowCount,
  onCascadeWindows,
  onHideAllWindows,
  compactDocked = false,
  cameraZoom,
  onAdjustZoom,
}) => {
  const selectCls =
    'rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/70 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer';

  if (compactDocked) {
    return (
      <div
        role="region"
        aria-label="Stage playback controls"
        className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-t px-2 py-1"
        style={{
          backgroundColor: 'var(--wb-chrome)',
          borderColor: 'var(--wb-border)',
        }}
      >
        <button
          type="button"
          onClick={onTogglePlay}
          aria-pressed={playing}
          aria-label={playing ? 'Pause 50 Hz preview' : 'Play 50 Hz preview'}
          title="Play / Pause 50 Hz preview (P)"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-stone-200 bg-white px-1.5 py-1 text-[10px] font-semibold text-stone-800 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 cursor-pointer whitespace-nowrap"
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          <span>{playing ? 'Pause' : 'Play'}</span>
        </button>

        <button
          type="button"
          onClick={onStepFrame}
          title="Advance 1 tick (20 ms)"
          aria-label="Step forward 1 tick"
          className="shrink-0 rounded-md border border-stone-200 bg-white p-1 text-stone-600 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer"
        >
          <StepForward className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={onToggleLoop}
          aria-pressed={autoLoop}
          aria-label="Toggle continuous loop"
          title="Toggle continuous loop vs single shot"
          className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-medium cursor-pointer whitespace-nowrap ${
            autoLoop
              ? 'border-forge-400/60 bg-forge-500/15 text-forge-700 dark:text-forge-300'
              : 'border-stone-200 bg-white text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400'
          }`}
        >
          <Repeat className="h-3 w-3" />
          <span>{autoLoop ? 'Loop' : '1x'}</span>
        </button>

        <button
          type="button"
          onClick={onReplay}
          aria-label="Replay shot"
          title="Replay shot (Space)"
          className="shrink-0 rounded-md border border-stone-200 bg-white p-1 text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" />
        </button>

        <StageScrubber statusBus={statusBus} onScrubFrame={onScrubFrame} compact />

        {showRolePicker && onChangePreviewRole && (
          <select
            aria-label="Preview flight role"
            value={previewRole}
            onChange={(e) => onChangePreviewRole(e.target.value as FlightRoleMode)}
            className={`${selectCls} shrink-0 text-forge-700 dark:text-forge-300`}
          >
            <option value="auto">Role: Auto</option>
            <option value="primary">1 Main</option>
            <option value="homing">2 Home</option>
            <option value="clusters">3 Bits</option>
            <option value="homing_bit">4 HomeBit</option>
            <option value="roam">5 Sheep</option>
            <option value="dig">6 Dig</option>
          </select>
        )}

        <div className="flex shrink-0 items-center gap-1">
          <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400">Aim</span>
          <input
            type="range"
            aria-label="Shooter aim angle"
            min={-60}
            max={72}
            step={1}
            value={aimDeg}
            onChange={(e) => onChangeAim(Number(e.target.value))}
            className="w-16 cursor-pointer"
          />
          <span className="w-7 font-mono text-[10px] font-bold text-amber-600 tabular-nums dark:text-amber-300">
            {aimDeg > 0 ? `+${aimDeg}°` : `${aimDeg}°`}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleFacing}
          aria-pressed={facing === -1}
          aria-label={`Flip shooter facing (currently ${facing === 1 ? 'Right' : 'Left'})`}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeftRight className="h-3 w-3" />
          <span>{facing === 1 ? 'R' : 'L'}</span>
        </button>

        {onAdjustZoom && cameraZoom !== undefined && (
          <div className="sm:hidden flex shrink-0 items-center rounded-md border border-stone-200 bg-white font-mono text-[10px] dark:border-stone-700 dark:bg-stone-900">
            <button
              type="button"
              onClick={() => onAdjustZoom(-0.25)}
              aria-label="Zoom out stage"
              className="px-1 py-0.5 text-stone-600 dark:text-stone-300 cursor-pointer"
            >
              <Minus className="h-2.5 w-2.5" />
            </button>
            <span className="px-1 tabular-nums">{Math.round(cameraZoom * 100)}%</span>
            <button
              type="button"
              onClick={() => onAdjustZoom(0.25)}
              aria-label="Zoom in stage"
              className="px-1 py-0.5 text-stone-600 dark:text-stone-300 cursor-pointer"
            >
              <Plus className="h-2.5 w-2.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenThemeModal}
          aria-label="Stage backdrop themes"
          title="Hot-swap WA level.dir, PNG map, or local weapon icons"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-sky-400/50 bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-300 cursor-pointer whitespace-nowrap"
        >
          <Layers className="h-3 w-3" />
          <span>{activeTheme.name}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Stage playback controls"
      className="absolute bottom-2.5 left-2.5 right-2.5 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 shadow-xl backdrop-blur-md"
      style={{
        backgroundColor: 'var(--wb-hud)',
        borderColor: 'var(--wb-border)',
      }}
    >
      {/* Playback + 50 Hz Scrubber */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-pressed={playing}
          title="Play / Pause 50 Hz preview (P)"
          className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-800 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          <span>{playing ? 'Pause' : 'Play'}</span>
        </button>

        <button
          type="button"
          onClick={onStepFrame}
          title="Advance 1 tick (20 ms)"
          aria-label="Step forward 1 tick"
          className="rounded-md border border-stone-200 bg-white p-1 text-stone-600 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-white cursor-pointer"
        >
          <StepForward className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleLoop}
          aria-pressed={autoLoop}
          title="Toggle continuous loop vs single shot"
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
            autoLoop
              ? 'border-forge-400/60 bg-forge-500/15 text-forge-700 dark:text-forge-300'
              : 'border-stone-200 bg-white text-stone-600 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white'
          }`}
        >
          <Repeat className="h-3 w-3" />
          <span>{autoLoop ? 'Loop' : '1x'}</span>
        </button>

        <button
          type="button"
          onClick={onReplay}
          aria-label="Replay shot"
          title="Replay shot (Space)"
          className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="h-3 w-3" />
          <span className="hidden sm:inline">Replay</span>
        </button>

        <StageScrubber statusBus={statusBus} onScrubFrame={onScrubFrame} />
      </div>

      {/* Pose Lock + Aim + Facing + Level Theme Picker + Window Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-0.5 rounded-md border border-stone-200 bg-stone-100/90 p-0.5 dark:border-stone-700 dark:bg-stone-950/90">
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'aim', label: 'Aim' },
              { id: 'buffer', label: 'Buf' },
              { id: 'firing', label: 'Fire' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={posePreview === p.id}
              onClick={() => onChangePose(p.id)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                posePreview === p.id
                  ? 'bg-white text-forge-700 shadow-xs dark:bg-stone-800 dark:text-forge-300'
                  : 'text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Flight Role Preview Selector */}
        {showRolePicker && onChangePreviewRole && (
          <div
            className="flex items-center gap-1 rounded-md border border-stone-200 bg-stone-100/90 px-1.5 py-0.5 dark:border-stone-700 dark:bg-stone-950/90"
            title="Preview flight sprite builder role on the unified stage"
          >
            <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400">Role</span>
            <select
              aria-label="Preview flight role"
              value={previewRole}
              onChange={(e) => onChangePreviewRole(e.target.value as FlightRoleMode)}
              className="rounded bg-transparent text-[10px] font-semibold text-forge-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/70 dark:text-forge-300 cursor-pointer"
            >
              <option value="auto">Auto</option>
              <option value="primary">1 Main</option>
              <option value="homing">2 Home</option>
              <option value="clusters">3 Bits</option>
              <option value="homing_bit">4 HomeBit</option>
              <option value="roam">5 Sheep</option>
              <option value="dig">6 Dig</option>
            </select>
          </div>
        )}

        <div className="flex items-center gap-1">
          <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400">Aim</span>
          <input
            type="range"
            aria-label="Shooter aim angle"
            min={-60}
            max={72}
            step={1}
            value={aimDeg}
            onChange={(e) => onChangeAim(Number(e.target.value))}
            className="w-20 cursor-pointer"
          />
          <span className="w-8 font-mono text-[10px] font-bold text-amber-600 tabular-nums dark:text-amber-300">
            {aimDeg > 0 ? `+${aimDeg}°` : `${aimDeg}°`}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleFacing}
          aria-pressed={facing === -1}
          title="Flip shooter worm facing left or right"
          className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer"
        >
          <ArrowLeftRight className="h-3 w-3" />
          <span>{facing === 1 ? 'Right' : 'Left'}</span>
        </button>

        {/* Hot-Swap Level Backdrop Switcher */}
        <div className="flex items-center gap-1 border-l border-stone-200 pl-2 dark:border-stone-700/80">
          <select
            aria-label="Stage level backdrop"
            value={activeTheme.id}
            onChange={(e) => onSelectTheme(e.target.value)}
            className={`max-w-32 truncate ${selectCls}`}
          >
            {themes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onOpenThemeModal}
            title="Hot-swap WA level.dir, PNG map, or local weapon icons"
            className="inline-flex items-center gap-1 rounded-md border border-sky-400/50 bg-sky-500/12 px-2 py-0.5 text-[10px] font-semibold text-sky-800 hover:bg-sky-500/22 dark:text-sky-300 cursor-pointer whitespace-nowrap"
          >
            <Layers className="h-3 w-3" />
            <span>Map / Theme</span>
          </button>
        </div>

        {openWindowCount > 0 && (
          <div className="hidden sm:flex items-center gap-1 border-l border-stone-200 pl-2 dark:border-stone-700/80">
            <button
              type="button"
              onClick={onCascadeWindows}
              title="Arrange floating windows"
              className="rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer"
            >
              Cascade
            </button>
            <button
              type="button"
              onClick={onHideAllWindows}
              title="Close all open windows"
              className="rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-stone-500 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
            >
              Hide ({openWindowCount})
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
