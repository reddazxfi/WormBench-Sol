# wfws_actor plan

Status: expanded design specification. `wfws_actor.lua` is not implemented yet; `ActorBase` currently emits inline actor helpers from `luaGenerator.ts` until migrated into `wf-lib/wfws_actor`.

## Why this exists

A stock missile has no Lua contact callback. `wa.on.contact` is the worm vtable hook only, and `wa.mines.spawn{ on_contact = ... }` is mine-only. `wa.actors.spawn` is the single engine path that gives native movement, native sweep collision, persistent cross-turn entities, custom hit handling, and contact callbacks with the colliding object, normal, and incoming speed.

Meanwhile, `ActorBase` (`Lua & Bundle Export -> Actor`) currently generates inline `ACTORS`, HP/damage/death, 6-team tinting, planter ignore, lifetime, and FX wiring inside each weapon Lua module. Segmenting that shared runtime into `wf-lib/wfws_actor` keeps generated weapon scripts declarative and unlocks a dedicated actor sprite builder and lockstep AI behaviors that are too heavy to inline per weapon.

`body.physics = "mine"` inherits WA's native mine motion: collision shape, rebound, mass, stepping, scheme friction, settling, body pushes, and positional impact sound. The library must leverage native physics where configured rather than adding a redundant `while trace` integrator loop.

## Goals

- One module, `wf-lib/wfws_actor`, usable directly from `on_fire`, from `wfws_firing.actor`, and from Actor Base generated scripts.
- Unified presets covering both projectile actors (`missile`, `grenade`, `mine`, `burning_sheep`, `dud_mine`) and persistent Actor Base entities (`sentry`, `walker`, `drone`, `mine_deployable`, `prop`).
- Segment inline Actor Base boilerplate (`ACTORS` registry, HP/damage/death, `done` guard, lifetime timer, 6-team `worm.alliance` tinting, planter `collision_ignore`, drown/sleep checks, and Explosion FX / Emitter / Trail / Contact Aura hooks) into `wf-lib/wfws_actor`.
- Dedicated **Actor Sprite Builder** (`art` block inside `wfws_actor`) keyed off the actor's explicit state machine (`idle`, `walk`, `jump`, `fly`, `alert`, `chase`, `orbit`, `attack`, `hurt`) plus general `turn_rate` angle smoothing (also added as opt-in on `wfws_sprite_builder.sb.flight`).
- Configurable locomotion & patrol AI: grounded `walk` AI (wall/ledge turnaround, walk cadence, directional bias) and gravity-free `fly` AI (bee-style heavier upward lift, 2D horizontal/vertical movement & bias, hover bob, water clearance).
- Configurable target lock-on & engagement AI: aggro filters (`always`, `moved`, `turn_owner`, `damaged`), ground walk+jump pursuit or flying pursuit, and engagement behaviors (`explode`, `orbit` with Contact Aura, `dive`, `standoff`).
- Lockstep-safe state: `wa.world.frame()`, `wa.random`, `wa.math.sin/cos/atan`, numeric/`ipairs`/`next` iteration only, no wall clock, no `pairs()`, and no simulation state mutation inside `wa.on.draw`.

## Non-goals

- Reimplementing WA's missile integrator or `wa.world.trace` collision in a Lua loop when native physics handles motion.
- Applying wind to actors (the engine exposes no wind read for actors; leave `wind_pct` out until an API exists).
- Saving actors to disk between matches (`persist = true` means across turn end/cleanup within one match).
- Matching native `bounciness` by guessing without calibration against real grenade and banana records.

## API shape & Runtime Segmentation

