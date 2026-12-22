import React from 'react';
import { AlertTriangle, CornerDownRight, Flame, Sparkles, Volume2 } from 'lucide-react';
import type {
  BurstGlowConfig,
  CollisionEffectConfig,
  CollisionScope,
  ExplosionEffectConfig,
  ExplosionFireSpawnConfig,
  ExplosionPreset,
  WeaponProject,
} from '../types/weapon';
import {
  DEFAULT_COLLISION_IMPACT,
  mergeCollisionEffectConfig,
  mergeCollisionImpactConfig,
  supportsCollisionEffect,
} from '../data/collisionEffects';
import { EXPLOSION_PRESETS } from '../data/explosionPresets';
import { DEFAULT_BURST_GLOW } from '../data/beam';
import { ExplosionPreview } from './ExplosionPreview';
import { NumberInput, UnitNumberInput } from './NumberInput';
import { SectionHeader, SubSectionTitle, TooltipLabel, buildTooltip } from './RecordEditor';
import { TARGET_WORMBENCH_1_0 } from '../data/targetVersion';
import { t as __t } from '../i18n';

interface Props {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
  hidePreview?: boolean;
  onOpenExplosionTab?: () => void;
}

const inputClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';
const selectClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

const BOUNCE_PRESETS: Exclude<ExplosionPreset, 'poison'>[] = ['ember', 'pyro', 'electric'];

