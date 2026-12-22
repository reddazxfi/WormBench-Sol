"""Run `wfws_actor` against a fake `wa` engine in `lupa`.

Verifies the runtime contracts that `tools/gen_test_pack.ts` WF 95 and WF 96
and the Actor Base Maker rely on:

  1. `actor.register_assets(spec)` collects bare native Gfx.dir `wa_sprites`
     names (`wbrth1`, `wwalk`, `wjump`) into `wa.assets.load{ wa_sprites = ... }`
     while skipping bundle paths (`sprites/...`).
  2. Walk patrol moves in timed bursts, flips direction on wall collision or
     stall (`on_wall = "turn"`), ignores idle enemy worms under `aggro_on =
     "moved"`, locks onto enemy worms once `worm.state = "walking"`, and plays
     `detect`, `walk`, and `chase` sounds.
  3. Fly patrol applies asymmetric lift weights (`up_weight < down_weight`),
     climbs above `wa.world.water() - water_clearance`, enforces `max_home_dist`,
     `max_chase_dist`, `max_chase_ticks`, and `rehome_after_ticks`, and
     executes `orbit` + `then_explode` firing `on_explode_fx` once (`done` guard).
  4. `art.turn_rate < 1.0` smoothly rotates visual heading across ticks instead
     of snapping instantaneously.

    python tools/lua/harness_actor.py
"""
import math
import os
import random
import sys

from lupa import LuaRuntime, lua_type

SDK_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    'spec',
    'lua_sdk',
    'wfws_sdk',
    'lib',
)
ACTOR_LUA = os.path.join(SDK_DIR, 'wfws_actor.lua')
MAP_ACTOR_LUA = os.path.join(SDK_DIR, 'map_actor.lua')

lua = LuaRuntime(unpack_returned_tuples=True)


def to_lua(val):
    if isinstance(val, dict):
        return lua.table_from({k: to_lua(v) for k, v in val.items()})
    if isinstance(val, list):
        return lua.table_from([to_lua(v) for v in val])
    return val

WORLD = {
    'frame': 100,
    'water': 900.0,
    'rng': random.Random(1337),
    'feet_override': True,
    'ground_fn': None,
    'collides_fn': None,
    'los_fn': None,
}
WORMS = []
ASSETS_LOADS = []
SOUNDS_PLAYED = []
DRAW_HOOKS = []
BRUSH_QUADS = []
SPAWNED_ACTORS = []
ACTOR_EXPLODES = []
WORLD_EXPLODES = []
NEXT_ACTOR_ID = [1]
LOGS = []
TURN_START_HOOKS = []
MAP_WIDTH = [400]
MAP_OBJECTS = {}
CLEAR_ZONES = []
CLEAR_CALLS = []

wa = lua.table()


def fake_log(msg):
    LOGS.append(str(msg))


wa.log = fake_log
wa.msg = lua.table()
wa.depth = lua.table()
wa.depth.BEHIND = 7
wa.depth.EFFECTS = 8
wa.depth.FRONT = 9

wa.world = lua.table()
wa.world.frame = lambda: WORLD['frame']
wa.world.water = lambda: WORLD['water']
wa.world.trace = lambda spec: lua.table_from({'hit': False})


def fake_world_collides(spec):
    fn = WORLD.get('collides_fn')
    if fn is None:
        return False
    return bool(fn(spec))


wa.world.collides = fake_world_collides

wa.land = lua.table()


def fake_land_trace(x0, y0, x1, y1):
    fn = WORLD.get('los_fn')
    if fn is not None:
        hit = fn(float(x0), float(y0), float(x1), float(y1))
        return lua.table_from({'hit': True}) if hit else None
    gfn = WORLD.get('ground_fn')
    if gfn is None:
        return None
    steps = max(1, int(math.ceil(math.hypot(float(x1) - float(x0), float(y1) - float(y0)))))
    for i in range(steps + 1):
        t = i / steps
        px = float(x0) + (float(x1) - float(x0)) * t
        py = float(y0) + (float(y1) - float(y0)) * t
        if not bool(gfn(px, py)):
            return lua.table_from({'x': px, 'y': py})
    return None


wa.land.trace = fake_land_trace


def fake_world_explode(spec):
    if lua_type(spec) != 'table':
        raise RuntimeError('world.explode: expected table')
    allowed = {'owner', 'x', 'y', 'damage', 'id', 'below'}
    for k in spec.keys():
        if k not in allowed:
            raise RuntimeError(f'world.explode: unknown field {k!r}')
    WORLD_EXPLODES.append({
        'x': float(spec['x']),
        'y': float(spec['y']),
        'damage': int(spec['damage'] or 50),
        'id': int(spec['id'] or 100),
    })


wa.world.explode = fake_world_explode

wa.math = lua.table()
wa.math.sin = math.sin
wa.math.cos = math.cos
wa.math.atan = lambda y, x: math.atan2(y, x)


def fake_random(*args):
    if len(args) == 2:
        lo = int(args[0])
        hi = int(args[1])
        return WORLD['rng'].randint(lo, hi)
    return 0


wa.random = fake_random

wa.worms = lua.table()
wa.worms.all = lambda: lua.table_from([to_lua(w) for w in WORMS])

wa.assets = lua.table()


def fake_assets_load(spec):
    entry = {}
    if spec['wa_sprites'] is not None:
        arr = spec['wa_sprites']
        entry['wa_sprites'] = [arr[i] for i in range(1, len(arr) + 1)]
    ASSETS_LOADS.append(entry)


wa.assets.load = fake_assets_load

wa.sound = lua.table()


def fake_sound_play(target, snd, prio=8):
    SOUNDS_PLAYED.append((getattr(target, 'id', target), snd, prio))


wa.sound.play = fake_sound_play

wa.draw = lua.table()


def make_brush(spec):
    b = lua.table()
    b.width = 40
    b.height = 40

    def draw_box(self, *args):
        BRUSH_QUADS.append((spec['wa_sprite'] or spec['sprite'], args))

    b.box = draw_box
    return b


wa.draw.brush = make_brush
wa.draw.fraction = lambda: 1.0

wa.on = lua.table()
wa.on.draw = lambda fn: DRAW_HOOKS.append(fn)
wa.on.turn_start = lambda fn: TURN_START_HOOKS.append(fn)

wa.map = lua.table()


def fake_map_objects(kind=None):
    arr = []
    for o in MAP_OBJECTS.get(kind, []):
        arr.append(to_lua(o))
    return lua.table_from(arr)


def fake_map_info():
    return lua.table_from({'w': MAP_WIDTH[0], 'h': 600})


wa.map.objects = fake_map_objects
wa.map.info = fake_map_info


