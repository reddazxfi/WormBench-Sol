import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderSearch,
  Info,
  Layers,
  Library,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type { PackProject } from '../../types/weapon';
import type { StageTheme } from '../../stage/types';
import { assetUrl } from '../../utils/assetUrl';
import { sanitizeModFolder } from '../../utils/luaGenerator';
import { t as __t, count , Rich } from '../../i18n';

interface WorkbenchBottomBarProps {
  pack: PackProject;
  pxlLibraryCount: number;
  isExporting: boolean;
  justExported: boolean;
  onImportWep: () => void;
  onBrowsePxl: () => void;
  onBrowseMods: () => void;
  onExportZip: () => void;
  activeTheme: StageTheme;
  themes: StageTheme[];
  onSelectTheme: (id: string) => void;
  onOpenThemeModal: () => void;
}

export const WorkbenchBottomBar: React.FC<WorkbenchBottomBarProps> = ({
  pack,
  pxlLibraryCount,
  isExporting,
  justExported,
  onImportWep,
  onBrowsePxl,
  onBrowseMods,
  onExportZip,
  activeTheme,
  themes,
  onSelectTheme,
  onOpenThemeModal,
}) => {
  const [creditsOpen, setCreditsOpen] = useState(false);

  return (
    <footer
      className="relative z-40 flex h-9 shrink-0 items-center justify-between gap-2 border-t px-2.5"
      style={{
        backgroundColor: 'var(--wb-chrome)',
        borderColor: 'var(--wb-border)',
      }}
    >
      {/* Left: Export & Import Controls */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={onExportZip}
          disabled={isExporting}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold text-white transition-colors whitespace-nowrap shrink-0 ${
            isExporting
              ? 'cursor-wait bg-forge-600/80 dark:bg-forge-500/80'
              : justExported
                ? 'cursor-pointer bg-amber-500 text-stone-950 hover:bg-amber-400'
                : 'cursor-pointer bg-forge-600 hover:bg-forge-700 dark:bg-forge-500 dark:hover:bg-forge-400'
          }`}
        >
          {isExporting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Exporting...</span>
            </>
          ) : justExported ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{__t("Exported!")}</span>
            </>
          ) : (
            <>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{__t("Export Mod (.zip)")}</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onImportWep}
          title={__t("Read a Project X .wep weapon file")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Upload className="h-3.5 w-3.5 text-stone-500 dark:text-stone-400" aria-hidden="true" />
          <span>{__t("Read .wep")}</span>
        </button>

        <button
          type="button"
          onClick={onBrowsePxl}
          title={__t("Read Project X .pxl sprite libraries")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Library className="h-3.5 w-3.5 text-stone-500 dark:text-stone-400" aria-hidden="true" />
          <span>{__t("Read .pxl")}</span>
          {pxlLibraryCount > 0 && (
            <span className="rounded bg-forge-500/15 px-1 font-mono text-[10px] font-bold text-forge-600 dark:text-forge-300 tabular-nums">
              {pxlLibraryCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onBrowseMods}
          title={__t("Read installed WormBench mods")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300/90 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-500/25 dark:border-sky-400/40 dark:bg-sky-500/20 dark:text-sky-200 dark:hover:bg-sky-500/30 cursor-pointer whitespace-nowrap shrink-0"
        >
          <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{__t("Read Mods")}</span>
        </button>

        {/* Hot-Swap Level Backdrop & Map / Theme Selector */}
        <div
          className="flex shrink-0 items-center gap-1.5 border-l pl-2"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <select
            aria-label={__t("Stage level backdrop")}
            value={activeTheme.id}
            onChange={(e) => onSelectTheme(e.target.value)}
            className="max-w-32 truncate rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forge-500/70 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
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
            title={__t("Hot-swap WA level.dir, PNG map, or local weapon icons")}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/12 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-500/22 dark:text-sky-300 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{__t("Map / Theme")}</span>
          </button>
        </div>
      </div>

      {/* Right: Path + Credits Popover */}
      <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-stone-600 dark:text-stone-400">
        <span className="hidden items-center gap-1.5 font-mono text-[10px] md:inline-flex">
          <img
            src={assetUrl('assets/wormbench-sol-mark.png')}
            alt=""
            width={16}
            height={16}
            className="h-4 w-4 shrink-0 object-contain"
            style={{ imageRendering: 'pixelated' }}
          />
          <span>
            WormBench/Mods/{sanitizeModFolder(pack.id)}/
            {pack.weapons.length > 1 ? ' · ' + count(pack.weapons.length, 'weapon') : ''}
          </span>
        </span>

        <button
          type="button"
          onClick={() => setCreditsOpen((v) => !v)}
          aria-pressed={creditsOpen}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            creditsOpen
              ? 'border-forge-500/60 bg-forge-500/15 text-forge-700 dark:text-forge-300'
              : 'border-stone-200 bg-white text-stone-600 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-white'
          }`}
        >
          <Info className="h-3 w-3" aria-hidden="true" />
          <span className="hidden sm:inline">{__t("Credits & Disclaimer")}</span>
          <span className="sm:hidden">{__t("Info")}</span>
        </button>
      </div>

      {creditsOpen && (
        <div
          role="dialog"
          aria-label={__t("Unofficial fan tool, credits and disclaimer")}
          className="absolute bottom-11 right-2.5 z-50 w-full max-w-lg rounded-xl border p-4 text-[11px] leading-relaxed text-stone-600 shadow-2xl dark:text-stone-300"
          style={{
            backgroundColor: 'var(--wb-panel)',
            borderColor: 'var(--wb-border)',
          }}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-heading text-xs font-bold text-stone-900 dark:text-stone-100">
              <img
                src={assetUrl('assets/wormbench-sol-mark.png')}
                alt=""
                width={18}
                height={18}
                className="h-4.5 w-4.5 object-contain"
                style={{ imageRendering: 'pixelated' }}
              />
              <span>{__t("Unofficial fan tool, credits and disclaimer")}</span>
            </div>
            <button
              type="button"
              onClick={() => setCreditsOpen(false)}
              aria-label={__t("Close disclaimer")}
              className="rounded p-1 text-stone-400 hover:bg-stone-200/70 hover:text-stone-800 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1.5">
<p>
<Rich
 text="<strong>Credits:</strong> WormBench modding engine by <strong>Eule</strong>; Sprite Builder by <strong>PyroMan</strong>; Terrain Stamp idea (Project X) by <strong>Zed</strong>. All other studio features, previews, SDK extensions and ideas by the project author."
 components={{ strong: (children, key) => children === 'Eule' ? (<a key={key} href="https://github.com/EdLud" target="_blank" rel="noopener noreferrer" className="underline decoration-stone-300 underline-offset-2 hover:text-forge-600 dark:decoration-stone-600 dark:hover:text-forge-300">Eule</a>) : (<strong key={key} className="font-semibold text-stone-800 dark:text-stone-100">{children}</strong>) }}
 />
</p>
            <p>
              Worms Armageddon and its artwork belong to Team17. The stock art this page displays is
              Team17&apos;s, borrowed only to preview a mod: the sprite-builder tab icons (Main, Home,
              Bits, HomeBit, Sheep, Dig), the frozen worm preview, and the terrain preview backdrop.
              The fallback sprite that fills an untouched export is hand-drawn for this project
              instead, not taken from the game. WormBench itself is created by Eule as a separate
              community project, and this editor is a separate fan tool again.
            </p>
            <p>
              <strong>Water in the preview:</strong> levels without a water folder use bundled stock WA
              Blue water graphics converted to PNG, and a WA level with a water folder previews that
              water set instead. Water graphics only appear in the preview and aren&apos;t written to an
              export.
            </p>
            <p>
{__t("This is unofficial and unaffiliated: not made by, endorsed by, sponsored by or supported by Team17. A bundle carries the art you upload, plus this project's hand-drawn fallback sprite when you leave it as it is. The editor never copies game art into your mod, and nothing is uploaded anywhere.")}
</p>
            <p>
              Weapons, bundles and any other content you build here are yours, and you are
              responsible for them and for how you use them. The page is provided as is, with no
              warranty: check an export in game before you rely on it.
            </p>
        <p>
          {__t("Bundled fonts (Manrope, Chakra Petch, Unbounded, IBM Plex Mono) use the SIL Open Font License 1.1.")}{' '}
          <a
            href={assetUrl('licenses/THIRD-PARTY-NOTICES.md')}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-stone-300 underline-offset-2 hover:text-forge-600 dark:decoration-stone-600 dark:hover:text-forge-300"
          >
            {__t("Third-party notices")}
          </a>
          .
        </p>
          </div>
        </div>
      )}
    </footer>
  );
};
