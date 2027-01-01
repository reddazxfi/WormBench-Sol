import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PackProject, WeaponProject } from '../types/weapon';
import {
  availableRequiresForCheck,
  generateLuaCode,
  generateModToml,
  generatePackToml,
  sanitizeModFolder,
  weaponManifestPart,
} from '../utils/luaGenerator';
import { extractLuaSections } from '../utils/luaSections';
import { Copy, Check, FileCode2, Settings, X } from 'lucide-react';
import { checkLua } from '../utils/luaCheck';
import { LuaFindings } from './LuaFindings';
import { WeaponSwitcher } from './PackRail';
import { t as __t } from '../i18n';

interface LuaPreviewModalProps {
  project: WeaponProject;
  /**
   * The whole bundle. A pack of more than one weapon has **one** `mod.toml`, so
   * that tab comes from the pack generator while the Lua tab shows one weapon at
   * a time (the selector above the tabs). No profile is exported.
   */
  pack?: PackProject;
  activeWeaponIndex?: number;
  onSelectWeapon?: (index: number) => void;
  isOpen?: boolean;
  onClose?: () => void;
  inline?: boolean;
  jumpTarget?: { sectionId: string; nonce: number } | null;
}

export const LuaPreviewModal: React.FC<LuaPreviewModalProps> = ({
  project,
  pack,
  activeWeaponIndex = 0,
  onSelectWeapon,
  isOpen = true,
  onClose,
  inline = false,
  jumpTarget = null,
}) => {
  const [activeFile, setActiveFile] = useState<'lua' | 'mod_toml'>('lua');
  const [copied, setCopied] = useState(false);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const codeScrollRef = useRef<HTMLDivElement>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const many = !!pack && pack.weapons.length > 1;
  const shown = many ? (pack!.weapons[activeWeaponIndex] ?? project) : project;
  const visible = inline || isOpen;

  const luaCode = useMemo(
    () => (visible ? generateLuaCode(shown) : ''),
    [visible, shown],
  );
  const sections = useMemo(
    () => (visible && luaCode ? extractLuaSections(luaCode) : []),
    [visible, luaCode],
  );
  // One manifest per bundle: for a pack of one the pack generator writes the same
  // file the single-weapon one does (checked by
  // `tools/check_pack_roundtrip.ts`), so both paths are the same text.
  const modToml = useMemo(
    () => (visible && activeFile === 'mod_toml' ? (many ? generatePackToml(pack!) : generateModToml(shown)) : ''),
    [visible, activeFile, many, pack, shown],
  );

  // The generated Lua is a complete file, so the editor can say whether it
  // would run: custom code (or a hook an imported bundle carried in) that reads a
  // name nothing declares, which is the Pulsar's `aura` and the Vortex's
  // `start_vortex`, a `math.sin` that is not lockstep safe, a block left open.
  // The report is on the file, not on the text box, and a finding inside the
  // marked custom block is tagged as such by `LuaFindings`.
  const luaFindings = useMemo(() => {
    if (!visible || !luaCode) return [];
    const deps = many
      ? [...new Set(pack!.weapons.flatMap((weapon) => weaponManifestPart(weapon).dependencies))]
      : weaponManifestPart(shown).dependencies;
    const localModules = many
      ? [
          ...new Set(
            pack!.weapons.flatMap((weapon) =>
              (weapon.carriedLua?.modules ?? []).filter((mod) => !mod.disabled).map((mod) => mod.module),
            ),
          ),
        ]
      : (shown.carriedLua?.modules ?? []).filter((mod) => !mod.disabled).map((mod) => mod.module);
    const availableRequires = availableRequiresForCheck(luaCode, deps, localModules);
    return checkLua(luaCode, { mode: 'module', availableRequires });
  }, [visible, luaCode, many, pack, shown]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const jumpToLine = (line: number) => {
    setHighlightedLine(line);
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => setHighlightedLine(null), 2000);
    window.requestAnimationFrame(() => {
      const el = codeScrollRef.current?.querySelector(`[data-lua-line="${line}"]`);
      if (el && 'scrollIntoView' in el) {
        (el as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
  };

  useEffect(() => {
    if (!visible || !jumpTarget) return;
    setActiveFile('lua');
    const sec = sections.find((s) => s.id === jumpTarget.sectionId);
    if (sec) jumpToLine(sec.line);
  }, [visible, jumpTarget?.nonce, jumpTarget?.sectionId, sections]);

  if (!visible) return null;

  const getActiveContent = () => {
    if (activeFile === 'lua') return luaCode;
    return modToml;
  };
  const codeLines = getActiveContent().split('\n');

  const copyToClipboard = () => {
    navigator.clipboard.writeText(getActiveContent());
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const containerContent = (
    <div className={`flex flex-col ${inline ? 'h-full' : 'max-h-[85vh]'} bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 rounded-xl overflow-hidden transition-colors`}>
      {/* File Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-stone-200/80 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/50">
        <div className="flex flex-wrap items-center gap-1 p-0.5 bg-stone-200/60 dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-lg">
          {many && onSelectWeapon && (
            <span className="pl-1 pr-0.5">
              <WeaponSwitcher pack={pack!} activeIndex={activeWeaponIndex} onSelect={onSelectWeapon} />
            </span>
          )}
          <button
            type="button"
            onClick={() => setActiveFile('lua')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-md transition-colors cursor-pointer ${
              activeFile === 'lua'
                ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white font-semibold shadow-xs ring-1 ring-forge-500/35'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <FileCode2 className={`w-3.5 h-3.5 ${activeFile === 'lua' ? 'text-forge-500' : ''}`} />
            weapons/{sanitizeModFolder(shown.id)}.lua
          </button>

          <button
            type="button"
            onClick={() => setActiveFile('mod_toml')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-md transition-colors cursor-pointer ${
              activeFile === 'mod_toml'
                ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white font-semibold shadow-xs ring-1 ring-forge-500/35'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <Settings className={`w-3.5 h-3.5 ${activeFile === 'mod_toml' ? 'text-forge-500' : ''}`} />
            mod.toml
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copyToClipboard}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 dark:text-stone-200 bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-200 dark:border-stone-700 rounded-lg transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-forge-500" /> : <Copy className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />}
            <span>{copied ? 'Copied' : 'Copy Code'}</span>
          </button>

          {!inline && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {activeFile === 'lua' && sections.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-stone-200/80 bg-stone-50/50 px-3 py-1.5 dark:border-stone-800 dark:bg-stone-950/40">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            {__t('Jump')}
          </span>
          {sections.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => jumpToLine(sec.line)}
              className={`cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                highlightedLine === sec.line
                  ? 'border-forge-500 bg-forge-500/20 text-forge-700 dark:text-forge-300'
                  : 'border-stone-200 bg-white text-stone-600 hover:border-forge-400 hover:text-forge-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-forge-300'
              }`}
              title={`Line ${sec.line}`}
            >
              {sec.label}
            </button>
          ))}
        </div>
      )}

      {activeFile === 'lua' && luaFindings.length > 0 && (
        <div className="border-b border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-900">
          <LuaFindings findings={luaFindings} limit={4} />
        </div>
      )}

      {/* Code Editor Viewport */}
      <div
        ref={codeScrollRef}
        className="flex-1 overflow-auto bg-stone-950 p-3 font-mono text-xs leading-relaxed text-stone-100"
      >
        <div className="select-text">
          {codeLines.map((lineText, idx) => {
            const lineNum = idx + 1;
            const isHighlighted = highlightedLine === lineNum;
            return (
              <div
                key={lineNum}
                data-lua-line={lineNum}
                className={`flex gap-3 rounded-xs px-1 transition-colors ${
                  isHighlighted ? 'bg-forge-500/25 ring-1 ring-forge-400/50' : ''
                }`}
              >
                <span className="w-8 shrink-0 select-none text-right text-stone-600 tabular-nums">
                  {lineNum}
                </span>
                <span className="whitespace-pre-wrap break-words">{lineText || ' '}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Info */}
      <div className="px-4 py-2.5 bg-stone-50/80 dark:bg-stone-950/60 border-t border-stone-200/80 dark:border-stone-800 text-[11px] text-stone-500 dark:text-stone-400 flex items-center justify-between gap-2">
        <span>
          {activeFile === 'lua' && 'Component definition file executed when match loads.'}
          {activeFile === 'mod_toml' && 'Mod manifest declaring components, dependencies & sprite animations.'}
        </span>
        <span className="font-mono text-stone-600 dark:text-stone-400 shrink-0">{__t("WormBench bundle")}</span>
      </div>
    </div>
  );

  if (inline) {
    return containerContent;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-4xl">{containerContent}</div>
    </div>
  );
};
