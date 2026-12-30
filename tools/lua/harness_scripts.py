"""Run `wfws_scripts.lua` against a deterministic fake `wa` in Lua 5.5 (`lupa`).

Verifies `scripts.contact_aura`:
  - Bulldozer defaults (radius=10, damage=1, push=0.6*sqrt(15)) without digging
  - Hitting and pushing worms, mines, crates, oil drums, and solid actors (magnets/turrets)
  - Ignoring bodyless actors (`a:hit` returning false) and sparing active turn worm
  - Zero-damage knockback + lift, negative pull force
  - Tick interval and per-target hit_cooldown throttling
  - `target = "main" | "bit" | "all"` with and without `role_fn`
  - Category masks (`worms`, `mines`, `crates`, `oil`, `actors`) and `on_before_hit` (`taze`)

    python tools/lua/harness_scripts.py
"""
import math
import os
import sys

from lupa import LuaRuntime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SDK = os.path.join(
    ROOT, "spec", "lua_sdk", "wfws_sdk", "lib", "wfws_scripts.lua"
).replace("\\", "/")

lua = LuaRuntime(unpack_returned_tuples=True)

STATE = {"frame": 0}
HOOKS = {"missile_frame": [], "draw": []}
WORMS = []
MINES = []
CRATES = []
OIL = []
ACTORS = []
HITS = []
BEFORE_HITS = []
EXPLOSIONS = []
BLASTS = []
CUTS = []
RIBBONS = []
QUADS = []
ROLES = {}


def py_reset():
    STATE["frame"] = 0
    STATE["water"] = 900.0
    HOOKS["missile_frame"].clear()
    HOOKS["draw"].clear()
    WORMS.clear()
    MINES.clear()
    CRATES.clear()
    OIL.clear()
    ACTORS.clear()
    HITS.clear()
    BEFORE_HITS.clear()
    EXPLOSIONS.clear()
    BLASTS.clear()
    CUTS.clear()
    RIBBONS.clear()
    QUADS.clear()
    ROLES.clear()


def py_reg_missile_frame(fn, opts=None):
    HOOKS["missile_frame"].append(fn)


def py_reg_draw(fn):
    HOOKS["draw"].append(fn)


def py_worms_all():
    return lua.table_from({i + 1: w for i, w in enumerate(WORMS)})


def py_mines_all():
    return lua.table_from({i + 1: m for i, m in enumerate(MINES)})


def py_crates_all():
    return lua.table_from({i + 1: c for i, c in enumerate(CRATES)})


def py_oil_all():
    return lua.table_from({i + 1: o for i, o in enumerate(OIL)})


def py_actors_all(opts=None):
    if opts is not None and opts["near"] is not None:
        nx = float(opts["near"][1])
        ny = float(opts["near"][2])
        nr = float(opts["near"][3])
        filt = [
            a for a in ACTORS
            if math.hypot(float(a["x"]) - nx, float(a["y"]) - ny) <= nr
        ]
        return lua.table_from({i + 1: a for i, a in enumerate(filt)})
    return lua.table_from({i + 1: a for i, a in enumerate(ACTORS)})


def py_record_hit(cat, bid, amount, vx, vy, kind=None):
    HITS.append({
        "frame": STATE["frame"],
        "cat": str(cat),
        "id": int(bid),
        "amount": int(amount or 0),
        "vx": float(vx or 0),
        "vy": float(vy or 0),
        "kind": str(kind) if kind is not None else None,
    })


def py_record_explode(spec):
    EXPLOSIONS.append({
        "frame": STATE["frame"],
        "x": float(spec["x"]),
        "y": float(spec["y"]),
        "damage": int(spec["damage"] or 0),
        "id": int(spec["id"] or 100),
        "below": bool(spec["below"]),
        "owner": str(spec["owner"]) if isinstance(spec["owner"], str) else "worm",
    })


def py_record_blast(spec):
    BLASTS.append({
        "frame": STATE["frame"],
        "x": float(spec["x"]),
        "y": float(spec["y"]),
        "damage": int(spec["damage"] or 0),
        "radius": float(spec["radius"] or 0),
        "push_pct": int(spec["push_pct"] or 100),
        "terrain_radius": int(spec["terrain_radius"] or 0),
        "kind": str(spec["kind"]) if spec["kind"] is not None else None,
        "owner": str(spec["owner"]) if isinstance(spec["owner"], str) else "worm",
    })


