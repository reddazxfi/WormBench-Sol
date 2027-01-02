import {
  ActorBaseConfig,
  ActorFiringPayloadSlot,
  ActorStateKey,
  MineLaunchConfig,
  WeaponProject,
} from '../../types/weapon';
import { DEFAULT_ARMAGEDDON_MINE_RULES } from '../../data/armageddon';
import {
  DEFAULT_ARM_MS,
  DEFAULT_DAMAGE,
  DEFAULT_FUSE_MS,
  DEFAULT_PROXIMITY,
} from '../../data/mineLaunch';
import {
  actorArtNeedsAssets,
  actorBaseActive,
  classifyActorFiringSlot,
  mergeActorAiConfig,
  mergeActorArtConfig,
  mergeActorFiringConfig,
  mergeActorHeadConfig,
  mergeActorSoundsConfig,
} from '../../data/actorBase';
import { mergeBeamConfig } from '../../data/beam';
import { luaQuote, formatNumber } from './helpers';
import {
  actorSpritePath,
  actorStateSpritePath,
  actorHeadSpritePath,
  actorHeadFireSpritePath,
  actorMaskPath,
} from './paths';
import { emitDetachedBeamSpecLines } from './armageddon';

export function actorFiringBundleLaunches(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
): string[] {
  if (!actorBaseActive(project) || !project.actorBase?.firing?.enabled) return [];
  const fcfg = mergeActorFiringConfig(project.actorBase.firing);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const slot of fcfg.payloads) {
    if (slot.source === 'bundle' && slot.weaponId && slot.weaponId !== project.id) {
      const cls = classifyActorFiringSlot(slot, siblings);
      if (cls.kind === 'missile' && !seen.has(slot.weaponId)) {
        seen.add(slot.weaponId);
        out.push(slot.weaponId);
      }
    }
  }
  return out;
}

export function actorFiringBeamFlags(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
) {
  let usesAnyBeam = false;
  let usesElectricBeam = false;
  let usesElectricTazeMine = false;
  let usesBeamExplosion = false;
  let usesBeamBlast = false;
  let usesElectricBeamExplosion = false;
  let usesBeamImpactBurst = false;
  let usesWaExplosion = false;
  if (!actorBaseActive(project) || !project.actorBase?.firing?.enabled) {
    return {
      usesAnyBeam,
      usesElectricBeam,
      usesElectricTazeMine,
      usesBeamExplosion,
      usesBeamBlast,
      usesElectricBeamExplosion,
      usesBeamImpactBurst,
      usesWaExplosion,
    };
  }
  const fcfg = mergeActorFiringConfig(project.actorBase.firing);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  for (const slot of fcfg.payloads) {
    if (slot.source !== 'bundle') continue;
    const cls = classifyActorFiringSlot(slot, siblings);
    if (cls.kind !== 'beam') continue;
    usesAnyBeam = true;
    const target = siblings.find((w) => w.id === slot.weaponId);
    if (!target) continue;
    const bCfg = mergeBeamConfig(target.beam);
    if (bCfg.electricTaze) {
      usesElectricBeam = true;
      if (project.electricTazeMines || target.electricTazeMines) {
        usesElectricTazeMine = true;
      }
    }
    if (target.explosionEffect?.enabled) {
      usesBeamExplosion = true;
      if (target.explosionEffect.mode === 'blast') {
        usesBeamBlast = true;
      }
      if (target.explosionEffect.waExplosion) {
        usesWaExplosion = true;
      }
      if (target.explosionEffect.damageType === 'electric') {
        usesElectricBeamExplosion = true;
      }
    } else if (bCfg.impactBurst?.enabled) {
      usesBeamImpactBurst = true;
      if (bCfg.impactBurst.waExplosion) {
        usesWaExplosion = true;
      }
    }
  }
  return {
    usesAnyBeam,
    usesElectricBeam,
    usesElectricTazeMine,
    usesBeamExplosion,
    usesBeamBlast,
    usesElectricBeamExplosion,
    usesBeamImpactBurst,
    usesWaExplosion,
  };
}

/**
 * The `MINE` launch table inside the claim's `install`. For `drop` mines, timers,
 * detection radius, and blast power are diffed against the record so untouched
 * fields fall back to the record itself; for `power`/`hitscan` launchers, they
 * diff against WA's stock mine defaults so any non-default override reaches
 * `wa.mines.spawn`.
 */
