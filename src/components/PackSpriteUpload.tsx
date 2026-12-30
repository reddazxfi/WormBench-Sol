import React, { useRef, useState } from 'react';
import { HelpCircle, Image as ImageIcon, Loader2, RotateCw, Trash2, Upload } from 'lucide-react';
import { PackArtAsset, PackArtSlot, WeaponProject } from '../types/weapon';
import { packArtPath } from '../utils/luaGenerator';
import { buildRotationSheet } from '../utils/rotateSheet';
import { imagePixelSize } from '../utils/imagePixelSize';
import { resolveEngineSpriteStrip } from '../utils/sheetFrames';
import { NumberInput } from './NumberInput';
import { SheetFrameWarning } from './SheetFrameWarning';
import { SpritePickButton } from './SpritePickButton';
import { t as __t, count , Rich } from '../i18n';

interface PackSpriteUploadProps {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
  slot: PackArtSlot;
  /** Human-readable card title. */
  label: string;
  /** The record field this sheet ends up in, shown in hover tooltip. */
  code?: string;
  hint: string;
  /** Extra record edits applied when art is uploaded (e.g. turn the trail on). */
  onUpload?: () => void;
  /**
   * Offer "rotate the single frame into a direction sheet". Only for slots WA
   * draws itself as a native missile body: the sprite builder has its own
   * ANIM_TYPE and does not need baked frames.
   */
  rotate?: {
    /** Record edits that pair with a rotation sheet (the native anim type). */
    onRotate: (frames: number) => void;
  };
  /** Shown when another feature makes this slot's art redundant. */
  warning?: string;
}

const DEFAULT_ASSET: PackArtAsset = { frames: 1, fps: 15, play: 'loop' };

/**
 * Upload for the record sprite fields the engine also accepts a pack image in
 * (`sprite`, `missile.trail.sprite`, `clusters.bit.trail.sprite`,
 * `cluster.sprite`, `cluster.homing_sprite`). The PNG/GIF is written into the
 * exported bundle at `sprites/<mod folder>/...`; see `packArtPath` in
 * `luaGenerator.ts`.
 */