def py_spawn_actor(spec):
    owner = spec["owner"]
    if owner is None or (not isinstance(owner, str) and int(owner["id"] or 0) == 0):
        raise RuntimeError("wa.actors.spawn: invalid or zero owner")
    a = lua.table_from({
        "id": 9000 + len(ACTORS),
        "x": float(spec["x"] or 0),
        "y": float(spec["y"] or 0),
        "gravity": spec["gravity"],
        "drown": spec["drown"],
        "persist": bool(spec["persist"]),
        "visible": True if spec["visible"] is None else bool(spec["visible"]),
        "owner": owner,
        "dead": False,
        "alive": True,
        "solid": False,
        "_on": spec["on"],
    })
    def _remove(self):
        self["dead"] = True
        self["alive"] = False
    a["remove"] = _remove
    ACTORS.append(a)
    return a


def py_draw_ribbon(spec):
    pts = spec["points"]
    copied = []
    idx = 1
    while pts[idx] is not None:
        p = pts[idx]
        copied.append((float(p["x"]), float(p["y"]), float(p["width"]), int(p["color"])))
        idx += 1
    RIBBONS.append({
        "frame": STATE["frame"],
        "sprite": str(spec["sprite"]),
        "depth": int(spec["depth"] or 0),
        "points": copied,
    })


def py_draw_quad(spec):
    pts = spec["points"]
    QUADS.append({
        "frame": STATE["frame"],
        "sprite": str(spec["sprite"]),
        "color": int(spec["color"] or 0),
        "x0": float(pts[1]["x"]),
        "x1": float(pts[2]["x"]),
        "y0": float(pts[1]["y"]),
        "y1": float(pts[3]["y"]),
    })


lua.globals()._py = lua.table_from({
    "frame": lambda: STATE["frame"],
    "reg_missile_frame": py_reg_missile_frame,
    "reg_draw": py_reg_draw,
    "worms_all": py_worms_all,
    "mines_all": py_mines_all,
    "crates_all": py_crates_all,
    "oil_all": py_oil_all,
    "actors_all": py_actors_all,
    "record_hit": py_record_hit,
    "record_explode": py_record_explode,
    "record_blast": py_record_blast,
    "record_cut": lambda spec: CUTS.append({
        "frame": STATE["frame"],
        "x": float(spec["x"]),
        "y": float(spec["y"]),
        "shape": str(spec["shape"]),
        "radius": float(spec["radius"] or 0),
    }),
    "water": lambda: STATE.get("water", 900.0),
    "spawn_actor": py_spawn_actor,
    "draw_ribbon": py_draw_ribbon,
    "draw_quad": py_draw_quad,
})

lua.execute("""
wa = {
  depth = { BEHIND = 10, OBJECTS = 20, EFFECTS = 30, FRONT = 40 },
  math = { sin = math.sin, cos = math.cos, atan = math.atan },
  world = {
    frame = function() return _py.frame() end,
    water = function() return _py.water() end,
    explode = function(spec) _py.record_explode(spec) end,
    blast = function(spec) _py.record_blast(spec) end,
  },
  land = {
    cut = function(spec) _py.record_cut(spec) return true end,
  },
  on = {
    missile_frame = function(fn, opts) _py.reg_missile_frame(fn, opts) end,
    draw = function(fn) _py.reg_draw(fn) end,
  },
  draw = {
    ribbon = function(spec) _py.draw_ribbon(spec) end,
    quad = function(spec) _py.draw_quad(spec) end,
  },
  worms = { all = function() return _py.worms_all() end },
  mines = { all = function() return _py.mines_all() end },
  crates = { all = function() return _py.crates_all() end },
  oil = { all = function() return _py.oil_all() end },
  actors = {
    all = function(opts) return _py.actors_all(opts) end,
    spawn = function(spec) return _py.spawn_actor(spec) end,
  },
}

function make_worm(id, x, y, hp, turn)
  local w = { id = id, x = x, y = y, hp = hp or 100, turn = turn or false, kind = "worm" }
  function w:hit(spec)
    local amt = type(spec) == "table" and (spec.amount or 0) or (spec or 0)
    local vx = type(spec) == "table" and (spec.vx or 0) or 0
    local vy = type(spec) == "table" and (spec.vy or 0) or 0
    local kd = type(spec) == "table" and spec.kind or nil
    _py.record_hit("worm", self.id, amt, vx, vy, kd)
  end
  return w
end

function make_obj(cat, id, x, y)
  local o = { id = id, x = x, y = y, kind = cat }
  function o:hit(amt, vx, vy, kd)
    _py.record_hit(cat, self.id, amt, vx, vy, kd)
  end
  return o
end

function make_actor(id, x, y, solid)
  local a = { id = id, x = x, y = y, dead = false, alive = true }
  function a:hit(amt, vx, vy, kd)
    if not solid then return false end
    _py.record_hit("actor", self.id, amt, vx, vy, kd)
    return true
  end
  return a
end
""")

