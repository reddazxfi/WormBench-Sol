import React, { useRef, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import type {
  ActorArtConfig,
  ActorArtRotMode,
  ActorArtStateSpec,
  ActorBaseConfig,
  ActorHeadAimMode,
  ActorHeadConfig,
  ActorHeadLayer,
  ActorStateKey,
  WeaponProject,
} from '../types/weapon';
import {
  DEFAULT_ACTOR_ART,
  DEFAULT_ACTOR_BASE,
  DEFAULT_ACTOR_HEAD,
  mergeActorArtConfig,
  mergeActorBaseConfig,
  mergeActorHeadConfig,
  supportsActorBase,
} from '../data/actorBase';
import {
  actorHeadFireSpritePath,
  actorHeadSpritePath,
  actorSpritePath,
  actorStateSpritePath,
} from '../utils/luaGenerator';
import { ActorHeadGizmo, type ActorGizmoStateKey } from './simple/ActorHeadGizmo';
import { imagePixelSize } from '../utils/imagePixelSize';
import { resolveEngineSpriteStrip } from '../utils/sheetFrames';
import { stockSpritePreviewFor } from '../utils/stockSpritePreview';
import { measureSpriteFeetPlatform } from '../stage/render/actorSpriteAnchor';
import { SheetFrameWarning } from './SheetFrameWarning';
import { SectionHeader, TooltipLabel, UnitNumberInput } from './RecordEditor';
import { t as __t } from '../i18n';

const selectClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

const ART_STATE_KEYS: { key: ActorStateKey; label: string; hint: string }[] = [
  { key: 'idle', label: 'Idle', hint: 'Resting / pausing pose (e.g. wbrth1 or custom PNG).' },
  { key: 'walk', label: 'Walk', hint: 'Used while patrolling on foot (e.g. wwalk).' },
  { key: 'jump', label: 'Jump', hint: 'Used while hopping over walls/ledges (e.g. wflylnk).' },
  { key: 'fly', label: 'Fly', hint: 'Used during flying patrol (e.g. wflylnk).' },
  { key: 'chase', label: 'Chase', hint: 'Used when locked on to a target worm.' },
  { key: 'orbit', label: 'Orbit', hint: 'Used while circling a target before detonation.' },
  { key: 'fire', label: 'Fire', hint: 'Used during firing windup and burst shots.' },
  { key: 'hurt', label: 'Hurt', hint: 'Optional reaction sprite when taking damage.' },
];

export const ActorCollapsibleSection: React.FC<{
  title: string;
  code?: string;
  desc?: string;
  badge?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, code, desc, badge, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-xl border border-stone-200/90 bg-white/70 dark:border-stone-800 dark:bg-stone-900/40">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-stone-50/90 dark:hover:bg-stone-800/50"
      >
        <div className="flex min-w-0 items-center gap-2">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-500 dark:text-stone-400" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-500 dark:text-stone-400" aria-hidden="true" />
          )}
          <span className="truncate text-xs font-bold text-stone-800 dark:text-stone-100">{title}</span>
          {code && (
            <code className="hidden truncate rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] text-stone-500 sm:inline dark:bg-stone-800 dark:text-stone-400">
              {code}
            </code>
          )}
        </div>
        {badge && (
          <span className="shrink-0 rounded-md bg-stone-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-stone-600 dark:bg-stone-800 dark:text-stone-300">
            {badge}
          </span>
        )}
      </button>
      {open && (
        <div className="space-y-3 border-t border-stone-200/80 px-3.5 py-3 dark:border-stone-800">
          {desc && <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">{desc}</p>}
          {children}
        </div>
      )}
    </div>
  );
};

interface Props {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
  onOpenActorSettings?: () => void;
}

