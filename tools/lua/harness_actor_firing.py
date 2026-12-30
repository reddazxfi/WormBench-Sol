"""Run `wfws_actor` + `wfws_actor_firing` + `wfws_firing` against a fake `wa` engine in `lupa`.

Tests:
  1. Discrete ballistic solver accuracy with gravity and wind (error < 1 px).
  2. Terrain arc clearance rejects blocked flat trajectories and selects a higher clear lob.
  3. Walking `standoff` moves toward target when dist > standoff_max, stops and stands still
     when dist <= standoff_max AND when dist < standoff_min (never backpedals).
  4. `move_while_firing = "pause"` stops motion during windup/burst; `require_grounded = true`
     prevents firing while airborne.
  5. Sequential burst (`burst_count = 3`, `burst_interval_ms = 100`, `pellets = 2`),
     `windup_ticks`, `cooldown_ticks`, `ammo_per_turn` reset on `wa.on.turn_start`,
     and `max_volleys` + `die_when_empty`.
  6. Neutral / map-placed owner fallback (`owner = "none"` resolves a living worm).
  7. Detached beam firing + `ignore_actor_id` self-hit protection in `wfws_firing`.
  8. Body + Head draw order (`front` vs `back`), independent `team_tint` (base tinted +
     head untinted, and vice versa), and `flip_with_facing` when aiming left.

    python tools/lua/harness_actor_firing.py
"""
import math
import os
import random
import sys

from lupa import LuaRuntime

SDK_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    'spec',
    'lua_sdk',
    'wfws_sdk',
    'lib',
)
ACTOR_LUA = os.path.join(SDK_DIR, 'wfws_actor.lua')
ACTOR_FIRING_LUA = os.path.join(SDK_DIR, 'wfws_actor_firing.lua')
FIRING_LUA = os.path.join(SDK_DIR, 'wfws_firing.lua')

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
    'gravity': 0.24,
    'wind': 0.0,
    'rng': random.Random(42),
    'feet_override': True,
    'trace_fn': None,
}
WORMS = []
LAUNCHES = []
MINES = []
FIRES = []
SOUNDS = []
DRAW_HOOKS = []
TURN_START_HOOKS = []
BRUSH_DRAWS = []
ACTOR_HITS = []
NEXT_ID = [1]

wa = lua.table()
wa._mod = 'test.turret'
wa.log = lambda msg: None
wa.msg = lua.table()
wa.depth = lua.table()
wa.depth.BEHIND = 7
wa.depth.EFFECTS = 8
wa.depth.FRONT = 9

wa.world = lua.table()
wa.world.frame = lambda: WORLD['frame']
wa.world.water = lambda: WORLD['water']
wa.world.gravity = lambda: WORLD['gravity']
wa.world.wind = lambda: WORLD['wind']
wa.world.explode = lambda spec: None

wa.random = lambda a, b: WORLD['rng'].randint(int(a), int(b))
wa.math = lua.table()
wa.math.sin = math.sin
wa.math.cos = math.cos
wa.math.atan = math.atan2

wa.land = lua.table()
wa.land.solid = lambda x, y: False
wa.land.trace = lambda x0, y0, x1, y1: WORLD['trace_fn'](x0, y0, x1, y1) if WORLD['trace_fn'] else None
wa.land.cut = lambda *args, **kwargs: None

wa.worms = lua.table()
wa.worms.all = lambda *args: to_lua(WORMS)

wa.sound = lua.table()
wa.sound.play = lambda target, snd, prio=8: SOUNDS.append((snd, prio))

wa.assets = lua.table()
wa.assets.load = lambda spec: None

wa.weapons = lua.table()


def fake_launch(spec):
    entry = {}
    for k, v in spec.items():
        entry[k] = v
    LAUNCHES.append(entry)
    return True


wa.weapons.launch = fake_launch

wa.mines = lua.table()
wa.mines.spawn = lambda spec: (MINES.append(dict(spec.items())), True)[1]

wa.fire = lua.table()
wa.fire.spawn = lambda spec: (FIRES.append(dict(spec.items())), True)[1]

wa.on = lua.table()
wa.on.draw = lambda fn: DRAW_HOOKS.append(fn)
wa.on.turn_start = lambda fn: TURN_START_HOOKS.append(fn)
wa.on.missile_frame = lambda fn: None
wa.on.worm_message = lambda fn: None


