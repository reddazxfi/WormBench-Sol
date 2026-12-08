import React from 'react';
import { AlertTriangle, Compass, Navigation } from 'lucide-react';
import type { FlightSwapKey, OwnerRideConfig, OwnerRideMode, WeaponProject } from '../types/weapon';
import {
  DEFAULT_OWNER_RIDE,
  mergeOwnerRideConfig,
  supportsOwnerRide,
} from '../data/ownerRide';
import { FLIGHT_SWAP_KEYS } from '../data/spriteBuilder';
import { UnitNumberInput } from './NumberInput';
import { SectionHeader, TooltipLabel } from './RecordEditor';
import { t as __t } from '../i18n';

interface Props {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
}

export const OwnerRideCard: React.FC<Props> = ({ project, onChange }) => {
  const supported = supportsOwnerRide(project);
  const cfg = mergeOwnerRideConfig(project.ownerRide);
  const patchRide = (patch: Partial<OwnerRideConfig>) => {
    onChange({
      ownerRide: mergeOwnerRideConfig({ ...cfg, ...patch }),
    });
  };

  const fx = project.explosionEffect;
  const ownerBlastSafe =
    !!fx?.enabled && fx.mode === 'blast' && !!fx.excludeOwner;

  if (!supported) {
    return (
      <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-950/60 dark:text-stone-400">
        <div className="font-semibold text-stone-900 dark:text-stone-100">
          {__t('Owner Ride requires a primary projectile')}
        </div>
        <p>
          {__t(
            'Attach Owner Ride or Teleport to Power projectile weapons (excluding gas canisters and melee weapons).',
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <SectionHeader
          title={__t('Owner Ride / Teleport')}
          icon={<Navigation className="h-4 w-4 text-sky-500" aria-hidden="true" />}
          code={cfg.mode === 'teleport' ? 'scripts.owner_teleport' : 'scripts.owner_ride'}
          desc={__t(
            'Have the firing worm ride the projectile in flight (like Rodeo Sheep) or teleport safely to where it explodes (like Tele Arrow).',
          )}
          right={
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100">
              <input
                type="checkbox"
                checked={cfg.enabled}
                onChange={(e) => patchRide({ enabled: e.target.checked })}
                className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
              />
              <span>{cfg.enabled ? __t('Enabled') : __t('Enable Ride')}</span>
            </label>
          }
        />
        <p className="text-[11px] text-stone-500 dark:text-stone-400">
          {__t(
            'Tracks the primary missile deterministically per tick, with terrain clipping checks and safe landing fallback on dismount or detonation.',
          )}
        </p>
      </div>

      {!cfg.enabled ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-dashed border-stone-300/90 bg-stone-50/70 p-3.5 text-xs text-stone-600 dark:border-stone-700/80 dark:bg-stone-950/50 dark:text-stone-400">
          <Compass className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold text-stone-900 dark:text-stone-100">
              {__t('Mount the shooter on the shot or warp to impact')}
            </div>
            <p>
              {__t(
                'Enable to carry the firing worm along with the missile (optional invisibility and Spacebar dismount) or teleport the worm to the explosion crater.',
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {!ownerBlastSafe && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-700/80 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>
                {__t(
                  'Warning: This hurts the owner when the projectile explodes nearby. Enable Explosion FX -> Replace Game Blast -> Exclude Owner to spare the firing worm.',
                )}
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              {__t('Behavior Mode')}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    id: 'ride' as OwnerRideMode,
                    title: 'Ride Projectile',
                    hint: 'Carry the owner worm with the missile on every tick until detonation or dismount.',
                  },
                  {
                    id: 'teleport' as OwnerRideMode,
                    title: 'Teleport on Explode',
                    hint: 'Keep the owner at launch position during flight, then warp to a safe landing near the explosion.',
                  },
                ] as const
              ).map((opt) => {
                const selected = cfg.mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchRide({ mode: opt.id })}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-sky-500 bg-sky-50/80 text-stone-900 dark:border-sky-500 dark:bg-sky-950/40 dark:text-stone-100'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800'
                    }`}
                  >
                    <div className="text-xs font-semibold">{__t(opt.title)}</div>
                    <div className="mt-0.5 text-[10px] text-stone-500 dark:text-stone-400">
                      {__t(opt.hint)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <TooltipLabel
                label={__t('Offset X')}
                htmlFor="owner-ride-offset-x"
                desc={__t(
                  'Horizontal offset in pixels relative to the projectile center (flipped automatically when facing left).',
                )}
              />
              <UnitNumberInput
                id="owner-ride-offset-x"
                value={cfg.offsetX ?? DEFAULT_OWNER_RIDE.offsetX}
                onChange={(e) => patchRide({ offsetX: Number(e.target.value) || 0 })}
                min={-120}
                max={120}
                step={1}
                unit="px"
              />
            </div>
            <div>
              <TooltipLabel
                label={__t('Offset Y')}
                htmlFor="owner-ride-offset-y"
                desc={__t(
                  'Vertical offset in pixels relative to the projectile center (negative values sit above the projectile).',
                )}
              />
              <UnitNumberInput
                id="owner-ride-offset-y"
                value={cfg.offsetY ?? DEFAULT_OWNER_RIDE.offsetY}
                onChange={(e) => patchRide({ offsetY: Number(e.target.value) || 0 })}
                min={-120}
                max={120}
                step={1}
                unit="px"
              />
            </div>
          </div>

          {cfg.mode === 'ride' && (
            <div className="space-y-2 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/50">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                {__t('Ride Options')}
              </div>

              <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={cfg.visible}
                  onChange={(e) => patchRide({ visible: e.target.checked })}
                  className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Owner Visible While Riding')}</span>
                <TooltipLabel
                  label=""
                  desc={__t(
                    'When unchecked, hides the entire worm (sprite and label via worm.visible) while riding and restores visibility on dismount or turn end.',
                  )}
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={cfg.dismountOnSpace}
                    onChange={(e) => patchRide({ dismountOnSpace: e.target.checked })}
                    className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                  />
                  <span>{__t('Dismount on key')}</span>
                  <TooltipLabel
                    label=""
                    desc={__t(
                      'Release-then-press the selected key mid-flight dismounts the owner cleanly without cancelling the projectile (if Terrain Clipping Guard is enabled, waits until a clear spot is found).',
                    )}
                  />
                </label>

                {cfg.dismountOnSpace && (
                  <select
                    id="owner-ride-dismount-key"
                    aria-label={__t('Dismount Key')}
                    value={cfg.dismountKey ?? 'space'}
                    onChange={(e) =>
                      patchRide({ dismountKey: e.target.value as FlightSwapKey })
                    }
                    className="rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-white cursor-pointer"
                  >
                    {FLIGHT_SWAP_KEYS.map((k) => (
                      <option key={k.id} value={k.id} title={__t(k.hint)}>
                        {__t(k.name)}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={cfg.inheritVelocity}
                  onChange={(e) => patchRide({ inheritVelocity: e.target.checked })}
                  className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Inherit Release Velocity')}</span>
                <TooltipLabel
                  label=""
                  desc={__t(
                    'Carry the projectile velocity into the owner worm upon dismount or explosion.',
                  )}
                />
              </label>
            </div>
          )}

          <div className="space-y-2 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/50">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              {__t('Safety & Terrain Guards')}
            </div>

            <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={cfg.terrainGuard}
                onChange={(e) => patchRide({ terrainGuard: e.target.checked })}
                className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
              />
              <span>{__t('Terrain Clipping Guard')}</span>
              <TooltipLabel
                label=""
                desc={__t(
                  'Keeps carrying the worm along the projectile even through terrain, then searches for safe solid ground (or carves a pocket with wa.land.cut if dropped inside dirt) on dismount, explosion, or teleport.',
                )}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
