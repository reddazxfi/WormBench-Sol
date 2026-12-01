import React, { useRef, useState } from 'react';
import { FolderOpen, Image as ImageIcon, Layers, Trash2, Upload, X } from 'lucide-react';
import type { StageTheme } from '../../stage/types';
import { isDesktopBuild } from '../../utils/modExporter';
import {
  browseDesktopWaLevelFolder,
  loadDesktopWaLevel,
  type DesktopWaLevelEntry,
} from '../../utils/waAssets/themeStore';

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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const iconFolderRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [desktopLevels, setDesktopLevels] = useState<DesktopWaLevelEntry[]>([]);
  const [filter, setFilter] = useState('');

  if (!open) return null;

  const handleFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    setError('');
    try {
      await onImportFiles(Array.from(list));
    } catch (err) {
      setError((err as Error).message || 'Failed to decode WA level or map.');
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
        setError('No subfolders containing level.dir were found in the selected folder.');
      }
    } catch (err) {
      setError((err as Error).message || 'Could not scan desktop folder.');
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
      aria-label="Stage Level & Asset Backdrops"
    >
      <div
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
            <Layers className="h-4 w-4 text-forge-600 dark:text-forge-400" />
            <div>
              <h2 className="font-heading text-sm font-bold text-stone-900 dark:text-stone-100">
                Unified Stage Backdrops &amp; WA Level Loader
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                Hot-swap the preview backdrop using built-in themes, WA level.dir folders, or waLV PNG maps. Preview only, never exported.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stage theme modal"
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-200/70 hover:text-stone-900 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer"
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
              Active &amp; Saved Themes ({themes.length})
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
              {themes.map((t) => {
                const active = t.id === activeThemeId;
                const isCustom = t.source === 'user-wa-dir' || t.source === 'user-map-png';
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
                      className="flex-1 text-left cursor-pointer"
                    >
                      {/* Swatch Preview */}
                      <div
                        className="relative h-16 w-full overflow-hidden"
                        style={{
                          background: `linear-gradient(to bottom, ${t.skyTop ?? '#071222'}, ${t.skyBottom ?? '#152c4e'})`,
                        }}
                      >
                        <div
                          className="absolute inset-x-0 bottom-0 h-5"
                          style={{ backgroundColor: t.terrainColor ?? '#1f375c' }}
                        />
                        <div
                          className="absolute inset-x-0 bottom-5 h-1"
                          style={{ backgroundColor: t.terrainCrustColor ?? '#38bdf8' }}
                        />
                        {t.source !== 'builtin' && (
                          <span className="absolute right-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[9px] text-white">
                            {t.source === 'user-map-png' ? 'PNG Map' : 'WA Level'}
                          </span>
                        )}
                      </div>
                      <div className="bg-white px-2.5 py-2 dark:bg-stone-900">
                        <div className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                          {t.name}
                        </div>
                        <div className="truncate text-[10px] text-stone-500 dark:text-stone-400">
                          {t.attribution ?? (isCustom ? 'Loaded locally (IndexedDB)' : 'Built-in')}
                        </div>
                      </div>
                    </button>
                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => onDeleteTheme(t.id)}
                        title="Remove saved theme"
                        className="absolute bottom-2 right-2 rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Load WA Level / Map Controls */}
          <section className="space-y-2.5 rounded-xl border border-stone-200/90 bg-stone-50/60 p-3.5 dark:border-stone-800 dark:bg-stone-950/40">
            <div className="text-xs font-bold text-stone-900 dark:text-stone-100">
              Load Worms Armageddon Level or Image Map
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              Pick a WA theme folder (containing <code className="font-mono">level.dir</code> and optional <code className="font-mono">water.dir</code>), a standalone <code className="font-mono">level.dir</code>, or a <code className="font-mono">.png</code> image map.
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
                <span>Pick WA Theme Folder</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Pick level.dir / .png Map</span>
              </button>
              {isDesktopBuild() && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDesktopScan}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300 cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Scan WA DATA\Level\</span>
                </button>
              )}
            </div>

            {desktopLevels.length > 0 && (
              <div className="space-y-2 pt-2">
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter WA levels (e.g. Lowpoly, Space, Forest)..."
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
                <div className="text-xs font-bold text-stone-900 dark:text-stone-100">
                  Preview-Only Local Weapon Icons
                </div>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Load your local WA Weapon Icons PNG folder to show authentic 32x32 icons in the studio (auto strips solid corner background). Never exported.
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
              <span>Load Local Weapon Icons Folder</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
