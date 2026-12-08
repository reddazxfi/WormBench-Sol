import React from 'react';
import { Pickaxe } from 'lucide-react';
import type { DigLandConfig, WeaponProject } from '../types/weapon';
import {
  DEFAULT_DIG_LAND,
  DIG_LAND_TARGETS,
  mergeDigLandConfig,
  supportsDigLand,
} from '../data/digLand';
import { UnitNumberInput } from './NumberInput';
import { SectionHeader, TooltipLabel } from './RecordEditor';
import { t as __t } from '../i18n';

interface Props {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
}

export const DigLandCard: React.FC<Props> = ({ project, onChange }) => {
  const supported = supportsDigLand(project);
  const cfg = mergeDigLandConfig(project.digLand);
  const patchDig = (patch: Partial<DigLandConfig>) => {
    onChange({
      digLand: mergeDigLandConfig({ ...cfg, ...patch }),
    });
  };

  if (!supported) {
    return (
      <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-950/60 dark:text-stone-400">
        <div className="font-semibold text-stone-900 dark:text-stone-100">
          {__t('Dig Land requires a flying projectile')}
        </div>
        <p>
          {__t(
            'Attach periodic terrain digging to Power projectiles, thrown/fused explosives, Fire Sequence missiles, or Air Strikes with a Missile payload.',
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <SectionHeader
          title={__t('Dig Land Every')}
          icon={<Pickaxe className="h-4 w-4 text-amber-500" aria-hidden="true" />}
          code="scripts.dig_land"
          desc={__t(
            'Carve a circular terrain hole with wa.land.cut every N physics frames as the projectile travels through land.',
          )}
          right={
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100">
              <input
                type="checkbox"
                checked={cfg.enabled}
                onChange={(e) => patchDig({ enabled: e.target.checked })}
                className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
              />
              <span>{cfg.enabled ? __t('Enabled') : __t('Enable Dig')}</span>
            </label>
          }
        />
        <p className="text-[11px] text-stone-500 dark:text-stone-400">
          {__t(
            'Runs wa.land.cut (circle shape) on every matching physics frame interval above water level.',
          )}
        </p>
      </div>

      {!cfg.enabled ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-dashed border-stone-300/90 bg-stone-50/70 p-3.5 text-xs text-stone-600 dark:border-stone-700/80 dark:bg-stone-950/50 dark:text-stone-400">
          <Pickaxe className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold text-stone-900 dark:text-stone-100">
              {__t('Carve tunnels periodically along projectile flight')}
            </div>
            <p>
              {__t(
                'Enable to cut a circular hole every N 50 Hz physics ticks on the main projectile, cluster fragments, or both.',
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              {__t('Target Projectiles')}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {DIG_LAND_TARGETS.map((opt) => {
                const selected = cfg.target === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchDig({ target: opt.id })}
                    className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-500 bg-amber-50/80 text-stone-900 dark:border-amber-500 dark:bg-amber-950/40 dark:text-stone-100'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800'
                    }`}
                  >
                    <div className="text-xs font-semibold">{__t(opt.label)}</div>
                    <div className="mt-0.5 text-[10px] text-stone-500 dark:text-stone-400">
                      {__t(opt.hint)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <TooltipLabel
                label={__t('Cut Radius')}
                htmlFor="dig-land-radius"
                desc={__t(
                  'Radius of the circular terrain hole carved by wa.land.cut (1..200 px).',
                )}
              />
              <UnitNumberInput
                id="dig-land-radius"
                value={cfg.radius ?? DEFAULT_DIG_LAND.radius}
                onChange={(e) => patchDig({ radius: Number(e.target.value) || 1 })}
                min={1}
                max={200}
                step={1}
                unit="px"
              />
            </div>

            <div>
              <TooltipLabel
                label={__t('Dig Every')}
                htmlFor="dig-land-every"
                desc={__t(
                  'Carve once every N 50 Hz physics frames while the projectile is alive (1 = every frame).',
                )}
              />
              <UnitNumberInput
                id="dig-land-every"
                value={cfg.every ?? DEFAULT_DIG_LAND.every}
                onChange={(e) => patchDig({ every: Number(e.target.value) || 1 })}
                min={1}
                max={250}
                step={1}
                unit="ticks"
              />
            </div>

            <div>
              <TooltipLabel
                label={__t('Start Delay')}
                htmlFor="dig-land-delay"
                desc={__t(
                  'Initial physics ticks after launch before carving starts (keeps the firing worm from digging underfoot).',
                )}
              />
              <UnitNumberInput
                id="dig-land-delay"
                value={cfg.delay ?? DEFAULT_DIG_LAND.delay}
                onChange={(e) => patchDig({ delay: Number(e.target.value) || 0 })}
                min={0}
                max={250}
                step={1}
                unit="ticks"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