def make_brush(spec):
    spr = spec['sprite'] if spec and spec['sprite'] else ''
    b = lua.table()
    b.width = 24
    b.height = 24

    def box(_self, x, y, w, h, angle=0, frame=0, color=0xFFFFFFFF, vis=None):
        BRUSH_DRAWS.append({
            'sprite': spr,
            'x': x, 'y': y, 'w': w, 'h': h,
            'angle': angle, 'frame': frame, 'color': int(color),
        })

    b.box = box
    return b


wa.draw = lua.table()
wa.draw.brush = make_brush
wa.draw.fraction = lambda: 0.0
wa.draw.quad = lambda *args: None

wa.actors = lua.table()
ACTORS = []


def fake_spawn(spec):
    aid = NEXT_ID[0]
    NEXT_ID[0] += 1
    a = lua.table()
    a.id = aid
    a.kind = 'actor'
    a.x = spec['x']
    a.y = spec['y']
    a.vx = spec['vx'] or 0
    a.vy = spec['vy'] or 0
    a.facing = 1
    a.alive = True
    a.visible = True
    a.hit_by = 'all'
    a.fits = lambda _self, x, y: y <= 300
    a.on_feet = lambda _self: WORLD['feet_override']
    a.remove = lambda _self: setattr(a, 'alive', False)
    a.gfx = lambda _self, opts: None
    a.hit = lambda _self, h: ACTOR_HITS.append((aid, dict(h.items()) if hasattr(h, 'items') else h))
    a._on = spec['on']
    ACTORS.append(a)
    return a


wa.actors.spawn = fake_spawn
wa.actors.all = lambda *args: to_lua(ACTORS)

lua.globals().wa = wa

# Load modules and register in package.loaded
def load_mod(name, path):
    with open(path, 'r', encoding='utf-8') as f:
        code = f.read()
    mod = lua.execute(code)
    lua.globals().package.loaded[name] = mod
    return mod


firing_mod = load_mod('wf-lib/wfws_firing', FIRING_LUA)
actor_firing_mod = load_mod('wf-lib/wfws_actor_firing', ACTOR_FIRING_LUA)
actor_mod = load_mod('wf-lib/wfws_actor', ACTOR_LUA)


def make_worm(wid, x, y, hp=100, alliance=1, turn=False):
    w = lua.table()
    w.id = wid
    w.kind = 'worm'
    w.x = x
    w.y = y
    w.vx = 0.0
    w.vy = 0.0
    w.hp = hp
    w.alliance = alliance
    w.alive = hp > 0
    w.visible = True
    w.turn = turn
    w.facing = 1
    return w


def tick_actor(a, n=1):
    for _ in range(n):
        WORLD['frame'] += 1
        if a.alive and a._on and a._on['frame']:
            a._on['frame'](a)


passed = 0
failed = 0


def check(name, cond, detail=''):
    global passed, failed
    if cond:
        passed += 1
        print(f'  PASS  {name}')
    else:
        failed += 1
        print(f'  FAIL  {name}  ({detail})')


def reset():
    WORLD['frame'] = 100
    WORLD['gravity'] = 0.24
    WORLD['wind'] = 0.0
    WORLD['feet_override'] = True
    WORLD['trace_fn'] = None
    WORMS.clear()
    LAUNCHES.clear()
    MINES.clear()
    FIRES.clear()
    SOUNDS.clear()
    BRUSH_DRAWS.clear()
    ACTOR_HITS.clear()
    ACTORS.clear()


# ---------------------------------------------------------------------------
# 1. Discrete ballistic solver accuracy with gravity & wind
# ---------------------------------------------------------------------------
reset()
WORLD['gravity'] = 0.24
WORLD['wind'] = 0.03
slot = to_lua({'min_speed': 4, 'max_speed': 28, 'wind_factor': 1.0, 'gravity_factor': 1.0})
fcfg = to_lua({'check_terrain_arc': False, 'arc_pref': 'auto', 'lead_factor': 0})
sol = actor_firing_mod.solve_ballistic(100, 300, 340, 260, 0, 0, slot, fcfg, None)
check('ballistic solver returns solution under gravity+wind', sol is not None and sol['ok'] is True)
if sol is not None:
    x, y = 100.0, 300.0
    vx, vy = float(sol['vx']), float(sol['vy'])
    T = int(sol['T'])
    for _ in range(T):
        vx += WORLD['wind']
        vy += WORLD['gravity']
        x += vx
        y += vy
    err = math.hypot(x - 340.0, y - 260.0)
    check('discrete ballistic simulation hits target within 1 px', err < 1.0, f'err={err:.4f}, T={T}')

