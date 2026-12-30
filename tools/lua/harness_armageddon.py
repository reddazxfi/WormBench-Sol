"""Run `wfws_armageddon.lua` + `wfws_firing.lua` against a fake `wa` in Lua 5.5 (`lupa`).

Verifies:
  1. Drop count, interval + jitter cadence, launch angle bounds, back-projected
     spawn X, and lockstep determinism (identical RNG seed -> identical sequence).
  2. Weighted 3-payload mix: missile (`wa.weapons.launch`), Minegeddon
     (`wa.mines.spawn` with 1.1 `triggered` + `terrain_keep_speed_pct` +
     post-spawn gravity/wind), and Orbital Sky Beam.
  3. Sky beam trace from spawnpoint to `wa.world.water()`, 50% penetration origin
     placement, `detached = true`, `live_aim = false`, `spare_shooter = false`,
     capped 5-shot sequence, and FIFO beam queueing when active beams hit 24.
  4. Pool-overflow retry without softlock, owner death mid-rain, and clean
     `turn_end` cancellation.

    python tools/lua/harness_armageddon.py
"""
import math
import os
import sys

from lupa import LuaRuntime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FIRING_LUA = os.path.join(ROOT, "spec", "lua_sdk", "wfws_sdk", "lib", "wfws_firing.lua").replace("\\", "/")
ARMA_LUA = os.path.join(ROOT, "spec", "lua_sdk", "wfws_sdk", "lib", "wfws_armageddon.lua").replace("\\", "/")


