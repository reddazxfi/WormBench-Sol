-- wfws_scripts.lua: modular gameplay helpers for WormBench 1.0 RC3 (API 5).
--
-- Pure data and functions at load: `wa` is touched only inside public setup
-- calls and callbacks. Zero `pairs()` in simulation code (deterministic lockstep).

local M = {}

local DEFAULT_HALF = 10
local DEFAULT_FORCE = 0.6 * math.sqrt(15)
local BODY_RADIUS = {
  worm = 6,
  mine = 5,
  crate = 9,
  oil = 9,
  actor = 8,
}

local function frame_now()
  return (wa and wa.world and wa.world.frame and wa.world.frame()) or 0
end

local function turn_worm()
  if not (wa and wa.worms and wa.worms.all) then return nil end
  local all = wa.worms.all()
  if not all then return nil end
  for _, w in ipairs(all) do
    if w.turn then return w end
  end
  return nil
end

-- Bulldozer-style Minkowski box push: expands a square box (+/- half) around
-- the missile by each body's collision radius (`body_r`) and computes directional
-- knockback impulse (`force`) plus optional vertical lift (`lift`).
local function push_of(mx, my, ox, oy, half, body_r, force, lift)
  if mx == nil or my == nil or ox == nil or oy == nil then return nil end
  local dx, dy = ox - mx, oy - my
  local rx = math.max(0, math.abs(dx) - half)
  local ry = math.max(0, math.abs(dy) - half)
  if rx * rx + ry * ry > body_r * body_r then return nil end
  local d = math.sqrt(dx * dx + dy * dy)
  local vx, vy = 0, -lift
  if d > 1e-6 then
    vx = force * dx / d
    vy = force * dy / d - lift
  end
  return vx, vy
end

local function is_callable(v)
  if type(v) == "function" then return true end
  if (type(v) == "table" or type(v) == "userdata") and type(getmetatable) == "function" then
    local mt = getmetatable(v)
    return type(mt) == "table" and mt.__call ~= nil
  end
  return false
end

local function target_key(prefix, obj, fallback_idx)
  local id = obj and obj.id
  if id ~= nil then
    return prefix .. ":" .. tostring(id)
  end
  return prefix .. ":idx:" .. tostring(fallback_idx)
end