export function buildMineRows(
  project: WeaponProject,
  cfg: MineLaunchConfig,
  silencesMainBlast = false,
): { launch: string[]; header: string[] } {
  const isDropMine = project.fireType === 'drop';
  const recArm = isDropMine ? Math.round(Number(project.body.arm_delay_ms ?? DEFAULT_ARM_MS)) : DEFAULT_ARM_MS;
  const recFuse = isDropMine ? Math.round(Number(project.body.trigger_delay_ms ?? DEFAULT_FUSE_MS)) : DEFAULT_FUSE_MS;
  const recProximity = isDropMine ? Math.round(Number(project.body.proximity ?? DEFAULT_PROXIMITY)) : DEFAULT_PROXIMITY;
  const recDamage = isDropMine ? Math.round(Number(project.body.damage ?? DEFAULT_DAMAGE)) : DEFAULT_DAMAGE;
  const header: string[] = [`      speed = ${formatNumber(cfg.speed)},`];
  if (cfg.scaleByPower) header.push('      scale_by_power = true,');
  if (cfg.standoff > 0) {
    header.push(`      standoff = ${formatNumber(cfg.standoff)},`);
  }
  if (cfg.offsetX !== 0 || cfg.offsetY !== 0) {
    header.push(`      offset = { x = ${formatNumber(cfg.offsetX)}, y = ${formatNumber(cfg.offsetY)} },`);
  }
  const launch: string[] = [];
  if (cfg.fuseStart === 'trigger') {
    launch.push('triggered = true');
    if (cfg.fuseMs !== recFuse) launch.push(`fuse = ${cfg.fuseMs}`);
  } else if (cfg.fuseStart === 'land') {
    launch.push(`fuse = ${cfg.fuseMs}`);
  }
  if (cfg.armMs !== recArm) launch.push(`arm = ${cfg.armMs}`);
  if (cfg.proximity !== recProximity) launch.push(`radius = ${cfg.proximity}`);
  if (silencesMainBlast) {
    launch.push('damage = 0');
  } else if (cfg.damage !== recDamage) {
    launch.push(`damage = ${cfg.damage}`);
  }
  if (cfg.dudProof) launch.push('dud_proof = true');
  if (cfg.terrainKeepSpeedPct !== 100) {
    launch.push(`terrain_keep_speed_pct = ${cfg.terrainKeepSpeedPct}`);
  }
  return { launch, header };
}

/**
 * Emits `on_mine_spawned(mine, worm, mx, my)` for `firing.mines` so thrown
 * mines attach round emitters, ribbon trails, contact auras, explosion
 * bursts/blasts, and custom explosion WAVs cleanly.
 */
export function emitOnMineSpawnedHelper(
  lines: string[],
  opts: {
    forwardDeclared: boolean;
    usesMineEmitter: boolean;
    usesMineTrail: boolean;
    usesMineAura: boolean;
    usesExplosionEffect: boolean;
    explosionSoundPath: string | null;
    explosionSoundPriority: number;
  },
): void {
  const {
    forwardDeclared,
    usesMineEmitter,
    usesMineTrail,
    usesMineAura,
    usesExplosionEffect,
    explosionSoundPath,
    explosionSoundPriority,
  } = opts;
  const needsWatcher = usesMineTrail || usesExplosionEffect || !!explosionSoundPath;
  lines.push(
    forwardDeclared
      ? '    on_mine_spawned = function(mine, worm, mx, my)'
      : '    local function on_mine_spawned(mine, worm, mx, my)',
  );
  if (usesMineEmitter) {
    lines.push('      local mspec = emitter_for(mx, my, worm, function()');
    lines.push('        if not mine.alive then return nil end');
    lines.push('        return mine.x, mine.y, mine.vx, mine.vy');
    lines.push('      end)');
    lines.push('      fx.emitter(mspec)');
  }
  if (usesMineAura) {
    lines.push('      if AURA then AURA.attach_mine(mx, my, worm) end');
  }
  if (needsWatcher) {
    lines.push('      local lx, ly = mx, my');
    if (usesMineTrail) {
      lines.push('      local tkey = "mine_trail:" .. tostring(mine.id or (wa.world.frame() or 0))');
      lines.push('      trail.add(tkey, worm, TRAIL)');
    }
    lines.push('      wa.actors.spawn{');
    lines.push('        sprite = false, visible = false, x = mx, y = my, gravity = 0, persist = true, drown = false, owner = worm or "none",');
    lines.push('        on = function(a)');
    lines.push('          if mine.alive then');
    lines.push('            lx, ly = mine.x or lx, mine.y or ly');
    if (usesMineTrail) {
      lines.push('            trail.sample(tkey, lx, ly, mine.vx or 0, mine.vy or 0)');
    }
    lines.push('            return');
    lines.push('          end');
    if (usesMineTrail) {
      lines.push('          trail.drop(tkey)');
    }
    if (usesExplosionEffect || explosionSoundPath) {
      lines.push('          local wy = wa.world and wa.world.water and wa.world.water()');
      lines.push('          if not wy or ly < wy then');
      if (explosionSoundPath) {
        lines.push(`            if worm then wa.sound.play(worm, ${luaQuote(explosionSoundPath)}, ${explosionSoundPriority}) end`);
      }
      if (usesExplosionEffect) {
        lines.push('            trigger_explosion_fx(lx, ly, worm)');
      }
      lines.push('          end');
    }
    lines.push('          a:remove()');
    lines.push('        end,');
    lines.push('      }');
  }
  lines.push('    end');
}

