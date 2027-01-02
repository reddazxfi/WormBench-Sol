import { ArmageddonPayloadSlot, WeaponProject } from '../../types/weapon';
import {
  ARMAGEDDON_MAX_CONCURRENT_BEAMS,
  DEFAULT_ARMAGEDDON_BEAM_RULES,
  DEFAULT_ARMAGEDDON_MINE_RULES,
  classifyArmageddonSlot,
  mergeArmageddonConfig,
} from '../../data/armageddon';
import { clampPoisonPower } from '../../data/poison';
import { BEAM_ART_STYLE_PATHS, mergeBeamConfig } from '../../data/beam';
import {
  luaQuote,
  formatNumber,
  luaDepthExpr,
  hexToRgb,
  parseHexColorInt,
} from './helpers';
import { beamSoundPath } from './paths';
import { burstGlowExpr, emitExplosionEffectLines } from './effects';

export function armageddonActive(project: WeaponProject): boolean {
  return project.armageddon?.enabled === true;
}

/** Deduplicated sibling bundle weapon IDs that must appear in `mod.toml` `launches`. */
export function armageddonBundleLaunches(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
): string[] {
  if (!armageddonActive(project)) return [];
  const cfg = mergeArmageddonConfig(project.armageddon);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const slot of cfg.payloads) {
    if (slot.source !== 'bundle' || !slot.weaponId || slot.weaponId === project.id) continue;
    const cls = classifyArmageddonSlot(slot, siblings);
    if (cls.kind === 'missile' && !seen.has(slot.weaponId)) {
      seen.add(slot.weaponId);
      out.push(slot.weaponId);
    }
  }
  return out;
}

/** Resolve a sibling weapon for an Armageddon beam slot, or synthesize one from `slot.inlineBeam`. */
export function resolveArmageddonBeamTarget(
  project: WeaponProject,
  slot: ArmageddonPayloadSlot,
  siblings: WeaponProject[],
): { target: WeaponProject | undefined; inlineSoundPath?: string } {
  const sibling = siblings.find((w) => w.id === slot.weaponId);
  if (sibling) return { target: sibling };
  if (!slot.inlineBeam) return { target: undefined };
  const ib = slot.inlineBeam;
  const virtual: WeaponProject = {
    ...project,
    id: slot.weaponId || `${project.id}.inline_beam`,
    fireType: 'beam',
    beam: {
      ...ib.beam,
      ...(ib.electricTaze ? { electricTaze: true } : {}),
    },
    ...(ib.electricTazeMines ? { electricTazeMines: true } : {}),
    ...(ib.explosionEffect ? { explosionEffect: ib.explosionEffect } : {}),
    ...(ib.fireSequenceIntervalMs !== undefined || ib.fireSequenceSpreadDeg !== undefined
      ? {
          fireSequence: {
            ...(project.fireSequence ?? { enabled: true, count: 1 }),
            enabled: true,
            intervalMs: ib.fireSequenceIntervalMs ?? project.fireSequence?.intervalMs ?? 80,
            spreadDeg: ib.fireSequenceSpreadDeg ?? 0,
          } as WeaponProject['fireSequence'],
        }
      : {}),
  };
  return { target: virtual, inlineSoundPath: ib.soundPath };
}

export function armageddonBeamFlags(
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
) {
  let usesElectricBeam = false;
  let usesElectricTazeMine = false;
  let usesBeamExplosion = false;
  let usesBeamBlast = false;
  let usesElectricBeamExplosion = false;
  let usesBeamImpactBurst = false;
  let usesWaExplosion = false;
  if (!armageddonActive(project)) {
    return {
      usesElectricBeam,
      usesElectricTazeMine,
      usesBeamExplosion,
      usesBeamBlast,
      usesElectricBeamExplosion,
      usesBeamImpactBurst,
      usesWaExplosion,
    };
  }
  const cfg = mergeArmageddonConfig(project.armageddon);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  for (const slot of cfg.payloads) {
    if (slot.source !== 'bundle') continue;
    const cls = classifyArmageddonSlot(slot, siblings);
    if (cls.kind !== 'beam') continue;
    const { target } = resolveArmageddonBeamTarget(project, slot, siblings);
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
    usesElectricBeam,
    usesElectricTazeMine,
    usesBeamExplosion,
    usesBeamBlast,
    usesElectricBeamExplosion,
    usesBeamImpactBurst,
    usesWaExplosion,
  };
}

