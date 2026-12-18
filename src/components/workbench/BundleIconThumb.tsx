import React, { useRef } from 'react';
import { Image as ImageIcon, Trash2 } from 'lucide-react';
import type { PackProject } from '../../types/weapon';
import { SpritePickButton } from '../SpritePickButton';
import { resolvePreviewWeaponIcon } from './WeaponIconThumb';
import { t as __t } from '../../i18n';

export interface BundleIconThumbProps {
  pack: PackProject;
  waIconMap?: Record<string, string>;
  onUploadIcon: (file: File, preview: string) => void;
  onClearIcon: () => void;
  compact?: boolean;
}

/**
 * Displays the bundle's `mod_icon` (or the first weapon's icon fallback, or initials)
 * with inline Upload PNG, PXL library picker, and Clear controls.
 */
export const BundleIconThumb: React.FC<BundleIconThumbProps> = ({
  pack,
  waIconMap,
  onUploadIcon,
  onClearIcon,
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const fallbackWeapon = pack.weapons.find((w) => w.customIconPreview) ?? pack.weapons[0];
  const fallbackPreview = fallbackWeapon
    ? resolvePreviewWeaponIcon(fallbackWeapon, waIconMap)
    : undefined;
  const preview = pack.iconPreview ?? fallbackPreview;
  const sourceLabel = pack.iconFile
    ? __t('Custom bundle icon')
    : fallbackWeapon?.customIconPreview
      ? __t('Using {name} icon', { name: fallbackWeapon.name || __t('weapon') })
      : __t('Initials shown in Mod Loader');

  const applyFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUploadIcon(file, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="flex items-center gap-2.5">
      <div
        className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-300 bg-stone-100 dark:border-stone-700 dark:bg-stone-950"
        title={__t("Bundle icon (mod_icon): {source}", { source: sourceLabel })}
      >
        {preview ? (
          <img
            src={preview}
            alt={__t("Bundle icon")}
            className="h-8 w-8 object-contain"
            style={{ imageRendering: 'pixelated' }}
          />
        ) : (
          <span className="font-mono text-[10px] font-bold uppercase text-stone-500 dark:text-stone-400">
            {(pack.name || pack.id || 'wf').slice(0, 4)}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1 flex-wrap">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,.png"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) applyFile(f);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-[10px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
            title={__t("Upload PNG for sprites/<bundle>/icon.png (mod_icon)")}
          >
            <ImageIcon className="h-3 w-3 text-stone-500 dark:text-stone-400" aria-hidden="true" />
            <span>{pack.iconFile ? __t('Replace') : __t('Icon PNG')}</span>
          </button>
          <SpritePickButton
            accept="image"
            label={compact ? __t('PXL') : __t('Pick Icon')}
            onPick={(file) => applyFile(file)}
          />
          {pack.iconFile && (
            <button
              type="button"
              onClick={onClearIcon}
              className="rounded-md p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-rose-600 dark:hover:bg-stone-800 dark:hover:text-rose-400 cursor-pointer"
              title={__t("Clear bundle icon")}
              aria-label={__t("Clear bundle icon")}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="truncate text-[10px] text-stone-500 dark:text-stone-400" title={sourceLabel}>
          {sourceLabel}
        </p>
      </div>
    </div>
  );
};