# ---------------------------------------------------------------------------
# 2. Terrain clearance rejects blocked flat arc and picks higher clear lob
# ---------------------------------------------------------------------------
reset()
WORLD['gravity'] = 0.24
WORLD['wind'] = 0.0


def wall_trace(x0, y0, x1, y1):
    # Vertical wall at x=220 from y=250 down to y=500.
    if (x0 <= 220 <= x1) or (x1 <= 220 <= x0):
        t = (220 - x0) / (x1 - x0) if abs(x1 - x0) > 1e-6 else 0.5
        ym = y0 + (y1 - y0) * t
        if ym >= 250:
            return {'x': 220, 'y': ym}
    return None


WORLD['trace_fn'] = wall_trace
slot_no_wind = to_lua({'min_speed': 4, 'max_speed': 28, 'wind_factor': 0.0, 'gravity_factor': 1.0})
sol_no_check = actor_firing_mod.solve_ballistic(
    100, 300, 340, 300, 0, 0, slot_no_wind, to_lua({'check_terrain_arc': False, 'arc_pref': 'auto'}), None
)
sol_clear = actor_firing_mod.solve_ballistic(
    100, 300, 340, 300, 0, 0, slot_no_wind, to_lua({'check_terrain_arc': True, 'arc_pref': 'auto'}), None
)
check('terrain trace finds clear higher lob over wall', sol_clear is not None and sol_no_check is not None)
if sol_clear is not None and sol_no_check is not None:
    check(
        'clear lob takes longer flight time (higher arc) than blocked flat arc',
        int(sol_clear['T']) > int(sol_no_check['T']),
        f'clear T={sol_clear["T"]}, blocked T={sol_no_check["T"]}',
    )

# ---------------------------------------------------------------------------
# 3. Walking standoff: chases when far, stops & stands still when <= standoff_max (and < standoff_min)
# ---------------------------------------------------------------------------
reset()
enemy = make_worm(10, 400, 300, hp=100, alliance=1)
WORMS.append(enemy)
walker = actor_mod.spawn(to_lua({
    'x': 100, 'y': 300, 'gravity': 1, 'persist': True, 'check_spawn': False,
    'ai': {
        'mode': 'walk', 'walk_speed': 4, 'detect_radius': 500, 'sense_every': 1,
        'aggro_on': 'always',
        'engage': {'mode': 'standoff', 'standoff_min': 120, 'standoff_max': 180},
    },
}))
tick_actor(walker, 40)
dist_after_walk = abs(enemy.x - walker.x)
check('walk standoff closes in from 300 px to <= 180 px', dist_after_walk <= 185 and walker.x > 180, f'x={walker.x}, dist={dist_after_walk}')
# Move enemy inside standoff_min (too close): walker must stand still, NOT backpedal!
enemy.x = walker.x + 60
x_before = walker.x
tick_actor(walker, 20)
check('walk standoff stands still inside standoff_min (never backpedals)', abs(walker.x - x_before) < 0.01, f'before={x_before}, after={walker.x}')

