-- wfws_actor: shared WormBench API 5 runtime for Actor Base entities,
-- projectile/persistent presets, state-driven actor sprites (including native
-- WA stock sprites via wa_sprites and smooth turn_rate), sound states, and
-- lockstep patrol / aggro / engagement AI.

local M = {}

local PI = math.pi
local TWO_PI = PI * 2
local RAD_TO_DEG = 180 / PI
local DEG_TO_RAD = PI / 180

M.TEAM_TINTS = {
  [0] = 0xFF6447,
  [1] = 0x4764FF,
  [2] = 0x47FF64,
  [3] = 0xE6E647,
  [4] = 0xE647E6,
  [5] = 0x47E6E6,
}

local MOVING_WORM_STATES = {
  walking = true,
  jumping = true,
  jump_prepare = true,
  jump_falling = true,
  falling = true,
  firing = true,
  charging = true,
  roping = true,
  rope_firing = true,
  after_rope = true,
  jetpacking = true,
  parachuting = true,
  bungee = true,
  tumbling = true,
  blasted = true,
  hit = true,
  skimming = true,
  drilling = true,
  punching = true,
  torching = true,
  kamikaze = true,
}

local PRESETS = {
  sentry = {
    gravity = 1,
    persist = true,
    drown = true,
    grab = "object",
    origin = "bottom",
    hp = 50,
    team_tint = true,
    planter_ignore_ticks = 20,
    body = { layer = "object", shape = "worm", hits = { land = true, objects = true }, hit_by = "all" },
  },
  walker = {
    gravity = 1,
    persist = true,
    drown = true,
    grab = "object",
    origin = "center",
    hp = 40,
    team_tint = true,
    planter_ignore_ticks = 20,
    body = { layer = "object", shape = "worm", hits = { land = true, objects = true }, hit_by = "all" },
    ai = {
      mode = "walk",
      walk_every = { min = 35, max = 100 },
      walk_duration = { min = 30, max = 80 },
      walk_speed = 2,
      step_height = 4,
      direction = "weighted",
      right_bias = 50,
      on_wall = "jump",
      jump_angle_deg = 25,
      jump_speed = 6,
      edge_jump_angle_deg = 0,
      edge_jump_speed = 0,
      sense_every = 5,
      detect_radius = 220,
      aggro_on = "moved",
      max_home_dist = 360,
      max_chase_dist = 420,
      max_chase_ticks = 180,
      giveup_cooldown = 120,
      rehome_after_ticks = 250,
    },
  },
  drone = {
    gravity = 0,
    persist = true,
    drown = true,
    grab = "projectile",
    origin = "center",
    hp = 25,
    team_tint = true,
    planter_ignore_ticks = 20,
    body = { layer = "object", shape = "worm", hits = { land = true, worms = true }, hit_by = "all" },
    ai = {
      mode = "fly",
      move_every = { min = 20, max = 55 },
      move_duration = { min = 30, max = 70 },
      speed_x = 2.6,
      speed_y = 2.0,
      dir_x = "weighted",
      right_bias = 50,
      dir_y = "weighted",
      up_bias = 45,
      up_weight = 0.72,
      down_weight = 1.15,
      damping = 0.94,
      hover_bob = 0.3,
      water_clearance = 28,
      on_wall = "turn",
      sense_every = 5,
      detect_radius = 235,
      aggro_on = "moved",
      max_home_dist = 410,
      max_chase_dist = 440,
      max_chase_ticks = 150,
      giveup_cooldown = 150,
      rehome_after_ticks = 250,
      engage = {
        mode = "orbit",
        orbit_radius = 34,
        orbit_speed = 3.2,
        orbit_ticks = 100,
        then_explode = true,
      },
    },
  },
  mine_deployable = {
    gravity = 1,
    persist = true,
    drown = false,
    grab = "object",
    origin = "center",
    hp = 0,
    planter_ignore_ticks = 20,
    body = { physics = "mine", layer = "object", shape = "missile", hits = { land = true, worms = true, objects = true }, hit_by = "all" },
  },
  prop = {
    gravity = 1,
    persist = true,
    drown = false,
    grab = false,
    origin = "bottom",
    hp = 80,
    body = { layer = "object", shape = "worm", hits = { land = true, objects = true }, hit_by = "all", mask = true },
  },
  missile = {
    gravity = 1,
    persist = false,
    drown = true,
    grab = "projectile",
    origin = "center",
    hp = 0,
    body = { physics = "mine", layer = "missile", shape = "missile", hits = { land = true, worms = true, objects = true, crates = true, mines = true }, hit_by = "all" },
    bounce = { restitution = 0.65, friction = 0.93, max = 0, sides = 15 },
  },
  grenade = {
    gravity = 1,
    persist = false,
    drown = true,
    grab = "projectile",
    origin = "center",
    hp = 0,
    fuse_ms = 3000,
    body = { physics = "mine", layer = "missile", shape = "missile", hits = { land = true, objects = true }, hit_by = "all" },
    bounce = { restitution = 0.55, friction = 0.90, max = 0, sides = 15 },
    explode = { damage = 50, push = 5, id = 100 },
  },
  mine = {
    gravity = 1,
    persist = true,
    drown = false,
    grab = "object",
    origin = "center",
    hp = 0,
    fuse_ms = 0,
    body = { physics = "mine", layer = "object", shape = "missile", hits = { land = true, objects = true }, hit_by = "all" },
    bounce = { restitution = 0.25, friction = 0.85, max = 0, sides = 15 },
    explode = { damage = 45, push = 5, id = 100 },
  },
  burning_sheep = {
    gravity = 1,
    persist = false,
    drown = true,
    grab = "projectile",
    origin = "center",
    hp = 0,
    fuse_ms = 9000,
    body = { physics = "mine", layer = "missile", shape = "missile", hits = { land = true, objects = true, worms = true }, hit_by = "all" },
    bounce = { restitution = 0.50, friction = 0.30, max = 2, sides = 15 },
    explode = { damage = 50, push = 5, id = 100, fire = { count = 8, duration = 4000, up_power = 100, damage = 20 } },
  },
  dud_mine = {
    gravity = 1,
    persist = true,
    drown = false,
    grab = "object",
    origin = "center",
    hp = 0,
    armed = false,
    body = { physics = "mine", layer = "object", shape = "missile", hits = { land = true, objects = true }, hit_by = "all" },
    bounce = { restitution = 0.25, friction = 0.85, max = 0, sides = 15 },
  },
}

local ACTORS = {}
local ACTOR_IDS = {}
local BRUSHES = {}
local DRAW_HOOKED = false
local REGISTERED_STOCK_SPRITES = {}

local function clone_val(v)
  if type(v) ~= "table" then return v end
  local out = {}
  for k, item in next, v do
    out[k] = clone_val(item)
  end
  return out
end

local function deep_merge(base, patch)
  if type(patch) ~= "table" then return clone_val(base) end
  local out = type(base) == "table" and clone_val(base) or {}
  for k, v in next, patch do
    if type(v) == "table" and type(out[k]) == "table" then
      out[k] = deep_merge(out[k], v)
    else
      out[k] = clone_val(v)
    end
  end
  return out
end

function M.preset(name)
  local p = PRESETS[name]
  if not p then return nil end
  return clone_val(p)