def make_env(seed=4242, map_w=1920, map_h=696, water_y=640, ground_y=500):
    lua = LuaRuntime(unpack_returned_tuples=True)
    state = {
        "frame": 0,
        "rng": seed,
        "next_actor_id": 1,
        "next_missile_id": 1000,
        "fail_launch_count": 0,
        "trace_miss_count": 0,
    }
    launches = []
    mines = []
    traces = []
    sounds = []
    camera_looks = []
    actors = {}
    turn_end_hooks = []

    def next_rng():
        state["rng"] = (state["rng"] * 1103515245 + 12345) & 0x7FFFFFFF
        return state["rng"]

    def wa_random(a, b=None):
        r = next_rng()
        if b is None:
            lo, hi = 1, int(a)
        else:
            lo, hi = int(a), int(b)
        if hi <= lo:
            return lo
        return lo + (r % (hi - lo + 1))

    VALID_TRACE_WITH = {"terrain", "worms", "oil", "mines", "crates", "graves", "missiles", "actors"}

    def wa_world_trace(req):
        if req["with"] is not None:
            for _, k in req["with"].items():
                if k not in VALID_TRACE_WITH:
                    raise ValueError(f"wa.world.trace: unknown with target {k!r}")
        x0, y0, x1, y1 = float(req["x0"]), float(req["y0"]), float(req["x1"]), float(req["y1"])
        traces.append((x0, y0, x1, y1))
        if state["trace_miss_count"] > 0:
            state["trace_miss_count"] -= 1
            return None
        if y1 >= ground_y and y0 < ground_y and abs(y1 - y0) > 1e-6:
            t = (ground_y - y0) / (y1 - y0)
            hx = x0 + (x1 - x0) * t
            return lua.table_from({"hit": True, "x": hx, "y": ground_y, "nx": 0, "ny": -1})
        return None

    def wa_actors_spawn(spec):
        aid = state["next_actor_id"]
        state["next_actor_id"] += 1
        actor = {
            "id": aid,
            "x": spec["x"] or 0,
            "y": spec["y"] or 0,
            "alive": True,
            "camera": None,
            "holds_turn": bool(spec["holds_turn"]),
            "on": spec["on"],
        }
        a_tbl = lua.table_from({
            "id": aid,
            "kind": "actor",
            "x": actor["x"],
            "y": actor["y"],
            "holds_turn": actor["holds_turn"],
            "alive": True,
        })
        def _remove(_self=None):
            actor["alive"] = False
            a_tbl["alive"] = False
            actors.pop(aid, None)
        a_tbl["remove"] = _remove
        actor["tbl"] = a_tbl
        actors[aid] = actor
        return a_tbl

    def wa_weapons_launch(req):
        if state["fail_launch_count"] > 0:
            state["fail_launch_count"] -= 1
            return None
        mid = state["next_missile_id"]
        state["next_missile_id"] += 1
        launches.append({
            "frame": state["frame"],
            "weapon": req["weapon"],
            "x": float(req["x"]),
            "y": float(req["y"]),
            "vx": float(req["vx"]),
            "vy": float(req["vy"]),
            "missile": dict(req["missile"].items()) if req["missile"] else None,
        })
        return mid

    def wa_mines_spawn(req):
        m_tbl = lua.table_from({
            "id": 2000 + len(mines),
            "kind": "mine",
            "gravity": 1.0,
            "wind": 1.0,
        })
        mines.append({
            "frame": state["frame"],
            "owner": req["owner"],
            "x": float(req["x"]),
            "y": float(req["y"]),
            "vx": float(req["vx"]),
            "vy": float(req["vy"]),
            "fuse": req["fuse"],
            "arm": req["arm"],
            "damage": req["damage"],
            "radius": req["radius"],
            "dud_proof": req["dud_proof"],
            "triggered": req["triggered"],
            "terrain_keep_speed_pct": req["terrain_keep_speed_pct"],
            "tbl": m_tbl,
        })
        return m_tbl

    def wa_sound_play(target, snd, prio=8):
        if isinstance(target, dict) or (hasattr(target, "keys") and target["x"] is not None):
            sounds.append((float(target["x"]), float(target["y"]), snd, int(prio)))
        else:
            sounds.append((None, None, snd, int(prio)))

    def wa_sound_play_at(x, y, snd, prio=6):
        sounds.append((x, y, snd, prio))

    wa = lua.eval(
        """
        {
          _mod = "test.armageddon",
          depth = { FRONT = 65536, EFFECTS = 32768, OBJECTS = 16384 },
          msg = { FRAME_FINISH = 1 },
          math = { sin = math.sin, cos = math.cos, atan = math.atan },
          log = function() end,
          draw = {
            brush = function() return { box = function() end, boxes = function() end, line = function() end } end,
            ribbon = function() return { clear = function() end, point = function() end, draw = function() end } end,
            trail = function() return { remove = function() end } end,
            quad = function() end,
          },
          worms = { all = function() return {} end },
          mines = { all = function() return {} end },
          crates = { all = function() return {} end },
          oil = { all = function() return {} end },
          actors = { all = function() return {} end },
          land = {
            cut = function() end,
            trace = function() return nil end,
            solid = function() return false end,
          },
          on = {
            draw = function() end,
            worm_message = function() end,
            missile_frame = function() end,
          },
        }
        """
    )
    wa["random"] = wa_random
    wa["world"] = lua.table_from({
        "frame": lambda: state["frame"],
        "size": lambda: lua.table_from({"w": map_w, "h": map_h}),
        "water": lambda: water_y,
        "trace": wa_world_trace,
        "collides": lambda _req: False,
    })
    wa["actors"]["spawn"] = wa_actors_spawn
    wa["weapons"] = lua.table_from({"launch": wa_weapons_launch})
    wa["mines"]["spawn"] = wa_mines_spawn
    wa["sound"] = lua.table_from({"play_at": wa_sound_play_at, "play": wa_sound_play})
    wa["camera"] = lua.table_from({
        "look": lambda x, y, opts=None: camera_looks.append((
            float(x),
            float(y),
            opts["priority"] if opts and opts["priority"] is not None else None,
            opts["fixed"] if opts else False,
        ))
    })
    wa["on"]["turn_end"] = lambda fn: turn_end_hooks.append(fn)

    lua.globals()["wa"] = wa

    with open(FIRING_LUA, "r", encoding="utf-8") as f:
        firing = lua.execute(f.read())
    lua.globals()["package"]["loaded"]["wf-lib/wfws_firing"] = firing

    with open(ARMA_LUA, "r", encoding="utf-8") as f:
        arma = lua.execute(f.read())

    def step(ticks=1):
        for _ in range(ticks):
            state["frame"] += 1
            for aid in sorted(list(actors.keys())):
                a = actors.get(aid)
                if a and a["alive"] and a["on"]:
                    a["on"](a["tbl"])

    def trigger_turn_end():
        for fn in list(turn_end_hooks):
            fn()

    worm = lua.table_from({
        "id": 1,
        "kind": "worm",
        "x": 300,
        "y": 480,
        "hp": 100,
        "facing": 1,
        "aim": 0,
        "turn": True,
        "weapon": "test.arma",
    })

    return {
        "lua": lua,
        "state": state,
        "firing": firing,
        "arma": arma,
        "worm": worm,
        "launches": launches,
        "mines": mines,
        "traces": traces,
        "sounds": sounds,
        "camera_looks": camera_looks,
        "actors": actors,
        "step": step,
        "turn_end": trigger_turn_end,
    }