def spawn_actor(spec):
    aid = NEXT_ACTOR_ID[0]
    NEXT_ACTOR_ID[0] += 1
    a = lua.table()
    a.id = aid
    a.spawn_sprite = spec['sprite']
    a.x = float(spec['x'] or 0)
    a.y = float(spec['y'] or 0)
    a.vx = float(spec['vx'] or 0)
    a.vy = float(spec['vy'] or 0)
    a.facing = int(spec['facing'] or 1)
    a.owner = spec['owner']
    a.raw_spec = spec
    a.alive = True
    a.removed = False
    a.gfx_calls = lua.table()
    a.on = spec['on']
    a.collision_ignores = lua.table()

    def gfx_fn(self, opts):
        idx = len(self.gfx_calls) + 1
        self.gfx_calls[idx] = opts

    def remove_fn(self):
        self.alive = False
        self.removed = True

    def explode_fn(self, opts=None):
        if opts is not None and lua_type(opts) != 'table':
            raise RuntimeError(f'actor:explode expected options table, got {type(opts)}')
        ACTOR_EXPLODES.append((
            int(self.id),
            int(opts['damage']) if opts is not None and opts['damage'] is not None else None,
            int(opts['id']) if opts is not None and opts['id'] is not None else None,
        ))
        self.alive = False

    def sleep_fn(self, ms, opts=None):
        pass

    def ignore_fn(self, other, flag):
        idx = len(self.collision_ignores) + 1
        self.collision_ignores[idx] = flag

    def on_feet_fn(self):
        return bool(WORLD['feet_override'])

    def fits_fn(self, x, y):
        fn = WORLD['ground_fn']
        if fn is None:
            return True
        return bool(fn(float(x), float(y)))

    def warp_fn(self, opts):
        if opts['x'] is not None:
            self.x = float(opts['x'])
        if opts['y'] is not None:
            self.y = float(opts['y'])
        if opts['vx'] is not None:
            self.vx = float(opts['vx'])
        if opts['vy'] is not None:
            self.vy = float(opts['vy'])
        if opts['facing'] is not None:
            self.facing = int(opts['facing'])
        return True

    a.gfx = gfx_fn
    a.remove = remove_fn
    a.explode = explode_fn
    a.sleep = sleep_fn
    a.collision_ignore = ignore_fn
    a.on_feet = on_feet_fn
    a.fits = fits_fn
    a.warp = warp_fn
    SPAWNED_ACTORS.append(a)
    return a


wa.actors = lua.table()
wa.actors.spawn = spawn_actor

lua.globals().wa = wa
with open(ACTOR_LUA, 'r', encoding='utf-8') as f:
    actor = lua.execute(f.read())

# Mock `wf-lib/map_clear` for map_actor's clearer filter.
lua.execute('''
package.preload["wf-lib/map_clear"] = function()
  return {
    zones = function(what)
      TEST_CLEAR_CALLS[#TEST_CLEAR_CALLS + 1] = what
      return TEST_CLEAR_ZONES
    end,
    covers = function(zones, x, y)
      for _, z in ipairs(zones) do
        if x >= z.x1 and x <= z.x2 and y >= z.y1 and y <= z.y2 then return true end
      end
      return false
    end,
  }
end
''')
TEST_CLEAR_CALLS = []
TEST_CLEAR_ZONES = []
lua.globals().TEST_CLEAR_CALLS = lua.table_from([])
lua.globals().TEST_CLEAR_ZONES = lua.table_from([])
map_actor = None
if os.path.exists(MAP_ACTOR_LUA):
    with open(MAP_ACTOR_LUA, 'r', encoding='utf-8') as f:
        map_actor = lua.execute(f.read())

fails = 0


def check(name, ok, detail=''):
    global fails
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok or not detail else f'  [{detail}]'))
    if not ok:
        fails += 1


def step_actor(a, integrate=True):
    WORLD['frame'] += 1
    if integrate:
        a.x = float(a.x) + float(a.vx)
        a.y = float(a.y) + float(a.vy)
    if a.on and a.on['frame'] is not None:
        a.on['frame'](a)
    for fn in DRAW_HOOKS:
        fn()


# ---------------------------------------------------------------------------
# 1. actor.register_assets collects bare Gfx.dir wa_sprites only
# ---------------------------------------------------------------------------
ASSETS_LOADS.clear()
spec_assets = to_lua({
    'sprite': False,
    'art': {
        'rot': 'upright',
        'states': {
            'idle': {'sprite': 'wbrth1', 'frames': 12, 'fps': 12},
            'walk': {'sprite': 'sprites/custom/walk.png', 'frames': 15, 'fps': 20},
            'jump': {'sprite': 'sprites/custom/jump.png', 'frames': 7, 'fps': 25},
            'hurt': {'sprite': 'sprites/custom/hurt.png', 'frames': 2, 'fps': 10},
        },
    },
})
actor.register_assets(spec_assets)
check(
    '1.0 register_assets is a no-op and never calls wa.assets.load{ wa_sprites }',
    len(ASSETS_LOADS) == 0,
    repr(ASSETS_LOADS),
)

# ---------------------------------------------------------------------------
# 2. Walking Guard AI: patrol, wall turnaround, moved-worm aggro, sounds
# ---------------------------------------------------------------------------
SOUNDS_PLAYED.clear()
BRUSH_QUADS.clear()
WORLD['frame'] = 1000
WORLD['water'] = 2000.0
WORLD['feet_override'] = True
WORLD['ground_fn'] = lambda x, y: y <= 300.0
WORMS[:] = [
    {'id': 1, 'x': 200.0, 'y': 300.0, 'hp': 100, 'alliance': 0, 'turn': True, 'facing': 1, 'aim': 0.5, 'state': 'idle', 'vx': 0.0, 'vy': 0.0},
    {'id': 2, 'x': 310.0, 'y': 300.0, 'hp': 100, 'alliance': 1, 'turn': False, 'facing': -1, 'aim': 0.5, 'state': 'idle', 'vx': 0.0, 'vy': 0.0},
]

walk_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 0,
    'ai': {
        'walk_every': {'min': 2, 'max': 2},
        'walk_duration': {'min': 40, 'max': 40},
        'direction': 'right',
        'on_wall': 'turn',
        'detect_radius': 220,
        'sense_every': 2,
        'aggro_on': 'moved',
    },
    'art': {
        'rot': 'upright',
        'states': {
            'idle': {'sprite': 'wbrth1', 'frames': 12, 'fps': 12},
            'walk': {'sprite': 'sprites/custom/walk.png', 'frames': 15, 'fps': 20},
            'jump': {'sprite': 'sprites/custom/jump.png', 'frames': 7, 'fps': 25},
        },
    },
    'sounds': {
        'detect': 42,
        'chase': 50,
        'chase_every': 6,
        'walk': 22,
        'walk_every': 4,
    },
}))

ev_walk = to_lua({'x': 200.0, 'y': 300.0, 'worm': WORMS[0]})
walk_a = actor.spawn(walk_spec, ev_walk)
st_walk = actor.state(walk_a)
check(
    'walk actor team-tints owner and disables planter_ignore=false vs default',
    walk_a is not None and st_walk is not None and st_walk.tint == 0xFF6447,
    repr(st_walk.tint if st_walk else None),
)

# Advance frames with enemy standing completely idle -> should NOT lock on
start_walk_x = float(walk_a.x)
for _ in range(10):
    step_actor(walk_a)
check(
    'aggro_on="moved" ignores idle enemy worm and patrols on land',
    st_walk.target_id is None and st_walk.patrol_phase == 'walk' and float(walk_a.x) > start_walk_x and int(st_walk.facing) == 1,
    f'target={st_walk.target_id}, phase={st_walk.patrol_phase}, x={walk_a.x}, facing={st_walk.facing}',
)

# Wall hit while patrolling -> flips facing from +1 to -1
facing_before_wall = int(st_walk.facing)
walk_a.on['contact'](walk_a, lua.table_from({'nx': -1.0, 'ny': 0.0, 'vx': 1.2, 'vy': 0.0}))
check(
    'on_wall="turn" reverses facing and velocity on terrain wall contact',
    int(st_walk.facing) == -facing_before_wall and float(walk_a.vx) < 0,
    f'before={facing_before_wall}, after={st_walk.facing}, vx={walk_a.vx}',
)

