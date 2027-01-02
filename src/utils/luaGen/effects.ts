import {
  BurstGlowConfig,
  BurstShape,
  ContactAuraConfig,
  EmitterConfig,
  ExplosionEffectConfig,
  FlightRoleArt,
  FlightSpriteSwapConfig,
  FlightSwapRole,
  FlightTrailConfig,
  FlightTrailRoleKey,
  WeaponProject,
} from '../../types/weapon';
import { resolveStockSprite } from '../../data/stockSprites';
import { DEFAULT_CONTACT_AURA } from '../../data/contactAura';
import { applyCollisionBounceHits, applyCollisionEndsOnContact } from '../../data/collisionEffects';
import { clampPoisonPower } from '../../data/poison';
import { BEAM_ART_STYLE_PATHS } from '../../data/beam';
import { mergeFlightTrailConfig } from '../../data/flightTrail';
import {
  luaQuote,
  luaMaskTable,
  formatNumber,
  radians,
  luaDepthExpr,
  hexToRgb,
} from './helpers';
import { flightSwapSheetPath, roamWalkPoseId, flightTrailSheetPath } from './paths';

/**
 * One `dig.*` sprite row.
 *
 * The builder owns the dig art once its probes say the round is in the land, so
 * the record's indexes are zeroed: any id left there (WA's mole 158-161, PX's
 * wsvr/wsvru/wsvrd/wsvb 245-248) would be drawn under our sheet.
 *
 * A `native` dig role hands the art back to WA, and then a zero is not an
 * answer -- it would erase the donor's own mole frames. Native only writes an
 * id the author actually set.
 */
export function digSpriteRow(
  value: number | undefined,
  zeroed: boolean,
  native: boolean
): number | undefined {
  if (zeroed) return 0;
  if (native) return value !== undefined && value > 0 ? value : undefined;
  return value;
}

export interface EmitterEmitOptions {
  /** Where the emitter sits: the fired round, the worm's muzzle, or the airstrike plane. */
  anchor: 'round' | 'muzzle' | 'plane';
  /** Muzzle aiming emitter is active (`anchor === 'muzzle' && !projectileExclusive`). */
  usesAim: boolean;
  /** Projectile emitter is active (`roundOk && (anchor === 'round' || carry || projectileExclusive)`). */
  usesRound: boolean;
  /** Strike plane emitter is active (`anchor === 'plane' && planeOk`). */
  usesPlane: boolean;
  /** Muzzle only: hand the emitter to the round the trigger creates. */
  carries: boolean;
  /** Disable the emitter while aiming so it only appears on fired projectiles. */
  projectileExclusive: boolean;
  /** The family has a missile to follow. */
  roundOk: boolean;
  /** Muzzle only: keep the emitter visible on firing/fired worm states too. */
  keepWhileFiring: boolean;
  /** Lua airstrike takeover with a missile payload (`wf-lib/wfws_airstrike`). */
  airstrikeMissile?: boolean;
  /** Placed mine (`drop` without fuse): anchor via `on_place` + `fx.tracker` instead of `missile_frame`. */
  isMine?: boolean;
  /** Skip 1-frame cluster carrier missiles launched by Impact bounce clusters. */
  usesImpactCarriers?: boolean;
}

/**
 * PX's effect manager as a live emitter (`fx.emitter`, `effects.sdk`). The
 * library already exists and PX's ports call it by hand, so this only writes
 * the table: the preset, which of sparks / glow / reach / ribbon / ring are on,
 * and the two closers that make it live.
 *
 * The point is `emitter_for`'s `(x, y, owner, follow)`. Everything is
 * turn-based (`AGENTS.md` §0): `wa.on.worm_message` filtered to
 * `wa.msg.FRAME_FINISH` (scanning `wa.worms.all()` for the turn worm, since
 * `body_move` only fires when a body moves and `worm_message` callbacks do not
 * reliably receive a worm table) keeps one aim emitter at the muzzle while the
 * turn's worm aims with the weapon (and through firing frames when
 * `keepWhileFiring` is on) unless `projectileExclusive` is checked, and
 * `wa.on.missile_frame` spawns an independent emitter per fired round
 * (`EMITTER_ROUNDS[m.id]`). Both are simulation callbacks, so a replay draws
 * the same emitters on the same frames. The claim writes no `on_fire`: that key
 * replaces WA's shot, so a hand-off from it fired nothing at all.
 */
