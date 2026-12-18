import React, { useRef, useState } from 'react';
import { Bot, MapPin, Shield, Sparkles, Trash2, Upload } from 'lucide-react';
import type {
  ActorAiActiveOn,
  ActorAiAggroOn,
  ActorAiConfig,
  ActorAiDirMode,
  ActorAiEngageMode,
  ActorAiMode,
  ActorAiVertMode,
  ActorAiWallAction,
  ActorArtConfig,
  ActorArtRotMode,
  ActorArtStateSpec,
  ActorBaseConfig,
  ActorBodyShape,
  ActorGrabMode,
  ActorHitByConfig,
  ActorHitsConfig,
  ActorLayer,
  ActorPhysicsProfile,
  ActorPushedByConfig,
  ActorSoundsConfig,
  ActorStateKey,
  WeaponProject,
} from '../types/weapon';
import {
  ACTOR_BASE_PRESETS,
  STOCK_ROAMING_ACTOR_SOURCES,
  bodyShapeAllowsStampMask,
  DEFAULT_ACTOR_AI,
  DEFAULT_ACTOR_ART,
  DEFAULT_ACTOR_BASE,
  DEFAULT_ACTOR_SOUNDS,
  mergeActorAiConfig,
  mergeActorArtConfig,
  roamingToActorPatch,
  mergeActorBaseConfig,
  mergeActorMapConfig,
  mergeActorSoundsConfig,
  supportsActorBase,
} from '../data/actorBase';
import { DEFAULT_MINE_LAUNCH, mergeMineLaunchConfig } from '../data/mineLaunch';
import { actorMaskPath, actorSpritePath, actorStateSpritePath } from '../utils/luaGenerator';
import { imagePixelSize } from '../utils/imagePixelSize';
import { resolveEngineSpriteStrip } from '../utils/sheetFrames';
import { stockSpritePreviewFor } from '../utils/stockSpritePreview';
import { SheetFrameWarning } from './SheetFrameWarning';
import { SectionHeader, SubSectionTitle, TooltipLabel, UnitNumberInput } from './RecordEditor';
import { t as __t, Rich } from '../i18n';
import { ActorMapPlacementModal } from './ActorMapPlacementModal';

interface Props {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
}

const selectClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

const HIT_CATEGORIES: { id: keyof ActorHitsConfig; label: string }[] = [
  { id: 'land', label: 'Land' },
  { id: 'worms', label: 'Worms' },
  { id: 'objects', label: 'Objects & Actors' },
  { id: 'crates', label: 'Crates' },
  { id: 'mines', label: 'Mines' },
  { id: 'missiles', label: 'Missiles' },
];

const HIT_BY_CATEGORIES: { id: keyof ActorHitByConfig; label: string }[] = [
  { id: 'worms', label: 'Worms' },
  { id: 'bullets', label: 'Bullets' },
  { id: 'missiles', label: 'Missiles' },
  { id: 'arrows', label: 'Arrows' },
  { id: 'mines', label: 'Mines' },
  { id: 'actors', label: 'Actors' },
  { id: 'melee', label: 'Melee' },
  { id: 'fire', label: 'Fire' },
  { id: 'dragon_ball', label: 'Dragon Ball' },
  { id: 'blasts', label: 'Blasts' },
];

const PUSHED_BY_CATEGORIES: { id: keyof ActorPushedByConfig; label: string }[] = [
  { id: 'worms', label: 'Worms' },
  { id: 'missiles', label: 'Missiles' },
  { id: 'arrows', label: 'Arrows' },
  { id: 'mines', label: 'Mines' },
  { id: 'actors', label: 'Actors' },
];

const ART_STATE_KEYS: { key: ActorStateKey; label: string; hint: string }[] = [
  { key: 'idle', label: 'Idle', hint: 'Default resting/standing sprite (stock ID name e.g. wbrth1 or bundle path).' },
  { key: 'walk', label: 'Walk', hint: 'Used during grounded patrol / walking movement (e.g. wwalk).' },
  { key: 'jump', label: 'Jump', hint: 'Used while airborne or hopping over walls (e.g. wjump).' },
  { key: 'fly', label: 'Fly', hint: 'Used during flying patrol (e.g. wflylnk).' },
  { key: 'chase', label: 'Chase', hint: 'Used when locked on to a target worm.' },
  { key: 'orbit', label: 'Orbit', hint: 'Used while circling a target before detonation.' },
  { key: 'hurt', label: 'Hurt', hint: 'Optional reaction sprite when taking damage.' },
];

const parseSoundValue = (raw: string): number | string | undefined => {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed;
};

