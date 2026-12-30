import React from 'react';
import { AlertTriangle, Crosshair, Image as ImageIcon, Plus, Trash2, Volume2 } from 'lucide-react';
import type {
  ActorAiActiveOn,
  ActorAiAggroOn,
  ActorBaseConfig,
  ActorFiringAimMode,
  ActorFiringArcPref,
  ActorFiringConfig,
  ActorFiringMoveBehavior,
  ActorFiringPayloadSlot,
  ActorFiringPayloadSource,
  ActorFiringSlotSelection,
  ActorFiringTargetPriority,
  WeaponProject,
} from '../types/weapon';
import {
  ACTOR_FIRING_MAX_PAYLOADS,
  ACTOR_FIRING_PRESETS,
  ACTOR_FIRING_STOCK_SLOTS,
  DEFAULT_ACTOR_BASE,
  DEFAULT_ACTOR_FIRING,
  classifyActorFiringSlot,
  createDefaultActorFiringSlot,
  mergeActorBaseConfig,
  mergeActorFiringConfig,
  supportsActorBase,
} from '../data/actorBase';
import { DEFAULT_ARMAGEDDON_MINE_RULES } from '../data/armageddon';
import { ActorCollapsibleSection } from './ActorSpritesCard';
import { SectionHeader, TooltipLabel, UnitNumberInput } from './RecordEditor';
import { t as __t } from '../i18n';

interface Props {
  project: WeaponProject;
  bundleWeapons: WeaponProject[];
  onChange: (updated: Partial<WeaponProject>) => void;
  onOpenActorSprites?: () => void;
  onOpenActorSounds?: () => void;
}

const selectClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