# Enemy worm starts walking -> actor detects it, locks on, and plays detect + chase sounds
WORMS[1]['state'] = 'walking'
WORMS[1]['x'] = float(walk_a.x) + 120.0
for _ in range(8):
    step_actor(walk_a)
played_ids = [s[1] for s in SOUNDS_PLAYED]
drawn_sprites = [q[0] for q in BRUSH_QUADS]
check(
    'moved enemy worm triggers lock-on and detect/chase/walk sounds without wa_sprites',
    st_walk.target_id == 2
    and 42 in played_ids
    and 50 in played_ids
    and 22 in played_ids
    and 'wwalk' not in drawn_sprites,
    f'target={st_walk.target_id}, sounds={played_ids}, sprites={set(drawn_sprites)}',
)

# ---------------------------------------------------------------------------
# 3. Flying Bee Drone AI: water clearance, asymmetric lift, range/rehome,
#    turn_rate smoothing, orbit -> then_explode + on_explode_fx once
# ---------------------------------------------------------------------------
WORLD['ground_fn'] = None
SOUNDS_PLAYED.clear()
WORLD['frame'] = 2000
WORLD['water'] = 500.0
WORMS[:] = [
    {'id': 1, 'x': 100.0, 'y': 200.0, 'hp': 100, 'alliance': 1, 'turn': True, 'facing': 1, 'aim': 0.5, 'state': 'idle', 'vx': 0.0, 'vy': 0.0},
]

lua.globals().FX_COUNT = 0
lua.globals().FX_LAST = lua.table()
explode_cb = lua.eval("""
function(ax, ay, a, owner)
  FX_COUNT = FX_COUNT + 1
  FX_LAST.x = ax
  FX_LAST.y = ay
end
""")

bee_spec = actor.extend('drone', to_lua({
    'speed': 0,
    'standoff': 0,
    'drown': False,
    'explode': False,
    'on_explode_fx': explode_cb,
    'ai': {
        'mode': 'fly',
        'move_every': {'min': 1, 'max': 1},
        'move_duration': {'min': 10, 'max': 10},
        'dir_x': 'right',
        'dir_y': 'down',
        'speed_x': 3.0,
        'speed_y': 3.0,
        'up_weight': 0.5,
        'down_weight': 1.5,
        'water_clearance': 30,
        'detect_radius': 250,
        'sense_every': 1,
        'aggro_on': 'moved',
        'max_home_dist': 120,
        'max_chase_dist': 160,
        'max_chase_ticks': 40,
        'giveup_cooldown': 30,
        'rehome_after_ticks': 6,
        'engage': {
            'mode': 'orbit',
            'orbit_radius': 32,
            'orbit_speed': 3.2,
            'orbit_ticks': 5,
            'then_explode': True,
        },
    },
    'art': {
        'rot': 'direction',
        'turn_rate': 0.25,
        'states': {'fly': {'sprite': 'wflylnk', 'frames': 8, 'fps': 12}},
    },
}))

ev_bee = to_lua({'x': 100.0, 'y': 485.0, 'worm': WORMS[0]})
bee_a = actor.spawn(bee_spec, ev_bee)
st_bee = actor.state(bee_a)
# Near water (485 > 500 - 30 = 470): patrol with dir_y='down' must climb instead of diving!
for _ in range(3):
    step_actor(bee_a)
check(
    'fly patrol steers upward above wa.world.water() - water_clearance',
    float(bee_a.vy) < 0 and float(bee_a.y) < 485.0,
    f'y={bee_a.y}, vy={bee_a.vy}',
)

# Move bee far outside home radius without target -> rehome_after_ticks updates home_x/home_y
bee_a.x = 500.0
bee_a.y = 200.0
for _ in range(8):
    step_actor(bee_a, integrate=False)
check(
    'rehome_after_ticks adopts current spot as new home when stranded past leash',
    abs(float(st_bee.home_x) - 500.0) < 0.01 and abs(float(st_bee.home_y) - 200.0) < 0.01,
    f'home=({st_bee.home_x}, {st_bee.home_y})',
)

# Turn rate smoothing check: force strong downward velocity and check intermediate angle < target
st_bee.angle = 0.0
bee_a.vx = 4.0
bee_a.vy = 4.0  # atan2(4, 4) = 45 deg; 25% of 45 deg = 11.25 deg
step_actor(bee_a, integrate=False)
check(
    'actor art.turn_rate=0.25 rotates smoothly rather than snapping in 1 tick',
    5.0 < float(st_bee.angle) < 25.0,
    f'angle={st_bee.angle}, target={st_bee.target_angle}',
)

# Range break-off when enemy moves past max_chase_dist
WORMS.append({
    'id': 3,
    'x': 560.0,
    'y': 200.0,
    'hp': 100,
    'alliance': 2,
    'turn': False,
    'facing': -1,
    'aim': 0.5,
    'state': 'walking',
    'vx': 0.0,
    'vy': 0.0,
})
step_actor(bee_a, integrate=False)  # locks on to worm 3 (dist = 60 <= 250)
locked_id = st_bee.target_id
WORMS[1]['x'] = 800.0  # moves 300 px away (> max_chase_dist 160)
step_actor(bee_a, integrate=False)
check(
    'bee locks onto moving enemy and breaks off chase beyond max_chase_dist',
    locked_id == 3 and st_bee.target_id is None and int(st_bee.lookout_cd) > 0,
    f'locked_id={locked_id}, after_target={st_bee.target_id}, cd={st_bee.lookout_cd}',
)

# Reset cooldown & move target inside orbit_radius -> orbits 5 ticks then fires on_explode_fx once
st_bee.lookout_cd = 0
WORMS[1]['x'] = float(bee_a.x) + 20.0
WORMS[1]['y'] = float(bee_a.y)
for _ in range(12):
    if bee_a.removed:
        break
    step_actor(bee_a, integrate=False)
# Call frame once more after death to verify st.done guard stops duplicate explosions
step_actor(bee_a, integrate=False)
fx_count = int(lua.globals().FX_COUNT)
check(
    'orbit engage completes orbit_ticks then detonates once with on_explode_fx',
    bee_a.removed and st_bee.done and fx_count == 1,
    f'removed={bee_a.removed}, done={st_bee.done}, fx_count={fx_count}',
)

# ---------------------------------------------------------------------------
# 4. Double-draw fix, facing mirror, zero oy lift on wa_sprites,
#    airborne guard, slope climb & wall turn via a:fits()
# ---------------------------------------------------------------------------
check(
    'draw_art disables native engine sprite so no double-sprite is drawn',
    walk_a.spawn_sprite is False and bee_a.spawn_sprite is False,
    f'walk_sprite={walk_a.spawn_sprite}, bee_sprite={bee_a.spawn_sprite}',
)