export function emitActorBaseConfigTable(
  lines: string[],
  project: WeaponProject,
  cfg: ActorBaseConfig,
  opts: { silencesMainBlast: boolean; bundleWeapons?: WeaponProject[] },
): void {
  const ai = cfg.ai ? mergeActorAiConfig(cfg.ai) : null;
  const art = cfg.art ? mergeActorArtConfig(cfg.art) : null;
  const snd = cfg.sounds ? mergeActorSoundsConfig(cfg.sounds) : null;
  const hasArtStates = !!art && Object.keys(art.states).length > 0;
  const usesArtBlock =
    !!art &&
    (hasArtStates ||
      art.rot !== 'upright' ||
      art.turnRate < 0.999 ||
      art.offsetX !== 0 ||
      art.offsetY !== 0 ||
      art.rotationDeg !== 0);
  const usesSoundsBlock =
    !!snd &&
    (snd.enemyDetect !== undefined ||
      snd.detect !== undefined ||
      snd.chase !== undefined ||
      snd.walk !== undefined ||
      snd.jump !== undefined ||
      snd.hurt !== undefined ||
      snd.die !== undefined);

  lines.push('    local ACTOR = {');
  lines.push('      weapon = ctx.id,');
  lines.push(`      speed = ${formatNumber(cfg.speed)},`);
  if (cfg.scaleByPower) lines.push('      scale_by_power = true,');
  if (cfg.standoff > 0) lines.push(`      standoff = ${formatNumber(cfg.standoff)},`);
  if (cfg.offsetX !== 0 || cfg.offsetY !== 0) {
    lines.push(`      offset = { x = ${formatNumber(cfg.offsetX)}, y = ${formatNumber(cfg.offsetY)} },`);
  }
  if (cfg.spriteMode === 'custom') {
    lines.push(`      sprite = ${luaQuote(actorSpritePath(project))},`);
    if (cfg.spriteFrames > 1) {
      lines.push(`      frames = ${cfg.spriteFrames},`);
      lines.push(`      fps = ${cfg.spriteFps},`);
    }
    if (cfg.spriteFeetY !== undefined) {
      lines.push(`      feet_y = ${Math.round(cfg.spriteFeetY)},`);
      if (cfg.spriteCellH !== undefined && cfg.spriteCellH > 0) {
        lines.push(`      cell_h = ${Math.round(cfg.spriteCellH)},`);
      }
    }
  } else {
    lines.push('      sprite = false,');
  }
  lines.push(`      origin = ${luaQuote(cfg.origin)},`);
  if (cfg.scale !== 1) lines.push(`      scale = ${formatNumber(cfg.scale)},`);
  lines.push(`      loop = ${cfg.loop ? 'true' : 'false'},`);
  if (cfg.teamColorMod) lines.push('      team_tint = true,');
  lines.push(`      physics = ${luaQuote(cfg.physics)},`);
  lines.push(`      gravity = ${formatNumber(cfg.gravity)},`);
  lines.push(`      persist = ${cfg.persist ? 'true' : 'false'},`);
  lines.push(`      drown = ${cfg.drown ? 'true' : 'false'},`);
  lines.push(`      grab = ${cfg.grab === 'none' ? 'false' : cfg.grab === 'object' ? 'true' : luaQuote(cfg.grab)},`);
  if (cfg.magnetic > 0) lines.push(`      magnetic = ${formatNumber(cfg.magnetic)},`);
  if (cfg.bodyShape !== 'none') {
    lines.push('      body = {');
    if (cfg.physics === 'mine') {
      lines.push('        physics = "mine",');
    }
    const shapeVal =
      cfg.bodyShape === 'mask_png' ? luaQuote(actorMaskPath(project)) : luaQuote(cfg.bodyShape);
    lines.push(`        shape = ${shapeVal},`);
    lines.push(`        layer = ${luaQuote(cfg.bodyLayer)},`);
    const hitKeys = (['land', 'worms', 'mines', 'crates', 'objects', 'missiles'] as const).filter(
      (k) => cfg.hits[k] || (k === 'crates' && !!cfg.collectsCrates),
    );
    lines.push(`        hits = { ${hitKeys.map((k) => `${k} = true`).join(', ')} },`);
    if (cfg.hitByAll) {
      lines.push('        hit_by = "all",');
    } else {
      const hitByKeys = (
        [
          'worms',
          'missiles',
          'arrows',
          'mines',
          'actors',
          'bullets',
          'melee',
          'fire',
          'dragon_ball',
          'blasts',
        ] as const
      ).filter((k) => cfg.hitBy[k]);
      lines.push(`        hit_by = { ${hitByKeys.map((k) => `${k} = true`).join(', ')} },`);
    }
    const pushParts = (['worms', 'missiles', 'arrows', 'mines', 'actors'] as const)
      .filter((k) => cfg.pushedBy[k] < 1)
      .map((k) => `${k} = ${formatNumber(cfg.pushedBy[k])}`);
    if (pushParts.length > 0) {
      lines.push(`        pushed_by = { ${pushParts.join(', ')} },`);
    }
    if (cfg.stampMask) {
      lines.push(
        cfg.maskRope
          ? '        mask = { worms = true, land = true, weapons = true, actors = true, rope = true },'
          : '        mask = { worms = true, land = true, weapons = true, actors = true, rope = false },',
      );
    }
    lines.push('      },');
    if (cfg.planterIgnore) lines.push('      planter_ignore = true,');
  }
  lines.push(`      hp = ${cfg.health},`);
  if (cfg.lifetimeTicks > 0) lines.push(`      lifetime_ticks = ${cfg.lifetimeTicks},`);
  if (cfg.explodeOnDeath && !opts.silencesMainBlast) {
    lines.push(`      explode = { damage = ${cfg.deathDamage}, id = 100, native = true },`);
  }
  if (cfg.sleepIdle) lines.push('      sleep_idle = true,');
  if (cfg.stopOnDamage) lines.push('      stop_on_damage = true,');
  if (cfg.collectsCrates) lines.push('      collects_crates = true,');
  if (cfg.includeTouchedStub) {
    lines.push('      on_touched = function(a, tev)');
    lines.push('        -- Extend custom body-contact logic here (tev.other, tev.nx, tev.ny).');
    lines.push('      end,');
  }
  if (cfg.includeContactStub) {
    lines.push('      on_contact = function(a, cev, default_bounce)');
    lines.push('        -- Extend custom movement-collision logic here (cev.other, cev.nx, cev.ny).');
    lines.push('      end,');
  }
  if (ai && ai.mode !== 'none') {
    lines.push('      ai = {');
    lines.push(`        mode = ${luaQuote(ai.mode)},`);
    if (ai.activeOn !== 'always') lines.push(`        active_on = ${luaQuote(ai.activeOn)},`);
    if (ai.mode === 'walk' || ai.mode === 'walk_fly') {
      lines.push(`        walk_every = { min = ${ai.walkEveryMin}, max = ${ai.walkEveryMax} },`);
      lines.push(`        walk_duration = { min = ${ai.walkDurationMin}, max = ${ai.walkDurationMax} },`);
      lines.push(`        walk_speed = ${formatNumber(ai.walkSpeed)},`);
      lines.push(`        step_height = ${ai.stepHeight},`);
      lines.push(`        direction = ${luaQuote(ai.direction)},`);
      if (ai.direction === 'weighted') lines.push(`        right_bias = ${ai.rightBias},`);
      lines.push(`        on_wall = ${luaQuote(ai.onWall)},`);
      lines.push(`        jump_angle_deg = ${formatNumber(ai.jumpAngleDeg)},`);
      lines.push(`        jump_speed = ${formatNumber(ai.jumpSpeed)},`);
      if (ai.edgeJumpSpeed > 0) {
        lines.push(`        edge_jump_angle_deg = ${formatNumber(ai.edgeJumpAngleDeg)},`);
        lines.push(`        edge_jump_speed = ${formatNumber(ai.edgeJumpSpeed)},`);
      }
    }
    if (ai.mode === 'fly' || ai.mode === 'walk_fly') {
      if (ai.mode === 'fly') {
        lines.push(`        move_every = { min = ${ai.moveEveryMin}, max = ${ai.moveEveryMax} },`);
        lines.push(`        move_duration = { min = ${ai.moveDurationMin}, max = ${ai.moveDurationMax} },`);
      }
      lines.push(`        speed_x = ${formatNumber(ai.speedX)},`);
      lines.push(`        speed_y = ${formatNumber(ai.speedY)},`);
      if (ai.mode === 'fly') {
        lines.push(`        dir_x = ${luaQuote(ai.direction)},`);
        if (ai.direction === 'weighted') lines.push(`        right_bias = ${ai.rightBias},`);
        lines.push(`        dir_y = ${luaQuote(ai.dirY)},`);
        if (ai.dirY === 'weighted') lines.push(`        up_bias = ${ai.upBias},`);
      }
      lines.push(`        up_weight = ${formatNumber(ai.upWeight)},`);
      lines.push(`        down_weight = ${formatNumber(ai.downWeight)},`);
      lines.push(`        damping = ${formatNumber(ai.damping)},`);
      if (ai.mode === 'fly') lines.push(`        hover_bob = ${formatNumber(ai.hoverBob)},`);
      lines.push(`        water_clearance = ${ai.waterClearance},`);
    }
    if (ai.detectRadius > 0 || ai.aggroOn === 'damaged') {
      if (ai.detectRadius > 0) {
        lines.push(`        sense_every = ${ai.senseEvery},`);
        lines.push(`        detect_radius = ${ai.detectRadius},`);
        if (ai.los) lines.push('        los = true,');
      }
      lines.push(`        aggro_on = ${luaQuote(ai.aggroOn)},`);
      if (ai.alertTicks > 0) lines.push(`        alert_ticks = ${ai.alertTicks},`);
      if (ai.maxHomeDist > 0) lines.push(`        max_home_dist = ${ai.maxHomeDist},`);
      if (ai.maxChaseDist > 0) lines.push(`        max_chase_dist = ${ai.maxChaseDist},`);
      if (ai.maxChaseTicks > 0) lines.push(`        max_chase_ticks = ${ai.maxChaseTicks},`);
      if (ai.chaseSpeed > 0) lines.push(`        chase_speed = ${formatNumber(ai.chaseSpeed)},`);
      if ((ai.mode === 'fly' || ai.mode === 'walk_fly') && ai.chaseGain > 0) {
        lines.push(`        chase_gain = ${formatNumber(ai.chaseGain)},`);
      }
      if (ai.giveupCooldown > 0) lines.push(`        giveup_cooldown = ${ai.giveupCooldown},`);
      if (ai.rehomeAfterTicks > 0) lines.push(`        rehome_after_ticks = ${ai.rehomeAfterTicks},`);
    }
    if (ai.engageMode !== 'none') {
      lines.push('        engage = {');
      lines.push(`          mode = ${luaQuote(ai.engageMode)},`);
      if (ai.engageMode === 'explode' || ai.engageMode === 'dive') {
        lines.push(`          trigger_radius = ${ai.triggerRadius},`);
      } else if (ai.engageMode === 'orbit') {
        lines.push(`          orbit_radius = ${ai.orbitRadius},`);
        lines.push(`          orbit_speed = ${formatNumber(ai.orbitSpeed)},`);
        lines.push(`          orbit_ticks = ${ai.orbitTicks},`);
        lines.push(`          then_explode = ${ai.thenExplode ? 'true' : 'false'},`);
      } else if (ai.engageMode === 'standoff') {
        lines.push(`          standoff_min = ${ai.standoffMin},`);
        lines.push(`          standoff_max = ${ai.standoffMax},`);
      }
      lines.push('        },');
    }
    lines.push('      },');
  }
  if (usesArtBlock && art) {
    lines.push('      art = {');
    lines.push(`        rot = ${luaQuote(art.rot)},`);
    if (art.turnRate < 0.999) lines.push(`        turn_rate = ${formatNumber(art.turnRate)},`);
    if (art.rot === 'roam') {
      lines.push(`        tilt_up = ${formatNumber(art.tiltUp)},`);
      lines.push(`        tilt_down = ${formatNumber(art.tiltDown)},`);
      lines.push(`        tilt_rest = ${formatNumber(art.tiltRest)},`);
    }
    if (hasArtStates) {
      lines.push('        states = {');
      for (const [k, st] of Object.entries(art.states)) {
        if (!st?.sprite && !st?.file) continue;
        const resolvedSprite = st.file ? actorStateSpritePath(project, k as ActorStateKey) : st.sprite;
        const parts = [`sprite = ${luaQuote(resolvedSprite)}`];
        if (st.frames !== undefined) parts.push(`frames = ${st.frames}`);
        if (st.fps !== undefined) parts.push(`fps = ${st.fps}`);
        if (st.scale !== undefined && st.scale !== 1) parts.push(`scale = ${formatNumber(st.scale)}`);
        if (st.offsetX !== undefined && st.offsetX !== 0) parts.push(`offset_x = ${formatNumber(st.offsetX)}`);
        if (st.offsetY !== undefined && st.offsetY !== 0) parts.push(`offset_y = ${formatNumber(st.offsetY)}`);
        if (st.rotationDeg !== undefined && st.rotationDeg !== 0) parts.push(`rotation_deg = ${formatNumber(st.rotationDeg)}`);
        if (st.feetY !== undefined) {
          parts.push(`feet_y = ${Math.round(st.feetY)}`);
          if (st.cellH !== undefined && st.cellH > 0) parts.push(`cell_h = ${Math.round(st.cellH)}`);
        }
        lines.push(`          ${k} = { ${parts.join(', ')} },`);
      }
      lines.push('        },');
    }
    if (art.offsetX !== 0) lines.push(`        offset_x = ${formatNumber(art.offsetX)},`);
    if (art.offsetY !== 0) lines.push(`        offset_y = ${formatNumber(art.offsetY)},`);
    if (art.rotationDeg !== 0) lines.push(`        rotation_deg = ${formatNumber(art.rotationDeg)},`);
    lines.push('      },');
  }
  if (usesSoundsBlock && snd) {
    const emitSnd = (val: number | string) =>
      typeof val === 'number' ? String(val) : luaQuote(val);
    lines.push('      sounds = {');
    if (snd.enemyDetect !== undefined) lines.push(`        enemy_detect = ${emitSnd(snd.enemyDetect)},`);
    if (snd.detect !== undefined) lines.push(`        detect = ${emitSnd(snd.detect)},`);
    if (snd.chase !== undefined) {
      lines.push(`        chase = ${emitSnd(snd.chase)},`);
      lines.push(`        chase_every = ${snd.chaseEvery},`);
    }
    if (snd.walk !== undefined) {
      lines.push(`        walk = ${emitSnd(snd.walk)},`);
      lines.push(`        walk_every = ${snd.walkEvery},`);
    }
    if (snd.jump !== undefined) lines.push(`        jump = ${emitSnd(snd.jump)},`);
    if (snd.hurt !== undefined) lines.push(`        hurt = ${emitSnd(snd.hurt)},`);
    if (snd.die !== undefined) lines.push(`        die = ${emitSnd(snd.die)},`);
    lines.push('      },');
  }
  if (cfg.head?.enabled) {
    const h = mergeActorHeadConfig(cfg.head);
    const headSprite =
      h.spriteMode === 'stock'
        ? (h.stockSprite ?? '')
        : actorHeadSpritePath(project);
    const headFireSprite = h.fireSpriteFile
      ? actorHeadFireSpritePath(project)
      : (h.fireSprite ?? '');
    lines.push('      head = {');
    lines.push('        enabled = true,');
    if (headSprite) lines.push(`        sprite = ${luaQuote(headSprite)},`);
    lines.push(`        frames = ${h.frames},`);
    lines.push(`        fps = ${h.fps},`);
    lines.push(`        loop = ${h.loop ? 'true' : 'false'},`);
    if (headFireSprite) {
      lines.push(`        fire_sprite = ${luaQuote(headFireSprite)},`);
      lines.push(`        fire_frames = ${h.fireFrames},`);
      lines.push(`        fire_fps = ${h.fireFps},`);
      lines.push(`        fire_loop = ${h.fireLoop ? 'true' : 'false'},`);
    }
    if (h.offsetX !== 0) lines.push(`        offset_x = ${formatNumber(h.offsetX)},`);
    if (h.offsetY !== 0) lines.push(`        offset_y = ${formatNumber(h.offsetY)},`);
    if (!h.mirrorOffsetWithFacing) lines.push('        mirror_offset = false,');
    if (h.pivotRadius !== 0) lines.push(`        pivot_radius = ${formatNumber(h.pivotRadius)},`);
    if (h.scale !== 1) lines.push(`        scale = ${formatNumber(h.scale)},`);
    if (h.rotationDeg !== 0) lines.push(`        rotation_deg = ${formatNumber(h.rotationDeg)},`);
    lines.push(`        flip_with_facing = ${h.flipWithFacing ? 'true' : 'false'},`);
    lines.push(`        layer = ${luaQuote(h.layer)},`);
    lines.push(`        team_tint = ${h.teamColorMod ? 'true' : 'false'},`);
    lines.push(`        aim_mode = ${luaQuote(h.aimMode)},`);
    if (h.restAngleDeg !== 0) lines.push(`        rest_angle_deg = ${formatNumber(h.restAngleDeg)},`);
    lines.push(`        turn_rate = ${formatNumber(h.turnRate)},`);
    lines.push(`        clamp_up_deg = ${formatNumber(h.clampUpDeg)},`);
    lines.push(`        clamp_down_deg = ${formatNumber(h.clampDownDeg)},`);
    lines.push(`        muzzle_length = ${formatNumber(h.muzzleLength)},`);
    lines.push('      },');
  }
  if (cfg.firing?.enabled) {
    const f = mergeActorFiringConfig(cfg.firing);
    const siblings = (opts.bundleWeapons ?? []).filter((w) => w.id !== project.id);
    const emitSnd = (val: number | string) =>
      typeof val === 'number' ? String(val) : luaQuote(val);
    lines.push('      firing = {');
    lines.push('        enabled = true,');
    lines.push(`        active_on = ${luaQuote(f.activeOn)},`);
    lines.push(`        slot_selection = ${luaQuote(f.slotSelection)},`);
    lines.push(`        aim_mode = ${luaQuote(f.aimMode)},`);
    lines.push(`        arc_pref = ${luaQuote(f.arcPref)},`);
    lines.push(`        check_terrain_arc = ${f.checkTerrainArc ? 'true' : 'false'},`);
    if (f.leadFactor > 0) lines.push(`        lead_factor = ${formatNumber(f.leadFactor)},`);
    lines.push(`        min_range = ${f.minRange},`);
    lines.push(`        max_range = ${f.maxRange},`);
    lines.push(`        sense_every = ${f.senseEvery},`);
    lines.push(`        los = ${f.los ? 'true' : 'false'},`);
    lines.push(`        aggro_on = ${luaQuote(f.aggroOn)},`);
    if (f.friendlyFire) lines.push('        friendly_fire = true,');
    lines.push(`        target_priority = ${luaQuote(f.targetPriority)},`);
    if ((f.detectDelayMs ?? 0) > 0) lines.push(`        detect_delay_ms = ${Math.round(f.detectDelayMs)},`);
    lines.push(`        windup_ticks = ${f.windupTicks},`);
    lines.push(`        burst_count = ${f.burstCount},`);
    lines.push(`        burst_interval_ms = ${f.burstIntervalMs},`);
    if (f.pellets > 1) lines.push(`        pellets = ${f.pellets},`);
    if (f.spreadDeg > 0) lines.push(`        spread_deg = ${formatNumber(f.spreadDeg)},`);
    lines.push(`        reaim_each_shot = ${f.reaimEachShot ? 'true' : 'false'},`);
    lines.push(`        cooldown_ticks = ${f.cooldownTicks},`);
    lines.push(`        ammo_per_turn = ${f.ammoPerTurn},`);
    lines.push(`        max_volleys = ${f.maxVolleys},`);
    if (f.dieWhenEmpty) lines.push('        die_when_empty = true,');
    lines.push(`        move_while_firing = ${luaQuote(f.moveWhileFiring)},`);
    lines.push(`        require_grounded = ${f.requireGrounded ? 'true' : 'false'},`);
    if (f.muzzleOffsetX !== 0) lines.push(`        muzzle_offset_x = ${formatNumber(f.muzzleOffsetX)},`);
    if (f.muzzleOffsetY !== 0) lines.push(`        muzzle_offset_y = ${formatNumber(f.muzzleOffsetY)},`);
    if (f.chargeSound !== undefined) lines.push(`        charge_sound = ${emitSnd(f.chargeSound)},`);
    if (f.fireSound !== undefined) lines.push(`        fire_sound = ${emitSnd(f.fireSound)},`);
    if (f.emptySound !== undefined) lines.push(`        empty_sound = ${emitSnd(f.emptySound)},`);
    lines.push('        payloads = {');
    for (const slot of f.payloads as ActorFiringPayloadSlot[]) {
      const cls = classifyActorFiringSlot(slot, siblings);
      const kind = cls.kind === 'unsupported' ? 'missile' : cls.kind;
      lines.push('          {');
      lines.push(`            kind = ${luaQuote(kind)},`);
      lines.push(`            source = ${luaQuote(slot.source)},`);
      if (slot.source === 'bundle' || slot.source === 'stock') {
        lines.push(`            weapon = ${luaQuote(slot.weaponId)},`);
      }
      lines.push(`            weight = ${Math.max(1, Math.round(slot.weight || 0))},`);
      lines.push(`            min_speed = ${formatNumber(slot.minSpeed)},`);
      lines.push(`            max_speed = ${formatNumber(slot.maxSpeed)},`);
      lines.push(`            wind_factor = ${formatNumber(slot.windFactor)},`);
      lines.push(`            gravity_factor = ${formatNumber(slot.gravityFactor)},`);
      if (slot.autoFuse) {
        lines.push('            auto_fuse = true,');
        lines.push(`            fuse_pad_ms = ${Math.round(slot.fusePadMs)},`);
      }
      if (slot.overrideFuse !== undefined) lines.push(`            override_fuse = ${Math.round(slot.overrideFuse)},`);
      if (slot.overridePower !== undefined) lines.push(`            override_power = ${Math.round(slot.overridePower)},`);
      if (kind === 'mine' && slot.mineRules) {
        const mr = { ...DEFAULT_ARMAGEDDON_MINE_RULES, ...slot.mineRules };
        lines.push('            mine_rules = {');
        if (mr.fuse !== undefined) lines.push(`              fuse = ${Math.round(mr.fuse)},`);
        if (mr.arm !== undefined) lines.push(`              arm = ${Math.round(mr.arm)},`);
        if (mr.damage !== undefined) lines.push(`              damage = ${Math.round(mr.damage)},`);
        if (mr.radius !== undefined) lines.push(`              radius = ${Math.round(mr.radius)},`);
        lines.push(`              dud_proof = ${mr.dudProof ? 'true' : 'false'},`);
        lines.push(`              triggered = ${mr.triggered ? 'true' : 'false'},`);
        if (mr.terrainKeepSpeedPct !== undefined) {
          lines.push(`              terrain_keep_speed_pct = ${Math.round(mr.terrainKeepSpeedPct)},`);
        }
        lines.push('            },');
      }
      if (kind === 'flame') {
        lines.push(`            flame_count = ${Math.round(slot.flameCount ?? 3)},`);
        lines.push(`            flame_duration = ${Math.round(slot.flameDuration ?? 2500)},`);
        lines.push(`            flame_damage = ${Math.round(slot.flameDamage ?? 15)},`);
      }
      if (kind === 'beam' && slot.source === 'bundle') {
        const targetWeapon = siblings.find((w) => w.id === slot.weaponId);
        emitDetachedBeamSpecLines(lines, project, targetWeapon, '            ', { spareShooter: true, keyName: 'beam_spec' });
      }
      lines.push('          },');
    }
    lines.push('        },');
    lines.push('      },');
  }
  lines.push('    }');
}