failures = 0
checks = 0


def ok(name, cond, detail=""):
    global failures, checks
    checks += 1
    if not cond:
        failures += 1
        print(f"FAIL: {name}" + (f" ({detail})" if detail else ""))


# 1. Angle bounds, exact count, cadence, back-projected X, lockstep determinism
def run_missile_rain(seed):
    env = make_env(seed=seed)
    lua = env["lua"]
    arma = env["arma"]
    arma.install(
        lua.table_from({"id": "test.arma"}),
        lua.eval(
            """
            {
              count = 20,
              interval_ms = 60,
              interval_jitter_ms = 40,
              spawn_height = 696,
              angle_from = -30,
              angle_to = 15,
              speed = 20,
              speed_variation = 4,
              sound_id = 44,
              sound_chance_pct = 100,
              payloads = {
                { kind = "missile", weapon = "stock.grenade", weight = 100 },
              },
            }
            """
        ),
    )
    arma.fire(lua.table_from({"worm": env["worm"], "weapon": "test.arma"}))
    env["step"](250)
    return env["launches"], len(env["actors"]), len(env["sounds"])


l1, rem1, snd1 = run_missile_rain(777)
l2, rem2, snd2 = run_missile_rain(777)
ok("exact drop count = 20", len(l1) == 20, f"got {len(l1)}")
ok("controller actor removed when done", rem1 == 0, f"left {rem1}")
ok("sound played on every drop at 100%", snd1 == 20, f"got {snd1}")
ok("lockstep determinism across identical seeds", l1 == l2)
for i, item in enumerate(l1):
    deg = math.degrees(math.atan2(item["vx"], item["vy"]))
    ok(f"drop {i} angle within [-30, 15]", -30.05 <= deg <= 15.05, f"deg={deg:.2f}")
    target_x = item["x"] + 696.0 * (item["vx"] / item["vy"])
    ok(f"drop {i} target_x in [0, 1920)", -0.5 <= target_x <= 1920.5, f"tx={target_x:.2f}")


# 2. Weighted 3-payload mix: missile + Minegeddon 1.1 + Orbital Sky Beam
env = make_env(seed=999)
lua = env["lua"]
env["arma"].install(
    lua.table_from({"id": "test.mixed"}),
    lua.eval(
        """
        {
          count = 30,
          interval_ms = 40,
          interval_jitter_ms = 20,
          spawn_height = 696,
          angle_from = -20,
          angle_to = 20,
          speed = 18,
          speed_variation = 2,
          payloads = {
            { kind = "missile", weapon = "stock.bazooka", weight = 40 },
            {
              kind = "mine",
              weapon = "stock.mine",
              weight = 35,
              mine = {
                fuse = 800,
                arm = 0,
                damage = 65,
                radius = 52,
                dud_proof = true,
                triggered = true,
                terrain_keep_speed_pct = 85,
                gravity = 0.75,
                wind = 1.5,
              },
            },
            {
              kind = "beam",
              weapon = "pack.laser",
              weight = 25,
              sequence_mode = "capped",
              max_sequence = 5,
              seq_interval_ms = 40,
              penetration_pct = 50,
              beam = {
                range = 200,
                buffer = 1,
                grow = 0,
                hold = 3,
                fade = 2,
                core0 = 8,
                core1 = 8,
                glow0 = 16,
                glow1 = 8,
                color = 0x38BDF8,
                damage = { 10, 10 },
                interact = "hit",
              },
            },
          },
        }
        """
    ),
)
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.mixed"}))
env["step"](260)
ok("3-payload mix launched missiles", len(env["launches"]) > 0)
ok("3-payload mix spawned mines", len(env["mines"]) > 0)
ok("3-payload mix traced sky beams to water_y", len(env["traces"]) > 0 and all(abs(t[3] - 640.0) < 0.01 for t in env["traces"]))
m0 = env["mines"][0]
ok("Minegeddon 1.1 triggered=true", m0["triggered"] is True)
ok("Minegeddon 1.1 terrain_keep_speed_pct=85", m0["terrain_keep_speed_pct"] == 85)
ok("Minegeddon post-spawn gravity=0.75", abs(m0["tbl"]["gravity"] - 0.75) < 1e-6)
ok("Minegeddon post-spawn wind=1.5", abs(m0["tbl"]["wind"] - 1.5) < 1e-6)
ok("3-payload mix drained cleanly", len(env["actors"]) == 0, f"left {len(env['actors'])}")