export const PackSpriteUpload: React.FC<PackSpriteUploadProps> = ({
  project,
  onChange,
  slot,
  label,
  code,
  hint,
  onUpload,
  rotate,
  warning,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const asset = project.packArt?.[slot];
  const isGif = !!asset?.fileName?.toLowerCase().endsWith('.gif');
  const path = packArtPath(project, slot);
  const headerTooltip = [hint, code ? `Field: ${code}` : undefined].filter(Boolean).join('\n') || undefined;
  const frameId = `pack-art-${slot}-frames`;
  const fpsId = `pack-art-${slot}-fps`;
  const rotateId = `pack-art-${slot}-rotate`;
  const [rotateFrames, setRotateFrames] = useState(asset?.rotationFrames || 32);
  const [rotating, setRotating] = useState(false);
  const [rotateError, setRotateError] = useState<string | null>(null);

  const activeFileRef = useRef<File | undefined>(asset?.file);
  activeFileRef.current = asset?.file;
  const packArtRef = useRef(project.packArt);
  packArtRef.current = project.packArt;

  const updateAsset = (patch: Partial<PackArtAsset>) => {
    const currentPackArt = packArtRef.current || {};
    const next = { ...(currentPackArt[slot] || asset || DEFAULT_ASSET), ...patch };
    const updatedPackArt = { ...currentPackArt, [slot]: next };
    packArtRef.current = updatedPackArt;
    onChange({ packArt: updatedPackArt });
  };

  const applyFile = (file: File, framesHint?: number) => {
    if (asset?.previewUrl) URL.revokeObjectURL(asset.previewUrl);
    const previewUrl = URL.createObjectURL(file);
    const isGifFile = /\.gif$/i.test(file.name);
    const initialAsset: PackArtAsset = {
      ...(asset || DEFAULT_ASSET),
      file,
      fileName: file.name,
      previewUrl,
      // Kept for the rotation sheet, which is built from the single frame.
      sourceFile: file,
      sourceName: file.name,
      rotationFrames: undefined,
      frames: framesHint && framesHint > 0 ? framesHint : 1,
    };
    activeFileRef.current = file;
    const updatedPackArt = { ...(packArtRef.current || {}), [slot]: initialAsset };
    packArtRef.current = updatedPackArt;
    // A GIF carries its own frame timing, so it cannot be sliced by `frames`.
    onChange({ packArt: updatedPackArt });
    setRotateError(null);
    onUpload?.();

    if (!framesHint && !isGifFile) {
      void imagePixelSize(previewUrl)
        .then(({ width, height }) => {
          if (activeFileRef.current !== file) return;
          const inferred = resolveEngineSpriteStrip(width, height, { columns: 1 });
          if (inferred.orientation === 'vertical' && inferred.frames > 1) {
            const latestPackArt = packArtRef.current || {};
            const latestAsset = latestPackArt[slot] || initialAsset;
            const nextPackArt = {
              ...latestPackArt,
              [slot]: { ...latestAsset, frames: inferred.frames },
            };
            packArtRef.current = nextPackArt;
            onChange({ packArt: nextPackArt });
          }
        })
        .catch(() => {});
    }
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    applyFile(file);
  };

  const makeRotationSheet = async () => {
    const source = asset?.sourceFile || asset?.file;
    if (!source || !rotate) return;
    const startedWith = activeFileRef.current;
    const previousUrl = asset?.previewUrl;
    setRotating(true);
    setRotateError(null);
    try {
      const sheet = await buildRotationSheet(source, rotateFrames);
      if (activeFileRef.current !== startedWith) {
        URL.revokeObjectURL(sheet.previewUrl);
        return;
      }
      if (previousUrl) URL.revokeObjectURL(previousUrl);
      activeFileRef.current = sheet.file;
      updateAsset({
        file: sheet.file,
        fileName: sheet.file.name,
        previewUrl: sheet.previewUrl,
        frames: sheet.frames,
        rotationFrames: sheet.frames,
      });
      // `animation = 2` on the record: the frame follows the flight direction.
      rotate.onRotate(sheet.frames);
    } catch (err: any) {
      setRotateError(err?.message || String(err));
    } finally {
      setRotating(false);
    }
  };

  const restoreOriginal = () => {
    const source = asset?.sourceFile;
    if (!source) return;
    if (asset?.previewUrl) URL.revokeObjectURL(asset.previewUrl);
    activeFileRef.current = source;
    updateAsset({
      file: source,
      fileName: asset?.sourceName || source.name,
      previewUrl: URL.createObjectURL(source),
      frames: 1,
      rotationFrames: undefined,
    });
    setRotateError(null);
  };

  const removeArt = () => {
    if (asset?.previewUrl) URL.revokeObjectURL(asset.previewUrl);
    activeFileRef.current = undefined;
    const next = { ...(packArtRef.current || {}) };
    delete next[slot];
    packArtRef.current = next;
    onChange({ packArt: next });
    setRotateError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="p-2.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="text-xs font-semibold text-stone-800 dark:text-stone-200 truncate" title={headerTooltip}>
            {label}
          </div>
          {headerTooltip && (
            <span
              className="-m-1.5 p-1.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-help shrink-0 transition-colors"
              title={headerTooltip}
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </span>
          )}
        </div>
        {asset && (
          <button
            type="button"
            onClick={removeArt}
            className="flex items-center gap-1 text-[11px] text-rose-500 hover:text-rose-600 font-medium shrink-0"
            title={__t("Remove this pack image and go back to the stock sprite")}
          >
            <Trash2 className="w-3 h-3" />
            <span>{__t("Use stock")}</span>
          </button>
        )}
      </div>

      {warning && (
        <p className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-md px-2 py-1.5">
          {warning}
        </p>
      )}

      {/* A declared `frames` count is sliced as `height / frames`; a leftover
          row makes the engine drop the whole image. */}
      {asset?.previewUrl && !isGif && (
        <SheetFrameWarning preview={asset.previewUrl} frames={asset.frames} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="w-10 h-10 rounded border border-stone-300 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 flex items-center justify-center overflow-hidden shrink-0">
          {asset?.previewUrl ? (
            <img
              src={asset.previewUrl}
              alt=""
              className={`w-8 h-8 image-rendering-pixelated ${
                asset.frames > 1 ? 'object-cover object-top' : 'object-contain'
              }`}
            />
          ) : (
            <ImageIcon className="w-4 h-4 text-stone-400" aria-hidden="true" />
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/gif"
          onChange={handleUpload}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="px-2.5 py-1.5 text-xs font-medium bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 border border-stone-300 dark:border-stone-700 rounded-md transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 text-forge-600 dark:text-forge-400" />
          <span>{asset ? __t('Change PNG') : __t('Upload PNG')}</span>
        </button>
        <SpritePickButton
          accept="image"
          label={__t("Pick {label}", { label })}
          onPick={(file, framesHint) => applyFile(file, framesHint)}
        />

        <div className="basis-full text-[11px] leading-snug text-stone-500 dark:text-stone-400 min-w-0 truncate">
          {asset?.fileName && path ? (
            <span title={`${path}${asset.file ? ` (${(asset.file.size / 1024).toFixed(1)} KB)` : ''}`}>
              <span className="font-mono text-forge-600 dark:text-forge-400 font-medium">
                {path}
              </span>
              {asset.file && (
                <span className="text-stone-400"> <Rich text=" ({size} KB)" vars={{ size: (asset.file.size / 1024).toFixed(1) }} /></span>
              )}
            </span>
          ) : (
            <span>{__t("Upload a PNG or GIF to replace stock art.")}</span>
          )}
        </div>
      </div>

      {asset && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label
                htmlFor={frameId}
                className="text-[11px] font-medium text-stone-700 dark:text-stone-300 cursor-pointer"
                title={
                  isGif
                    ? __t('GIF files use their built-in frame timing.')
                    : __t('Number of vertical frames in the PNG sheet (1 = still image).')
                }
              >{__t("Frames")}</label>
              <span
                className="-m-1.5 p-1.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-help shrink-0"
                title={
                  isGif
                    ? __t('GIF files use their built-in frame timing.')
                    : __t('Number of vertical frames in the PNG sheet (1 = still image).')
                }
              >
                <HelpCircle className="w-3 h-3" />
              </span>
            </div>
            <NumberInput
              id={frameId}
              min={1}
              max={256}
              value={asset.frames}
              disabled={isGif}
              onChange={(e) => updateAsset({ frames: Math.max(1, Number(e.target.value) || 1) })}
              className="w-full text-xs font-mono px-2 py-1 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-white disabled:opacity-50"
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label
                htmlFor={fpsId}
                className="text-[11px] font-medium text-stone-700 dark:text-stone-300 cursor-pointer"
                title={__t("Playback rate written to mod.toml.")}
              >{"FPS"}</label>
              <span
                className="-m-1.5 p-1.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-help shrink-0"
                title={__t("Playback rate written to mod.toml.")}
              >
                <HelpCircle className="w-3 h-3" />
              </span>
            </div>
            <NumberInput
              id={fpsId}
              min={1}
              max={50}
              value={asset.fps}
              onChange={(e) =>
                updateAsset({ fps: Math.min(50, Math.max(1, Number(e.target.value) || 15)) })
              }
              className="w-full text-xs font-mono px-2 py-1 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-white"
            />
          </div>
        </div>
      )}

      {rotate && asset && !isGif && (
        <div className="pt-2 border-t border-stone-200 dark:border-stone-700/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <label
                htmlFor={rotateId}
                className="text-[11px] font-medium text-stone-700 dark:text-stone-300 cursor-pointer"
                title={__t('Bakes a 360° directional strip of {count} (frame 0 pointing up, rotating clockwise) and sets animation mode to follow flight direction.', { count: count(rotateFrames, 'frame') })}
              >{__t("Rotation sheet")}</label>
              <span
                className="-m-1.5 p-1.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-help shrink-0"
                title={__t('Bakes a 360° directional strip of {count} (frame 0 pointing up, rotating clockwise) and sets animation mode to follow flight direction.', { count: count(rotateFrames, 'frame') })}
              >
                <HelpCircle className="w-3 h-3" />
              </span>
            </div>
            <select
              id={rotateId}
              value={rotateFrames}
              onChange={(e) => setRotateFrames(Number(e.target.value))}
              className="text-[11px] px-2 py-1 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-white"
            >
              <option value={16}>{__t("16 frames")}</option>
              <option value={32}>{__t("32 frames")}</option>
              <option value={64}>{__t("64 frames")}</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={makeRotationSheet}
              disabled={rotating}
              title={__t("Bake {count} directional frames from this image", { count: rotateFrames })}
              className="px-3 py-1 text-xs font-medium bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 border border-stone-300 dark:border-stone-700 rounded-md transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {rotating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCw className="w-3.5 h-3.5 text-forge-600 dark:text-forge-400" />
              )}
              <span>{asset.rotationFrames ? __t('Rebuild sheet') : __t('Rotate into sheet')}</span>
            </button>
            {asset.rotationFrames && (
              <button
                type="button"
                onClick={restoreOriginal}
                className="text-[11px] text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 font-medium underline"
              >{__t("Use original frame")}</button>
            )}
          </div>

          {rotateError && <p className="text-[10px] text-rose-500">{rotateError}</p>}
        </div>
      )}
    </div>
  );
};