export const ImpactCard: React.FC<Props> = ({
  project,
  onChange,
  hidePreview = false,
  onOpenExplosionTab,
}) => {
  const supported = supportsCollisionEffect(project);
  const cfg = mergeCollisionEffectConfig(project.collisionEffect);
  const impact = cfg.impact;

  const patchCfg = (patch: Partial<CollisionEffectConfig>) => {
    onChange({
      collisionEffect: mergeCollisionEffectConfig({ ...cfg, ...patch }),
    });
  };

  const patchImpact = (patch: Partial<ExplosionEffectConfig>) => {
    patchCfg({
      impact: mergeCollisionImpactConfig({ ...impact, ...patch }),
    });
  };

  if (!supported) {
    return (
      <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-950/60 dark:text-stone-400">
        <div className="font-semibold text-stone-900 dark:text-stone-100">
          {__t('Impact effects require a slot-owned missile')}
        </div>
        <p>
          {__t(
            'Attach bounce physics, per-bounce bursts, and bounce-limited explosions to Power projectiles, fused Drop missiles, Fire Sequence missiles, or Air Strikes with a Missile payload.',
          )}
        </p>
      </div>
    );
  }

  const missingFuseWithUnlimited =
    cfg.enabled &&
    cfg.scope !== 'clusters' &&
    cfg.limit === 0 &&
    (!project.body.fuse || (project.body.fuse_time_ms ?? 0) <= 0);
  const clustersZeroPower =
    cfg.enabled &&
    cfg.spawnClusters.enabled &&
    ((project.body.clustlet?.damage ?? 0) <= 0 || (project.body.clustlet?.power ?? 0) <= 0);
  const soundMode = typeof impact.sound === 'number' ? 'id' : impact.sound;

  return (
    <div className="space-y-5">
      <SectionHeader
        title={__t('Impact & Custom Bounce')}
        code="wa.on.missile_contact"
        icon={<CornerDownRight className="h-4 w-4 text-forge-500" aria-hidden="true" />}
        desc={__t(
          'Custom bounce restitution, per-bounce bursts/clusters, and bounce-limited detonation driven by wa.on.missile_contact.',
        )}
        right={
          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
              cfg.enabled
                ? 'border-forge-400/70 bg-forge-50/70 dark:border-forge-600/60 dark:bg-forge-950/35'
                : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800/80 dark:hover:border-stone-600'
            }`}
          >
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => patchCfg({ enabled: e.target.checked })}
              className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
            />
            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
              {cfg.enabled ? __t('Enabled') : __t('Enable Impact')}
            </span>
          </label>
        }
      />

      {!cfg.enabled ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-dashed border-stone-300/90 bg-stone-50/70 p-3.5 text-xs text-stone-600 dark:border-stone-700/80 dark:bg-stone-950/50 dark:text-stone-400">
          <CornerDownRight className="mt-0.5 h-4 w-4 shrink-0 text-forge-500" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold text-stone-900 dark:text-stone-100">
              {__t('Custom bounce behaviour and per-impact FX')}
            </div>
            <p>
              {__t(
                'Enable to reflect reliably off walls, ceilings, worms, and objects, spawn bursts/fire/clusters on each bounce, and detonate on the Nth contact.',
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* 1. Applies To */}
          <div>
            <TooltipLabel
              label={__t('Applies To')}
              code="IMPACT.scope"
              desc={__t(
                'Which missiles get custom bounce handling and per-bounce FX: the primary round, its cluster bits, or both.',
              )}
            />
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
              {(
                [
                  { id: 'main', label: 'Main Round' },
                  { id: 'clusters', label: 'Cluster Bits' },
                  { id: 'both', label: 'Every Part' },
                ] as const satisfies readonly { id: CollisionScope; label: string }[]
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => patchCfg({ scope: option.id })}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cfg.scope === option.id
                      ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                      : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                  }`}
                >
                  {__t(option.label)}
                </button>
              ))}
            </div>
            {cfg.scope !== 'main' && project.burst !== 'clusters' && (
              <p className="mt-1.5 flex items-start gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {__t(
                    'Burst is not set to Clusters in the Record tab; cluster-bit overrides only apply when the weapon bursts into clusters (or via bounce clusters).',
                  )}
                </span>
              </p>
            )}
          </div>

          {/* 2. Bounces & Triggers */}
          <div className="space-y-3.5 rounded-xl border border-stone-200/90 bg-stone-50/50 p-4 dark:border-stone-800 dark:bg-stone-950/35">
            <SubSectionTitle
              title={__t('Bounces & Contact Limit')}
              code="max_bounces / IMPACT"
              desc={__t(
                'Sets native bounce action, contact_sides = 31, and custom normal reflection from ev.nx / ev.ny.',
              )}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <TooltipLabel
                  label={__t('Explode on Contact')}
                  code="max_bounces"
                  desc={__t(
                    'Contact number that detonates the round (e.g. 5 means 4 bounces and explode on the 5th touch). 0 keeps fuse-only timing.',
                  )}
                  htmlFor="impact-limit"
                />
                <UnitNumberInput
                  id="impact-limit"
                  min={0}
                  max={50}
                  step={1}
                  value={cfg.limit}
                  onChange={(e) => patchCfg({ limit: Number(e.target.value) })}
                  unit={cfg.limit === 0 ? 'fuse' : 'hit'}
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t('Keep Speed')}
                  code="IMPACT.keep"
                  desc={__t('Restitution percentage applied along the reflected surface normal.')}
                  htmlFor="impact-keep"
                />
                <UnitNumberInput
                  id="impact-keep"
                  min={0}
                  max={200}
                  step={1}
                  value={cfg.keepSpeedPct}
                  onChange={(e) => patchCfg({ keepSpeedPct: Number(e.target.value) })}
                  unit="%"
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t('Min Bounce Speed')}
                  code="IMPACT.min_speed"
                  desc={__t(
                    'Incoming speed threshold (px/frame). Contacts slower than this settle cleanly instead of bouncing forever.',
                  )}
                  htmlFor="impact-min-speed"
                />
                <UnitNumberInput
                  id="impact-min-speed"
                  min={0}
                  max={20}
                  step={0.05}
                  value={cfg.minSpeed}
                  onChange={(e) => patchCfg({ minSpeed: Number(e.target.value) })}
                  unit="px/f"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <TooltipLabel
                label={__t('Contacts That Count')}
                code="IMPACT.land / worms / objects"
                desc={__t(
                  'Which obstacles trigger reflection and bounce FX. Note: worm/object hits reflect and fire FX, while WA native bounce limits are primarily terrain-driven.',
                )}
              />
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { key: 'land', label: 'Terrain (Land)' },
                    { key: 'worms', label: 'Worms' },
                    { key: 'objects', label: 'Objects (Crates / Mines / Oil / Actors)' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      cfg.triggers[item.key]
                        ? 'border-forge-400/70 bg-forge-50/70 text-stone-900 dark:border-forge-600/60 dark:bg-forge-950/35 dark:text-stone-100'
                        : 'border-stone-200 bg-white text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={cfg.triggers[item.key]}
                      onChange={(e) =>
                        patchCfg({
                          triggers: { ...cfg.triggers, [item.key]: e.target.checked },
                        })
                      }
                      className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                    />
                    <span>{__t(item.label)}</span>
                  </label>
                ))}
              </div>
            </div>

            {missingFuseWithUnlimited && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300/80 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {__t(
                    'Contact Limit is 0 (fuse only) and Fuse is off in Physics: enable a Fuse timer or set Explode on Contact > 0 so the projectile can detonate.',
                  )}
                </span>
              </div>
            )}
          </div>

          {/* 3. Effect on Each Bounce */}
          <div className="space-y-4 rounded-xl border border-stone-200/90 bg-white p-4 dark:border-stone-800 dark:bg-stone-900/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SubSectionTitle
                title={__t('Effect on Each Bounce')}
                code="impact_fx -> fx.burst"
                desc={__t(
                  'Visual shockwave, optional fire particles, and positional sound spawned at every bounce before the final detonation.',
                )}
              />
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  impact.enabled
                    ? 'border-forge-400/70 bg-forge-50/70 text-stone-900 dark:border-forge-600/60 dark:bg-forge-950/35 dark:text-stone-100'
                    : 'border-stone-200 bg-white text-stone-600 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={impact.enabled}
                  onChange={(e) => patchImpact({ enabled: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Enable Bounce FX')}</span>
              </label>
            </div>

            {impact.enabled && (
              <div className={hidePreview ? 'space-y-4' : 'grid grid-cols-1 xl:grid-cols-2 gap-5 items-start'}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-0.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                      {__t('Presets:')}
                    </span>
                    {BOUNCE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        title={__t(EXPLOSION_PRESETS[preset].hint)}
                        onClick={() =>
                          patchImpact({
                            centerGlow: undefined,
                            rebufferAt: undefined,
                            rebufferMode: undefined,
                            shape: undefined,
                            style: undefined,
                            ...EXPLOSION_PRESETS[preset].patch,
                            preset,
                          })
                        }
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          impact.preset === preset
                            ? 'border-forge-500/70 bg-forge-50 text-forge-800 dark:border-forge-500/50 dark:bg-forge-950/40 dark:text-forge-200'
                            : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800'
                        }`}
                      >
                        {__t(EXPLOSION_PRESETS[preset].label)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => patchImpact({ ...DEFAULT_COLLISION_IMPACT, enabled: true })}
                      className="rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 cursor-pointer"
                    >
                      {__t('Crisp Bounce')}
                    </button>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/70 px-3 py-2 text-xs font-semibold text-stone-800 dark:border-stone-800 dark:bg-stone-950/40 dark:text-stone-200">
                    <input
                      type="checkbox"
                      checked={!!impact.rainbow}
                      onChange={(e) => patchImpact({ rainbow: e.target.checked, preset: 'custom' })}
                      className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                    />
                    <span>{__t('Rainbow')}</span>
                    <span className="text-[11px] font-normal text-stone-500 dark:text-stone-400">
                      {__t('cycle hue across the burst')}
                    </span>
                  </label>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <TooltipLabel
                        label={__t('Ring Colour')}
                        code="r, g, b"
                        desc={__t('RGB tint for the shockwave ring and center glow.')}
                        htmlFor="impact-color"
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          id="impact-color"
                          type="color"
                          value={/^#[0-9a-fA-F]{6}$/.test(impact.color) ? impact.color : '#6496dc'}
                          onChange={(e) => patchImpact({ color: e.target.value, preset: 'custom' })}
                          className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-stone-200 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-900"
                        />
                        <input
                          aria-label={__t('Impact colour hex')}
                          type="text"
                          value={impact.color}
                          onChange={(e) => patchImpact({ color: e.target.value, preset: 'custom' })}
                          spellCheck={false}
                          className={inputClass}
                        />
                      </div>
                    </div>

                    <div>
                      <TooltipLabel label={__t('Base Radius')} code="radius" htmlFor="impact-radius" />
                      <UnitNumberInput
                        id="impact-radius"
                        min={1}
                        max={400}
                        step={1}
                        unit="px"
                        value={impact.radius}
                        onChange={(e) => patchImpact({ radius: Number(e.target.value), preset: 'custom' })}
                      />
                    </div>

                    <div>
                      <TooltipLabel label={__t('Thickness')} code="thickness" htmlFor="impact-thickness" />
                      <UnitNumberInput
                        id="impact-thickness"
                        min={0.5}
                        max={80}
                        step={0.5}
                        unit="px"
                        value={impact.thickness}
                        onChange={(e) => patchImpact({ thickness: Number(e.target.value), preset: 'custom' })}
                      />
                    </div>

                    <div>
                      <TooltipLabel label={__t('Core Width')} code="core" htmlFor="impact-core" />
                      <UnitNumberInput
                        id="impact-core"
                        min={0}
                        max={80}
                        step={0.5}
                        unit="px"
                        value={impact.core ?? 0}
                        onChange={(e) => patchImpact({ core: Number(e.target.value), preset: 'custom' })}
                      />
                    </div>

                    <div>
                      <TooltipLabel label={__t('Jagged Noise')} code="noise" htmlFor="impact-noise" />
                      <UnitNumberInput
                        id="impact-noise"
                        min={0}
                        max={4}
                        step={0.05}
                        value={impact.noise}
                        onChange={(e) => patchImpact({ noise: Number(e.target.value), preset: 'custom' })}
                      />
                    </div>

                    <div>
                      <TooltipLabel label={__t('Fade Duration')} code="duration" htmlFor="impact-duration" />
                      <UnitNumberInput
                        id="impact-duration"
                        min={1}
                        max={120}
                        step={1}
                        unit="f"
                        value={impact.duration}
                        onChange={(e) => patchImpact({ duration: Number(e.target.value), preset: 'custom' })}
                      />
                    </div>

                    <div>
                      <TooltipLabel label={__t('Fade Step')} code="fade" htmlFor="impact-fade" />
                      <UnitNumberInput
                        id="impact-fade"
                        min={-2}
                        max={2}
                        step={0.05}
                        value={impact.fade}
                        onChange={(e) => patchImpact({ fade: Number(e.target.value), preset: 'custom' })}
                      />
                    </div>

                    <div>
                      <TooltipLabel label={__t('Growth Scale')} code="grow" htmlFor="impact-grow" />
                      <UnitNumberInput
                        id="impact-grow"
                        min={0}
                        max={10}
                        step={0.1}
                        unit="x"
                        value={impact.grow}
                        onChange={(e) => patchImpact({ grow: Number(e.target.value), preset: 'custom' })}
                      />
                    </div>

                    <div>
                      <TooltipLabel label={__t('Lifetime')} code="live" htmlFor="impact-live" />
                      <UnitNumberInput
                        id="impact-live"
                        min={1}
                        max={120}
                        step={1}
                        unit="f"
                        value={impact.live}
                        onChange={(e) => patchImpact({ live: Number(e.target.value), preset: 'custom' })}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <TooltipLabel label={__t('Texture Style')} code="style" />
                      <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                        {(['classic', 'soft', 'plasma'] as const).map((style) => (
                          <button
                            key={style}
                            type="button"
                            onClick={() => patchImpact({ style, preset: 'custom' })}
                            className={`rounded-lg px-2 py-1 text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                              (impact.style ?? 'classic') === style
                                ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                                : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                            }`}
                          >
                            {__t(style)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <TooltipLabel label={__t('Burst Shape')} code="shape" />
                      <div className="grid grid-cols-4 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                        {(
                          [
                            { id: 'ring', label: 'Ring' },
                            { id: 'star', label: 'Star' },
                            { id: 'spin_star', label: 'Spin' },
                            { id: 'none', label: 'Glow' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => patchImpact({ shape: opt.id, preset: 'custom' })}
                            className={`rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                              (impact.shape ?? 'ring') === opt.id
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

                  {/* Center Glow */}
                  {(() => {
                    const glow: BurstGlowConfig = impact.centerGlow ?? {
                      shape:
                        impact.shape === 'star' || impact.shape === 'spin_star'
                          ? impact.shape
                          : 'none',
                      scale: DEFAULT_BURST_GLOW.scale,
                      expand: DEFAULT_BURST_GLOW.expand,
                      spin: impact.spin ?? DEFAULT_BURST_GLOW.spin,
                      inner: DEFAULT_BURST_GLOW.inner,
                    };
                    const updateGlow = (patch: Partial<BurstGlowConfig>) =>
                      patchImpact({ centerGlow: { ...glow, ...patch }, preset: 'custom' });
                    return (
                      <div className="space-y-2 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/40">
                        <TooltipLabel label={__t('Center Glow')} code="glow" />
                        <div className="grid grid-cols-4 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                          {(
                            [
                              { id: 'none', label: 'Off' },
                              { id: 'orb', label: 'Orb' },
                              { id: 'star', label: 'Star' },
                              { id: 'spin_star', label: 'Spin Star' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateGlow({ shape: opt.id })}
                              className={`rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                glow.shape === opt.id
                                  ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                              }`}
                            >
                              {__t(opt.label)}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                      <input
                        type="checkbox"
                        checked={impact.smoke}
                        onChange={(e) => patchImpact({ smoke: e.target.checked, preset: 'custom' })}
                        className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                      />
                      <span>{__t('Add Smoke Cloud')}</span>
                    </label>
                    {!TARGET_WORMBENCH_1_0 && (
                      <label
                        title={buildTooltip('Spawns pure draw-only native WA explosion particles (tiered flashes, comic word, smoke rings, and embers) with no extra damage or crater.', 'wa_explosion')}
                        className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300"
                      >
                        <input
                          type="checkbox"
                          checked={!!impact.waExplosion}
                          onChange={(e) => patchImpact({ waExplosion: e.target.checked, preset: 'custom' })}
                          className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                        />
                        <span>{__t('WA Explosion Particles')}</span>
                      </label>
                    )}
                  </div>
                </div>

                <div className="space-y-4">
                  {!hidePreview && <ExplosionPreview config={impact} />}

                  <div className="space-y-3 rounded-xl border border-stone-200/90 bg-stone-50/50 p-4 dark:border-stone-800 dark:bg-stone-950/35">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Volume2 className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                        <TooltipLabel
                          label={__t('Bounce Sound')}
                          code="wa.sound.play"
                          desc={__t(
                            'Optional positional sound played at each bounce point via wa.sound.play({ x, y }, id).',
                          )}
                          htmlFor="impact-sound"
                        />
                      </div>
                      <select
                        id="impact-sound"
                        value={soundMode}
                        onChange={(e) => {
                          const value = e.target.value;
                          if (value === 'default' || value === 'none') patchImpact({ sound: value });
                          else patchImpact({ sound: typeof impact.sound === 'number' ? impact.sound : 69 });
                        }}
                        className={selectClass}
                      >
                        <option value="none">{__t('Silent (use record bounce sound)')}</option>
                        <option value="default">{__t('PX Random 69-71')}</option>
                        <option value="id">{__t('Sound ID...')}</option>
                      </select>
                      {soundMode === 'id' && (
                        <NumberInput
                          aria-label={__t('Impact sound id')}
                          min={0}
                          value={typeof impact.sound === 'number' ? impact.sound : 69}
                          onChange={(e) => patchImpact({ sound: Number(e.target.value) })}
                          className={inputClass}
                        />
                      )}
                    </div>

                    {(() => {
                      const fire: ExplosionFireSpawnConfig = impact.fireSpawn ?? {
                        enabled: false,
                        count: 4,
                        durationMs: 2000,
                        damage: 1,
                        upPower: 40,
                        vy: -3,
                      };
                      const updateFire = (patch: Partial<ExplosionFireSpawnConfig>) =>
                        patchImpact({ fireSpawn: { ...fire, ...patch } });
                      return (
                        <div className="space-y-2.5 border-t border-stone-200/80 pt-3 dark:border-stone-800/80">
                          <label
                            title={buildTooltip(
                              'Spawn engine flames on each bounce using wa.fire.spawn.',
                              'wa.fire.spawn',
                            )}
                            className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300"
                          >
                            <Flame className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                            <input
                              type="checkbox"
                              checked={fire.enabled}
                              onChange={(e) => updateFire({ enabled: e.target.checked })}
                              className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                            />
                            <span>{__t('Spawn Fire on Each Bounce (wa.fire.spawn)')}</span>
                          </label>
                          {fire.enabled && (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                              <div>
                                <TooltipLabel label={__t('Flames')} code="count" htmlFor="impact-fire-count" />
                                <NumberInput
                                  id="impact-fire-count"
                                  min={1}
                                  max={30}
                                  value={fire.count}
                                  onChange={(e) => updateFire({ count: Number(e.target.value) })}
                                  className={inputClass}
                                />
                              </div>
                              <div>
                                <TooltipLabel label={__t('Duration')} code="duration" htmlFor="impact-fire-dur" />
                                <UnitNumberInput
                                  id="impact-fire-dur"
                                  min={200}
                                  max={15000}
                                  step={100}
                                  unit="ms"
                                  value={fire.durationMs}
                                  onChange={(e) => updateFire({ durationMs: Number(e.target.value) })}
                                />
                              </div>
                              <div>
                                <TooltipLabel label={__t('Damage')} code="damage" htmlFor="impact-fire-dmg" />
                                <NumberInput
                                  id="impact-fire-dmg"
                                  min={0}
                                  max={100}
                                  value={fire.damage}
                                  onChange={(e) => updateFire({ damage: Number(e.target.value) })}
                                  className={inputClass}
                                />
                              </div>
                              <div>
                                <TooltipLabel label={__t('Upward Scatter')} code="upPower" htmlFor="impact-fire-up" />
                                <NumberInput
                                  id="impact-fire-up"
                                  min={1}
                                  max={300}
                                  value={fire.upPower}
                                  onChange={(e) => updateFire({ upPower: Number(e.target.value) })}
                                  className={inputClass}
                                />
                              </div>
                              <div>
                                <TooltipLabel label={__t('Vertical Launch')} code="vy" htmlFor="impact-fire-vy" />
                                <UnitNumberInput
                                  id="impact-fire-vy"
                                  min={-20}
                                  max={10}
                                  step={0.5}
                                  unit="px/f"
                                  value={fire.vy}
                                  onChange={(e) => updateFire({ vy: Number(e.target.value) })}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 4. Clusters on Each Bounce */}
          <div className="space-y-3 rounded-xl border border-stone-200/90 bg-stone-50/50 p-4 dark:border-stone-800 dark:bg-stone-950/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SubSectionTitle
                title={__t('Clusters on Each Bounce')}
                code="impact_clusters -> wa.weapons.launch"
                desc={__t(
                  'Throws cluster fragments at each main-round bounce using the Clusters configuration from the Record tab.',
                )}
              />
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100">
                <input
                  type="checkbox"
                  checked={cfg.spawnClusters.enabled}
                  onChange={(e) =>
                    patchCfg({
                      spawnClusters: { ...cfg.spawnClusters, enabled: e.target.checked },
                    })
                  }
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Throw Clusters')}</span>
              </label>
            </div>

            {cfg.spawnClusters.enabled && (
              <div className="space-y-2.5">
                <div className="max-w-xs">
                  <TooltipLabel
                    label={__t('Clusters per Bounce')}
                    code="IMPACT.cluster_count"
                    desc={__t(
                      'How many cluster fragments each main-round bounce launches (1..40). Cluster bits themselves never spawn more clusters.',
                    )}
                    htmlFor="impact-cluster-count"
                  />
                  <UnitNumberInput
                    id="impact-cluster-count"
                    min={1}
                    max={40}
                    step={1}
                    value={cfg.spawnClusters.count}
                    onChange={(e) =>
                      patchCfg({
                        spawnClusters: { ...cfg.spawnClusters, count: Number(e.target.value) },
                      })
                    }
                    unit="bits"
                  />
                </div>
                {clustersZeroPower && (
                  <p className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {__t(
                        'Cluster bit Damage or Launch Power is 0 in Record -> Explodes Into. Raise them there so bounce clusters deal damage and spread.',
                      )}
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 5. Final explosion link */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200/80 bg-sky-50/60 px-4 py-3 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>
                {__t(
                  'The final detonation on the limit contact uses WA and the Explosion Burst tab (including Replace Game Blast and final clusters).',
                )}
              </span>
            </div>
            {onOpenExplosionTab && (
              <button
                type="button"
                onClick={onOpenExplosionTab}
                className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200 dark:hover:bg-sky-900 cursor-pointer"
              >
                {__t('Open Explosion Burst')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
