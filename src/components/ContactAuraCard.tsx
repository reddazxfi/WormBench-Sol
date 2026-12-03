import React from 'react';
import { Orbit, RotateCcw } from 'lucide-react';
import type { ContactAuraConfig, ContactAuraHitKind, WeaponProject } from '../types/weapon';
import {
  BULLDOZER_PUSH,
  CONTACT_AURA_KINDS,
  CONTACT_AURA_TARGETS,
  mergeContactAuraConfig,
  supportsContactAura,
} from '../data/contactAura';
import { UnitNumberInput } from './NumberInput';
import { SectionHeader, SubSectionTitle, TooltipLabel } from './RecordEditor';
import { t as __t } from '../i18n';

interface Props {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
}

type NumericAuraKey = 'radius' | 'damage' | 'push' | 'lift' | 'interval' | 'hitCooldown';

interface AuraNumberField {
  key: NumericAuraKey;
  label: string;
  code: string;
  desc: string;
  unit?: string;
  min: number;
  max: number;
  step: number;
  integer?: boolean;
}

const AURA_NUMBER_FIELDS: AuraNumberField[] = [
  {
    key: 'radius',
    label: 'Aura Radius',
    code: 'scripts.contact_aura.radius',
    desc: 'Half-width of the Bulldozer contact box around the projectile before body radii (+5..9 px) are added.',
    unit: 'px',
    min: 0,
    max: 200,
    step: 1,
  },
  {
    key: 'damage',
    label: 'Damage per Hit',
    code: 'scripts.contact_aura.damage',
    desc: 'HP deducted each time the aura triggers on a target. Set to 0 for pure knockback.',
    unit: 'HP',
    min: 0,
    max: 10000,
    step: 1,
    integer: true,
  },
  {
    key: 'push',
    label: 'Knockback Force',
    code: 'scripts.contact_aura.push',
    desc: 'Radial impulse applied away from projectile center (Bulldozer default 2.32). Negative pulls targets inward.',
    min: -40,
    max: 40,
    step: 0.1,
  },
  {
    key: 'lift',
    label: 'Upward Lift',
    code: 'scripts.contact_aura.lift',
    desc: 'Extra upward velocity added to every hit (positive lifts targets up; negative presses downward).',
    min: -30,
    max: 30,
    step: 0.2,
  },
  {
    key: 'interval',
    label: 'Tick Interval',
    code: 'scripts.contact_aura.interval',
    desc: 'Run aura scan every N simulation ticks per projectile (1 = every 20 ms frame, like Bulldozer).',
    unit: 'ticks',
    min: 1,
    max: 250,
    step: 1,
    integer: true,
  },
  {
    key: 'hitCooldown',
    label: 'Per-Target Cooldown',
    code: 'scripts.contact_aura.hit_cooldown',
    desc: 'Minimum 50 Hz ticks before the same missile hits the same target again (0 = no per-target throttle).',
    unit: 'ticks',
    min: 0,
    max: 500,
    step: 1,
    integer: true,
  },
];

