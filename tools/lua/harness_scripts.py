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
HOOKS = {"missile_frame": []}
WORMS = []
MINES = []
CRATES = []
OIL = []
ACTORS = []
HITS = []
BEFORE_HITS = []
ROLES = {}


def py_reset():
    STATE["frame"] = 0
    HOOKS["missile_frame"].clear()
    WORMS.clear()
    MINES.clear()
    CRATES.clear()
    OIL.clear()
    ACTORS.clear()
    HITS.clear()
    BEFORE_HITS.clear()
    ROLES.clear()


def py_reg_missile_frame(fn, opts=None):
    HOOKS["missile_frame"].append(fn)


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


lua.globals()._py = lua.table_from({
    "frame": lambda: STATE["frame"],
    "reg_missile_frame": py_reg_missile_frame,
    "worms_all": py_worms_all,
    "mines_all": py_mines_all,
    "crates_all": py_crates_all,
    "oil_all": py_oil_all,
    "actors_all": py_actors_all,
    "record_hit": py_record_hit,
})

lua.execute("""
wa = {
  world = {
    frame = function() return _py.frame() end,
  },
  on = {
    missile_frame = function(fn, opts) _py.reg_missile_frame(fn, opts) end,
  },
  worms = { all = function() return _py.worms_all() end },
  mines = { all = function() return _py.mines_all() end },
  crates = { all = function() return _py.crates_all() end },
  oil = { all = function() return _py.oil_all() end },
  actors = { all = function(opts) return _py.actors_all(opts) end },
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
  local a = { id = id, x = x, y = y, dead = false }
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


def step_missile(mid, weapon, x, y, bit=None):
    m = {"id": mid, "weapon": weapon, "phase": "pre", "x": x, "y": y}
    if bit is not None:
        m["bit"] = bit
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

print()
if failures:
    print(f"FAILED ({len(failures)}):")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print("scripts harness: all checks passed")
