import React from 'react';
import { Bot, Crosshair, Volume2 } from 'lucide-react';
import type {
  ActorBaseConfig,
  ActorFiringConfig,
  ActorSoundRole,
  ActorSoundsConfig,
  CustomSoundAsset,
  WeaponProject,
} from '../types/weapon';
import {
  DEFAULT_ACTOR_BASE,
  DEFAULT_ACTOR_FIRING,
  DEFAULT_ACTOR_SOUNDS,
  mergeActorBaseConfig,
  mergeActorFiringConfig,
  mergeActorSoundsConfig,
  supportsActorBase,
} from '../data/actorBase';
import { actorSoundWavPath } from '../utils/luaGenerator';
import { ActorCollapsibleSection } from './ActorSpritesCard';
import { SoundUpload } from './EffectsCards';
import { SectionHeader, TooltipLabel, UnitNumberInput } from './RecordEditor';
import { t as __t } from '../i18n';

interface Props {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
  onOpenActorSettings?: () => void;
  onOpenActorFiring?: () => void;
}

const inputClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

const parseSoundValue = (raw: string): number | string | undefined => {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed;
};

interface SoundSlotRowProps {
  id: string;
  role: ActorSoundRole;
  label: string;
  code: string;
  desc: string;
  value: number | string | undefined;
  asset: CustomSoundAsset | undefined;
  onChangeValue: (val: number | string | undefined) => void;
  onUpload: (asset: CustomSoundAsset) => void;
  onRemoveUpload: () => void;
  extra?: React.ReactNode;
}

const SoundSlotRow: React.FC<SoundSlotRowProps> = ({
  id,
  label,
  code,
  desc,
  value,
  asset,
  onChangeValue,
  onUpload,
  onRemoveUpload,
  extra,
}) => (
  <div className="space-y-2.5 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/40">
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto]">
      <div>
        <TooltipLabel label={__t(label)} code={code} desc={__t(desc)} htmlFor={id} />
        <input
          id={id}
          type="text"
          placeholder={__t('ID or sounds/...')}
          value={value !== undefined ? String(value) : ''}
          onChange={(e) => onChangeValue(parseSoundValue(e.target.value))}
          className={inputClass}
        />
      </div>
      {extra}
    </div>
    <SoundUpload
      id={`${id}-wav`}
      asset={asset}
      disabled={false}
      onPick={onUpload}
      onRemove={onRemoveUpload}
    />
  </div>
);