export function emitActorBaseHooks(
  lines: string[],
  _project: WeaponProject,
  cfg: ActorBaseConfig,
  opts: {
    usesActorEmitter: boolean;
    usesActorTrail: boolean;
    usesActorAura: boolean;
    usesExplosionEffect: boolean;
    explosionSoundPath: string | null;
    explosionSoundPriority: number;
  },
): void {
  const {
    usesActorEmitter,
    usesActorTrail,
    usesActorAura,
    usesExplosionEffect,
    explosionSoundPath,
    explosionSoundPriority,
  } = opts;
  if (cfg.art && actorArtNeedsAssets(cfg.art)) {
    lines.push('    actor.register_assets(ACTOR)');
  }
  if (usesActorTrail || usesActorEmitter || usesActorAura) {
    lines.push('    ACTOR.on_spawn = function(a, s, ev)');
    lines.push('      local worm = ev and ev.worm');
    if (usesActorTrail) {
      lines.push('      local tkey = "actor_trail:" .. tostring(a.id or (wa.world.frame() or 0))');
      lines.push('      if trail.add(tkey, worm or "none", TRAIL) then s.tkey = tkey end');
    }
    if (usesActorEmitter) {
      lines.push('      local aspec = emitter_for(a.x, a.y, worm or "none", function()');
      lines.push('        if a.alive == false then return nil end');
      lines.push('        return a.x, a.y, a.vx, a.vy');
      lines.push('      end)');
      lines.push('      fx.emitter(aspec)');
    }
    if (usesActorAura) {
      lines.push('      if AURA then AURA.attach_actor(a, worm) end');
    }
    lines.push('    end');
  }
  if (usesActorTrail) {
    lines.push('    ACTOR.on_frame = function(a, s)');
    lines.push('      if s.tkey then trail.sample(s.tkey, a.x, a.y, a.vx or 0, a.vy or 0) end');
    lines.push('    end');
  }
  if (usesActorTrail || explosionSoundPath) {
    lines.push('    ACTOR.on_die = function(a, s)');
    if (usesActorTrail) {
      lines.push('      if s.tkey then trail.drop(s.tkey) end');
    }
    if (explosionSoundPath) {
      lines.push(
        `      wa.sound.play(a, ${luaQuote(explosionSoundPath)}, ${explosionSoundPriority})`,
      );
    }
    lines.push('    end');
  }
  if (usesExplosionEffect) {
    lines.push('    ACTOR.on_explode_fx = function(ax, ay, _, owner)');
    lines.push('      trigger_explosion_fx(ax, ay, owner)');
    lines.push('    end');
  }
  lines.push('');
}