scripts = lua.eval(f'dofile("{SDK}")')
make_worm = lua.globals()["make_worm"]
make_obj = lua.globals()["make_obj"]
make_actor = lua.globals()["make_actor"]


def step_missile(mid, weapon, x, y, bit=None, phase="pre"):
    m = {"id": mid, "weapon": weapon, "phase": phase, "x": x, "y": y}
    if bit is not None:
        m["is_bit"] = bit
    lm = lua.table_from(m)
    for fn in list(HOOKS["missile_frame"]):
        fn(lm)
    STATE["frame"] += 1


def step_missile_pre_post(mid, weapon, x, y, bit=None):
    for ph in ("pre", "post"):
        m = {"id": mid, "weapon": weapon, "phase": ph, "x": x, "y": y}
        if bit is not None:
            m["is_bit"] = bit
        lm = lua.table_from(m)
        for fn in list(HOOKS["missile_frame"]):
            fn(lm)
    STATE["frame"] += 1


failures = []


def check(name, ok, detail=""):
    if not ok:
        failures.append(f"{name}: {detail}")
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'' if ok else '  ' + detail}")


# Case 1: Bulldozer defaults hit worm, mine, crate, oil, solid actor; spare shooter & bodyless actor
py_reset()
WORMS.append(make_worm(1, 100, 100, 100, True))     # active shooter
WORMS.append(make_worm(2, 112, 100, 100, False))    # inside (|12| - 10 = 2 <= 6)
WORMS.append(make_worm(3, 130, 100, 100, False))    # outside (|30| - 10 = 20 > 6)
MINES.append(make_obj("mine", 10, 100, 114))        # inside (4 <= 5)
CRATES.append(make_obj("crate", 11, 82, 100))       # inside (8 <= 9)
OIL.append(make_obj("oil", 12, 100, 82))            # inside (8 <= 9)
ACTORS.append(make_actor(20, 115, 100, True))       # magnet/turret (5 <= 8)
ACTORS.append(make_actor(21, 105, 100, False))      # bodyless visual actor (returns false)

scripts.contact_aura(lua.table_from({"weapon": "w.dozer"}))
step_missile(500, "w.dozer", 100, 100)

expected_push = 0.6 * math.sqrt(15.0)
hit_ids = {(h["cat"], h["id"]) for h in HITS}
worm2_hit = next((h for h in HITS if h["cat"] == "worm" and h["id"] == 2), None)
actor20_hit = next((h for h in HITS if h["cat"] == "actor" and h["id"] == 20), None)
check(
    "case 1: Bulldozer defaults hit all in-range solid categories and spare shooter/bodyless actor",
    hit_ids == {("worm", 2), ("mine", 10), ("crate", 11), ("oil", 12), ("actor", 20)}
    and worm2_hit is not None
    and abs(worm2_hit["vx"] - expected_push) < 1e-4
    and worm2_hit["amount"] == 1
    and actor20_hit is not None
    and abs(actor20_hit["vx"] - expected_push) < 1e-4,
    f"hits={HITS}",
)

# Case 2: Pure knockback (damage=0, push=4, lift=2) and inward pull (push=-3)
py_reset()
WORMS.append(make_worm(2, 110, 100, 100, False))
scripts.contact_aura(lua.table_from({
    "weapon": "w.lift",
    "damage": 0,
    "push": 4,
    "lift": 2,
}))
step_missile(501, "w.lift", 100, 100)
h2 = HITS[0] if HITS else None
check(
    "case 2a: pure knockback damage=0 applies outward push=4 and upward lift=-2 vy",
    len(HITS) == 1 and h2["amount"] == 0 and abs(h2["vx"] - 4.0) < 1e-4 and abs(h2["vy"] + 2.0) < 1e-4,
    f"hits={HITS}",
)

py_reset()
ACTORS.append(make_actor(30, 110, 100, True))
scripts.contact_aura(lua.table_from({
    "weapon": "w.pull",
    "damage": 2,
    "push": -3,
}))
step_missile(502, "w.pull", 100, 100)
hpull = HITS[0] if HITS else None
check(
    "case 2b: negative push pulls actors inward toward missile",
    len(HITS) == 1 and abs(hpull["vx"] + 3.0) < 1e-4 and hpull["amount"] == 2,
    f"hits={HITS}",
)