export const ActorSoundsCard: React.FC<Props> = ({
  project,
  onChange,
  onOpenActorSettings,
  onOpenActorFiring,
}) => {
  const cfg = mergeActorBaseConfig(project.actorBase);
  const soundsCfg = mergeActorSoundsConfig(cfg.sounds ?? DEFAULT_ACTOR_SOUNDS);
  const fcfg = mergeActorFiringConfig(cfg.firing ?? DEFAULT_ACTOR_FIRING);
  const supported = supportsActorBase(project);

  const updateBase = (next: ActorBaseConfig) => {
    onChange({ actorBase: mergeActorBaseConfig({ ...DEFAULT_ACTOR_BASE, ...next }) });
  };

  const updateSounds = (patch: Partial<ActorSoundsConfig>) => {
    updateBase({
      ...cfg,
      sounds: mergeActorSoundsConfig({ ...soundsCfg, ...patch }),
    });
  };

  const updateFiring = (patch: Partial<ActorFiringConfig>) => {
    updateBase({
      ...cfg,
      firing: mergeActorFiringConfig({ ...fcfg, ...patch }),
    });
  };

  const setRoleFile = (role: ActorSoundRole, asset: CustomSoundAsset | undefined) => {
    const nextFiles = { ...(soundsCfg.files ?? {}) };
    if (asset) {
      nextFiles[role] = asset;
    } else {
      delete nextFiles[role];
    }
    const wavPath = asset ? actorSoundWavPath(project, role) : undefined;
    if (role === 'charge') {
      updateBase({
        ...cfg,
        sounds: mergeActorSoundsConfig({ ...soundsCfg, files: nextFiles }),
        firing: mergeActorFiringConfig({ ...fcfg, chargeSound: wavPath }),
      });
      return;
    }
    if (role === 'fire') {
      updateBase({
        ...cfg,
        sounds: mergeActorSoundsConfig({ ...soundsCfg, files: nextFiles }),
        firing: mergeActorFiringConfig({ ...fcfg, fireSound: wavPath }),
      });
      return;
    }
    if (role === 'empty') {
      updateBase({
        ...cfg,
        sounds: mergeActorSoundsConfig({ ...soundsCfg, files: nextFiles }),
        firing: mergeActorFiringConfig({ ...fcfg, emptySound: wavPath }),
      });
      return;
    }
    const keyMap: Record<Exclude<ActorSoundRole, 'charge' | 'fire' | 'empty'>, keyof ActorSoundsConfig> = {
      enemy_detect: 'enemyDetect',
      detect: 'detect',
      chase: 'chase',
      walk: 'walk',
      jump: 'jump',
      hurt: 'hurt',
      die: 'die',
    };
    updateSounds({ files: nextFiles, [keyMap[role]]: wavPath } as Partial<ActorSoundsConfig>);
  };

  const files = soundsCfg.files ?? {};
  const detectionCount = [soundsCfg.enemyDetect, soundsCfg.detect, soundsCfg.chase].filter(
    (v) => v !== undefined && v !== '',
  ).length;
  const moveCount = [soundsCfg.walk, soundsCfg.jump, soundsCfg.hurt, soundsCfg.die].filter(
    (v) => v !== undefined && v !== '',
  ).length;
  const firingCount = [fcfg.chargeSound, fcfg.fireSound, fcfg.emptySound].filter(
    (v) => v !== undefined && v !== '',
  ).length;

  return (
    <div className="space-y-4">
      <SectionHeader
        title={__t('Actor Sounds')}
        code="ACTOR.sounds / ACTOR.firing"
        icon={<Volume2 className="h-4 w-4 text-forge-500" aria-hidden="true" />}
        desc={__t('Assign stock WA sound IDs or upload custom PCM WAV files for enemy detection, aggro, movement, damage, death, and firing states.')}
        right={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenActorSettings && (
              <button
                type="button"
                onClick={onOpenActorSettings}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
              >
                <Bot className="h-3.5 w-3.5 text-forge-500" aria-hidden="true" />
                <span>{__t('Actor Base')}</span>
              </button>
            )}
            {onOpenActorFiring && (
              <button
                type="button"
                onClick={onOpenActorFiring}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
              >
                <Crosshair className="h-3.5 w-3.5 text-forge-500" aria-hidden="true" />
                <span>{__t('Actor Firing')}</span>
              </button>
            )}
          </div>
        }
      />

      {!supported || !cfg.enabled ? (
        <p className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-500 dark:bg-stone-950/40 dark:text-stone-400">
          {__t('Enable Actor Mode in the Actor card to configure Actor Sounds.')}
        </p>
      ) : (
        <div className="space-y-3">
          <ActorCollapsibleSection
            title={__t('Detection & Aggro')}
            code="enemy_detect / detect / chase"
            desc={__t('Enemy Detection plays once when an enemy is first spotted. When both are set, Aggro / Lock-On waits 500 ms (25 ticks) after Enemy Detection before playing.')}
            badge={detectionCount > 0 ? `${detectionCount}` : undefined}
            defaultOpen
          >
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <SoundSlotRow
                id="actor-snd-enemy-detect"
                role="enemy_detect"
                label="Enemy Detection (Plays Once)"
                code="sounds.enemy_detect"
                desc="Played once per actor lifetime the first time it spots an enemy."
                value={soundsCfg.enemyDetect}
                asset={files.enemy_detect}
                onChangeValue={(v) => updateSounds({ enemyDetect: v })}
                onUpload={(a) => setRoleFile('enemy_detect', a)}
                onRemoveUpload={() => setRoleFile('enemy_detect', undefined)}
              />
              <SoundSlotRow
                id="actor-snd-detect"
                role="detect"
                label="Aggro / Lock-On"
                code="sounds.detect"
                desc="Played when locking onto a target (delayed 500 ms if Enemy Detection just played)."
                value={soundsCfg.detect}
                asset={files.detect}
                onChangeValue={(v) => updateSounds({ detect: v })}
                onUpload={(a) => setRoleFile('detect', a)}
                onRemoveUpload={() => setRoleFile('detect', undefined)}
              />
              <SoundSlotRow
                id="actor-snd-chase"
                role="chase"
                label="Chase Sound"
                code="sounds.chase"
                desc="Repeated sound while pursuing a target."
                value={soundsCfg.chase}
                asset={files.chase}
                onChangeValue={(v) => updateSounds({ chase: v })}
                onUpload={(a) => setRoleFile('chase', a)}
                onRemoveUpload={() => setRoleFile('chase', undefined)}
                extra={
                  <div className="w-28">
                    <TooltipLabel
                      label={__t('Every')}
                      code="chase_every"
                      desc={__t('50 Hz ticks between repeated chase sounds.')}
                      htmlFor="actor-snd-chase-every"
                    />
                    <UnitNumberInput
                      id="actor-snd-chase-every"
                      min={1}
                      max={500}
                      step={1}
                      unit="t"
                      disabled={soundsCfg.chase === undefined}
                      value={soundsCfg.chaseEvery}
                      onChange={(e) => updateSounds({ chaseEvery: Number(e.target.value) })}
                    />
                  </div>
                }
              />
            </div>
          </ActorCollapsibleSection>

          <ActorCollapsibleSection
            title={__t('Movement & Lifecycle')}
            code="walk / jump / hurt / die"
            desc={__t('Footstep, jump, damage reaction, and death sounds.')}
            badge={moveCount > 0 ? `${moveCount}` : undefined}
            defaultOpen
          >
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <SoundSlotRow
                id="actor-snd-walk"
                role="walk"
                label="Walk Sound"
                code="sounds.walk"
                desc="Repeated footstep sound while patrolling on land."
                value={soundsCfg.walk}
                asset={files.walk}
                onChangeValue={(v) => updateSounds({ walk: v })}
                onUpload={(a) => setRoleFile('walk', a)}
                onRemoveUpload={() => setRoleFile('walk', undefined)}
                extra={
                  <div className="w-28">
                    <TooltipLabel
                      label={__t('Every')}
                      code="walk_every"
                      desc={__t('50 Hz ticks between walk sounds.')}
                      htmlFor="actor-snd-walk-every"
                    />
                    <UnitNumberInput
                      id="actor-snd-walk-every"
                      min={1}
                      max={500}
                      step={1}
                      unit="t"
                      disabled={soundsCfg.walk === undefined}
                      value={soundsCfg.walkEvery}
                      onChange={(e) => updateSounds({ walkEvery: Number(e.target.value) })}
                    />
                  </div>
                }
              />
              <SoundSlotRow
                id="actor-snd-jump"
                role="jump"
                label="Jump Sound"
                code="sounds.jump"
                desc="Played on patrol or chase jumps."
                value={soundsCfg.jump}
                asset={files.jump}
                onChangeValue={(v) => updateSounds({ jump: v })}
                onUpload={(a) => setRoleFile('jump', a)}
                onRemoveUpload={() => setRoleFile('jump', undefined)}
              />
              <SoundSlotRow
                id="actor-snd-hurt"
                role="hurt"
                label="Hurt Sound"
                code="sounds.hurt"
                desc="Played when hit while surviving damage."
                value={soundsCfg.hurt}
                asset={files.hurt}
                onChangeValue={(v) => updateSounds({ hurt: v })}
                onUpload={(a) => setRoleFile('hurt', a)}
                onRemoveUpload={() => setRoleFile('hurt', undefined)}
              />
              <SoundSlotRow
                id="actor-snd-die"
                role="die"
                label="Die Sound"
                code="sounds.die"
                desc="Played on actor death or despawn."
                value={soundsCfg.die}
                asset={files.die}
                onChangeValue={(v) => updateSounds({ die: v })}
                onUpload={(a) => setRoleFile('die', a)}
                onRemoveUpload={() => setRoleFile('die', undefined)}
              />
            </div>
          </ActorCollapsibleSection>

          <ActorCollapsibleSection
            title={__t('Firing Sounds')}
            code="charge_sound / fire_sound / empty_sound"
            desc={__t('Optional sounds played on firing windup, each shot, and empty ammo.')}
            badge={firingCount > 0 ? `${firingCount}` : undefined}
            defaultOpen
          >
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <SoundSlotRow
                id="actor-snd-charge"
                role="charge"
                label="Charge / Windup"
                code="firing.charge_sound"
                desc="Played at start of windup before firing."
                value={fcfg.chargeSound}
                asset={files.charge}
                onChangeValue={(v) => updateFiring({ chargeSound: v })}
                onUpload={(a) => setRoleFile('charge', a)}
                onRemoveUpload={() => setRoleFile('charge', undefined)}
              />
              <SoundSlotRow
                id="actor-snd-fire"
                role="fire"
                label="Fire Sound"
                code="firing.fire_sound"
                desc="Played on each fired shot."
                value={fcfg.fireSound}
                asset={files.fire}
                onChangeValue={(v) => updateFiring({ fireSound: v })}
                onUpload={(a) => setRoleFile('fire', a)}
                onRemoveUpload={() => setRoleFile('fire', undefined)}
              />
              <SoundSlotRow
                id="actor-snd-empty"
                role="empty"
                label="Empty Ammo Sound"
                code="firing.empty_sound"
                desc="Played once per turn when out of ammo with a valid target."
                value={fcfg.emptySound}
                asset={files.empty}
                onChangeValue={(v) => updateFiring({ emptySound: v })}
                onUpload={(a) => setRoleFile('empty', a)}
                onRemoveUpload={() => setRoleFile('empty', undefined)}
              />
            </div>
          </ActorCollapsibleSection>
        </div>
      )}
    </div>
  );
};