export function emitEmitterBlock(
  lines: string[],
  em: EmitterConfig,
  o: EmitterEmitOptions,
): void {
  const { r, g, b } = hexToRgb(em.color);
  const ringRgb = hexToRgb(em.ring.color);
  const trailRgb = hexToRgb(em.trail.color);
  const offsetXNum = Number(em.offsetX) || 0;
  const offsetX = formatNumber(em.offsetX);
  const offsetY = formatNumber(em.offsetY);
  const sideOffset = Number(em.offsetY) || 0;
  const posXNum = Number(em.posX) || 0;
  const posYNum = Number(em.posY) || 0;
  const signedTerm = (value: number): string =>
    value === 0 ? '' : value > 0 ? ` + ${formatNumber(value)}` : ` - ${formatNumber(-value)}`;
  const muzzlePosXTerm =
    posXNum === 0
      ? ''
      : posXNum > 0
        ? ` + w.facing * ${formatNumber(posXNum)}`
        : ` - w.facing * ${formatNumber(-posXNum)}`;
  const roundPosXTerm = signedTerm(posXNum);
  const posYTerm = signedTerm(posYNum);
  const followFireAngle = em.followFireAngle !== false;
  const hasRing = !!em.ring?.enabled;
  const ringAngleNum = Number(em.ring?.angle) || 0;
  const ringSpeedNum = Number(em.ring?.speed) || 0;
  const ringAngleTerm =
    ringAngleNum === 0
      ? ''
      : ringAngleNum > 0
        ? ` + ${radians(ringAngleNum)}`
        : ` - ${radians(-ringAngleNum)}`;
  const usesFireAngle =
    followFireAngle && hasRing && (o.usesAim || (o.usesRound && !em.ring.track));
  const usesSpinAccum =
    followFireAngle && hasRing && o.usesAim && ringSpeedNum !== 0 && !em.ring.track;
  // PX's reach speed is progress per frame (0.08 = 8%), so the panel's whole
  // percent is divided once here. The library reads a `{ lo, hi }` pair, and one
  // number is a fixed speed.
  const reachSpeed = formatNumber(Math.max(0.001, Math.min(1, em.reachSpeed / 100)));
  const reachBulge = formatNumber(em.reachBulge);
  lines.push("    -- PX's effect manager, live (`fx.emitter`): an emitter actor that draws");
  lines.push('    -- sparks, a glow, short reach bolts, a ring and a ribbon at one point.');
  lines.push('    -- The muzzle holds one aim emitter while the weapon is selected, and each');
  lines.push('    -- fired round carries its own emitter keyed by `m.id`.');
  if (o.usesAim) {
    lines.push('    local EMITTER');
    lines.push('    local EMITTER_FRAME');
    if (usesSpinAccum) lines.push('    local EMITTER_SPIN = 0');
    if (o.carries) lines.push('    local EMITTER_OWNER');
  }
  if (o.usesRound && !o.isMine) {
    lines.push('    local EMITTER_ROUNDS = {}');
  }
  lines.push('    local function emitter_for(x, y, owner, follow)');
  lines.push('      return {');
  lines.push('        x = x, y = y, owner = owner, follow = follow,');
  lines.push(`        anchor = ${luaQuote(o.anchor)},`);
  lines.push(`        carry = ${o.carries ? 'true' : 'false'},`);
  if (o.usesPlane && em.planeAlsoRound) lines.push('        plane_also_round = true,');
  if (o.projectileExclusive) lines.push('        projectile_exclusive = true,');
  if (!followFireAngle) lines.push('        follow_fire_angle = false,');
  lines.push(`        preset = ${luaQuote(em.preset)},`);
  if (em.style && em.style !== 'classic') {
    lines.push(`        style = ${luaQuote(em.style)},`);
  }
  lines.push(`        spark = ${em.spark ? 'true' : 'false'},`);
  if (em.glow && em.glowShape && em.glowShape !== 'orb') {
    const spinPart =
      em.glowShape === 'spin_star'
        ? `, spin = ${formatNumber(em.glowSpin ?? 0.14)}`
        : '';
    lines.push(`        glow = { shape = ${luaQuote(em.glowShape)}${spinPart} },`);
  } else {
    lines.push(`        glow = ${em.glow ? 'true' : 'false'},`);
  }
  lines.push(`        color = { r = ${r}, g = ${g}, b = ${b} },`);
  if (em.reach) {
    lines.push('        reach = {');
    lines.push(`          count = ${Math.max(0, Math.round(em.reachCount))},`);
    lines.push(`          direction = ${formatNumber(em.reachDirection ?? 0)},`);
    lines.push(`          spread = ${formatNumber(Math.max(0, Math.min(360, em.reachSpread ?? 360)))},`);
    lines.push(`          distance = ${formatNumber(Math.max(0, em.reachDistance))},`);
    lines.push(`          speed = { ${reachSpeed}, ${reachSpeed} },`);
    lines.push(`          bulge = { ${reachBulge}, ${reachBulge} },`);
    lines.push(`          curve = ${luaQuote(em.reachCurve)},`);
    lines.push(`          noise = ${formatNumber(Math.max(0, em.reachNoise))},`);
    lines.push(`          segments = ${Math.max(1, Math.round(em.reachSegments))},`);
    lines.push(`          core_w = ${formatNumber(Math.max(0, em.reachCoreWidth))},`);
    lines.push(`          glow_w = ${formatNumber(Math.max(0, em.reachGlowWidth))},`);
    lines.push(`          r = ${r}, g = ${g}, b = ${b},`);
    lines.push('        },');
  } else {
    lines.push('        reach = false,');
  }
  if (em.trail.enabled) {
    lines.push('        trail = {');
    lines.push(`          max = ${Math.max(2, Math.round(em.trail.max))},`);
    lines.push(`          every = ${Math.max(1, Math.round(em.trail.every))},`);
    lines.push(`          noise = ${formatNumber(Math.max(0, em.trail.noise))},`);
    lines.push(`          core_w = ${formatNumber(Math.max(0, em.trail.coreWidth))},`);
    lines.push(`          glow_w = ${formatNumber(Math.max(0, em.trail.glowWidth))},`);
    if (em.trail.mode && em.trail.mode !== 'electric') {
      lines.push(`          mode = ${luaQuote(em.trail.mode)},`);
    }
    if (em.trail.rainbow) lines.push('          rainbow = true,');
    lines.push(`          r = ${trailRgb.r}, g = ${trailRgb.g}, b = ${trailRgb.b},`);
    lines.push('        },');
  } else {
    lines.push('        trail = false,');
  }
  if (em.ring.enabled) {
    lines.push('        ring = {');
    lines.push(`          radius = ${formatNumber(Math.max(1, em.ring.radius))},`);
    lines.push(`          segments = ${Math.max(8, Math.round(em.ring.segments))},`);
    lines.push(`          noise = ${formatNumber(Math.max(0, em.ring.noise))},`);
    lines.push(`          speed = ${radians(em.ring.speed)},`);
    lines.push(`          angle = ${radians(em.ring.angle)},`);
    lines.push(
      `          ellipse = { ${formatNumber(em.ring.ellipseX)}, ${formatNumber(
        em.ring.ellipseY,
      )} },`,
    );
    // 0 asks the library to derive the widths from the radius, which is PX's
    // own `sizeValue` rule.
    if (em.ring.coreWidth > 0) {
      lines.push(`          core_w = ${formatNumber(em.ring.coreWidth)},`);
    }
    if (em.ring.glowWidth > 0) {
      lines.push(`          glow_w = ${formatNumber(em.ring.glowWidth)},`);
    }
    if (em.ring.thin) lines.push('          thin = true,');
    if (em.ring.shape && em.ring.shape !== 'ring') {
      lines.push(`          shape = ${luaQuote(em.ring.shape)},`);
      if (em.ring.starPoints && em.ring.starPoints !== 5) {
        lines.push(`          star_points = ${Math.max(3, Math.min(12, Math.round(em.ring.starPoints)))},`);
      }
    }
    // The bend follows the round instead of a fixed angle. `angle` stays as the
    // offset the library adds to the heading.
    if (em.ring.track) lines.push('          track = true,');
    if (em.ring.rainbow) lines.push('          rainbow = true,');
    lines.push(`          r = ${ringRgb.r}, g = ${ringRgb.g}, b = ${ringRgb.b},`);
    lines.push('        },');
  }
  if (em.rainbow) lines.push('        rainbow = true,');
  lines.push('      }');
  lines.push('    end');
  if (usesFireAngle) {
    lines.push("    -- Owner's fire angle in world/ring radians (`atan2(dy, dx)`).");
    lines.push('    local function emitter_fire_angle(w)');
    lines.push('      local fa = (w.aim or 0.5) * math.pi');
    lines.push('      return wa.math.atan(wa.math.cos(fa), w.facing * wa.math.sin(fa))');
    lines.push('    end');
  }
  if (o.usesRound && !o.isMine) {
    lines.push('    local function emitter_worm()');
    lines.push('      local first');
    lines.push('      for _, w in ipairs(wa.worms.all()) do');
    lines.push('        if w.turn then return w end');
    lines.push('        if not first and w.hp > 0 then first = w end');
    lines.push('      end');
    lines.push('      return first');
    lines.push('    end');
    lines.push('    local function emitter_start(x, y, owner, follow)');
    if (followFireAngle && hasRing && !em.ring.track) {
      lines.push('      local spec = emitter_for(x, y, owner, follow)');
      lines.push('      if spec.ring and owner then');
      lines.push('        spec.ring.angle = emitter_fire_angle(owner) + (spec.ring.angle or 0)');
      lines.push('      end');
      lines.push('      return fx.emitter(spec)');
    } else {
      lines.push('      return fx.emitter(emitter_for(x, y, owner, follow))');
    }
    lines.push('    end');
  }
  const radialDeg = Number(em.radialAngle) || 0;
  const hasRadial = offsetXNum !== 0 || sideOffset !== 0 || radialDeg !== 0;
  const aimAngleExpr =
    radialDeg === 0
      ? '(w.aim or 0.5) * math.pi'
      : radialDeg > 0
        ? `(w.aim or 0.5) * math.pi + ${radians(radialDeg)}`
        : `(w.aim or 0.5) * math.pi - ${radians(-radialDeg)}`;
  if (o.usesAim) {
    lines.push("    -- The muzzle: a radial point from the worm along its fire angle (PX's");
    lines.push("    -- `curDist`), optionally tilted by `radialAngle`, shifted across the");
    lines.push('    -- radial arm, and nudged by pure positional `(posX, posY)` offsets.');
    lines.push('    local function emitter_muzzle(w)');
    if (!hasRadial) {
      lines.push(`      return w.x${muzzlePosXTerm},`);
      lines.push(`        w.y${posYTerm}`);
    } else {
      lines.push(`      local a = ${aimAngleExpr}`);
      if (sideOffset !== 0) {
        lines.push('      local s, c = wa.math.sin(a), wa.math.cos(a)');
        lines.push('      local dx, dy = w.facing * s, c');
        lines.push(`      return w.x + dx * ${offsetX} + w.facing * c * ${offsetY}${muzzlePosXTerm},`);
        lines.push(`        w.y + dy * ${offsetX} - s * ${offsetY}${posYTerm}`);
      } else {
        lines.push('      local dx, dy = w.facing * wa.math.sin(a), wa.math.cos(a)');
        lines.push(`      return w.x + dx * ${offsetX}${muzzlePosXTerm},`);
        lines.push(`        w.y + dy * ${offsetX}${posYTerm}`);
      }
    }
    lines.push('    end');
  }
  if (o.usesRound && !o.isMine) {
    lines.push('    -- Track every live missile of this weapon by `m.id`: `wa.on.missile_frame`');
    lines.push('    -- is the only place `m.id`, `m.weapon` and the velocity are readable, and');
    lines.push('    -- `m.id` counts up per match without reuse. Each round gets its own');
    lines.push('    -- follower closure and drops itself once frames stop arriving.');
    lines.push('    local function emitter_round(id)');
    lines.push('      return function()');
    lines.push('        local p = EMITTER_ROUNDS[id]');
    lines.push('        if not p or wa.world.frame() - p.seen > 3 then');
    lines.push('          EMITTER_ROUNDS[id] = nil');
    lines.push('          return nil');
    lines.push('        end');
    lines.push(`        return p.x${roundPosXTerm}, p.y${posYTerm}, p.vx, p.vy`);
    lines.push('      end');
    lines.push('    end');
    lines.push('    wa.on.missile_frame(function(m)');
    lines.push('      if m.weapon ~= ctx.id then return end');
    if (o.usesImpactCarriers) {
      lines.push('      if impact_carriers[m.id] then return end');
    }
    lines.push('      local p = EMITTER_ROUNDS[m.id]');
    lines.push('      if p and p.emitter and p.emitter.dead then');
    lines.push('        EMITTER_ROUNDS[m.id] = nil');
    lines.push('        p = nil');
    lines.push('      end');
    lines.push('      if p == nil then');
    if (o.airstrikeMissile) {
      lines.push('        -- Airstrike takeover drops bombs after the click when `w.weapon` may');
      lines.push('        -- already be cleared; `air.is_main` latches every dropped payload round');
      lines.push('        -- without spawning emitters on late cluster bits.');
      lines.push('        if not air.is_main(m.id) then return end');
      lines.push('        local w = emitter_worm()');
      lines.push('        if not w then return end');
    } else {
      lines.push('        -- Only a shot from the worm holding this weapon starts a round;');
      lines.push('        -- a cluster bit still alive after the turn isn\'t the round.');
      lines.push('        local w = emitter_worm()');
      lines.push('        if not (w and w.weapon == ctx.id) then return end');
    }
    lines.push('        p = { x = m.x, y = m.y, vx = m.vx, vy = m.vy,');
    lines.push('          seen = wa.world.frame() }');
    lines.push('        EMITTER_ROUNDS[m.id] = p');
    const ownerExpr = o.carries ? 'EMITTER_OWNER or w' : 'w';
    lines.push(`        local e = emitter_start(m.x${roundPosXTerm}, m.y${posYTerm}, ${ownerExpr},`);
    lines.push('          emitter_round(m.id))');
    lines.push('        if e then');
    lines.push('          p.emitter = e');
    lines.push('        else');
    lines.push('          EMITTER_ROUNDS[m.id] = nil');
    lines.push('        end');
    lines.push('        return');
    lines.push('      end');
    lines.push('      p.x, p.y, p.vx, p.vy = m.x, m.y, m.vx, m.vy');
    lines.push('      p.seen = wa.world.frame()');
    lines.push('    end)');
  }
  if (o.usesAim) {
    // `FRAME_FINISH` runs every 50 Hz tick even while the worm stands still to
    // aim (`body_move` only fires when WA steps a moving body, which made the
    // emitter wait for Space recoil or walking). Scan `wa.worms.all()` rather
    // than trusting the callback arg, matching the fuse sampler and melee hook.
    lines.push('    wa.on.worm_message(function()');
    lines.push('      local now = wa.world.frame() or 0');
    lines.push('      if now == EMITTER_FRAME then return end');
    lines.push('      EMITTER_FRAME = now');
    lines.push('      if EMITTER and EMITTER.dead then EMITTER = nil end');
    lines.push('      local w');
    lines.push('      for _, c in ipairs(wa.worms.all()) do');
    lines.push('        if c.turn and (c.hp == nil or c.hp > 0) then w = c; break end');
    lines.push('      end');
    const heldExpr = o.keepWhileFiring
      ? 'w.aiming or w.state == "firing" or w.state == "fired"'
      : 'w.aiming';
    lines.push(`      local held = w and w.weapon == ctx.id and (${heldExpr})`);
    lines.push('      if not held then');
    lines.push('        if EMITTER then EMITTER:remove(); EMITTER = nil end');
    lines.push('        return');
    lines.push('      end');
    lines.push('      local x, y = emitter_muzzle(w)');
    if (o.carries) lines.push('      EMITTER_OWNER = w');
    lines.push('      if EMITTER then');
    lines.push('        EMITTER:move_to(x, y)');
    if (usesSpinAccum) lines.push(`        EMITTER_SPIN = EMITTER_SPIN + ${radians(ringSpeedNum)}`);
    lines.push('      else');
    lines.push('        EMITTER = fx.emitter(emitter_for(x, y, w))');
    if (usesSpinAccum) lines.push('        EMITTER_SPIN = 0');
    lines.push('      end');
    if (followFireAngle && hasRing) {
      lines.push('      if EMITTER and EMITTER.ring then');
      lines.push(
        `        EMITTER.ring.angle = emitter_fire_angle(w)${ringAngleTerm}${usesSpinAccum ? ' + EMITTER_SPIN' : ''}`,
      );
      lines.push('      end');
    }
    lines.push('    end, { msgs = { wa.msg.FRAME_FINISH } })');
  }
  if (o.usesPlane) {
    const planePosXTerm =
      posXNum === 0
        ? ''
        : posXNum > 0
          ? ` + s.dir * ${formatNumber(posXNum)}`
          : ` - s.dir * ${formatNumber(-posXNum)}`;
    lines.push('    -- Strike-plane follower: rides the flying aircraft hull with facing-mirrored');
    lines.push('    -- Cartesian offsets and ends automatically when the plane finishes or crashes.');
    lines.push('    local function emitter_plane(s)');
    lines.push('      return function()');
    lines.push('        if s.done or (s.hull and not s.hull.alive) then return nil end');
    lines.push(`        return s.x${planePosXTerm}, s.y${posYTerm}, (s.vx or 0) * (s.dir or 1), s.vy or 0`);
    lines.push('      end');
    lines.push('    end');
    lines.push('    local function emitter_start_plane(s)');
    lines.push('      if not s or not s.hull then return nil end');
    lines.push(`      return fx.emitter(emitter_for(s.x${planePosXTerm}, s.y${posYTerm}, s.owner, emitter_plane(s)))`);
    lines.push('    end');
  }
  lines.push('');
}