# Case 3: interval=3 and hit_cooldown=5 throttling
py_reset()
WORMS.append(make_worm(2, 108, 100, 100, False))
scripts.contact_aura(lua.table_from({
    "weapon": "w.cd",
    "target": "all",
    "interval": 3,
    "hit_cooldown": 5,
}))
for _ in range(7):
    step_missile(503, "w.cd", 100, 100)
# Interval 3 fires on frames 0, 3, 6. Frame 3 is blocked by cooldown=5 (3 < 5), frame 6 hits!
hit_frames = [h["frame"] for h in HITS]
check(
    "case 3: interval=3 and hit_cooldown=5 throttle hits to frames [0, 6]",
    hit_frames == [0, 6],
    f"hit_frames={hit_frames}",
)

# Case 4: target='bit' with role_fn (sb.role mock) + target='main' without role_fn
py_reset()
WORMS.append(make_worm(2, 105, 100, 100, False))
ROLES[600] = "main"
ROLES[601] = None  # undecided on frame 0
scripts.contact_aura(lua.table_from({
    "weapon": "w.bitsonly",
    "target": "bit",
    "role_fn": lambda mid: ROLES.get(int(mid)),
}))
step_missile(600, "w.bitsonly", 100, 100)
step_missile(601, "w.bitsonly", 100, 100)  # role is nil -> waits
ROLES[601] = "bit"
step_missile(601, "w.bitsonly", 100, 100)  # now decided as bit -> hits!
check(
    "case 4a: target='bit' with role_fn skips main & nil, hits once role settles as bit",
    len(HITS) == 1 and HITS[0]["frame"] == 2,
    f"hits={HITS}",
)

py_reset()
WORMS.append(make_worm(2, 105, 100, 100, False))
scripts.contact_aura(lua.table_from({
    "weapon": "w.mainnofn",
    "target": "main",
}))
step_missile(700, "w.mainnofn", 100, 100, bit=False)
step_missile(701, "w.mainnofn", 100, 100, bit=True)
check(
    "case 4b: target='main' without role_fn hits main and skips cluster bit",
    len(HITS) == 1 and HITS[0]["frame"] == 0,
    f"hits={HITS}",
)

py_reset()
WORMS.append(make_worm(2, 105, 100, 100, False))
scripts.contact_aura(lua.table_from({
    "weapon": "w.bitnofn",
    "target": "bit",
}))
step_missile(702, "w.bitnofn", 100, 100, bit=False)
step_missile(703, "w.bitnofn", 100, 100, bit=True)
check(
    "case 4c: target='bit' without role_fn skips m.is_bit=False and hits m.is_bit=True",
    len(HITS) == 1 and HITS[0]["frame"] == 1,
    f"hits={HITS}",
)

# Case 5: Category masks + on_before_hit with kind='taze'
py_reset()
WORMS.append(make_worm(2, 105, 100, 100, False))
MINES.append(make_obj("mine", 10, 105, 100))
CRATES.append(make_obj("crate", 11, 105, 100))
OIL.append(make_obj("oil", 12, 105, 100))
ACTORS.append(make_actor(20, 105, 100, True))
scripts.contact_aura(lua.table_from({
    "weapon": "w.taze",
    "kind": "taze",
    "mines": False,
    "crates": False,
    "oil": False,
    "actors": False,
    "on_before_hit": lambda o: BEFORE_HITS.append((o["kind"], int(o["id"]))),
}))
step_missile(800, "w.taze", 100, 100)
check(
    "case 5: masks restrict hits to worms only and fire on_before_hit with kind='taze'",
    len(HITS) == 1
    and HITS[0]["cat"] == "worm"
    and HITS[0]["kind"] == "taze"
    and BEFORE_HITS == [("worm", 2)],
    f"hits={HITS}, before={BEFORE_HITS}",
)


def run_draw():
    RIBBONS.clear()
    QUADS.clear()
    for fn in list(HOOKS["draw"]):
        fn()


def step_actors():
    for a in list(ACTORS):
        if not a["dead"] and a["_on"] is not None:
            a["_on"](a)


def to_lua(obj):
    if isinstance(obj, dict):
        return lua.table_from({k: to_lua(v) for k, v in obj.items()})
    if isinstance(obj, list):
        return lua.table_from([to_lua(v) for v in obj])
    return obj