# 3. Sky beam exact 50% penetration, detached/hurts_owner/live_aim=false, FIFO queue at 24
env = make_env(seed=101, ground_y=500, water_y=640)
lua = env["lua"]
beam_calls = []
orig_beam = env["firing"]["beam"]

def spy_beam(ev, spec):
    beam_calls.append({
        "frame": env["state"]["frame"],
        "x": float(ev["x"]),
        "y": float(ev["y"]),
        "vx": float(ev["vx"]),
        "vy": float(ev["vy"]),
        "detached": spec["detached"],
        "live_aim": spec["live_aim"],
        "spare_shooter": spec["spare_shooter"],
    })
    return orig_beam(ev, spec)

env["firing"]["beam"] = spy_beam

env["arma"].install(
    lua.table_from({"id": "test.beams"}),
    lua.eval(
        """
        {
          count = 6,
          interval_ms = 20,
          interval_jitter_ms = 0,
          spawn_height = 696,
          angle_from = 0,
          angle_to = 0,
          speed = 20,
          speed_variation = 0,
          max_concurrent_beams = 24,
          payloads = {
            {
              kind = "beam",
              weapon = "pack.orbital",
              weight = 100,
              sequence_mode = "capped",
              max_sequence = 5,
              seq_interval_ms = 20,
              penetration_pct = 50,
              beam = {
                range = 200,
                buffer = 2,
                grow = 0,
                hold = 10,
                fade = 4,
                core0 = 8,
                core1 = 8,
                glow0 = 16,
                glow1 = 8,
                color = 0xFFFFFF,
                damage = { 5, 5 },
                interact = "hit",
              },
            },
          },
        }
        """
    ),
)
# 6 drops * 5 sequence shots = 30 beams total, exceeding cap 24 -> 6 must queue!
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.beams"}))
env["step"](8)
ok("beam cap holds at <= 24 concurrent active", env["firing"].active_beam_count() <= 24, f"active={env['firing'].active_beam_count()}")
ok("queue kept controller alive past drop frames", len(env["actors"]) > 0)
env["step"](80)
ok("all 30 queued sky beams eventually launched", len(beam_calls) == 30, f"got {len(beam_calls)}")
ok("controller and beam actors fully cleaned up", len(env["actors"]) == 0, f"left {len(env['actors'])}")
for idx, bc in enumerate(beam_calls):
    ok(f"beam {idx} detached=true", bc["detached"] is True)
    ok(f"beam {idx} live_aim=false", bc["live_aim"] is False)
    ok(f"beam {idx} hurts_owner (spare_shooter=false)", bc["spare_shooter"] is False)
    # Straight down (dx=0, dy=1), ground_y=500, range=200, 50% pen => y = 500 - 100 = 400
    ok(f"beam {idx} 50% penetration origin y=400", abs(bc["y"] - 400.0) < 0.5, f"y={bc['y']}")


# 4. Pool overflow retry + owner death + turn_end cancellation
env = make_env(seed=222)
lua = env["lua"]
env["state"]["fail_launch_count"] = 3
env["arma"].install(
    lua.table_from({"id": "test.retry"}),
    lua.eval(
        """
        {
          count = 2,
          interval_ms = 20,
          interval_jitter_ms = 0,
          payloads = { { kind = "missile", weapon = "stock.grenade", weight = 100 } },
        }
        """
    ),
)
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.retry"}))
env["step"](20)
ok("pool overflow retries without losing drops", len(env["launches"]) == 2, f"got {len(env['launches'])}")