```lua
local act = require("wf-lib/wfws_actor")

local a = act.spawn({
  preset = "walker", -- or "sentry", "drone", "mine_deployable", "missile", "grenade", "burning_sheep", etc.
  owner = ev.worm,
  x = x, y = y,
  vx = vx, vy = vy,

  sprite = "sprites/<mod>/actor.png",
  frames = 1,
  fps = 12,
  origin = "bottom",
  team_tint = true, -- standard 6-team palette from worm.alliance

  gravity = 1,
  persist = true,
  drown = true,
  lifetime_ticks = 0,
  hp = 50,
  planter_ignore_ticks = 20,

  art = { ... }, -- optional Actor Sprite Builder state overrides & turn_rate
  ai = { ... },  -- optional walk / fly / aggro / engage AI config
  bounce = { restitution = 0.7, friction = 0.93, max = 0, sides = 15 },
  explode = {
    damage = 50,
    push = 6,
    id = 100,
    fire = { count = 8, duration = 4000, damage = 20 },
  },

  -- Optional hooks (Emitter, Trail, Contact Aura, Explosion FX, custom user hooks)
  on_spawn = function(a, state, ev) ... end,
  on_die = function(a, state) ... end,
  on_collide = function(a, ev, default_bounce) ... end,
}, ev)
```

- `act.spawn(spec, ev)` spawns via `wa.actors.spawn`, registers per-actor state in `ACTORS[a.id]`, applies `team_tint`, planter `collision_ignore`, initial velocity/standoff/offset, and wires lifecycle + AI + callbacks. Returns the actor handle `a`.
- `act.preset(name)` returns a deep copy of a named preset table so weapons can inspect or patch plain data before spawning.
- `act.extend(base, patch)` deep-merges `body`, `bounce`, `explode`, `fire`, `art`, `ai`, and `on`.
- `act.state(a_or_id)` returns the per-actor state (`{ actor, hp, max_hp, alliance, owner, done, ai_state, facing, angle, ... }`).

## Presets

### Persistent Actor Base presets
- `sentry`: static `gravity = 1` or `0`, `persist = true`, `grab = "object"`, optional sleep when idle (`a:sleep`), takes hits via `on.hit`. Ideal base for turrets or mounted emitters.
- `walker`: grounded actor with `body.physics = "mine"` or standard slope stepping, `persist = true`, `ai.mode = "walk"`, pairs cleanly with Contact Aura (`AURA.attach_actor`) and directional walk/jump patrol + pursuit.
- `drone`: gravity-free flying actor (`gravity = 0`, `persist = true`, `body.hits = { land = true, worms = true }`, `grab = "projectile"`), `ai.mode = "fly"` with bee-style weighted lift, hover, orbit, or proximity detonation.
- `mine_deployable`: `body.physics = "mine"`, `gravity = 1`, `persist = true`, `drown = false`, `grab = "object"`, triggers on `on.touched` / `on.hit`.
- `prop`: solid obstacle or platform (`body.layer = "object"`, `body.mask` walk-grid stamping enabled for standing/rope when not using a sprite-shaped body).

### Projectile / Physics presets
- `missile`: flying body, `gravity = 1`, `drown = true`, `persist = false`, `grab = "projectile"`, native mine motion with grenade-like restitution.
- `grenade`: `missile` with a simulation fuse timer (`fuse_ms`) in `on.frame` and lower restitution.
- `mine`: low-restitution persistent mine body (`fuse_ms = 0`), exploding only via `on.touched`, `on.hit`, or custom `on_collide`.
- `burning_sheep`: `missile` with bounce limit (`bounce.max = 2`) and `explode.fire` spawned inside the crater.
- `dud_mine`: `mine` starting with `armed = false`, armable later by script.

## Actor Sprite Builder (`art` block + `turn_rate`)

Because `wfws_actor` runs the actor's own simulation state machine, its sprite builder knows exact actor state without frame-guessing heuristics.