# ---------------------------------------------------------------------------
# 4. Sequential burst, windup, cooldown, move_while_firing="pause", require_grounded, ammo reset
# ---------------------------------------------------------------------------
reset()
owner_w = make_worm(1, 50, 300, hp=100, alliance=0, turn=True)
enemy_w = make_worm(2, 260, 300, hp=100, alliance=1)
WORMS.extend([owner_w, enemy_w])
WORLD['feet_override'] = False  # airborne!
soldier = actor_mod.spawn(to_lua({
    'x': 100, 'y': 200, 'gravity': 1, 'persist': True, 'check_spawn': False,
    'ai': {
        'mode': 'walk', 'walk_speed': 3, 'detect_radius': 400, 'sense_every': 1,
        'aggro_on': 'always', 'engage': {'mode': 'standoff', 'standoff_min': 80, 'standoff_max': 220},
    },
    'firing': {
        'enabled': True, 'active_on': 'always', 'aim_mode': 'direct', 'los': False,
        'min_range': 10, 'max_range': 400, 'sense_every': 1, 'aggro_on': 'always',
        'windup_ticks': 5, 'burst_count': 3, 'burst_interval_ms': 100, 'pellets': 2,
        'cooldown_ticks': 30, 'ammo_per_turn': 1, 'max_volleys': 2, 'die_when_empty': True,
        'move_while_firing': 'pause', 'require_grounded': True,
        'payloads': [{'kind': 'missile', 'source': 'stock', 'weapon': 'stock.bazooka', 'weight': 100, 'min_speed': 15, 'max_speed': 20}],
    },
}), to_lua({'worm': owner_w, 'x': 100, 'y': 200}))
tick_actor(soldier, 20)
check('require_grounded prevents firing while airborne', len(LAUNCHES) == 0, f'launches={len(LAUNCHES)}')
soldier.y = 300
WORLD['feet_override'] = True
tick_actor(soldier, 25)
check('burst=3 pellets=2 fires 6 shots after windup', len(LAUNCHES) == 6, f'launches={len(LAUNCHES)}')
tick_actor(soldier, 60)
check('ammo_per_turn=1 stops firing more volleys in same turn', len(LAUNCHES) == 6, f'launches={len(LAUNCHES)}')
# Fire turn_start hook -> resets ammo_per_turn
for hook in TURN_START_HOOKS:
    hook()
tick_actor(soldier, 40)
check('turn_start resets ammo_per_turn and max_volleys=2 fires second volley', len(LAUNCHES) == 12, f'launches={len(LAUNCHES)}')
check('die_when_empty removes actor after max_volleys=2', soldier.alive is False, f'alive={soldier.alive}')

# ---------------------------------------------------------------------------
# 5. Neutral owner fallback (owner = "none" resolves living worm)
# ---------------------------------------------------------------------------
reset()
alive_w = make_worm(7, 320, 300, hp=80, alliance=1)
WORMS.append(alive_w)
neutral_turret = actor_mod.spawn(to_lua({
    'x': 120, 'y': 300, 'gravity': 1, 'persist': True, 'check_spawn': False,
    'firing': {
        'enabled': True, 'active_on': 'always', 'aim_mode': 'direct', 'los': False,
        'min_range': 10, 'max_range': 400, 'sense_every': 1, 'aggro_on': 'always',
        'windup_ticks': 0, 'burst_count': 1, 'cooldown_ticks': 100,
        'payloads': [{'kind': 'missile', 'source': 'stock', 'weapon': 'stock.grenade', 'weight': 100, 'min_speed': 10, 'max_speed': 18}],
    },
}), to_lua({'map': True, 'owner': 'none', 'alliance': -1}))
tick_actor(neutral_turret, 5)
check('neutral map-placed turret resolves a valid worm owner for launch', len(LAUNCHES) == 1 and LAUNCHES[0]['owner'].id == 7, f'launches={LAUNCHES}')

# ---------------------------------------------------------------------------
# 6. Head draw order (front vs back), independent team_tint, flip_with_facing
# ---------------------------------------------------------------------------
reset()
enemy_l = make_worm(20, 50, 300, hp=100, alliance=1)
owner_t = make_worm(21, 150, 300, hp=100, alliance=0)
WORMS.extend([enemy_l, owner_t])
# Base tinted = True, Head tinted = False, layer = 'back'
t_back = actor_mod.spawn(to_lua({
    'x': 200, 'y': 300, 'sprite': 'sprites/test/base.png', 'team_tint': True, 'check_spawn': False,
    'head': {
        'enabled': True, 'sprite': 'sprites/test/head.png', 'layer': 'back',
        'team_tint': False, 'flip_with_facing': True, 'aim_mode': 'target', 'turn_rate': 1.0,
    },
    'ai': {'mode': 'none'},
}), to_lua({'worm': owner_t}))
# Manually lock target so head aims left toward enemy_l (x=50 < 200)
st_back = actor_mod.state(t_back)
st_back['target_id'] = 20
tick_actor(t_back, 2)
BRUSH_DRAWS.clear()
for fn in DRAW_HOOKS:
    fn()
