import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, Image as ImageIcon, Layers, Trash2, Upload, X } from 'lucide-react';
import type { StageTheme } from '../../stage/types';
import { isDesktopBuild } from '../../utils/modExporter';
import { renderStageBackdrop } from '../../stage/render/backdropRenderer';
import {
  browseDesktopWaLevelFolder,
  loadDesktopWaLevel,
  type DesktopWaLevelEntry,
} from '../../utils/waAssets/themeStore';
import { t as __t , Rich } from '../../i18n';

interface StageThemeModalProps {
  open: boolean;
  onClose: () => void;
  themes: StageTheme[];
  activeThemeId: string;
  onSelectTheme: (id: string) => void;
  onImportFiles: (files: File[]) => Promise<void>;
  onAddTheme: (theme: StageTheme) => void;
  onDeleteTheme: (id: string) => void;
  onLoadWaIcons: (files: File[]) => Promise<void>;
  waIconCount: number;
}

const SWATCH_W = 180;
const SWATCH_H = 96;

const ThemeSwatchCanvas: React.FC<{ theme: StageTheme }> = ({ theme }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const hasRealArt = !!(
    theme.skyCanvas ||
    theme.backdropSheet ||
    theme.back2Sheet ||
    theme.frontSheet ||
    theme.mapCanvas ||
    theme.terrainTile ||
    theme.grassStrip ||
    (theme.props && theme.props.length > 0)
  );
  const isBuiltin = theme.source === 'builtin';

  useEffect(() => {
    if (isBuiltin || !hasRealArt) return;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    // Render the actual stage backdrop into an offscreen buffer, then scale it
    // down to the swatch. This keeps the swatch faithful to the live stage:
    // same layer order, cell dimensions, prop placement, curved ceiling and
    // WA grass fringe, without duplicating any of that logic here.
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const offCtx = off.getContext('2d');
    if (!offCtx) return;
    const thumb = { cx: 640, cy: 320, zoom: W / 1280 };
    renderStageBackdrop(offCtx, theme, {
      showWall: false,
      ambientTick: 0,
      craters: [],
      cam: thumb,
      viewW: W,
      viewH: H,
    });
    ctx.drawImage(off, 0, 0);
  }, [hasRealArt, isBuiltin, theme]);

  if (isBuiltin || !hasRealArt) {
    return (
      <div
        className={`relative w-full overflow-hidden ${isBuiltin ? 'h-16' : 'h-[96px]'}`}
        style={{
          background: `linear-gradient(to bottom, ${theme.skyTop ?? '#071222'}, ${theme.skyBottom ?? '#152c4e'})`,
        }}
      >
        <div
          className="absolute inset-x-0 bottom-0 h-5"
          style={{ backgroundColor: theme.terrainColor ?? '#1f375c' }}
        />
        <div
          className="absolute inset-x-0 bottom-5 h-1"
          style={{ backgroundColor: theme.terrainCrustColor ?? '#38bdf8' }}
        />
      </div>
    );
  }

  return (
    <canvas
      ref={ref}
      width={SWATCH_W}
      height={SWATCH_H}
      className="block h-[96px] w-full object-cover"
      style={{ imageRendering: 'pixelated' }}
    />
  );
};