export function burstGlowExpr(
  glow: BurstGlowConfig | undefined,
  shape: BurstShape | undefined,
): string | null {
  if (!glow) return null;
  if (glow.shape === 'none') {
    return shape === 'star' || shape === 'spin_star' ? 'false' : null;
  }
  const parts: string[] = [`shape = ${luaQuote(glow.shape)}`];
  if (glow.scale !== undefined && Math.abs(glow.scale - 2.1) > 0.001) {
    parts.push(`scale = ${formatNumber(Math.max(0.2, glow.scale))}`);
  }
  if (glow.expand !== undefined && Math.abs(glow.expand - 1.0) > 0.001) {
    parts.push(`expand = ${formatNumber(Math.max(0, glow.expand))}`);
  }
  if (glow.shape === 'spin_star' && glow.spin !== undefined && Math.abs(glow.spin - 0.16) > 0.001) {
    parts.push(`spin = ${formatNumber(glow.spin)}`);
  }
  if (glow.inner === false) {
    parts.push('inner = false');
  }
  if (glow.color?.trim()) {
    const gc = hexToRgb(glow.color);
    parts.push(`r = ${gc.r}, g = ${gc.g}, b = ${gc.b}`);
  }
  return `{ ${parts.join(', ')} }`;
}

export function burstParamRows(
  e: {
    radius: number;
    color: string;
    thickness: number;
    core?: number;
    noise: number;
    duration: number;
    fade: number;
    grow: number;
    live: number;
    ellipseX: number;
    ellipseY: number;
    segments: number;
    smoke: boolean;
    waExplosion?: boolean;
    rainbow: boolean;
    style?: ExplosionEffectConfig['style'];
    shape?: ExplosionEffectConfig['shape'];
    starPoints?: number;
    spin?: number;
    centerGlow?: BurstGlowConfig;
    rebuffer?: boolean;
    rebufferAt?: number;
    rebufferMode?: ExplosionEffectConfig['rebufferMode'];
  },
  pad: string,
  defaultRebufferAt = 16,
): string[] {
  const { r, g, b } = hexToRgb(e.color);
  const fxField = (name: string, value: string) => `${pad}${name} = ${value},`;
  const rows = [
    fxField('radius', formatNumber(Math.max(1, e.radius))),
    `${pad}r = ${r}, g = ${g}, b = ${b},`,
    fxField('thickness', formatNumber(Math.max(0.5, e.thickness))),
    ...(e.core && e.core > 0
      ? [fxField('core', formatNumber(Math.max(2.5, e.core)))]
      : []),
    fxField('noise', formatNumber(Math.max(0, e.noise))),
    fxField('duration', String(Math.max(1, Math.round(e.duration)))),
    fxField('fade', formatNumber(e.fade)),
    fxField('grow', formatNumber(Math.max(0, e.grow))),
    fxField('live', String(Math.max(1, Math.round(e.live)))),
    fxField('ellipse', `{ ${formatNumber(e.ellipseX)}, ${formatNumber(e.ellipseY)} }`),
  ];
  if (Math.round(e.segments) > 0) {
    rows.push(fxField('segments', String(Math.round(e.segments))));
  }
  rows.push(
    e.smoke
      ? `${pad}smoke = { count = 7, kinds = 2, r = ${r}, g = ${g}, b = ${b} },`
      : `${pad}smoke = false,`,
  );
  if (e.waExplosion) rows.push(`${pad}wa_explosion = true,`);
  if (e.rainbow) rows.push(`${pad}rainbow = true,`);
  if (e.style && e.style !== 'classic') {
    rows.push(`${pad}style = ${luaQuote(e.style)},`);
  }
  if (e.shape && e.shape !== 'ring') {
    rows.push(`${pad}shape = ${luaQuote(e.shape)},`);
    if (e.shape !== 'none') {
      if (e.starPoints && e.starPoints !== 5) {
        rows.push(`${pad}points = ${Math.max(3, Math.min(12, Math.round(e.starPoints)))},`);
      }
      if (e.shape === 'spin_star' && e.spin !== undefined && e.spin !== 0.16) {
        rows.push(`${pad}spin = ${formatNumber(e.spin)},`);
      }
    }
  }
  const glowLua = burstGlowExpr(e.centerGlow, e.shape);
  if (glowLua) rows.push(`${pad}glow = ${glowLua},`);
  const rbMode = e.rebufferMode ?? (e.rebuffer ? 'px' : 'none');
  const rbAt = Math.max(2, Math.round(e.rebufferAt ?? defaultRebufferAt));
  const rbOn = e.rebuffer && rbMode !== 'none';
  rows.push(
    rbOn
      ? `${pad}rebuffer = { at = ${rbAt}${rbMode !== 'px' ? `, mode = ${luaQuote(rbMode)}` : ''}, noise = ${formatNumber(
          Math.max(1.8, e.noise * 1.6),
        )}, r = ${r}, g = ${g}, b = ${b}, fade = ${rbMode === 'px' ? '-0.85' : '0.65'} },`
      : `${pad}rebuffer = false,`,
  );
  return rows;
}

