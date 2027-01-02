import { AirstrikeConfig, AirstrikeSoundSpec, WeaponProject } from '../../types/weapon';
import { luaQuote, formatNumber, hexToRgb } from './helpers';
import {
  airstrikePlaneSheetPath,
  airstrikePartSheetPath,
  airstrikeStrafeSheetPath,
  airstrikeCasingSheetPath,
  airstrikeSoundPath,
} from './paths';

/** True when airstrike plane crash explosion config should trigger a px_effects burst. */
export function planeCrashUsesFxBurst(air: AirstrikeConfig): boolean {
  if (air.entry.mode === 'payload') return false;
  const canCrash = air.plane.collide || air.plane.crashOnTerrain;
  if (!canCrash) return false;
  if (air.plane.boomMode === 'custom') {
    return air.plane.boomVisual === 'fx' || air.plane.boomVisual === 'both';
  }
  return !!air.plane.boomFxBurst?.enabled;
}

/** True when airstrike plane crash uses electric taze hit kind (`px.electric`). */
export function planeCrashUsesTaze(air: AirstrikeConfig): boolean {
  if (air.entry.mode === 'payload') return false;
  const canCrash = air.plane.collide || air.plane.crashOnTerrain;
  return canCrash && air.plane.boomMode === 'custom' && air.plane.boomHitKind === 'taze';
}

