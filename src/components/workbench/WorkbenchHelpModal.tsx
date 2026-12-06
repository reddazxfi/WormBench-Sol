import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Gamepad2,
  Keyboard,
  MessageSquare,
  Rocket,
  Sparkles,
  X,
} from 'lucide-react';
import { assetUrl } from '../../utils/assetUrl';
import { t as __t } from '../../i18n';

interface WorkbenchHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export const WORMBENCH_SOL_VERSION = 'WormBench Sol v6-12-26';
export const DISCORD_HANDLE = '@reddaz';

export const WorkbenchHelpModal: React.FC<WorkbenchHelpModalProps> = ({ open, onClose }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [copiedHandle, setCopiedHandle] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopiedHandle(false);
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

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const handleCopyDiscord = () => {
    navigator.clipboard?.writeText(DISCORD_HANDLE).catch(() => {});
    setCopiedHandle(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedHandle(false), 1600);
  };

  const quickStartSteps = [
    __t('Pick a stock weapon in Loadout or import a .wep, .pxl, or installed WormBench mod from the bottom bar.'),
    __t('Tune physics and behavior from the left tool rail (or press 1-6).'),
    __t('Add custom sprites, trails, explosions, emitters, stamps, or WAV sounds and preview live at 50 Hz.'),
    __t('Export Mod (.zip) from the bottom bar and drop it into WormBench/Mods/.'),
  ];

  const stageControls = [
    {
      input: __t('Left-drag on stage'),
      detail: __t('Aim weapon (or place cursor/airstrike target).'),
    },
    {
      input: __t('Drag worms'),
      detail: __t('Move shooter or target worms on the terrain.'),
    },
    {
      input: __t('Mouse wheel / Pinch'),
      detail: __t('Zoom in and out, or use the top-left camera presets.'),
    },
    {
      input: __t('Shift / Right / Middle-Drag'),
      detail: __t('Pan the stage camera.'),
    },
    {
      input: __t('Drag and drop'),
      detail: __t('Drop a WA level.dir, theme folder, or PNG map onto the stage to swap the backdrop.'),
    },
  ];

  const shortcuts = [
    { keyLabel: 'Space', desc: __t('Fire weapon preview') },
    { keyLabel: 'P', desc: __t('Play / Pause 50 Hz preview') },
    { keyLabel: 'Ctrl+K', desc: __t('Quick-Find any tool, sub-tab, or setting') },
    { keyLabel: '1-6', desc: __t('Toggle workbench tool windows') },
    { keyLabel: 'Esc', desc: __t('Close the topmost floating window or modal') },
  ];

  const proTips = [
    __t('Pin floating windows to dock them on the right without covering the stage.'),
    __t('Pause and use the frame scrubber or step 1 tick (20 ms) to inspect exact animation frames, muzzle offsets, and hitboxes.'),
    __t('Exports are diff-based against the stock donor or .wep baseline to keep generated Lua clean.'),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={__t('WormBench Sol Help and Tutorial')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--wb-panel)',
          borderColor: 'var(--wb-border)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={assetUrl('assets/wormbench-sol-mark.png')}
              alt=""
              width={24}
              height={24}
              className="h-6 w-6 shrink-0 object-contain"
              style={{ imageRendering: 'pixelated' }}
            />
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="font-heading text-sm font-bold text-stone-900 dark:text-stone-100">
                {__t('WormBench Sol Help')}
              </h2>
              <span className="rounded-md border border-forge-400/50 bg-forge-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-forge-700 dark:text-forge-300">
                {WORMBENCH_SOL_VERSION}
              </span>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={__t('Close help')}
            className="rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-stone-200/70 hover:text-stone-900 dark:hover:bg-stone-800 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs text-stone-700 dark:text-stone-300">
          {/* Quick Start */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 font-heading text-xs font-bold uppercase tracking-wide text-stone-900 dark:text-stone-100">
              <Rocket className="h-3.5 w-3.5 text-forge-600 dark:text-forge-400" aria-hidden="true" />
              <span>{__t('Quick Start')}</span>
            </div>
            <ol className="space-y-1.5 rounded-xl border border-stone-200/90 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/60">
              {quickStartSteps.map((step, idx) => (
                <li key={idx} className="flex items-start gap-2 leading-relaxed">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-forge-500/15 font-mono text-[10px] font-bold text-forge-700 dark:text-forge-300">
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </section>

          {/* Stage Controls & Keyboard Shortcuts */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 font-heading text-xs font-bold uppercase tracking-wide text-stone-900 dark:text-stone-100">
                <Gamepad2 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>{__t('Stage Controls')}</span>
              </div>
              <dl className="space-y-2 rounded-xl border border-stone-200/90 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/60">
                {stageControls.map((item) => (
                  <div key={item.input} className="space-y-0.5">
                    <dt className="font-mono text-[11px] font-semibold text-stone-900 dark:text-stone-100">
                      {item.input}
                    </dt>
                    <dd className="text-[11px] leading-snug text-stone-600 dark:text-stone-400">
                      {item.detail}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="space-y-2">
              <div className="flex items-center gap-1.5 font-heading text-xs font-bold uppercase tracking-wide text-stone-900 dark:text-stone-100">
                <Keyboard className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>{__t('Keyboard Shortcuts')}</span>
              </div>
              <div className="space-y-2 rounded-xl border border-stone-200/90 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/60">
                {shortcuts.map((sc) => (
                  <div key={sc.keyLabel} className="flex items-start justify-between gap-2">
                    <span className="text-[11px] leading-snug text-stone-600 dark:text-stone-300">
                      {sc.desc}
                    </span>
                    <kbd className="shrink-0 rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-stone-800 shadow-2xs dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200">
                      {sc.keyLabel}
                    </kbd>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Pro Tips */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 font-heading text-xs font-bold uppercase tracking-wide text-stone-900 dark:text-stone-100">
              <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300" aria-hidden="true" />
              <span>{__t('Pro Tips')}</span>
            </div>
            <ul className="list-disc space-y-1 rounded-xl border border-stone-200/90 bg-stone-50/70 py-2.5 pl-7 pr-3 text-[11px] leading-relaxed text-stone-600 dark:border-stone-800 dark:bg-stone-950/60 dark:text-stone-300">
              {proTips.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
          </section>

          {/* Version & Discord Contact */}
          <section className="rounded-xl border border-sky-400/40 bg-sky-500/10 p-3 dark:border-sky-500/30 dark:bg-sky-500/10">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-semibold text-stone-900 dark:text-stone-100">
                  <MessageSquare className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>{__t('Problems, suggestions, or questions?')}</span>
                </div>
                <p className="text-[11px] text-stone-600 dark:text-stone-300">
                  {__t('Reach out on Discord:')}{' '}
                  <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono font-bold text-stone-900 dark:bg-stone-900/90 dark:text-stone-100">
                    {DISCORD_HANDLE}
                  </code>
                  <span className="mx-1.5 text-stone-400" aria-hidden="true">·</span>
                  <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                    {WORMBENCH_SOL_VERSION}
                  </span>
                </p>
              </div>

              <button
                type="button"
                onClick={handleCopyDiscord}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-50 dark:border-sky-400/40 dark:bg-stone-900 dark:text-sky-200 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
              >
                {copiedHandle ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{__t('Copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{__t('Copy @reddaz')}</span>
                  </>
                )}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