/**
 * Shared emitter for full `effects.sdk` bursts (`fx.burst{}` or `blast.explode{}`)
 * + optional `wa.fire.spawn{}`. Used by both native `on_explode` and beam `on_impact`.
 */
export function emitExplosionEffectLines(opts: {
  e: ExplosionEffectConfig;
  xExpr: string;
  yExpr: string;
  ownerExpr: string;
  indent: string;
  usesExplosionSound: boolean;
  usesElectric: boolean;
  usesTazeMine: boolean;
  isNativeOverlay: boolean;
  requireOwnerForFire?: boolean;
}): string[] {
  const {
    e,
    xExpr,
    yExpr,
    ownerExpr,
    indent,
    usesExplosionSound,
    usesElectric,
    usesTazeMine,
    isNativeOverlay,
    requireOwnerForFire,
  } = opts;
  const out: string[] = [];
  const explosionPoison = e.mode === 'blast' ? clampPoisonPower(e.poisonPower) : 0;
  const fxField = (pad: string, name: string, value: string) => `${pad}${name} = ${value},`;
  const burstRows = (pad: string) => burstParamRows(e, pad, 16);

  if (usesElectric) {
    if (e.mode === 'blast') {
      out.push(`${indent}zap.set_message_electric(20, 0, -4, true)`);
    } else if (isNativeOverlay) {
      // Pass nil for the owner filter: WA native missile explosions dispatch
      // `wa.on.hurt` with `hit.attacker == nil`, so filtering by `ev.worm`
      // silently drops the taze on main missiles while passing on mines.
      out.push(`${indent}zap.set_message_electric_missile(20, nil, 2)`);
    }
  }
  if (e.mode === 'blast') {
    const inner = `${indent}  `;
    const blastRows = [
      `${inner}x = ${xExpr}, y = ${yExpr}, owner = ${ownerExpr},`,
      fxField(inner, 'damage', formatNumber(Math.max(0, Math.round(e.damage)))),
      fxField(inner, 'push', formatNumber(Math.max(0, Math.round(e.push)))),
    ];
    const hole = Math.max(0, Math.round(e.hole));
    if (hole > 0) {
      blastRows.push(fxField(inner, 'hole', String(hole)));
    } else {
      blastRows.push(`${inner}destroy = false,`);
    }
    if (e.damageType === 'electric') {
      blastRows.push(`${inner}kind = "taze",`);
    }
    if (explosionPoison > 0) {
      blastRows.push(`${inner}poison = ${explosionPoison},`);
    }
    if (e.excludeOwner) {
      blastRows.push(`${inner}exclude_owner = true,`);
    }
    if (!usesExplosionSound) {
      if (e.sound === 'default') blastRows.push(`${inner}sound = true,`);
      else if (typeof e.sound === 'number') blastRows.push(`${inner}sound = ${e.sound},`);
    }
    if (usesElectric && usesTazeMine) {
      blastRows.push(`${inner}on_taze_mine = function(m, w) taze_mine.taze(m, { owner = w }) end,`);
    }
    out.push(`${indent}blast.explode{`);
    for (const row of blastRows) out.push(row);
    out.push(`${inner}effect = {`);
    for (const row of burstRows(`${inner}  `)) out.push(row);
    out.push(`${inner}},`);
    out.push(`${indent}}`);
  } else {
    if (usesElectric && usesTazeMine) {
      const mineR2 = Math.pow(Math.max(40, Math.round(e.radius * 2)), 2);
      out.push(
        `${indent}if wa.mines and wa.mines.all then local r2 = ${mineR2}; for _, m in ipairs(wa.mines.all()) do if (m.x - ${xExpr})^2 + (m.y - ${yExpr})^2 <= r2 then taze_mine.taze(m, { owner = ${ownerExpr} }) end end end`,
      );
    }
    out.push(`${indent}fx.burst{`);
    out.push(`${indent}  x = ${xExpr}, y = ${yExpr},`);
    for (const row of burstRows(`${indent}  `)) out.push(row);
    out.push(`${indent}}`);
  }
  if (e.fireSpawn?.enabled) {
    const fs = e.fireSpawn;
    const fireGuard = requireOwnerForFire
      ? `if ${ownerExpr} and wa.fire and wa.fire.spawn then`
      : 'if wa.fire and wa.fire.spawn then';
    out.push(
      `${indent}${fireGuard} wa.fire.spawn({ owner = ${ownerExpr}, x = ${xExpr}, y = ${yExpr}, vx = 0, vy = ${formatNumber(fs.vy)}, count = ${Math.max(1, Math.round(fs.count))}, duration = ${Math.max(200, Math.round(fs.durationMs))}, up_power = ${Math.max(1, Math.round(fs.upPower))}, damage = ${Math.max(0, Math.round(fs.damage))} }) end`,
    );
  }
  return out;
}