# Case 6: explosion mode='explode' at target with skip_direct_hit=True, and mode='blast' at source
py_reset()
WORMS.append(make_worm(2, 112, 104, 100, False))
scripts.contact_aura(to_lua({
    "weapon": "w.exp",
    "explosion": {
        "mode": "explode",
        "at": "target",
        "damage": 35,
        "id": 150,
        "below": False,
        "skip_direct_hit": True,
    },
}))
step_missile(801, "w.exp", 100, 100)
check(
    "case 6a: explosion mode='explode' at target skips direct hit and calls wa.world.explode",
    len(HITS) == 0
    and len(EXPLOSIONS) == 1
    and EXPLOSIONS[0]["x"] == 112.0
    and EXPLOSIONS[0]["y"] == 104.0
    and EXPLOSIONS[0]["damage"] == 35
    and EXPLOSIONS[0]["id"] == 150
    and EXPLOSIONS[0]["below"] is False,
    f"hits={HITS}, explosions={EXPLOSIONS}",
)

py_reset()
WORMS.append(make_worm(2, 112, 104, 100, False))
scripts.contact_aura(to_lua({
    "weapon": "w.blast",
    "kind": "taze",
    "explosion": {
        "mode": "blast",
        "at": "source",
        "damage": 20,
        "radius": 45,
        "push_pct": 120,
        "terrain_radius": 18,
    },
}))
step_missile(802, "w.blast", 100, 100)
check(
    "case 6b: explosion mode='blast' at source fires wa.world.blast at aura source alongside direct hit",
    len(HITS) == 1
    and len(BLASTS) == 1
    and BLASTS[0]["x"] == 100.0
    and BLASTS[0]["y"] == 100.0
    and BLASTS[0]["damage"] == 20
    and BLASTS[0]["radius"] == 45.0
    and BLASTS[0]["terrain_radius"] == 18
    and BLASTS[0]["kind"] == "taze",
    f"hits={HITS}, blasts={BLASTS}",
)

# Case 7: Hit beam (grow=2, hold=3, fade=5 -> lifetime 10 frames)
py_reset()
WORMS.append(make_worm(2, 200, 100, 100, False))
scripts.contact_aura(to_lua({
    "weapon": "w.beam",
    "radius": 120,
    "damage": 5,
    "push": 0,
    "beam": {
        "path": "jagged",
        "points": 10,
        "noise": 12,
        "grow": 2,
        "hold": 3,
        "fade": 5,
        "core_w": 5,
        "glow_w": 14,
        "tip_orb": True,
        "depth": "FRONT",
    },
}))
step_missile(803, "w.beam", 100, 100)  # spawns at frame=0, STATE['frame'] becomes 1
STATE["frame"] = 0
run_draw()
head_f0 = RIBBONS[1]["points"][-1][0] if len(RIBBONS) >= 2 else None
STATE["frame"] = 1
run_draw()
head_f1 = RIBBONS[1]["points"][-1][0] if len(RIBBONS) >= 2 else None
orb_f1 = len(QUADS)
STATE["frame"] = 10
run_draw()
expired_count = len(RIBBONS)
check(
    "case 7: hit beam grows (150 on f0 -> 200 on f1), draws 10-pt core+glow + tip orb, and expires at frame 10",
    len(HOOKS["draw"]) == 1
    and head_f0 is not None and abs(head_f0 - 150.0) < 1e-4
    and head_f1 is not None and abs(head_f1 - 200.0) < 1e-4
    and orb_f1 == 1
    and expired_count == 0,
    f"head_f0={head_f0}, head_f1={head_f1}, orb_f1={orb_f1}, expired={expired_count}",
)