-- Contact Aura: per-tick proximity hit & knockback loop modelled after PX's
-- Bulldozer (without terrain digging), supporting worms, mines, crates, oil
-- drums, and custom solid actors (magnets, turrets, etc.).
function M.contact_aura(spec)
  if type(spec) ~= "table" then
    error("wfws_scripts.contact_aura: spec must be a table")
  end
  local weapon_id = spec.weapon
  if type(weapon_id) ~= "string" or weapon_id == "" then
    error("wfws_scripts.contact_aura: spec.weapon must be a non-empty string")
  end

  local half = tonumber(spec.radius)
  if half == nil or half < 0 then half = DEFAULT_HALF end
  local damage = math.max(0, math.min(10000, math.floor((tonumber(spec.damage) or 1) + 0.5)))
  local force = tonumber(spec.push)
  if force == nil then force = DEFAULT_FORCE end
  local lift = tonumber(spec.lift) or 0
  local interval = math.max(1, math.floor((tonumber(spec.interval) or 1) + 0.5))
  local cooldown = math.max(0, math.floor((tonumber(spec.hit_cooldown) or 0) + 0.5))

  local target_mode = spec.target or "main"
  if target_mode ~= "main" and target_mode ~= "bit" and target_mode ~= "all" then
    error("wfws_scripts.contact_aura: target must be 'main', 'bit', or 'all'")
  end

  local role_fn = is_callable(spec.role_fn) and spec.role_fn or nil
  local hit_worms = spec.worms ~= false
  local hit_mines = spec.mines ~= false
  local hit_crates = spec.crates ~= false
  local hit_oil = spec.oil ~= false
  local hit_actors = spec.actors ~= false
  local spare_shooter = spec.spare_shooter ~= false
  local hit_kind = (type(spec.kind) == "string" and spec.kind ~= "") and spec.kind or nil
  local on_before_hit = is_callable(spec.on_before_hit) and spec.on_before_hit or nil

  local r_worm = tonumber(spec.worm_radius) or BODY_RADIUS.worm
  local r_mine = tonumber(spec.mine_radius) or BODY_RADIUS.mine
  local r_crate = tonumber(spec.crate_radius) or BODY_RADIUS.crate
  local r_oil = tonumber(spec.oil_radius) or BODY_RADIUS.oil
  local r_actor = tonumber(spec.actor_radius) or BODY_RADIUS.actor

  -- Per-missile tracking keyed by deterministic integer m.id
  local first_frame = {}
  local last_tick_frame = {}
  local last_seen = {}
  local classified = {}
  local hit_stamp = {}
  local main_seen = {}
  local tick_count = 0

  local function gc_stale(now)
    tick_count = tick_count + 1
    if tick_count % 256 ~= 0 then return end
    local k = next(last_seen)
    while k ~= nil do
      local nxt = next(last_seen, k)
      if now - last_seen[k] > 1500 then
        first_frame[k] = nil
        last_tick_frame[k] = nil
        last_seen[k] = nil
        classified[k] = nil
        hit_stamp[k] = nil
        main_seen[k] = nil
      end
      k = nxt
    end
  end

  local function is_missile_allowed(m, now)
    if target_mode == "all" then return true end
    local mid = m.id
    local role = classified[mid]
    if role == nil then
      if role_fn then
        local r = role_fn(mid)
        if r == nil then return false end
        role = (r == "main") and "main" or "bit"
        classified[mid] = role
      elseif m.bit ~= nil then
        role = m.bit and "bit" or "main"
        classified[mid] = role
      else
        local other_main = false
        local mk = next(main_seen)
        while mk ~= nil do
          if mk ~= mid and (now - main_seen[mk]) <= 1 then
            other_main = true
            break
          end
          mk = next(main_seen, mk)
        end
        role = other_main and "bit" or "main"
        classified[mid] = role
      end
    end
    if role == "main" then
      main_seen[mid] = now
    end
    if target_mode == "main" then return role == "main" end
    return role == "bit"
  end

  local function can_hit(cd_map, key, now)
    if cooldown <= 0 or cd_map == nil then return true end
    local prev = cd_map[key]
    return prev == nil or (now - prev) >= cooldown
  end

  local function mark_hit(cd_map, key, now)
    if cooldown > 0 and cd_map ~= nil then
      cd_map[key] = now
    end
  end

  if not (wa and wa.on and wa.on.missile_frame) then return nil end

  wa.on.missile_frame(function(m)
    if m.weapon ~= weapon_id or m.phase ~= "pre" then return end
    local mid = m.id
    if mid == nil or m.x == nil or m.y == nil then return end

    local now = frame_now()
    last_seen[mid] = now
    gc_stale(now)

    if not is_missile_allowed(m, now) then return end

    if first_frame[mid] == nil then
      first_frame[mid] = now
    end
    if interval > 1 and ((now - first_frame[mid]) % interval) ~= 0 then
      return
    end
    if last_tick_frame[mid] == now then
      return
    end
    last_tick_frame[mid] = now

    local cd_map = nil
    if cooldown > 0 then
      cd_map = hit_stamp[mid]
      if cd_map == nil then
        cd_map = {}
        hit_stamp[mid] = cd_map
      end
    end

    local mx, my = m.x, m.y

    if hit_worms and wa.worms and wa.worms.all then
      local turn = spare_shooter and turn_worm() or nil
      local turn_id = turn and turn.id or nil
      local worms = wa.worms.all()
      if worms then
        for idx, w in ipairs(worms) do
          if w.hp and w.hp > 0 and not (turn_id ~= nil and w.id == turn_id) then
            local key = target_key("w", w, idx)
            if can_hit(cd_map, key, now) then
              local vx, vy = push_of(mx, my, w.x, w.y, half, r_worm, force, lift)
              if vx ~= nil and (damage > 0 or math.abs(vx) > 1e-6 or math.abs(vy) > 1e-6) then
                if on_before_hit then pcall(on_before_hit, w) end
                local spec_hit = { amount = damage, vx = vx, vy = vy }
                if hit_kind ~= nil then spec_hit.kind = hit_kind end
                w:hit(spec_hit)
                mark_hit(cd_map, key, now)
              end
            end
          end
        end
      end
    end

    if hit_mines and wa.mines and wa.mines.all then
      local all = wa.mines.all()
      if all then
        for idx, o in ipairs(all) do
          local key = target_key("mine", o, idx)
          if can_hit(cd_map, key, now) then
            local vx, vy = push_of(mx, my, o.x, o.y, half, r_mine, force, lift)
            if vx ~= nil then
              if on_before_hit then pcall(on_before_hit, o) end
              o:hit(damage, vx, vy, hit_kind)
              mark_hit(cd_map, key, now)
            end
          end
        end
      end
    end

    if hit_crates and wa.crates and wa.crates.all then
      local all = wa.crates.all()
      if all then
        for idx, o in ipairs(all) do
          local key = target_key("crate", o, idx)
          if can_hit(cd_map, key, now) then
            local vx, vy = push_of(mx, my, o.x, o.y, half, r_crate, force, lift)
            if vx ~= nil then
              if on_before_hit then pcall(on_before_hit, o) end
              o:hit(damage, vx, vy, hit_kind)
              mark_hit(cd_map, key, now)
            end
          end
        end
      end
    end

    if hit_oil and wa.oil and wa.oil.all then
      local all = wa.oil.all()
      if all then
        for idx, o in ipairs(all) do
          local key = target_key("oil", o, idx)
          if can_hit(cd_map, key, now) then
            local vx, vy = push_of(mx, my, o.x, o.y, half, r_oil, force, lift)
            if vx ~= nil then
              if on_before_hit then pcall(on_before_hit, o) end
              o:hit(damage, vx, vy, hit_kind)
              mark_hit(cd_map, key, now)
            end
          end
        end
      end
    end

    if hit_actors and wa.actors and wa.actors.all then
      local ok_list, all_actors = pcall(wa.actors.all, { near = { mx, my, half + r_actor + 8 } })
      if not ok_list or type(all_actors) ~= "table" then
        ok_list, all_actors = pcall(wa.actors.all)
      end
      if ok_list and all_actors then
        for idx, a in ipairs(all_actors) do
          if a and a.x ~= nil and a.y ~= nil and a.hit ~= nil and not a.dead then
            local key = target_key("actor", a, idx)
            if can_hit(cd_map, key, now) then
              local vx, vy = push_of(mx, my, a.x, a.y, half, r_actor, force, lift)
              if vx ~= nil then
                if on_before_hit then pcall(on_before_hit, a) end
                local ok_hit, did_hit = pcall(a.hit, a, damage, vx, vy, hit_kind)
                if ok_hit and did_hit ~= false then
                  mark_hit(cd_map, key, now)
                end
              end
            end
          end
        end
      end
    end
  end, { weapons = { weapon_id }, phase = "pre" })

  return nil
end

return M