walk_a.remove(walk_a)
BRUSH_QUADS.clear()
WORMS[:] = [
    {'id': 1, 'x': 200.0, 'y': 300.0, 'hp': 100, 'alliance': 0, 'turn': True, 'facing': 1, 'aim': 0.5, 'state': 'idle', 'vx': 0.0, 'vy': 0.0},
]
# Custom sprite + rot='roam' facing right (+1) -> positive drawn width
custom_fly_spec = actor.extend('drone', to_lua({
    'speed': 0,
    'standoff': 0,
    'sprite': 'sprites/custom/bee_flight.png',
    'origin': 'center',
    'art': {'rot': 'roam', 'turn_rate': 0.25},
}))
custom_fly_a = actor.spawn(custom_fly_spec, to_lua({'x': 150.0, 'y': 200.0, 'worm': WORMS[0]}))
check(
    'custom sprite with art.rot="roam" clears native spawn sprite',
    custom_fly_a.spawn_sprite is False,
    repr(custom_fly_a.spawn_sprite),
)

# Sprite offsets apply in Lua draw mode, additive to the bottom-origin lift.
BRUSH_QUADS.clear()
offset_center_spec = actor.extend('drone', to_lua({
    'speed': 0,
    'standoff': 0,
    'sprite': 'sprites/custom/offset_center.png',
    'origin': 'center',
    'art': {'rot': 'upright', 'offset_x': 5, 'offset_y': -7},
}))
offset_center_a = actor.spawn(offset_center_spec, to_lua({'x': 150.0, 'y': 200.0, 'worm': WORMS[0]}))
step_actor(offset_center_a, integrate=False)
center_quads = [q for q in BRUSH_QUADS if q[0] == 'sprites/custom/offset_center.png']
check(
    'center-origin sprite offset draws the base sprite at x+ox, y+oy via Lua draw',
    offset_center_a.spawn_sprite is False
    and len(center_quads) == 1
    and abs(float(center_quads[0][1][0]) - 155.0) < 0.01
    and abs(float(center_quads[0][1][1]) - 193.0) < 0.01,
    repr(center_quads),
)
BRUSH_QUADS.clear()
offset_bottom_spec = actor.extend('drone', to_lua({
    'speed': 0,
    'standoff': 0,
    'sprite': 'sprites/custom/offset_bottom.png',
    'cell_w': 40,
    'cell_h': 40,
    'origin': 'bottom',
    'art': {'rot': 'upright', 'offset_x': 4, 'offset_y': 3},
}))
offset_bottom_a = actor.spawn(offset_bottom_spec, to_lua({'x': 150.0, 'y': 200.0, 'worm': WORMS[0]}))
step_actor(offset_bottom_a, integrate=False)
bottom_quads = [q for q in BRUSH_QUADS if q[0] == 'sprites/custom/offset_bottom.png']
check(
    'bottom-origin custom sprite adds its half-height lift and the X/Y offset',
    len(bottom_quads) == 1
    and abs(float(bottom_quads[0][1][0]) - 154.0) < 0.01
    and abs(float(bottom_quads[0][1][1]) - 183.0) < 0.01,
    repr(bottom_quads),
)
offset_center_a.remove(offset_center_a)
offset_bottom_a.remove(offset_bottom_a)
BRUSH_QUADS.clear()

# Native custom actor sprites must loop by default even when cfg.loop is omitted,
# matching the engine spawn flag that advances ACTOR_DELTA.
native_anim_spec = actor.extend('walker', to_lua({
    'sprite': 'sprites/custom/ram_actor.png',
    'frames': 8,
    'fps': 15,
    'origin': 'bottom',
    'ai': {'mode': 'none'},
}))
native_anim_a = actor.spawn(native_anim_spec, to_lua({'x': 150.0, 'y': 200.0, 'worm': WORMS[0]}))
check(
    'native custom actor sprite forwards loop=true by default, frames, fps, and bottom origin',
    native_anim_a.spawn_sprite == 'sprites/custom/ram_actor.png'
    and native_anim_a.raw_spec['loop'] is True
    and int(native_anim_a.raw_spec['frames']) == 8
    and int(native_anim_a.raw_spec['fps']) == 15
    and native_anim_a.raw_spec['origin'] == 'bottom',
    repr({
        'sprite': native_anim_a.spawn_sprite,
        'loop': native_anim_a.raw_spec['loop'],
        'frames': native_anim_a.raw_spec['frames'],
        'fps': native_anim_a.raw_spec['fps'],
        'origin': native_anim_a.raw_spec['origin'],
    }),
)
native_anim_off_spec = actor.extend(native_anim_spec, to_lua({'loop': False}))
native_anim_off = actor.spawn(native_anim_off_spec, to_lua({'x': 150.0, 'y': 200.0, 'worm': WORMS[0]}))
check(
    'native custom actor sprite forwards explicit loop=false',
    native_anim_off.raw_spec['loop'] is False,
    repr(native_anim_off.raw_spec['loop']),
)

# Native wa_sprite guard facing=+1 -> negative width (flips left-facing worm sprite to right), oy=0 (draw y == a.y)
walk2_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 0,
    'ai': {
        'walk_every': {'min': 1, 'max': 1},
        'walk_duration': {'min': 40, 'max': 40},
        'walk_speed': 1.2,
        'direction': 'right',
        'on_wall': 'turn',
        'detect_radius': 0,
    },
    'art': {
        'rot': 'upright',
        'states': {
            'idle': {'sprite': 'wbrth1', 'frames': 12, 'fps': 12},
            'walk': {'sprite': 'wwalk', 'frames': 15, 'fps': 20},
            'jump': {'sprite': 'wjump', 'frames': 1, 'fps': 12},
        },
    },
}))

def step_wall_terrain(x, y):
    # Flat floor below y=300 for x < 205; 4px step up (surface at y=296) for 205 <= x < 210;
    # tall 16px wall (blocked unless y <= 284) at x >= 210.
    if x >= 210:
        return y <= 284.0
    if x >= 205:
        return y <= 296.0
    return y <= 300.0

WORLD['ground_fn'] = step_wall_terrain
WORLD['feet_override'] = False  # mimic sprite=false where on_feet() reads center air pixel
walk2_a = actor.spawn(walk2_spec, to_lua({'x': 200.0, 'y': 260.0, 'worm': WORMS[0]}))
st_walk2 = actor.state(walk2_a)
for _ in range(3):
    step_actor(walk2_a, integrate=False)
check(
    'airborne walking actor does not walk or overwrite vx',
    st_walk2.ai_state == 'jump' and float(walk2_a.vx) == 0.0 and abs(float(walk2_a.x) - 200.0) < 0.01,
    f'state={st_walk2.ai_state}, x={walk2_a.x}, vx={walk2_a.vx}',
)

# Land at y=300 while keeping on_feet() == False -> a:fits(x, y+2) detects floor and walks!
BRUSH_QUADS.clear()
walk2_a.y = 300.0
for _ in range(6):
    step_actor(walk2_a, integrate=False)
climb_y = float(walk2_a.y)
climb_x = float(walk2_a.x)
# Keep stepping until hitting the 16px wall at x >= 210 -> should turn facing=-1
for _ in range(8):
    step_actor(walk2_a, integrate=False)
wwalk_quads = [q for q in BRUSH_QUADS if q[0] == 'wwalk']
bee_quads = [q for q in BRUSH_QUADS if q[0] == 'sprites/custom/bee_flight.png']
check(
    '1.0 skips bare wa_sprites brushes while custom PNG keeps positive width',
    len(wwalk_quads) == 0
    and len(bee_quads) > 0
    and float(bee_quads[0][1][2]) > 0,
    f'wwalk={wwalk_quads[0] if wwalk_quads else None}, bee={bee_quads[0] if bee_quads else None}',
)
check(
    'grounded walk climbs 4px slope via a:fits and turns on 16px tall wall',
    climb_x > 205.0 and climb_y <= 296.0 and int(st_walk2.facing) == -1,
    f'climb=({climb_x}, {climb_y}), facing_after_wall={st_walk2.facing}',
)
WORLD['ground_fn'] = None
WORLD['feet_override'] = True
walk2_a.remove(walk2_a)