export const StageThemeModal: React.FC<StageThemeModalProps> = ({
  open,
  onClose,
  themes,
  activeThemeId,
  onSelectTheme,
  onImportFiles,
  onAddTheme,
  onDeleteTheme,
  onLoadWaIcons,
  waIconCount,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const iconFolderRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [desktopLevels, setDesktopLevels] = useState<DesktopWaLevelEntry[]>([]);
  const [filter, setFilter] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      return;
    }
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const raf = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });

    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKey);
      prevFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const handleFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    setError('');
    try {
      await onImportFiles(Array.from(list));
    } catch (err) {
      setError((err as Error).message || __t('Failed to decode WA level or map.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDesktopScan = async () => {
    setBusy(true);
    setError('');
    try {
      const entries = await browseDesktopWaLevelFolder();
      setDesktopLevels(entries);
      if (entries.length === 0) {
        setError(__t('No subfolders containing level.dir were found in the selected folder.'));
      }
    } catch (err) {
      setError((err as Error).message || __t('Could not scan desktop folder.'));
    } finally {
      setBusy(false);
    }
  };

  const filteredDesktop = filter.trim()
    ? desktopLevels.filter((e) => e.name.toLowerCase().includes(filter.trim().toLowerCase()))
    : desktopLevels;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={__t("Stage Level and Asset Backdrops")}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--wb-panel)',
          borderColor: 'var(--wb-border)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{
            backgroundColor: 'var(--wb-panel-header)',
            borderColor: 'var(--wb-border)',
          }}
        >
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-forge-600 dark:text-forge-400" aria-hidden="true" />
            <div>
              <h2 className="font-heading text-sm font-bold text-stone-900 dark:text-stone-100">{__t("Unified Stage Backdrops & WA Level Loader")}</h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                {__t("Hot-swap the preview backdrop using built-in themes, WA level.dir folders, or waLV PNG maps. Preview only, never exported.")}
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={__t("Close stage theme modal")}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-200/70 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/70 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          {error && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
              {error}
            </div>
          )}

          {/* Available Themes Grid */}
          <section className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              {__t("Active & Saved Themes ({count})", { count: themes.length })}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
              {themes.map((t) => {
                const active = t.id === activeThemeId;
                const isCustom = t.source === 'user-wa-dir' || t.source === 'user-map-png';
                const confirming = confirmDeleteId === t.id;
                return (
                  <div
                    key={t.id}
                    className={`group relative flex flex-col overflow-hidden rounded-xl border transition-colors ${
                      active
                        ? 'border-forge-500 ring-2 ring-forge-500/25'
                        : 'border-stone-200 hover:border-stone-300 dark:border-stone-700/80 dark:hover:border-stone-600'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTheme(t.id)}
                      className="flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/70 cursor-pointer"
                    >
                      <div className="relative">
                        <ThemeSwatchCanvas theme={t} />
                        {t.source !== 'builtin' && (
                          <span className="absolute right-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[9px] text-white">
                            {t.source === 'user-map-png' ? __t('PNG Map') : __t('WA Level')}
                          </span>
                        )}
                      </div>
                      <div className="bg-white px-2.5 py-2 pr-8 dark:bg-stone-900">
                        <div className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                          {t.name}
                        </div>
                        <div className="truncate text-[10px] text-stone-500 dark:text-stone-400">
                          {t.attribution ?? (isCustom ? __t('Loaded locally (IndexedDB)') : __t('Built-in'))}
                        </div>
                      </div>
                    </button>
                    {isCustom && !confirming && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(t.id)}
                        title={__t("Remove saved theme {name}", { name: t.name })}
                        aria-label={__t("Remove saved theme {name}", { name: t.name })}
                        className="absolute bottom-2 right-2 rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {isCustom && confirming && (
                      <div className="flex items-center justify-between gap-1 border-t border-rose-200 bg-rose-50/90 px-2 py-1 text-[10px] dark:border-rose-900 dark:bg-rose-950/60">
                        <span className="font-semibold text-rose-800 dark:text-rose-200">{__t("Remove theme?")}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteTheme(t.id);
                            }}
                            className="rounded bg-rose-600 px-1.5 py-0.5 font-semibold text-white hover:bg-rose-700 cursor-pointer"
                          >{__t("Delete")}</button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
                          >{__t("Cancel")}</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Load WA Level / Map Controls */}
          <section className="space-y-2.5 rounded-xl border border-stone-200/90 bg-stone-50/60 p-3.5 dark:border-stone-800 dark:bg-stone-950/40">
            <div className="text-xs font-bold text-stone-900 dark:text-stone-100">{__t("Load Worms Armageddon Level or Image Map")}</div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              <Rich text="Pick a WA theme folder (containing <code>level.dir</code> and optional <code>water.dir</code>), a standalone <code>level.dir</code>, or a <code>.png</code> image map." />
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".dir,.png"
              multiple
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              ref={folderInputRef}
              type="file"
              // @ts-expect-error webkitdirectory is supported by Chromium/Edge/WebView2
              webkitdirectory=""
              multiple
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-forge-400/60 bg-forge-500/15 px-3 py-1.5 text-xs font-semibold text-forge-700 hover:bg-forge-500/25 dark:text-forge-300 cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>{__t("Pick WA Theme Folder")}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{__t("Pick level.dir / .png Map")}</span>
              </button>
              {isDesktopBuild() && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDesktopScan}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300 cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{"Scan WA DATA\\Level\\"}</span>
                </button>
              )}
            </div>

            {desktopLevels.length > 0 && (
              <div className="space-y-2 pt-2">
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={__t("Filter WA levels (e.g. Lowpoly, Space, Forest)...")}
                  className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-white"
                />
                <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3">
                  {filteredDesktop.map((entry) => (
                    <button
                      key={entry.levelPath}
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const loaded = await loadDesktopWaLevel(entry);
                          onAddTheme(loaded);
                        } catch (err) {
                          setError((err as Error).message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="truncate rounded-md border border-stone-200 bg-white px-2 py-1 text-left text-[11px] font-medium text-stone-700 hover:border-forge-400 hover:text-forge-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
                    >
                      {entry.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Optional Local Preview Weapon Icons (Chroma-Keyed) */}
          <section className="space-y-2 rounded-xl border border-stone-200/90 bg-stone-50/60 p-3.5 dark:border-stone-800 dark:bg-stone-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-stone-900 dark:text-stone-100">{__t("Preview-Only Local Weapon Icons")}</div>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  {__t("Load your local WA Weapon Icons PNG folder to show authentic 32x32 icons in the studio (auto strips solid corner background). Never exported.")}
                </p>
              </div>
              <span className="font-mono text-[11px] text-forge-600 dark:text-forge-400">
                {waIconCount > 0 ? `${waIconCount} icons loaded` : 'None loaded'}
              </span>
            </div>

            <input
              ref={iconFolderRef}
              type="file"
              accept=".png"
              // @ts-expect-error webkitdirectory supported by Chromium/Edge/WebView2
              webkitdirectory=""
              multiple
              onChange={async (e) => {
                if (e.target.files?.length) {
                  await onLoadWaIcons(Array.from(e.target.files));
                }
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => iconFolderRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>{__t("Load Local Weapon Icons Folder")}</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
