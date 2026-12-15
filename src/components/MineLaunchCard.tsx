import type { MineLaunchConfig, MineLaunchFuseStart, WeaponProject } from '../types/weapon';
import { DEFAULT_ACTOR_BASE, mergeActorBaseConfig } from '../data/actorBase';
import {
  DEFAULT_MINE_LAUNCH,
  MINE_LAUNCH_PRESETS,
  mergeMineLaunchConfig,
  seedMineLaunchFor,
  supportsMineLaunch,
} from '../data/mineLaunch';
import { SectionHeader, TooltipLabel, UnitNumberInput } from './RecordEditor';
import { Bomb } from 'lucide-react';
import { t as __t, Rich } from '../i18n';

interface Props {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
}

const selectClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

export const MineLaunchCard: React.FC<Props> = ({ project, onChange }) => {
  const cfg = project.mineLaunch
    ? mergeMineLaunchConfig(project.mineLaunch)
    : seedMineLaunchFor(project);
  const supported = supportsMineLaunch(project);
  const isDrop = project.fireType === 'drop';

  const update = (patch: Partial<MineLaunchConfig>) => {
    const nextMine = { ...DEFAULT_MINE_LAUNCH, ...cfg, ...patch };
    const payload: Partial<WeaponProject> = { mineLaunch: nextMine };
    if (patch.enabled === true && project.actorBase?.enabled) {
      payload.actorBase = {
        ...DEFAULT_ACTOR_BASE,
        ...mergeActorBaseConfig(project.actorBase),
        enabled: false,
      };
    }
    onChange(payload);
  };

  const num = (
    id: string,
    label: string,
    code: string,
    hint: string,
    key: keyof MineLaunchConfig,
    opts: { min?: number; max?: number; step?: number; unit?: string; disabled?: boolean } = {},
  ) => (
    <div>
      <TooltipLabel label={__t(label)} code={code} desc={__t(hint)} htmlFor={id} />
      <UnitNumberInput
        id={id}
        min={opts.min}
        max={opts.max}
        step={opts.step ?? 1}
        disabled={opts.disabled}
        value={cfg[key] as number}
        onChange={(e) => update({ [key]: Number(e.target.value) } as Partial<MineLaunchConfig>)}
        unit={opts.unit}
      />
    </div>
  );

  const recordArm = Math.round(Number(project.body.arm_delay_ms ?? 0));
  const recordFuse = Math.round(Number(project.body.trigger_delay_ms ?? 0));
  const recordRadius = Math.round(Number(project.body.proximity ?? 0));
  const recordDamage = Math.round(Number(project.body.damage ?? 0));

  return (
    <div className="space-y-5">
      <SectionHeader
        title={__t('Thrown Mine Launcher')}
        code="firing.mines (wfws.sdk)"
        icon={<Bomb className="h-4 w-4 text-forge-500" aria-hidden="true" />}
        desc={__t("Throw one of the game's own mines along the aim. It flies, sticks, senses and explodes through the game, with the blast, radius and sensors from your mine record.")}
        right={
          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
              cfg.enabled
                ? 'border-forge-400/70 bg-forge-50/70 dark:border-forge-600/60 dark:bg-forge-950/35'
                : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800/80 dark:hover:border-stone-600'
            }`}
          >
            <input
              id="mine-launch-enabled"
              type="checkbox"
              checked={cfg.enabled}
              disabled={!supported}
              onChange={(e) => update({ enabled: e.target.checked })}
              className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
            />
            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">{__t('Throw on Fire')}</span>
          </label>
        }
      />

      {!supported ? (
        <p className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-500 dark:bg-stone-950/40 dark:text-stone-400">
          {__t('This card fires stock mines via on_fire, so it needs a Power launcher, Hitscan gun, or Drop mine (without Body Fuse or Canister).')}
        </p>
      ) : (
        <>
          {isDrop ? (
            <p className="rounded-xl border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
              <Rich text="In Drop mode the game still places its own mine at the worm's feet when you fire, then throws a second one along the aim. Switch Fire Type to Power or Hitscan for an aimable thrown mine with no extra mine at the feet." />
            </p>
          ) : (
            <p className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-950/40 dark:text-stone-300">
              <Rich text="Replaces the stock shot with an aimed <code>MineEntity</code> round using crosshair aim, power bar (with Scale speed by fire power), standoff, and mine overrides." />
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              {__t('Presets')}:
            </span>
            {MINE_LAUNCH_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={__t(preset.hint)}
                onClick={() => update(preset.patch)}
                className="cursor-pointer rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 whitespace-nowrap"
              >
                {__t(preset.label)}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {num('mine-launch-speed', 'Launch Speed', 'speed', 'Pixels per frame along the aim, before power.', 'speed', { min: 0, max: 60, step: 0.5, unit: 'px/f' })}
              {num('mine-launch-standoff', 'Standoff', 'standoff', 'Pixels along the throw, so the mine clears the thrower.', 'standoff', { min: 0, max: 120, unit: 'px' })}
              {num('mine-launch-offset-x', 'Offset X', 'offset.x', 'Sideways offset from the worm, in pixels.', 'offsetX', { min: -60, max: 60, unit: 'px' })}
              {num('mine-launch-offset-y', 'Offset Y', 'offset.y', 'Vertical offset from the worm, in pixels. Negative is up.', 'offsetY', { min: -60, max: 60, unit: 'px' })}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
                <input
                  type="checkbox"
                  checked={cfg.scaleByPower}
                  onChange={(e) => update({ scaleByPower: e.target.checked })}
                  className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Scale speed by fire power')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
                <input
                  type="checkbox"
                  checked={cfg.dudProof}
                  onChange={(e) => update({ dudProof: e.target.checked })}
                  className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Cannot be dud locked')}</span>
              </label>
              <div className="min-w-[14rem]">
                <TooltipLabel
                  label={__t('Fuse Starts')}
                  code="mine.triggered"
                  desc={__t('Use the stock mine behavior, start a timed fuse once the mine lands, or arm its fuse live at the throw.')}
                  htmlFor="mine-launch-fuse-start"
                />
                <select
                  id="mine-launch-fuse-start"
                  className={selectClass}
                  value={cfg.fuseStart}
                  onChange={(e) => {
                    const val = e.target.value;
                    const next: MineLaunchFuseStart =
                      val === 'trigger' || val === 'land' ? val : 'record';
                    update({ fuseStart: next });
                  }}
                >
                  <option value="record">{__t('Record / stock default')}</option>
                  <option value="land">{__t('Once it lands (timed)')}</option>
                  <option value="trigger">{__t('On the throw (live)')}</option>
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              {__t('Mine Values')}
            </div>
            <p className="text-[11px] leading-snug text-stone-500 dark:text-stone-400">
              {isDrop
                ? __t("These start at what your mine record says. Change one and only that value is written; leave Fuse Starts on Record / stock default to keep the record's fuse untouched.")
                : __t("Values start at stock mine defaults (arm 4000 ms, fuse 3000 ms, radius 48 px, blast 50). Leave Fuse Starts on Record / stock default to keep the stock mine fuse behavior.")}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {num('mine-launch-arm', 'Arm Delay', 'mine.arm', 'Milliseconds before the mine can sense anything. 0 arms it at once.', 'armMs', { min: 0, max: 60000, step: 100, unit: 'ms' })}
              {num('mine-launch-fuse', 'Trigger Fuse', 'mine.fuse', 'Milliseconds before it explodes once triggered (disabled on Record / stock default).', 'fuseMs', { min: 0, max: 60000, step: 100, unit: 'ms', disabled: cfg.fuseStart === 'record' })}
              {num('mine-launch-radius', 'Detection Radius', 'mine.proximity', 'How close a worm has to come before it triggers.', 'proximity', { min: 1, max: 1000, unit: 'px' })}
              {num('mine-launch-damage', 'Blast Power', 'mine.damage', 'The blast this mine deals when it explodes.', 'damage', { min: 0, max: 1000 })}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {num('mine-launch-keep', 'Slope Keep', 'terrain_keep_speed_pct', 'Share of its speed the mine keeps when it rolls down a slope.', 'terrainKeepSpeedPct', { min: 0, max: 1000, unit: '%' })}
            </div>
            {isDrop && (
              <p className="text-[11px] leading-snug text-stone-500 dark:text-stone-400">
                <Rich text={`Your record says arm ${recordArm} ms, fuse ${recordFuse} ms, radius ${recordRadius} px, blast ${recordDamage}. Gravity, wind and bounce still come from the record's physics.`} />
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
};
