import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Flame,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  ArmageddonConfig,
  ArmageddonPayloadSlot,
  ArmageddonPayloadSource,
  WeaponProject,
} from '../types/weapon';
import {
  ARMAGEDDON_MAX_CONCURRENT_BEAMS,
  ARMAGEDDON_MAX_PAYLOADS,
  ARMAGEDDON_PRESETS,
  ARMAGEDDON_STOCK_MINE_ID,
  DEFAULT_ARMAGEDDON_BEAM_RULES,
  DEFAULT_ARMAGEDDON_MINE_RULES,
  classifyArmageddonSlot,
  classifyArmageddonWeapon,
  createDefaultPayloadSlot,
  mergeArmageddonConfig,
  payloadShares,
} from '../data/armageddon';
import { STOCK_WEAPONS } from '../data/stockWeapons';
import { NumberInput } from './NumberInput';
import { t as __t } from '../i18n';

interface ArmageddonCardProps {
  project: WeaponProject;
  bundleWeapons?: WeaponProject[];
  onChange: (patch: Partial<WeaponProject>) => void;
}

const inputClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';
const selectClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';
const labelClass = 'mb-1 block text-[11px] font-semibold text-stone-700 dark:text-stone-300';

const SLOT_COLORS = ['#f97316', '#0ea5e9', '#a855f7'];

const STOCK_ARMAGEDDON_TARGETS = [
  ...STOCK_WEAPONS.filter((w) => w.family === 'missile').map((w) => ({
    id: `stock.${w.id}`,
    label: `${w.name} (Missile)`,
  })),
  { id: ARMAGEDDON_STOCK_MINE_ID, label: 'Mine (Minegeddon)' },
];

const AngleConePreview: React.FC<{ fromDeg: number; toDeg: number }> = ({ fromDeg, toDeg }) => {
  const cx = 110;
  const cy = 14;
  const r = 74;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const pt = (d: number) => ({
    x: cx + Math.sin(toRad(d)) * r,
    y: cy + Math.cos(toRad(d)) * r,
  });
  const lo = Math.min(fromDeg, toDeg);
  const hi = Math.max(fromDeg, toDeg);
  const p1 = pt(lo);
  const p2 = pt(hi);
  const largeArc = hi - lo > 180 ? 1 : 0;
  const sectorPath =
    hi - lo >= 0.5
      ? `M ${cx} ${cy} L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${r} ${r} 0 ${largeArc} 0 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} Z`
      : '';

  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-stone-200 bg-stone-50/80 p-2 dark:border-stone-700/70 dark:bg-stone-950/40">
      <svg viewBox="0 0 220 98" className="h-24 w-full max-w-[220px]" aria-label={__t('Launch angle cone preview')}>
        <line x1={cx - 88} y1={cy} x2={cx + 88} y2={cy} stroke="currentColor" strokeOpacity={0.2} strokeWidth={1} />
        <line
          x1={cx}
          y1={cy}
          x2={cx}
          y2={cy + r}
          stroke="currentColor"
          strokeOpacity={0.35}
          strokeDasharray="3 3"
          strokeWidth={1}
        />
        {sectorPath ? (
          <path d={sectorPath} fill="#f97316" fillOpacity={0.22} stroke="#f97316" strokeWidth={1.5} />
        ) : (
          <line x1={cx} y1={cy} x2={p1.x} y2={p1.y} stroke="#f97316" strokeWidth={2} />
        )}
        <circle cx={cx} cy={cy} r={3} fill="#f97316" />
        <text x={cx} y={96} textAnchor="middle" className="fill-stone-500 text-[9px] font-mono">
          {__t('0° (down) | {lo}° to {hi}°', { lo, hi })}
        </text>
      </svg>
    </div>
  );
};