check('head layer=back draws head before base', len(BRUSH_DRAWS) == 2 and BRUSH_DRAWS[0]['sprite'] == 'sprites/test/head.png' and BRUSH_DRAWS[1]['sprite'] == 'sprites/test/base.png', str(BRUSH_DRAWS))
if len(BRUSH_DRAWS) == 2:
    check('head team_tint=false stays untinted while base team_tint=true is tinted', BRUSH_DRAWS[0]['color'] == 0xFFFFFFFF and BRUSH_DRAWS[1]['color'] == 0xFFFF6447, f'head={hex(BRUSH_DRAWS[0]["color"])}, base={hex(BRUSH_DRAWS[1]["color"])}')
    check('head flip_with_facing flips h negative when aiming left', BRUSH_DRAWS[0]['h'] < 0, f'h={BRUSH_DRAWS[0]["h"]}')

# ---------------------------------------------------------------------------
# 7. Beam ignore_actor_id self-hit protection in wfws_firing
# ---------------------------------------------------------------------------
reset()
self_actor = fake_spawn({'x': 100, 'y': 300, 'vx': 0, 'vy': 0, 'on': lua.table()})
other_actor = fake_spawn({'x': 160, 'y': 300, 'vx': 0, 'vy': 0, 'on': lua.table()})
beam_spec = to_lua({
    'range': 200, 'buffer': 0, 'grow': 0, 'hold': 2, 'fade': 0,
    'hits': 'corridor', 'width': 20, 'damage': [10, 10], 'targets': 'all',
    'detached': True, 'ignore_actor_id': self_actor.id,
})
firing_mod.beam(to_lua({
    'x': 100, 'y': 300, 'vx': 1, 'vy': 0,
    'owner_actor': self_actor, 'ignore_actor_id': self_actor.id,
}), beam_spec)
# Step beam frame callbacks if registered
hit_ids = [aid for aid, _ in ACTOR_HITS]
check('beam ignore_actor_id never damages spawning actor itself', self_actor.id not in hit_ids, f'hit_ids={hit_ids}')

# ---------------------------------------------------------------------------
# 8. Base art.rotation_deg (mirrors with facing) & per-state offset/rotation overrides
# ---------------------------------------------------------------------------
reset()
b_actor = actor_mod.spawn(to_lua({
    'x': 200, 'y': 300, 'sprite': 'sprites/test/base_rot.png', 'origin': 'center', 'check_spawn': False,
    'art': {
        'rot': 'upright',
        'offset_x': 5,
        'offset_y': -4,
        'rotation_deg': 20,
        'states': {
            'hurt': {'sprite': 'sprites/test/hurt.png', 'offset_x': 0, 'offset_y': -12, 'rotation_deg': -15},
        },
    },
}))
st_b = actor_mod.state(b_actor)
st_b['facing'] = 1
BRUSH_DRAWS.clear()
for fn in DRAW_HOOKS:
    fn()
b_draws = [d for d in BRUSH_DRAWS if d['sprite'] == 'sprites/test/base_rot.png']
check('base art.rotation_deg=20 draws at +20 deg facing right', len(b_draws) == 1 and abs(b_draws[0]['angle'] - math.radians(20)) < 1e-4 and b_draws[0]['x'] == 205 and b_draws[0]['y'] == 296, str(b_draws))
st_b['facing'] = -1
BRUSH_DRAWS.clear()
for fn in DRAW_HOOKS:
    fn()
b_draws = [d for d in BRUSH_DRAWS if d['sprite'] == 'sprites/test/base_rot.png']
check('base art.rotation_deg=20 mirrors to -20 deg facing left', len(b_draws) == 1 and abs(b_draws[0]['angle'] - math.radians(-20)) < 1e-4, str(b_draws))
st_b['facing'] = 1
st_b['hurt_start'] = WORLD['frame']
st_b['hurt_until'] = WORLD['frame'] + 20
BRUSH_DRAWS.clear()
for fn in DRAW_HOOKS:
    fn()
h_draws = [d for d in BRUSH_DRAWS if d['sprite'] == 'sprites/test/hurt.png']
check('state override preserves offset_x=0, offset_y=-12, rotation_deg=-15', len(h_draws) == 1 and h_draws[0]['x'] == 200 and h_draws[0]['y'] == 288 and abs(h_draws[0]['angle'] - math.radians(-15)) < 1e-4, str(h_draws))