/**
 * Emits `clusters = { ... }` for `wa.weapons.launch` inside `impact_clusters`,
 * reproducing the project's Clusters record configuration with `count = IMPACT.cluster_count`.
 */
export function buildImpactClustersLines(opts: {
  project: WeaponProject;
  collisionCfg: NonNullable<WeaponProject['collisionEffect']>;
  effectiveBitAction: string;
  collisionOverridesBits: boolean;
  silencesBitBlast: boolean;
  builderOn: boolean;
  bitRoleActive: boolean;
  clusterBitTrailArt: string | null;
  clusterBitHomingTrailArt: string | null;
  roamWalkPose: number;
  indent: string;
}): string[] {
  const {
    project,
    collisionCfg,
    effectiveBitAction,
    collisionOverridesBits,
    silencesBitBlast,
    builderOn,
    bitRoleActive,
    clusterBitTrailArt,
    clusterBitHomingTrailArt,
    roamWalkPose,
    indent,
  } = opts;
  const c = project.body.clustlet;
  const i1 = `${indent}  `;
  const i2 = `${indent}    `;
  const i3 = `${indent}      `;
  const out: string[] = [];
  out.push(`${indent}clusters = {`);
  out.push(`${i1}count = IMPACT.cluster_count,`);
  out.push(`${i1}angle = ${c.angle ?? 0},`);
  out.push(`${i1}spread = ${c.spread ?? 60},`);
  out.push(`${i1}launch_power_pct = ${c.power ?? 20},`);
  out.push(`${i1}power_variation_pct = ${c.power_variation ?? 0},`);
  out.push(`${i1}bit = {`);

  const rawSprite = String(c.sprite ?? '');
  const numericSprite = Number(rawSprite);
  const resolvedBitSprite = resolveStockSprite(rawSprite);
  if (builderOn && bitRoleActive) {
    const unusable =
      !rawSprite ||
      rawSprite === '0' ||
      rawSprite.includes('/') ||
      (Number.isFinite(numericSprite) && numericSprite === 0) ||
      (roamWalkPose !== 0 && roamWalkPoseId(c.sprite) === roamWalkPose);
    if (unusable) {
      out.push(`${i2}sprite = ${luaQuote(roamWalkPose === 54 ? 'cluster' : 'clustlet')},`);
    } else if (typeof resolvedBitSprite === 'number') {
      out.push(`${i2}sprite = ${resolvedBitSprite},`);
    } else if (typeof resolvedBitSprite === 'string') {
      out.push(`${i2}sprite = ${luaQuote(resolvedBitSprite)},`);
    } else {
      out.push(`${i2}sprite = "clustlet",`);
    }
    out.push(`${i2}sprite_count = 1,`);
  } else {
    if (typeof resolvedBitSprite === 'number' && resolvedBitSprite > 0) {
      out.push(`${i2}sprite = ${resolvedBitSprite},`);
    } else if (typeof resolvedBitSprite === 'string') {
      out.push(`${i2}sprite = ${luaQuote(resolvedBitSprite)},`);
    } else {
      out.push(`${i2}sprite = "clustlet",`);
    }
    out.push(`${i2}sprite_count = ${Math.max(1, c.sprite_count ?? 1)},`);
  }
  out.push(`${i2}animation = ${c.animation ?? 0},`);

  const hideBitNativeTrail =
    builderOn &&
    !!project.bitFlight?.trail?.enabled &&
    (project.bitFlight.trail.hideNativeTrail ?? true);
  if (hideBitNativeTrail) {
    out.push(`${i2}trail = { sprite = 0, power = 0, speed = 0 },`);
  } else if (clusterBitTrailArt) {
    out.push(`${i2}trail = { sprite = ${luaQuote(clusterBitTrailArt)}, power = ${c.trail_power ?? 0}, speed = ${c.trail_speed ?? 0}, bubbles_per_second = ${c.trail_bubbles ?? 0} },`);
  } else if (!c.trail || c.trail === 'none' || c.trail === '0') {
    out.push(`${i2}trail = { sprite = 0 },`);
  } else {
    const bitTrailSprite = resolveStockSprite(c.trail);
    if (typeof bitTrailSprite === 'number') {
      out.push(`${i2}trail = { sprite = ${bitTrailSprite}, power = ${c.trail_power ?? 0}, speed = ${c.trail_speed ?? 0}, bubbles_per_second = ${c.trail_bubbles ?? 0} },`);
    } else if (typeof bitTrailSprite === 'string') {
      out.push(`${i2}trail = { sprite = ${luaQuote(bitTrailSprite)}, power = ${c.trail_power ?? 0}, speed = ${c.trail_speed ?? 0}, bubbles_per_second = ${c.trail_bubbles ?? 0} },`);
    } else {
      out.push(`${i2}trail = { sprite = 0 },`);
    }
  }

  out.push(
    `${i2}explosion = { power = ${silencesBitBlast ? 0 : (c.damage ?? 15)}, push_pct = ${silencesBitBlast ? 0 : (c.explosion_push_pct ?? 100)}, bias = ${c.explosion_bias ?? 0}, variation = ${c.explosion_variation ?? 0} },`,
  );
  out.push(`${i2}speed_pct = ${c.speed_pct ?? 100},`);
  out.push(`${i2}gravity_pct = ${c.gravity_pct ?? 40},`);
  out.push(`${i2}wind_pct = ${c.wind_pct ?? 100},`);
  out.push(`${i2}countdown = ${c.countdown_ms ?? 0},`);
  out.push(`${i2}fuse = ${c.fuse ?? 2500},`);
  out.push(`${i2}explode_on_space = ${c.explode_on_space ? 'true' : 'false'},`);

  const effectiveEnds = collisionOverridesBits
    ? applyCollisionEndsOnContact(c.ends_on_contact, collisionCfg.triggers)
    : c.ends_on_contact;
  const endsStr = luaMaskTable(effectiveEnds as Record<string, unknown>);
  if (endsStr !== null) {
    out.push(`${i2}ends_on_contact = ${endsStr},`);
  }

  out.push(`${i2}action = ${luaQuote(effectiveBitAction)},`);
  if (effectiveBitAction === 'bounce') {
    const maxBounces = collisionOverridesBits ? collisionCfg.limit : (c.bounces ?? 0);
    const contactSides = collisionOverridesBits ? 31 : (c.bounce_contact_sides ?? 0);
    const hitsMask = collisionOverridesBits
      ? applyCollisionBounceHits(c.bounce_hits, collisionCfg.triggers)
      : c.bounce_hits;
    const hitsStr = luaMaskTable(hitsMask as Record<string, unknown>);
    out.push(`${i2}bounce = {`);
    out.push(`${i3}bounciness = ${c.bounciness ?? 0},`);
    out.push(`${i3}terrain_keep_speed_pct = ${c.bounce_terrain_keep_speed_pct ?? 75},`);
    out.push(`${i3}sound = ${c.bounce_sound ?? 0},`);
    out.push(`${i3}contact_sides = ${contactSides},`);
    out.push(`${i3}extra_reverse_chance_pct = ${c.bounce_extra_reverse_chance_pct ?? 0},`);
    out.push(`${i3}max_bounces = ${maxBounces},`);
    out.push(
      `${i3}explosion = { power = ${c.bounce_explode ? (c.bounce_power ?? 0) : 0}, bias = ${c.bounce_explosion_bias ?? 0}, push_pct = ${c.bounce_explosion_push_pct ?? 100}, variation = ${c.bounce_explosion_variation ?? 0} },`,
    );
    if (hitsStr !== null) out.push(`${i3}hits = ${hitsStr},`);
    out.push(`${i2}},`);
  } else if (effectiveBitAction === 'homing') {
    const hKind = c.homing !== 'off' ? c.homing : 'lock';
    const hideBitHomingNativeTrail =
      builderOn &&
      bitRoleActive &&
      !!project.behaviorArt?.homing_bit?.trail?.enabled &&
      (project.behaviorArt.homing_bit.trail.hideNativeTrail ?? true);
    out.push(`${i2}homing = {`);
    out.push(`${i3}kind = ${luaQuote(hKind)},`);
    out.push(`${i3}arm = ${c.homing_arm_ms ?? 1000},`);
    out.push(`${i3}time = ${c.homing_time_ms ?? 8000},`);
    out.push(`${i3}sprite = ${c.homing_sprite ?? 0},`);
    out.push(`${i3}animation = ${c.homing_animation ?? 0},`);
    if (clusterBitHomingTrailArt && !hideBitHomingNativeTrail) {
      out.push(
        `${i3}trail = { sprite = ${luaQuote(clusterBitHomingTrailArt)}, power = ${c.homing_trail_power ?? 0}, speed = ${c.homing_trail_speed ?? 0}, bubbles_per_second = ${c.homing_trail_bubbles ?? 0} },`,
      );
    }
    out.push(`${i2}},`);
  }
  out.push(`${i1}},`);
  out.push(`${indent}},`);
  return out;
}