end

function M.extend(base, patch)
  local b = type(base) == "string" and (M.preset(base) or {}) or (type(base) == "table" and base or {})
  return deep_merge(b, patch)
end

function M.state(a_or_id)
  if type(a_or_id) == "number" then return ACTORS[a_or_id] end
  if a_or_id ~= nil and a_or_id.id ~= nil then return ACTORS[a_or_id.id] end
  return nil
end

local function is_stock_sprite_name(s)
  if type(s) ~= "string" or s == "" then return false end
  if string.find(s, "/", 1, true) or string.find(s, "\\", 1, true) then return false end
  if string.find(s, ".", 1, true) then return false end
  return true
end

-- Collect bare Gfx.dir sprite names from spec.art.states and pre-load via wa.assets.load.
-- Safe inside component install(ctx).
function M.register_assets(spec)
  if type(spec) ~= "table" then return end
  local art = type(spec.art) == "table" and spec.art or nil
  if not art then return end
  local list = {}
  local seen = {}
  local function add_name(s)
    if is_stock_sprite_name(s) and not seen[s] and not REGISTERED_STOCK_SPRITES[s] then
      seen[s] = true
      REGISTERED_STOCK_SPRITES[s] = true
      list[#list + 1] = s
    end
  end
  if is_stock_sprite_name(spec.sprite) then add_name(spec.sprite) end
  if type(art.states) == "table" then
    for _, st in next, art.states do
      if type(st) == "string" then
        add_name(st)
      elseif type(st) == "table" then
        add_name(st.sprite or st.sheet)
      end
    end
  end
  if #list > 0 and wa and wa.assets and wa.assets.load then
    wa.assets.load({ wa_sprites = list })
  end
end

local function play_sound(target, snd, priority)
  if not target or not wa or not wa.sound or not wa.sound.play then return end
  if snd == nil or snd == 0 or snd == "" or snd == false then return end
  local path = type(snd) == "table" and (snd.path or snd.id) or snd
  local prio = type(snd) == "table" and (tonumber(snd.priority) or priority or 8) or (priority or 8)
  if type(path) == "number" and path > 0 then
    wa.sound.play(target, path, prio)
  elseif type(path) == "string" and path ~= "" then
    wa.sound.play(target, path, prio)
  end
end

local function rand_range(r, def_lo, def_hi)
  if type(r) == "number" then return math.max(0, math.floor(r)) end
  if type(r) == "table" then
    local lo = math.floor(tonumber(r.min or r[1] or def_lo) or def_lo)
    local hi = math.floor(tonumber(r.max or r[2] or lo) or lo)
    if hi < lo then hi = lo end
    if lo == hi then return lo end
    return wa.random(lo, hi)
  end
  if def_hi and def_hi > def_lo then return wa.random(def_lo, def_hi) end
  return def_lo
end

local function clamp(v, lo, hi)
  if v < lo then return lo end
  if v > hi then return hi end
  return v
end

local function short_arc(cur_deg, target_deg)
  return (target_deg - cur_deg + 180) % 360 - 180
end

local function normalize_art_state(entry, fallback)
  if type(entry) == "string" then
    return {
      sprite = entry,
      frames = fallback.frames,
      fps = fallback.fps,
      scale = fallback.scale,
    }
  elseif type(entry) == "table" then
    return {
      sprite = entry.sprite or entry.sheet or fallback.sprite,
      frames = math.max(1, math.floor(tonumber(entry.frames) or fallback.frames or 1)),
      fps = math.max(1, tonumber(entry.fps) or fallback.fps or 12),
      scale = tonumber(entry.scale) or fallback.scale or 1,
      width = tonumber(entry.width),
      height = tonumber(entry.height),
      loop = entry.loop,
    }
  end
  return nil
end

local function art_uses_lua_draw(spec)
  if type(spec.art) ~= "table" then return false end
  local art = spec.art
  if type(art.states) == "table" and next(art.states) ~= nil then return true end
  if art.rot and art.rot ~= "upright" then return true end
  if art.turn_rate ~= nil and (tonumber(art.turn_rate) or 1.0) < 0.999 then return true end
  return false
end

local function get_brush(sprite)
  local b = BRUSHES[sprite]
  if b ~= nil then return b end
  if not wa or not wa.draw or not wa.draw.brush then return nil end
  b = wa.draw.brush({ sprite = sprite })
  BRUSHES[sprite] = b
  return b
end

local function ensure_draw_hook()
  if DRAW_HOOKED or not wa or not wa.on or not wa.on.draw then return end
  DRAW_HOOKED = true
  wa.on.draw(function()
    local now = (wa.world and wa.world.frame and wa.world.frame()) or 0
    for i = 1, #ACTOR_IDS do
      local id = ACTOR_IDS[i]
      local st = ACTORS[id]
      if st and not st.done and st.draw_art and st.actor and st.actor.alive ~= false then
        local a = st.actor
        local da = st.draw_art
        local mode = st.ai_state or "idle"
        local ast = da.states[mode]
        if not ast then
          if mode == "chase" or mode == "orbit" or mode == "dive" or mode == "alert" then
            ast = da.states.angry or da.states.chase or da.states.fly or da.states.walk or da.states.idle
          elseif mode == "jump" then
            ast = da.states.jump or da.states.walk or da.states.idle
          elseif mode == "walk" or mode == "fly" then
            ast = da.states[mode] or da.states.idle
          elseif mode == "hurt" then
            ast = da.states.hurt or da.states.idle
          else
            ast = da.states.idle
          end
        end
        ast = ast or da.fallback
        if ast and type(ast.sprite) == "string" and ast.sprite ~= "" then
          local brush = get_brush(ast.sprite)
          if brush then
            local frames = math.max(1, ast.frames or 1)
            local fps = math.max(1, ast.fps or 12)
            local elapsed = math.max(0, now - (st.anim_start or 0))
            local frame = 0
            if frames > 1 then
              local raw = math.floor((elapsed / 50) * fps)
              local do_loop = ast.loop ~= nil and ast.loop or (mode ~= "jump")
              frame = not do_loop and math.min(frames - 1, raw) or (raw % frames)
            end
            local sc = (ast.scale or 1) * (st.spec.scale or 1)
            local bw = (ast.width or brush.width or st.spec.cell_w or 60) * sc
            local bh = (ast.height or brush.height or st.spec.cell_h or 60) * sc
            local facing = st.facing < 0 and -1 or 1
            local faces_left
            if type(ast.faces_left) == "boolean" then
              faces_left = ast.faces_left
            elseif type(da.faces_left) == "boolean" then
              faces_left = da.faces_left
            else
              faces_left = is_stock_sprite_name(ast.sprite)
            end
            local draw_sign = faces_left and -facing or facing
            local col = 0xFFFFFFFF
            if st.tint then
              col = 0xFF000000 + st.tint
            end
            local drawn_deg = st.angle or 0
            if da.rot == "roam" and facing < 0 then
              drawn_deg = -drawn_deg
            elseif da.rot == "direction" and facing < 0 then
              drawn_deg = 180 - drawn_deg
            end
            local oy = tonumber(ast.offset_y or da.offset_y) or 0
            if oy == 0 and da.origin == "bottom" and not is_stock_sprite_name(ast.sprite) then
              oy = -(bh * 0.5)
            end
            brush:box(a.x or 0, (a.y or 0) + oy, bw * draw_sign, bh, drawn_deg * DEG_TO_RAD, frame, col)
          end
        end
      end
    end
  end)
end

local function unregister_actor(id)
  local st = ACTORS[id]
  if not st then return end
  ACTORS[id] = nil
  for i = #ACTOR_IDS, 1, -1 do
    if ACTOR_IDS[i] == id then
      ACTOR_IDS[i] = ACTOR_IDS[#ACTOR_IDS]
      ACTOR_IDS[#ACTOR_IDS] = nil
      break
    end
  end
end

local function actor_die(a, st)
  if not st or st.done then return end
  st.done = true
  local spec = st.spec
  local x, y = a.x or 0, a.y or 0
  local owner = (st.owner and st.owner ~= "none") and st.owner or a
  local snd = type(spec.sounds) == "table" and spec.sounds.die or nil
  play_sound(a, snd, 9)
  if type(spec.on_die) == "function" then
    pcall(spec.on_die, a, st)
  end
  local exp = spec.explode
  if type(spec.on_explode_fx) == "function" then
    pcall(spec.on_explode_fx, x, y, a, owner)
  elseif type(exp) == "table" and exp.damage and exp.damage > 0 then
    if exp.native and a.explode then
      pcall(a.explode, a, { damage = exp.damage, id = exp.id or 100 })
    elseif wa and wa.world and wa.world.explode then
      pcall(wa.world.explode, {
        x = x,
        y = y,
        owner = owner,
        damage = exp.damage,
        id = exp.id or 100,
      })
    elseif a.explode then
      pcall(a.explode, a, { damage = exp.damage, id = exp.id or 100 })
    end
  end
  if type(exp) == "table" and type(exp.fire) == "table" and wa and wa.fire and wa.fire.spawn then
    local fire = exp.fire
    pcall(wa.fire.spawn, {
      owner = a,
      x = x,
      y = y,
      count = fire.count or 8,
      duration = fire.duration or 4000,
      up_power = fire.up_power or 100,
      damage = fire.damage or 20,
    })
  end
  unregister_actor(a.id)
  if a.remove then pcall(a.remove, a) end
end

local function worm_by_id(id)
  if id == nil or not wa.worms or not wa.worms.all then return nil end
  local worms = wa.worms.all()
  for i = 1, #worms do
    if worms[i].id == id then return worms[i] end
  end
  return nil
end

local function has_los(x1, y1, x2, y2)
  if not wa.world or not wa.world.trace then return true end
  local hit = wa.world.trace({ x1 = x1, y1 = y1, x2 = x2, y2 = y2, land = true })
  return not (hit and hit.hit)
end

local function worm_moved(w, st)
  if w.state ~= nil and MOVING_WORM_STATES[w.state] then return true end
  if math.abs(w.vx or 0) > 0.05 or math.abs(w.vy or 0) > 0.05 then return true end
  if st and st.seen_worms then
    local prev = st.seen_worms[w.id]
    local wx, wy = w.x or 0, w.y or 0
    st.seen_worms[w.id] = { x = wx, y = wy }
    if prev then
      local dx, dy = wx - prev.x, wy - prev.y
      if dx * dx + dy * dy >= 1.0 then return true end
    end
  end
  return false
end

local function ai_active(st)
  local ai = st.ai
  if not ai or ai.mode == "none" or not ai.mode then return false end
  local gate = ai.active_on or "always"
  if gate == "always" then return true end
  local owner = st.owner
  if gate == "enemy_turn" then
    return not (owner and owner ~= "none" and owner.turn == true)
  elseif gate == "own_turn" then
    return owner and owner ~= "none" and owner.turn == true
  elseif gate == "after_retreat" then
    if st.armed_retreat then return true end
    if not owner or owner == "none" or owner.turn ~= true then
      st.armed_retreat = true
      return true
    end
    return false
  end
  return true
end

local function pick_dir(kind, right_bias)
  if kind == "left" then return -1 end
  if kind == "right" then return 1 end
  if kind == "weighted" then
    local bias = clamp(tonumber(right_bias) or 50, 0, 100)
    return wa.random(1, 100) <= bias and 1 or -1
  end
  return wa.random(0, 1) == 0 and -1 or 1
end

local function pick_dir_y(kind, up_bias)
  if kind == "up" then return -1 end
  if kind == "down" then return 1 end
  if kind == "hover" then return 0 end
  if kind == "weighted" then
    local bias = clamp(tonumber(up_bias) or 50, 0, 100)
    return wa.random(1, 100) <= bias and -1 or 1
  end
  local r = wa.random(-1, 1)
  return r
end

local function set_ai_state(st, next_state, now)
  if st.ai_state == next_state then return end
  st.ai_state = next_state
  st.anim_start = now
end

local function object_blocked(a, st, x, y)
  if not (wa and wa.world and wa.world.collides) then return false end
  local body = st and st.spec and st.spec.body
  local hits = type(body) == "table" and type(body.hits) == "table" and body.hits or nil
  if not hits then return false end
  local with_list = {}
  if hits.objects then with_list[#with_list + 1] = "oil" end
  if hits.crates then with_list[#with_list + 1] = "crates" end
  if hits.mines then with_list[#with_list + 1] = "mines" end
  if #with_list == 0 then return false end
  local ok, hit = pcall(wa.world.collides, {
    x = x,
    y = y,
    radius = 7,
    with = with_list,
    ignore = a and { a } or nil,
  })
  return ok and hit == true
end

local function can_fit(a, x, y, st)
  if a.fits and not a:fits(x, y) then
    return false
  elseif not a.fits and wa and wa.land and wa.land.solid and wa.land.solid(x, y) then
    return false
  end
  if st and object_blocked(a, st, x, y) then
    return false
  end
  return true
end

local function is_grounded(a, ax, ay, st, now)
  if math.abs(a.vy or 0) > 0.5 then
    return false
  end
  if a.fits and not a:fits(ax, ay + 2) then
    return true
  end
  if a.on_feet and a:on_feet() == true then
    return true
  end
  if st and st.contact_support_frame and now ~= nil and (now - st.contact_support_frame) <= 2 then
    return true
  end
  if st and object_blocked(a, st, ax, ay + 4) then
    return true
  end
  if not a.fits and wa and wa.land and wa.land.solid then
    return wa.land.solid(ax, ay + 12) == true
  end
  return false
end

local function move_actor_to(a, nx, ny, dir)
  if a.warp then
    a:warp({ x = nx, y = ny, vx = 0, vy = 0, facing = dir })
  else
    a.x = nx
    a.y = ny
    a.vx = 0
    a.vy = 0
    a.facing = dir
  end
end

local function jump_vel(ai, dir, is_edge)
  local ang_deg = is_edge and tonumber(ai.edge_jump_angle_deg) or tonumber(ai.jump_angle_deg)
  local spd = is_edge and tonumber(ai.edge_jump_speed) or tonumber(ai.jump_speed)
  if spd ~= nil and spd > 0 then
    local rad = (ang_deg or 25) * DEG_TO_RAD
    return wa.math.sin(rad) * spd * dir, -wa.math.cos(rad) * spd
  end
  if is_edge and (ai.edge_jump_vx ~= nil or ai.edge_jump_vy ~= nil) then
    return (tonumber(ai.edge_jump_vx) or 2.0) * dir, tonumber(ai.edge_jump_vy) or -4.8
  end
  return (tonumber(ai.jump_vx) or 2.0) * dir, tonumber(ai.jump_vy) or -4.8
end

local function step_walk(a, st, dir, spd, ai, sounds, now, chasing, target_dy)
  local cx, cy = a.x or 0, a.y or 0
  local step_dx = clamp(tonumber(spd) or 2.0, 0.25, 6)
  local step_h = math.max(1, math.floor(tonumber(ai.step_height) or 4))
  local sub = math.max(1, math.ceil(step_dx))
  local sub_dx = (dir * step_dx) / sub
  local water_y = (wa.world and wa.world.water and wa.world.water()) or 99999

  for _ = 1, sub do
    local nx = cx + sub_dx
    if not can_fit(a, nx, cy, st) then
      local found_y = nil
      for dy = -1, -step_h, -1 do
        if can_fit(a, nx, cy + dy, st) then
          found_y = cy + dy
          break
        end
      end
      if found_y ~= nil then
        cx, cy = nx, found_y
      else
        if cx ~= (a.x or 0) or cy ~= (a.y or 0) then
          move_actor_to(a, cx, cy, dir)
        end
        local on_wall = ai.on_wall or "turn"
        local ceiling_ok = can_fit(a, cx, cy - 48, st)
        if (on_wall == "jump" or chasing) and (st.jump_cd or 0) <= 0 and ceiling_ok and can_fit(a, nx, cy - 20, st) then
          local jvx, jvy = jump_vel(ai, dir, false)
          a.vx = jvx
          a.vy = jvy
          st.jump_cd = 35
          set_ai_state(st, "jump", now)
          play_sound(a, sounds.jump, 7)
        elseif on_wall == "stop" and not chasing then
          st.patrol_phase = "idle"
          st.patrol_left = rand_range(ai.walk_every, 40, 110)
          a.vx = 0
          set_ai_state(st, "idle", now)
        else
          st.facing = -dir
          a.facing = st.facing
        end
        return false
      end
    else
      local grounded_y = nil
      for dy = 1, step_h do
        if not can_fit(a, nx, cy + dy, st) then
          grounded_y = cy + dy - 1
          break
        end
      end
      if grounded_y ~= nil then
        cx, cy = nx, grounded_y
      else
        if not chasing and (cy + 40) >= water_y then
          if cx ~= (a.x or 0) or cy ~= (a.y or 0) then
            move_actor_to(a, cx, cy, dir)
          end
          st.facing = -dir
          a.facing = st.facing
          return false
        end
        local on_wall = ai.on_wall or "turn"
        local ej_spd = tonumber(ai.edge_jump_speed) or 0
        local j_spd = tonumber(ai.jump_speed) or 0
        local ceiling_ok = can_fit(a, cx, cy - 48, st)
        local should_edge_jump = ej_spd > 0
          or (chasing and (target_dy or 0) <= 12)
          or (on_wall == "jump" and j_spd > 0)
        if should_edge_jump and (st.jump_cd or 0) <= 0 and ceiling_ok then
          local use_edge = ej_spd > 0
          local jvx, jvy = jump_vel(ai, dir, use_edge)
          if a.warp then
            a:warp({ x = nx, y = cy, vx = jvx, vy = jvy, facing = dir })
          else
            a.x, a.y, a.vx, a.vy, a.facing = nx, cy, jvx, jvy, dir
          end
          st.jump_cd = 35
          set_ai_state(st, "jump", now)
          play_sound(a, sounds.jump, 7)
          return false
        end
        if a.warp then
          a:warp({ x = nx, y = cy, vx = dir * step_dx, vy = 0, facing = dir })
        else
          a.x, a.y, a.vx, a.vy, a.facing = nx, cy, dir * step_dx, 0, dir
        end
        set_ai_state(st, "jump", now)
        return false
      end
    end
  end

  move_actor_to(a, cx, cy, dir)
  local on_wall = ai.on_wall or "turn"
  if (chasing or on_wall == "jump") and (st.jump_cd or 0) <= 0 then
    if not can_fit(a, cx + dir * 24, cy, st) and can_fit(a, cx + dir * 24, cy - 22, st) and can_fit(a, cx, cy - 48, st) then
      local jvx, jvy = jump_vel(ai, dir, false)
      a.vx = jvx
      a.vy = jvy
      st.jump_cd = 35
      set_ai_state(st, "jump", now)
      play_sound(a, sounds.jump, 7)
      return false
    end
  end
  return true
end

local function update_visual_angle(a, st)
  local da = st.draw_art
  if not da then return end
  local vx = a.vx or 0
  local vy = a.vy or 0
  if vx > 0.12 then
    st.facing = 1
  elseif vx < -0.12 then
    st.facing = -1
  end
  local target_deg = 0
  if da.rot == "direction" then
    if vx ~= 0 or vy ~= 0 then
      target_deg = wa.math.atan(vy, math.abs(vx) + 0.001) * RAD_TO_DEG
    end
  elseif da.rot == "roam" then
    if st.ai_state == "idle" or (st.ai and st.ai.mode == "walk" and st.ai_state ~= "jump") then
      target_deg = 0
    elseif vx ~= 0 or vy ~= 0 then
      local raw = wa.math.atan(vy, math.abs(vx) + 0.001) * RAD_TO_DEG
      local up_lim = math.abs(da.tilt_up or 25)
      local dn_lim = math.abs(da.tilt_down or 25)
      target_deg = clamp(raw, -up_lim, dn_lim)
    end
  end
  st.target_angle = target_deg
  local rate = clamp(tonumber(da.turn_rate) or 1.0, 0.1, 1.0)
  if rate >= 0.999 then
    st.angle = target_deg
  else
    st.angle = (st.angle or 0) + short_arc(st.angle or 0, target_deg) * rate
  end
end

local function step_ai(a, st, now)
  local ai = st.ai
  if not ai or not ai_active(st) then
    set_ai_state(st, "idle", now)
    return
  end

  local aggro = ai.aggro or ai
  local engage = ai.engage or ai
  local sounds = st.spec.sounds or {}
  local ax, ay = a.x or 0, a.y or 0

  if (st.lookout_cd or 0) > 0 then
    st.lookout_cd = st.lookout_cd - 1
  end

  local max_home = tonumber(aggro.max_home_dist) or 0
  local max_chase = tonumber(aggro.max_chase_dist) or 0
  local max_chase_ticks = tonumber(aggro.max_chase_ticks) or 0
  local giveup_cd = tonumber(aggro.giveup_cooldown) or 150
  local rehome_ticks = tonumber(ai.rehome_after_ticks or aggro.rehome_after_ticks) or 0

  -- Validate current target
  local target = worm_by_id(st.target_id)
  if target and ((target.hp or 0) <= 0 or target.visible == false) then
    target = nil
    st.target_id = nil
    st.chase_ticks = 0
    st.orbit_ticks = 0
  end

  -- Check range limits if locked onto target
  if target then
    local dhx, dhy = ax - st.home_x, ay - st.home_y
    local dtx, dty = (target.x or 0) - ax, (target.y or 0) - ay
    local dist_home = math.sqrt(dhx * dhx + dhy * dhy)
    local dist_target = math.sqrt(dtx * dtx + dty * dty)
    st.chase_ticks = (st.chase_ticks or 0) + 1
    if (max_home > 0 and dist_home > max_home)
      or (max_chase > 0 and dist_target > max_chase)
      or (max_chase_ticks > 0 and st.chase_ticks > max_chase_ticks) then
      target = nil
      st.target_id = nil
      st.chase_ticks = 0
      st.orbit_ticks = 0
      st.lookout_cd = giveup_cd
    end
  end

  -- Rehome if stuck far from home for too long without a target
  if not target and rehome_ticks > 0 and max_home > 0 then
    local dhx, dhy = ax - st.home_x, ay - st.home_y
    if dhx * dhx + dhy * dhy > (max_home * 0.85) ^ 2 then
      st.rehome_ticks = (st.rehome_ticks or 0) + 1
      if st.rehome_ticks >= rehome_ticks then
        st.home_x, st.home_y = ax, ay
        st.rehome_ticks = 0
      end
    else
      st.rehome_ticks = 0
    end
  end

  -- Target sensor scan
  local detect_r = tonumber(aggro.detect_radius) or 0
  local sense_every = math.max(1, math.floor(tonumber(aggro.sense_every) or 5))
  if not target and (st.lookout_cd or 0) <= 0 and detect_r > 0 and ((now + (a.id or 0)) % sense_every == 0) then
    local worms = wa.worms and wa.worms.all and wa.worms.all() or {}
    local r2 = detect_r * detect_r
    local best = nil
    local best_d2 = r2 + 1
    local aggro_on = aggro.aggro_on or "always"
    local allow_friend = aggro.friendly_fire == true
    local use_los = aggro.los == true
    for i = 1, #worms do
      local w = worms[i]
      if w and (w.hp or 0) > 0 and w.visible ~= false then
        local enemy = allow_friend or (st.alliance == nil or st.alliance < 0 or w.alliance ~= st.alliance)
        if enemy then
          local dx, dy = (w.x or 0) - ax, (w.y or 0) - ay
          local d2 = dx * dx + dy * dy
          if d2 <= r2 and d2 < best_d2 then
            local ok = false
            if aggro_on == "always" then
              ok = true
            elseif aggro_on == "moved" then
              ok = worm_moved(w, st)
            elseif aggro_on == "turn_owner" then
              ok = w.turn == true
            end
            if ok and (not use_los or has_los(ax, ay, w.x or 0, w.y or 0)) then
              best = w
              best_d2 = d2
            end
          end
        end
      end
    end
    if best then
      st.target_id = best.id
      st.chase_ticks = 0
      st.orbit_ticks = 0
      st.alert_left = math.max(0, math.floor(tonumber(aggro.alert_ticks) or 0))
      target = best
      play_sound(a, sounds.detect, 9)
    end
  end

  -- Alert telegraph pause before moving
  if target and (st.alert_left or 0) > 0 then
    st.alert_left = st.alert_left - 1
    set_ai_state(st, "alert", now)
    if ai.mode == "fly" then
      local damp = clamp(tonumber(ai.damping) or 0.94, 0.5, 1.0)
      a.vx = (a.vx or 0) * damp
      a.vy = (a.vy or 0) * damp
    else
      a.vx = (a.vx or 0) * 0.5
    end
    return
  end

  -- Engagement & pursuit
  if target then
    local tx, ty = target.x or 0, target.y or 0
    local dx, dy = tx - ax, ty - ay
    local dist = math.sqrt(dx * dx + dy * dy)
    local emode = engage.mode or "none"

    if emode == "explode" then
      local trig = tonumber(engage.trigger_radius) or 26
      if dist <= trig then
        actor_die(a, st)
        return
      end
    end

    local chase_every = math.max(1, math.floor(tonumber(sounds.chase_every) or 15))
    if sounds.chase and (st.chase_ticks % chase_every == 1) then
      play_sound(a, sounds.chase, 7)
    end

    if emode == "orbit" and dist <= (tonumber(engage.orbit_radius) or 36) * 1.75 then
      set_ai_state(st, "orbit", now)
      st.orbit_ticks = (st.orbit_ticks or 0) + 1
      local orb_r = tonumber(engage.orbit_radius) or 36
      local orb_spd = tonumber(engage.orbit_speed) or 3.2
      local orb_max = tonumber(engage.orbit_ticks) or 0
      if orb_max > 0 and st.orbit_ticks >= orb_max then
        if engage.then_explode ~= false then
          actor_die(a, st)
          return
        end
        st.target_id = nil
        st.orbit_ticks = 0
        st.lookout_cd = giveup_cd
        return
      end
      local inv = dist > 0.001 and (1 / dist) or 0
      local nx, ny = dx * inv, dy * inv
      local txv, tyv = -ny, nx
      local radial = clamp((dist - orb_r) * 0.08, -1.5, 1.5)
      if ai.mode == "fly" then
        local up_w = tonumber(ai.up_weight) or 0.72
        local dn_w = tonumber(ai.down_weight) or 1.15
        local want_vx = txv * orb_spd + nx * radial * orb_spd
        local want_vy = tyv * orb_spd + ny * radial * orb_spd
        local y_w = want_vy < (a.vy or 0) and up_w or dn_w
        a.vx = (a.vx or 0) * 0.8 + want_vx * 0.2
        a.vy = (a.vy or 0) * 0.8 + want_vy * 0.2 * y_w
      else
        a.vx = (dx >= 0 and 1 or -1) * (tonumber(ai.walk_speed) or 1.8)
        st.facing = dx >= 0 and 1 or -1
      end
      return
    end

    if ai.mode == "walk" then
      if not is_grounded(a, ax, ay, st, now) then
        if st.prev_x ~= nil and math.abs(ax - st.prev_x) < 0.35 and math.abs(ay - st.prev_y) < 0.35 and math.abs(a.vy or 0) < 0.35 then
          st.air_stall_ticks = (st.air_stall_ticks or 0) + 1
          if st.air_stall_ticks >= 4 and (st.jump_cd or 0) <= 0 then
            local jvx, jvy = jump_vel(ai, dx >= 0 and 1 or -1, false)
            a.vx, a.vy = jvx, jvy
            st.jump_cd = 25
            st.air_stall_ticks = 0
            set_ai_state(st, "jump", now)
            play_sound(a, sounds.jump, 7)
          end
        else
          st.air_stall_ticks = 0
          set_ai_state(st, "jump", now)
        end
        st.prev_x, st.prev_y = ax, ay
      else
        st.air_stall_ticks = 0
        st.prev_x, st.prev_y = ax, ay
        local spd = tonumber(ai.chase_speed) or ((tonumber(ai.walk_speed) or 1.2) * 1.35)
        local dir = dx >= 0 and 1 or -1
        st.facing = dir
        if dy < -26 and (st.jump_cd or 0) <= 0 and can_fit(a, ax, ay - 48, st) then
          local jvx, jvy = jump_vel(ai, dir, false)
          a.vx = jvx
          a.vy = jvy
          st.jump_cd = 35
          set_ai_state(st, "jump", now)
          play_sound(a, sounds.jump, 7)
        else
          local stepped = step_walk(a, st, dir, spd, ai, sounds, now, true, dy)
          if stepped then
            set_ai_state(st, "chase", now)
            local walk_snd_every = math.max(1, math.floor(tonumber(sounds.walk_every) or 14))
            if sounds.walk and (now % walk_snd_every == 0) then
              play_sound(a, sounds.walk, 6)
            end
          end
        end
      end
    elseif ai.mode == "fly" then
      local spx = tonumber(ai.chase_speed) or (tonumber(ai.speed_x) or 2.8) * 1.35
      local spy = tonumber(ai.chase_speed) or (tonumber(ai.speed_y) or 2.2) * 1.35
      if emode == "standoff" then
        local smin = tonumber(engage.standoff_min) or 90
        local smax = tonumber(engage.standoff_max) or 160
        if dist >= smin and dist <= smax then
          a.vx = (a.vx or 0) * 0.88
          a.vy = (a.vy or 0) * 0.88
          return
        elseif dist < smin then
          dx, dy = -dx, -dy
        end
      end
      local inv = dist > 0.001 and (1 / dist) or 0
      local want_vx = dx * inv * spx
      local want_vy = dy * inv * spy
      local up_w = tonumber(ai.up_weight) or 0.72
      local dn_w = tonumber(ai.down_weight) or 1.15
      local damp = clamp(tonumber(ai.damping) or 0.94, 0.5, 1.0)
      local accel_y = want_vy < 0 and up_w or dn_w
      a.vx = (a.vx or 0) * damp + want_vx * (1 - damp) * 1.6
      a.vy = (a.vy or 0) * damp + want_vy * (1 - damp) * 1.6 * accel_y
      if dx ~= 0 then st.facing = dx >= 0 and 1 or -1 end
    end
    if (st.jump_cd or 0) > 0 then st.jump_cd = st.jump_cd - 1 end
    return
  end

  if (st.jump_cd or 0) > 0 then st.jump_cd = st.jump_cd - 1 end

  -- Patrol mode (no target)
  if ai.mode == "walk" then
    st.patrol_left = (st.patrol_left or 0) - 1
    if not is_grounded(a, ax, ay, st, now) then
      if st.prev_x ~= nil and math.abs(ax - st.prev_x) < 0.35 and math.abs(ay - st.prev_y) < 0.35 and math.abs(a.vy or 0) < 0.35 then
        st.air_stall_ticks = (st.air_stall_ticks or 0) + 1
        if st.air_stall_ticks >= 4 and (st.jump_cd or 0) <= 0 then
          local jvx, jvy = jump_vel(ai, st.facing or 1, false)
          a.vx, a.vy = jvx, jvy
          st.jump_cd = 25
          st.air_stall_ticks = 0
          set_ai_state(st, "jump", now)
          play_sound(a, sounds.jump, 7)
        end
      else
        st.air_stall_ticks = 0
        set_ai_state(st, "jump", now)
      end
      st.prev_x, st.prev_y = ax, ay
      return
    end
    st.air_stall_ticks = 0
    st.prev_x, st.prev_y = ax, ay
    if st.patrol_phase == "walk" then
      if st.patrol_left <= 0 then
        st.patrol_phase = "idle"
        st.patrol_left = rand_range(ai.walk_every, 40, 110)
        a.vx = 0
        set_ai_state(st, "idle", now)
      else
        local spd = tonumber(ai.walk_speed) or 1.2
        local stepped = step_walk(a, st, st.facing, spd, ai, sounds, now, false, 0)
        if stepped then
          set_ai_state(st, "walk", now)
          local walk_snd_every = math.max(1, math.floor(tonumber(sounds.walk_every) or 16))
          if sounds.walk and (st.patrol_left % walk_snd_every == 0) then
            play_sound(a, sounds.walk, 6)
          end
        end
      end
    else
      if st.patrol_left <= 0 then
        st.patrol_phase = "walk"
        st.patrol_left = rand_range(ai.walk_duration, 30, 90)
        st.facing = pick_dir(ai.direction or "weighted", ai.right_bias)
        a.facing = st.facing
        st.last_x = ax
        st.stuck_checks = 0
        set_ai_state(st, "walk", now)
      else
        a.vx = (a.vx or 0) * 0.5
        set_ai_state(st, "idle", now)
      end
    end
  elseif ai.mode == "fly" then
    local damp = clamp(tonumber(ai.damping) or 0.94, 0.5, 1.0)
    local up_w = tonumber(ai.up_weight) or 0.72
    local dn_w = tonumber(ai.down_weight) or 1.15
    local spx = tonumber(ai.speed_x) or 2.6
    local spy = tonumber(ai.speed_y) or 2.0
    local water_y = (wa.world and wa.world.water and wa.world.water()) or 99999
    local water_clear = tonumber(ai.water_clearance) or 28

    st.patrol_left = (st.patrol_left or 0) - 1
    if st.patrol_phase == "fly" then
      if st.patrol_left <= 0 then
        st.patrol_phase = "idle"
        st.patrol_left = rand_range(ai.move_every, 20, 60)
        set_ai_state(st, "idle", now)
      else
        set_ai_state(st, "fly", now)
        local dx_dir = st.fly_dir_x or 1
        local dy_dir = st.fly_dir_y or 0
        -- Pull gently back toward home_x/home_y if outside max_home
        if max_home > 0 then
          local dhx, dhy = st.home_x - ax, st.home_y - ay
          if dhx * dhx + dhy * dhy > (max_home * 0.85) ^ 2 then
            dx_dir = dhx >= 0 and 1 or -1
            dy_dir = dhy >= 0 and 1 or -1
          end
        end
        local want_vx = dx_dir * spx
        local want_vy = dy_dir * spy
        if ay > water_y - water_clear then
          want_vy = -math.abs(spy)
        end
        local y_w = want_vy < 0 and up_w or dn_w
        a.vx = (a.vx or 0) * damp + want_vx * (1 - damp) * 1.4
        a.vy = (a.vy or 0) * damp + want_vy * (1 - damp) * 1.4 * y_w
        if dx_dir ~= 0 then st.facing = dx_dir end
      end
    else
      if st.patrol_left <= 0 then
        st.patrol_phase = "fly"
        st.patrol_left = rand_range(ai.move_duration, 30, 70)
        st.fly_dir_x = pick_dir(ai.dir_x or ai.direction or "weighted", ai.right_bias)
        st.fly_dir_y = pick_dir_y(ai.dir_y or "weighted", ai.up_bias)
        st.facing = st.fly_dir_x
        set_ai_state(st, "fly", now)
      else
        set_ai_state(st, "idle", now)
        a.vx = (a.vx or 0) * damp
        local bob = tonumber(ai.hover_bob) or 0.3
        local bob_vy = bob > 0 and (wa.math.sin(now * 0.14) * bob) or 0
        if ay > water_y - water_clear then
          bob_vy = -1.0
        end
        a.vy = (a.vy or 0) * damp + bob_vy * 0.25
      end
    end
  end
end

local function unit_dir_from_ev(ev)
  local w = ev and ev.worm
  if ev and ev.vx ~= nil and ev.vy ~= nil then
    local len = math.sqrt(ev.vx * ev.vx + ev.vy * ev.vy)
    if len > 0.0001 then return ev.vx / len, ev.vy / len end
  end
  local aim = (w and w.aim) or 0.5
  local ang = (1 - aim) * PI
  if w and (w.facing or 1) < 0 then ang = TWO_PI - ang end
  return wa.math.sin(ang), -wa.math.cos(ang)
end

-- Deterministic PX CheckSpawnPoint port: expands concentric rings around
-- (spawn_x, spawn_y), testing the actor's exact hitbox (`a:fits`) and terrain
-- line of sight from (origin_x, origin_y) so actors never spawn inside land or
-- teleport across a thin wall.
function M.check_spawn_point(a, spawn_x, spawn_y, origin_x, origin_y, step_radius, radius_limit)
  local sx = tonumber(spawn_x) or 0
  local sy = tonumber(spawn_y) or 0
  local ox = origin_x ~= nil and tonumber(origin_x) or sx
  local oy = origin_y ~= nil and tonumber(origin_y) or sy
  local check_los = origin_x ~= nil and origin_y ~= nil
  local step_r = math.max(1, tonumber(step_radius) or 4)
  local limit = math.max(0, tonumber(radius_limit) or 36)

  local function pos_fits(tx, ty)
    if a and a.fits then
      return a:fits(tx, ty) == true
    end
    if wa and wa.land and wa.land.solid then
      return wa.land.solid(tx, ty) ~= true
    end
    return true
  end

  local function los_clear(tx, ty)
    if not check_los then return true end
    if tx == ox and ty == oy then return true end
    if wa and wa.land and wa.land.trace then
      return wa.land.trace(ox, oy, tx, ty) == nil
    end
    if wa and wa.world and wa.world.trace then
      return wa.world.trace({ x0 = ox, y0 = oy, x1 = tx, y1 = ty, radius = 0, with = { "terrain" } }) == nil
    end
    return true
  end

  local search_r = 0
  while search_r <= limit do
    local deg_step = search_r == 0 and 360 or math.max(15, math.floor(360 / math.max(1, search_r / 2)))
    local deg = 0
    while deg < 360 do
      local rad = deg * DEG_TO_RAD
      local tx = math.floor(sx + search_r * wa.math.cos(rad) + 0.5)
      local ty = math.floor(sy + search_r * wa.math.sin(rad) + 0.5)
      if pos_fits(tx, ty) and los_clear(tx, ty) then
        return true, tx, ty
      end
      deg = deg + deg_step
    end
    search_r = search_r + step_r
  end

  return false, sx, sy
end

function M.spawn(spec, ev)
  if type(spec) ~= "table" then return nil end
  local cfg = spec.preset and M.extend(spec.preset, spec) or clone_val(spec)
  ev = ev or {}
  local w = ev.worm or (cfg.owner ~= "none" and cfg.owner) or nil
  local now = (wa.world and wa.world.frame and wa.world.frame()) or 0

  local dx, dy = unit_dir_from_ev(ev)
  local off = type(cfg.offset) == "table" and cfg.offset or {}
  local standoff = tonumber(cfg.standoff) or 0
  local sx = ev.x or (w and w.x) or cfg.x or 0
  local sy = ev.y or (w and w.y) or cfg.y or 0
  sx = sx + (tonumber(off.x) or 0) + standoff * dx
  sy = sy + (tonumber(off.y) or 0) + standoff * dy

  local spd = tonumber(cfg.speed) or 0
  if cfg.scale_by_power and ev.power ~= nil then
    spd = spd * (tonumber(ev.power) or 1)
  end
  local vx = ev.vx ~= nil and cfg.speed == nil and ev.vx or (spd * dx)
  local vy = ev.vy ~= nil and cfg.speed == nil and ev.vy or (spd * dy)

  local draw_art = nil
  if art_uses_lua_draw(cfg) then
    local base_fb = {
      sprite = cfg.sprite,
      frames = math.max(1, math.floor(tonumber(cfg.frames) or 1)),
      fps = math.max(1, tonumber(cfg.fps) or 12),
      scale = tonumber(cfg.scale) or 1,
      loop = cfg.loop ~= false,
    }
    local mapped_states = {}
    if type(cfg.art.states) == "table" then
      for k, sspec in next, cfg.art.states do
        mapped_states[k] = normalize_art_state(sspec, base_fb)
      end
    end
    draw_art = {
      rot = cfg.art.rot or "upright",
      turn_rate = tonumber(cfg.art.turn_rate) or 1.0,
      tilt_up = tonumber(cfg.art.tilt_up) or 25,
      tilt_down = tonumber(cfg.art.tilt_down) or 25,
      origin = cfg.origin or "center",
      faces_left = cfg.art.faces_left,
      offset_y = tonumber(cfg.art.offset_y),
      states = mapped_states,
      fallback = base_fb,
    }
    ensure_draw_hook()
  end

  local st = {
    spec = cfg,
    owner = w or "none",
    alliance = (w and w.alliance ~= nil) and w.alliance or -1,
    hp = math.max(0, math.floor(tonumber(cfg.hp) or 0)),
    max_hp = math.max(0, math.floor(tonumber(cfg.hp) or 0)),
    done = false,
    spawn_frame = now,
    home_x = sx,
    home_y = sy,
    facing = (w and w.facing) or (dx < 0 and -1 or 1),
    angle = 0,
    target_angle = 0,
    ai = type(cfg.ai) == "table" and cfg.ai or nil,
    ai_state = "idle",
    patrol_phase = "idle",
    patrol_left = rand_range(cfg.ai and (cfg.ai.walk_every or cfg.ai.move_every), 15, 45),
    anim_start = now,
    seen_worms = {},
    draw_art = draw_art,
    tint = nil,
    bounces = 0,
    fuse_deadline = (tonumber(cfg.fuse_ms) or 0) > 0 and (now + math.ceil(tonumber(cfg.fuse_ms) / 20)) or nil,
    life_deadline = (tonumber(cfg.lifetime_ticks) or 0) > 0 and (now + math.floor(tonumber(cfg.lifetime_ticks))) or nil,
  }
  if cfg.team_tint and st.alliance >= 0 and M.TEAM_TINTS[st.alliance] then
    st.tint = M.TEAM_TINTS[st.alliance]
  end

  local spawn_sprite = false
  if not draw_art and cfg.sprite ~= nil then
    spawn_sprite = cfg.sprite
  end

  local spawn_spec = {
    x = sx,
    y = sy,
    vx = vx,
    vy = vy,
    sprite = spawn_sprite,
    frames = cfg.frames,
    fps = cfg.fps,
    loop = cfg.loop,
    origin = cfg.origin or "center",
    scale = cfg.scale,
    facing = st.facing,
    gravity = cfg.gravity ~= nil and cfg.gravity or 1,
    persist = cfg.persist == true,
    drown = cfg.drown ~= false,
    grab = cfg.grab ~= nil and cfg.grab or "object",
    owner = w or "none",
    body = cfg.body,
    on = {},
  }

  local sounds = cfg.sounds or {}
  local ignore_ticks = cfg.planter_ignore == false
    and 0
    or math.max(0, math.floor(tonumber(cfg.planter_ignore_ticks) or (cfg.planter_ignore and 20 or 0)))
  local ignore_until = ignore_ticks > 0 and (now + ignore_ticks) or 0

  spawn_spec.on.hit = function(a, hit)
    if st.done then return end
    play_sound(a, sounds.hurt, 8)
    if st.ai then
      local agg = st.ai.aggro or st.ai
      if agg.aggro_on == "damaged" and hit and hit.attacker then
        st.target_id = hit.attacker.id
      end
    end
    if st.max_hp > 0 and hit and (tonumber(hit.damage) or 0) > 0 then
      st.hp = st.hp - math.floor(tonumber(hit.damage) or 0)
      if st.hp <= 0 then
        actor_die(a, st)
      end
    elseif cfg.explode_on_hit then
      actor_die(a, st)
    end
    if type(cfg.on_hit) == "function" and not st.done then
      cfg.on_hit(a, hit, st)
    end
  end

  spawn_spec.on.touched = function(a, other)
    if st.done then return end
    if type(cfg.on_touched) == "function" then
      cfg.on_touched(a, other, st)
    end
  end

  spawn_spec.on.contact = function(a, cev)
    if st.done then return end
    if cev and (cev.ny or 0) < -0.25 then
      st.contact_support_frame = (wa.world and wa.world.frame and wa.world.frame()) or now
    end
    if st.ai and st.ai.mode == "walk" and math.abs((cev and cev.nx) or 0) > 0.5 then
      if st.ai.on_wall == "jump" and (st.jump_cd or 0) <= 0 and can_fit(a, a.x or 0, (a.y or 0) - 48, st) then
        local jvx, jvy = jump_vel(st.ai, st.facing, false)
        a.vx = jvx
        a.vy = jvy
        st.jump_cd = 35
        set_ai_state(st, "jump", (wa.world and wa.world.frame and wa.world.frame()) or now)
        play_sound(a, sounds.jump, 7)
      elseif st.ai.on_wall == "stop" then
        st.patrol_phase = "idle"
        st.patrol_left = rand_range(st.ai.walk_every, 40, 110)
        a.vx = 0
      else
        st.facing = -st.facing
        a.vx = (tonumber(st.ai.walk_speed) or 1.6) * st.facing
      end
    elseif st.ai and st.ai.mode == "fly" and cev then
      if math.abs(cev.nx or 0) > 0.3 then
        st.fly_dir_x = -(st.fly_dir_x or st.facing)
        a.vx = -(cev.vx or 0) * 0.5
      end
      if math.abs(cev.ny or 0) > 0.3 then
        st.fly_dir_y = cev.ny < 0 and -1 or 1
        a.vy = -(cev.vy or 0) * 0.5
      end
    end

    local bspec = cfg.bounce
    local did_default = false
    local function do_default_bounce()
      if did_default or not bspec then return end
      did_default = true
      if cev and cev.first then st.bounces = (st.bounces or 0) + 1 end
      local max_b = tonumber(bspec.max) or 0
      if max_b > 0 and (st.bounces or 0) >= max_b and type(cfg.explode) == "table" then
        actor_die(a, st)
        return
      end
      local r = tonumber(bspec.restitution) or 0.65
      local f = tonumber(bspec.friction) or 0.93
      if cev and (cev.nx or 0) ~= 0 then
        a.vx = -(cev.vx or 0) * r
        a.vy = (cev.vy or 0) * f
      elseif cev and (cev.ny or 0) ~= 0 then
        a.vy = -(cev.vy or 0) * r
        a.vx = (cev.vx or 0) * f
      end
    end

    if type(cfg.on_contact) == "function" then
      cfg.on_contact(a, cev, do_default_bounce, st)
      if bspec and not did_default and not st.done then
        do_default_bounce()
      end
    elseif bspec then
      do_default_bounce()
    end
  end

  spawn_spec.on.frame = function(a)
    if st.done then return end
    local cur = (wa.world and wa.world.frame and wa.world.frame()) or now
    if st.ignore_until and cur >= st.ignore_until and a.collision_ignore then
      if type(a.collision_ignore) == "function" and st.owner and st.owner ~= "none" then
        pcall(a.collision_ignore, a, st.owner, false)
      else
        a.collision_ignore = false
      end
      st.ignore_until = nil
    end
    if st.fuse_deadline and cur >= st.fuse_deadline then
      actor_die(a, st)
      return
    end
    if st.life_deadline and cur >= st.life_deadline then
      actor_die(a, st)
      return
    end
    if cfg.drown ~= false and wa.world and wa.world.water then
      if (a.y or 0) >= wa.world.water() then
        unregister_actor(a.id)
        if a.remove then a:remove() end
        return
      end
    end
    if st.ai then
      step_ai(a, st, cur)
    elseif cfg.sleep_idle and not st.ignore_until and a.sleep then
      if math.abs(a.vx or 0) < 0.05 and math.abs(a.vy or 0) < 0.05 then
        a:sleep(25, { near = 360 })
      end
    end
    if st.draw_art and not st.done then
      update_visual_angle(a, st)
    end
    if type(cfg.on_frame) == "function" and not st.done then
      cfg.on_frame(a, st, cur)
    end
  end

  if type(cfg.on) == "table" then
    for k, fn in next, cfg.on do
      if spawn_spec.on[k] == nil then spawn_spec.on[k] = fn end
    end
  end

  local a = wa.actors.spawn(spawn_spec)
  if not a then return nil end

  local land_hits_on = type(cfg.body) == "table" and (type(cfg.body.hits) ~= "table" or cfg.body.hits.land ~= false)
  if cfg.check_spawn ~= false and land_hits_on then
    local origin_x = w and w ~= "none" and w.x or nil
    local origin_y = w and w ~= "none" and w.y or nil
    local ok_spot, rx, ry = M.check_spawn_point(
      a,
      sx,
      sy,
      origin_x,
      origin_y,
      cfg.spawn_check_step or 4,
      cfg.spawn_check_limit or 36
    )
    if not ok_spot then
      play_sound(w and w ~= "none" and w or a, cfg.reject_sound or 120, 9)
      local wid = cfg.weapon or (wa and wa._mod)
      if w and w ~= "none" and wid and w.ammo then
        pcall(w.ammo, w, wid, 1)
      end
      if a.remove then pcall(a.remove, a) end
      return nil
    elseif rx ~= sx or ry ~= sy then
      if a.warp then
        a:warp({ x = rx, y = ry, vx = vx, vy = vy, facing = st.facing })
      else
        a.x, a.y, a.vx, a.vy, a.facing = rx, ry, vx, vy, st.facing
      end
      st.home_x = rx
      st.home_y = ry
    end
  end

  if ignore_until > 0 and w and w ~= "none" then
    if type(a.collision_ignore) == "function" then
      pcall(a.collision_ignore, a, w, true)
    else
      a.collision_ignore = w
    end
    st.ignore_until = ignore_until
  end
  if st.tint and a.gfx then
    a:gfx({ tint = st.tint })
  end
  st.actor = a
  ACTORS[a.id] = st
  ACTOR_IDS[#ACTOR_IDS + 1] = a.id

  if type(cfg.on_spawn) == "function" then
    cfg.on_spawn(a, st, ev)
  end

  return a
end

return M