# ---------------------------------------------------------------------------
# 9. Audit regressions: nested launch missile patch, fractional weights,
#    empty_sound once/turn, and mid-burst dead-target abort/cooldown
# ---------------------------------------------------------------------------
reset()
enemy9 = make_worm(901, 220, 300, hp=100, alliance=2, turn=False)
WORMS.append(enemy9)
t9 = actor_mod.spawn(to_lua({
    'x': 100, 'y': 300, 'sprite': False, 'check_spawn': False, 'gravity': 0,
    'firing': {
        'enabled': True,
        'aim_mode': 'direct',
        'windup_ticks': 0,
        'burst_count': 2,
        'burst_interval_ms': 40,
        'cooldown_ticks': 20,
        'ammo_per_turn': 1,
        'empty_sound': 77,
        'reaim_each_shot': True,
        'payloads': [
            {
                'kind': 'missile',
                'weapon': 'stock.grenade',
                'weight': 0.3,
                'override_fuse': 1234,
                'override_power': 65,
                'max_speed': 20,
            },
            {
                'kind': 'missile',
                'weapon': 'stock.grenade',
                'weight': 0.2,
                'override_fuse': 1234,
                'override_power': 65,
                'max_speed': 20,
            },
        ],
    },
}))
st9 = actor_mod.state(t9)
WORLD['frame'] = 200
actor_firing_mod.step(t9, st9, 200, lambda *a: True, lambda _a, s, p: SOUNDS.append((s, p)), None, None)
actor_firing_mod.step(t9, st9, 200, lambda *a: True, lambda _a, s, p: SOUNDS.append((s, p)), None, None)
check(
    'launch nests fuse and explosion.power inside missile table (no top-level keys)',
    len(LAUNCHES) == 1
    and LAUNCHES[0].get('fuse') is None
    and LAUNCHES[0].get('power') is None
    and LAUNCHES[0].get('missile') is not None
    and int(LAUNCHES[0]['missile']['fuse']) == 1234
    and int(LAUNCHES[0]['missile']['explosion']['power']) == 65,
    str(LAUNCHES),
)
# Kill target mid-burst before shot 2
enemy9.hp = 0
enemy9.alive = False
actor_firing_mod.step(t9, st9, 202, lambda *a: True, lambda _a, s, p: SOUNDS.append((s, p)), None, None)
check(
    'mid-burst invalid target aborts shot 2 into cooldown instead of shooting corpse',
    len(LAUNCHES) == 1 and st9['fire_phase'] == 'cooldown',
    f'launches={len(LAUNCHES)}, phase={st9["fire_phase"]}',
)
# Revive target and advance past cooldown: ammo_per_turn=1 exhausted -> empty_sound fires once
enemy9.hp = 100
enemy9.alive = True
SOUNDS.clear()
actor_firing_mod.step(t9, st9, 225, lambda *a: True, lambda _a, s, p: SOUNDS.append((s, p)), None, None)
actor_firing_mod.step(t9, st9, 226, lambda *a: True, lambda _a, s, p: SOUNDS.append((s, p)), None, None)
actor_firing_mod.step(t9, st9, 227, lambda *a: True, lambda _a, s, p: SOUNDS.append((s, p)), None, None)
check(
    'empty_sound plays once per turn when out of ammo with a valid target',
    [s for s, _ in SOUNDS].count(77) == 1,
    f'sounds={SOUNDS}',
)
for fn in TURN_START_HOOKS:
    fn()
SOUNDS.clear()
actor_firing_mod.step(t9, st9, 240, lambda *a: True, lambda _a, s, p: SOUNDS.append((s, p)), None, None)
check('turn_start resets turn_shots_used so turret can fire again', st9['turn_shots_used'] == 0)

# ---------------------------------------------------------------------------
# 10. Draw hook never mutates ACTORS/ACTOR_IDS on dead actors; turn_start cleans up
# ---------------------------------------------------------------------------
reset()
d10 = actor_mod.spawn(to_lua({
    'x': 200, 'y': 300, 'sprite': 'sprites/test/dead_draw.png', 'check_spawn': False,
    'art': {'rot': 'upright'},
}))
d10['alive'] = False
for fn in DRAW_HOOKS:
    fn()
check('wa.on.draw does not clear dead actor state (online desync guard)', actor_mod.state(d10) is not None)
for fn in TURN_START_HOOKS:
    fn()