# Case 8: Placed mine attachment (`mine_only = True` + `AURA.attach_mine`)
py_reset()
WORMS.append(make_worm(1, 102, 100, 100, True))   # owner worm (should be spared)
WORMS.append(make_worm(2, 108, 100, 100, False))  # enemy worm in range
self_mine = make_obj("mine", 401, 100, 100)
other_mine = make_obj("mine", 402, 110, 100)
MINES.extend([self_mine, other_mine])
aura_handle = scripts.contact_aura(to_lua({
    "weapon": "w.mineaura",
    "mine_only": True,
    "radius": 10,
    "damage": 7,
    "hit_cooldown": 5,
    "beam": {
        "path": "arc",
        "grow": 0,
        "hold": 2,
        "fade": 2,
    },
}))
aura_handle.attach_mine(100, 100, WORMS[0])
step_actors()
STATE["frame"] = 0
run_draw()
mine_hits_ids = {(h["cat"], h["id"]) for h in HITS}
mine_beam_count = len(RIBBONS)
MINES.remove(self_mine)
STATE["frame"] = 1
step_actors()
removed_actor = all(bool(a["dead"]) for a in ACTORS)
check(
    "case 8: placed mine aura spares owner & self mine, hits enemy worm & sibling mine, draws beams, and cleans up when mine despawns",
    mine_hits_ids == {("worm", 2), ("mine", 402)}
    and mine_beam_count == 4  # glow+core * 2 hits
    and removed_actor,
    f"hits={HITS}, beam_ribbons={mine_beam_count}, removed={removed_actor}",
)

# Case 9: Unusable id=0 owner fallback, gravity=0/drown=false, delayed mine latch (>2 frames), and dual-mine claim isolation
py_reset()
WORMS.append(make_worm(1, 100, 100, 100, True))   # turn worm (fallback owner)
WORMS.append(make_worm(2, 109, 100, 100, False))  # enemy worm in range
bad_owner = lua.table_from({"id": 0, "x": 100, "y": 100})
aura_handle_9 = scripts.contact_aura(to_lua({
    "weapon": "w.mineaura_delayed",
    "mine_only": True,
    "radius": 12,
    "damage": 5,
    "hit_cooldown": 10,
}))
aura_handle_9.attach_mine(100, 100, bad_owner)
aura_handle_9.attach_mine(100, 100, bad_owner)
spawn_ok = (
    len(ACTORS) == 2
    and all(a["gravity"] == 0 and a["drown"] is False and a["persist"] is True for a in ACTORS)
    and all(int(a["owner"]["id"]) == 1 for a in ACTORS)
)
# Step 5 frames before the mines appear (past old latch_age > 2 limit)
for f in range(5):
    STATE["frame"] = f
    step_actors()
still_alive_waiting = all(not bool(a["dead"]) for a in ACTORS)
mine_a = make_obj("mine", 501, 100, 100)
mine_b = make_obj("mine", 502, 101, 100)
MINES.extend([mine_a, mine_b])
STATE["frame"] = 5
step_actors()
delayed_hits = [h for h in HITS if h["cat"] == "worm" and h["id"] == 2]
# Both mines latched separate mine ids -> enemy worm hit once by mine_a and once by mine_b, while owner spared
owner_hit = any(h["cat"] == "worm" and h["id"] == 1 for h in HITS)
MINES.remove(mine_a)
STATE["frame"] = 6
step_actors()
one_removed = sum(1 for a in ACTORS if bool(a["dead"])) == 1
MINES.remove(mine_b)
STATE["frame"] = 7
step_actors()
both_removed = all(bool(a["dead"]) for a in ACTORS)
check(
    "case 9: attach_mine handles id=0 owner fallback, sets gravity=0/drown=false, latches after >2 frames, and isolates dual mines",
    spawn_ok
    and still_alive_waiting
    and len(delayed_hits) == 2
    and not owner_hit
    and one_removed
    and both_removed,
    f"spawn_ok={spawn_ok}, waiting={still_alive_waiting}, hits={HITS}, one_removed={one_removed}, both_removed={both_removed}",
)

# Case 10: Non-worm non-zero owner (id=999) + bodyless/hidden actors with skip_direct_hit + explosion
py_reset()
WORMS.append(make_worm(1, 100, 100, 100, True))   # placing turn worm right next to mine
WORMS.append(make_worm(2, 220, 100, 100, False))  # enemy worm out of range
ACTORS.append(make_actor(22, 102, 100, False))    # bodyless actor in range
hidden_solid = make_actor(23, 102, 100, True)
hidden_solid["visible"] = False
ACTORS.append(hidden_solid)                       # hidden actor in range
non_worm_owner = lua.table_from({"id": 999, "x": 100, "y": 100})
mine_10 = make_obj("mine", 601, 100, 100)
MINES.append(mine_10)
aura_handle_10 = scripts.contact_aura(to_lua({
    "weapon": "w.mineaura_exp",
    "mine_only": True,
    "radius": 20,
    "damage": 5,
    "hit_cooldown": 10,
    "explosion": {
        "mode": "blast",
        "at": "source",
        "damage": 35,
        "radius": 45,
        "push_pct": 100,
        "terrain_radius": 20,
        "skip_direct_hit": True,
    },
}))
aura_handle_10.attach_mine(100, 100, non_worm_owner)
tracker_actor = ACTORS[-1]
step_actors()
check(
    "case 10: non-worm id=999 resolves to real turn worm, spares owner, and bodyless/hidden actors never trigger skip_direct_hit explosions",
    int(tracker_actor["owner"]["id"]) == 1
    and len(HITS) == 0
    and len(BLASTS) == 0
    and len(EXPLOSIONS) == 0
    and not bool(tracker_actor["dead"]),
    f"owner={tracker_actor['owner']['id']}, hits={HITS}, blasts={BLASTS}, explosions={EXPLOSIONS}, dead={tracker_actor['dead']}",
)