export const ActorSpritesCard: React.FC<Props> = ({ project, onChange, onOpenActorSettings }) => {
  const cfg = mergeActorBaseConfig(project.actorBase);
  const artCfg = mergeActorArtConfig(cfg.art ?? DEFAULT_ACTOR_ART);
  const headCfg = mergeActorHeadConfig(cfg.head ?? DEFAULT_ACTOR_HEAD);
  const supported = supportsActorBase(project);
  const [selectedState, setSelectedState] = useState<ActorGizmoStateKey>('main');
  const spriteRef = useRef<HTMLInputElement>(null);
  const headSpriteRef = useRef<HTMLInputElement>(null);
  const headFireSpriteRef = useRef<HTMLInputElement>(null);
  const stateFileRefs = useRef<Partial<Record<ActorStateKey, HTMLInputElement | null>>>({});

  const update = (patch: Partial<ActorBaseConfig>) => {
    const next = mergeActorBaseConfig({ ...DEFAULT_ACTOR_BASE, ...cfg, ...patch });
    onChange({ actorBase: next });
  };

  const updateHead = (patch: Partial<ActorHeadConfig>) => {
    update({ head: mergeActorHeadConfig({ ...headCfg, ...patch }) });
  };

  const updateBaseTransform = (patch: {
    offsetX?: number;
    offsetY?: number;
    scale?: number;
    rotationDeg?: number;
  }) => {
    if (selectedState !== 'main') {
      const curState = artCfg.states[selectedState];
      if (curState && (curState.sprite || curState.file || curState.previewUrl)) {
        updateArtState(selectedState, {
          ...(patch.offsetX !== undefined ? { offsetX: patch.offsetX } : {}),
          ...(patch.offsetY !== undefined ? { offsetY: patch.offsetY } : {}),
          ...(patch.scale !== undefined ? { scale: patch.scale } : {}),
          ...(patch.rotationDeg !== undefined ? { rotationDeg: patch.rotationDeg } : {}),
        });
        return;
      }
    }
    const nextArt = mergeActorArtConfig({
      ...artCfg,
      ...(patch.offsetX !== undefined ? { offsetX: patch.offsetX } : {}),
      ...(patch.offsetY !== undefined ? { offsetY: patch.offsetY } : {}),
      ...(patch.rotationDeg !== undefined ? { rotationDeg: patch.rotationDeg } : {}),
    });
    update({
      ...(patch.scale !== undefined ? { scale: patch.scale } : {}),
      art: nextArt,
    });
  };

  const handleHeadFile = (file: File, which: 'idle' | 'fire') => {
    const prevUrl = which === 'idle' ? headCfg.spritePreviewUrl : headCfg.fireSpritePreviewUrl;
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    const previewUrl = URL.createObjectURL(file);
    const isGif = /\.gif$/i.test(file.name);
    if (which === 'idle') {
      updateHead({
        enabled: true,
        spriteMode: 'custom',
        spriteFile: file,
        spritePreviewUrl: previewUrl,
        spriteName: file.name,
      });
    } else {
      updateHead({
        enabled: true,
        fireSpriteFile: file,
        fireSpritePreviewUrl: previewUrl,
        fireSpriteName: file.name,
      });
    }
    if (!isGif) {
      void (async () => {
        try {
          const { width, height } = await imagePixelSize(previewUrl);
          const layout = resolveEngineSpriteStrip(width, height, { columns: 1 });
          if (layout.frames > 1) {
            if (which === 'idle') {
              updateHead({
                enabled: true,
                spriteMode: 'custom',
                spriteFile: file,
                spritePreviewUrl: previewUrl,
                spriteName: file.name,
                frames: layout.frames,
              });
            } else {
              updateHead({
                enabled: true,
                fireSpriteFile: file,
                fireSpritePreviewUrl: previewUrl,
                fireSpriteName: file.name,
                fireFrames: layout.frames,
              });
            }
          }
        } catch {
          // Ignore malformed PNG uploads
        }
      })();
    }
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
        delete nextSpec.feetY;
        delete nextSpec.cellH;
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

  const handleSpriteFile = (file: File) => {
    if (cfg.spritePreviewUrl) URL.revokeObjectURL(cfg.spritePreviewUrl);
    const previewUrl = URL.createObjectURL(file);
    const isGif = /\.gif$/i.test(file.name);
    update({
      spriteFile: file,
      spritePreviewUrl: previewUrl,
      spriteMode: 'custom',
      spriteFeetY: undefined,
      spriteCellH: undefined,
    });
    void (async () => {
      try {
        let detectedFrames = cfg.spriteFrames;
        if (!isGif) {
          const { width, height } = await imagePixelSize(previewUrl);
          const layout = resolveEngineSpriteStrip(width, height, { columns: 1 });
          if (layout.frames > 1) detectedFrames = layout.frames;
        }
        const feet = await measureSpriteFeetPlatform(previewUrl, detectedFrames);
        if (detectedFrames !== cfg.spriteFrames || feet) {
          update({
            spriteFile: file,
            spritePreviewUrl: previewUrl,
            spriteMode: 'custom',
            spriteFrames: detectedFrames,
            spriteFeetY: feet?.feetY,
            spriteCellH: feet?.cellH,
          });
        }
      } catch {
        // Ignore decode errors for malformed uploads
      }
    })();
  };

  const handleArtStateFile = (key: ActorStateKey, file: File) => {
    const prev = artCfg.states[key];
    if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
    const previewUrl = URL.createObjectURL(file);
    const outPath = actorStateSpritePath(project, key);
    const isGif = /\.gif$/i.test(file.name);
    const fps = prev?.fps ?? (key === 'jump' ? 25 : 15);
    updateArtState(key, {
      sprite: outPath,
      file,
      previewUrl,
      fileName: file.name,
      frames: 1,
      fps,
      feetY: undefined,
      cellH: undefined,
    });
    void (async () => {
      try {
        let detectedFrames = 1;
        if (!isGif) {
          const { width, height } = await imagePixelSize(previewUrl);
          const layout = resolveEngineSpriteStrip(width, height, { columns: 1 });
          if (layout.frames > 1) detectedFrames = layout.frames;
        }
        const feet = await measureSpriteFeetPlatform(previewUrl, detectedFrames);
        if (detectedFrames > 1 || feet) {
          updateArtState(key, {
            sprite: outPath,
            file,
            previewUrl,
            fileName: file.name,
            frames: detectedFrames,
            fps,
            feetY: feet?.feetY,
            cellH: feet?.cellH,
          });
        }
      } catch {
        // Ignore decode errors for malformed uploads
      }
    })();
  };

  const spriteOutPath = actorSpritePath(project);
  const configuredStateCount = Object.keys(artCfg.states).length;

  return (
    <div className="space-y-3">
      <SectionHeader
        title={__t('Actor Sprites')}
        code="sprite / origin / ACTOR.art"
        icon={<ImageIcon className="h-4 w-4 text-sky-500" aria-hidden="true" />}
        desc={__t('Visual sprite strip, origin anchor, sprite offsets, rotation, and state-driven sprites for this actor.')}
        right={
          onOpenActorSettings && (
            <button
              type="button"
              onClick={onOpenActorSettings}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:border-stone-600"
            >
              <Bot className="h-3.5 w-3.5 text-forge-500" aria-hidden="true" />
              <span>{__t('Actor Settings')}</span>
            </button>
          )
        }
      />

      {!supported || !cfg.enabled ? (
        <p className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-500 dark:bg-stone-950/40 dark:text-stone-400">
          {__t('Enable Actor Mode in the Actor card to configure Actor Sprites.')}
        </p>
      ) : (
        <div className="space-y-2.5">
          {/* 1. Display Art & Origin */}
          <ActorCollapsibleSection
            title={__t('Display Art & Origin')}
            code="sprite / origin / a:gfx"
            desc={__t('Visual sprite strip drawn on the actor, origin anchor, sprite offset, and optional 6-team color tint.')}
            badge={cfg.origin === 'bottom' ? 'bottom' : 'center'}
            defaultOpen
          >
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

              <div>
                <TooltipLabel
                  label={__t('Draw Scale')}
                  code="a:gfx{ scale }"
                  desc={__t('Visual scale multiplier applied via a:gfx.')}
                  htmlFor="actor-scale"
                />
                <UnitNumberInput
                  id="actor-scale"
                  min={0.1}
                  max={8}
                  step={0.1}
                  unit="x"
                  value={cfg.scale}
                  onChange={(e) => update({ scale: Number(e.target.value) })}
                />
              </div>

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

              <div>
                <TooltipLabel
                  label={__t('Base Angle')}
                  code="art.rotation_deg"
                  desc={__t('Static rotation offset in degrees (mirrors automatically when facing left).')}
                  htmlFor="actor-sprite-rot-deg"
                />
                <UnitNumberInput
                  id="actor-sprite-rot-deg"
                  min={-180}
                  max={180}
                  step={1}
                  unit="deg"
                  value={artCfg.rotationDeg}
                  onChange={(e) => updateArt({ rotationDeg: Number(e.target.value) })}
                />
              </div>

              <div className="flex items-end pb-1.5 sm:col-span-2 lg:col-span-3">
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
                          update({
                            spriteFile: undefined,
                            spritePreviewUrl: undefined,
                            spriteFrames: 1,
                            spriteFeetY: undefined,
                            spriteCellH: undefined,
                          });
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
                  <div>
                    <TooltipLabel
                      label={__t('Strip Frames')}
                      code="frames"
                      desc={__t('Vertical frames in the PNG sheet (mod.toml declaration).')}
                      htmlFor="actor-sprite-frames"
                    />
                    <UnitNumberInput
                      id="actor-sprite-frames"
                      min={1}
                      max={256}
                      value={cfg.spriteFrames}
                      onChange={(e) => update({ spriteFrames: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <TooltipLabel
                      label={__t('Animation FPS')}
                      code="fps"
                      desc={__t('Playback rate declared in mod.toml.')}
                      htmlFor="actor-sprite-fps"
                    />
                    <UnitNumberInput
                      id="actor-sprite-fps"
                      min={1}
                      max={50}
                      unit="fps"
                      value={cfg.spriteFps}
                      onChange={(e) => update({ spriteFps: Number(e.target.value) })}
                    />
                  </div>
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
          </ActorCollapsibleSection>

          {/* 2. Orientation & Turning */}
          <ActorCollapsibleSection
            title={__t('Orientation & Turning')}
            code="art.rot / art.turn_rate"
            desc={__t('Control how the sprite mirrors or tilts with movement and how smoothly it turns.')}
            badge={artCfg.rot}
          >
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
          </ActorCollapsibleSection>

          {/* 3. Dynamic Transform & State Sprites */}
          <ActorCollapsibleSection
            title={__t('Dynamic Sprite & Transform Editor')}
            code="ACTOR.art.states / ACTOR.head"
            desc={__t('Select Main or any state button to preview and drag Base offset, scale, and angle (or switch to Head / Gun when attached).')}
            badge={configuredStateCount > 0 ? `${configuredStateCount}` : undefined}
            defaultOpen
          >
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={__t('Actor state sprites')}>
              <button
                type="button"
                role="tab"
                aria-selected={selectedState === 'main'}
                onClick={() => setSelectedState('main')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedState === 'main'
                    ? 'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-500 dark:bg-amber-950/50 dark:text-amber-100'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'
                }`}
              >
                <span>{__t('Main / Base')}</span>
              </button>
              {ART_STATE_KEYS.map((row) => {
                const active = selectedState === row.key;
                const configured = !!(
                  artCfg.states[row.key]?.sprite ||
                  artCfg.states[row.key]?.file ||
                  artCfg.states[row.key]?.previewUrl
                );
                return (
                  <button
                    key={row.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedState(row.key)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-100'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'
                    }`}
                  >
                    <span>{__t(row.label)}</span>
                    {configured && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <ActorHeadGizmo
              actorBase={cfg}
              selectedState={selectedState}
              onChangeBase={updateBaseTransform}
              onChangeHead={updateHead}
            />

            {selectedState !== 'main' && (() => {
              const row = ART_STATE_KEYS.find((r) => r.key === selectedState) ?? ART_STATE_KEYS[0];
              const spec = artCfg.states[row.key];
              return (
                <div className="space-y-3 rounded-lg border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-stone-800 dark:text-stone-100">
                        {__t(row.label)}{' '}
                        <code className="rounded bg-stone-200/70 px-1 py-0.5 font-mono text-[10px] font-normal text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                          states.{row.key}
                        </code>
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">{__t(row.hint)}</p>
                    </div>
                    {(spec?.sprite || spec?.file || spec?.previewUrl) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (spec?.previewUrl) URL.revokeObjectURL(spec.previewUrl);
                          const nextStates = { ...artCfg.states };
                          delete nextStates[row.key];
                          updateArt({ states: nextStates });
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>{__t('Clear state')}</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {spec?.previewUrl && (
                      <img
                        src={spec.previewUrl}
                        alt={row.key}
                        className="h-10 w-10 shrink-0 rounded border border-stone-200 bg-stone-900/10 object-contain p-0.5 dark:border-stone-700"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    )}
                    <input
                      id={`actor-art-state-${row.key}`}
                      type="text"
                      placeholder={
                        row.key === 'idle'
                          ? __t('wbrth1 or sprites/...')
                          : row.key === 'walk'
                            ? 'wwalk'
                            : row.key === 'jump'
                              ? 'wflylnk'
                              : __t('stock name or sprites/...')
                      }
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
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                      title={__t('Upload Sprite')}
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{__t('Upload')}</span>
                    </button>
                  </div>
                  {(spec?.sprite || spec?.file || spec?.previewUrl) && (
                    <>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                        <div>
                          <TooltipLabel label={__t('Frames')} code="frames" desc={__t('Strip frame count.')} htmlFor={`actor-art-${row.key}-frames`} />
                          <UnitNumberInput
                            id={`actor-art-${row.key}-frames`}
                            min={1}
                            max={256}
                            step={1}
                            unit="f"
                            value={spec.frames ?? 1}
                            onChange={(e) => updateArtState(row.key, { frames: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <TooltipLabel label={__t('FPS')} code="fps" desc={__t('Playback speed.')} htmlFor={`actor-art-${row.key}-fps`} />
                          <UnitNumberInput
                            id={`actor-art-${row.key}-fps`}
                            min={1}
                            max={50}
                            step={1}
                            unit="fps"
                            value={spec.fps ?? 15}
                            onChange={(e) => updateArtState(row.key, { fps: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <TooltipLabel label={__t('Scale')} code="scale" desc={__t('State draw scale multiplier.')} htmlFor={`actor-art-${row.key}-scale`} />
                          <UnitNumberInput
                            id={`actor-art-${row.key}-scale`}
                            min={0.1}
                            max={6}
                            step={0.05}
                            unit="x"
                            value={spec.scale ?? 1}
                            onChange={(e) => updateArtState(row.key, { scale: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <TooltipLabel label={__t('Offset X')} code="offset_x" desc={__t('Per-state horizontal draw offset.')} htmlFor={`actor-art-${row.key}-ox`} />
                          <UnitNumberInput
                            id={`actor-art-${row.key}-ox`}
                            min={-120}
                            max={120}
                            step={1}
                            unit="px"
                            value={spec.offsetX ?? artCfg.offsetX}
                            onChange={(e) => updateArtState(row.key, { offsetX: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <TooltipLabel label={__t('Offset Y')} code="offset_y" desc={__t('Per-state vertical draw offset.')} htmlFor={`actor-art-${row.key}-oy`} />
                          <UnitNumberInput
                            id={`actor-art-${row.key}-oy`}
                            min={-120}
                            max={120}
                            step={1}
                            unit="px"
                            value={spec.offsetY ?? artCfg.offsetY}
                            onChange={(e) => updateArtState(row.key, { offsetY: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <TooltipLabel label={__t('Angle')} code="rotation_deg" desc={__t('Per-state static rotation offset.')} htmlFor={`actor-art-${row.key}-rot`} />
                          <UnitNumberInput
                            id={`actor-art-${row.key}-rot`}
                            min={-180}
                            max={180}
                            step={1}
                            unit="deg"
                            value={spec.rotationDeg ?? artCfg.rotationDeg}
                            onChange={(e) => updateArtState(row.key, { rotationDeg: Number(e.target.value) })}
                          />
                        </div>
                      </div>
                      <SheetFrameWarning preview={spec?.previewUrl} frames={spec?.frames ?? 1} />
                    </>
                  )}
                </div>
              );
            })()}
          </ActorCollapsibleSection>

          {/* 4. Body & Head / Turret / Held Weapon Attachment */}
          <ActorCollapsibleSection
            title={__t('Head / Turret / Held Weapon')}
            code="ACTOR.head"
            desc={__t('Attach a rotating turret head or held weapon (e.g. an AK-47) on top of or behind the base body, with its own independent team color toggle. Drag Head / Gun directly in the transform editor above.')}
            badge={headCfg.enabled ? headCfg.layer : undefined}
            defaultOpen={headCfg.enabled}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-800 dark:text-stone-100">
                <input
                  id="actor-head-enabled"
                  type="checkbox"
                  checked={headCfg.enabled}
                  onChange={(e) => updateHead({ enabled: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span>{__t('Enable Head / Turret Attachment')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                <input
                  id="actor-head-team-tint"
                  type="checkbox"
                  checked={headCfg.teamColorMod}
                  disabled={!headCfg.enabled}
                  onChange={(e) => updateHead({ teamColorMod: e.target.checked })}
                  className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                />
                <span title={__t('Independent of the base actor Team Color Mod. Leave off for steel guns on a tinted soldier base.')}>
                  {__t('Head Team Color Mod (independent)')}
                </span>
              </label>
            </div>

            {headCfg.enabled && (
              <div className="space-y-3">
                {/* Head Idle & Fire Strip Uploads */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-2 rounded-lg border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-stone-800 dark:text-stone-100">{__t('Head / Gun Sprite')}</span>
                      <select
                        value={headCfg.spriteMode}
                        onChange={(e) => updateHead({ spriteMode: e.target.value === 'stock' ? 'stock' : 'custom' })}
                        className="rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] dark:border-stone-700 dark:bg-stone-900 dark:text-white"
                      >
                        <option value="custom">{__t('Custom PNG/GIF')}</option>
                        <option value="stock">{__t('Stock Name')}</option>
                      </select>
                    </div>
                    {headCfg.spriteMode === 'stock' ? (
                      <input
                        type="text"
                        placeholder="e.g. wbazooka or grenade"
                        value={headCfg.stockSprite ?? ''}
                        onChange={(e) => updateHead({ stockSprite: e.target.value })}
                        className={`${selectClass} font-mono`}
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          ref={headSpriteRef}
                          type="file"
                          accept="image/png,image/gif"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleHeadFile(f, 'idle');
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => headSpriteRef.current?.click()}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                        >
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{headCfg.spriteName || __t('Upload Head PNG')}</span>
                        </button>
                        <span className="truncate font-mono text-[10px] text-stone-500">{actorHeadSpritePath(project)}</span>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      <UnitNumberInput min={1} max={256} unit="f" value={headCfg.frames} onChange={(e) => updateHead({ frames: Number(e.target.value) })} />
                      <UnitNumberInput min={1} max={50} unit="fps" value={headCfg.fps} onChange={(e) => updateHead({ fps: Number(e.target.value) })} />
                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-stone-700 dark:text-stone-300">
                        <input type="checkbox" checked={headCfg.loop} onChange={(e) => updateHead({ loop: e.target.checked })} className="h-3 w-3 rounded text-forge-600" />
                        <span>{__t('Loop')}</span>
                      </label>
                    </div>
                    <SheetFrameWarning preview={headCfg.spritePreviewUrl} frames={headCfg.frames} />
                  </div>

                  <div className="space-y-2 rounded-lg border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-stone-800 dark:text-stone-100">{__t('Fire / Recoil Strip (optional)')}</span>
                      {(headCfg.fireSpriteFile || headCfg.fireSprite) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (headCfg.fireSpritePreviewUrl) URL.revokeObjectURL(headCfg.fireSpritePreviewUrl);
                            updateHead({ fireSpriteFile: undefined, fireSpritePreviewUrl: undefined, fireSpriteName: undefined, fireSprite: undefined });
                          }}
                          className="cursor-pointer text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                        >
                          {__t('Clear')}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        ref={headFireSpriteRef}
                        type="file"
                        accept="image/png,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleHeadFile(f, 'fire');
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => headFireSpriteRef.current?.click()}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{headCfg.fireSpriteName || __t('Upload Fire PNG')}</span>
                      </button>
                      <span className="truncate font-mono text-[10px] text-stone-500">{actorHeadFireSpritePath(project)}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <UnitNumberInput min={1} max={256} unit="f" value={headCfg.fireFrames} onChange={(e) => updateHead({ fireFrames: Number(e.target.value) })} />
                      <UnitNumberInput min={1} max={50} unit="fps" value={headCfg.fireFps} onChange={(e) => updateHead({ fireFps: Number(e.target.value) })} />
                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-stone-700 dark:text-stone-300">
                        <input type="checkbox" checked={headCfg.fireLoop} onChange={(e) => updateHead({ fireLoop: e.target.checked })} className="h-3 w-3 rounded text-forge-600" />
                        <span>{__t('Loop')}</span>
                      </label>
                    </div>
                    <SheetFrameWarning preview={headCfg.fireSpritePreviewUrl} frames={headCfg.fireFrames} />
                  </div>
                </div>

                {/* Transform & Aim Controls */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  <div>
                    <TooltipLabel label={__t('Offset X')} code="offset_x" desc={__t('Pivot X relative to base center.')} htmlFor="actor-head-ox" />
                    <UnitNumberInput id="actor-head-ox" min={-120} max={120} unit="px" value={headCfg.offsetX} onChange={(e) => updateHead({ offsetX: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Offset Y')} code="offset_y" desc={__t('Pivot Y relative to base center (negative is up).')} htmlFor="actor-head-oy" />
                    <UnitNumberInput id="actor-head-oy" min={-120} max={120} unit="px" value={headCfg.offsetY} onChange={(e) => updateHead({ offsetY: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Pivot Radius')} code="pivot_radius" desc={__t('Radial push along aim angle (like hold weapRadius).')} htmlFor="actor-head-pr" />
                    <UnitNumberInput id="actor-head-pr" min={-60} max={60} unit="px" value={headCfg.pivotRadius} onChange={(e) => updateHead({ pivotRadius: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Head Scale')} code="scale" desc={__t('Draw scale multiplier for head sprite.')} htmlFor="actor-head-sc" />
                    <UnitNumberInput id="actor-head-sc" min={0.1} max={8} step={0.05} unit="x" value={headCfg.scale} onChange={(e) => updateHead({ scale: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Art Angle')} code="rotation_deg" desc={__t('Base art rotation offset in degrees.')} htmlFor="actor-head-rot" />
                    <UnitNumberInput id="actor-head-rot" min={-180} max={180} unit="deg" value={headCfg.rotationDeg} onChange={(e) => updateHead({ rotationDeg: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Muzzle Length')} code="muzzle_length" desc={__t('Distance from head pivot to barrel tip.')} htmlFor="actor-head-muz" />
                    <UnitNumberInput id="actor-head-muz" min={0} max={120} unit="px" value={headCfg.muzzleLength} onChange={(e) => updateHead({ muzzleLength: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Layer Order')} code="layer" desc={__t('Draw head in front of or behind base sprite.')} htmlFor="actor-head-layer" />
                    <select id="actor-head-layer" className={selectClass} value={headCfg.layer} onChange={(e) => updateHead({ layer: e.target.value as ActorHeadLayer })}>
                      <option value="front">{__t('Front of Base')}</option>
                      <option value="back">{__t('Behind Base')}</option>
                    </select>
                  </div>
                  <div>
                    <TooltipLabel label={__t('Aim Mode')} code="aim_mode" desc={__t('Track solved firing angle, direct target line, or fixed rest angle.')} htmlFor="actor-head-aim" />
                    <select id="actor-head-aim" className={selectClass} value={headCfg.aimMode} onChange={(e) => updateHead({ aimMode: e.target.value as ActorHeadAimMode })}>
                      <option value="firing">{__t('Track Firing Solution')}</option>
                      <option value="target">{__t('Track Enemy Directly')}</option>
                      <option value="fixed">{__t('Fixed Rest Angle')}</option>
                    </select>
                  </div>
                  <div>
                    <TooltipLabel label={__t('Turn Rate')} code="turn_rate" desc={__t('Angular slew rate per tick (1 = instant).')} htmlFor="actor-head-tr" />
                    <UnitNumberInput id="actor-head-tr" min={0.05} max={1} step={0.05} value={headCfg.turnRate} onChange={(e) => updateHead({ turnRate: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Rest Angle')} code="rest_angle_deg" desc={__t('Idle angle when no target is locked.')} htmlFor="actor-head-rest" />
                    <UnitNumberInput id="actor-head-rest" min={-90} max={90} unit="deg" value={headCfg.restAngleDeg} onChange={(e) => updateHead({ restAngleDeg: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Clamp Up')} code="clamp_up_deg" desc={__t('Max upward elevation angle.')} htmlFor="actor-head-up" />
                    <UnitNumberInput id="actor-head-up" min={0} max={90} unit="deg" value={headCfg.clampUpDeg} onChange={(e) => updateHead({ clampUpDeg: Number(e.target.value) })} />
                  </div>
                  <div>
                    <TooltipLabel label={__t('Clamp Down')} code="clamp_down_deg" desc={__t('Max downward depression angle.')} htmlFor="actor-head-dn" />
                    <UnitNumberInput id="actor-head-dn" min={0} max={90} unit="deg" value={headCfg.clampDownDeg} onChange={(e) => updateHead({ clampDownDeg: Number(e.target.value) })} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                    <input type="checkbox" checked={headCfg.flipWithFacing} onChange={(e) => updateHead({ flipWithFacing: e.target.checked })} className="h-3.5 w-3.5 rounded text-forge-600" />
                    <span>{__t('Flip vertically when aiming left (keeps gun upright)')}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                    <input type="checkbox" checked={headCfg.mirrorOffsetWithFacing} onChange={(e) => updateHead({ mirrorOffsetWithFacing: e.target.checked })} className="h-3.5 w-3.5 rounded text-forge-600" />
                    <span>{__t('Mirror Offset X with facing')}</span>
                  </label>
                </div>
              </div>
            )}
          </ActorCollapsibleSection>
        </div>
      )}
    </div>
  );
};