export function emitDetachedBeamSpecLines(
  lines: string[],
  project: WeaponProject,
  targetWeapon: WeaponProject | undefined,
  indent: string,
  extra: { spareShooter?: boolean; keyName?: string; launchSoundPathOverride?: string } = {},
): void {
  const bCfg = mergeBeamConfig(targetWeapon?.beam);
  const bPaths = BEAM_ART_STYLE_PATHS[bCfg.artStyle] ?? BEAM_ART_STYLE_PATHS.classic;
  const bPoison = clampPoisonPower(bCfg.poisonPower);
  const bTargetsStr =
    !bCfg.targets.mines && !bCfg.targets.crates && !bCfg.targets.objects && !bCfg.targets.graves
      ? 'worms'
      : 'all';
  const bChargeWav = targetWeapon ? beamSoundPath(targetWeapon, 'charge') : null;
  const bLaunchWav =
    extra.launchSoundPathOverride ?? (targetWeapon ? beamSoundPath(targetWeapon, 'launch') : null);
  const bImpactWav = targetWeapon ? beamSoundPath(targetWeapon, 'impact') : null;
  const bUsesTazeMine =
    bCfg.electricTaze && !!(project.electricTazeMines || targetWeapon?.electricTazeMines);
  const bCutShape = bCfg.cutShape ?? 'circle';
  const pad = `${indent}  `;
  lines.push(`${indent}${extra.keyName ?? 'beam'} = {`);
  lines.push(`${pad}reach = ${luaQuote(bCfg.growFrames > 0 ? 'progressive' : 'instant')},`);
  lines.push(`${pad}buffer = ${Math.max(0, Math.round(bCfg.bufferFrames || 0))},`);
  lines.push(`${pad}grow = ${Math.max(0, Math.round(bCfg.growFrames || 0))},`);
  if (bCfg.growFrames > 0 && bCfg.growEase !== 'linear') {
    lines.push(`${pad}grow_ease = ${luaQuote(bCfg.growEase)},`);
  }
  lines.push(`${pad}hold = ${Math.max(0, Math.round(bCfg.holdFrames || 0))},`);
  lines.push(`${pad}fade = ${Math.max(0, Math.round(bCfg.fadeFrames || 0))},`);
  lines.push(`${pad}dissipate = ${luaQuote(bCfg.fadeMode || 'fade')},`);
  lines.push(`${pad}look = ${luaQuote(bCfg.look || 'ribbon')},`);
  lines.push(`${pad}path = ${luaQuote(bCfg.path || 'jagged')},`);
  if (bCfg.bulge) lines.push(`${pad}bulge = ${bCfg.bulge},`);
  if (bCfg.noise) lines.push(`${pad}noise = ${bCfg.noise},`);
  if (bCfg.points) lines.push(`${pad}points = ${Math.round(bCfg.points)},`);
  if (bCfg.look !== 'trail' && bCfg.branches > 0) {
    lines.push(`${pad}branches = ${Math.round(bCfg.branches)},`);
  }
  lines.push(`${pad}core0 = ${bCfg.coreWidth},`);
  lines.push(`${pad}core1 = ${bCfg.tipWidth > 0 ? bCfg.tipWidth : bCfg.coreWidth},`);
  lines.push(`${pad}glow0 = ${bCfg.glowWidth},`);
  lines.push(`${pad}glow1 = ${Math.max(0, Math.round(bCfg.glowWidth * 0.5))},`);
  lines.push(`${pad}color = 0x${parseHexColorInt(bCfg.color).toString(16).toUpperCase().padStart(6, '0')},`);
  if (bCfg.rainbow) lines.push(`${pad}rainbow = true,`);
  if (bCfg.flicker) lines.push(`${pad}flicker = 0.25,`);
  if (bCfg.depth) lines.push(`${pad}depth = ${luaDepthExpr(bCfg.depth)},`);
  lines.push(`${pad}sprite = ${luaQuote(bPaths.core)},`);
  lines.push(`${pad}glow_sprite = ${luaQuote(bPaths.glow)},`);
  if (bPaths.end) lines.push(`${pad}end_sprite = ${luaQuote(bPaths.end)},`);
  if (bPaths.orb) lines.push(`${pad}orb_sprite = ${luaQuote(bPaths.orb)},`);
  if (bChargeWav) lines.push(`${pad}charge_sound = ${luaQuote(bChargeWav)},`);
  else if (bCfg.chargeSound.id > 0) lines.push(`${pad}charge_sound = ${bCfg.chargeSound.id},`);
  if (bLaunchWav) lines.push(`${pad}sound = ${luaQuote(bLaunchWav)},`);
  else if (bCfg.launchSound.id > 0) lines.push(`${pad}sound = ${bCfg.launchSound.id},`);
  if (bImpactWav) lines.push(`${pad}impact_sound = ${luaQuote(bImpactWav)},`);
  else if (bCfg.impactSound.id > 0) lines.push(`${pad}impact_sound = ${bCfg.impactSound.id},`);
  if (bCfg.preBuffer?.enabled) {
    const pb = bCfg.preBuffer;
    const pbParts: string[] = [
      `show_beam = ${pb.showBeam ? 'true' : 'false'}`,
      `show_orb = ${pb.showOrb ? 'true' : 'false'}`,
      `orb_scale = ${formatNumber(pb.orbScale)}`,
      `orb_motes = ${Math.round(pb.orbMotes)}`,
      `range = ${Math.round(pb.range)}`,
      `stop_on_terrain = ${pb.stopOnTerrain ? 'true' : 'false'}`,
      `reach = ${luaQuote(pb.reach)}`,
    ];
    if (pb.reach === 'converge') {
      pbParts.push(`converge_spread = ${formatNumber(pb.convergeSpread)}`);
    }
    pbParts.push(`path = ${luaQuote(pb.path)}`);
    if (pb.path === 'arc') pbParts.push(`bulge = ${formatNumber(pb.bulge)}`);
    if (pb.path === 'jagged') pbParts.push(`noise = ${formatNumber(pb.noise)}`);
    pbParts.push(`points = ${Math.round(pb.points)}`);
    pbParts.push(`core_width = ${formatNumber(pb.coreWidth)}`);
    pbParts.push(`tip_width = ${formatNumber(pb.tipWidth)}`);
    pbParts.push(`glow_width = ${formatNumber(pb.glowWidth)}`);
    pbParts.push(`end_width_scale = ${formatNumber(pb.endWidthScale)}`);
    if (pb.color.trim()) {
      const pbRgb = hexToRgb(pb.color);
      pbParts.push(`r = ${pbRgb.r}, g = ${pbRgb.g}, b = ${pbRgb.b}`);
    }
    if (pb.rainbow) pbParts.push('rainbow = true');
    pbParts.push(`alpha_start = ${formatNumber(pb.alphaStart)}`);
    pbParts.push(`alpha_end = ${formatNumber(pb.alphaEnd)}`);
    pbParts.push(`pulse = ${formatNumber(pb.pulse)}`);
    if (pb.flicker > 0) pbParts.push(`flicker = ${formatNumber(pb.flicker)}`);
    if (pb.artStyle !== 'inherit') {
      const pbPaths = BEAM_ART_STYLE_PATHS[pb.artStyle];
      pbParts.push(`sprite = ${luaQuote(pbPaths.core)}`);
      pbParts.push(`glow_sprite = ${luaQuote(pbPaths.glow)}`);
      pbParts.push(`orb_sprite = ${luaQuote(pbPaths.orb)}`);
    }
    if (pb.depth !== 'inherit') {
      pbParts.push(`depth = ${luaDepthExpr(pb.depth)}`);
    }
    lines.push(`${pad}pre_buffer = { ${pbParts.join(', ')} },`);
  }
  lines.push(`${pad}range = ${Math.max(1, Math.round(bCfg.range || 350))},`);
  lines.push(`${pad}stop_on_terrain = ${bCfg.stopOnTerrain ? 'true' : 'false'},`);
  lines.push(`${pad}hits = ${luaQuote(bCfg.hurtMode || 'corridor')},`);
  if (bCfg.hurtMode === 'cone') {
    lines.push(`${pad}width0 = ${formatNumber(bCfg.muzzleWidth)},`);
    lines.push(`${pad}cone_deg = ${formatNumber(Math.min(160, bCfg.coneAngleDeg * 2))},`);
  } else {
    lines.push(`${pad}width = ${bCfg.width},`);
  }
  if (bCfg.hitCooldownFrames > 0) {
    lines.push(`${pad}hit_cooldown = ${Math.round(bCfg.hitCooldownFrames)},`);
  }
  lines.push(`${pad}damage = { ${Math.round(bCfg.damageMin)}, ${Math.round(bCfg.damageMax)} },`);
  if (bPoison > 0) lines.push(`${pad}poison = ${bPoison},`);
  if (bCfg.push) lines.push(`${pad}push = ${bCfg.push},`);
  if (!bCfg.interact && (bCfg.burnPush ?? 0) > 0) {
    lines.push(`${pad}burn_push = ${formatNumber(bCfg.burnPush!)},`);
  }
  lines.push(`${pad}interact = ${luaQuote(bCfg.interact ? 'hit' : 'burn')},`);
  if (bCfg.interact || (bCfg.burnPush ?? 0) > 0 || bCfg.push > 0) {
    lines.push(`${pad}kind = ${luaQuote(bCfg.kind)},`);
  }
  if (bTargetsStr === 'worms') lines.push(`${pad}targets = "worms",`);
  if (bCfg.triggerMines) lines.push(`${pad}trigger_mines = true,`);
  if (bCfg.fire?.enabled) {
    const bf = bCfg.fire;
    lines.push(
      `${pad}fire = { mode = ${luaQuote(bf.mode)}, count = ${Math.max(1, Math.round(bf.count))}, duration = ${Math.max(200, Math.round(bf.durationMs))}, damage = ${Math.max(0, Math.round(bf.damage))}, step = ${Math.max(12, Math.round(bf.step))} },`,
    );
  }
  if (bCfg.impactSparks) lines.push(`${pad}sparks = true,`);
  if (bCfg.hitBranches) lines.push(`${pad}hit_branches = true,`);
  if (bCfg.terrainCut) {
    if (bCutShape === 'circle') {
      if (bCfg.cutRadius > 0) lines.push(`${pad}cut = ${bCfg.cutRadius},`);
    } else {
      lines.push(`${pad}cut_shape = ${luaQuote(bCutShape)},`);
    }
  }
  if (bCfg.electricTaze) {
    lines.push(`${pad}on_before_hit = function(o) if o and o.kind == "worm" and zap then zap.set_message_electric(20, 0, -1) end end,`);
  }
  if (bUsesTazeMine) {
    lines.push(`${pad}taze_mines = true,`);
    lines.push(`${pad}on_taze_mine = function(m, w) taze_mine.taze(m, { owner = w }) end,`);
  }
  if (targetWeapon?.explosionEffect?.enabled) {
    const e = targetWeapon.explosionEffect;
    lines.push(`${pad}impact_radius = ${Math.max(6, Math.round(e.radius))},`);
    lines.push(`${pad}on_impact = function(ex, ey, w)`);
    for (const row of emitExplosionEffectLines({
      e,
      xExpr: 'ex',
      yExpr: 'ey',
      ownerExpr: 'w',
      indent: `${pad}  `,
      usesExplosionSound: false,
      usesElectric: e.damageType === 'electric',
      usesTazeMine: bUsesTazeMine,
      isNativeOverlay: false,
    })) {
      lines.push(row);
    }
    lines.push(`${pad}end,`);
  } else if (bCfg.impactBurst?.enabled) {
    const ib = bCfg.impactBurst;
    const ibRgb = hexToRgb(ib.color?.trim() ? ib.color : bCfg.color);
    lines.push(`${pad}impact_radius = ${Math.max(6, Math.round(ib.radius))},`);
    const ibParts: string[] = [
      'x = ex, y = ey, owner = w',
      `radius = ${Math.max(6, Math.round(ib.radius))}`,
      `r = ${ibRgb.r}, g = ${ibRgb.g}, b = ${ibRgb.b}`,
      'smoke = false',
    ];
    if (ib.style !== 'classic') ibParts.push(`style = ${luaQuote(ib.style)}`);
    if (ib.shape !== 'ring') {
      ibParts.push(`shape = ${luaQuote(ib.shape)}`);
      if (ib.shape !== 'none') {
        if (ib.starPoints !== 5) ibParts.push(`points = ${ib.starPoints}`);
        if (ib.shape === 'spin_star') ibParts.push(`spin = ${formatNumber(ib.spin)}`);
      }
    }
    const ibGlow = burstGlowExpr(ib.centerGlow, ib.shape);
    if (ibGlow) ibParts.push(`glow = ${ibGlow}`);
    if (ib.waExplosion) ibParts.push('wa_explosion = true');
    if (ib.rebufferMode === 'none') {
      ibParts.push('rebuffer = false');
    } else {
      const rbAt = Math.max(2, Math.round(ib.rebufferAt));
      const rbMode = ib.rebufferMode !== 'px' ? `, mode = ${luaQuote(ib.rebufferMode)}` : '';
      ibParts.push(
        `rebuffer = { at = ${rbAt}${rbMode}, noise = 1.6, r = ${ibRgb.r}, g = ${ibRgb.g}, b = ${ibRgb.b}, fade = ${ib.rebufferMode === 'px' ? '-0.85' : '0.65'} }`,
      );
    }
    lines.push(`${pad}on_impact = function(ex, ey, w) fx.burst{ ${ibParts.join(', ')} } end,`);
  }
  lines.push(`${pad}spare_shooter = ${extra.spareShooter ? 'true' : 'false'},`);
  lines.push(`${pad}live_aim = false,`);
  lines.push(`${pad}detached = true,`);
  lines.push(`${indent}},`);
}