/** Emit the `air.install(ctx, { ... })` call for Lua airstrike takeover. */
export function emitAirstrikeInstallBlock(
  lines: string[],
  project: WeaponProject,
  air: AirstrikeConfig,
  opts: {
    emitterUsesPlane?: boolean;
    usesPlaneCrashFx?: boolean;
    usesPlaneCrashTaze?: boolean;
    usesTazeMine?: boolean;
  } = {},
): void {
  const soundExpr = (
    role: 'enter' | 'loop' | 'exit' | 'release' | 'boom',
    spec: AirstrikeSoundSpec | undefined,
  ): string | null => {
    const wavPath = airstrikeSoundPath(project, role);
    if (wavPath) return luaQuote(wavPath);
    const id = Math.round(spec?.id ?? 0);
    return id > 0 ? String(id) : null;
  };

  lines.push('    air.install(ctx, {');
  lines.push('      weapon = ctx.id,');
  lines.push(`      mode = ${luaQuote(air.release.mode)},`);
  lines.push(`      direction = ${luaQuote(air.direction)},`);
  lines.push(`      default_dir = ${air.defaultDir < 0 ? -1 : 1},`);
  if (air.zeroVxUsesFacing) lines.push('      zero_vx_uses_facing = true,');
  if (air.stopOnTurnEnd === true) lines.push('      stop_on_turn_end = true,');

  lines.push('      entry = {');
  lines.push(`        mode = ${luaQuote(air.entry.mode)},`);
  if (air.entry.y !== null && air.entry.y !== undefined) {
    lines.push(`        y = ${formatNumber(air.entry.y)},`);
  }
  if (air.entry.mode === 'offmap') {
    lines.push(`        side = ${formatNumber(Math.max(0, air.entry.side))},`);
  }
  if (air.entry.mode === 'payload') {
    lines.push(`        spawn_at = ${luaQuote(air.entry.spawnAt)},`);
  }
  if (air.entry.dropOffsetX !== 0) {
    lines.push(`        drop_offset_x = ${formatNumber(air.entry.dropOffsetX)},`);
  }
  lines.push('      },');

  if (air.entry.mode === 'payload') {
    lines.push('      plane = { enabled = false },');
  } else {
    const customPlanePath = airstrikePlaneSheetPath(project);
    const planeSprite = customPlanePath
      ? luaQuote(customPlanePath)
      : luaQuote(air.plane.stockSprite || 'airjetg');
    lines.push('      plane = {');
    lines.push('        enabled = true,');
    lines.push(`        sprite = ${planeSprite},`);
    lines.push(`        frames = ${Math.max(1, Math.round(air.plane.frames))},`);
    lines.push(`        fps = ${formatNumber(Math.max(0, air.plane.fps))},`);
    if (air.plane.play !== 'loop') lines.push(`        play = ${luaQuote(air.plane.play)},`);
    if (air.plane.scale !== 1) lines.push(`        scale = ${formatNumber(air.plane.scale)},`);
    lines.push(`        facing_flip = ${air.plane.facingFlip ? 'true' : 'false'},`);
    if (air.plane.bankAngleApproach !== 0) {
      lines.push(`        bank_angle_approach = ${formatNumber(air.plane.bankAngleApproach)},`);
    }
    if (air.plane.bankAngleRelease !== 0) {
      lines.push(`        bank_angle_release = ${formatNumber(air.plane.bankAngleRelease)},`);
    }
    if (
      air.plane.bankAngleApproach !== 0 ||
      air.plane.bankAngleRelease !== 0 ||
      air.plane.bankRate !== 0.6
    ) {
      lines.push(`        bank_rate = ${formatNumber(Math.max(0, air.plane.bankRate))},`);
    }
    const sndBoom = soundExpr('boom', air.plane.boomSound);
    const hasCrash = air.plane.collide || air.plane.crashOnTerrain;
    if (air.plane.collide) {
      lines.push('        collide = true,');
      if (air.plane.asObject) lines.push('        as_object = true,');
      if (air.plane.hp > 0) lines.push(`        hp = ${Math.round(air.plane.hp)},`);
      lines.push(`        dead_damage = ${Math.round(Math.max(0, air.plane.deadDamage))},`);
    }
    if (air.plane.crashOnTerrain) {
      lines.push('        crash_on_terrain = true,');
    }
    if (hasCrash) {
      lines.push(`        crash_on_water = ${air.plane.crashOnWater ? 'true' : 'false'},`);
      if (air.plane.boomMode === 'custom') {
        lines.push('        boom_mode = "custom",');
        lines.push(`        boom_damage = ${Math.round(Math.max(0, air.plane.boomDamage))},`);
        lines.push(`        boom_radius = ${Math.round(Math.max(1, air.plane.boomRadius))},`);
        lines.push(`        boom_push_pct = ${Math.round(Math.max(0, air.plane.boomPushPct))},`);
        lines.push(
          `        boom_crater_radius = ${Math.round(Math.max(0, Math.min(200, air.plane.boomCraterRadius)))},`,
        );
        if (air.plane.boomHitKind !== 'blast') {
          lines.push(`        boom_hit_kind = ${luaQuote(air.plane.boomHitKind)},`);
        }
        lines.push(`        boom_visual = ${luaQuote(air.plane.boomVisual)},`);
        if (air.plane.boomVisual === 'native' || air.plane.boomVisual === 'both') {
          lines.push(`        boom_kind = ${Math.round(air.plane.boomKind)},`);
          if (air.plane.boomBelow) lines.push('        boom_below = true,');
        }
      } else {
        lines.push(`        boom_damage = ${Math.round(Math.max(0, air.plane.boomDamage))},`);
        lines.push(`        boom_kind = ${Math.round(air.plane.boomKind)},`);
        if (air.plane.boomBelow) lines.push('        boom_below = true,');
      }
      if (air.plane.boomFires > 0) {
        lines.push(`        boom_fires = ${Math.round(air.plane.boomFires)},`);
      }
      if (sndBoom) lines.push(`        boom_sound = ${sndBoom},`);
    }
    lines.push(`        exit_margin = ${formatNumber(Math.max(0, air.plane.exitMargin))},`);
    lines.push(`        timeout_frames = ${Math.max(1, Math.round(air.plane.timeoutFrames))},`);
    if (air.plane.fadeOutFrames > 0) {
      lines.push(`        fade_out_frames = ${Math.round(air.plane.fadeOutFrames)},`);
    }
    const sndEnter = soundExpr('enter', air.plane.soundEnter);
    if (sndEnter) lines.push(`        sound_enter = ${sndEnter},`);
    const sndLoop = soundExpr('loop', air.plane.soundLoop);
    if (sndLoop) {
      lines.push(`        sound_loop = ${sndLoop},`);
      lines.push(`        sound_loop_ticks = ${Math.max(0, Math.round(air.plane.soundLoopTicks))},`);
    }
    const sndExit = soundExpr('exit', air.plane.soundExit);
    if (sndExit) lines.push(`        sound_exit = ${sndExit},`);

    if (air.plane.parts.length > 0) {
      lines.push('        parts = {');
      air.plane.parts.forEach((part, idx) => {
        const partPath = airstrikePartSheetPath(project, part, idx);
        const partSprite = partPath
          ? luaQuote(partPath)
          : luaQuote(part.stockSprite || 'airjetg');
        lines.push('          {');
        lines.push(`            name = ${luaQuote(part.label || `part_${idx + 1}`)},`);
        lines.push(`            sprite = ${partSprite},`);
        lines.push(`            ox = ${formatNumber(part.ox)}, oy = ${formatNumber(part.oy)},`);
        lines.push(`            frames = ${Math.max(1, Math.round(part.frames))},`);
        lines.push(`            fps = ${formatNumber(Math.max(0, part.fps))},`);
        if (part.play !== 'loop') lines.push(`            play = ${luaQuote(part.play)},`);
        if (part.scale !== 1) lines.push(`            scale = ${formatNumber(part.scale)},`);
        if (part.depthOffset !== -1) {
          lines.push(`            depth_offset = ${Math.round(part.depthOffset)},`);
        }
        if (part.bankScale !== 1) {
          lines.push(`            bank_scale = ${formatNumber(part.bankScale)},`);
        }
        if (part.angleOffset !== 0) {
          lines.push(`            angle_offset = ${formatNumber(part.angleOffset)},`);
        }
        if (part.facingFlip) lines.push('            facing_flip = true,');
        if (part.aimSync) lines.push('            aim_sync = true,');
        if (part.trackGun) lines.push('            track_gun = true,');
        if (part.firingFrames) lines.push('            firing_frames = true,');
        lines.push('          },');
      });
      lines.push('        },');
    }
    lines.push('      },');

    lines.push('      speed = {');
    lines.push(`        cruise = ${formatNumber(Math.max(0, air.speed.cruise))},`);
    if (air.speed.release !== null && air.speed.release !== undefined) {
      lines.push(`        release = ${formatNumber(Math.max(0, air.speed.release))},`);
    }
    if (air.speed.min !== 0) lines.push(`        min = ${formatNumber(Math.max(0, air.speed.min))},`);
    if (air.speed.exit !== null && air.speed.exit !== undefined) {
      lines.push(`        exit = ${formatNumber(Math.max(0, air.speed.exit))},`);
    }
    if (air.speed.decel > 0) lines.push(`        decel = ${formatNumber(air.speed.decel)},`);
    if (air.speed.damping !== 1) lines.push(`        damping = ${formatNumber(air.speed.damping)},`);
    if (air.speed.releaseDamping !== 1) {
      lines.push(`        release_damping = ${formatNumber(air.speed.releaseDamping)},`);
    }
    if (air.speed.accel > 0) lines.push(`        accel = ${formatNumber(air.speed.accel)},`);
    if (air.speed.growth !== 1) lines.push(`        growth = ${formatNumber(air.speed.growth)},`);
    if (air.speed.recoverMode !== 'ramp') {
      lines.push(`        recover_mode = ${luaQuote(air.speed.recoverMode)},`);
    }
    if (air.speed.recoverDelay > 0) {
      lines.push(`        recover_delay = ${Math.round(air.speed.recoverDelay)},`);
    }
    if (air.speed.recoverMin !== 0.15) {
      lines.push(`        recover_min = ${formatNumber(Math.max(0, air.speed.recoverMin))},`);
    }
    if (air.speed.slowDistance > 0) {
      lines.push(`        slow_distance = ${formatNumber(air.speed.slowDistance)},`);
    }
    if (air.speed.engageRange > 0) {
      lines.push(`        engage_range = ${formatNumber(air.speed.engageRange)},`);
    }
    if (air.speed.altitudeMode !== 'level') {
      lines.push(`        altitude_mode = ${luaQuote(air.speed.altitudeMode)},`);
      lines.push(`        dive_vy = ${formatNumber(air.speed.diveVy)},`);
    }
    lines.push('      },');
  }

  lines.push('      release = {');
  lines.push(`        mode = ${luaQuote(air.release.mode)},`);
  lines.push(`        pattern = ${luaQuote(air.release.pattern)},`);
  lines.push(`        count = ${Math.max(0, Math.round(air.release.count))},`);
  lines.push(`        cadence_unit = ${luaQuote(air.release.cadenceUnit)},`);
  lines.push(`        spacing = ${formatNumber(Math.max(0, air.release.spacing))},`);
  lines.push(`        frames_between = ${Math.max(0, Math.round(air.release.framesBetween))},`);
  if (air.release.minFrames > 0) {
    lines.push(`        min_frames = ${Math.round(air.release.minFrames)},`);
  }
  if (air.release.pattern === 'burst' || air.release.pattern === 'ripple') {
    lines.push(`        burst_size = ${Math.max(1, Math.round(air.release.burstSize))},`);
  }
  if (air.release.perTick !== 1) {
    lines.push(`        per_tick = ${Math.max(1, Math.round(air.release.perTick))},`);
  }
  if (air.release.pattern === 'carpet' || air.release.pattern === 'random_window') {
    lines.push(`        window = ${formatNumber(Math.max(0, air.release.window))},`);
  }
  if (air.release.pattern === 'offsets') {
    lines.push(
      `        offsets = { ${air.release.offsets.map((n) => formatNumber(n)).join(', ')} },`,
    );
  }
  if (air.release.windup > 0) {
    lines.push(`        windup = ${Math.round(air.release.windup)},`);
  }
  lines.push(`        lead = ${air.release.lead ? 'true' : 'false'},`);
  if (air.release.leadMaxBack > 0) {
    lines.push(`        lead_max_back = ${formatNumber(air.release.leadMaxBack)},`);
  }
  if (air.release.leadInertiaY !== 0) {
    lines.push(`        lead_inertia_y = ${formatNumber(air.release.leadInertiaY)},`);
  }
  if (air.release.jitterX > 0) lines.push(`        jitter_x = ${formatNumber(air.release.jitterX)},`);
  if (air.release.jitterY > 0) lines.push(`        jitter_y = ${formatNumber(air.release.jitterY)},`);
  if (air.release.jitterVx > 0) {
    lines.push(`        jitter_vx = ${formatNumber(air.release.jitterVx)},`);
  }
  if (air.release.jitterVy > 0) {
    lines.push(`        jitter_vy = ${formatNumber(air.release.jitterVy)},`);
  }
  const sndRelease = soundExpr('release', air.release.sound);
  if (sndRelease) lines.push(`        sound = ${sndRelease},`);
  if (air.release.soundCooldown > 0) {
    lines.push(`        sound_cooldown = ${Math.round(air.release.soundCooldown)},`);
  }
  lines.push('      },');

  if (air.release.mode === 'strafe') {
    const s = air.strafe;
    lines.push('      strafe = {');
    lines.push(`        muzzle_x = ${formatNumber(s.muzzleX)}, muzzle_y = ${formatNumber(s.muzzleY)},`);
    if (s.muzzleLength !== 0) {
      lines.push(`        muzzle_length = ${formatNumber(s.muzzleLength)},`);
    }
    lines.push(`        aim_mode = ${luaQuote(s.aimMode)},`);
    lines.push(`        aim_turn = ${formatNumber(s.aimTurn)},`);
    if (s.aimMode === 'fixed') {
      lines.push(`        fixed_angle_deg = ${formatNumber(s.fixedAngleDeg)},`);
    }
    if (s.targetSeek) {
      lines.push('        target_seek = true,');
      lines.push(
        `        target_box = { rx = ${formatNumber(Math.max(1, s.targetBoxRx))}, up = ${formatNumber(Math.max(1, s.targetBoxUp))}, down = ${formatNumber(Math.max(1, s.targetBoxDown))} },`,
      );
    }
    lines.push(`        bullet_speed = ${formatNumber(Math.max(0.1, s.bulletSpeed))},`);
    lines.push(`        steer_frames = ${Math.max(0, Math.round(s.steerFrames))},`);
    lines.push(`        max_fuse_ms = ${Math.max(0, Math.round(s.maxFuseMs))},`);
    lines.push(`        exit_margin_frames = ${Math.max(0, Math.round(s.exitMarginFrames))},`);
    const strafeArt = airstrikeStrafeSheetPath(project);
    if (strafeArt) {
      lines.push(`        art_sheet = ${luaQuote(strafeArt)},`);
      lines.push(`        art_half = ${formatNumber(Math.max(1, s.artHalf))},`);
      lines.push(`        art_frames = ${Math.max(1, Math.round(s.artFrames))},`);
    }
    if (s.trailEnabled) {
      const { r, g, b } = hexToRgb(s.trailColor || '#ffaa44');
      lines.push('        trail = {');
      lines.push('          lib = trail,');
      lines.push(
        `          max = ${Math.max(2, Math.round(s.trailMax))}, every = ${Math.max(1, Math.round(s.trailEvery))},`,
      );
      lines.push(
        `          core_w = ${formatNumber(Math.max(0, s.trailCoreWidth))}, glow_w = ${formatNumber(Math.max(0, s.trailGlowWidth))},`,
      );
      lines.push(`          r = ${r}, g = ${g}, b = ${b},`);
      lines.push('        },');
    }
    const casingArt = airstrikeCasingSheetPath(project);
    if (casingArt) {
      lines.push('        casing = {');
      lines.push(`          sheet = ${luaQuote(casingArt)},`);
      lines.push(
        `          frames = ${Math.max(1, Math.round(s.casingFrames))}, half = ${formatNumber(Math.max(1, s.casingHalf))},`,
      );
      lines.push(`          life = ${Math.max(1, Math.round(s.casingLife))},`);
      lines.push(
        `          speed_min = ${Math.round(Math.max(0, s.casingSpeedMin))}, speed_max = ${Math.round(Math.max(0, s.casingSpeedMax))},`,
      );
      lines.push(`          jitter_deg = ${formatNumber(Math.max(0, s.casingJitterDeg))},`);
      lines.push('        },');
    }
    lines.push('      },');
  }

  const p = air.payload;
  lines.push('      payload = {');
  lines.push(`        kind = ${luaQuote(p.kind)},`);
  if (p.kind === 'missile') {
    lines.push('        weapon = ctx.id,');
    lines.push(`        gravity_pct = ${Number(project.body.gravity_pct ?? 100)},`);
  }
  lines.push(`        inherit_vx = ${formatNumber(p.inheritVx)},`);
  lines.push(`        vx = ${formatNumber(p.vx)}, vy = ${formatNumber(p.vy)},`);
  if (p.spreadVx > 0) lines.push(`        spread_vx = ${formatNumber(p.spreadVx)},`);
  if (p.spreadVy > 0) lines.push(`        spread_vy = ${formatNumber(p.spreadVy)},`);
  if (p.kind === 'mine') {
    lines.push(
      `        mine = { fuse = ${Math.max(0, Math.round(p.mine.fuse))}, arm = ${Math.max(0, Math.round(p.mine.arm))}, damage = ${Math.max(0, Math.round(p.mine.damage))}, radius = ${Math.max(1, Math.round(p.mine.radius))}, dud_proof = ${p.mine.dudProof ? 'true' : 'false'} },`,
    );
  } else if (p.kind === 'crate') {
    const crateFields = [
      `kind = ${luaQuote(p.crate.kind)}`,
      `health = ${Math.max(1, Math.round(p.crate.health))}`,
      `drop = ${luaQuote(p.crate.drop)}`,
    ];
    if (p.crate.kind !== 'health' && p.crate.contents.trim()) {
      crateFields.push(`contents = ${luaQuote(p.crate.contents.trim())}`);
      crateFields.push(`amount = ${Math.max(1, Math.round(p.crate.amount))}`);
    }
    lines.push(`        crate = { ${crateFields.join(', ')} },`);
  } else if (p.kind === 'fire') {
    lines.push(
      `        fire = { count = ${Math.max(1, Math.round(p.fire.count))}, duration = ${Math.max(1, Math.round(p.fire.duration))}, up_power = ${Math.max(0, Math.round(p.fire.upPower))}, damage = ${Math.max(0, Math.round(p.fire.damage))} },`,
    );
  } else if (p.kind === 'bullet') {
    const bulletFields = [`weapon = ${luaQuote(p.bullet.weapon || 'stock.handgun')}`];
    if (p.bullet.damage !== null && p.bullet.damage !== undefined) {
      bulletFields.push(`damage = ${Math.max(0, Math.round(p.bullet.damage))}`);
    }
    if (p.bullet.pushPct !== null && p.bullet.pushPct !== undefined) {
      bulletFields.push(`push_pct = ${Math.max(0, Math.round(p.bullet.pushPct))}`);
    }
    lines.push(`        bullet = { ${bulletFields.join(', ')} },`);
  }
  lines.push('      },');
  const airMainHoming =
    p.kind === 'missile' &&
    project.action === 'homing' &&
    project.body.homing !== 'off';
  const airClusterAction =
    project.body.clustlet.bit_action ??
    (project.body.clustlet.homing !== 'off'
      ? 'homing'
      : project.body.clustlet.contact === 'bounce'
        ? 'bounce'
        : 'none');
  const airBitHoming =
    p.kind === 'missile' &&
    project.burst === 'clusters' &&
    airClusterAction === 'homing';
  if (airMainHoming || airBitHoming) {
    // `wa.weapons.launch` hardcodes native homing's target to the drop point in
    // the sky; steer in Lua toward the saved click coordinates (tx, ty) instead.
    lines.push('      homing = {');
    if (airMainHoming) {
      const mKind = project.body.homing !== 'off' ? project.body.homing : 'lock';
      lines.push(
        `        main = { kind = ${luaQuote(mKind)}, arm = ${Math.max(0, Math.round(project.body.homing_arm_ms ?? 1000))}, time = ${Math.max(0, Math.round(project.body.homing_time_ms ?? 8000))}, speed = 13, turn = 0.5 },`,
      );
    }
    if (airBitHoming) {
      const c = project.body.clustlet;
      const bKind = c.homing !== 'off' ? c.homing : 'lock';
      lines.push(
        `        bit = { kind = ${luaQuote(bKind)}, arm = ${Math.max(0, Math.round(c.homing_arm_ms ?? 1000))}, time = ${Math.max(0, Math.round(c.homing_time_ms ?? 8000))}, speed = 13, turn = 0.5 },`,
      );
    }
    lines.push('      },');
  }
  if (opts.emitterUsesPlane || opts.usesPlaneCrashFx || opts.usesPlaneCrashTaze) {
    lines.push('      effects = {');
    if (opts.emitterUsesPlane) {
      lines.push('        on_start = function(s)');
      lines.push('          emitter_start_plane(s)');
      lines.push('        end,');
    }
    if (opts.usesPlaneCrashFx || opts.usesPlaneCrashTaze) {
      lines.push('        on_plane_boom = function(s)');
      if (opts.usesPlaneCrashTaze) {
        lines.push('          zap.set_message_electric(20, 0, -4, true, 2)');
        if (opts.usesTazeMine) {
          const mineR2 = Math.pow(Math.max(20, Math.round(air.plane.boomRadius || 60)), 2);
          lines.push(
            `          if wa.mines and wa.mines.all then local r2 = ${mineR2}; for _, m in ipairs(wa.mines.all()) do if (m.x - s.x)^2 + (m.y - s.y)^2 <= r2 then taze_mine.taze(m, { owner = s.owner }) end end end`,
          );
        }
      }
      if (opts.usesPlaneCrashFx) {
        const rgb = hexToRgb(air.plane.boomFxBurst?.color || '#ff7a2f');
        const radius = Math.max(8, Math.round(air.plane.boomFxBurst?.radius ?? 64));
        const smoke = air.plane.boomFxBurst?.smoke !== false;
        lines.push('          fx.burst({');
        lines.push('            x = s.x, y = s.y, owner = s.owner,');
        lines.push(`            radius = ${radius},`);
        lines.push(`            r = ${rgb.r}, g = ${rgb.g}, b = ${rgb.b},`);
        if (smoke) {
          lines.push(`            smoke = { count = 7, kinds = 2, r = ${rgb.r}, g = ${rgb.g}, b = ${rgb.b} },`);
        } else {
          lines.push('            smoke = false,');
        }
        if (air.plane.boomFxBurst?.waExplosion) {
          lines.push('            wa_explosion = true,');
        }
        lines.push('          })');
      }
      lines.push('        end,');
    }
    lines.push('      },');
  }
  lines.push('    })');
}