export const ActorFiringCard: React.FC<Props> = ({
  project,
  bundleWeapons,
  onChange,
  onOpenActorSprites,
  onOpenActorSounds,
}) => {
  const cfg = mergeActorBaseConfig(project.actorBase);
  const fcfg = mergeActorFiringConfig(cfg.firing ?? DEFAULT_ACTOR_FIRING);
  const supported = supportsActorBase(project);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);

  const updateBase = (next: ActorBaseConfig) => {
    onChange({ actorBase: mergeActorBaseConfig({ ...DEFAULT_ACTOR_BASE, ...next }) });
  };

  const update = (patch: Partial<ActorFiringConfig>) => {
    updateBase({
      ...cfg,
      firing: mergeActorFiringConfig({ ...fcfg, ...patch }),
    });
  };

  const updateSlot = (idx: number, patch: Partial<ActorFiringPayloadSlot>) => {
    const next = fcfg.payloads.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    update({ payloads: next });
  };

  const addSlot = () => {
    if (fcfg.payloads.length >= ACTOR_FIRING_MAX_PAYLOADS) return;
    const id = `slot-${Date.now()}`;
    update({
      payloads: [...fcfg.payloads, createDefaultActorFiringSlot(id, 'stock', 'stock.grenade', 100)],
    });
  };

  const removeSlot = (idx: number) => {
    if (fcfg.payloads.length <= 1) return;
    update({ payloads: fcfg.payloads.filter((_, i) => i !== idx) });
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={__t('Actor Firing')}
        code="ACTOR.firing / wfws_actor_firing"
        icon={<Crosshair className="h-4 w-4 text-forge-500" aria-hidden="true" />}
        desc={__t('Give this actor a turret/gun brain using Armageddon-style payload references (bundle missiles, detached beams, stock projectiles, mines, or flames), Pyroman-style wind/gravity ballistic lobbing, and sequential burst fire.')}
        right={
          <div className="flex flex-wrap items-center gap-2">
            {cfg.enabled && onOpenActorSprites && (
              <button
                type="button"
                onClick={onOpenActorSprites}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-400/70 bg-sky-50/70 px-3 py-1.5 text-xs font-semibold text-sky-900 transition-colors hover:bg-sky-100/80 dark:border-sky-600/60 dark:bg-sky-950/35 dark:text-sky-100"
              >
                <ImageIcon className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
                <span>{__t('Configure Head / Turret')}</span>
              </button>
            )}
            {cfg.enabled && onOpenActorSounds && (
              <button
                type="button"
                onClick={onOpenActorSounds}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:bg-stone-800"
              >
                <Volume2 className="h-3.5 w-3.5 text-forge-500" aria-hidden="true" />
                <span>{__t('Actor Sounds')}</span>
              </button>
            )}
            <label
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
                fcfg.enabled
                  ? 'border-forge-400/70 bg-forge-50/70 dark:border-forge-600/60 dark:bg-forge-950/35'
                  : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800/80'
              }`}
            >
              <input
                id="actor-firing-enabled"
                type="checkbox"
                checked={fcfg.enabled}
                disabled={!supported || !cfg.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
                className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
              />
              <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                {__t('Enable Firing')}
              </span>
            </label>
          </div>
        }
      />

      {!supported || !cfg.enabled ? (
        <p className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-500 dark:bg-stone-950/40 dark:text-stone-400">
          {__t('Enable Actor Mode in the Actor card to configure Actor Firing.')}
        </p>
      ) : (
        <div className="space-y-3">
          {/* Archetype Presets */}
          <ActorCollapsibleSection
            title={__t('Archetype Presets')}
            desc={__t('1-click combos configuring locomotion, standoff range, head turret attachment, and firing settings together.')}
            defaultOpen={!fcfg.enabled}
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {ACTOR_FIRING_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateBase(preset.apply(cfg))}
                  className="group cursor-pointer rounded-lg border border-stone-200/90 bg-stone-50/60 px-3 py-2 text-left transition-colors hover:border-forge-400 hover:bg-forge-50/50 dark:border-stone-800 dark:bg-stone-950/40 dark:hover:border-forge-600/70"
                >
                  <div className="text-xs font-semibold text-stone-900 group-hover:text-forge-700 dark:text-stone-100 dark:group-hover:text-forge-300">
                    {__t(preset.label)}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
                    {__t(preset.hint)}
                  </div>
                </button>
              ))}
            </div>
          </ActorCollapsibleSection>

          {/* Payload Slots */}
          <ActorCollapsibleSection
            title={__t('Payload Slots')}
            code="firing.payloads"
            desc={__t('Up to 3 payloads fired by this actor (bundle missile, bundle beam, stock projectile, thrown mine, or flame spray).')}
            badge={`${fcfg.payloads.length}/${ACTOR_FIRING_MAX_PAYLOADS}`}
            defaultOpen
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-stone-600 dark:text-stone-300">{__t('Slot Order')}</span>
                <select
                  value={fcfg.slotSelection}
                  onChange={(e) => update({ slotSelection: e.target.value as ActorFiringSlotSelection })}
                  className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900 dark:text-white"
                >
                  <option value="weighted">{__t('Weighted Random')}</option>
                  <option value="cycle">{__t('Cycle in Order')}</option>
                </select>
              </div>
              <button
                type="button"
                disabled={fcfg.payloads.length >= ACTOR_FIRING_MAX_PAYLOADS}
                onClick={addSlot}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{__t('Add Payload')}</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {fcfg.payloads.map((slot, idx) => {
                const cls = classifyActorFiringSlot(slot, siblings);
                return (
                  <div
                    key={slot.id}
                    className="space-y-2.5 rounded-lg border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-stone-700 dark:text-stone-200">
                          #{idx + 1}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            cls.kind === 'unsupported'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                              : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                          }`}
                        >
                          {__t(cls.label)}
                        </span>
                      </div>
                      {fcfg.payloads.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeSlot(idx)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>{__t('Remove')}</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                      <div>
                        <TooltipLabel label={__t('Source')} code="source" desc={__t('Payload family to launch.')} />
                        <select
                          className={selectClass}
                          value={slot.source}
                          onChange={(e) => {
                            const source = e.target.value as ActorFiringPayloadSource;
                            const nextWeaponId =
                              source === 'stock'
                                ? 'stock.grenade'
                                : source === 'bundle'
                                  ? (siblings[0]?.id ?? '')
                                  : '';
                            updateSlot(idx, {
                              source,
                              weaponId: nextWeaponId,
                              ...(source === 'mine' && !slot.mineRules
                                ? { mineRules: { ...DEFAULT_ARMAGEDDON_MINE_RULES } }
                                : {}),
                            });
                          }}
                        >
                          <option value="stock">{__t('Stock Projectile')}</option>
                          <option value="bundle">{__t('Bundle Weapon')}</option>
                          <option value="mine">{__t('Thrown Mine')}</option>
                          <option value="flame">{__t('Flame Spray')}</option>
                        </select>
                      </div>

                      {(slot.source === 'stock' || slot.source === 'bundle') && (
                        <div className="sm:col-span-2">
                          <TooltipLabel label={__t('Weapon')} code="weapon" desc={__t('Target projectile or beam weapon.')} />
                          {slot.source === 'stock' ? (
                            <select
                              className={selectClass}
                              value={slot.weaponId}
                              onChange={(e) => {
                                const def = ACTOR_FIRING_STOCK_SLOTS.find((s) => s.id === e.target.value);
                                updateSlot(idx, {
                                  weaponId: e.target.value,
                                  ...(def ? { windFactor: def.windFactor, gravityFactor: def.gravityFactor } : {}),
                                });
                              }}
                            >
                              {ACTOR_FIRING_STOCK_SLOTS.map((s) => (
                                <option key={s.id} value={s.id}>{__t(s.label)}</option>
                              ))}
                            </select>
                          ) : (
                            <select
                              className={selectClass}
                              value={slot.weaponId}
                              onChange={(e) => updateSlot(idx, { weaponId: e.target.value })}
                            >
                              <option value="">{__t('Select weapon from bundle...')}</option>
                              {siblings.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.name} ({w.id})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}

                      <div>
                        <TooltipLabel label={__t('Weight')} code="weight" desc={__t('Relative pick weight.')} />
                        <UnitNumberInput min={1} max={1000} value={slot.weight} onChange={(e) => updateSlot(idx, { weight: Number(e.target.value) })} />
                      </div>
                      <div>
                        <TooltipLabel label={__t('Min Speed')} code="min_speed" desc={__t('Minimum launch speed.')} />
                        <UnitNumberInput min={0.5} max={60} step={0.5} value={slot.minSpeed} onChange={(e) => updateSlot(idx, { minSpeed: Number(e.target.value) })} />
                      </div>
                      <div>
                        <TooltipLabel label={__t('Max Speed')} code="max_speed" desc={__t('Maximum launch speed (used as direct speed).')} />
                        <UnitNumberInput min={0.5} max={60} step={0.5} value={slot.maxSpeed} onChange={(e) => updateSlot(idx, { maxSpeed: Number(e.target.value) })} />
                      </div>
                      <div>
                        <TooltipLabel label={__t('Wind Factor')} code="wind_factor" desc={__t('0 = ignores wind (grenade), 1 = full wind (bazooka).')} />
                        <UnitNumberInput min={-2} max={2} step={0.1} value={slot.windFactor} onChange={(e) => updateSlot(idx, { windFactor: Number(e.target.value) })} />
                      </div>
                      <div>
                        <TooltipLabel label={__t('Gravity Factor')} code="gravity_factor" desc={__t('1 = normal gravity, 0 = straight line.')} />
                        <UnitNumberInput min={0} max={3} step={0.1} value={slot.gravityFactor} onChange={(e) => updateSlot(idx, { gravityFactor: Number(e.target.value) })} />
                      </div>
                      {slot.autoFuse && (
                        <div>
                          <TooltipLabel label={__t('Fuse Pad')} code="fuse_pad_ms" desc={__t('Extra ms added after flight time T.')} />
                          <UnitNumberInput min={-500} max={5000} step={50} unit="ms" value={slot.fusePadMs} onChange={(e) => updateSlot(idx, { fusePadMs: Number(e.target.value) })} />
                        </div>
                      )}
                      {cls.kind === 'flame' && (
                        <>
                          <div>
                            <TooltipLabel label={__t('Droplets')} code="flame_count" desc={__t('Fire particles per shot.')} />
                            <UnitNumberInput min={1} max={24} value={slot.flameCount ?? 3} onChange={(e) => updateSlot(idx, { flameCount: Number(e.target.value) })} />
                          </div>
                          <div>
                            <TooltipLabel label={__t('Duration')} code="flame_duration" desc={__t('Fire lifetime in ms.')} />
                            <UnitNumberInput min={200} max={15000} step={100} unit="ms" value={slot.flameDuration ?? 2500} onChange={(e) => updateSlot(idx, { flameDuration: Number(e.target.value) })} />
                          </div>
                          <div>
                            <TooltipLabel label={__t('Damage')} code="flame_damage" desc={__t('Burn damage per droplet.')} />
                            <UnitNumberInput min={0} max={100} value={slot.flameDamage ?? 15} onChange={(e) => updateSlot(idx, { flameDamage: Number(e.target.value) })} />
                          </div>
                        </>
                      )}
                      {cls.kind === 'mine' && (
                        <>
                          <div>
                            <TooltipLabel label={__t('Mine Fuse')} code="fuse" desc={__t('Fuse time in ms.')} />
                            <UnitNumberInput min={0} max={60000} step={100} unit="ms" value={slot.mineRules?.fuse ?? 400} onChange={(e) => updateSlot(idx, { mineRules: { ...(slot.mineRules ?? DEFAULT_ARMAGEDDON_MINE_RULES), fuse: Number(e.target.value) } })} />
                          </div>
                          <div>
                            <TooltipLabel label={__t('Mine Dmg')} code="damage" desc={__t('Mine explosion damage.')} />
                            <UnitNumberInput min={0} max={200} value={slot.mineRules?.damage ?? 50} onChange={(e) => updateSlot(idx, { mineRules: { ...(slot.mineRules ?? DEFAULT_ARMAGEDDON_MINE_RULES), damage: Number(e.target.value) } })} />
                          </div>
                        </>
                      )}
                    </div>

                    {cls.kind !== 'beam' && cls.kind !== 'flame' && (
                      <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-stone-700 dark:text-stone-300">
                        <input
                          type="checkbox"
                          checked={slot.autoFuse}
                          onChange={(e) => updateSlot(idx, { autoFuse: e.target.checked })}
                          className="h-3.5 w-3.5 rounded text-forge-600"
                        />
                        <span>{__t('Auto-Fuse to arrival time (T * 20ms + pad)')}</span>
                      </label>
                    )}

                    {cls.warnings.length > 0 && (
                      <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200">
                        {cls.warnings.map((w, wi) => (
                          <div key={wi} className="flex items-start gap-1.5">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ActorCollapsibleSection>

          {/* Aiming & Ballistics */}
          <ActorCollapsibleSection
            title={__t('Targeting & Ballistics')}
            code="aim_mode / arc_pref / range"
            desc={__t('Configure Pyroman-style discrete ballistic lobbing with wind/gravity and terrain clearance, or direct line-of-sight aiming.')}
            badge={fcfg.aimMode}
            defaultOpen
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <div>
                <TooltipLabel label={__t('Aim Solver')} code="aim_mode" desc={__t('Ballistic solves exact WA wind/gravity arcs; Direct aims straight at the target.')} />
                <select className={selectClass} value={fcfg.aimMode} onChange={(e) => update({ aimMode: e.target.value as ActorFiringAimMode })}>
                  <option value="ballistic">{__t('Ballistic Lob (Wind + Gravity)')}</option>
                  <option value="direct">{__t('Direct Line (Beams / Fast Rockets)')}</option>
                </select>
              </div>
              {fcfg.aimMode === 'ballistic' && (
                <div>
                  <TooltipLabel label={__t('Arc Preference')} code="arc_pref" desc={__t('Choose lowest clear arc, forced low trajectory, or high mortar lob.')} />
                  <select className={selectClass} value={fcfg.arcPref} onChange={(e) => update({ arcPref: e.target.value as ActorFiringArcPref })}>
                    <option value="auto">{__t('Auto (Lowest Clear Arc)')}</option>
                    <option value="low">{__t('Low / Fast Arc')}</option>
                    <option value="high">{__t('High Mortar Lob')}</option>
                  </select>
                </div>
              )}
              <div>
                <TooltipLabel label={__t('Target Priority')} code="target_priority" desc={__t('Which enemy worm to lock when multiple are in range.')} />
                <select className={selectClass} value={fcfg.targetPriority} onChange={(e) => update({ targetPriority: e.target.value as ActorFiringTargetPriority })}>
                  <option value="nearest">{__t('Nearest')}</option>
                  <option value="lowest_hp">{__t('Lowest HP')}</option>
                  <option value="turn_worm">{__t('Active Turn Worm')}</option>
                </select>
              </div>
              <div>
                <TooltipLabel label={__t('Aggro Condition')} code="aggro_on" desc={__t('Which targets are eligible to be fired at.')} />
                <select className={selectClass} value={fcfg.aggroOn} onChange={(e) => update({ aggroOn: e.target.value as ActorAiAggroOn })}>
                  <option value="always">{__t('Always On Sight')}</option>
                  <option value="moved">{__t('Moving Worms')}</option>
                  <option value="turn_owner">{__t('Active Turn Worm Only')}</option>
                </select>
              </div>
              <div>
                <TooltipLabel label={__t('Min Range')} code="min_range" desc={__t('Ignore targets closer than this distance.')} />
                <UnitNumberInput min={0} max={2000} unit="px" value={fcfg.minRange} onChange={(e) => update({ minRange: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Max Range')} code="max_range" desc={__t('Maximum firing range in pixels.')} />
                <UnitNumberInput min={10} max={2500} unit="px" value={fcfg.maxRange} onChange={(e) => update({ maxRange: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Lead Target')} code="lead_factor" desc={__t('0 = aim at current spot, 1 = full velocity lead.')} />
                <UnitNumberInput min={0} max={1} step={0.1} value={fcfg.leadFactor} onChange={(e) => update({ leadFactor: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Scan Interval')} code="sense_every" desc={__t('Ticks between target scans.')} />
                <UnitNumberInput min={1} max={60} unit="t" value={fcfg.senseEvery} onChange={(e) => update({ senseEvery: Number(e.target.value) })} />
              </div>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {fcfg.aimMode === 'ballistic' && (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                  <input type="checkbox" checked={fcfg.checkTerrainArc} onChange={(e) => update({ checkTerrainArc: e.target.checked })} className="h-3.5 w-3.5 rounded text-forge-600" />
                  <span>{__t('Trace terrain clearance along arc')}</span>
                </label>
              )}
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input type="checkbox" checked={fcfg.los} onChange={(e) => update({ los: e.target.checked })} className="h-3.5 w-3.5 rounded text-forge-600" />
                <span>{__t('Require Line of Sight (los)')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input type="checkbox" checked={fcfg.friendlyFire} onChange={(e) => update({ friendlyFire: e.target.checked })} className="h-3.5 w-3.5 rounded text-forge-600" />
                <span>{__t('Target allied worms (friendly_fire)')}</span>
              </label>
            </div>
          </ActorCollapsibleSection>

          {/* Sequential Burst, Cooldown & Movement Gates */}
          <ActorCollapsibleSection
            title={__t('Burst, Cooldown & Movement Gates')}
            code="windup / burst / ammo / active_on"
            desc={__t('Control turn gating, sequential firing cadence, cooldowns, ammo per turn, and movement pause rules.')}
            defaultOpen
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <div>
                <TooltipLabel label={__t('Active On')} code="active_on" desc={__t('Which turns this actor is allowed to acquire and fire.')} />
                <select className={selectClass} value={fcfg.activeOn} onChange={(e) => update({ activeOn: e.target.value as ActorAiActiveOn })}>
                  <option value="always">{__t('Always')}</option>
                  <option value="enemy_turn">{__t('Enemy Turns Only')}</option>
                  <option value="own_turn">{__t('Owner Turns Only')}</option>
                  <option value="after_retreat">{__t('After Retreat')}</option>
                </select>
              </div>
              <div>
                <TooltipLabel label={__t('While Firing')} code="move_while_firing" desc={__t('Pause walking/flying during windup + burst, or keep moving.')} />
                <select className={selectClass} value={fcfg.moveWhileFiring} onChange={(e) => update({ moveWhileFiring: e.target.value as ActorFiringMoveBehavior })}>
                  <option value="pause">{__t('Pause Movement')}</option>
                  <option value="continue">{__t('Keep Moving (Run & Gun)')}</option>
                </select>
              </div>
              <div>
                <TooltipLabel label={__t('Detect -> Shot Delay')} code="detect_delay_ms" desc={__t('Delay after spotting a target before starting windup or firing.')} />
                <UnitNumberInput min={0} max={5000} step={20} unit="ms" value={fcfg.detectDelayMs} onChange={(e) => update({ detectDelayMs: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Windup')} code="windup_ticks" desc={__t('Telegraph ticks before first shot.')} />
                <UnitNumberInput min={0} max={300} unit="t" value={fcfg.windupTicks} onChange={(e) => update({ windupTicks: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Cooldown')} code="cooldown_ticks" desc={__t('Wait ticks after each volley.')} />
                <UnitNumberInput min={0} max={3000} unit="t" value={fcfg.cooldownTicks} onChange={(e) => update({ cooldownTicks: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Burst Shots')} code="burst_count" desc={__t('Sequential shots per volley.')} />
                <UnitNumberInput min={1} max={30} value={fcfg.burstCount} onChange={(e) => update({ burstCount: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Burst Interval')} code="burst_interval_ms" desc={__t('Milliseconds between shots in a burst.')} />
                <UnitNumberInput min={20} max={5000} step={20} unit="ms" value={fcfg.burstIntervalMs} onChange={(e) => update({ burstIntervalMs: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Pellets / Shot')} code="pellets" desc={__t('Simultaneous projectiles per burst step.')} />
                <UnitNumberInput min={1} max={16} value={fcfg.pellets} onChange={(e) => update({ pellets: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Spread')} code="spread_deg" desc={__t('Deterministic random spread angle in degrees.')} />
                <UnitNumberInput min={0} max={90} step={0.5} unit="deg" value={fcfg.spreadDeg} onChange={(e) => update({ spreadDeg: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Ammo / Turn')} code="ammo_per_turn" desc={__t('Volleys per turn (0 = unlimited). Resets on turn_start.')} />
                <UnitNumberInput min={0} max={50} value={fcfg.ammoPerTurn} onChange={(e) => update({ ammoPerTurn: Number(e.target.value) })} />
              </div>
              <div>
                <TooltipLabel label={__t('Total Ammo (Max Volleys)')} code="max_volleys" desc={__t('Total lifetime volleys (0 = unlimited).')} />
                <UnitNumberInput min={0} max={200} value={fcfg.maxVolleys} onChange={(e) => update({ maxVolleys: Number(e.target.value) })} />
              </div>
              {!cfg.head?.enabled && (
                <>
                  <div>
                    <TooltipLabel label={__t('Muzzle Off X')} code="muzzle_offset_x" desc={__t('Fallback X offset when Head is disabled.')} />
                    <UnitNumberInput min={-120} max={120} unit="px" value={fcfg.muzzleOffsetX} onChange={(e) => update({ muzzleOffsetX: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Muzzle Off Y')} code="muzzle_offset_y" desc={__t('Fallback Y offset when Head is disabled.')} />
                    <UnitNumberInput min={-120} max={120} unit="px" value={fcfg.muzzleOffsetY} onChange={(e) => update({ muzzleOffsetY: Number(e.target.value) })} />
                  </div>
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input type="checkbox" checked={fcfg.requireGrounded} onChange={(e) => update({ requireGrounded: e.target.checked })} className="h-3.5 w-3.5 rounded text-forge-600" />
                <span>{__t('Only shoot when grounded (walk actors)')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input type="checkbox" checked={fcfg.reaimEachShot} onChange={(e) => update({ reaimEachShot: e.target.checked })} className="h-3.5 w-3.5 rounded text-forge-600" />
                <span>{__t('Re-aim before each burst shot')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input type="checkbox" checked={fcfg.dieWhenEmpty} onChange={(e) => update({ dieWhenEmpty: e.target.checked })} className="h-3.5 w-3.5 rounded text-forge-600" />
                <span>{__t('Die when max volleys run out')}</span>
              </label>
            </div>
          </ActorCollapsibleSection>
        </div>
      )}
    </div>
  );
};