export function emitContactAuraLines(
  lines: string[],
  opts: {
    contactAuraCfg: ContactAuraConfig;
    usesCustomAuraAttach: boolean;
    builderIdentity: boolean;
    usesElectricAura: boolean;
  },
): void {
  const { contactAuraCfg, usesCustomAuraAttach, builderIdentity, usesElectricAura } = opts;
  lines.push('    -- Contact aura (`wf-lib/wfws_scripts`): damages and shoves nearby targets.');
  lines.push(usesCustomAuraAttach ? '    AURA = scripts.contact_aura{' : '    scripts.contact_aura{');
  lines.push('      weapon = ctx.id,');
  if (usesCustomAuraAttach) {
    lines.push('      mine_only = true,');
  } else {
    lines.push(`      target = ${luaQuote(contactAuraCfg.target)},`);
  }
  lines.push(`      radius = ${formatNumber(contactAuraCfg.radius)},`);
  lines.push(`      damage = ${Math.round(contactAuraCfg.damage)},`);
  lines.push(`      push = ${formatNumber(contactAuraCfg.push)},`);
  if (contactAuraCfg.lift !== DEFAULT_CONTACT_AURA.lift) {
    lines.push(`      lift = ${formatNumber(contactAuraCfg.lift)},`);
  }
  if (contactAuraCfg.interval !== DEFAULT_CONTACT_AURA.interval) {
    lines.push(`      interval = ${Math.round(contactAuraCfg.interval)},`);
  }
  if (contactAuraCfg.hitCooldown !== DEFAULT_CONTACT_AURA.hitCooldown) {
    lines.push(`      hit_cooldown = ${Math.round(contactAuraCfg.hitCooldown)},`);
  }
  if (contactAuraCfg.kind !== DEFAULT_CONTACT_AURA.kind) {
    lines.push(`      kind = ${luaQuote(contactAuraCfg.kind)},`);
  }
  if (!usesCustomAuraAttach && builderIdentity && contactAuraCfg.target !== 'all') {
    lines.push('      role_fn = sb.role,');
  }
  if (!contactAuraCfg.worms) lines.push('      worms = false,');
  if (!contactAuraCfg.mines) lines.push('      mines = false,');
  if (!contactAuraCfg.crates) lines.push('      crates = false,');
  if (!contactAuraCfg.oil) lines.push('      oil = false,');
  if (!contactAuraCfg.actors) lines.push('      actors = false,');
  if (!contactAuraCfg.spareShooter) lines.push('      spare_shooter = false,');
  if (contactAuraCfg.onlyWhenMoving) lines.push('      only_when_moving = true,');
  if (usesElectricAura) {
    lines.push(
      '      on_before_hit = function(o) if o and (o.hp ~= nil or o.kind == "worm") then zap.set_message_electric(20, 0, -4, true, 2) end end,',
    );
  }
  if (contactAuraCfg.explosion?.enabled) {
    const exp = contactAuraCfg.explosion;
    lines.push('      explosion = {');
    lines.push(`        mode = ${luaQuote(exp.mode)},`);
    lines.push(`        at = ${luaQuote(exp.at)},`);
    lines.push(`        damage = ${Math.round(exp.damage)},`);
    if (exp.mode === 'blast') {
      lines.push(`        radius = ${formatNumber(exp.radius)},`);
      lines.push(`        push_pct = ${Math.round(exp.pushPct)},`);
      lines.push(`        terrain_radius = ${Math.round(exp.terrainRadius)},`);
    } else {
      lines.push(`        id = ${Math.round(exp.id)},`);
      lines.push(`        below = ${exp.below ? 'true' : 'false'},`);
    }
    if (exp.skipDirectHit) {
      lines.push('        skip_direct_hit = true,');
    }
    lines.push('      },');
  }
  if (contactAuraCfg.beam?.enabled) {
    const bm = contactAuraCfg.beam;
    const bPaths = BEAM_ART_STYLE_PATHS[bm.artStyle];
    const { r, g, b } = hexToRgb(bm.color);
    lines.push('      beam = {');
    lines.push(`        sprite = ${luaQuote(bPaths.core)},`);
    lines.push(`        glow_sprite = ${luaQuote(bPaths.glow)},`);
    lines.push(`        orb_sprite = ${luaQuote(bPaths.orb)},`);
    lines.push(`        path = ${luaQuote(bm.path)},`);
    lines.push(`        points = ${Math.round(bm.points)},`);
    lines.push(`        noise = ${formatNumber(bm.noise)},`);
    lines.push(`        bulge = ${formatNumber(bm.bulge)},`);
    lines.push(`        grow = ${Math.round(bm.growFrames)},`);
    lines.push(`        hold = ${Math.round(bm.holdFrames)},`);
    lines.push(`        fade = ${Math.round(bm.fadeFrames)},`);
    lines.push(`        core_w = ${formatNumber(bm.coreWidth)},`);
    lines.push(`        glow_w = ${formatNumber(bm.glowWidth)},`);
    lines.push(`        glow_alpha = ${formatNumber(bm.glowAlpha)},`);
    lines.push(`        r = ${r}, g = ${g}, b = ${b},`);
    lines.push(`        rainbow = ${bm.rainbow ? 'true' : 'false'},`);
    lines.push(`        flicker = ${bm.flicker ? 'true' : 'false'},`);
    lines.push(`        tip_orb = ${bm.tipOrb ? 'true' : 'false'},`);
    lines.push(`        depth = ${luaQuote(bm.depth)},`);
    lines.push('      },');
  }
  lines.push('    }');
  lines.push('');
}