env = make_env(seed=333)
lua = env["lua"]
env["arma"].install(
    lua.table_from({"id": "test.cancel"}),
    lua.eval(
        """
        {
          count = 20,
          interval_ms = 40,
          interval_jitter_ms = 0,
          stop_on_turn_end = true,
          payloads = { { kind = "missile", weapon = "stock.grenade", weight = 100 } },
        }
        """
    ),
)
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.cancel"}))
env["step"](3)
before_cancel = len(env["launches"])
env["turn_end"]()
env["step"](40)
ok("turn_end cleanly cancels remaining drops", len(env["launches"]) == before_cancel and len(env["actors"]) == 0)

# Default (stop_on_turn_end omitted -> false): rain continues past turn_end to completion.
env = make_env(seed=334)
lua = env["lua"]
env["arma"].install(
    lua.table_from({"id": "test.persist_turn_end"}),
    lua.eval(
        """
        {
          count = 5,
          interval_ms = 20,
          interval_jitter_ms = 0,
          payloads = { { kind = "missile", weapon = "stock.grenade", weight = 100 } },
        }
        """
    ),
)
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.persist_turn_end"}))
env["step"](2)
before_te = len(env["launches"])
env["turn_end"]()
env["step"](20)
ok(
    "default continues launching drops after turn_end",
    before_te < 5 and len(env["launches"]) == 5 and len(env["actors"]) == 0,
    f"before_te={before_te}, after={len(env['launches'])}, actors={len(env['actors'])}",
)

# Owner dies mid-rain during detached sky beams -> rain still completes!
env = make_env(seed=444)
lua = env["lua"]
env["arma"].install(
    lua.table_from({"id": "test.dead_owner"}),
    lua.eval(
        """
        {
          count = 3,
          interval_ms = 20,
          interval_jitter_ms = 0,
          payloads = {
            {
              kind = "beam",
              weapon = "pack.laser",
              weight = 100,
              beam = { range = 200, buffer = 0, grow = 0, hold = 3, fade = 2, damage = { 5, 5 }, interact = "hit" },
            },
          },
        }
        """
    ),
)
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.dead_owner"}))
env["step"](1)
env["worm"]["hp"] = 0
env["step"](30)
ok("detached sky beams finish even after owner dies", len(env["actors"]) == 0 and len(env["traces"]) == 3, f"traces={len(env['traces'])}, actors={len(env['actors'])}")

# 5. Camera wiggle (wa.camera.look) on/off
env = make_env(seed=555)
lua = env["lua"]
env["arma"].install(
    lua.table_from({"id": "test.shake_on"}),
    lua.eval(
        """
        {
          count = 3,
          interval_ms = 20,
          interval_jitter_ms = 0,
          focus_camera = true,
          camera_shake = true,
          payloads = { { kind = "missile", weapon = "stock.grenade", weight = 100 } },
        }
        """
    ),
)
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.shake_on"}))
env["step"](10)
ok("camera_shake=true calls wa.camera.look with fixed=true and bounded wiggle", len(env["camera_looks"]) > 0 and all(fixed is True and abs(cx - 960.0) <= 14.0 and abs(cy - 348.0) <= 14.0 for cx, cy, _, fixed in env["camera_looks"]), f"looks={env['camera_looks'][:2]}")

env = make_env(seed=556)
lua = env["lua"]
env["arma"].install(
    lua.table_from({"id": "test.shake_off"}),
    lua.eval(
        """
        {
          count = 3,
          interval_ms = 20,
          interval_jitter_ms = 0,
          focus_camera = true,
          camera_shake = false,
          payloads = { { kind = "missile", weapon = "stock.grenade", weight = 100 } },
        }
        """
    ),
)
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.shake_off"}))
env["step"](10)
ok("camera_shake=false does not call wa.camera.look", len(env["camera_looks"]) == 0, f"looks={len(env['camera_looks'])}")

# 6. Regression: detached sky beam must NOT run beam_safe_muzzle from the firing worm
env = make_env(seed=666, ground_y=500, water_y=640)
lua = env["lua"]
cut_points = []
trace_from_worm = []