check('turn_start deterministically prunes dead actor state', actor_mod.state(d10) is None)

# ---------------------------------------------------------------------------
# 11. stop_on_damage = true halts AI & firing until next turn_start
# ---------------------------------------------------------------------------
reset()
enemy11 = make_worm(1101, 240, 300, hp=100, alliance=2, turn=False)
WORMS.append(enemy11)
a11 = actor_mod.spawn(to_lua({
    'x': 100, 'y': 300, 'sprite': False, 'check_spawn': False, 'gravity': 0,
    'hp': 100,
    'stop_on_damage': True,
    'firing': {
        'enabled': True,
        'aim_mode': 'direct',
        'windup_ticks': 0,
        'burst_count': 1,
        'cooldown_ticks': 10,
        'payloads': [{
            'kind': 'missile',
            'weapon': 'stock.grenade',
            'weight': 100,
            'max_speed': 20,
        }],
    },
}))
st11 = actor_mod.state(a11)
WORLD['frame'] = 10
a11._on['hit'](a11, to_lua({'damage': 12, 'vx': 0, 'vy': 0}))
check('stop_on_damage sets turn_disabled on damage', st11['turn_disabled'] == True)
a11._on['frame'](a11)
WORLD['frame'] = 11
a11._on['frame'](a11)
check('stop_on_damage halts firing during current turn', len(LAUNCHES) == 0, f'launches={len(LAUNCHES)}')
for fn in TURN_START_HOOKS:
    fn()
check('turn_start clears turn_disabled', st11['turn_disabled'] == False)
WORLD['frame'] = 20
a11._on['frame'](a11)
WORLD['frame'] = 21
a11._on['frame'](a11)
check('actor resumes firing after turn_start', len(LAUNCHES) >= 1, f'launches={len(LAUNCHES)}')

# ---------------------------------------------------------------------------
# 12. Hitbox-aware launch offset + stock.grenade 3000ms default fuse safety
# ---------------------------------------------------------------------------
reset()
enemy12 = make_worm(1201, 260, 300, hp=100, alliance=2, turn=False)
WORMS.append(enemy12)
a12 = actor_mod.spawn(to_lua({
    'x': 100, 'y': 300, 'sprite': False, 'check_spawn': False, 'gravity': 0,
    'body': {'shape': 'worm', 'layer': 'object', 'hits': {'land': True}, 'hit_by': 'all'},
    'firing': {
        'enabled': True,
        'aim_mode': 'direct',
        'windup_ticks': 0,
        'burst_count': 1,
        'cooldown_ticks': 20,
        'muzzle_offset_x': 0,
        'muzzle_offset_y': 0,
        'payloads': [{
            'kind': 'missile',
            'weapon': 'stock.grenade',
            'weight': 100,
            'auto_fuse': False,
            'max_speed': 20,
        }],
    },
}))
st12 = actor_mod.state(a12)
WORLD['frame'] = 30
actor_firing_mod.step(a12, st12, 30, lambda *a: True, None, None, None)
actor_firing_mod.step(a12, st12, 30, lambda *a: True, None, None, None)
dist12 = math.hypot(LAUNCHES[0]['x'] - 100.0, LAUNCHES[0]['y'] - 300.0) if LAUNCHES else 0.0
check(
    'worm hitbox clearance launches missile >= 22 px from actor center',
    len(LAUNCHES) == 1 and dist12 >= 21.9,
    f'dist={dist12:.2f}, launches={LAUNCHES}',
)
check(
    'stock.grenade without auto_fuse/override_fuse defaults missile.fuse to 3000 ms',
    len(LAUNCHES) == 1 and LAUNCHES[0].get('missile') is not None and int(LAUNCHES[0]['missile']['fuse']) == 3000,
    str(LAUNCHES),
)