# ---------------------------------------------------------------------------
# 5. WA GameCollisionTask::walk / slide_x 3-outcome parity:
#    downhill+uphill slope hug, 1px wall anti-tunneling, ledge/water fall, ceiling check
# ---------------------------------------------------------------------------
WORLD['feet_override'] = True
WORLD['water'] = 2000.0

# 5a. Downhill (4px) then uphill (4px) within step_height=8
def dip_terrain(x, y):
    if 203.0 <= x < 208.0:
        return y <= 304.0
    return y <= 300.0

WORLD['ground_fn'] = dip_terrain
slope_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 0,
    'ai': {
        'walk_every': {'min': 1, 'max': 1},
        'walk_duration': {'min': 40, 'max': 40},
        'walk_speed': 1.5,
        'step_height': 8,
        'direction': 'right',
        'on_wall': 'turn',
        'detect_radius': 0,
    },
}))
slope_a = actor.spawn(slope_spec, to_lua({'x': 200.0, 'y': 300.0, 'worm': WORMS[0]}))
ys = []
for _ in range(10):
    step_actor(slope_a, integrate=False)
    ys.append(round(float(slope_a.y), 1))
check(
    'walk hugs downhill drop then climbs uphill slope within step_height',
    304.0 in ys and float(slope_a.x) > 208.0 and abs(float(slope_a.y) - 300.0) < 0.01,
    f'x={slope_a.x}, y={slope_a.y}, ys={ys}',
)
slope_a.remove(slope_a)

# 5b. Wall at walk_speed=2.2 (WA slide_x catches wall and flips cleanly)
def thin_wall_terrain(x, y):
    if 201.0 <= x <= 205.0 and y > 280.0:
        return False
    return y <= 300.0

WORLD['ground_fn'] = thin_wall_terrain
thin_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 0,
    'ai': {
        'walk_every': {'min': 1, 'max': 1},
        'walk_duration': {'min': 40, 'max': 40},
        'walk_speed': 2.2,
        'step_height': 8,
        'direction': 'right',
        'on_wall': 'turn',
        'detect_radius': 0,
    },
}))
thin_a = actor.spawn(thin_spec, to_lua({'x': 199.5, 'y': 300.0, 'worm': WORMS[0]}))
st_thin = actor.state(thin_a)
for _ in range(5):
    step_actor(thin_a, integrate=False)
check(
    'WA slide_x catches wall at speed 2.2 and reverses cleanly',
    float(thin_a.x) < 201.0 and int(st_thin.facing) == -1,
    f'x={thin_a.x}, facing={st_thin.facing}',
)
thin_a.remove(thin_a)

# 5c. Cliff drop (> step_height): enters airborne fall with forward vx instead of warping -step_h;
#     and near water, reverses facing instead of walking off into water
def cliff_terrain(x, y):
    if x < 203.0:
        return y <= 300.0
    return y <= 360.0

WORLD['ground_fn'] = cliff_terrain
cliff_a = actor.spawn(slope_spec, to_lua({'x': 201.0, 'y': 300.0, 'worm': WORMS[0]}))
st_cliff = actor.state(cliff_a)
for _ in range(5):
    step_actor(cliff_a, integrate=False)
    if st_cliff.ai_state == 'jump':
        break
check(
    'cliff drop beyond step_height starts airborne fall with forward vx without snapping down',
    st_cliff.ai_state == 'jump' and float(cliff_a.vx) > 0 and abs(float(cliff_a.y) - 300.0) < 0.01,
    f'state={st_cliff.ai_state}, x={cliff_a.x}, y={cliff_a.y}, vx={cliff_a.vx}',
)
cliff_a.remove(cliff_a)

WORLD['water'] = 330.0
water_edge_a = actor.spawn(slope_spec, to_lua({'x': 201.0, 'y': 300.0, 'worm': WORMS[0]}))
st_wedge = actor.state(water_edge_a)
for _ in range(5):
    step_actor(water_edge_a, integrate=False)
check(
    'patrol cliff near water reverses facing instead of walking off into water',
    int(st_wedge.facing) == -1 and st_wedge.ai_state != 'jump',
    f'facing={st_wedge.facing}, state={st_wedge.ai_state}',
)
water_edge_a.remove(water_edge_a)
WORLD['water'] = 2000.0

# 5d. Cavern ceiling check blocks wall jump when y-40 is solid
def low_ceiling_terrain(x, y):
    if y < 270.0:
        return False  # solid ceiling at y - 40 = 260
    if x >= 204.0 and y > 282.0:
        return False  # 18px jumpable step ahead
    return y <= 300.0

WORLD['ground_fn'] = low_ceiling_terrain
jump_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 0,
    'ai': {
        'walk_every': {'min': 1, 'max': 1},
        'walk_duration': {'min': 40, 'max': 40},
        'walk_speed': 1.5,
        'step_height': 8,
        'direction': 'right',
        'on_wall': 'jump',
        'detect_radius': 0,
    },
}))
ceil_a = actor.spawn(jump_spec, to_lua({'x': 201.0, 'y': 300.0, 'worm': WORMS[0]}))
st_ceil = actor.state(ceil_a)
for _ in range(6):
    step_actor(ceil_a, integrate=False)
check(
    'cavern ceiling check prevents wall jumping into low roof and turns cleanly',
    float(ceil_a.vy) == 0.0 and int(st_ceil.facing) == -1,
    f'vy={ceil_a.vy}, facing={st_ceil.facing}, state={st_ceil.ai_state}',
)
ceil_a.remove(ceil_a)
WORLD['ground_fn'] = None

# 5e. Sheep jump physics (walk_speed=2, step_height=4, jump_angle_deg=25, jump_speed=6, on_wall="jump")
def sheep_step_terrain(x, y):
    if x >= 204.0 and y > 286.0:
        return False  # 14px jumpable step ahead (> step_height 4)
    return y <= 300.0

WORLD['ground_fn'] = sheep_step_terrain
sheep_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 0,
    'ai': {
        'walk_every': {'min': 1, 'max': 1},
        'walk_duration': {'min': 40, 'max': 40},
        'direction': 'right',
        'detect_radius': 0,
    },
    'art': {
        'rot': 'upright',
        'states': {
            'idle': {'sprite': 'wbrth1', 'frames': 20, 'fps': 14},
            'walk': {'sprite': 'sprites/custom/walk.png', 'frames': 15, 'fps': 20},
            'jump': {'sprite': 'sprites/custom/jump.png', 'frames': 7, 'fps': 25},
        },
    },
}))
sheep_a = actor.spawn(sheep_spec, to_lua({'x': 200.0, 'y': 300.0, 'worm': WORMS[0]}))
st_sheep = actor.state(sheep_a)
for _ in range(6):
    step_actor(sheep_a, integrate=False)
    if st_sheep.ai_state == 'jump':
        break