# Case 11: kind='taze' + explosion.mode='blast' + skip_direct_hit=True still arms on_before_hit before blast
py_reset()
WORMS.append(make_worm(2, 105, 100, 100, False))
CRATES.append(make_obj("crate", 31, 106, 100))
blast_before_snapshots = []


def record_taze_before(o):
    BEFORE_HITS.append((o["kind"], int(o["id"]), len(BLASTS)))
    blast_before_snapshots.append(len(BLASTS))


scripts.contact_aura(to_lua({
    "weapon": "w.taze_blast",
    "kind": "taze",
    "damage": 15,
    "radius": 10,
    "mines": False,
    "oil": False,
    "actors": False,
    "explosion": {
        "mode": "blast",
        "at": "target",
        "damage": 20,
        "radius": 32,
        "push_pct": 100,
        "terrain_radius": 0,
        "skip_direct_hit": True,
    },
    "on_before_hit": record_taze_before,
}))
step_missile(801, "w.taze_blast", 100, 100)
check(
    "case 11: skip_direct_hit + blast still calls on_before_hit before wa.world.blast with kind='taze'",
    len(HITS) == 0
    and len(BLASTS) == 2
    and all(b.get("kind") == "taze" for b in BLASTS)
    and BEFORE_HITS == [("worm", 2, 0), ("worm", 31, 1)]
    and blast_before_snapshots == [0, 1],
    f"hits={HITS}, blasts={BLASTS}, before={BEFORE_HITS}",
)

# Case 12: scripts.dig_land every N physics ticks, delay, water guard, and pre/post dedup
py_reset()
STATE["water"] = 500.0
scripts.dig_land(to_lua({
    "weapon": "w.dig",
    "target": "main",
    "radius": 18,
    "every": 2,
    "delay": 1,
}))
for tick, (mx, my) in enumerate([(100, 300), (110, 300), (120, 300), (130, 300), (140, 300), (150, 498)], start=1):
    step_missile_pre_post(901, "w.dig", mx, my)
# Ticks 1 skipped (delay=1); ticks 2 & 4 cut; tick 6 at y=498 skipped by water-4 guard (<496)
check(
    "case 12: dig_land honors delay=1, every=2, post-only dedup, circle radius=18, and water guard",
    len(CUTS) == 2
    and [(int(c["x"]), c["shape"], int(c["radius"])) for c in CUTS] == [(110, "circle", 18), (130, "circle", 18)],
    f"cuts={CUTS}",
)

# Case 13: scripts.dig_land target='bit' with role_fn only carves cluster bits
py_reset()
ROLES[910] = "main"
ROLES[911] = "bit"
scripts.dig_land(to_lua({
    "weapon": "w.dig_bits",
    "target": "bit",
    "radius": 10,
    "every": 1,
    "role_fn": lambda mid: ROLES.get(int(mid)),
}))
step_missile_pre_post(910, "w.dig_bits", 200, 200)
step_missile_pre_post(911, "w.dig_bits", 240, 210)
check(
    "case 13: dig_land target='bit' with role_fn skips main and cuts only cluster bits",
    len(CUTS) == 1 and int(CUTS[0]["x"]) == 240 and int(CUTS[0]["radius"]) == 10,
    f"cuts={CUTS}",
)