# ---------------------------------------------------------------------------
# 13. detect_delay_ms = 400 delays first shot by 20 ticks, cancels/resets cleanly
# ---------------------------------------------------------------------------
reset()
enemy13 = make_worm(1301, 240, 300, hp=100, alliance=2, turn=False)
WORMS.append(enemy13)
a13 = actor_mod.spawn(to_lua({
    'x': 100, 'y': 300, 'sprite': False, 'check_spawn': False, 'gravity': 0,
    'firing': {
        'enabled': True,
        'aim_mode': 'direct',
        'detect_delay_ms': 400,
        'windup_ticks': 0,
        'burst_count': 1,
        'cooldown_ticks': 20,
        'payloads': [{
            'kind': 'missile',
            'weapon': 'stock.grenade',
            'weight': 100,
            'max_speed': 20,
        }],
    },
}))
st13 = actor_mod.state(a13)
WORLD['frame'] = 100
actor_firing_mod.step(a13, st13, 100, lambda *a: True, None, None, None)
check('detect_delay_ms enters detect_delay phase', st13['fire_phase'] == 'detect_delay' and len(LAUNCHES) == 0)
actor_firing_mod.step(a13, st13, 119, lambda *a: True, None, None, None)
check('detect_delay_ms does not fire at tick +19', len(LAUNCHES) == 0)
enemy13.hp = 0
enemy13.alive = False
actor_firing_mod.step(a13, st13, 120, lambda *a: True, None, None, None)
check('detect_delay cancels and resets when target dies', st13['fire_phase'] == 'idle' and st13['fire_had_target'] == False and len(LAUNCHES) == 0)
enemy13.hp = 100
enemy13.alive = True
actor_firing_mod.step(a13, st13, 130, lambda *a: True, None, None, None)
actor_firing_mod.step(a13, st13, 149, lambda *a: True, None, None, None)
check('re-acquired target waits full 20 ticks again', len(LAUNCHES) == 0)
actor_firing_mod.step(a13, st13, 150, lambda *a: True, None, None, None)
actor_firing_mod.step(a13, st13, 150, lambda *a: True, None, None, None)
check('fires once detect_delay_ms expires (+20 ticks)', len(LAUNCHES) == 1, f'launches={len(LAUNCHES)}')

# ---------------------------------------------------------------------------
# 14. sounds.enemy_detect plays once & delays sounds.detect (aggro) by 500 ms (25 ticks)
# ---------------------------------------------------------------------------
reset()
enemy14 = make_worm(1401, 240, 300, hp=100, alliance=2, turn=False)
WORMS.append(enemy14)
timed_sounds = []
orig_play = lua.globals()['wa']['sound']['play']
lua.globals()['wa']['sound']['play'] = lambda tgt, snd, prio=8: timed_sounds.append((WORLD['frame'], snd))
a14 = actor_mod.spawn(to_lua({
    'x': 100, 'y': 300, 'sprite': False, 'check_spawn': False, 'gravity': 0,
    'sounds': {'enemy_detect': 501, 'detect': 502},
    'firing': {
        'enabled': True,
        'aim_mode': 'direct',
        'detect_delay_ms': 0,
        'windup_ticks': 0,
        'burst_count': 1,
        'cooldown_ticks': 5,
        'payloads': [{
            'kind': 'missile',
            'weapon': 'stock.grenade',
            'weight': 100,
            'max_speed': 20,
        }],
    },
}))
WORLD['frame'] = 200
a14._on['frame'](a14)
for f in range(201, 226):
    WORLD['frame'] = f
    a14._on['frame'](a14)
enemy_plays = [f for f, s in timed_sounds if s == 501]
aggro_plays = [f for f, s in timed_sounds if s == 502]
check(
    'enemy_detect plays once on first detection and delays aggro detect by 25 ticks (500 ms)',
    enemy_plays == [200] and aggro_plays == [225],
    f'sounds={timed_sounds}',
)
# Drop target then re-acquire: enemy_detect must NOT replay; detect plays immediately.
enemy14.hp = 0
enemy14.alive = False
WORLD['frame'] = 235
a14._on['frame'](a14)
WORLD['frame'] = 236
a14._on['frame'](a14)
enemy14.hp = 100
enemy14.alive = True
WORLD['frame'] = 250
a14._on['frame'](a14)
enemy_plays2 = [f for f, s in timed_sounds if s == 501]
aggro_plays2 = [f for f, s in timed_sounds if s == 502]
check(
    'subsequent lock-on skips enemy_detect and plays aggro detect immediately',
    enemy_plays2 == [200] and aggro_plays2 == [225, 250],
    f'sounds={timed_sounds}',
)
lua.globals()['wa']['sound']['play'] = orig_play

print(f'\nactor firing harness: {passed} passed, {failed} failed')
sys.exit(1 if failed > 0 else 0)