def trap_land_trace(x0, y0, x1, y1):
    # If anything traces from near the worm (x=300, y=480), pretend there is land right next to it!
    if abs(float(x0) - 300.0) < 5 and abs(float(y0) - 480.0) < 5:
        trace_from_worm.append((float(x0), float(y0), float(x1), float(y1)))
        return lua.table_from({"hit": True, "x": 310.0, "y": 475.0})
    if float(y1) >= 500.0 and float(y0) < 500.0:
        t = (500.0 - float(y0)) / (float(y1) - float(y0))
        return lua.table_from({"hit": True, "x": float(x0) + (float(x1) - float(x0)) * t, "y": 500.0})
    return None

env["lua"].globals()["wa"]["land"]["trace"] = trap_land_trace
env["lua"].globals()["wa"]["land"]["cut"] = lambda req: cut_points.append((float(req["x"]), float(req["y"])))
env["arma"].install(
    lua.table_from({"id": "test.no_worm_hole"}),
    lua.eval(
        """
        {
          count = 1,
          interval_ms = 20,
          interval_jitter_ms = 0,
          angle_from = 0,
          angle_to = 0,
          payloads = {
            {
              kind = "beam",
              weapon = "pack.orbital",
              weight = 100,
              penetration_pct = 50,
              beam = {
                range = 200,
                buffer = 0,
                grow = 0,
                hold = 3,
                fade = 2,
                cut = 20,
                cut_shape = "circle",
                stop_on_terrain = true,
                damage = { 10, 10 },
                interact = "hit",
              },
            },
          },
        }
        """
    ),
)
env["arma"].fire(lua.table_from({"worm": env["worm"], "weapon": "test.no_worm_hole"}))
env["step"](12)
ok("detached sky beam never traces safety ray from worm", len(trace_from_worm) == 0, f"bad_traces={trace_from_worm}")
ok("detached sky beam cuts at sky target (y=500), not near worm (y=475)", len(cut_points) >= 1 and all(abs(cy - 500.0) < 1.0 for _, cy in cut_points), f"cuts={cut_points}")

# 7. Inherited sky beam fire, poison, electrocute (on_before_hit), and sound rules:
#    sound_chance_pct=0 suppresses charge_sound & sound, while ALWAYS playing impact_sound!
env = make_env(seed=707, ground_y=500, water_y=640)
lua = env["lua"]
fires_spawned = []
poison_calls = []
electrocutes = []
hit_worm = lua.table_from({
    "id": 99,
    "kind": "worm",
    "x": 960,
    "y": 495,
    "hp": 100,
    "hit": lambda _self, _req: None,
    "poison": lambda _self, amt: poison_calls.append(int(amt)),
})
env["lua"].globals()["wa"]["worms"]["all"] = lambda: lua.table_from([hit_worm])
env["lua"].globals()["wa"]["fire"] = lua.table_from({"spawn": lambda req: fires_spawned.append(req)})
env["lua"].globals()["wa"]["land"]["trace"] = lambda x0, y0, x1, y1: (
    lua.table_from({"hit": True, "x": float(x0), "y": 500.0})
    if float(y1) >= 500.0 and float(y0) < 500.0
    else None
)
env["lua"].globals()["on_before_spy"] = lambda body: electrocutes.append(body["id"])