export const ActorBaseCard: React.FC<Props> = ({ project, onChange }) => {
  const cfg = mergeActorBaseConfig(project.actorBase);
  const supported = supportsActorBase(project);
  const [mapOpen, setMapOpen] = useState(false);
  const mapCfg = mergeActorMapConfig(cfg.map);
  const mapStatus = mapCfg.enabled
    ? (mapCfg.label.trim() || project.name || project.id)
    : __t('Off');
  const spriteRef = useRef<HTMLInputElement>(null);
  const maskRef = useRef<HTMLInputElement>(null);
  const stateFileRefs = useRef<Partial<Record<ActorStateKey, HTMLInputElement | null>>>({});

  const update = (patch: Partial<ActorBaseConfig>) => {
    const next = mergeActorBaseConfig({ ...DEFAULT_ACTOR_BASE, ...cfg, ...patch });
    const payload: Partial<WeaponProject> = { actorBase: next };
    if (patch.enabled === true && project.mineLaunch?.enabled) {
      payload.mineLaunch = {
        ...DEFAULT_MINE_LAUNCH,
        ...mergeMineLaunchConfig(project.mineLaunch),
        enabled: false,
      };
    }
    onChange(payload);
  };

  const applyPhysics = (physics: ActorPhysicsProfile) => {
    const patch: Partial<ActorBaseConfig> = { physics };
    if (physics === 'flying') {
      patch.gravity = 0;
      patch.grab = 'projectile';
      patch.stampMask = false;
    } else if (physics === 'gravity') {
      if (cfg.gravity === 0) patch.gravity = 1;
      if (cfg.grab === 'projectile') patch.grab = 'object';
    } else if (physics === 'mine') {
      if (cfg.gravity === 0) patch.gravity = 1;
      patch.persist = true;
      patch.stampMask = false;
    }
    update(patch);
  };

  const handleSpriteFile = (file: File) => {
    if (cfg.spritePreviewUrl) URL.revokeObjectURL(cfg.spritePreviewUrl);
    const previewUrl = URL.createObjectURL(file);
    const isGif = /\.gif$/i.test(file.name);
    update({
      spriteMode: 'custom',
      spriteFile: file,
      spritePreviewUrl: previewUrl,
      spriteFrames: 1,
    });
    if (!isGif) {
      void imagePixelSize(previewUrl)
        .then(({ width, height }) => {
          const layout = resolveEngineSpriteStrip(width, height, { columns: 1 });
          if (layout.frames > 1) {
            update({
              spriteMode: 'custom',
              spriteFile: file,
              spritePreviewUrl: previewUrl,
              spriteFrames: layout.frames,
            });
          }
        })
        .catch(() => {});
    }
  };

  const handleMaskFile = (file: File) => {
    if (cfg.maskPreviewUrl) URL.revokeObjectURL(cfg.maskPreviewUrl);
    const previewUrl = URL.createObjectURL(file);
    update({
      bodyShape: 'mask_png',
      maskFile: file,
      maskPreviewUrl: previewUrl,
    });
  };

  const num = (
    id: string,
    label: string,
    code: string,
    hint: string,
    key: keyof ActorBaseConfig,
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
        onChange={(e) => update({ [key]: Number(e.target.value) } as Partial<ActorBaseConfig>)}
        unit={opts.unit}
      />
    </div>
  );

  const aiCfg = mergeActorAiConfig(cfg.ai ?? DEFAULT_ACTOR_AI);
  const artCfg = mergeActorArtConfig(cfg.art ?? DEFAULT_ACTOR_ART);
  const soundsCfg = mergeActorSoundsConfig(cfg.sounds ?? DEFAULT_ACTOR_SOUNDS);

  const updateAi = (patch: Partial<ActorAiConfig>) => {
    update({ ai: mergeActorAiConfig({ ...aiCfg, ...patch }) });
  };

  const updateArt = (patch: Partial<ActorArtConfig>) => {
    update({ art: mergeActorArtConfig({ ...artCfg, ...patch }) });
  };

  const updateArtState = (key: ActorStateKey, patch: Partial<ActorArtStateSpec>) => {
    const prev = artCfg.states[key] ?? { sprite: '' };
    const nextSpec: ActorArtStateSpec = { ...prev, ...patch };
    if (patch.sprite !== undefined && patch.sprite.trim() !== (prev.sprite ?? '').trim()) {
      if (patch.file === undefined && prev.previewUrl && patch.sprite.trim() !== actorStateSpritePath(project, key)) {
        URL.revokeObjectURL(prev.previewUrl);
        delete nextSpec.file;
        delete nextSpec.previewUrl;
        delete nextSpec.fileName;
      }
      const stock = stockSpritePreviewFor(patch.sprite.trim());
      if (stock) {
        if (patch.frames === undefined) nextSpec.frames = stock.frames;
        if (patch.fps === undefined) nextSpec.fps = stock.fps;
      }
    }
    const nextStates = { ...artCfg.states };
    if ((!nextSpec.sprite || !nextSpec.sprite.trim()) && !nextSpec.file && !nextSpec.previewUrl) {
      delete nextStates[key];
    } else {
      nextStates[key] = nextSpec;
    }
    updateArt({ states: nextStates });
  };

  const handleArtStateFile = (key: ActorStateKey, file: File) => {
    const prev = artCfg.states[key];
    if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
    const previewUrl = URL.createObjectURL(file);
    const outPath = actorStateSpritePath(project, key);
    const isGif = /\.gif$/i.test(file.name);
    updateArtState(key, {
      sprite: outPath,
      file,
      previewUrl,
      fileName: file.name,
      frames: 1,
      fps: prev?.fps ?? (key === 'jump' ? 25 : 15),
    });
    if (!isGif) {
      void imagePixelSize(previewUrl)
        .then(({ width, height }) => {
          const layout = resolveEngineSpriteStrip(width, height, { columns: 1 });
          if (layout.frames > 1) {
            updateArtState(key, {
              sprite: outPath,
              file,
              previewUrl,
              fileName: file.name,
              frames: layout.frames,
              fps: prev?.fps ?? (key === 'jump' ? 25 : 15),
            });
          }
        })
        .catch(() => {});
    }
  };

  const clearArtStateFile = (key: ActorStateKey) => {
    const prev = artCfg.states[key];
    if (!prev) return;
    if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl);
    const nextStates = { ...artCfg.states };
    if (prev.sprite === actorStateSpritePath(project, key)) {
      delete nextStates[key];
    } else {
      const cleaned = { ...prev };
      delete cleaned.file;
      delete cleaned.previewUrl;
      delete cleaned.fileName;
      nextStates[key] = cleaned;
    }
    updateArt({ states: nextStates });
  };

  const updateSounds = (patch: Partial<ActorSoundsConfig>) => {
    update({ sounds: mergeActorSoundsConfig({ ...soundsCfg, ...patch }) });
  };

  const aiNum = (
    id: string,
    label: string,
    code: string,
    hint: string,
    key: keyof ActorAiConfig,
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
        value={aiCfg[key] as number}
        onChange={(e) => updateAi({ [key]: Number(e.target.value) } as Partial<ActorAiConfig>)}
        unit={opts.unit}
      />
    </div>
  );

  const stampAllowed = bodyShapeAllowsStampMask(cfg.bodyShape);
  const spriteOutPath = actorSpritePath(project);
  const maskOutPath = actorMaskPath(project);

  const activeLibHooks: string[] = [];
  if (project.emitter?.enabled) activeLibHooks.push('Emitter');
  if (project.explosionEffect?.enabled) activeLibHooks.push('Explosion FX');
  if (project.contactAura?.enabled) activeLibHooks.push('Contact Aura');
  if (project.ribbonTrail?.enabled) activeLibHooks.push('Ribbon Trail');
  if (project.fireSequence?.enabled) activeLibHooks.push('Fire Sequential');

  return (
    <div className="space-y-5">
      <SectionHeader
        title={__t('Actor Base Maker')}
        code="wa.actors.spawn"
        icon={<Bot className="h-4 w-4 text-forge-500" aria-hidden="true" />}
        desc={__t('Build a persistent Lua actor base (sentry, turret, drone, or physical prop) instead of a native weapon record. Use this to generate the clean spawn, collision body, team tint, HP, and death plumbing, then extend its brain in Custom Hooks or your Lua editor.')}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMapOpen(true)}
              disabled={!supported}
              title={__t('Configure how this actor is placed in Map Studio.')}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                mapCfg.enabled
                  ? 'border-sky-400/70 bg-sky-50/70 text-sky-900 dark:border-sky-600/60 dark:bg-sky-950/35 dark:text-sky-100'
                  : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-semibold">{__t('Map placement')}</span>
              <span className="max-w-28 truncate rounded bg-black/5 px-1.5 py-0.5 text-[10px] font-medium text-stone-600 dark:bg-white/10 dark:text-stone-300">
                {mapStatus}
              </span>
            </button>
            <label
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
                cfg.enabled
                  ? 'border-forge-400/70 bg-forge-50/70 dark:border-forge-600/60 dark:bg-forge-950/35'
                  : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800/80 dark:hover:border-stone-600'
              }`}
            >
              <input
                id="actor-base-enabled"
                type="checkbox"
                checked={cfg.enabled}
                disabled={!supported}
                onChange={(e) => update({ enabled: e.target.checked })}
                className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
              />
              <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                {__t('Enable Actor Mode')}
              </span>
            </label>
          </div>
        }
      />

      {!supported ? (
        <p className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-500 dark:bg-stone-950/40 dark:text-stone-400">
          {__t('Actor Base mode spawns via on_fire, so it requires a Power launcher, Hitscan gun, or Drop slot (without Canister or Melee).')}
        </p>
      ) : (
        <>
          <div className="rounded-xl border border-sky-200/80 bg-sky-50/60 px-3.5 py-2.5 text-xs leading-relaxed text-sky-950 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-200">
            <Rich text="<strong>Persistent Entity, Not a Weapon Record:</strong> Unlike a native missile or mine, an Actor lives in the world across turns via <code>wa.actors.spawn</code> (like Sentry Guns, PyroMan Turrets, or Keeper Bees). Enabling this hides all weapon record tabs and <strong>Flight</strong> so you can configure the actor base cleanly, attach <strong>Emitter</strong>, <strong>Explosion FX</strong>, <strong>Contact Aura</strong>, or <strong>Fire Sequential</strong>, and later add your AI loop on top." />
          </div>

          {project.mineLaunch?.enabled && !cfg.enabled && (
            <p className="rounded-xl border border-amber-300 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
              {__t('Thrown Mine is currently active. Enabling Actor Mode will automatically turn off Thrown Mine.')}
            </p>
          )}

          {/* Presets */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              <Sparkles className="h-3 w-3 text-forge-500" aria-hidden="true" />
              <span>{__t('Base Templates')}</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {ACTOR_BASE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={__t(preset.hint)}
                  onClick={() => update({ enabled: true, ...preset.patch })}
                  className="group cursor-pointer rounded-lg border border-stone-200/90 bg-stone-50/60 px-3 py-2 text-left transition-colors hover:border-forge-400 hover:bg-forge-50/50 dark:border-stone-800 dark:bg-stone-950/40 dark:hover:border-forge-600/70 dark:hover:bg-forge-950/25"
                >
                  <div className="truncate text-xs font-semibold text-stone-900 group-hover:text-forge-700 dark:text-stone-100 dark:group-hover:text-forge-300">
                    {__t(preset.label)}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
                    {__t(preset.hint)}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 1. Display Art & Origin */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t('Display Art & Origin')}
              code="sprite / origin / a:gfx"
              desc={__t('Visual sprite strip drawn on the actor, origin anchor, and optional 6-team color tint.')}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <TooltipLabel
                  label={__t('Display Sprite')}
                  code="sprite"
                  desc={__t('Pack PNG/GIF strip drawn by WA, or None (sprite = false) for custom multi-part draw code.')}
                  htmlFor="actor-sprite-mode"
                />
                <select
                  id="actor-sprite-mode"
                  className={selectClass}
                  value={cfg.spriteMode}
                  onChange={(e) =>
                    update({ spriteMode: e.target.value === 'none' ? 'none' : 'custom' })
                  }
                >
                  <option value="custom">{__t('Pack Sprite Sheet')}</option>
                  <option value="none">{__t('None / Custom Drawn (false)')}</option>
                </select>
              </div>

              <div>
                <TooltipLabel
                  label={__t('Origin Anchor')}
                  code="origin"
                  desc={__t('Bottom places feet at (x, y) like Sentry turrets. Center places middle at (x, y) like Drones/Bees.')}
                  htmlFor="actor-origin"
                />
                <select
                  id="actor-origin"
                  className={selectClass}
                  value={cfg.origin}
                  onChange={(e) =>
                    update({ origin: e.target.value === 'center' ? 'center' : 'bottom' })
                  }
                >
                  <option value="bottom">{__t('Bottom (Turret / Prop)')}</option>
                  <option value="center">{__t('Center (Drone / Projectile)')}</option>
                </select>
              </div>

              {num('actor-scale', 'Draw Scale', 'a:gfx{ scale }', 'Visual scale multiplier applied via a:gfx.', 'scale', {
                min: 0.1,
                max: 8,
                step: 0.1,
                unit: 'x',
              })}

              <div>
                <TooltipLabel
                  label={__t('Sprite Offset X')}
                  code="art.offset_x"
                  desc={__t('Horizontal visual offset of the actor sprite in pixels.')}
                  htmlFor="actor-sprite-offset-x"
                />
                <UnitNumberInput
                  id="actor-sprite-offset-x"
                  min={-120}
                  max={120}
                  step={1}
                  unit="px"
                  value={artCfg.offsetX}
                  onChange={(e) => updateArt({ offsetX: Number(e.target.value) })}
                />
              </div>

              <div>
                <TooltipLabel
                  label={__t('Sprite Offset Y')}
                  code="art.offset_y"
                  desc={__t('Vertical visual offset of the actor sprite in pixels (negative is up).')}
                  htmlFor="actor-sprite-offset-y"
                />
                <UnitNumberInput
                  id="actor-sprite-offset-y"
                  min={-120}
                  max={120}
                  step={1}
                  unit="px"
                  value={artCfg.offsetY}
                  onChange={(e) => updateArt({ offsetY: Number(e.target.value) })}
                />
              </div>

              <div className="flex items-end pb-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                  <input
                    id="actor-team-tint"
                    type="checkbox"
                    checked={cfg.teamColorMod}
                    onChange={(e) => update({ teamColorMod: e.target.checked })}
                    className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                  />
                  <span title={__t('Reads worm.alliance (0..5) and applies WA 6-team tint via a:gfx{ tint = ... }.')}>
                    {__t('Team Color Mod (6-team tint)')}
                  </span>
                </label>
              </div>
            </div>

            {cfg.spriteMode === 'custom' && (
              <div className="space-y-3 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3.5 dark:border-stone-800 dark:bg-stone-950/40">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {cfg.spritePreviewUrl ? (
                      <img
                        src={cfg.spritePreviewUrl}
                        alt={__t('Actor sprite preview')}
                        className="h-12 w-12 rounded-lg border border-stone-200 bg-stone-900/10 object-contain p-1 dark:border-stone-700"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-dashed border-stone-300 text-[10px] font-mono text-stone-400 dark:border-stone-700">
                        PNG
                      </div>
                    )}
                    <div>
                      <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                        {cfg.spriteFile ? cfg.spriteFile.name : __t('Default placeholder sprite (upload PNG/GIF)')}
                      </div>
                      <div className="font-mono text-[11px] text-stone-500 dark:text-stone-400">
                        {spriteOutPath}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={spriteRef}
                      type="file"
                      accept="image/png,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSpriteFile(f);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => spriteRef.current?.click()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{__t('Upload Sprite')}</span>
                    </button>
                    {cfg.spriteFile && (
                      <button
                        type="button"
                        onClick={() => {
                          if (cfg.spritePreviewUrl) URL.revokeObjectURL(cfg.spritePreviewUrl);
                          update({ spriteFile: undefined, spritePreviewUrl: undefined, spriteFrames: 1 });
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
                        title={__t('Clear uploaded sprite')}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {num('actor-sprite-frames', 'Strip Frames', 'frames', 'Vertical frames in the PNG sheet (mod.toml declaration).', 'spriteFrames', {
                    min: 1,
                    max: 256,
                  })}
                  {num('actor-sprite-fps', 'Animation FPS', 'fps', 'Playback rate declared in mod.toml.', 'spriteFps', {
                    min: 1,
                    max: 50,
                    unit: 'fps',
                  })}
                  <div className="flex items-end pb-1.5">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                      <input
                        id="actor-loop"
                        type="checkbox"
                        checked={cfg.loop}
                        onChange={(e) => update({ loop: e.target.checked })}
                        className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                      />
                      <span>{__t('Loop Animation (loop = true)')}</span>
                    </label>
                  </div>
                </div>

                <SheetFrameWarning preview={cfg.spritePreviewUrl} frames={cfg.spriteFrames} />
              </div>
            )}
          </div>

          {/* 2. Physics & Persistence */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t('Physics & Persistence')}
              code="gravity / persist / drown / grab / body.physics"
              desc={__t('Controls how WA moves and keeps the actor alive across turns.')}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <TooltipLabel
                  label={__t('Physics Profile')}
                  code="physics"
                  desc={__t('Standard Gravity for turrets/props, Flying (gravity = 0) for bees/drones, or Mine Physics (body.physics = "mine") for native slope settling and bounce.')}
                  htmlFor="actor-physics"
                />
                <select
                  id="actor-physics"
                  className={selectClass}
                  value={cfg.physics}
                  onChange={(e) => applyPhysics(e.target.value as ActorPhysicsProfile)}
                >
                  <option value="gravity">{__t('Standard Gravity (Sentry / Prop)')}</option>
                  <option value="flying">{__t('Flying / Gravity-less (Drone / Bee)')}</option>
                  <option value="mine">{__t('Native Mine Physics (body.physics = "mine")')}</option>
                </select>
              </div>

              {num('actor-gravity', 'Gravity Factor', 'gravity', 'Numeric gravity factor (0 = weightless, 1 = normal WA gravity).', 'gravity', {
                min: 0,
                max: 5,
                step: 0.1,
                unit: 'g',
              })}

              <div>
                <TooltipLabel
                  label={__t('Grab Behavior')}
                  code="grab"
                  desc={__t('How pickup tools (like Gravity Gun) treat this actor.')}
                  htmlFor="actor-grab"
                />
                <select
                  id="actor-grab"
                  className={selectClass}
                  value={cfg.grab}
                  onChange={(e) => update({ grab: e.target.value as ActorGrabMode })}
                >
                  <option value="object">{__t('Object (true)')}</option>
                  <option value="projectile">{__t('Projectile ("projectile")')}</option>
                  <option value="worm">{__t('Worm / Vehicle ("worm")')}</option>
                  <option value="none">{__t('Not Grabbable (false)')}</option>
                </select>
              </div>

              {num('actor-magnetic', 'Magnetic Susceptibility', 'magnetic', '0 = ignores magnetic fields, 1 = standard pull.', 'magnetic', {
                min: 0,
                max: 5,
                step: 0.1,
              })}
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input
                  id="actor-persist"
                  type="checkbox"
                  checked={cfg.persist}
                  onChange={(e) => update({ persist: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span title={__t('Keep the actor alive across turn transitions (persist = true).')}>
                  {__t('Persist Across Turns (persist)')}
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input
                  id="actor-drown"
                  type="checkbox"
                  checked={cfg.drown}
                  onChange={(e) => update({ drown: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span title={__t('Remove actor automatically when it reaches the water line.')}>
                  {__t('Drown in Water (drown)')}
                </span>
              </label>
            </div>
          </div>

          {/* 3. Collision Body & Filters */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t('Collision Body & Masks')}
              code="body = { shape, layer, hits, hit_by, pushed_by, mask }"
              desc={__t('Native WA collision shape, walk-grid mask stamping, and incoming/outgoing hit categories.')}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <TooltipLabel
                  label={__t('Body Shape')}
                  code="body.shape"
                  desc={__t('Worm or Missile built-in collider, Sprite alpha outline (frame 0), Custom Mask PNG outline, or None (no native body).')}
                  htmlFor="actor-body-shape"
                />
                <select
                  id="actor-body-shape"
                  className={selectClass}
                  value={cfg.bodyShape}
                  onChange={(e) => update({ bodyShape: e.target.value as ActorBodyShape })}
                >
                  <option value="worm">{__t('Worm Shape ("worm")')}</option>
                  <option value="missile">{__t('Missile Shape ("missile")')}</option>
                  <option value="sprite">{__t('Display Sprite Outline ("sprite")')}</option>
                  <option value="mask_png">{__t('Custom Mask PNG (bare outline)')}</option>
                  <option value="none">{__t('No Collision Body (visual only)')}</option>
                </select>
              </div>

              <div>
                <TooltipLabel
                  label={__t('Collision Layer')}
                  code="body.layer"
                  desc={__t('Object (layer 17, oil drum layer, hit by fires/guns/worms) or Missile (layer 15).')}
                  htmlFor="actor-body-layer"
                />
                <select
                  id="actor-body-layer"
                  className={selectClass}
                  disabled={cfg.bodyShape === 'none'}
                  value={cfg.bodyLayer}
                  onChange={(e) => update({ bodyLayer: e.target.value as ActorLayer })}
                >
                  <option value="object">{__t('Object Layer (17, Oil Drum)')}</option>
                  <option value="missile">{__t('Missile Layer (15)')}</option>
                </select>
              </div>

              <div className="flex flex-col justify-end gap-1.5 pb-1">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                  <input
                    id="actor-planter-ignore"
                    type="checkbox"
                    checked={cfg.planterIgnore}
                    disabled={cfg.bodyShape === 'none'}
                    onChange={(e) => update({ planterIgnore: e.target.checked })}
                    className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                  />
                  <span title={__t('Calls a:collision_ignore(worm, true) at spawn and clears it once the planter moves clear.')}>
                    {__t('Planter Passage (collision_ignore)')}
                  </span>
                </label>
              </div>
            </div>

            {cfg.bodyShape === 'mask_png' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/40">
                <div className="flex items-center gap-3">
                  {cfg.maskPreviewUrl ? (
                    <img
                      src={cfg.maskPreviewUrl}
                      alt={__t('Actor collision mask preview')}
                      className="h-10 w-10 rounded-md border border-stone-200 bg-stone-900/10 object-contain p-0.5 dark:border-stone-700"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-md border border-dashed border-stone-300 px-0.5 text-center text-[9px] font-mono leading-tight text-stone-400 dark:border-stone-700">
                      {__t("MASK")}
                    </div>
                  )}
                  <div>
                    <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                      {cfg.maskFile ? cfg.maskFile.name : __t('Upload bare collision outline PNG (1..256 px)')}
                    </div>
                    <div className="font-mono text-[11px] text-stone-500 dark:text-stone-400">
                      {maskOutPath}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={maskRef}
                    type="file"
                    accept="image/png"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleMaskFile(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => maskRef.current?.click()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{__t('Upload Mask PNG')}</span>
                  </button>
                </div>
              </div>
            )}

            {cfg.bodyShape !== 'none' && (
              <div className="space-y-3 rounded-xl border border-stone-200/80 bg-stone-50/60 p-3.5 dark:border-stone-800 dark:bg-stone-950/40">
                {/* Walk-grid mask stamping */}
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <label
                    className={`flex items-center gap-2 text-xs font-semibold ${
                      stampAllowed
                        ? 'cursor-pointer text-stone-700 dark:text-stone-300'
                        : 'cursor-not-allowed text-stone-400 dark:text-stone-500'
                    }`}
                  >
                    <input
                      id="actor-stamp-mask"
                      type="checkbox"
                      disabled={!stampAllowed}
                      checked={cfg.stampMask}
                      onChange={(e) => update({ stampMask: e.target.checked })}
                      className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                    />
                    <span title={__t('Stamps actor outline into the walk grid (body.mask). Engine forbids combining body.mask with sprite-shaped bodies.')}>
                      {__t('Stamp Walk-Grid Mask (body.mask)')}
                    </span>
                  </label>

                  {cfg.stampMask && stampAllowed && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                      <input
                        id="actor-mask-rope"
                        type="checkbox"
                        checked={cfg.maskRope}
                        onChange={(e) => update({ maskRope: e.target.checked })}
                        className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                      />
                      <span>{__t('Ninja Rope Catches Mask (rope = true)')}</span>
                    </label>
                  )}

                  {!stampAllowed && (
                    <span className="text-[11px] text-stone-500 dark:text-stone-400">
                      {__t('Note: Engine forbids body.mask on sprite/PNG-shaped bodies.')}
                    </span>
                  )}
                </div>

                {/* Outgoing hits */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    {__t('Actor Movement Collides With (body.hits)')}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {HIT_CATEGORIES.map((item) => (
                      <label
                        key={item.id}
                        className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-700 dark:text-stone-300"
                      >
                        <input
                          type="checkbox"
                          checked={cfg.hits[item.id]}
                          onChange={(e) =>
                            update({ hits: { ...cfg.hits, [item.id]: e.target.checked } })
                          }
                          className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                        />
                        <span>{__t(item.label)}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Incoming hit_by */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      {__t('Incoming Hits Accepted (body.hit_by)')}
                    </span>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300">
                      <input
                        id="actor-hitby-all"
                        type="checkbox"
                        checked={cfg.hitByAll}
                        onChange={(e) => update({ hitByAll: e.target.checked })}
                        className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                      />
                      <span>{__t('All Categories ("all")')}</span>
                    </label>
                  </div>
                  {!cfg.hitByAll && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1">
                      {HIT_BY_CATEGORIES.map((item) => (
                        <label
                          key={item.id}
                          className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-700 dark:text-stone-300"
                        >
                          <input
                            type="checkbox"
                            checked={cfg.hitBy[item.id]}
                            onChange={(e) =>
                              update({ hitBy: { ...cfg.hitBy, [item.id]: e.target.checked } })
                            }
                            className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                          />
                          <span>{__t(item.label)}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {/* Momentum push scaling */}
                <details className="pt-1">
                  <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200">
                    {__t('Momentum Exchange Scaling (body.pushed_by, 0..1)')}
                  </summary>
                  <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    {PUSHED_BY_CATEGORIES.map((item) => (
                      <div key={item.id}>
                        <TooltipLabel
                          label={__t(item.label)}
                          code={`pushed_by.${item.id}`}
                          desc={__t('Share (0..1) of momentum exchange kept by the actor. 0 = immovable, 1 = normal.')}
                          htmlFor={`actor-push-${item.id}`}
                        />
                        <UnitNumberInput
                          id={`actor-push-${item.id}`}
                          min={0}
                          max={1}
                          step={0.1}
                          value={cfg.pushedBy[item.id]}
                          onChange={(e) =>
                            update({
                              pushedBy: { ...cfg.pushedBy, [item.id]: Number(e.target.value) },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                </details>
              </div>
            )}
          </div>

          {/* 4. Launch & Placement */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t('Launch & Placement')}
              code="speed / standoff / offset"
              desc={__t('Initial velocity and placement relative to the firing worm.')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {num('actor-speed', 'Launch Speed', 'speed', 'Initial speed along aim in px/frame (0 places in front of worm).', 'speed', {
                min: 0,
                max: 60,
                step: 0.5,
                unit: 'px/f',
              })}
              {num('actor-standoff', 'Standoff', 'standoff', 'Forward clearance along the aim vector in pixels.', 'standoff', {
                min: 0,
                max: 120,
                unit: 'px',
              })}
              {num('actor-offset-x', 'Offset X', 'offset.x', 'Horizontal spawn offset in pixels.', 'offsetX', {
                min: -120,
                max: 120,
                unit: 'px',
              })}
              {num('actor-offset-y', 'Offset Y', 'offset.y', 'Vertical spawn offset in pixels (negative is up).', 'offsetY', {
                min: -120,
                max: 120,
                unit: 'px',
              })}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
              <input
                id="actor-scale-power"
                type="checkbox"
                checked={cfg.scaleByPower}
                onChange={(e) => update({ scaleByPower: e.target.checked })}
                className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
              />
              <span>{__t('Scale launch speed by fire power bar')}</span>
            </label>
          </div>

          {/* 5. Health, Lifetime & Callbacks */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t('Health, Lifetime & Callback Stubs')}
              code="ACTORS[a.id] / on.hit / on.frame"
              desc={__t('Per-actor HP tracking, death blast, and optional starter stubs for extending behavior.')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {num('actor-hp', 'Hit Points (0 = indestructible)', 'hp', 'Damage threshold before death triggers. 0 keeps the actor alive indefinitely.', 'health', {
                min: 0,
                max: 10000,
                unit: 'HP',
              })}
              {num('actor-life', 'Auto-Despawn Timer (0 = infinite)', 'lifetime_ticks', '50 Hz ticks before the actor despawns (50 = 1 second). 0 never expires.', 'lifetimeTicks', {
                min: 0,
                max: 30000,
                unit: 't',
              })}
              {num('actor-death-dmg', 'Death Explosion Power', 'a:explode', 'Native explosion damage when the actor dies (when Explode on Death is enabled).', 'deathDamage', {
                min: 0,
                max: 10000,
                disabled: !cfg.explodeOnDeath,
              })}
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input
                  id="actor-explode-death"
                  type="checkbox"
                  checked={cfg.explodeOnDeath}
                  onChange={(e) => update({ explodeOnDeath: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Explode on Death (a:explode + Explosion FX)')}</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input
                  id="actor-sleep-idle"
                  type="checkbox"
                  checked={cfg.sleepIdle}
                  onChange={(e) => update({ sleepIdle: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span title={__t('Emits a:sleep(25, { near = 360 }) when settled, waking automatically on worm proximity, hits, or movement.')}>
                  {__t('Sleep When Idle (a:sleep)')}
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input
                  id="actor-touched-stub"
                  type="checkbox"
                  checked={cfg.includeTouchedStub}
                  onChange={(e) => update({ includeTouchedStub: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Include on.touched Stub')}</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input
                  id="actor-contact-stub"
                  type="checkbox"
                  checked={cfg.includeContactStub}
                  disabled={cfg.bodyShape === 'none'}
                  onChange={(e) => update({ includeContactStub: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Include on.contact Stub')}</span>
              </label>
            </div>
          </div>

          {/* 6. AI Patrol & Target Lock-On */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SubSectionTitle
                title={__t('AI Patrol & Target Lock-On')}
                code="ACTOR.ai / wfws_actor"
                desc={__t('Built-in grounded walk patrol, asymmetric flying patrol, range limits, worm-state aggro, and orbit/explode engagement.')}
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {(project.action === 'roam' ||
                  !!project.roamConfig ||
                  !!project.donorBaseline?.roamConfig ||
                  !!project.missileSprite?.enabled) && (
                  <button
                    type="button"
                    onClick={() => update(roamingToActorPatch(project))}
                    title={__t('Copy walk speed, step height, jump angles, jump sound, and sprites/builder settings from the current weapon.')}
                    className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-900/50 cursor-pointer"
                  >
                    {__t('Copy Current Roaming')}
                  </button>
                )}
                <select
                  aria-label={__t('Copy Stock Roaming')}
                  value=""
                  onChange={(e) => {
                    const slot = e.target.value;
                    if (slot) update(roamingToActorPatch(project, slot));
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-semibold text-stone-700 hover:border-forge-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 cursor-pointer"
                >
                  <option value="">{__t('Copy Stock Roaming...')}</option>
                  {STOCK_ROAMING_ACTOR_SOURCES.map((src) => (
                    <option key={src.slot} value={src.slot}>
                      {src.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <TooltipLabel
                  label={__t('AI Mode')}
                  code="ai.mode"
                  desc={__t('Disabled, grounded walk patrol with wall handling, or gravity-free flying patrol.')}
                  htmlFor="actor-ai-mode"
                />
                <select
                  id="actor-ai-mode"
                  value={aiCfg.mode}
                  onChange={(e) => {
                    const mode = e.target.value as ActorAiMode;
                    updateAi({ mode });
                  }}
                  className={selectClass}
                >
                  <option value="none">{__t('None (Stationary / Custom Lua)')}</option>
                  <option value="walk">{__t('Walk Patrol (Grounded)')}</option>
                  <option value="fly">{__t('Fly Patrol (Bee-Style)')}</option>
                  <option value="walk_fly">{__t('Walk -> Fly on Aggro (Hybrid)')}</option>
                </select>
              </div>
              {aiCfg.mode !== 'none' && (
                <>
                  <div>
                    <TooltipLabel
                      label={__t('Active On')}
                      code="ai.active_on"
                      desc={__t('Which turns the AI updates and scans targets during.')}
                      htmlFor="actor-ai-active-on"
                    />
                    <select
                      id="actor-ai-active-on"
                      value={aiCfg.activeOn}
                      onChange={(e) => updateAi({ activeOn: e.target.value as ActorAiActiveOn })}
                      className={selectClass}
                    >
                      <option value="always">{__t('Always')}</option>
                      <option value="enemy_turn">{__t('Enemy Turns Only')}</option>
                      <option value="own_turn">{__t('Owner Turns Only')}</option>
                      <option value="after_retreat">{__t('After Retreat')}</option>
                    </select>
                  </div>
                  <div>
                    <TooltipLabel
                      label={__t('Aggro Condition')}
                      code="ai.aggro_on"
                      desc={__t('Trigger required for an enemy worm inside detect radius to draw aggro.')}
                      htmlFor="actor-ai-aggro-on"
                    />
                    <select
                      id="actor-ai-aggro-on"
                      value={aiCfg.aggroOn}
                      onChange={(e) => updateAi({ aggroOn: e.target.value as ActorAiAggroOn })}
                      className={selectClass}
                    >
                      <option value="moved">{__t('When Moving (worm.state)')}</option>
                      <option value="always">{__t('Always On Sight')}</option>
                      <option value="turn_owner">{__t('Active Turn Worm Only')}</option>
                      <option value="damaged">{__t('When Actor Is Damaged')}</option>
                    </select>
                  </div>
                  <div>
                    <TooltipLabel
                      label={__t('Engagement Mode')}
                      code="ai.engage.mode"
                      desc={__t('Action taken once close to the locked target.')}
                      htmlFor="actor-ai-engage"
                    />
                    <select
                      id="actor-ai-engage"
                      value={aiCfg.engageMode}
                      onChange={(e) => updateAi({ engageMode: e.target.value as ActorAiEngageMode })}
                      className={selectClass}
                    >
                      <option value="none">{__t('Chase Only (Rely on Aura)')}</option>
                      <option value="explode">{__t('Explode on Trigger Radius')}</option>
                      <option value="orbit">{__t('Orbit Target (Then Explode)')}</option>
                      <option value="dive">{__t('Fast Dive Into Target')}</option>
                      <option value="standoff">{__t('Hold Standoff Band')}</option>
                    </select>
                  </div>
                </>
              )}
            </div>

            {(aiCfg.mode === 'walk' || aiCfg.mode === 'walk_fly') && (
              <div className="space-y-3 rounded-lg border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/30">
                <div className="text-[11px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                  {aiCfg.mode === 'walk_fly'
                    ? __t('Grounded Walk Patrol (Before Aggro)')
                    : __t('Grounded Walk Patrol')}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {aiNum('actor-walk-every-min', 'Walk Every Min', 'walk_every[1]', 'Minimum 50 Hz pause ticks between walks.', 'walkEveryMin', { min: 0, max: 1000, unit: 't' })}
                  {aiNum('actor-walk-every-max', 'Walk Every Max', 'walk_every[2]', 'Maximum 50 Hz pause ticks between walks.', 'walkEveryMax', { min: 0, max: 1000, unit: 't' })}
                  {aiNum('actor-walk-dur-min', 'Duration Min', 'walk_amount[1]', 'Minimum walk duration in 50 Hz ticks.', 'walkDurationMin', { min: 1, max: 1000, unit: 't' })}
                  {aiNum('actor-walk-dur-max', 'Duration Max', 'walk_amount[2]', 'Maximum walk duration in 50 Hz ticks.', 'walkDurationMax', { min: 1, max: 1000, unit: 't' })}
                  {aiNum('actor-walk-speed', 'Walk Speed', 'walk_speed', 'Horizontal walking speed in px/tick.', 'walkSpeed', { min: 0.1, max: 20, step: 0.1 })}
                  {aiCfg.mode === 'walk' &&
                    aiNum('actor-walk-chase-speed', 'Chase Speed', 'chase_speed', 'Horizontal pursuit speed in px/tick (0 = auto 1.35x walk speed, 1.55x on dive).', 'chaseSpeed', { min: 0, max: 30, step: 0.1 })}
                  <div>
                    <TooltipLabel label={__t('Direction')} code="direction" desc={__t('Initial horizontal patrol bias.')} htmlFor="actor-walk-dir" />
                    <select
                      id="actor-walk-dir"
                      value={aiCfg.direction}
                      onChange={(e) => updateAi({ direction: e.target.value as ActorAiDirMode })}
                      className={selectClass}
                    >
                      <option value="weighted">{__t('Weighted Bias')}</option>
                      <option value="random">{__t('Random (50/50)')}</option>
                      <option value="left">{__t('Always Left')}</option>
                      <option value="right">{__t('Always Right')}</option>
                    </select>
                  </div>
                  {aiCfg.direction === 'weighted' &&
                    aiNum('actor-walk-bias', 'Right Bias %', 'right_bias', 'Percentage chance (0..100) to choose right on each patrol burst.', 'rightBias', { min: 0, max: 100, unit: '%' })}
                  <div>
                    <TooltipLabel label={__t('On Wall Hit')} code="on_wall" desc={__t('Reaction when horizontal progress stalls against terrain.')} htmlFor="actor-walk-wall" />
                    <select
                      id="actor-walk-wall"
                      value={aiCfg.onWall}
                      onChange={(e) => updateAi({ onWall: e.target.value as ActorAiWallAction })}
                      className={selectClass}
                    >
                      <option value="turn">{__t('Turn Around')}</option>
                      <option value="jump">{__t('Hop / Jump Over')}</option>
                      <option value="stop">{__t('Stop Burst')}</option>
                    </select>
                  </div>
                  {aiNum('actor-step-height', 'Step Height', 'step_height', 'Max vertical pixels climbed/stepped down per step (Sheep = 4, Mole = 8).', 'stepHeight', { min: 1, max: 32, unit: 'px' })}
                  {aiNum('actor-jump-angle', 'Jump Angle', 'jump_angle_deg', 'Jump launch angle in degrees from vertical (Sheep = 25 deg).', 'jumpAngleDeg', { min: 0, max: 85, unit: 'deg' })}
                  {aiNum('actor-jump-speed', 'Jump Speed', 'jump_speed', 'Jump impulse strength (Sheep = 6, 0 disables wall/chase jumps).', 'jumpSpeed', { min: 0, max: 20, step: 0.2 })}
                  {aiNum('actor-edge-jump-angle', 'Edge Jump Angle', 'edge_jump_angle_deg', 'Optional jump angle when stepping off ledges (Mad Cow/Old Woman = 45 deg).', 'edgeJumpAngleDeg', { min: 0, max: 85, unit: 'deg' })}
                  {aiNum('actor-edge-jump-speed', 'Edge Jump Speed', 'edge_jump_speed', 'Optional ledge jump speed (0 uses standard jump/fall).', 'edgeJumpSpeed', { min: 0, max: 20, step: 0.2 })}
                </div>
              </div>
            )}

            {(aiCfg.mode === 'fly' || aiCfg.mode === 'walk_fly') && (
              <div className="space-y-3 rounded-lg border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/30">
                <div className="text-[11px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                  {aiCfg.mode === 'walk_fly'
                    ? __t('Aggro Flight (On Target Lock)')
                    : __t('Bee-Style Flying Patrol')}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {aiCfg.mode === 'fly' && aiNum('actor-fly-every-min', 'Move Every Min', 'move_every[1]', 'Minimum 50 Hz ticks between flight bursts.', 'moveEveryMin', { min: 0, max: 1000, unit: 't' })}
                  {aiCfg.mode === 'fly' && aiNum('actor-fly-every-max', 'Move Every Max', 'move_every[2]', 'Maximum 50 Hz ticks between flight bursts.', 'moveEveryMax', { min: 0, max: 1000, unit: 't' })}
                  {aiCfg.mode === 'fly' && aiNum('actor-fly-dur-min', 'Duration Min', 'move_amount[1]', 'Minimum burst length in 50 Hz ticks.', 'moveDurationMin', { min: 1, max: 1000, unit: 't' })}
                  {aiCfg.mode === 'fly' && aiNum('actor-fly-dur-max', 'Duration Max', 'move_amount[2]', 'Maximum burst length in 50 Hz ticks.', 'moveDurationMax', { min: 1, max: 1000, unit: 't' })}
                  {aiNum('actor-fly-sx', 'Horiz Speed', 'speed_x', 'Horizontal thrust/cruise speed.', 'speedX', { min: 0.1, max: 30, step: 0.1 })}
                  {aiNum('actor-fly-sy', 'Vert Speed', 'speed_y', 'Vertical cruise speed before asymmetric up/down lift weights.', 'speedY', { min: 0.1, max: 30, step: 0.1 })}
                  {aiNum('actor-fly-chase-speed', 'Chase Speed', 'chase_speed', 'Flying pursuit speed override in px/tick (0 = auto 1.35x speed, 1.85x on dive).', 'chaseSpeed', { min: 0, max: 30, step: 0.1 })}
                  {aiNum('actor-fly-chase-gain', 'Homing Strength', 'chase_gain', 'Steering pull strength during pursuit (0 = auto 1.6 chase, 2.2 dive).', 'chaseGain', { min: 0, max: 6, step: 0.1 })}
                  {aiCfg.mode === 'fly' && (
                    <div>
                      <TooltipLabel label={__t('Horiz Bias')} code="direction" desc={__t('Horizontal patrol choice.')} htmlFor="actor-fly-dirx" />
                      <select
                        id="actor-fly-dirx"
                        value={aiCfg.direction}
                        onChange={(e) => updateAi({ direction: e.target.value as ActorAiDirMode })}
                        className={selectClass}
                      >
                        <option value="weighted">{__t('Weighted Bias')}</option>
                        <option value="random">{__t('Random (50/50)')}</option>
                        <option value="left">{__t('Always Left')}</option>
                        <option value="right">{__t('Always Right')}</option>
                      </select>
                    </div>
                  )}
                  {aiCfg.mode === 'fly' &&
                    aiCfg.direction === 'weighted' &&
                    aiNum('actor-fly-rbias', 'Right Bias %', 'right_bias', 'Percentage chance to fly right.', 'rightBias', { min: 0, max: 100, unit: '%' })}
                  {aiCfg.mode === 'fly' && (
                    <div>
                      <TooltipLabel label={__t('Vert Bias')} code="dir_y" desc={__t('Vertical patrol direction selection.')} htmlFor="actor-fly-diry" />
                      <select
                        id="actor-fly-diry"
                        value={aiCfg.dirY}
                        onChange={(e) => updateAi({ dirY: e.target.value as ActorAiVertMode })}
                        className={selectClass}
                      >
                        <option value="weighted">{__t('Weighted Bias')}</option>
                        <option value="hover">{__t('Hover Level')}</option>
                        <option value="random">{__t('Random Up/Down')}</option>
                        <option value="up">{__t('Always Up')}</option>
                        <option value="down">{__t('Always Down')}</option>
                      </select>
                    </div>
                  )}
                  {aiCfg.mode === 'fly' &&
                    aiCfg.dirY === 'weighted' &&
                    aiNum('actor-fly-ubias', 'Up Bias %', 'up_bias', 'Percentage chance to climb vs descend.', 'upBias', { min: 0, max: 100, unit: '%' })}
                  {aiNum('actor-fly-upw', 'Up Lift Weight', 'up_weight', 'Asymmetric upward lift multiplier (< 1 makes climbing heavier than diving).', 'upWeight', { min: 0.1, max: 3, step: 0.05 })}
                  {aiNum('actor-fly-dnw', 'Down Lift Weight', 'down_weight', 'Asymmetric downward multiplier.', 'downWeight', { min: 0.1, max: 3, step: 0.05 })}
                  {aiNum('actor-fly-damp', 'Air Damping', 'damping', 'Velocity damping per tick (closer to 1 glides farther).', 'damping', { min: 0.5, max: 0.999, step: 0.01 })}
                  {aiCfg.mode === 'fly' && aiNum('actor-fly-bob', 'Hover Bob', 'hover_bob', 'Gentle idle vertical bob amplitude.', 'hoverBob', { min: 0, max: 5, step: 0.05 })}
                  {aiNum('actor-fly-water', 'Water Margin', 'water_clearance', 'Pixels above wa.world.water() before climbing up.', 'waterClearance', { min: 0, max: 400, unit: 'px' })}
                </div>
              </div>
            )}

            {aiCfg.mode !== 'none' && (
              <div className="space-y-3 rounded-lg border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/30">
                <div className="text-[11px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                  {__t('Sensing, Range Limits & Engagement')}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {aiNum('actor-detect-r', 'Detect Radius', 'detect_radius', 'Distance in pixels to scan for enemy worms.', 'detectRadius', { min: 20, max: 2000, unit: 'px' })}
                  {aiNum('actor-sense-every', 'Scan Interval', 'sense_every', 'Ticks between worm scans (lower reacts faster).', 'senseEvery', { min: 1, max: 60, unit: 't' })}
                  {aiNum('actor-alert-ticks', 'Alert Delay', 'alert_ticks', 'Pause ticks after spotting a target before chasing.', 'alertTicks', { min: 0, max: 120, unit: 't' })}
                  {aiNum('actor-home-dist', 'Max Home Leash', 'max_home_dist', 'Leash radius around home position (0 = unlimited).', 'maxHomeDist', { min: 0, max: 4000, unit: 'px' })}
                  {aiNum('actor-chase-dist', 'Max Chase Dist', 'max_chase_dist', 'Break off chase if target gets farther than this (0 = unlimited).', 'maxChaseDist', { min: 0, max: 4000, unit: 'px' })}
                  {aiNum('actor-chase-ticks', 'Max Chase Time', 'max_chase_ticks', 'Maximum chase duration before returning home (0 = unlimited).', 'maxChaseTicks', { min: 0, max: 3000, unit: 't' })}
                  {aiNum('actor-giveup-cd', 'Give-Up Cooldown', 'giveup_cooldown', 'Cooldown ticks after abandoning a chase.', 'giveupCooldown', { min: 0, max: 1000, unit: 't' })}
                  {aiNum('actor-rehome-ticks', 'Re-Home After', 'rehome_after_ticks', 'If unable to return home for this many ticks, adopts current spot as new home.', 'rehomeAfterTicks', { min: 0, max: 5000, unit: 't' })}
                  {(aiCfg.engageMode === 'explode' || aiCfg.engageMode === 'orbit' || aiCfg.engageMode === 'dive') &&
                    aiNum('actor-trig-r', 'Trigger Radius', 'trigger_radius', 'Distance to enter orbit or detonate.', 'triggerRadius', { min: 6, max: 300, unit: 'px' })}
                  {aiCfg.engageMode === 'orbit' && (
                    <>
                      {aiNum('actor-orbit-r', 'Orbit Radius', 'orbit_radius', 'Circle radius maintained around the target.', 'orbitRadius', { min: 10, max: 300, unit: 'px' })}
                      {aiNum('actor-orbit-sp', 'Orbit Speed', 'orbit_speed', 'Tangential orbit speed.', 'orbitSpeed', { min: 0.2, max: 20, step: 0.2 })}
                      {aiNum('actor-orbit-t', 'Orbit Duration', 'orbit_ticks', 'Ticks spent orbiting before then_explode (0 = indefinite).', 'orbitTicks', { min: 0, max: 2000, unit: 't' })}
                    </>
                  )}
                  {aiCfg.engageMode === 'standoff' && (
                    <>
                      {aiNum('actor-standoff-min', 'Standoff Min', 'standoff_min', 'Retreat when closer than this distance.', 'standoffMin', { min: 10, max: 800, unit: 'px' })}
                      {aiNum('actor-standoff-max', 'Standoff Max', 'standoff_max', 'Advance when farther than this distance.', 'standoffMax', { min: 20, max: 1000, unit: 'px' })}
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                    <input
                      id="actor-ai-los"
                      type="checkbox"
                      checked={aiCfg.los}
                      onChange={(e) => updateAi({ los: e.target.checked })}
                      className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                    />
                    <span>{__t('Require Line of Sight (los)')}</span>
                  </label>
                  {aiCfg.engageMode === 'orbit' && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                      <input
                        id="actor-ai-then-explode"
                        type="checkbox"
                        checked={aiCfg.thenExplode}
                        onChange={(e) => updateAi({ thenExplode: e.target.checked })}
                        className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                      />
                      <span>{__t('Explode After Orbit Completes (then_explode)')}</span>
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 7. Actor Sprite Builder & Turning */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t('Actor Sprite States & Turning')}
              code="ACTOR.art / wa.assets.load{ wa_sprites }"
              desc={__t('Smooth facing turn rate plus optional state-driven sprites using native stock names (wbrth1, wwalk, wjump, wflylnk) or bundle sprite paths.')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <TooltipLabel
                  label={__t('Rotation Mode')}
                  code="art.rot"
                  desc={__t('Upright flips horizontally; direction aims toward velocity; roam uses bounded flight pitch like the Bee.')}
                  htmlFor="actor-art-rot"
                />
                <select
                  id="actor-art-rot"
                  value={artCfg.rot}
                  onChange={(e) => updateArt({ rot: e.target.value as ActorArtRotMode })}
                  className={selectClass}
                >
                  <option value="upright">{__t('Upright (Mirror Facing)')}</option>
                  <option value="direction">{__t('Direction (Follow Velocity)')}</option>
                  <option value="roam">{__t('Roam Pitch (Bee Clamp)')}</option>
                </select>
              </div>
              <div>
                <TooltipLabel
                  label={__t('Turn Rate')}
                  code="art.turn_rate"
                  desc={__t('1.0 turns immediately; 0.1..0.9 rotates smoothly toward velocity/target heading.')}
                  htmlFor="actor-art-turnrate"
                />
                <UnitNumberInput
                  id="actor-art-turnrate"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={artCfg.turnRate}
                  onChange={(e) => updateArt({ turnRate: Number(e.target.value) })}
                />
              </div>
              {artCfg.rot === 'roam' && (
                <>
                  <div>
                    <TooltipLabel label={__t('Climb Tilt')} code="tilt_up" desc={__t('Max climb tilt angle in degrees.')} htmlFor="actor-art-tiltup" />
                    <UnitNumberInput
                      id="actor-art-tiltup"
                      min={0}
                      max={85}
                      step={1}
                      unit="deg"
                      value={artCfg.tiltUp}
                      onChange={(e) => updateArt({ tiltUp: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Dive Tilt')} code="tilt_down" desc={__t('Max dive tilt angle in degrees.')} htmlFor="actor-art-tiltdn" />
                    <UnitNumberInput
                      id="actor-art-tiltdn"
                      min={0}
                      max={85}
                      step={1}
                      unit="deg"
                      value={artCfg.tiltDown}
                      onChange={(e) => updateArt({ tiltDown: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Rest Angle')} code="tilt_rest" desc={__t('Rest orientation angle in degrees (90 = upright).')} htmlFor="actor-art-tiltrest" />
                    <UnitNumberInput
                      id="actor-art-tiltrest"
                      min={0}
                      max={180}
                      step={5}
                      unit="deg"
                      value={artCfg.tiltRest}
                      onChange={(e) => updateArt({ tiltRest: Number(e.target.value) })}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="space-y-2 rounded-lg border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/30">
              <div className="text-[11px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                {__t('State Sprites (stock names like wwalk or sprites/... paths)')}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {ART_STATE_KEYS.map((row) => {
                  const spec = artCfg.states[row.key];
                  return (
                    <div
                      key={row.key}
                      className="rounded-md border border-stone-200/80 bg-white/80 p-2 dark:border-stone-800 dark:bg-stone-900/70"
                    >
                      <TooltipLabel
                        label={__t(row.label)}
                        code={`states.${row.key}`}
                        desc={__t(row.hint)}
                        htmlFor={`actor-art-state-${row.key}`}
                      />
                      <div className="mb-1.5 flex items-center gap-1.5">
                        {spec?.previewUrl && (
                          <img
                            src={spec.previewUrl}
                            alt={row.key}
                            className="h-7 w-7 shrink-0 rounded border border-stone-200 bg-stone-900/10 object-contain p-0.5 dark:border-stone-700"
                            style={{ imageRendering: 'pixelated' }}
                          />
                        )}
                        <input
                          id={`actor-art-state-${row.key}`}
                          type="text"
                          placeholder={row.key === 'idle' ? __t('wbrth1 or sprites/...') : row.key === 'walk' ? 'wwalk' : row.key === 'jump' ? 'wflylnk' : __t('optional')}
                          value={spec?.sprite ?? ''}
                          onChange={(e) => updateArtState(row.key, { sprite: e.target.value })}
                          className={`${selectClass} min-w-0 flex-1 font-mono`}
                        />
                        <input
                          ref={(el) => {
                            stateFileRefs.current[row.key] = el;
                          }}
                          type="file"
                          accept="image/png,image/gif"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleArtStateFile(row.key, f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => stateFileRefs.current[row.key]?.click()}
                          className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-stone-200 bg-white p-1.5 text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                          title={__t('Upload Sprite')}
                        >
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {(spec?.file || spec?.previewUrl) && (
                          <button
                            type="button"
                            onClick={() => clearArtStateFile(row.key)}
                            className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
                            title={__t('Clear uploaded sprite')}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {(spec?.sprite || spec?.file || spec?.previewUrl) && (
                        <div className="grid grid-cols-3 gap-1.5">
                          <UnitNumberInput
                            id={`actor-art-${row.key}-frames`}
                            min={1}
                            max={256}
                            step={1}
                            unit="f"
                            value={spec.frames ?? 1}
                            onChange={(e) => updateArtState(row.key, { frames: Number(e.target.value) })}
                          />
                          <UnitNumberInput
                            id={`actor-art-${row.key}-fps`}
                            min={1}
                            max={50}
                            step={1}
                            unit="fps"
                            value={spec.fps ?? 15}
                            onChange={(e) => updateArtState(row.key, { fps: Number(e.target.value) })}
                          />
                          <UnitNumberInput
                            id={`actor-art-${row.key}-scale`}
                            min={0.1}
                            max={6}
                            step={0.1}
                            unit="x"
                            value={spec.scale ?? 1}
                            onChange={(e) => updateArtState(row.key, { scale: Number(e.target.value) })}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 8. Actor Sound States */}
          <div className="space-y-3 border-t border-stone-200/80 pt-4 dark:border-stone-800">
            <SubSectionTitle
              title={__t('Actor Sound States')}
              code="ACTOR.sounds / wa.sound.play"
              desc={__t('Optional stock sound IDs (numeric) or sound file paths played on detection, chase, walking, jumping, hurt, and death.')}
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <div>
                <TooltipLabel label={__t('Detect Sound')} code="sounds.detect" desc={__t('Played once when locking onto a target.')} htmlFor="actor-snd-detect" />
                <input
                  id="actor-snd-detect"
                  type="text"
                  placeholder={__t('ID or sounds/...')}
                  value={soundsCfg.detect !== undefined ? String(soundsCfg.detect) : ''}
                  onChange={(e) => updateSounds({ detect: parseSoundValue(e.target.value) })}
                  className={`${selectClass} font-mono`}
                />
              </div>
              <div>
                <TooltipLabel label={__t('Chase Sound')} code="sounds.chase" desc={__t('Repeated sound while pursuing a target.')} htmlFor="actor-snd-chase" />
                <input
                  id="actor-snd-chase"
                  type="text"
                  placeholder={__t('ID or sounds/...')}
                  value={soundsCfg.chase !== undefined ? String(soundsCfg.chase) : ''}
                  onChange={(e) => updateSounds({ chase: parseSoundValue(e.target.value) })}
                  className={`${selectClass} font-mono`}
                />
              </div>
              <div>
                <TooltipLabel label={__t('Chase Every')} code="chase_every" desc={__t('50 Hz ticks between repeated chase sounds.')} htmlFor="actor-snd-chase-every" />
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
              <div>
                <TooltipLabel label={__t('Walk Sound')} code="sounds.walk" desc={__t('Repeated footstep sound while patrolling on land.')} htmlFor="actor-snd-walk" />
                <input
                  id="actor-snd-walk"
                  type="text"
                  placeholder={__t('ID or sounds/...')}
                  value={soundsCfg.walk !== undefined ? String(soundsCfg.walk) : ''}
                  onChange={(e) => updateSounds({ walk: parseSoundValue(e.target.value) })}
                  className={`${selectClass} font-mono`}
                />
              </div>
              <div>
                <TooltipLabel label={__t('Walk Every')} code="walk_every" desc={__t('50 Hz ticks between walk sounds.')} htmlFor="actor-snd-walk-every" />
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
              <div>
                <TooltipLabel label={__t('Jump Sound')} code="sounds.jump" desc={__t('Played on patrol/chase jumps.')} htmlFor="actor-snd-jump" />
                <input
                  id="actor-snd-jump"
                  type="text"
                  placeholder={__t('ID or sounds/...')}
                  value={soundsCfg.jump !== undefined ? String(soundsCfg.jump) : ''}
                  onChange={(e) => updateSounds({ jump: parseSoundValue(e.target.value) })}
                  className={`${selectClass} font-mono`}
                />
              </div>
              <div>
                <TooltipLabel label={__t('Hurt Sound')} code="sounds.hurt" desc={__t('Played when hit while surviving damage.')} htmlFor="actor-snd-hurt" />
                <input
                  id="actor-snd-hurt"
                  type="text"
                  placeholder={__t('ID or sounds/...')}
                  value={soundsCfg.hurt !== undefined ? String(soundsCfg.hurt) : ''}
                  onChange={(e) => updateSounds({ hurt: parseSoundValue(e.target.value) })}
                  className={`${selectClass} font-mono`}
                />
              </div>
              <div>
                <TooltipLabel label={__t('Die Sound')} code="sounds.die" desc={__t('Played on actor death/despawn.')} htmlFor="actor-snd-die" />
                <input
                  id="actor-snd-die"
                  type="text"
                  placeholder={__t('ID or sounds/...')}
                  value={soundsCfg.die !== undefined ? String(soundsCfg.die) : ''}
                  onChange={(e) => updateSounds({ die: parseSoundValue(e.target.value) })}
                  className={`${selectClass} font-mono`}
                />
              </div>
            </div>
          </div>

          {/* Connected Libraries Summary */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200/80 bg-stone-50/70 px-3.5 py-2.5 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-950/40 dark:text-stone-300">
            <Shield className="h-3.5 w-3.5 shrink-0 text-forge-500" aria-hidden="true" />
            <span>
              {activeLibHooks.length > 0 ? (
                <Rich
                  text="Connected actor hooks: <strong>{hooks}</strong>. Each spawned actor automatically binds them."
                  vars={{ hooks: activeLibHooks.map((h) => __t(h)).join(', ') }}
                />
              ) : (
                __t('Tip: Enable Emitter, Explosion FX, Contact Aura, Ribbon Trail, or Fire Sequential to attach them automatically to every spawned actor.')
              )}
            </span>
          </div>
        </>
      )}
      <ActorMapPlacementModal
        open={mapOpen}
        onClose={() => setMapOpen(false)}
        project={project}
        cfg={cfg}
        onUpdate={update}
      />
    </div>
  );
};
