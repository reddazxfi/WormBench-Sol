import React from 'react';
import { AlertTriangle, Grid3X3, Maximize2, Minus, Plus, Shield, Target } from 'lucide-react';
import type { CameraPreset } from '../../stage/types';
import type { CarriedPreviewInfo } from '../../utils/carriedPreview';
import { t as __t, useLocale } from '../../i18n';

interface WorkbenchStageTopBarProps {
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
  carriedPreview?: CarriedPreviewInfo | null;
  onOpenCarriedNotice?: () => void;
}

const CAM_PRESETS: { id: CameraPreset; label: string; title: string }[] = [
  { id: 'stage', label: 'Stage', title: 'Full unified range overview' },
  { id: 'worm', label: 'Worm', title: 'Close-up on shooter grip, poses, muzzle & melee scan box' },
  { id: 'targets', label: 'Targets', title: 'Focus target worms, craters, blast rings & stamps' },
  { id: 'sky', label: 'Sky', title: 'Frame sky corridor for Air Strikes & Armageddon' },
  { id: 'pixel', label: '1:1', title: 'True 1:1 game pixel scale' },
];

export const WorkbenchStageTopBar: React.FC<WorkbenchStageTopBarProps> = React.memo(({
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
  carriedPreview,
  onOpenCarriedNotice,
}) => {
  useLocale();
  const zoomPct = Math.round(cameraZoom * 100);

  return (
    <div
      role="region"
      aria-label={__t("Stage viewport controls")}
      className="absolute left-2.5 top-2.5 z-20 flex max-w-[calc(100%-20px)] flex-wrap items-center gap-1 rounded-xl border px-1.5 py-1 shadow-lg"
      style={{
        backgroundColor: 'var(--wb-hud)',
        borderColor: 'var(--wb-border)',
      }}
    >
      {/* Camera presets: inline buttons on xl+, compact select below xl */}
      <div className="hidden xl:flex items-center gap-0.5 rounded-lg border border-stone-200 bg-stone-100/90 p-0.5 dark:border-stone-700/80 dark:bg-stone-950/90">
        {CAM_PRESETS.map((cam) => (
          <button
            key={cam.id}
            type="button"
            aria-pressed={cameraPreset === cam.id}
            title={__t(cam.title)}
            onClick={() => onSelectCameraPreset(cam.id)}
            className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              cameraPreset === cam.id
                ? 'bg-white text-forge-700 font-semibold shadow-xs dark:bg-stone-800 dark:text-forge-300'
                : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
            }`}
          >
            {__t(cam.label)}
          </button>
        ))}
      </div>

      <select
        aria-label={__t("Camera preset")}
        title={__t("Switch camera preset (Stage, Worm, Targets, Sky, 1:1)")}
        value={cameraPreset ?? 'custom'}
        onChange={(e) => {
          const val = e.target.value;
          if (val !== 'custom') onSelectCameraPreset(val as CameraPreset);
        }}
        className="xl:hidden rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/70 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
      >
        {CAM_PRESETS.map((cam) => (
          <option key={cam.id} value={cam.id}>
            {__t(cam.label)}
          </option>
        ))}
        {cameraPreset === null && <option value="custom">{zoomPct}%</option>}
      </select>

      <div className="hidden h-4 w-px bg-stone-200 dark:bg-stone-700/80 sm:block" aria-hidden="true" />

      {/* Zoom controls */}
      <div className="hidden sm:flex items-center rounded-lg border border-stone-200 bg-stone-50/90 font-mono text-[10px] tabular-nums dark:border-stone-700/80 dark:bg-stone-950/90">
        <button
          type="button"
          onClick={() => onAdjustZoom(-0.25)}
          title={__t("Zoom out stage")}
          aria-label={__t("Zoom out stage")}
          className="px-1.5 py-0.5 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
        >
          <Minus className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onResetCamera}
          title={__t("Reset camera framing")}
          aria-label={__t("Reset camera framing ({pct}%)", { pct: zoomPct })}
          className="px-1.5 py-0.5 text-stone-800 hover:text-forge-600 dark:text-stone-200 dark:hover:text-forge-300 cursor-pointer"
        >
          {zoomPct}%
        </button>
        <button
          type="button"
          onClick={() => onAdjustZoom(0.25)}
          title={__t("Zoom in stage")}
          aria-label={__t("Zoom in stage")}
          className="px-1.5 py-0.5 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
        >
          <Plus className="h-3 w-3" />
        </button>
      </div>

      {/* Fit whole stage (< sm) */}
      <button
        type="button"
        onClick={onResetCamera}
        title={__t("Fit whole stage")}
        aria-label={__t("Fit whole stage")}
        className="sm:hidden rounded-md border border-stone-200 bg-white p-1 text-stone-500 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
      >
        <Maximize2 className="h-3 w-3" aria-hidden="true" />
      </button>

      <div className="h-4 w-px bg-stone-200 dark:bg-stone-700/80" aria-hidden="true" />

      {/* Overlays: Grid, Trace/Guides, Wall */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={onToggleGrid}
          aria-pressed={showGrid}
          title={__t("Toggle 32 px calibration grid")}
          aria-label={__t("Toggle 32 px calibration grid")}
          className={`rounded-md border p-1 transition-colors cursor-pointer ${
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
          title={__t("Toggle aim/blast/hitbox guides")}
          aria-label={__t("Toggle aim/blast/hitbox guides")}
          className={`rounded-md border p-1 transition-colors cursor-pointer ${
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
          title={__t("Toggle right test wall")}
          aria-label={__t("Toggle right test wall")}
          className={`rounded-md border p-1 transition-colors cursor-pointer ${
            showWall
              ? 'border-forge-400/70 bg-forge-500/15 text-forge-700 dark:text-forge-300'
              : 'border-stone-200 bg-white text-stone-500 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400 dark:hover:text-white'
          }`}
        >
          <Shield className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {carriedPreview && (
        <>
          <div className="h-4 w-px bg-stone-200 dark:bg-stone-700/80" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onOpenCarriedNotice?.()}
            title={__t('Carried Lua graphics or logic may not be modified by editor controls. Click for details.')}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-400/80 bg-amber-50/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 transition-colors hover:border-amber-500 hover:bg-amber-100 dark:border-amber-500/50 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-900/60 cursor-pointer whitespace-nowrap"
          >
            {carriedPreview.primary ? (
              <img
                src={carriedPreview.primary.previewUrl}
                alt=""
                width={14}
                height={14}
                className="h-3.5 w-3.5 shrink-0 rounded-sm bg-stone-900/80 object-contain object-top"
                style={{ imageRendering: 'pixelated' }}
              />
            ) : (
              <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            )}
            <span>{__t('Carried')}</span>
          </button>
        </>
      )}
    </div>
  );
});
WorkbenchStageTopBar.displayName = 'WorkbenchStageTopBar';