exp_vx = math.sin(math.radians(25.0)) * 6.0
exp_vy = -math.cos(math.radians(25.0)) * 6.0
check(
    'Sheep jump physics applies vx=sin(25)*6 and vy=-cos(25)*6 on obstacle',
    st_sheep.ai_state == 'jump'
    and abs(float(sheep_a.vx) - exp_vx) < 0.02
    and abs(float(sheep_a.vy) - exp_vy) < 0.02,
    f'vx={sheep_a.vx} (exp {exp_vx:.3f}), vy={sheep_a.vy} (exp {exp_vy:.3f})',
)
WORLD['feet_override'] = False
BRUSH_QUADS.clear()
for _ in range(28):
    step_actor(sheep_a, integrate=False)
jump_frames = [q[1][5] for q in BRUSH_QUADS if q[0] == 'sprites/custom/jump.png']
check(
    'jump animation plays without looping and clamps at final airborne pose frame 6',
    len(jump_frames) >= 20 and jump_frames[0] >= 0 and jump_frames[-1] == 6 and max(jump_frames) == 6,
    f'jump_frames={jump_frames}',
)
WORLD['feet_override'] = True
sheep_a.remove(sheep_a)
WORLD['ground_fn'] = None

# ---------------------------------------------------------------------------
# 6. actor_die obeys WormBench explode API (table for a:explode, no push key
#    for wa.world.explode) and always unregisters + removes the actor
# ---------------------------------------------------------------------------
ACTOR_EXPLODES.clear()
WORLD_EXPLODES.clear()
native_boom_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 0,
    'explode': {'damage': 35, 'id': 100, 'native': True},
    'ai': {
        'mode': 'walk',
        'detect_radius': 180,
        'sense_every': 1,
        'aggro_on': 'always',
        'engage': {'mode': 'explode', 'trigger_radius': 40},
    },
}))
WORMS[:] = [
    {'id': 1, 'x': 200.0, 'y': 300.0, 'hp': 100, 'alliance': 0, 'turn': True, 'facing': 1, 'aim': 0.5, 'state': 'idle', 'vx': 0.0, 'vy': 0.0},
    {'id': 2, 'x': 210.0, 'y': 300.0, 'hp': 100, 'alliance': 1, 'turn': False, 'facing': -1, 'aim': 0.5, 'state': 'idle', 'vx': 0.0, 'vy': 0.0},
]
nb_a = actor.spawn(native_boom_spec, to_lua({'x': 200.0, 'y': 300.0, 'worm': WORMS[0]}))
for _ in range(4):
    step_actor(nb_a, integrate=False)
check(
    'native actor explode passes options table to a:explode and calls a:remove',
    len(ACTOR_EXPLODES) == 1
    and ACTOR_EXPLODES[0][1] == 35
    and ACTOR_EXPLODES[0][2] == 100
    and nb_a.alive is False
    and nb_a.removed is True
    and actor.state(nb_a) is None,
    f'explodes={ACTOR_EXPLODES}, alive={nb_a.alive}, removed={nb_a.removed}, state={actor.state(nb_a)}',
)

WORLD_EXPLODES.clear()
ACTOR_EXPLODES.clear()
world_boom_spec = actor.extend('sentry', to_lua({
    'speed': 0,
    'standoff': 0,
    'hp': 10,
    'explode': {'damage': 50, 'push': 5, 'id': 100},
}))
wb_a = actor.spawn(world_boom_spec, to_lua({'x': 220.0, 'y': 300.0, 'worm': WORMS[0]}))
wb_a.on['hit'](wb_a, to_lua({'damage': 15}))
check(
    'non-native actor explode calls wa.world.explode without invalid push key and removes actor',
    len(WORLD_EXPLODES) == 1
    and WORLD_EXPLODES[0]['damage'] == 50
    and WORLD_EXPLODES[0]['id'] == 100
    and wb_a.alive is False
    and wb_a.removed is True
    and actor.state(wb_a) is None,
    f'world_explodes={WORLD_EXPLODES}, alive={wb_a.alive}, removed={wb_a.removed}',
)

# ---------------------------------------------------------------------------
# 7. Drum support, airborne stall unstick, and CheckSpawnPoint rescue/reject
# ---------------------------------------------------------------------------
# 7a. Standing on an oil drum (no terrain below, but on_feet / ny=-1 / collides)
WORLD['feet_override'] = False
WORLD['ground_fn'] = lambda x, y: y <= 350.0
WORLD['collides_fn'] = lambda spec: (
    290.0 <= float(spec['x']) <= 318.0 and 298.0 <= float(spec['y']) <= 310.0
)
drum_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 0,
    'body': {'shape': 'worm', 'layer': 'object', 'hits': {'land': True, 'objects': True}},
    'ai': {
        'walk_every': {'min': 1, 'max': 1},
        'walk_duration': {'min': 30, 'max': 30},
        'walk_speed': 2.0,
        'direction': 'right',
        'detect_radius': 0,
    },
}))
drum_a = actor.spawn(drum_spec, to_lua({'x': 295.0, 'y': 296.0, 'worm': WORMS[0]}))
st_drum = actor.state(drum_a)
# Notify contact support from standing on top of a drum (ny = -1)
drum_a.on['contact'](drum_a, lua.table_from({'nx': 0.0, 'ny': -1.0, 'vx': 0.0, 'vy': 0.0}))
start_drum_x = float(drum_a.x)
for _ in range(5):
    step_actor(drum_a, integrate=False)
check(
    'walker standing on oil drum stays grounded and walks forward instead of freezing in jump',
    st_drum.ai_state == 'walk' and float(drum_a.x) > start_drum_x,
    f'state={st_drum.ai_state}, start_x={start_drum_x}, x={drum_a.x}',
)
drum_a.remove(drum_a)
WORLD['collides_fn'] = None

# 7b. Perched mid-air stall (no ground, no drum support, motionless for 6+ ticks) triggers unstick hop
WORLD['ground_fn'] = lambda x, y: y <= 400.0
SOUNDS_PLAYED.clear()
stall_a = actor.spawn(drum_spec, to_lua({'x': 250.0, 'y': 250.0, 'worm': WORMS[0]}))
st_stall = actor.state(stall_a)
for _ in range(8):
    step_actor(stall_a, integrate=False)
check(
    'airborne stalled walker auto-unsticks with an upward hop after 6 stalled ticks',
    float(stall_a.vy) < -1.0 and st_stall.ai_state == 'jump',
    f'vx={stall_a.vx}, vy={stall_a.vy}, state={st_stall.ai_state}',
)
stall_a.remove(stall_a)

# 7c. CheckSpawnPoint rescues spawn point inside thin wall back onto worm side (never across wall)
WORLD['ground_fn'] = lambda x, y: not (210.0 <= x <= 220.0)
thin_wall_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 16,
    'spawn_check_step': 4,
    'spawn_check_limit': 36,
    'ai': {'detect_radius': 0},
}))
rescue_worm = lua.table_from({'id': 1, 'x': 200.0, 'y': 290.0, 'facing': 1, 'aim': 0.5, 'alliance': 0})
rescued_a = actor.spawn(thin_wall_spec, lua.table_from({'worm': rescue_worm, 'vx': 1.0, 'vy': 0.0}))
check(
    'CheckSpawnPoint rescues wall-embedded spawn to worm side of thin wall with clear LOS',
    rescued_a is not None and float(rescued_a.x) < 210.0,
    f'x={rescued_a.x if rescued_a else None}, y={rescued_a.y if rescued_a else None}',
)
if rescued_a:
    rescued_a.remove(rescued_a)

