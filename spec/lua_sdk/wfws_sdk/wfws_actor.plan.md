# wfws_actor plan

Status: design only. No `wfws_actor.lua` module is added yet.

## Why this exists

A stock missile has no Lua contact callback. `wa.on.contact` is the worm
vtable hook only. `wa.mines.spawn{ on_contact = ... }` is mine only.
`wa.actors.spawn` is the one path that gives native movement, native sweep
collision, and a callback with the object, normal and incoming speed.

`body.physics = 'mine'` inherits WA's native mine motion: its collision
shape, rebound, mass, stepping, scheme friction, settling, body pushes and
positional impact sound. The library must use that and must not add a second
integrator or a `while trace` loop.

## Goals

- One module, `wf-lib/wfws_actor`, usable from a weapon `on_fire` and from
  `wfws_firing.actor`.
- Presets for the shapes we actually want: `missile`, `grenade`, `mine`,
  `burning_sheep`, `sentry` and `dud_mine`.
- Native flight and collision, with a small Lua layer for restitution,
  tangential friction, bounce limits, fire payloads and custom callbacks.
- A real collision callback: `ev.other`, `ev.nx/ny`, `ev.vx/vy`, `ev.x/y`,
  `ev.first`, `ev.frame`.
- Persistence across turn end for mines and sentries, not just a projectile
  that disappears with the turn.
- Lockstep-safe state: `wa.world.frame()`, `wa.random`, no wall clock, no
  `pairs()` in simulation code.

## Non-goals

- Reimplementing WA's missile integrator in Lua. The engine moves the actor.
- Reimplementing `wa.world.trace` collision in a Lua loop.
- Applying wind to actors. The engine exposes no wind read for actors; do not
  fake it with a constant. Leave `wind_pct` out until an API exists.
- Saving actors to disk between matches. `persist` means through turn end and
  turn cleanup, not through a new match.
- Matching native `bounciness` by guessing. The mapping needs calibration
  against real grenade and banana records.

## API shape

```lua
local act = require('wf-lib/wfws_actor')

local a = act.spawn({
  preset = 'missile',
  owner = worm,
  x = x, y = y,
  vx = vx, vy = vy,
  sprite = 'sprites/<mod>/missile.png',
  bounce = { restitution = 0.7, friction = 0.93, max = 0, sides = 15 },
  explode = {
    damage = 50,
    id = 100,
    fire = { count = 8, duration = 4000, damage = 20 },
  },
  on_collide = function(a, ev, default_bounce)
    if ev.other == 'land' then
      default_bounce()
    else
      a.vx, a.vy = 0, 0
      a:remove()
    end
  end,
})
```

`act.spawn` returns the real actor handle. `act.preset(name)` returns a copy
of a preset table. `act.extend(base, patch)` deep-merges the groups that
matter: `body`, `bounce`, `explode`, `fire`, `on`.

Presets are plain data, not closures, so a weapon can inspect or patch one
before spawning.

## Presets

`missile`: flying body, gravity 1, `drown = true`, `persist = false`,
`grab = 'projectile'`, native mine motion, restitution around a grenade's.

`grenade`: `missile` with a fuse and a lower restitution. The fuse is a
simulation timer in `on.frame`, not a WA field.

`mine`: flying body, gravity 1, `drown = false`, `persist = true`,
`grab = 'object'`, low restitution, no fuse and no proximity trigger by
default. It explodes only through `on_touched`, `on_hit`, or a custom
collision handler.

`burning_sheep`: `missile` with a bounce limit and a fire payload. This is the
actor equivalent of the native Burning Sheep record.

`sentry`: body without gravity, `persist = true`, `grab = 'object'`, takes
hits through `on.hit`, no movement unless its own code calls `a:move`.

`dud_mine`: `mine` with an `armed = false` state. It still has a body, still
takes hits, and can be armed later by a script.

## Flight physics

WA moves the actor because it has `gravity` and a body. The library must read
`a.x/a.y/a.vx/a.vy` in callbacks and never add another movement step.

- `gravity_pct` maps to `a.gravity = gravity_pct / 100`.
- `speed_pct` is a launch speed multiplier, not per-frame motion.
- `drag_per_frame` is optional and, if used, is applied in `on.frame` as
  `a.vx = a.vx * (1 - drag)`, `a.vy = a.vy * (1 - drag)`.
- `random_motion` is optional and must use `wa.random`, never `math.random`.
- No `wind_pct`: the actor API has no wind value to read.

### Bounce response

WA's native mine rebound already runs before `on.contact`. The library
computes its response from the incoming values so it does not double-apply
native friction:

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

`restitution` is 0..1. `friction` is 0..1 and is the tangent retained.
`max` counts only `ev.first` contacts; `0` means no limit, so a projectile with
no fuse needs another remove condition. `sides` is the 1 << side mask that
matches native `bounce.contact_sides`; `15` is all four sides.

`extra_reverse_pct` is optional and is the native `Bounce +0xBC` behaviour:
a percent roll that reverses X and adds or subtracts abs(vy). It needs its
own calibration test; do not ship it until the native output matches.

## Collision contract

`on.contact` is the actor's own movement being stopped by WA. It fires after
stock physics, once per obstacle per frame. On land it also carries
`ev.surface_nx/ny`, the floor normal, which is what a slope bounce needs.
`on.touched` is the other direction, something else running into the actor.
Both are needed:

- A thrown grenade uses `on.contact`.
- A mine that explodes when a worm walks into it uses `on.touched`.
- A sentry that takes a bullet uses `on.hit`.