/**
 * One `trail = { ... }` table for `sb.flight`. Every knob is written so an
 * imported bundle reads back exactly what the modal showed; colours are bytes
 * because Lua 5.4 packs the brush colour with shifts, not a CSS string.
 */
export function flightTrailRows(
  raw: FlightTrailConfig,
  sheet: string,
  indent: string,
): string[] {
  const t = mergeFlightTrailConfig(raw);
  const start = hexToRgb(t.color);
  const end = t.colorEnd.trim() ? hexToRgb(t.colorEnd) : null;
  const rows = [
    `${indent}trail = {`,
    `${indent}  sheet = ${luaQuote(sheet)},`,
    `${indent}  cell_w = ${Math.round(t.cellW)}, cell_h = ${Math.round(t.cellH)}, frames = ${t.frames},`,
    ...((t.startFrame ?? 0) > 0 ? [`${indent}  start_frame = ${Math.round(t.startFrame ?? 0)},`] : []),
    `${indent}  play_mode = ${luaQuote(t.playMode)}, fps = ${formatNumber(t.fps)},`,
    `${indent}  power = ${formatNumber(t.power)}, speed = ${formatNumber(t.speed)}, bubbles = ${formatNumber(t.bubblesPerSecond)},`,
    `${indent}  life = ${Math.round(t.lifeFrames)}, life_jitter = ${formatNumber(t.lifeJitter)},`,
    `${indent}  scale_start = ${formatNumber(t.scaleStart)}, scale_end = ${formatNumber(t.scaleEnd)},`,
    `${indent}  alpha_start = ${formatNumber(t.alphaStart)}, alpha_end = ${formatNumber(t.alphaEnd)},`,
    `${indent}  rotate = ${luaQuote(t.rotateMode)}, spin_min = ${formatNumber(t.spinMin)}, spin_max = ${formatNumber(t.spinMax)},`,
    `${indent}  gravity = ${formatNumber(t.gravity)}, drag = ${formatNumber(t.drag)},`,
    `${indent}  spread = ${formatNumber(t.spreadDeg)}, jitter = ${formatNumber(t.jitterPx)}, inherit_vel = ${formatNumber(t.inheritVel)},`,
    `${indent}  offset_x = ${formatNumber(t.offsetX)}, offset_y = ${formatNumber(t.offsetY)},`,
    `${indent}  r = ${start.r}, g = ${start.g}, b = ${start.b},`,
  ];
  if (end) rows.push(`${indent}  r_end = ${end.r}, g_end = ${end.g}, b_end = ${end.b},`);
  rows.push(
    `${indent}  rainbow = ${t.rainbow ? 'true' : 'false'},`,
    `${indent}  hide_native_trail = ${t.hideNativeTrail ? 'true' : 'false'},`,
    `${indent}  blend = ${luaQuote(t.blend)}, depth = ${luaDepthExpr(t.depth)},`,
    `${indent}  max_particles = ${Math.round(t.maxParticles)},`,
    `${indent}},`,
  );
  return rows;
}