def run_sound_mode(chance_pct, seed):
    e = make_env(seed=seed, ground_y=500, water_y=640)
    l = e["lua"]
    e["lua"].globals()["wa"]["fire"] = l.table_from({"spawn": lambda req: fires_spawned.append(req)})
    e["lua"].globals()["wa"]["worms"]["all"] = lambda: l.table_from([
        l.table_from({"id": 99, "kind": "worm", "x": 960, "y": 495, "hp": 100, "hit": lambda *_a: None, "poison": lambda _s, amt: poison_calls.append(int(amt))})
    ])
    e["lua"].globals()["wa"]["land"]["trace"] = lambda x0, y0, x1, y1: (
        l.table_from({"hit": True, "x": float(x0), "y": 500.0})
        if float(y1) >= 500.0 and float(y0) < 500.0
        else None
    )
    _spy_fn = lambda body, *_args: electrocutes.append(body["id"])
    e["lua"].globals()["on_before_spy"] = l.eval("function(fn) return function(...) return fn(...) end end")(_spy_fn)
    e["lua"].globals()["wa"]["world"]["trace"] = lambda req: l.table_from({"hit": True, "x": 960.0, "y": 500.0, "nx": 0, "ny": -1})
    e["arma"].install(
        l.table_from({"id": "test.fx_beam"}),
        l.eval(f"""
        {{
          count = 1,
          interval_ms = 20,
          interval_jitter_ms = 0,
          angle_from = 0,
          angle_to = 0,
          sound_chance_pct = {chance_pct},
          payloads = {{
            {{
              kind = "beam",
              weapon = "pack.fx_beam",
              weight = 100,
              penetration_pct = 50,
              beam = {{
                range = 200,
                buffer = 2,
                grow = 0,
                hold = 3,
                fade = 2,
                width = 40,
                poison = 12,
                fire = {{ mode = "impact", count = 5, duration = 1200, damage = 15, step = 20 }},
                on_before_hit = on_before_spy,
                charge_sound = 62,
                sound = 75,
                impact_sound = 69,
                stop_on_terrain = true,
                damage = {{ 10, 10 }},
                interact = "hit",
              }},
            }},
          }},
        }}
        """),
    )
    e["arma"].fire(l.table_from({"worm": e["worm"], "weapon": "test.fx_beam"}))
    e["step"](15)
    return [s[2] for s in e["sounds"]], e["sounds"]

s_zero, _ = run_sound_mode(0, 708)
s_full, _ = run_sound_mode(100, 709)
ok("sound_chance_pct=0 omits charge & fire sounds but plays impact sound", 62 not in s_zero and 75 not in s_zero and 69 in s_zero, f"got {s_zero}")
ok("sound_chance_pct=100 plays charge, fire, and impact sounds", 62 in s_full and 75 in s_full and 69 in s_full, f"got {s_full}")
ok("sky beam inherits fire spawning", len(fires_spawned) >= 1, f"fires={len(fires_spawned)}")
ok("sky beam inherits poison dose", 12 in poison_calls, f"poisons={poison_calls}")
ok("sky beam inherits on_before_hit (electrocute)", 99 in electrocutes, f"electrocutes={electrocutes}")

# Dampening check when active beams are near cap (never exceeds 50%)
env_damp = make_env(seed=710, ground_y=500, water_y=640)
l_d = env_damp["lua"]
d_sounds = []
env_damp["lua"].globals()["wa"]["sound"]["play"] = lambda tgt, snd, prio=8: d_sounds.append((float(tgt["y"]), snd, int(prio)))
env_damp["lua"].globals()["wa"]["land"]["trace"] = lambda x0, y0, x1, y1: l_d.table_from({"hit": True, "x": float(x0), "y": 500.0})
env_damp["arma"].install(
    l_d.table_from({"id": "test.damp"}),
    l_d.eval("""
    {
      count = 20,
      interval_ms = 20,
      interval_jitter_ms = 0,
      angle_from = 0,
      angle_to = 0,
      max_concurrent_beams = 24,
      sound_chance_pct = 0,
      payloads = {
        {
          kind = "beam",
          weapon = "pack.damp",
          weight = 100,
          beam = { range = 200, buffer = 0, grow = 0, hold = 12, fade = 4, impact_sound = 69, damage = { 1, 1 }, interact = "hit" },
        },
      },
    }
    """),
)
env_damp["arma"].fire(l_d.table_from({"worm": env_damp["worm"], "weapon": "test.damp"}))
env_damp["step"](30)
imp_ys = [y for y, snd, _ in d_sounds if snd == 69]
ok("impact sound dampens with active beams up to max 50% (y in [500, 720])", len(imp_ys) >= 2 and imp_ys[-1] > imp_ys[0] and max(imp_ys) <= 720.1, f"min={min(imp_ys):.1f}, max={max(imp_ys):.1f}")

# Audit regression: camera_shake with focus_camera=false must not call draw-only wa.world.view()
# and must shake around owner position instead of snapping to map center (960, 348).
env_cam = make_env(seed=711, map_w=1920, map_h=696)
l_c = env_cam["lua"]
view_called = [False]
def _forbid_view():
    view_called[0] = True
    raise RuntimeError("wa.world.view is draw/HUD-only")