export const ArmageddonCard: React.FC<ArmageddonCardProps> = ({
  project,
  bundleWeapons = [],
  onChange,
}) => {
  const cfg = useMemo(() => mergeArmageddonConfig(project.armageddon), [project.armageddon]);
  const siblings = useMemo(
    () => bundleWeapons.filter((w) => w.id !== project.id),
    [bundleWeapons, project.id],
  );
  const shares = useMemo(() => payloadShares(cfg.payloads), [cfg.payloads]);
  const [audioOpen, setAudioOpen] = useState(false);

  const commit = (patch: Partial<ArmageddonConfig>) => {
    const next = mergeArmageddonConfig({ ...cfg, ...patch });
    onChange({ armageddon: next });
  };

  const updateSlot = (index: number, patch: Partial<ArmageddonPayloadSlot>) => {
    const nextPayloads = cfg.payloads.map((slot, i) => (i === index ? { ...slot, ...patch } : slot));
    commit({ payloads: nextPayloads });
  };

  const setSlotSource = (index: number, source: ArmageddonPayloadSource) => {
    let weaponId = '';
    if (source === 'stock') {
      weaponId = 'stock.bazooka';
    } else if (source === 'bundle') {
      weaponId = siblings[0]?.id ?? '';
    }
    updateSlot(index, {
      source,
      weaponId,
      mineRules: source === 'stock' && weaponId === ARMAGEDDON_STOCK_MINE_ID ? { ...DEFAULT_ARMAGEDDON_MINE_RULES } : undefined,
      beamRules: undefined,
    });
  };

  const addSlot = () => {
    if (cfg.payloads.length >= ARMAGEDDON_MAX_PAYLOADS) return;
    const nextId = `slot-${Date.now()}-${cfg.payloads.length + 1}`;
    const defaultSource: ArmageddonPayloadSource = siblings.length > 0 ? 'bundle' : 'stock';
    const defaultWeapon = defaultSource === 'bundle' ? (siblings[0]?.id ?? '') : 'stock.grenade';
    commit({
      payloads: [...cfg.payloads, createDefaultPayloadSlot(nextId, defaultSource, defaultWeapon, 50)],
    });
  };

  const removeSlot = (index: number) => {
    if (cfg.payloads.length <= 1) return;
    commit({ payloads: cfg.payloads.filter((_, i) => i !== index) });
  };

  const applyPreset = (patch: Partial<ArmageddonConfig>) => {
    commit({ enabled: true, ...patch });
  };

  const isMeteorDonor = project.fireType === 'special' && Number(project.specialSubtype) === 24;

  return (
    <div className="space-y-4 rounded-xl border border-forge-200/80 bg-white/90 p-4 shadow-xs dark:border-forge-900/50 dark:bg-stone-900/80">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-forge-500" aria-hidden="true" />
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              {__t('Custom Armageddon (Lua Takeover)')}
            </h3>
            <code className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] text-stone-600 dark:bg-stone-800 dark:text-stone-300">
              wfws_armageddon
            </code>
          </div>
          <p className="max-w-2xl text-[11px] leading-relaxed text-stone-600 dark:text-stone-400">
            {__t(
              'Replaces native rain with a lockstep WormBench 1.1 Lua scheduler supporting custom counts, launch angle cones, up to 3 weighted payloads (missiles, Minegeddon, and orbital sky beams), and FIFO beam queueing at 24 concurrent beams.',
            )}
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100">
          <input
            type="checkbox"
            checked={cfg.enabled}
            onChange={(e) => commit({ enabled: e.target.checked })}
            className="h-3.5 w-3.5 accent-forge-500"
          />
          {__t(cfg.enabled ? 'Enabled' : 'Enable Takeover')}
        </label>
      </div>

      {!cfg.enabled ? (
        <div className="rounded-lg border border-dashed border-stone-200 bg-stone-50/70 px-3 py-2 text-[11px] text-stone-600 dark:border-stone-700 dark:bg-stone-950/30 dark:text-stone-400">
          {isMeteorDonor
            ? __t('Using native WA Armageddon rain (100 meteors, 166 ms + jitter, -45 to +45 deg). Enable takeover to customize count, angles, Minegeddon, sky beams, or weighted bundle weapons.')
            : __t('Enable takeover to turn this scripted turn utility into a Custom Armageddon launcher.')}
        </div>
      ) : (
        <div className="space-y-5 border-t border-stone-200/80 pt-4 dark:border-stone-800">
          {/* Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold text-stone-500 dark:text-stone-400">
              {__t('Presets')}:
            </span>
            {ARMAGEDDON_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={__t(preset.desc)}
                onClick={() => applyPreset(preset.patch)}
                className="rounded-md border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-700 transition hover:border-forge-400 hover:bg-forge-50 hover:text-forge-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:border-forge-600 dark:hover:bg-forge-950/40"
              >
                {__t(preset.label)}
              </button>
            ))}
          </div>

          {/* Barrage & Launch Cone */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_230px]">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label className={labelClass}>{__t('Drop Count')}</label>
                <NumberInput
                  min={1}
                  max={300}
                  value={cfg.count}
                  onChange={(e) => commit({ count: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Interval (ms)')}</label>
                <NumberInput
                  min={20}
                  max={2000}
                  step={10}
                  value={cfg.intervalMs}
                  onChange={(e) => commit({ intervalMs: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Jitter (ms)')}</label>
                <NumberInput
                  min={0}
                  max={1000}
                  step={10}
                  value={cfg.intervalJitterMs}
                  onChange={(e) => commit({ intervalJitterMs: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Start Delay (ms)')}</label>
                <NumberInput
                  min={0}
                  max={10000}
                  step={50}
                  value={cfg.startDelayMs ?? 0}
                  onChange={(e) => commit({ startDelayMs: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Spawn Height (px)')}</label>
                <NumberInput
                  min={64}
                  max={1500}
                  step={16}
                  value={cfg.spawnHeight}
                  onChange={(e) => commit({ spawnHeight: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Horizontal Margin (px)')}</label>
                <NumberInput
                  min={0}
                  max={600}
                  step={16}
                  value={cfg.marginX ?? 0}
                  onChange={(e) => commit({ marginX: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Speed (px/frame)')}</label>
                <NumberInput
                  min={1}
                  max={60}
                  step={0.5}
                  value={cfg.speed}
                  onChange={(e) => commit({ speed: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Speed Variation')}</label>
                <NumberInput
                  min={0}
                  max={30}
                  step={0.5}
                  value={cfg.speedVariation}
                  onChange={(e) => commit({ speedVariation: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Angle From (deg)')}</label>
                <NumberInput
                  min={-75}
                  max={75}
                  value={cfg.angleFromDeg}
                  onChange={(e) => commit({ angleFromDeg: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>{__t('Angle To (deg)')}</label>
                <NumberInput
                  min={-75}
                  max={75}
                  value={cfg.angleToDeg}
                  onChange={(e) => commit({ angleToDeg: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
            </div>
            <AngleConePreview fromDeg={cfg.angleFromDeg} toDeg={cfg.angleToDeg} />
          </div>

          {/* Weighted Payloads */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-sky-500" aria-hidden="true" />
                <h4 className="text-xs font-bold uppercase tracking-wide text-stone-700 dark:text-stone-300">
                  {__t('Falling Weapon Records')} ({cfg.payloads.length}/{ARMAGEDDON_MAX_PAYLOADS})
                </h4>
              </div>
              <button
                type="button"
                disabled={cfg.payloads.length >= ARMAGEDDON_MAX_PAYLOADS}
                onClick={addSlot}
                className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {__t('Add Payload')}
              </button>
            </div>

            {/* Proportion Bar */}
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
              {cfg.payloads.map((slot, i) => (
                <div
                  key={slot.id}
                  style={{
                    width: `${shares[i] ?? 0}%`,
                    backgroundColor: SLOT_COLORS[i % SLOT_COLORS.length],
                  }}
                  title={`Slot ${i + 1}: ${(shares[i] ?? 0).toFixed(1)}%`}
                />
              ))}
            </div>

            <div className="space-y-3">
              {cfg.payloads.map((slot, i) => {
                const cls = classifyArmageddonSlot(slot, siblings);
                const share = shares[i] ?? 0;
                const mine = slot.mineRules ?? DEFAULT_ARMAGEDDON_MINE_RULES;
                const beam = slot.beamRules ?? DEFAULT_ARMAGEDDON_BEAM_RULES;
                const isUnsupported = cls.kind === 'unsupported';

                return (
                  <div
                    key={slot.id}
                    className="space-y-2.5 rounded-lg border border-stone-200 bg-stone-50/70 p-3 dark:border-stone-700/80 dark:bg-stone-950/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: SLOT_COLORS[i % SLOT_COLORS.length] }}
                        />
                        <span className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                          {__t('Payload')} {i + 1}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isUnsupported
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              : cls.kind === 'beam'
                                ? 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                                : cls.kind === 'mine'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300'
                          }`}
                        >
                          {__t(cls.label)}
                        </span>
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-stone-600 shadow-xs dark:bg-stone-900 dark:text-stone-300">
                          {share.toFixed(1)}%
                        </span>
                      </div>
                      {cfg.payloads.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeSlot(i)}
                          className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          title={__t('Remove payload')}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                      <div>
                        <label className={labelClass}>{__t('Source')}</label>
                        <select
                          value={slot.source}
                          onChange={(e) => setSlotSource(i, e.target.value as ArmageddonPayloadSource)}
                          className={selectClass}
                        >
                          <option value="meteor">{__t("This Weapon's Meteor")}</option>
                          <option value="bundle">{__t('Select a weapon from this bundle')}</option>
                          <option value="stock">{__t('Stock Weapon')}</option>
                        </select>
                      </div>

                      <div className="sm:col-span-1">
                        <label className={labelClass}>{__t('Weapon')}</label>
                        {slot.source === 'meteor' ? (
                          <div className="rounded-lg border border-stone-200 bg-stone-100/70 px-2.5 py-1.5 text-xs text-stone-600 dark:border-stone-700 dark:bg-stone-800/70 dark:text-stone-300">
                            {isMeteorDonor ? __t('armageddon.meteor') : __t('Default meteor projectile')}
                          </div>
                        ) : slot.source === 'stock' ? (
                          <select
                            value={slot.weaponId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              updateSlot(i, {
                                weaponId: nextId,
                                mineRules:
                                  nextId === ARMAGEDDON_STOCK_MINE_ID
                                    ? slot.mineRules ?? { ...DEFAULT_ARMAGEDDON_MINE_RULES }
                                    : undefined,
                              });
                            }}
                            className={selectClass}
                          >
                            {STOCK_ARMAGEDDON_TARGETS.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            value={slot.weaponId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              const target = siblings.find((w) => w.id === nextId);
                              const targetKind = target ? classifyArmageddonWeapon(target).kind : 'unsupported';
                              updateSlot(i, {
                                weaponId: nextId,
                                mineRules:
                                  targetKind === 'mine'
                                    ? slot.mineRules ?? { ...DEFAULT_ARMAGEDDON_MINE_RULES }
                                    : undefined,
                                beamRules:
                                  targetKind === 'beam'
                                    ? slot.beamRules ?? { ...DEFAULT_ARMAGEDDON_BEAM_RULES }
                                    : undefined,
                              });
                            }}
                            className={selectClass}
                          >
                            {siblings.length === 0 ? (
                              <option value="">{__t('No other weapons in this bundle')}</option>
                            ) : (
                              <>
                                {!slot.weaponId && <option value="">{__t('Pick a bundle weapon...')}</option>}
                                {siblings.map((w) => {
                                  const wCls = classifyArmageddonWeapon(w);
                                  return (
                                    <option key={w.id} value={w.id}>
                                      {w.name} [{wCls.label}]
                                    </option>
                                  );
                                })}
                              </>
                            )}
                          </select>
                        )}
                      </div>

                      <div>
                        <label className={labelClass}>{__t('Weight')}</label>
                        <NumberInput
                          min={0}
                          max={1000}
                          value={slot.weight}
                          onChange={(e) => updateSlot(i, { weight: Number(e.target.value) })}
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <label className={labelClass}>{__t('Speed Scale (x)')}</label>
                        <NumberInput
                          min={0.1}
                          max={3}
                          step={0.1}
                          value={slot.speedScale ?? 1}
                          onChange={(e) => updateSlot(i, { speedScale: Number(e.target.value) })}
                          className={inputClass}
                        />
                      </div>
                    </div>

                    {/* Missile overrides */}
                    {cls.kind === 'missile' && (
                      <div className="grid grid-cols-2 gap-2.5 border-t border-stone-200/70 pt-2 sm:grid-cols-4 dark:border-stone-800">
                        <div>
                          <label className={labelClass}>{__t('Override Power (optional)')}</label>
                          <input
                            type="number"
                            min={0}
                            max={200}
                            placeholder={__t('Inherited')}
                            value={slot.overridePower ?? ''}
                            onChange={(e) =>
                              updateSlot(i, {
                                overridePower: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className={labelClass}>{__t('Override Fuse ms (optional)')}</label>
                          <input
                            type="number"
                            min={0}
                            max={60000}
                            step={50}
                            placeholder={__t('Inherited')}
                            value={slot.overrideFuse ?? ''}
                            onChange={(e) =>
                              updateSlot(i, {
                                overrideFuse: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className={labelClass} title={__t('Applies to cluster-burst payloads (clusters.count)')}>
                            {__t('Cluster Count (optional)')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={50}
                            placeholder={__t('Inherited')}
                            value={slot.overrideClusterCount ?? ''}
                            onChange={(e) =>
                              updateSlot(i, {
                                overrideClusterCount: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className={labelClass} title={__t('Applies to cluster-burst payloads (clusters.bit.explosion.power)')}>
                            {__t('Cluster Power (optional)')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={200}
                            placeholder={__t('Inherited')}
                            value={slot.overrideClusterPower ?? ''}
                            onChange={(e) =>
                              updateSlot(i, {
                                overrideClusterPower: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className={labelClass} title={__t('Applies to cluster-burst payloads (clusters.bit.fuse)')}>
                            {__t('Cluster Fuse ms (optional)')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={60000}
                            step={50}
                            placeholder={__t('Inherited')}
                            value={slot.overrideClusterFuse ?? ''}
                            onChange={(e) =>
                              updateSlot(i, {
                                overrideClusterFuse: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className={inputClass}
                          />
                        </div>
                      </div>
                    )}

                    {/* Minegeddon rules */}
                    {cls.kind === 'mine' && (
                      <div className="space-y-2 border-t border-stone-200/70 pt-2 dark:border-stone-800">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                          {__t('Minegeddon Rules (wa.mines.spawn)')}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          <div>
                            <label className={labelClass}>{__t('Fuse (ms)')}</label>
                            <NumberInput
                              min={-1}
                              max={10000}
                              step={50}
                              value={mine.fuse ?? 400}
                              onChange={(e) => updateSlot(i, { mineRules: { ...mine, fuse: Number(e.target.value) } })}
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label className={labelClass}>{__t('Arm Delay (ms)')}</label>
                            <NumberInput
                              min={0}
                              max={10000}
                              step={50}
                              value={mine.arm ?? 0}
                              onChange={(e) => updateSlot(i, { mineRules: { ...mine, arm: Number(e.target.value) } })}
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label className={labelClass}>{__t('Blast Power')}</label>
                            <NumberInput
                              min={0}
                              max={200}
                              value={mine.damage ?? 50}
                              onChange={(e) => updateSlot(i, { mineRules: { ...mine, damage: Number(e.target.value) } })}
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label className={labelClass}>{__t('Proximity (px)')}</label>
                            <NumberInput
                              min={0}
                              max={200}
                              value={mine.radius ?? 48}
                              onChange={(e) => updateSlot(i, { mineRules: { ...mine, radius: Number(e.target.value) } })}
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label className={labelClass}>{__t('Bounce Keep % (1.1)')}</label>
                            <NumberInput
                              min={0}
                              max={1000}
                              value={mine.terrainKeepSpeedPct ?? 60}
                              onChange={(e) =>
                                updateSlot(i, { mineRules: { ...mine, terrainKeepSpeedPct: Number(e.target.value) } })
                              }
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label className={labelClass}>{__t('Gravity (%)')}</label>
                            <NumberInput
                              min={0}
                              max={500}
                              value={mine.gravityPct ?? 100}
                              onChange={(e) => updateSlot(i, { mineRules: { ...mine, gravityPct: Number(e.target.value) } })}
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label className={labelClass}>{__t('Wind (%)')}</label>
                            <NumberInput
                              min={0}
                              max={500}
                              value={mine.windPct ?? 100}
                              onChange={(e) => updateSlot(i, { mineRules: { ...mine, windPct: Number(e.target.value) } })}
                              className={inputClass}
                            />
                          </div>
                          <div className="flex flex-col justify-end gap-1.5 pb-1">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-stone-700 dark:text-stone-300">
                              <input
                                type="checkbox"
                                checked={mine.triggered === true}
                                onChange={(e) =>
                                  updateSlot(i, { mineRules: { ...mine, triggered: e.target.checked } })
                                }
                                className="h-3 w-3 accent-amber-500"
                              />
                              {__t('Start Triggered (1.1)')}
                            </label>
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-stone-700 dark:text-stone-300">
                              <input
                                type="checkbox"
                                checked={mine.dudProof === true}
                                onChange={(e) =>
                                  updateSlot(i, { mineRules: { ...mine, dudProof: e.target.checked } })
                                }
                                className="h-3 w-3 accent-amber-500"
                              />
                              {__t('Dud Proof')}
                            </label>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Orbital Sky Beam rules */}
                    {cls.kind === 'beam' && (
                      <div className="space-y-2 border-t border-stone-200/70 pt-2 dark:border-stone-800">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-400">
                          {__t('Orbital Sky Beam Rules')} (max {ARMAGEDDON_MAX_CONCURRENT_BEAMS} active, FIFO queued)
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          <div>
                            <label className={labelClass}>{__t('Fire Sequence Mode')}</label>
                            <select
                              value={beam.sequenceMode ?? 'ignore'}
                              onChange={(e) =>
                                updateSlot(i, {
                                  beamRules: {
                                    ...beam,
                                    sequenceMode: e.target.value as 'ignore' | 'capped',
                                  },
                                })
                              }
                              className={selectClass}
                            >
                              <option value="ignore">{__t('Ignore sequence (1 beam per drop)')}</option>
                              <option value="capped">{__t('Keep sequence (capped at 5)')}</option>
                            </select>
                          </div>
                          <div>
                            <label className={labelClass}>{__t('Max Shots per Spawn')}</label>
                            <NumberInput
                              min={1}
                              max={5}
                              disabled={beam.sequenceMode !== 'capped'}
                              value={beam.maxSequenceShots ?? 5}
                              onChange={(e) =>
                                updateSlot(i, { beamRules: { ...beam, maxSequenceShots: Number(e.target.value) } })
                              }
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label className={labelClass}>{__t('Penetration Depth (%)')}</label>
                            <NumberInput
                              min={0}
                              max={100}
                              value={beam.penetrationPct ?? 50}
                              onChange={(e) =>
                                updateSlot(i, { beamRules: { ...beam, penetrationPct: Number(e.target.value) } })
                              }
                              className={inputClass}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Per-slot adaptation warning box */}
                    {cls.warnings.length > 0 && (
                      <div
                        className={`flex gap-2 rounded-md border px-2.5 py-2 text-[11px] leading-snug ${
                          isUnsupported
                            ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                            : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                        }`}
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <ul className="space-y-0.5">
                          {cls.warnings.map((w, wi) => (
                            <li key={wi}>{__t(w)}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Collapsible Audio & Turn Behavior */}
          <div className="border-t border-stone-200/80 pt-3 dark:border-stone-800">
            <button
              type="button"
              onClick={() => setAudioOpen((o) => !o)}
              className="flex w-full items-center justify-between text-left text-xs font-semibold text-stone-700 hover:text-stone-900 dark:text-stone-300 dark:hover:text-white"
            >
              <span>{__t('Audio & Turn Safety')}</span>
              <ChevronDown
                className={`h-4 w-4 transition-transform ${audioOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {audioOpen && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className={labelClass}>{__t('Drop Sound ID (44 = Armageddon)')}</label>
                  <NumberInput
                    min={0}
                    max={200}
                    value={cfg.soundId}
                    onChange={(e) => commit({ soundId: Number(e.target.value) })}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>{__t('Sound Chance (%)')}</label>
                  <NumberInput
                    min={0}
                    max={100}
                    value={cfg.soundChancePct}
                    onChange={(e) => commit({ soundChancePct: Number(e.target.value) })}
                    className={inputClass}
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200">
                  <input
                    type="checkbox"
                    checked={cfg.focusCamera}
                    onChange={(e) => commit({ focusCamera: e.target.checked })}
                    className="h-3.5 w-3.5 accent-forge-500"
                  />
                  {__t('Focus Camera on Map')}
                </label>
                <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200">
                  <input
                    type="checkbox"
                    checked={cfg.cameraShake !== false}
                    onChange={(e) => commit({ cameraShake: e.target.checked })}
                    className="h-3.5 w-3.5 accent-forge-500"
                  />
                  {__t('Camera Wiggle')}
                </label>
                <div>
                  <label className={labelClass}>{__t('Camera Shake (px)')}</label>
                  <NumberInput
                    min={1}
                    max={48}
                    disabled={cfg.cameraShake === false}
                    value={cfg.cameraShakePx ?? 14}
                    onChange={(e) => commit({ cameraShakePx: Number(e.target.value) })}
                    className={inputClass}
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200">
                  <input
                    type="checkbox"
                    checked={cfg.stopOnTurnEnd}
                    onChange={(e) => commit({ stopOnTurnEnd: e.target.checked })}
                    className="h-3.5 w-3.5 accent-forge-500"
                  />
                  {__t('Stop on Turn End')}
                </label>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
