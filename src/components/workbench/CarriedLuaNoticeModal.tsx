import React, { useEffect } from 'react';
import { AlertTriangle, Code2, FileCode2, X } from 'lucide-react';
import type { CarriedPreviewInfo } from '../../utils/carriedPreview';
import { t as __t, useLocale } from '../../i18n';

interface CarriedLuaNoticeModalProps {
  open: boolean;
  info: CarriedPreviewInfo | null;
  onClose: () => void;
  onOpenCarriedLua: () => void;
}

export const CarriedLuaNoticeModal: React.FC<CarriedLuaNoticeModalProps> = ({
  open,
  info,
  onClose,
  onOpenCarriedLua,
}) => {
  useLocale();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !info) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="carried-lua-notice-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-amber-500/40 bg-white shadow-2xl dark:border-amber-500/35 dark:bg-stone-900">
        <div className="flex items-center justify-between gap-3 border-b border-stone-200 bg-amber-50/80 px-4 py-3 dark:border-stone-800 dark:bg-amber-950/35">
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <h2
              id="carried-lua-notice-title"
              className="truncate font-heading text-sm font-bold text-stone-900 dark:text-stone-100"
            >
              {__t('Carried Lua Graphics & Logic')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={__t('Close carried Lua notice')}
            className="rounded-md p-1 text-stone-500 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs text-stone-700 dark:text-stone-300">
          <div className="rounded-lg border border-amber-300/80 bg-amber-50/70 px-3 py-2.5 leading-relaxed text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-200">
            <p className="font-semibold">
              {__t('This weapon uses carried Lua code imported from another bundle.')}
              {info.origin ? ` (${info.origin})` : ''}
            </p>
            <p className="mt-1">
              {__t(
                'Its graphics and runtime logic may not be modified by the Sprite Builder, Record, or Effects controls in the editor. The stage preview is a best-effort readout of detected wa.actors.spawn and wa.draw sprite calls.',
              )}
            </p>
          </div>

          {info.visuals.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                {__t('Detected Visuals')}
              </div>
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {info.visuals.map((v) => (
                  <div
                    key={`${v.kind}:${v.path}`}
                    className="flex items-center gap-2.5 rounded-lg border border-stone-200 bg-stone-50/80 px-2.5 py-1.5 dark:border-stone-800 dark:bg-stone-950/60"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-stone-900/90">
                      <img
                        src={v.previewUrl}
                        alt={v.name}
                        className="h-8 w-8 object-contain object-top"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11px] font-semibold text-stone-800 dark:text-stone-100">
                        {v.name}
                      </div>
                      <div className="truncate text-[10px] text-stone-500 dark:text-stone-400">
                        {v.hookLabel}
                        {v.frames > 1 ? ` · ${v.frames} frames @ ${v.fps} fps` : ' · 1 frame'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/80 px-3 py-2 text-[11px] text-stone-600 dark:border-stone-800 dark:bg-stone-950/60 dark:text-stone-400">
              <FileCode2 className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
              <span>
                {__t('No static sprite path could be detected in the carried Lua callbacks.')}
              </span>
            </div>
          )}

          {(info.hooks.length > 0 || info.registrations.length > 0) && (
            <div className="space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                {__t('Active Carried Hooks')}
              </div>
              <div className="flex flex-wrap gap-1">
                {info.hooks.map((h) => (
                  <span
                    key={`h:${h}`}
                    className="rounded border border-amber-300/70 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-300"
                  >
                    {h}
                  </span>
                ))}
                {info.registrations.map((r) => (
                  <span
                    key={`r:${r}`}
                    className="rounded border border-amber-300/70 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-300"
                  >
                    {r}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-stone-200 bg-stone-50/70 px-4 py-2.5 dark:border-stone-800 dark:bg-stone-950/50">
          <button
            type="button"
            onClick={onOpenCarriedLua}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/70 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-500/25 dark:border-amber-500/40 dark:text-amber-200 dark:hover:bg-amber-500/30 cursor-pointer"
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            {__t('Open Carried Lua')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700 cursor-pointer"
          >
            {__t('Close')}
          </button>
        </div>
      </div>
    </div>
  );
};