export function emitArmageddonInstallBlock(
  lines: string[],
  project: WeaponProject,
  bundleWeapons: WeaponProject[] = [],
) {
  const cfg = mergeArmageddonConfig(project.armageddon);
  const siblings = bundleWeapons.filter((w) => w.id !== project.id);
  lines.push('    arma.install(ctx, {');
  lines.push(`      count = ${cfg.count},`);
  lines.push(`      interval_ms = ${cfg.intervalMs},`);
  lines.push(`      interval_jitter_ms = ${cfg.intervalJitterMs},`);
  if ((cfg.startDelayMs ?? 0) > 0) {
    lines.push(`      start_delay_ms = ${Math.round(cfg.startDelayMs!)},`);
  }
  lines.push(`      spawn_height = ${cfg.spawnHeight},`);
  if ((cfg.marginX ?? 0) > 0) {
    lines.push(`      margin_x = ${Math.round(cfg.marginX!)},`);
  }
  lines.push(`      angle_from = ${cfg.angleFromDeg},`);
  lines.push(`      angle_to = ${cfg.angleToDeg},`);
  lines.push(`      speed = ${cfg.speed},`);
  lines.push(`      speed_variation = ${cfg.speedVariation},`);
  lines.push(`      sound_id = ${cfg.soundId},`);
  lines.push(`      sound_chance_pct = ${cfg.soundChancePct},`);
  lines.push(`      focus_camera = ${cfg.focusCamera ? 'true' : 'false'},`);
  lines.push(`      camera_shake = ${cfg.cameraShake !== false ? 'true' : 'false'},`);
  if (cfg.cameraShake !== false && cfg.cameraShakePx !== undefined && Math.round(cfg.cameraShakePx) !== 14) {
    lines.push(`      camera_shake_px = ${Math.round(cfg.cameraShakePx)},`);
  }
  lines.push(`      stop_on_turn_end = ${cfg.stopOnTurnEnd ? 'true' : 'false'},`);
  lines.push(`      max_concurrent_beams = ${ARMAGEDDON_MAX_CONCURRENT_BEAMS},`);
  lines.push('      payloads = {');
  for (const slot of cfg.payloads) {
    const cls = classifyArmageddonSlot(slot, siblings);
    lines.push('        {');
    lines.push(`          kind = ${luaQuote(cls.kind === 'unsupported' ? 'missile' : cls.kind)},`);
    if (slot.source === 'meteor') {
      lines.push('          weapon = ctx.id,');
    } else if (slot.weaponId) {
      lines.push(`          weapon = ${luaQuote(slot.weaponId)},`);
    } else {
      lines.push('          weapon = ctx.id,');
    }
    lines.push(`          weight = ${Math.max(1, Math.round(slot.weight || 0))},`);
    if (slot.speedScale !== undefined && slot.speedScale !== 1) {
      lines.push(`          speed_scale = ${slot.speedScale},`);
    }
    if (cls.kind === 'missile' && (slot.overridePower !== undefined || slot.overrideFuse !== undefined)) {
      lines.push('          missile = {');
      if (slot.overridePower !== undefined) {
        lines.push(`            explosion = { power = ${Math.round(slot.overridePower)} },`);
      }
      if (slot.overrideFuse !== undefined) {
        lines.push(`            fuse = ${Math.round(slot.overrideFuse)},`);
      }
      lines.push('          },');
    }
    if (
      cls.kind === 'missile' &&
      (slot.overrideClusterCount !== undefined ||
        slot.overrideClusterPower !== undefined ||
        slot.overrideClusterFuse !== undefined)
    ) {
      lines.push('          clusters = {');
      if (slot.overrideClusterCount !== undefined) {
        lines.push(`            count = ${Math.round(slot.overrideClusterCount)},`);
      }
      if (slot.overrideClusterPower !== undefined || slot.overrideClusterFuse !== undefined) {
        lines.push('            bit = {');
        if (slot.overrideClusterPower !== undefined) {
          lines.push(`              explosion = { power = ${Math.round(slot.overrideClusterPower)} },`);
        }
        if (slot.overrideClusterFuse !== undefined) {
          lines.push(`              fuse = ${Math.round(slot.overrideClusterFuse)},`);
        }
        lines.push('            },');
      }
      lines.push('          },');
    }
    if (cls.kind === 'mine') {
      const mr = { ...DEFAULT_ARMAGEDDON_MINE_RULES, ...(slot.mineRules ?? {}) };
      lines.push('          mine = {');
      if (mr.fuse !== undefined) lines.push(`            fuse = ${Math.round(mr.fuse)},`);
      if (mr.arm !== undefined) lines.push(`            arm = ${Math.round(mr.arm)},`);
      if (mr.damage !== undefined) lines.push(`            damage = ${Math.round(mr.damage)},`);
      if (mr.radius !== undefined) lines.push(`            radius = ${Math.round(mr.radius)},`);
      lines.push(`            dud_proof = ${mr.dudProof ? 'true' : 'false'},`);
      lines.push(`            triggered = ${mr.triggered ? 'true' : 'false'},`);
      if (mr.terrainKeepSpeedPct !== undefined) {
        lines.push(`            terrain_keep_speed_pct = ${Math.round(mr.terrainKeepSpeedPct)},`);
      }
      if (mr.gravityPct !== undefined && mr.gravityPct !== 100) {
        lines.push(`            gravity = ${Number((mr.gravityPct / 100).toFixed(3))},`);
      }
      if (mr.windPct !== undefined && mr.windPct !== 100) {
        lines.push(`            wind = ${Number((mr.windPct / 100).toFixed(3))},`);
      }
      lines.push('          },');
    }
    if (cls.kind === 'beam') {
      const br = { ...DEFAULT_ARMAGEDDON_BEAM_RULES, ...(slot.beamRules ?? {}) };
      const { target: targetWeapon, inlineSoundPath } = resolveArmageddonBeamTarget(project, slot, siblings);
      const seqMode = br.sequenceMode === 'capped' ? 'capped' : 'ignore';
      const maxSeq = Math.max(1, Math.min(5, Math.round(br.maxSequenceShots ?? 5)));
      const seqIntMs = Math.max(20, Math.round(targetWeapon?.fireSequence?.intervalMs ?? 80));
      const seqSpread = Math.max(0, Number(targetWeapon?.fireSequence?.spreadDeg ?? 0));
      lines.push(`          sequence_mode = ${luaQuote(seqMode)},`);
      lines.push(`          max_sequence = ${maxSeq},`);
      lines.push(`          seq_interval_ms = ${seqIntMs},`);
      if (seqSpread > 0) lines.push(`          seq_spread_deg = ${seqSpread},`);
      lines.push(`          penetration_pct = ${Math.max(0, Math.min(100, Math.round(br.penetrationPct ?? 50)))},`);
      emitDetachedBeamSpecLines(lines, project, targetWeapon, '          ', {
        spareShooter: false,
        keyName: 'beam',
        launchSoundPathOverride: inlineSoundPath,
      });
    }
    lines.push('        },');
  }
  lines.push('      },');
  lines.push('    })');
}