export const ContactAuraCard: React.FC<Props> = ({ project, onChange }) => {
  const supported = supportsContactAura(project);
  const cfg = mergeContactAuraConfig(project.contactAura);

  const patchAura = (patch: Partial<ContactAuraConfig>) => {
    onChange({
      contactAura: mergeContactAuraConfig({ ...cfg, ...patch }),
    });
  };

  if (!supported) {
    return (
      <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-950/60 dark:text-stone-400">
        <div className="font-semibold text-stone-900 dark:text-stone-100">{__t("Contact Aura requires projectile flight")}</div>
        <p>
          {__t("Attach Contact Aura to Power projectiles, Fire Sequence missiles, or Air Strikes with a Missile payload.")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <SectionHeader
          title={__t("Contact Aura")}
          icon={<Orbit className="h-4 w-4 text-amber-500" aria-hidden="true" />}
          code="scripts.contact_aura"
          desc={__t("Bulldozer-style per-tick proximity hit and knockback loop (worms, mines, crates, oil drums, magnets and turrets) without digging terrain.")}
          right={
            <div className="flex items-center gap-2">
              {cfg.enabled && (
                <button
                  type="button"
                  onClick={() =>
                    patchAura({
                      radius: 10,
                      damage: 1,
                      push: BULLDOZER_PUSH,
                      lift: 0,
                      interval: 1,
                      hitCooldown: 0,
                      kind: 'prod',
                      worms: true,
                      mines: true,
                      crates: true,
                      oil: true,
                      actors: true,
                      spareShooter: true,
                    })
                  }
                  title={__t("Reset tuning parameters to PX Bulldozer defaults")}
                  className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>{__t("Bulldozer Defaults")}</span>
                </button>
              )}
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100">
                <input
                  type="checkbox"
                  checked={cfg.enabled}
                  onChange={(e) => patchAura({ enabled: e.target.checked })}
                  className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                />
                <span>{cfg.enabled ? __t('Enabled') : __t('Enable Aura')}</span>
              </label>
            </div>
          }
        />
        <p className="text-[11px] text-stone-500 dark:text-stone-400">
          {__t("Bulldozer-style per-tick hit and knockback envelope (worms, objects, magnets and turrets) without digging terrain.")}
        </p>
      </div>

      {!cfg.enabled ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-dashed border-stone-300/90 bg-stone-50/70 p-3.5 text-xs text-stone-600 dark:border-stone-700/80 dark:bg-stone-950/50 dark:text-stone-400">
          <Orbit className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold text-stone-900 dark:text-stone-100">{__t("Turns any flying projectile into a ramming / aura field")}</div>
            <p>
              Runs the Bulldozer proximity loop on every active 50 Hz tick in flight via{' '}
              <code className="font-mono text-[11px]">wf-lib/wfws_scripts</code>, hitting and shoving nearby worms,
              mines, crates, oil drums, and custom solid actors (magnets, turrets).
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <SubSectionTitle title={__t("Applied To")} code="scripts.contact_aura.target" />
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={__t("Contact aura target")}>
              {CONTACT_AURA_TARGETS.map((opt) => {
                const selected = cfg.target === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={__t(opt.hint)}
                    onClick={() => patchAura({ target: opt.id })}
                    className={`rounded-lg border px-2.5 py-1.5 text-center text-xs font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'border-forge-500 bg-forge-500/15 text-forge-700 dark:border-forge-400 dark:text-forge-200'
                        : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'
                    }`}
                  >
                    {__t(opt.label)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {AURA_NUMBER_FIELDS.map((field) => (
              <div key={field.key} className="space-y-1">
                <TooltipLabel
                  label={__t(field.label)}
                  code={field.code}
                  desc={__t(field.desc)}
                  htmlFor={`aura-${field.key}`}
                />
                <UnitNumberInput
                  id={`aura-${field.key}`}
                  value={cfg[field.key]}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  unit={field.unit}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (!Number.isFinite(parsed)) return;
                    const clamped = Math.max(field.min, Math.min(field.max, parsed));
                    patchAura({ [field.key]: field.integer ? Math.round(clamped) : clamped });
                  }}
                />
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <TooltipLabel
              label={__t("Hit Kind")}
              code="scripts.contact_aura.kind"
              desc={__t("WA hit classification sent to worms, objects, and actors. Select Taze to arm px.electric shocks.")}
              htmlFor="aura-hit-kind"
            />
            <select
              id="aura-hit-kind"
              value={cfg.kind}
              onChange={(e) => patchAura({ kind: e.target.value as ContactAuraHitKind })}
              className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-800 focus:border-forge-500 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
            >
              {CONTACT_AURA_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {__t(k.label)} ({k.id}) - {__t(k.hint)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <SubSectionTitle title={__t("Targets Hit & Knocked Back")} />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(
                [
                  { key: 'worms', label: 'Worms' },
                  { key: 'mines', label: 'Mines' },
                  { key: 'crates', label: 'Crates' },
                  { key: 'oil', label: 'Oil Drums' },
                  { key: 'actors', label: 'Actors (Magnets, Turrets)' },
                  { key: 'spareShooter', label: 'Spare firing worm' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-300 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:border-stone-600"
                >
                  <input
                    type="checkbox"
                    checked={cfg[item.key]}
                    onChange={(e) => patchAura({ [item.key]: e.target.checked })}
                    className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                  />
                  <span>{__t(item.label)}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