/** The rows for this role, or nothing when its trail is off. */
export function roleTrailRows(
  art: { trail?: FlightTrailConfig } | undefined,
  project: WeaponProject,
  role: FlightTrailRoleKey,
  indent: string,
): string[] {
  if (!art?.trail?.enabled) return [];
  return flightTrailRows(art.trail, flightTrailSheetPath(project, role), indent);
}

/** `arm` / `time` in ms for `sb.flight`'s homing art, from the record's own
 *  homing numbers (the primary and the cluster bit use the same field names). */
export function homingWindowRow(
  cfg: { homing_arm_ms?: number; homing_time_ms?: number },
  indent: string
): string {
  // Same fallbacks as the record emission below (`?? 1000` / `?? 8000`), so the
  // builder's window and the record's own numbers can never disagree. A stored 0
  // is kept: `arm = 0` is valid (WA's Cheap Shot homes from launch).
  const arm = Math.max(0, Math.round(cfg.homing_arm_ms ?? 1000));
  const time = Math.max(0, Math.round(cfg.homing_time_ms ?? 8000));
  return `${indent}arm = ${arm}, time = ${time},`;
}

/** The `sb.flight` keys shared by the primary, bit and state roles. */
export function roleArtRows(
  cfg: Pick<
    FlightRoleArt,
    'anim' | 'frames' | 'pingpong' | 'playToCompletion' | 'animSpeed' | 'spinRate' | 'scale' | 'mirror' | 'z' | 'offsetX' | 'offsetY'
  >,
  indent: string,
): string[] {
  const rows = [`${indent}anim = ${luaQuote(cfg.anim || 'rotation')},`];
  if (cfg.frames > 1) rows.push(`${indent}cyclical = ${cfg.frames},`);
  // One frame has nothing to play backwards, so `pingpong` is only meaningful
  // with a real strip.
  if (cfg.pingpong && cfg.frames > 1) rows.push(`${indent}pingpong = true,`);
  if (cfg.playToCompletion && cfg.frames > 1) rows.push(`${indent}play_to_completion = true,`);
  if (cfg.animSpeed !== undefined && cfg.animSpeed !== 1) {
    rows.push(`${indent}anim_speed = ${formatNumber(cfg.animSpeed)},`);
  }
  if (cfg.spinRate !== undefined && cfg.spinRate !== 1) {
    rows.push(`${indent}spin = ${formatNumber(cfg.spinRate)},`);
  }
  if (cfg.scale !== undefined && cfg.scale !== 1) {
    rows.push(`${indent}scale = ${formatNumber(cfg.scale)},`);
  }
  if (cfg.mirror === false) rows.push(`${indent}mirror = false,`);
  if (cfg.z !== undefined && cfg.z !== 5) {
    rows.push(`${indent}z = ${formatNumber(cfg.z)},`);
  }
  if (cfg.offsetX || cfg.offsetY) {
    rows.push(
      `${indent}offset = { x = ${formatNumber(cfg.offsetX ?? 0)}, y = ${formatNumber(cfg.offsetY ?? 0)} },`,
    );
  }
  return rows;
}

/** True when the trigger waits for a key rather than the clock. */
export function swapTriggerIsKey(trigger: string): boolean {
  return trigger !== 'time' && trigger !== 'either';
}

/**
 * One role's `swap = { ... }` table: the art that window becomes, with the
 * same parameters a role owns (sheet, animation, offset, its own brush). The
 * trigger is the key's own name, so `trigger = "shift"` is Shift and the old
 * `trigger = "space"` keeps its meaning.
 */
export function flightSwapRows(
  art: { swap?: FlightSpriteSwapConfig } | undefined,
  project: WeaponProject,
  role: FlightSwapRole,
  indent: string,
): string[] {
  const sw = art?.swap;
  if (!sw?.enabled) return [];
  const trigger = sw.trigger || 'time';
  const rows = [
    `${indent}swap = {`,
    `${indent}  trigger = ${luaQuote(trigger)},`,
  ];
  // A key on its own needs no clock; `time` and `either` both do.
  if (!swapTriggerIsKey(trigger)) {
    rows.push(`${indent}  after_ms = ${Math.max(0, Math.round(sw.afterMs ?? 0))},`);
  }
  rows.push(`${indent}  sheet = ${luaQuote(flightSwapSheetPath(project, role))},`);
  for (const row of roleArtRows(sw, `${indent}  `)) rows.push(row);
  if (sw.trail?.enabled) {
    for (const row of flightTrailRows(
      sw.trail,
      flightTrailSheetPath(project, `${role}_swap`),
      `${indent}  `,
    )) {
      rows.push(row);
    }
  }
  rows.push(`${indent}},`);
  return rows;
}

/** Optional animation/transform overrides applied only while `dig` probes are inside terrain. */
export function digArtOverrideRows(cfg: FlightRoleArt | undefined, indent: string): string[] {
  if (!cfg) return [];
  const rows: string[] = [];
  if (cfg.anim && cfg.anim !== 'track') {
    rows.push(`${indent}anim = ${luaQuote(cfg.anim)},`);
  }
  if (cfg.frames > 1) rows.push(`${indent}cyclical = ${cfg.frames},`);
  if (cfg.pingpong && cfg.frames > 1) rows.push(`${indent}pingpong = true,`);
  if (cfg.playToCompletion && cfg.frames > 1) rows.push(`${indent}play_to_completion = true,`);
  if (cfg.animSpeed !== undefined && cfg.animSpeed !== 1) {
    rows.push(`${indent}anim_speed = ${formatNumber(cfg.animSpeed)},`);
  }
  if (cfg.spinRate !== undefined && cfg.spinRate !== 1) {
    rows.push(`${indent}spin = ${formatNumber(cfg.spinRate)},`);
  }
  if (cfg.scale !== undefined && cfg.scale !== 1) {
    rows.push(`${indent}scale = ${formatNumber(cfg.scale)},`);
  }
  if (cfg.mirror === false) rows.push(`${indent}mirror = false,`);
  if (cfg.z !== undefined && cfg.z !== 5) {
    rows.push(`${indent}z = ${formatNumber(cfg.z)},`);
  }
  return rows;
}
