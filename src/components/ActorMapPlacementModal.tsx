import React from 'react';
import { MapPin, X } from 'lucide-react';
import type { ActorBaseConfig, ActorMapFacing, ActorMapPlacementConfig, ActorMapTeam, WeaponProject } from '../types/weapon';
import {
  ACTOR_MAP_CLEAR_WITH,
  ACTOR_MAP_FACINGS,
  ACTOR_MAP_TEAMS,
  actorMapDefaultHealth,
  actorMapKindId,
  DEFAULT_ACTOR_BASE,
  mergeActorBaseConfig,
  mergeActorMapConfig,
} from '../data/actorBase';
import { t as __t, Rich } from '../i18n';

interface Props {
  open: boolean;
  onClose: () => void;
  project: WeaponProject;
  cfg: ActorBaseConfig;
  onUpdate: (patch: Partial<ActorBaseConfig>) => void;
}

const inputClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

const labelClass = 'mb-1 block text-[11px] font-medium text-stone-600 dark:text-stone-300';

export const ActorMapPlacementModal: React.FC<Props> = ({
  open,
  onClose,
  project,
  cfg,
  onUpdate,
}) => {
  if (!open) return null;
  const mapCfg = mergeActorMapConfig(cfg.map);
  const base = mergeActorBaseConfig({ ...DEFAULT_ACTOR_BASE, ...cfg });
  const defaultHealth = actorMapDefaultHealth(project);
  const derivedKind = actorMapKindId({ ...project, actorBase: { ...base, map: { ...mapCfg, kindId: '' } } });
  const updateMap = (patch: Partial<ActorMapPlacementConfig>) => {
    onUpdate({ map: mergeActorMapConfig({ ...mapCfg, ...patch }) });
  };
  const iconPath =
    base.spriteMode === 'custom'
      ? `sprites/${project.id.split('.').pop() || 'actor'}/actor.png`
      : project.customIconFile
        ? `sprites/${project.id.split('.').pop() || 'actor'}/icon.png`
        : '';
  const healthText = mapCfg.health === null ? '' : String(mapCfg.health);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={__t('Map Placement')}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900">
        <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-stone-800 dark:bg-stone-900/95">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-forge-500" aria-hidden="true" />
            <h3 className="font-heading text-sm font-semibold text-stone-900 dark:text-stone-100">
              {__t('Map Placement')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-stone-800 dark:hover:text-stone-200"
            aria-label={__t('Close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-xs dark:border-stone-700 dark:bg-stone-950/40">
            <input
              type="checkbox"
              checked={mapCfg.enabled}
              onChange={(event) => updateMap({ enabled: event.target.checked })}
              className="mt-0.5 h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
            />
            <span>
              <span className="block font-semibold text-stone-900 dark:text-stone-100">
                {__t('Enable Map Studio placement')}
              </span>
              <span className="mt-0.5 block leading-snug text-stone-500 dark:text-stone-400">
                {__t('Exports a map object kind and a feature component. A map that uses the kind places this actor at the first turn start.')}
              </span>
            </span>
          </label>

          {!cfg.enabled && (
            <p className="rounded-xl border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
              {__t('Enable Actor Mode in the main card for map placement to export.')}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="actor-map-label">
                {__t('Map Label')}
              </label>
              <input
                id="actor-map-label"
                type="text"
                value={mapCfg.label}
                placeholder={project.name || project.id}
                onChange={(event) => updateMap({ label: event.target.value })}
                className={inputClass}
              />
              <p className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">
                {__t('Shown in Map Studio. Empty uses the actor name.')}
              </p>
            </div>
            <div>
              <label className={labelClass} htmlFor="actor-map-category">
                {__t('Category')}
              </label>
              <input
                id="actor-map-category"
                type="text"
                value={mapCfg.category}
                placeholder={__t('Actors')}
                onChange={(event) => updateMap({ category: event.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="actor-map-kind">
                {__t('Kind ID')}
              </label>
              <input
                id="actor-map-kind"
                type="text"
                value={mapCfg.kindId}
                placeholder={derivedKind}
                onChange={(event) => updateMap({ kindId: event.target.value })}
                className={`${inputClass} font-mono`}
              />
              <p className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">
                {__t('Optional namespaced map object id. Empty derives it from the actor id.')}
              </p>
            </div>
            <div>
              <label className={labelClass} htmlFor="actor-map-clear">
                {__t('Object Clearers')}
              </label>
              <select
                id="actor-map-clear"
                value={mapCfg.clearWith}
                onChange={(event) => updateMap({ clearWith: event.target.value })}
                className={inputClass}
              >
                {ACTOR_MAP_CLEAR_WITH.map((value) => (
                  <option key={value || 'none'} value={value}>
                    {value ? __t(value) : __t('None')}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">
                {__t('Skips placements inside map object clearers of this category.')}
              </p>
            </div>
          </div>

          <div>
            <label className={labelClass} htmlFor="actor-map-description">
              {__t('Description')}
            </label>
            <textarea
              id="actor-map-description"
              rows={2}
              value={mapCfg.description}
              placeholder={project.description || ''}
              onChange={(event) => updateMap({ description: event.target.value })}
              className={inputClass}
            />
          </div>

          <div className="border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              {__t('Map Parameter Defaults')}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className={labelClass} htmlFor="actor-map-health">
                  {__t('Health')}
                </label>
                <input
                  id="actor-map-health"
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  value={healthText}
                  placeholder={String(defaultHealth)}
                  onChange={(event) => {
                    const raw = event.target.value.trim();
                    updateMap({ health: raw === '' ? null : Number(raw) });
                  }}
                  className={inputClass}
                />
                <p className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">
                  {__t('Map default. Empty uses the Actor Base HP.')}
                </p>
              </div>
              <div>
                <label className={labelClass} htmlFor="actor-map-team">
                  {__t('Team')}
                </label>
                <select
                  id="actor-map-team"
                  value={mapCfg.team}
                  onChange={(event) => updateMap({ team: event.target.value as ActorMapTeam })}
                  className={inputClass}
                >
                  {ACTOR_MAP_TEAMS.map((team) => (
                    <option key={team} value={team}>
                      {__t(team)}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">
                  {__t('Neutral is ownerless with no team tint.')}
                </p>
              </div>
              <div>
                <label className={labelClass} htmlFor="actor-map-facing">
                  {__t('Facing')}
                </label>
                <select
                  id="actor-map-facing"
                  value={mapCfg.facing}
                  onChange={(event) => updateMap({ facing: event.target.value as ActorMapFacing })}
                  className={inputClass}
                >
                  {ACTOR_MAP_FACINGS.map((facing) => (
                    <option key={facing} value={facing}>
                      {__t(facing === 'auto' ? 'Auto' : facing === 'left' ? 'Left' : 'Right')}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">
                  {__t('Auto looks toward the middle of the map.')}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-950/40 dark:text-stone-300">
            <Rich
              text="<strong>Map Studio preview:</strong> {preview}. <strong>Team:</strong> {team}. <strong>Health:</strong> {health}."
              vars={{
                preview: iconPath
                  ? __t('the actor sprite as the kind icon and a sprite preview')
                  : __t('a plan outline (no bundle PNG icon available)'),
                team: __t('a colour uses the first living worm of that team; with none, it logs once and places as Neutral'),
                health: __t('0 disables health'),
              }}
            />
            {iconPath && (
              <div className="mt-1 font-mono text-[10px] text-stone-500 dark:text-stone-400">
                icon = {iconPath}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