l_c.globals()["wa"]["world"]["view"] = _forbid_view
env_cam["worm"]["x"] = 300.0
env_cam["worm"]["y"] = 250.0
env_cam["arma"].install(
    l_c.table_from({"id": "test.cam_shake"}),
    l_c.eval("""
    {
      count = 3,
      interval_ms = 60,
      interval_jitter_ms = 0,
      focus_camera = false,
      camera_shake = true,
      camera_shake_px = 10,
      payloads = { { kind = "missile", weapon = "stock.bazooka", weight = 100 } },
    }
    """),
)
env_cam["arma"].fire(l_c.table_from({"worm": env_cam["worm"], "weapon": "test.cam_shake"}))
env_cam["step"](4)
ok("camera_shake with focus_camera=false never calls wa.world.view()", not view_called[0])
ok(
    "camera_shake with focus_camera=false anchors on owner worm, not map center",
    len(env_cam["camera_looks"]) > 0
    and all(abs(x - 300.0) <= 10.5 and abs(y - 250.0) <= 10.5 for x, y, _, _ in env_cam["camera_looks"]),
    f"looks={env_cam['camera_looks'][:3]}",
)

# Audit regression: wa.world.trace returning { hit = false, starts_solid = true } must not crash
env_solid = make_env(seed=712, ground_y=500, water_y=640)
l_s = env_solid["lua"]
l_s.globals()["wa"]["world"]["trace"] = lambda _req: l_s.table_from({"hit": False, "starts_solid": True})
env_solid["arma"].install(
    l_s.table_from({"id": "test.solid_trace"}),
    l_s.eval("""
    {
      count = 1,
      interval_ms = 20,
      interval_jitter_ms = 0,
      angle_from = 0,
      angle_to = 0,
      payloads = {
        {
          kind = "beam",
          weapon = "pack.solid_beam",
          weight = 100,
          beam = { range = 200, buffer = 0, grow = 0, hold = 2, fade = 0, damage = { 1, 1 }, interact = "hit" },
        },
      },
    }
    """),
)
env_solid["arma"].fire(l_s.table_from({"worm": env_solid["worm"], "weapon": "test.solid_trace"}))
env_solid["step"](4)
ok("starts_solid trace without x/y falls back cleanly without nil arithmetic crash", True)

# Regression: holds_turn = true on rain controller and sky beam driver actors,
# and stop_on_turn_end = true clears sibling-weapon sky beams via rain_weapon.
env_ht = make_env(seed=713, ground_y=500, water_y=640)
l_h = env_ht["lua"]
env_ht["arma"].install(
    l_h.table_from({"id": "test.holds_turn_arma"}),
    l_h.eval("""
    {
      count = 3,
      interval_ms = 120,
      interval_jitter_ms = 0,
      angle_from = 0,
      angle_to = 0,
      stop_on_turn_end = true,
      payloads = {
        {
          kind = "beam",
          weapon = "pack.sibling_beam",
          weight = 100,
          beam = { range = 200, buffer = 0, grow = 0, hold = 30, fade = 10, damage = { 1, 1 }, interact = "hit" },
        },
      },
    }
    """),
)
st_ht = env_ht["arma"].fire(l_h.table_from({"worm": env_ht["worm"], "weapon": "test.holds_turn_arma"}))
ctrl_holds = bool(st_ht["actor"]["holds_turn"])
ok("armageddon controller actor spawns with holds_turn = true", ctrl_holds)
env_ht["step"](2)
beam_actors = [a for a in env_ht["actors"].values() if a["id"] != st_ht["actor"]["id"]]
ok(
    "detached sky beam actor spawns with holds_turn = true",
    len(beam_actors) >= 1 and all(a["holds_turn"] for a in beam_actors),
    f"actors={[(a['id'], a['holds_turn']) for a in beam_actors]}",
)
active_before = env_ht["firing"].active_beam_count()
env_ht["turn_end"]()
active_after = env_ht["firing"].active_beam_count()
ok(
    "stop_on_turn_end clears sibling-weapon sky beams via rain_weapon",
    active_before >= 1 and active_after == 0,
    f"before={active_before}, after={active_after}",
)

if failures > 0:
    print(f"\n{failures}/{checks} checks failed")
    sys.exit(1)
print(f"harness_armageddon: all {checks} checks passed")
