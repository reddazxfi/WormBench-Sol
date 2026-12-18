import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { WorkbenchPanelDef, WorkbenchWindowId } from './workbenchPanels';
import { t as __t, count, useLocale } from '../../i18n';

interface WorkbenchLeftRailProps {
  panels: WorkbenchPanelDef[];
  openIds: WorkbenchWindowId[];
  expanded: boolean;
  onToggleExpanded: () => void;
  onToggleWindow: (id: WorkbenchWindowId) => void;
  luaErrorCount: number;
  luaWarningCount: number;
}

const GROUP_ORDER: WorkbenchPanelDef['group'][] = ['Weapon', 'Record', 'FX', 'Output'];

export const WorkbenchLeftRail: React.FC<WorkbenchLeftRailProps> = React.memo(({
  panels,
  openIds,
  expanded,
  onToggleExpanded,
  onToggleWindow,
  luaErrorCount,
  luaWarningCount,
}) => {
  useLocale();
  return (
    <aside
      aria-label={__t("Weapon tool rail")}
      className={`z-20 hidden lg:flex shrink-0 flex-col border-r transition-[width] duration-150 ${
        expanded ? 'w-40' : 'w-[62px]'
      }`}
      style={{
        backgroundColor: 'var(--wb-chrome)',
        borderColor: 'var(--wb-border)',
      }}
    >
      {/* Symmetrical 36px sub-header matching WorkbenchRightSidebar */}
      <div
        className="flex h-9 shrink-0 items-center justify-between border-b px-2.5"
        style={{
          backgroundColor: 'var(--wb-panel-header)',
          borderColor: 'var(--wb-border)',
        }}
      >
        {expanded ? (
          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">{__t("Tools")}</span>
        ) : (
          <span className="sr-only">{__t("Tools")}</span>
        )}
        <button
          type="button"
          onClick={onToggleExpanded}
          title={expanded ? __t('Compact icon rail') : __t('Expand tool labels')}
          aria-label={expanded ? __t('Compact icon rail') : __t('Expand tool labels')}
          className="mx-auto rounded p-1 text-stone-500 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 cursor-pointer"
        >
          {expanded ? <ChevronLeft className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Grouped Tool Buttons */}
      <div className="min-h-0 flex-1 overflow-y-auto py-1.5 px-1 space-y-2">
        {GROUP_ORDER.map((group) => ({ group, items: panels.filter((p) => p.group === group) }))
          .filter((entry) => entry.items.length > 0)
          .map(({ group, items }, groupIdx) => {
            return (
              <div key={group} className="space-y-1">
                {expanded ? (
                  <div className="px-1.5 text-[9px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                    {__t(group)}
                  </div>
                ) : groupIdx > 0 ? (
                  <div className="mx-2 border-t border-stone-200/70 dark:border-stone-800" aria-hidden="true" />
                ) : null}
                <div className="space-y-1">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const isOpen = openIds.includes(item.id);
                    const isCode = item.id === 'code';
                    const hasCodeErr = isCode && luaErrorCount > 0;
                    const hasCodeWarn = isCode && luaErrorCount === 0 && luaWarningCount > 0;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={isOpen}
                        onClick={() => onToggleWindow(item.id)}
                        title={`${__t(item.label)}: ${__t(item.hint)}`}
                      className={`relative flex w-full items-center rounded-lg border transition-colors cursor-pointer ${
                        expanded ? 'gap-2 px-2 py-1 text-left' : 'h-10 flex-col justify-center px-0.5'
                      } ${
                        isOpen
                          ? 'border-forge-500/70 bg-forge-500/15 text-forge-700 dark:border-forge-400/60 dark:bg-forge-500/20 dark:text-forge-200'
                          : 'border-transparent text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800/80 dark:hover:text-stone-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span
                        className={
                          expanded
                            ? 'min-w-0 flex-1 truncate text-[11px] font-semibold'
                            : 'mt-0.5 max-w-full truncate text-[9px] font-medium leading-none'
                        }
                      >
                        {expanded ? __t(item.label) : __t(item.short)}
                      </span>

                      {hasCodeErr ? (
                        <span
                          className="absolute right-1 top-1 rounded-full bg-rose-600 px-1 font-mono text-[8px] font-bold text-white leading-tight"
                          title={__t('{count} blocking', { count: count(luaErrorCount, 'blockingIssue') })}
                        >
                          {luaErrorCount}
                        </span>
                      ) : hasCodeWarn ? (
                        <span
                          className="absolute right-1 top-1 rounded-full bg-amber-500 px-1 font-mono text-[8px] font-bold text-stone-950 leading-tight"
                          title={count(luaWarningCount, 'warning')}
                        >
                          {luaWarningCount}
                        </span>
                      ) : item.activeDot ? (
                        <span
                          className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
});
WorkbenchLeftRail.displayName = 'WorkbenchLeftRail';