The library installs one `on.contact` handler and calls the user callback
with a `default_bounce` function. If the user does not call it, the library
calls it at the end. This lets a weapon choose between bounce, stick,
explode, pass through, or a per-object response without duplicating physics.

Every handler that can explode must use a single `done` guard, kept in a
per-actor state table keyed by `a.id`. A body can receive `on.contact` and
`on.touched` for the same frame; without the guard, a burning sheep can spawn
two explosions. `a.alive` is not enough: it stays true until the remove call.

## Explosion and fire payload

The native Burning Sheep gets its fire from `burst = 'fire'` and
`missile.fire`, not from Lua. The actor equivalent is `wa.fire.spawn`:

```lua
local function explode(a, spec)
  local x, y = a.x, a.y
  local owner = a.owner or a
  if spec.damage and spec.damage > 0 then
    wa.world.explode({ x = x, y = y, owner = owner, damage = spec.damage, id = spec.id or 100 })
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

`owner = a` for the fire is deliberate. `wa.fire.spawn` needs a worm or an
actor, not `'none'`; a neutral actor is still a valid parent, and its fire has
no team. For the blast, `a.owner or a` keeps team credit when there is one and
still avoids `'none'`.

Order matters: `wa.world.explode` cuts the crater first, then the fire spawns
inside it. Fire with `damage > 0` spreads and uses the pool; fire with
`damage = 0` is decorative. The 200-fire pool is a hard limit, so a cluster of
burning sheep needs a budget or a delay.

`fuse_ms` is a simulation timer: store the deadline frame at spawn and check
it in `on.frame`. `fuse_ms = 0` means no fuse, which is the mine preset.

## Persistence

`persist = true` is the only persistence the engine gives an actor. It keeps
the actor alive through turn end. Whether it also survives a turn cleanup or a
worm death is a test item below, not an assumption. It does not save the actor
to disk.

A persistent mine should also set `drown = false`, `grab = 'object'`, and
`owner = 'none'` if it must be neutral. A persistent actor with no brain costs
almost nothing; do not add an empty `on.frame` handler.

`a:sleep(frames)` is not for a body that must answer contacts. Own bumps do
not wake it. Use it for a sentry with no work, not for a mine.

## Burning Sheep reference

`D:/Worms Armageddon/WormBench/Mods/wf-lib/px/weapons/burning_sheep_launcher.lua`
is a record-only weapon. It has no Lua movement or collision code. Its fire
comes from the native `burst = 'fire'` and the `missile.fire` group.

| Native record | Actor equivalent |
| --- | --- |
| `action = 'bounce'` | `body.physics = 'mine'` plus `bounce` |
| `bounciness = 50` | `restitution`, calibrated |
| `terrain_keep_speed_pct = 30` | `friction = 0.30` |
| `max_bounces = 2` | `bounce.max = 2`, count only `ev.first` |
| `contact_sides = 15` | `bounce.sides = 15` |
| `extra_reverse_chance_pct = 50` | optional `extra_reverse_pct = 50` |
| `fuse = 9000` | `fuse_ms = 9000` timer |
| `burst = 'fire'` and `missile.fire` | `explode.fire` then `wa.fire.spawn` |
| `sprite = 64` | actor `sprite` |
| `trail.*` | later, through a `wfws_trail` actor path |

The editor already models `action = 'bounce'`, `burst = 'fire'`,
`missile.fire.*` and the bounce group. There is nothing to add for the native
Burning Sheep path. The actor path is the new work.

## Editor integration

`wfws_firing.actor(ev, spec)` already spawns an actor and accepts an `actor`
table. The first integration can simply pass a `wfws_actor` preset through
that table. A generated `fireType = 'actor'` and a Custom Actor tab can wait
until the library and its calibration tests exist.

Later generator shape:

```lua
local act = require('wf-lib/wfws_actor')

function M.on_fire(ev)
  act.spawn({
    preset = 'missile',
    owner = ev.worm,
    x = ev.x, y = ev.y,
    vx = ev.vx, vy = ev.vy,
    bounce = ctx.actor.bounce,
    explode = ctx.actor.explode,
  })
end
```

## Tests

1. Drop a `grenade` actor and a stock grenade from the same height on flat
   land. Compare first bounce height, second bounce height, horizontal
   distance and rest frame.
2. Repeat on a slope and a wall corner. Check the axis normal and that no
   bounce tunnels at 1, 5 and 20 pixels per frame.
3. Compare a `burning_sheep` actor with the native record: bounce count,
   fire count, burn time and crater size.
4. Run a replay with two peers and confirm the same actor ids, bounce count
   and fire positions.
5. Persist a mine through turn end, a worm death and a turn cleanup. Confirm
   it is still there and still has its team.
6. Hit a dud mine with a gun, a blast and a worm touch. Confirm exactly one
   reaction per source and no double explosion.
7. Spawn 20 burning sheep on one frame. Confirm the fire pool cap degrades
   cleanly and does not freeze the turn.
8. Remove an actor inside `on.contact` and inside `on.hit`. Confirm no later
   callback runs on the dead handle.

## Open questions

- What restitution curve matches `bounciness` 0, 25, 50, 60 and 100?
- Does `body.physics = 'mine'` already apply scheme friction to the tangent
  before `on.contact`, and how much of it should the library replace?
- Does `on.touched` fire for a stationary persistent mine when a worm walks
  into it, or is that only for moving bodies?
- Should `fuse_ms` pause while the actor is asleep, or count simulation
  frames only?
- Does `persist` survive a worm death and a turn cleanup in every case, or
  only a normal turn end?
- How should an actor trail be drawn without a stock missile id?