# 7d. Deep embedded spawn within radius_limit fails: plays BOOP (120), refunds ammo, removes actor, returns nil
WORLD['ground_fn'] = lambda x, y: False
SOUNDS_PLAYED.clear()
wa._mod = 'wf.test.actor'
AMMO_CREDITS = []
ON_SPAWN_CALLED = [False]
reject_spec = actor.extend('walker', to_lua({
    'speed': 0,
    'standoff': 16,
    'spawn_check_limit': 24,
    'ai': {'detect_radius': 0},
}))
reject_spec['on_spawn'] = lambda a, st, ev: ON_SPAWN_CALLED.__setitem__(0, True)
reject_worm = lua.table_from({'id': 1, 'x': 200.0, 'y': 290.0, 'facing': 1, 'aim': 0.5, 'alliance': 0})
reject_worm.ammo = lambda self, wid, delta: AMMO_CREDITS.append((wid, int(delta)))
rejected_a = actor.spawn(reject_spec, lua.table_from({'worm': reject_worm, 'vx': 1.0, 'vy': 0.0}))
boop_sounds = [s[1] for s in SOUNDS_PLAYED]
check(
    'buried spawn rejects launch with BOOP sound 120, refunds ammo, removes actor, and skips on_spawn',
    rejected_a is None
    and 120 in boop_sounds
    and AMMO_CREDITS == [('wf.test.actor', 1)]
    and ON_SPAWN_CALLED[0] is False
    and SPAWNED_ACTORS[-1].removed is True,
    f'res={rejected_a}, sounds={boop_sounds}, ammo={AMMO_CREDITS}, on_spawn={ON_SPAWN_CALLED[0]}',
)
wa._mod = None
WORLD['ground_fn'] = None
WORLD['feet_override'] = True

# ---------------------------------------------------------------------------
# 8. Map Actor placement runtime: exact spawn, HP, team, clearers, facing
# ---------------------------------------------------------------------------
def set_clear_zones(zones):
    t = lua.table()
    for i, z in enumerate(zones):
        t[i + 1] = to_lua(z)
    lua.globals().TEST_CLEAR_ZONES = t


MAP_OBJECTS.clear()
TURN_START_HOOKS.clear()
LOGS.clear()
SPAWNED_ACTORS.clear()
WORLD['ground_fn'] = lambda x, y: False  # buried: map placement must skip check_spawn
WORLD['water'] = 2000.0
WORMS[:] = [
    {'id': 20, 'x': 200.0, 'y': 300.0, 'hp': 100, 'alliance': 0, 'facing': 1, 'aim': 0.5, 'state': 'idle'},
    {'id': 5, 'x': 210.0, 'y': 300.0, 'hp': 0, 'alliance': 0, 'facing': 1, 'aim': 0.5, 'state': 'idle'},
    {'id': 4, 'x': 220.0, 'y': 300.0, 'hp': 100, 'alliance': 1, 'facing': 1, 'aim': 0.5, 'state': 'idle'},
]

MAP_KIND = 'wf.check.map_actor'
MAP_ACTOR_SPEC = actor.extend('walker', to_lua({
    'speed': 9,
    'standoff': 30,
    'offset': {'x': 7, 'y': -3},
    'scale_by_power': True,
    'check_spawn': True,
    'team_tint': True,
    'sleep_idle': True,
    'hp': 100,
}))
MAP_PLACED = []


def map_spawn(inst):
    owner = inst['owner']
    ev = lua.table()
    ev['map'] = True
    ev['x'] = float(inst['x'])
    ev['y'] = float(inst['y'])
    ev['vx'] = 0.0
    ev['vy'] = 0.0
    ev['facing'] = int(inst['facing'])
    ev['owner'] = owner if owner is not None else 'none'
    if owner is not None:
        ev['worm'] = owner
    ev['alliance'] = int(inst['alliance'])
    ev['team'] = inst['team']
    ev['hp'] = int(inst['health'])
    a = actor.spawn(MAP_ACTOR_SPEC, ev)
    st = actor.state(a)
    owner_id = None
    if st['owner'] is not None and st['owner'] != 'none':
        owner_id = int(st['owner']['id'])
    MAP_PLACED.append({
        'x': float(a.x), 'y': float(a.y), 'vx': float(a.vx), 'vy': float(a.vy),
        'facing': int(a.facing), 'hp': int(st['hp']), 'max_hp': int(st['max_hp']),
        'alliance': int(st['alliance']), 'team': st['team'], 'owner_id': owner_id,
        'owner_raw': st['owner'], 'tint': st['tint'], 'gfx': a.gfx_calls,
        'raw_owner': a.raw_spec['owner'],
    })
    return a