### State-driven art & orientation
- **Explicit states**: `idle`, `walk`, `jump`, `fly`, `alert`, `chase`, `orbit`, `attack`, `hurt`.
- **Per-state strip mapping**: each key can supply `{ sheet, frames, fps, loop, origin, scale, offset }` (falling back to the actor's base `sprite`/`frames`/`fps`). When custom drawing via `wa.draw.quad` or tinting is active, state changes swap sheet/strip cleanly.
- **Facing & mirror**: tracks `facing` (`1 | -1`) from velocity, walk direction, or target vector (with small deadzone around `vx == 0` so sprites do not flicker when settling).
- **Rotation modes (`art.rot`)**:
  - `"upright"`: stays level (`0 deg`), flips horizontally by `facing`.
  - `"direction"`: points along movement vector `(vx, vy)` (with optional `offset_deg`).
  - `"roam"`: bee/sheep-style velocity heading with clamped tilt `{ rest, up, down }` (matching `wfws_sprite_builder`), clamped while walking/grounded and full range while airborne/underwater.
- **Team color tint (`team_tint = true`)**: maps `worm.alliance` (`0..5`) to `{ 0xFF6447, 0x4764FF, 0x47FF64, 0xE6E647, 0xE647E6, 0x47E6E6 }` via `a:gfx{ tint = ... }` (or quad brush vertex color).
- **Native WA stock sprites (`wa_sprites`)**: `art.states` accepts either custom pack PNG paths (`"sprites/<mod>/walk.png"`) or native Gfx.dir sprite names (`"wbrth1"`, `"wwalk"`, `"wjump"`, `"wfall"`, etc.). Calling `actor.register_assets(ACTOR)` inside `install(ctx)` collects any bare stock names and calls `wa.assets.load{ wa_sprites = ... }` so the GPU brush can draw them in full colour.

### Sound States (`sounds`)
Optional sound triggers (stock numeric sound IDs or custom bundle WAV paths declared in `sounds`):
- `detect`: played once when acquiring an enemy target.
- `chase` + `chase_every`: repeated every N ticks (e.g. `15`) while pursuing/orbiting a target.
- `walk` + `walk_every`: repeated every N ticks while grounded walking.
- `jump`: played whenever a grounded actor hops or jumps.
- `hurt`: played when taking damage in `on.hit`.
- `die`: played on death / detonation.

### Smooth Turning Parameter: `turn_rate` (shared concept with `wfws_sprite_builder`)
- `turn_rate` in `0.1 .. 1.0` (default `1.0`).
- `1.0` keeps the current instant snap to target heading (zero behavior change for existing weapons).
- `< 1.0` (e.g., `0.1` heavy turn to `0.5` responsive bank) smoothly interpolates the displayed angle `cur_angle` toward `target_angle` along the shortest angular arc each 50 Hz frame (clamped max step or exponential lerp: `cur = cur + short_arc(cur, target) * turn_rate`).
- **Action item for `wfws_sprite_builder.lua`**: add the exact same opt-in `turn_rate` (default `1.0`) to `sb.flight` so projectile missiles and roaming animals (`anim = "roam"` / `anim = "direction"`) can also turn slowly into steep climbs or homing locks instead of snapping in 1 frame.

## Locomotion & Patrol AI (`ai`)

### 1. Grounded Walk AI (`ai.mode = "walk"`)
Designed for grounded sentries/critters and pairs naturally with **Contact Aura** (`AURA.attach_actor(a, owner)`):

```lua
ai = {
  mode = "walk",
  walk_every = { min = 40, max = 120 },    -- ticks spent standing idle before next walk
  walk_duration = { min = 30, max = 90 },  -- ticks per walk burst
  walk_speed = 1.6,                        -- px/tick horizontal speed
  direction = "weighted",                  -- "left" | "right" | "random" | "weighted"
  right_bias = 70,                         -- percentage (0..100) for "weighted" (e.g. 70 = 30L/70R)
  on_wall = "turn",                        -- "turn" | "jump" | "stop"
  ledge = "fall",                          -- "fall" | "turn" | "jump"
  jump_vx = 2.2,
  jump_vy = -5.5,
}
```

- **Pause / burst cycle**: alternates between `idle` (duration drawn via `wa.random(walk_every.min, walk_every.max)`) and `walk` (`wa.random(walk_duration.min, walk_duration.max)`), applying horizontal step / velocity along slope normals.
- **Wall turnaround**: on horizontal `on.contact` (`math.abs(ev.nx) > 0.5`) or if displacement drops below a stall threshold (`stuck_ticks` while trying to walk), either flips `facing = -facing` (`on_wall = "turn"`), hops up (`on_wall = "jump"`), or stops early (`on_wall = "stop"`).
- **Ledge check (optional)**: probes 1..2 probes ahead below feet via `wa.land.is_solid` (or `wa.world.trace` short downward ray); if empty and `ledge == "turn"`, reverses before walking off cliffs.

### 2. Flying / Hover AI (`ai.mode = "fly"`)
Designed for non-grounded, constantly flying actors (`gravity = 0`):

```lua
ai = {
  mode = "fly",
  move_every = { min = 20, max = 60 },
  move_duration = { min = 30, max = 75 },
  speed_x = 2.8,
  speed_y = 2.0,
  dir_x = "weighted",   -- "left" | "right" | "random" | "weighted"
  right_bias = 50,
  dir_y = "weighted",   -- "up" | "down" | "hover" | "random" | "weighted"
  up_bias = 45,         -- up/down tendency
  -- Bee-style asymmetric lift: climbing is heavier/slower than descending
  up_weight = 0.72,     -- multiplier on upward accel/thrust (< 1.0 = heavier climb)
  down_weight = 1.15,   -- multiplier on downward accel/dive
  damping = 0.94,       -- air drag so turns curve smoothly
  hover_bob = 0.35,     -- subtle sine hover oscillation while idle
  water_clearance = 28, -- minimum px above water level before pulling up
  on_wall = "turn",     -- "turn" | "bounce" | "slide"
}
```

- **Asymmetric Bee Flight**: Gravity stays `0`, while desired `vy` steering scales upward thrust by `up_weight` (heavier) and downward acceleration by `down_weight`, creating natural arcing climbs and snappy descents without falling to the floor when idle.
- **2D Patrol & Boundaries**: Chooses both horizontal (`dir_x`) and vertical (`dir_y`) patrol vectors, reverses the blocked axis on `on.contact` (walls flip X, ceilings/floors flip Y), and injects upward lift whenever `a.y > wa.world.water() - water_clearance`.

## Target Lock-On & Engagement AI (`ai.aggro` / `ai.engage`)

```lua
ai = {
  -- ...patrol config...
  aggro = {
    detect_radius = 235,
    los = true,               -- optional terrain line-of-sight trace before locking
    aggro_on = "moved",       -- "always" | "moved" | "turn_owner" | "damaged"
    move_speed_thresh = 0.4,  -- speed/state check when aggro_on == "moved"
    retarget = true,          -- clear lock if target dies, hides, or leaves leash
    alert_ticks = 15,         -- telegraph pause before charging
    max_home_dist = 410,      -- give up chase if actor strays this far from home_x/home_y
    max_chase_dist = 440,     -- give up chase if target runs this far away
    max_chase_ticks = 150,    -- give up chase after this many ticks in pursuit
    giveup_cooldown = 150,    -- lookout cooldown ticks after giving up a chase
    rehome_after_ticks = 250, -- relocate home_x/home_y if unable to get home after too long (0 = off)
  },
  engage = {
    mode = "orbit",           -- "explode" | "orbit" | "dive" | "standoff"
    trigger_radius = 26,      -- proximity for "explode"
    orbit_radius = 38,        -- circle radius for "orbit" (pairs with Contact Aura)
    orbit_speed = 3.2,
    orbit_ticks = 150,        -- max orbit duration (0 = indefinite)
    then_explode = true,      -- explode when orbit_ticks ends (or target HP reaches 0)
    standoff_min = 90,        -- for ranged/turret "standoff"
    standoff_max = 160,
  },
}
```

- **Target Scan**: Iterates `wa.worms.all()` by numeric index (`for i = 1, #worms`), skips `w.hp <= 0`, invisible worms, and allies (`w.alliance == state.alliance`, when `alliance >= 0`). Checks squared distance `<= detect_radius^2` and optional terrain `wa.world.trace` line-of-sight.
- **Aggro Conditions (`aggro_on`)**:
  - `"always"`: locks immediately when an enemy worm is inside range (+ LOS).
  - `"moved"`: monitors target worm's `w.state` (`walking`, `jumping`, `backflipping`, `firing`, `rope`, etc.) or frame-to-frame delta `(dx, dy)` exceeding `move_speed_thresh` so stationary/hiding worms can avoid detection until they move.
  - `"turn_owner"`: only triggers against the worm currently taking its turn (`w.turn == true`).
  - `"damaged"`: triggers (and switches target) when the actor takes damage in `on.hit`.
- **Pursuit by Locomotion Mode**:
  - Grounded (`mode = "walk"`): steers horizontally toward target's X; if target is above or blocked by a wall (`on_wall`), executes a jump (`jump_vx`, `jump_vy`) scaled toward the target side.
  - Flying (`mode = "fly"`): steers directly toward `(target.x, target.y)` using the bee-style asymmetric thrust/damping model.
- **Engagement Modes (`engage.mode`)**:
  - `"explode"`: detonates (via `explode` block / hooked Explosion FX) once distance `<= trigger_radius`.
  - `"orbit"`: transitions into circular/tangential steering around `target` at `orbit_radius` (`orbit_speed`), applying Contact Aura hits as it sweeps past, then optionally detonates (`then_explode = true`) after `orbit_ticks`.
  - `"dive"`: pauses for `alert_ticks`, locks target snapshot vector, and surges inward until `trigger_radius` or `on.contact`.
  - `"standoff"`: maintains distance band `[standoff_min, standoff_max]` around target, useful for hovering beam/emitter platforms.

## Additional Turn-Based WA AI Recommendations

1. **Turn-Phase Gating (`ai.active_on`)**:
   - Options: `"always"` (default), `"enemy_turn"` (sleeps cleanly during the owner's own turn so you never trigger your own walker/drone before finishing your retreat), `"own_turn"`, or `"after_retreat"` (arms AI only once `owner.turn == false`).
2. **Home Leash & Range Limits (`max_home_dist`, `max_chase_dist`, `rehome_after_ticks`)**:
   - Modeled directly on Keeper Bee (`roaming_bees/lib/bee.lua`): store `{ home_x, home_y }` at spawn, abort chase and apply `giveup_cooldown` if the actor exceeds `max_home_dist` (`ROAM_MAX_DIST_PX`), the target exceeds `max_chase_dist` (`HOMING_MAX_DIST_PX`), or `chase_ticks` exceeds `max_chase_ticks` (`HOMING_MAX_DURATION`). If unable to return home or find nearby roam space for `rehome_after_ticks`, relocate `home_x, home_y` to the actor's current safe position so it never stays stuck forever.
3. **Stuck Detection & Micro-Hop Recovery**:
   - Track `(last_x, last_y)` every 10 frames. If moving state yields `< 1.5 px` displacement for 2 consecutive checks, reverse direction (`walk`/`fly`) or trigger a small hop (`walk`) so critters never vibrate forever against a 3px terrain lip.
4. **Water-Level Awareness**:
   - Read `wa.world.water()` periodically. Walkers with `drown = false` or `ledge = "turn"` can treat `water - margin` as a hazard boundary; fliers automatically bias upward above `water - water_clearance`.
5. **Telegraph Wind-Up (`alert_ticks`)**:
   - Before lunging or exploding on lock-on, enter `"alert"` state for ~10-20 frames with optional `alert_sound` or glow flash. In a turn-based game, readable telegraphs feel much fairer and let players react with Jet Pack / Ninja Rope.
6. **Lockstep Sensor Throttling (`sense_every`)**:
   - Run target distance + LOS raycasts every `5` ticks (`(now + actor_id) % sense_every == 0`) instead of every tick for every worm. Staggering by `actor_id` spreads terrain traces evenly across frames while staying 100% deterministic across peers.

## Flight physics & Bounce response (Projectile Presets)

WA moves the actor because it has `gravity` and a body. Unless an active `ai` steering mode or `drag_per_frame` / `random_motion` is enabled, Lua reads `a.x/a.y/a.vx/a.vy` in callbacks without adding a competing movement step.

- `gravity_pct` maps to `a.gravity = gravity_pct / 100`.
- `speed_pct` is a launch speed multiplier, not per-frame motion.
- `drag_per_frame` is optional and, if used, is applied in `on.frame` as `a.vx = a.vx * (1 - drag)`, `a.vy = a.vy * (1 - drag)`.
- `random_motion` must use `wa.random`, never `math.random`.
- No `wind_pct`: the actor API exposes no wind value to read.

### Bounce response

WA's native mine rebound runs before `on.contact`. The library computes its response from the incoming values so it does not double-apply native friction:

```lua
local function default_bounce(a, ev, spec)
  local r = spec.restitution or 0.65
  local f = spec.friction or 0.93
  if ev.nx ~= 0 then
    a.vx = -ev.vx * r
    a.vy = ev.vy * f
  elseif ev.ny ~= 0 then
    a.vy = -ev.vy * r
    a.vx = ev.vx * f
  end
end
```

- `restitution` is `0..1`. `friction` is `0..1` tangential retention.
- `max` counts only `ev.first` contacts (`0` means unlimited).
- `sides` is the `1 << side` mask matching `bounce.contact_sides` (`15` = all four sides).
- `extra_reverse_pct` (optional native `Bounce +0xBC`) waits on calibration tests before shipping.

## Collision contract

`on.contact` fires when WA stops the actor's own movement (after stock physics, once per obstacle per frame, carrying `ev.surface_nx/ny` on land). `on.touched` fires when another entity runs into the actor.

- Thrown projectiles use `on.contact`.
- Contact mines/walk hazards use `on.touched` (and/or Contact Aura).
- Destructible sentries/drones use `on.hit` (subtracting `hit.damage` from `state.hp`, triggering `on_die` / explosion on `<= 0`).

Every handler that can explode or remove must check and set a single `done` guard in `ACTORS[a.id]` before firing explosions, because a body can receive `on.contact` and `on.touched` (or `on.hit`) on the same tick.

## Explosion, Fire, and Hook Integration

```lua
local function explode(a, spec, state)
  if state.done then return end
  state.done = true
  local x, y = a.x, a.y
  local owner = state.owner or a.owner or a
  if spec.on_explode_fx then
    spec.on_explode_fx(x, y, a, owner)
  elseif spec.damage and spec.damage > 0 then
    wa.world.explode({ x = x, y = y, owner = owner, damage = spec.damage, push = spec.push, id = spec.id or 100 })
  end
  local fire = spec.fire
  if fire then
    wa.fire.spawn({
      owner = a,
      x = x, y = y,
      count = fire.count or 8,
      duration = fire.duration or 4000,
      up_power = fire.up_power or 100,
      damage = fire.damage or 20,
    })
  end
  a:remove()
end
```

Order matters: `wa.world.explode` cuts the crater first, then `wa.fire.spawn` spawns inside it (respecting the engine's 200-fire pool). `fuse_ms` is a simulation deadline (`start_frame + ticks`) checked in `on.frame`.

## Persistence

`persist = true` keeps the actor alive across turn end. A persistent actor with no `ai` and no active timer should minimize `on.frame` work (or use `a:sleep(frames)` for stationary sentries that only react to `on.hit`, noting that sleeping actors do not wake on their own bumps).

## Burning Sheep reference

| Native record | Actor equivalent |
| --- | --- |
| `action = "bounce"` | `body.physics = "mine"` plus `bounce` |
| `bounciness = 50` | `restitution`, calibrated |
| `terrain_keep_speed_pct = 30` | `friction = 0.30` |
| `max_bounces = 2` | `bounce.max = 2`, count only `ev.first` |
| `contact_sides = 15` | `bounce.sides = 15` |
| `extra_reverse_chance_pct = 50` | optional `extra_reverse_pct = 50` |
| `fuse = 9000` | `fuse_ms = 9000` timer |
| `burst = "fire"` and `missile.fire` | `explode.fire` then `wa.fire.spawn` |
| `sprite = 64` | actor `sprite` |
| `trail.*` | `trail` hook integration |

## Editor integration & Phased Rollout

`ActorBaseCard` (`Lua & Bundle Export -> Actor`) already ships in the editor alongside Emitter, Explosion FX, Contact Aura (`handle.attach_actor`), Ribbon Trail, Custom Sounds, and Fire Sequential support.

Recommended implementation phases:
1. **Phase 1 (`wfws_actor` core + Actor Base refactor)**: Ship `spec/lua_sdk/wfws_sdk/lib/wfws_actor.lua` handling `ACTORS`, HP/death/`done` guard, team tint, planter ignore, lifetime, drown check, and hook attachments (`on_spawn`, `on_die`), and migrate `luaGenerator.ts` / `importFeatures.ts` Actor Base output to call `act.spawn(ACTOR, ev)`.
2. **Phase 2 (Actor Sprite Builder + `turn_rate`)**: Add state-based `art` rendering and `turn_rate` (`0.1 .. 1.0`, default `1.0`) to `wfws_actor.lua`, plus matching opt-in `turn_rate` to `wfws_sprite_builder.lua` (`sb.flight`).
3. **Phase 3 (Locomotion AI: `walk` & `fly`)**: Implement `ai.mode = "walk"` (intervals, weighted direction bias, wall/ledge turnaround, jump) and `ai.mode = "fly"` (bee-style `up_weight` / `down_weight`, 2D patrol bias, water clearance, wall/ceiling flip), and add matching UI/generator sections.
4. **Phase 4 (Lock-On Aggro, Orbit, Explode & Turn Extras)**: Add `aggro_on` (`always` / `moved` / `turn_owner` / `damaged`), `engage` (`explode` / `orbit` + Contact Aura / `dive` / `standoff`), `active_on` turn gating, `leash_radius`, and `alert_ticks`.
5. **Phase 5 (Projectile / Bounce Calibration)**: Calibrate `restitution`, `friction`, and `burning_sheep` against native records.

## Tests

1. Drop a `grenade` actor and a stock grenade from the same height on flat land; compare bounce heights, horizontal distance, and rest frame.
2. Repeat on a slope and wall corner at 1, 5, and 20 px/frame; confirm no tunneling.
3. Verify `wfws_actor` `art.turn_rate = 0.2` smoothly rotates from `0 deg` to `90 deg` across ticks, while `turn_rate = 1.0` snaps in 1 frame (same in `wfws_sprite_builder.sb.flight`).
4. Simulate grounded `walk` AI (`right_bias = 70`, `on_wall = "turn"`): confirm pause/walk ranges stay deterministic across runs, direction reflects bias, and wall collision flips `facing`.
5. Simulate `fly` AI (`gravity = 0`, `up_weight < down_weight`): confirm upward climb rate is slower than downward descent, water clearance pulls upward, and 2D patrol reverses off obstacles.
6. Test `aggro_on = "moved"` vs `"always"`: stationary enemy stays ignored while moving enemy triggers pursuit, `orbit` circles at `orbit_radius` with Contact Aura, and `then_explode` triggers exactly once via the `done` guard.
7. Run multi-peer replay tests confirming identical actor IDs, random rolls, bounce counts, and fire/explosion positions, plus `persist = true` through turn end and worm death.
8. Kill/remove an actor inside `on.contact`, `on.touched`, and `on.hit`; confirm no duplicate explosion or callback runs on the removed handle.

## Open questions

- What restitution curve matches `bounciness` 0, 25, 50, 60, and 100?
- How much tangential friction does `body.physics = "mine"` already apply before `on.contact`?
- Does `on.touched` fire reliably for a stationary persistent mine when a worm walks into it, or should proximity/Contact Aura back it up?
- Should `fuse_ms` and `lifetime_ticks` pause while `a:sleep(...)` is active, or count match frames unconditionally?
- Does `persist = true` survive every turn cleanup / sudden-death flood edge case?
