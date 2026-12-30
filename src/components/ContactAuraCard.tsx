import React from 'react';
import { Flame, Orbit, RotateCcw, Zap } from 'lucide-react';
import type {
  BeamArtStyle,
  BeamDepthBand,
  BeamPathKind,
  ContactAuraBeamConfig,
  ContactAuraConfig,
  ContactAuraExplosionAt,
  ContactAuraExplosionConfig,
  ContactAuraExplosionMode,
  ContactAuraHitKind,
  WeaponProject,
} from '../types/weapon';
import {
  BULLDOZER_PUSH,
  CONTACT_AURA_KINDS,
  CONTACT_AURA_TARGETS,
  isContactAuraMine,
  mergeContactAuraBeam,
  mergeContactAuraConfig,
  mergeContactAuraExplosion,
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
  const mineMode = isContactAuraMine(project);
  const cfg = mergeContactAuraConfig(project.contactAura);
  const exp = mergeContactAuraExplosion(cfg.explosion);
  const bm = mergeContactAuraBeam(cfg.beam);

  const patchAura = (patch: Partial<ContactAuraConfig>) => {
    onChange({
      contactAura: mergeContactAuraConfig({ ...cfg, ...patch }),
    });
  };
  const patchExp = (patch: Partial<ContactAuraExplosionConfig>) => {
    patchAura({ explosion: mergeContactAuraExplosion({ ...exp, ...patch }) });
  };
  const patchBeam = (patch: Partial<ContactAuraBeamConfig>) => {
    patchAura({ beam: mergeContactAuraBeam({ ...bm, ...patch }) });
  };

  if (!supported) {
    return (
      <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-950/60 dark:text-stone-400">
        <div className="font-semibold text-stone-900 dark:text-stone-100">{__t("Contact Aura requires projectile flight or placed mine")}</div>
        <p>
          {__t("Attach Contact Aura to Power projectiles, Dropped mines/explosives, Fire Sequence missiles, or Air Strikes with a Missile payload.")}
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
                      onlyWhenMoving: false,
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
          {mineMode ? (
            <div className="rounded-lg border border-amber-200/80 bg-amber-50/60 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              {__t("Placed Mine mode: attached via on_place + AURA.attach_mine and tracks the live mine entity automatically (the mine skips hitting itself).")}
            </div>
          ) : (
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
          )}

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
                  { key: 'onlyWhenMoving', label: 'Only hit when moving / walking' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  title={
                    item.key === 'onlyWhenMoving'
                      ? __t('Skips aura hits while stationary. Ideal for walking actors so idle sentries do not deal contact damage.')
                      : undefined
                  }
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

          {/* Native Explosion on Contact */}
          <div className="space-y-3 rounded-xl border border-stone-200/90 bg-stone-50/70 p-3.5 dark:border-stone-800 dark:bg-stone-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-forge-500" aria-hidden="true" />
                <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                  {__t("Explosion on Contact")}
                </span>
                <code className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                  scripts.contact_aura.explosion
                </code>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100">
                <input
                  type="checkbox"
                  checked={exp.enabled}
                  onChange={(e) => patchExp({ enabled: e.target.checked })}
                  className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                />
                <span>{exp.enabled ? __t('Enabled') : __t('Enable Explosion')}</span>
              </label>
            </div>

            {exp.enabled && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <TooltipLabel
                      label={__t("Explosion Type")}
                      code="explosion.mode"
                      desc={__t("explode spawns WA's full explosion sprite/sound/crater; blast deals custom radius damage, knockback and crater.")}
                    />
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-900">
                      {(
                        [
                          { id: 'explode', label: 'WA Explode' },
                          { id: 'blast', label: 'Custom Blast' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patchExp({ mode: opt.id as ContactAuraExplosionMode })}
                          className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            exp.mode === opt.id
                              ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                              : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                          }`}
                        >
                          {__t(opt.label)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <TooltipLabel
                      label={__t("Detonate At")}
                      code="explosion.at"
                      desc={__t("Spawn the native explosion at the struck target's position or at the aura source.")}
                    />
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-900">
                      {(
                        [
                          { id: 'target', label: 'Struck Target' },
                          { id: 'source', label: 'Aura Source' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patchExp({ at: opt.id as ContactAuraExplosionAt })}
                          className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            exp.at === opt.id
                              ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                              : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                          }`}
                        >
                          {__t(opt.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <TooltipLabel
                      label={__t("Explosion Damage")}
                      code="explosion.damage"
                      desc={__t("Damage dealt by the spawned explosion (0..10000).")}
                    />
                    <UnitNumberInput
                      min={0}
                      max={10000}
                      step={1}
                      unit="HP"
                      value={exp.damage}
                      onChange={(e) => patchExp({ damage: Number(e.target.value) })}
                    />
                  </div>

                  {exp.mode === 'blast' ? (
                    <>
                      <div>
                        <TooltipLabel
                          label={__t("Blast Radius")}
                          code="explosion.radius"
                          desc={__t("Damage and push radius in pixels.")}
                        />
                        <UnitNumberInput
                          min={1}
                          max={8192}
                          step={1}
                          unit="px"
                          value={exp.radius}
                          onChange={(e) => patchExp({ radius: Number(e.target.value) })}
                        />
                      </div>
                      <div>
                        <TooltipLabel
                          label={__t("Push %")}
                          code="explosion.push_pct"
                          desc={__t("Blast knockback scale percentage (100 = normal).")}
                        />
                        <UnitNumberInput
                          min={0}
                          max={1000}
                          step={5}
                          unit="%"
                          value={exp.pushPct}
                          onChange={(e) => patchExp({ pushPct: Number(e.target.value) })}
                        />
                      </div>
                      <div>
                        <TooltipLabel
                          label={__t("Crater Radius")}
                          code="explosion.terrain_radius"
                          desc={__t("Terrain hole radius carved at impact (0 = no terrain hole).")}
                        />
                        <UnitNumberInput
                          min={0}
                          max={200}
                          step={1}
                          unit="px"
                          value={exp.terrainRadius}
                          onChange={(e) => patchExp({ terrainRadius: Number(e.target.value) })}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <TooltipLabel
                          label={__t("Explosion ID")}
                          code="explosion.id"
                          desc={__t("WA explosion graphic preset id (e.g. 100 = medium, 150 = banana/dynamite).")}
                        />
                        <UnitNumberInput
                          min={0}
                          max={10000}
                          step={1}
                          value={exp.id}
                          onChange={(e) => patchExp({ id: Number(e.target.value) })}
                        />
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200">
                        <input
                          type="checkbox"
                          checked={exp.below}
                          onChange={(e) => patchExp({ below: e.target.checked })}
                          className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                        />
                        <span>{__t("Draw behind worms")}</span>
                      </label>
                    </>
                  )}
                </div>

                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200">
                  <input
                    type="checkbox"
                    checked={exp.skipDirectHit}
                    onChange={(e) => patchExp({ skipDirectHit: e.target.checked })}
                    className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                  />
                  <span>{__t("Skip direct aura hit (let the explosion deal the hit)")}</span>
                </label>
              </div>
            )}
          </div>

          {/* Hit Beam (Source -> Target on Contact) */}
          <div className="space-y-3 rounded-xl border border-stone-200/90 bg-stone-50/70 p-3.5 dark:border-stone-800 dark:bg-stone-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-sky-500" aria-hidden="true" />
                <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                  {__t("Hit Beam (Source to Target)")}
                </span>
                <code className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                  scripts.contact_aura.beam
                </code>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100">
                <input
                  type="checkbox"
                  checked={bm.enabled}
                  onChange={(e) => patchBeam({ enabled: e.target.checked })}
                  className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                />
                <span>{bm.enabled ? __t('Enabled') : __t('Enable Hit Beam')}</span>
              </label>
            </div>

            {bm.enabled && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <TooltipLabel
                      label={__t("Beam Path")}
                      code="beam.path"
                      desc={__t("Shape of the beam drawn from aura source to struck target.")}
                    />
                    <div className="grid grid-cols-3 gap-1 rounded-lg border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-900">
                      {(
                        [
                          { id: 'straight', label: 'Straight' },
                          { id: 'arc', label: 'Arc' },
                          { id: 'jagged', label: 'Jagged' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patchBeam({ path: opt.id as BeamPathKind })}
                          className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            bm.path === opt.id
                              ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                              : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                          }`}
                        >
                          {__t(opt.label)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <TooltipLabel
                      label={__t("Texture Style")}
                      code="beam.sprite"
                      desc={__t("Shared wfws.sdk beam texture family.")}
                    />
                    <div className="grid grid-cols-3 gap-1 rounded-lg border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-900">
                      {(
                        [
                          { id: 'classic', label: 'Classic' },
                          { id: 'soft', label: 'Soft' },
                          { id: 'plasma', label: 'Plasma' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patchBeam({ artStyle: opt.id as BeamArtStyle })}
                          className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            bm.artStyle === opt.id
                              ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                              : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                          }`}
                        >
                          {__t(opt.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  <div>
                    <TooltipLabel label={__t("Arc Points")} code="beam.points" desc={__t("Polyline vertex count along the bolt (2..32).")} />
                    <UnitNumberInput min={2} max={32} step={1} value={bm.points} onChange={(e) => patchBeam({ points: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Jagged Noise")} code="beam.noise" desc={__t("Peak lateral kink displacement in pixels.")} />
                    <UnitNumberInput min={0} max={40} step={0.5} unit="px" value={bm.noise} onChange={(e) => patchBeam({ noise: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Arc Bulge")} code="beam.bulge" desc={__t("Midpoint perpendicular bow for Arc path in pixels.")} />
                    <UnitNumberInput min={-80} max={80} step={1} unit="px" value={bm.bulge} onChange={(e) => patchBeam({ bulge: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Reach Frames")} code="beam.grow" desc={__t("0 = instant full reach; >0 = semi-instant reach ticks.")} />
                    <UnitNumberInput min={0} max={20} step={1} unit="f" value={bm.growFrames} onChange={(e) => patchBeam({ growFrames: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Hold Frames")} code="beam.hold" desc={__t("Full-brightness frames held on target.")} />
                    <UnitNumberInput min={0} max={40} step={1} unit="f" value={bm.holdFrames} onChange={(e) => patchBeam({ holdFrames: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Fade Frames")} code="beam.fade" desc={__t("Frames over which the beam fades out.")} />
                    <UnitNumberInput min={1} max={60} step={1} unit="f" value={bm.fadeFrames} onChange={(e) => patchBeam({ fadeFrames: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Core Width")} code="beam.core_w" desc={__t("Inner core ribbon width in pixels.")} />
                    <UnitNumberInput min={1} max={30} step={0.5} unit="px" value={bm.coreWidth} onChange={(e) => patchBeam({ coreWidth: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Glow Width")} code="beam.glow_w" desc={__t("Outer additive glow ribbon width (0 disables).")} />
                    <UnitNumberInput min={0} max={60} step={0.5} unit="px" value={bm.glowWidth} onChange={(e) => patchBeam({ glowWidth: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Glow Alpha")} code="beam.glow_alpha" desc={__t("Glow pass brightness multiplier (0..1).")} />
                    <UnitNumberInput min={0} max={1} step={0.05} value={bm.glowAlpha} onChange={(e) => patchBeam({ glowAlpha: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t("Beam Colour")} code="beam.r,g,b" desc={__t("Additive tint colour for the beam core and glow.")} />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={bm.color}
                        onChange={(e) => patchBeam({ color: e.target.value })}
                        className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-stone-200 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-900"
                      />
                      <span className="font-mono text-[11px] text-stone-600 dark:text-stone-400">{bm.color}</span>
                    </div>
                  </div>
                  <div>
                    <TooltipLabel label={__t("Depth Band")} code="beam.depth" desc={__t("Render depth layer for hit beams.")} />
                    <select
                      value={bm.depth}
                      onChange={(e) => patchBeam({ depth: e.target.value as BeamDepthBand })}
                      className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                    >
                      <option value="OBJECTS">{__t("Objects layer")}</option>
                      <option value="EFFECTS">{__t("Effects layer")}</option>
                      <option value="FRONT">{__t("Front layer")}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      { key: 'rainbow', label: 'Rainbow cycle' },
                      { key: 'flicker', label: 'Flicker / crackle' },
                      { key: 'tipOrb', label: 'Tip orb flash' },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
                    >
                      <input
                        type="checkbox"
                        checked={bm[item.key]}
                        onChange={(e) => patchBeam({ [item.key]: e.target.checked })}
                        className="rounded border-stone-300 text-forge-600 focus:ring-forge-500"
                      />
                      <span>{__t(item.label)}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