set_clear_zones([{'x1': 0, 'y1': 0, 'x2': 150, 'y2': 150}])
MAP_OBJECTS[MAP_KIND] = [
    # inside clearer: skipped
    {'index': 1, 'type': MAP_KIND, 'name': 'cleared', 'x': 100, 'y': 100, 'enabled': True,
     'params': {'health': 77, 'team': 'Neutral', 'facing': 'left'}},
    # Red team, custom HP/facing, exact position
    {'index': 2, 'type': MAP_KIND, 'name': 'red', 'x': 120, 'y': 220, 'enabled': True,
     'params': {'health': 10, 'team': 'Red', 'facing': 'left'}},
    # Missing team: falls back Neutral, logs once
    {'index': 3, 'type': MAP_KIND, 'name': 'missing_team', 'x': 300, 'y': 230, 'enabled': True,
     'params': {'health': 55, 'team': 'Purple', 'facing': 'auto'}},
    {'index': 4, 'type': MAP_KIND, 'name': 'missing_team2', 'x': 320, 'y': 240, 'enabled': True,
     'params': {'health': 20, 'team': 'Purple', 'facing': 'right'}},
    # Neutral auto facing left of middle -> faces right
    {'index': 5, 'type': MAP_KIND, 'name': 'neutral', 'x': 50, 'y': 250, 'enabled': True,
     'params': {'health': 30, 'team': 'Neutral', 'facing': 'auto'}},
]
lua.globals().PY_MAP_SPAWN = map_spawn
MAP_DESC = lua.execute('''
return {
  kind = "wf.check.map_actor",
  label = "Test Actor",
  clear_with = "sentries",
  default_health = 100,
  default_team = "Neutral",
  default_facing = "auto",
  spawn = function(inst) return PY_MAP_SPAWN(inst) end,
}
''')
if map_actor is not None:
    placed_count = map_actor.install(MAP_DESC)
    check(
        'map_actor.install reads objects once, applies clearer filter, and returns placeable count',
        placed_count == 4 and len(TURN_START_HOOKS) == 1,
        f'count={placed_count}, hooks={len(TURN_START_HOOKS)}',
    )
    check(
        'map_actor.install skips clearer-covered object and logs it',
        any('cleared' in line and 'object clearer' in line for line in LOGS),
        repr(LOGS),
    )
    check('map placement spawns nothing before turn start', len(MAP_PLACED) == 0)
    TURN_START_HOOKS[0](lua.table())
    check(
        'first turn_start spawns every placeable object exactly once',
        len(MAP_PLACED) == 4 and len(SPAWNED_ACTORS) == 4,
        f'placed={len(MAP_PLACED)} spawned={len(SPAWNED_ACTORS)}',
    )
    by_name = {row['owner_raw']: row for row in MAP_PLACED}

    red = MAP_PLACED[0]
    check(
        'Red placement resolves first living worm by id, exact coords, zero velocity, HP/facing and tint',
        red['x'] == 120.0 and red['y'] == 220.0 and red['vx'] == 0.0 and red['vy'] == 0.0
        and red['owner_id'] == 20 and red['alliance'] == 0 and red['hp'] == 10 and red['max_hp'] == 10
        and red['facing'] == -1 and red['tint'] is not None,
        repr(red),
    )
    check(
        'map placement skipped check_spawn even when buried and did not warp or refund',
        all(not a.removed and a.alive for a in SPAWNED_ACTORS)
        and all(len(a.collision_ignores) == 0 for a in SPAWNED_ACTORS),
        repr([(a.x, a.y, a.removed, len(a.collision_ignores)) for a in SPAWNED_ACTORS]),
    )
    missing_logs = [line for line in LOGS if 'Purple' in line and 'no living worm' in line]
    check(
        'selected colour with no living worm logs once and falls back Neutral for every placement',
        len(missing_logs) == 1
        and MAP_PLACED[1]['owner_raw'] == 'none' and MAP_PLACED[1]['alliance'] == -1
        and MAP_PLACED[1]['hp'] == 55 and MAP_PLACED[1]['facing'] == -1 and MAP_PLACED[1]['tint'] is None
        and MAP_PLACED[2]['owner_raw'] == 'none' and MAP_PLACED[2]['alliance'] == -1
        and MAP_PLACED[2]['hp'] == 20 and MAP_PLACED[2]['facing'] == 1,
        f'logs={LOGS!r}, missing={missing_logs!r}, p1={MAP_PLACED[1]!r}, p2={MAP_PLACED[2]!r}, '
        f'checks={[len(missing_logs) == 1, MAP_PLACED[1]["owner_raw"] == "none", MAP_PLACED[1]["alliance"] == -1, MAP_PLACED[1]["hp"] == 55, MAP_PLACED[1]["facing"] == 1, MAP_PLACED[1]["tint"] is None, MAP_PLACED[2]["owner_raw"] == "none", MAP_PLACED[2]["alliance"] == -1, MAP_PLACED[2]["hp"] == 20, MAP_PLACED[2]["facing"] == 1]}',
    )
    neutral = MAP_PLACED[3]
    check(
        'Neutral placement is ownerless with -1 alliance, no tint, and auto facing toward map middle',
        neutral['owner_raw'] == 'none' and neutral['alliance'] == -1 and neutral['tint'] is None
        and neutral['facing'] == 1 and neutral['hp'] == 30 and neutral['x'] == 50.0,
        repr(neutral),
    )
    TURN_START_HOOKS[0](lua.table())
    check(
        'second turn_start does not spawn map actors again',
        len(MAP_PLACED) == 4 and len(SPAWNED_ACTORS) == 4,
        f'placed={len(MAP_PLACED)} spawned={len(SPAWNED_ACTORS)}',
    )

# ---------------------------------------------------------------------------
# 9. Sprite fallback, scale, frame-count isolation, hurt state, non-AI roam
# ---------------------------------------------------------------------------
WORLD['ground_fn'] = None
WORLD['feet_override'] = True
for prev_a in list(SPAWNED_ACTORS):
    if not prev_a.removed:
        prev_a.remove(prev_a)

# 9a. Main sprite + optional idle sprite: idle draws idle, every other state draws main sprite (never stuck on idle)
idle_only_spec = to_lua({
    'sprite': 'sprites/demo/main.png',
    'cell_w': 40,
    'cell_h': 40,
    'frames': 16,
    'fps': 15,
    'scale': 2.0,
    'hp': 50,
    'art': {
        'rot': 'upright',
        'states': {
            'idle': {'sprite': 'sprites/demo/idle.png', 'width': 40, 'height': 40},
            'hurt': {'sprite': 'sprites/demo/hurt.png', 'frames': 2, 'fps': 10, 'width': 40, 'height': 40},
        },
    },
    'ai': {'mode': 'walk', 'walk_every': 20, 'walk_duration': 20, 'detect_radius': 0},
})
idle_a = actor.spawn(idle_only_spec, lua.table_from({'x': 200.0, 'y': 200.0}))
idle_st = actor.state(idle_a)

def draw_one():
    BRUSH_QUADS.clear()
    for fn in DRAW_HOOKS:
        fn()
    for sp, args in BRUSH_QUADS:
        if sp.startswith('sprites/demo/'):
            return {'sprite': sp, 'x': args[0], 'y': args[1], 'w': args[2], 'h': args[3], 'ang': args[4], 'frame': args[5]}
    return None

idle_st['ai_state'] = 'idle'
WORLD['frame'] = 500
d_idle = draw_one()
check(
    'main sprite + idle override draws idle sprite when idle, at 2x scale (not 4x), and frame 0 (not inheriting 16)',
    d_idle is not None
    and d_idle['sprite'] == 'sprites/demo/idle.png'
    and abs(abs(d_idle['w']) - 80.0) < 0.01
    and abs(d_idle['h'] - 80.0) < 0.01
    and d_idle['frame'] == 0,
    repr(d_idle),
)

for non_idle_mode in ('walk', 'jump', 'fly', 'chase', 'orbit', 'dive', 'alert'):
    idle_st['ai_state'] = non_idle_mode
    d_other = draw_one()
    check(
        f'main sprite + idle override draws main sprite during {non_idle_mode} (not hijacked by idle)',
        d_other is not None
        and d_other['sprite'] == 'sprites/demo/main.png'
        and abs(abs(d_other['w']) - 80.0) < 0.01,
        f'mode={non_idle_mode} draw={d_other!r}',
    )

# 9b. Surviving hit triggers hurt state sprite for 15 ticks then returns to normal state
idle_st['ai_state'] = 'walk'
WORLD['frame'] = 600
idle_a.raw_spec['on']['hit'](idle_a, lua.table_from({'damage': 10}))
d_hurt = draw_one()
WORLD['frame'] = 620
d_after_hurt = draw_one()
check(
    'surviving hit displays hurt state sprite briefly then returns to normal sprite',
    d_hurt is not None and d_hurt['sprite'] == 'sprites/demo/hurt.png'
    and d_after_hurt is not None and d_after_hurt['sprite'] == 'sprites/demo/main.png',
    f'hurt={d_hurt!r} after={d_after_hurt!r}',
)
idle_a.remove(idle_a)

# 9c. Non-AI actor with rot="roam" tilts while moving instead of staying locked at 0 deg
roam_no_ai_spec = to_lua({
    'sprite': 'sprites/demo/main.png',
    'speed': 0,
    'art': {'rot': 'roam', 'tilt_up': 30, 'tilt_down': 30, 'turn_rate': 1.0},
})
roam_a = actor.spawn(roam_no_ai_spec, lua.table_from({'x': 200.0, 'y': 200.0}))
roam_a.vx = 4.0
roam_a.vy = -4.0
WORLD['frame'] = 700
roam_a.raw_spec['on']['frame'](roam_a)
roam_st = actor.state(roam_a)
check(
    'non-AI actor with rot="roam" tilts with velocity instead of locking at 0',
    abs(float(roam_st['angle']) - (-30.0)) < 0.5,
    f'angle={roam_st["angle"]!r}',
)
roam_a.remove(roam_a)

if fails > 0:
    print(f'\n{fails} actor harness check(s) failed')
    sys.exit(1)
print('\nactor harness: all checks passed')