# Case 14: contact_aura attach_actor spares owner & self actor, hits enemy worm, cleans up on alive=false
py_reset()
owner14 = make_worm(1, 100, 100, 100, True)
enemy14 = make_worm(2, 108, 100, 100, False)
WORMS.extend([owner14, enemy14])
self_actor = make_actor(701, 100, 100, True)
self_actor["alive"] = True
other_actor = make_actor(702, 106, 100, True)
other_actor["alive"] = True
ACTORS.extend([self_actor, other_actor])
actor_aura = scripts.contact_aura(to_lua({
    "weapon": "w.actoraura",
    "mine_only": True,
    "radius": 10,
    "damage": 9,
    "hit_cooldown": 5,
}))
actor_aura.attach_actor(self_actor, owner14)
tracker14 = ACTORS[-1]
STATE["frame"] = 1
step_actors()
hits_actor_14 = {(h["cat"], h["id"]) for h in HITS}
self_actor["alive"] = False
STATE["frame"] = 2
step_actors()
check(
    "case 14: attach_actor spares owner & self actor, hits enemy worm & sibling actor, and cleans up when alive=false",
    hits_actor_14 == {("worm", 2), ("actor", 702)} and bool(tracker14["dead"]),
    f"hits={HITS}, tracker_dead={tracker14['dead']}",
)

# Case 15: contact_aura only_when_moving detects direct step_walk (vx=0, vy=0), velocity, and stops when idle
py_reset()
owner15 = make_worm(1, 200, 100, 100, True)
enemy15 = make_worm(2, 108, 100, 100, False)
WORMS.extend([owner15, enemy15])
walker15 = make_actor(710, 100, 100, True)
walker15["alive"] = True
walker15["vx"] = 0
walker15["vy"] = 0
ACTORS.append(walker15)
move_aura = scripts.contact_aura(to_lua({
    "weapon": "w.moveaura",
    "mine_only": True,
    "radius": 14,
    "damage": 5,
    "only_when_moving": True,
}))
move_aura.attach_actor(walker15, owner15)
# Frame 0..2: stationary sentry (no hits)
for f in (0, 1, 2):
    STATE["frame"] = f
    step_actors()
hits_stationary = len(HITS)
# Frame 3: grounded walk step (wfws_actor move_actor_to sets vx=0, vy=0, updates x)
walker15["x"] = 102
STATE["frame"] = 3
step_actors()
frames_after_walk = [h["frame"] for h in HITS]
# Frame 4..5: stops again (no new hits)
for f in (4, 5):
    STATE["frame"] = f
    step_actors()
frames_after_stop = [h["frame"] for h in HITS]
# Frame 6: moves via velocity even before x/y updates
walker15["vx"] = 1.5
STATE["frame"] = 6
step_actors()
frames_after_vel = [h["frame"] for h in HITS]
check(
    "case 15a: only_when_moving skips stationary actor, hits on direct walk step and velocity, stops when idle",
    hits_stationary == 0
    and frames_after_walk == [3]
    and frames_after_stop == [3]
    and frames_after_vel == [3, 6],
    f"stationary={hits_stationary}, walk={frames_after_walk}, stop={frames_after_stop}, vel={frames_after_vel}",
)

# Case 15b: only_when_moving with interval=3 still detects walking on the interval tick
py_reset()
enemy15b = make_worm(2, 108, 100, 100, False)
WORMS.append(enemy15b)
walker15b = make_actor(711, 100, 100, True)
walker15b["alive"] = True
walker15b["vx"] = 0
walker15b["vy"] = 0
ACTORS.append(walker15b)
move_aura_iv = scripts.contact_aura(to_lua({
    "weapon": "w.moveaura_iv",
    "mine_only": True,
    "radius": 14,
    "damage": 5,
    "interval": 3,
    "only_when_moving": True,
}))
move_aura_iv.attach_actor(walker15b, None)
# Frame 0..1: stationary
STATE["frame"] = 0
step_actors()
STATE["frame"] = 1
step_actors()
# Frame 2: walks 1 px (prev_pos is fresh from frame 1) -> first_frame set to 2, (2-2)%3==0 -> hits!
walker15b["x"] = 101
STATE["frame"] = 2
step_actors()
# Frame 3: stops -> skipped
STATE["frame"] = 3
step_actors()
# Frame 4: walks 1 px -> interval skip ((4-2)%3 != 0)
walker15b["x"] = 102
STATE["frame"] = 4
step_actors()
# Frame 5: walks 1 px -> interval hit ((5-2)%3 == 0)
walker15b["x"] = 103
STATE["frame"] = 5
step_actors()
check(
    "case 15b: only_when_moving with interval=3 keeps prev_pos fresh across skipped frames",
    [h["frame"] for h in HITS] == [2, 5],
    f"hits={[h['frame'] for h in HITS]}",
)

print()
if failures:
    print(f"FAILED ({len(failures)}):")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print("scripts harness: all checks passed")
