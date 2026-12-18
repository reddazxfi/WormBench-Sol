"""Run the flight half of `wfws_sprite_builder` against a fake `wa`.

The flight handler only runs inside Worms Armageddon, and the mistakes that cost
a round trip are the quiet ones: a table that is never freed, an identity that
is not re-decided, a frag that is not recognised as a frag. This harness loads
the real SDK, drives `missile_frame` for both WA phases over a run of 50 Hz
frames, and reports what the builder classified and what it spawned.

    python -m pip install lupa
    python tools/lua/harness_flight.py           # exits 1 on a failure

It covers the two findings of `reqs/audit_wfws_sprite_builder_2026-11-16.md`
that changed SDK behaviour:

  - A2: a missile that never gets a follower (a walking animal WA draws itself)
    is swept after a second, so its per-missile entries cannot outlive the
    match. The one-frame cost of that is one fresh classification.
  - B11: `bits = "inherit"` keeps the primary's art but still classifies a frag
    as a bit, which is what an effect's `target` reads.

It also pins the bit identity the old `m.sprite` test got wrong: a round that
carries the cluster sprite (the banana cluster case) is a round, its burst's
missiles are bits, a fire-sequence round stays a round, and `bit_window` /
`bit_radius` are honoured.

It is a development aid, not part of `bun run lint` / `build`: `lupa` is not a
project dependency.
"""
import math
import os
import sys

from lupa import LuaRuntime

SDK_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'spec', 'lua_sdk', 'wfws_sdk', 'lib')
SDK = os.path.join(SDK_DIR, 'wfws_sprite_builder.lua')
SWING = os.path.join(SDK_DIR, 'wfws_swing.lua')
TRAIL = os.path.join(SDK_DIR, 'wfws_trail.lua')

lua = LuaRuntime(unpack_returned_tuples=True)

# ---------------------------------------------------------------- the fake wa ---
WORLD = {"frame": 0, "keys": {"space": False}, "solid": False}
# The worms `wa.worms.all()` lists; the one with `turn` is the follower's owner.
# Empty is a real state: a worm that has lost control is still flying its shot.
WORMS = []
LOG = []
SPAWNS = []
LOOKS = []      # (actor, sheet) for every `a:look`
DESPAWNS = []   # every actor despawned
GFX_CALLS = []  # (actor, spec) for every `a:gfx`
CALLS = {}
FRAMES = []
TRAIL_BOXES = []
TRAIL_BRUSHES = []

wa = lua.table()
wa.log = lambda msg: LOG.append(str(msg))
wa.msg = lua.table()
wa.msg.FRAME_FINISH = 40
wa.world = lua.table()
wa.world.frame = lambda: WORLD["frame"]
wa.world.keys = lambda: lua.table_from(WORLD["keys"])
wa.worms = lua.table()
wa.worms.all = lambda: lua.table_from([lua.table_from(w) for w in WORMS])
wa.math = lua.table()
wa.math.sin = math.sin
wa.math.cos = math.cos
# The engine's `wa.math.atan(y, x)` is atan2 (the builder's track angle calls
# it with the velocity pair); Python's `math.atan` takes one argument.
wa.math.atan = lambda y, x: math.atan2(y, x)
wa.depth = lua.table()
wa.depth.BEHIND = 7
wa.depth.EFFECTS = 8
wa.depth.FRONT = 9
wa.random = lambda *a: 0
wa.draw = lua.table()
wa.draw.quad = lambda *a: None
wa.draw.fraction = lambda: 0.0
wa.land = lua.table()
wa.land.solid = lambda x, y: bool(WORLD["solid"])


def make_brush(spec):
    class Brush:
        pass

    brush = Brush()
    brush.spec = dict(spec)

    def boxes(self, buf, count):
        TRAIL_BOXES.append([buf[i] for i in range(1, count * 7 + 1)])

    brush.boxes = boxes
    TRAIL_BRUSHES.append(brush)
    return brush


wa.draw.brush = make_brush
wa.on = lua.table()
DRAW_HOOKS = []
wa.on.missile_frame = lambda fn, opts=None: FRAMES.append(fn)
wa.on.draw = lambda fn: DRAW_HOOKS.append(fn)
ON_FRAMES = []
wa.on.frame = lambda fn: ON_FRAMES.append(fn)
wa.on.worm_message = lambda fn, opts=None: None
wa.on.body_move = lambda fn, opts=None: None
WEAPON_DATA = {}
wa.weapons = lua.table()
wa.weapons.hold_sheet = lambda weapon, n: None
wa.weapons.data = lambda weapon: WEAPON_DATA.get(weapon)


def spawn(spec):
    # A follower actor: `sb.flight` writes `.x/.y/.vx/.vy/.facing` and calls
    # `frame`, `gfx` and `remove` on it. A missile frame has no worm of its
    # own, so the engine refuses a spawn that names no owner, as here.
    if spec["owner"] is None:
        raise RuntimeError("spawn needs an owner worm or actor")
    if spec["collide"] is not None or spec["as_object"] is not None:
        raise RuntimeError("API 5 actors.spawn rejects legacy collide/as_object")
    if isinstance(spec["gravity"], bool):
        raise RuntimeError("API 5 actors.spawn requires numeric gravity")
    frame_log = []
    spec["frame_log"] = frame_log
    SPAWNS.append(spec)
    actor = lua.table()
    for name in ("sound",):
        actor[name] = lambda *a: None
    actor["frame"] = lambda self, idx: frame_log.append(idx)
    actor["gfx"] = lambda self, spec: GFX_CALLS.append((self, dict(spec)))
    actor["look"] = lambda self, sheet: LOOKS.append((self, sheet))
    actor["remove"] = lambda self: DESPAWNS.append(self)
    return actor


wa.actors = lua.table()
wa.actors.spawn = spawn
lua.globals()["wa"] = wa

# `wf.sdk` only supplies the hold sheets, which this half never names.
lua.execute(
    'package.preload["wf-lib/holds"] = function() return { PX_HANDS = {}, PX_POSTURE = {} } end\n'
    'package.preload["wf-lib/wfws_swing"] = function() return assert(loadfile(%r))() end\n'
    'package.preload["wf-lib/wfws_trail"] = function() return assert(loadfile(%r))() end'
    % (SWING.replace("\\", "/"), TRAIL.replace("\\", "/"))
)
sb = lua.execute('return assert(loadfile(%r))()' % SDK.replace("\\", "/"))


# ------------------------------------------------------------------- helpers ---
def counter(m):
    """`is_bit` counts classifications: identity is decided once per missile."""
    CALLS[m["id"]] = CALLS.get(m["id"], 0) + 1
    return False


def missile(mid, sprite, weapon, x=1000.0, y=1000.0, vx=0.0, vy=0.0, extra=None):
    m = lua.table()
    m.id = mid
    m.weapon = weapon
    m.sprite = sprite
    m.x, m.y, m.vx, m.vy = x, y, vx, vy
    m.phase = "pre"
    m.remove = lambda *a: None
    if extra:
        for k, v in extra.items():
            m[k] = v
    return m


def call(mid, sprite, weapon, x=1000.0, y=1000.0, vx=0.0, vy=0.0, extra=None):
    """Both phases of the current frame, without advancing the clock."""
    for phase in ("pre", "post"):
        for fn in FRAMES:
            m = missile(mid, sprite, weapon, x, y, vx, vy, extra)
            m.phase = phase
            fn(m)


def step(mid, sprite, weapon, x=1000.0, y=1000.0, vx=0.0, vy=0.0, extra=None):
    """One 50 Hz frame: WA delivers the missile to both its phases."""
    WORLD["frame"] += 1
    call(mid, sprite, weapon, x, y, vx, vy, extra)


def advance(n=1):
    """A frame with no missile in it (the gap between two turns)."""
    WORLD["frame"] += n


def bits_table():
    return lua.table_from({"sheet": "sprites/test/bit.png", "anim": "track"})


def flight(weapon, track=True, **opts):
    spec = lua.table_from({"weapon": weapon, "sheet": "sprites/test/missile.png"})
    if track:
        spec["is_bit"] = counter
    for key, value in opts.items():
        spec[key] = value
    sb.flight(None, spec)


fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok or not detail else f"  [{detail}]"))
    if not ok:
        fails += 1


# ---- A2: a missile with no follower is swept, one with a follower is not -----
# A roaming animal WA walks itself: `walk = 900` is its record sprite, so the
# builder hands the art back every pre frame and never makes a follower.
flight("test.roam", roam=lua.table_from({"walk": 900}))
for _ in range(60):
    step(7, 900, "test.roam")
check("the walking animal is classified once", CALLS.get(7) == 1, str(CALLS.get(7)))
check("WA keeps its own walk pose: no follower", len(SPAWNS) == 0, str(len(SPAWNS)))
check("its role is answered while WA draws it", sb.role(7) == "main", repr(sb.role(7)))

# Actively stepped followerless round stays cached past 60 frames (last_seen),
# and is swept once idle for STALE_AGE (50+) frames without appearing.
step(8, 900, "test.roam")
check("the newcomer is classified", CALLS.get(8) == 1, str(CALLS.get(8)))
step(7, 900, "test.roam")
check("recently seen followerless entry stays cached past STALE_AGE", CALLS.get(7) == 1, str(CALLS.get(7)))
advance(55)
step(11, 900, "test.roam")
step(7, 900, "test.roam")
check(
    "the idle entry with no follower was swept after STALE_AGE gap and re-classified",
    CALLS.get(7) == 2,
    f"{CALLS.get(7)} classifications",
)
check("and it is still the main role", sb.role(7) == "main", repr(sb.role(7)))
check("the sweep spawned nothing", len(SPAWNS) == 0, str(len(SPAWNS)))

# A normal round: the follower owns this state, so the sweep must leave it alone
# however old the id is.
flight("test.plain")
for _ in range(3):
    step(9, 0, "test.plain")
check("a drawn round gets its follower", len(SPAWNS) == 1, str(len(SPAWNS)))
check("and is classified once", CALLS.get(9) == 1, str(CALLS.get(9)))
step(10, 0, "test.plain")
step(9, 0, "test.plain")
check(
    "a round with a follower is never swept, however old",
    CALLS.get(9) == 1,
    f"{CALLS.get(9)} classifications",
)
check("its role is still answered", sb.role(9) == "main", repr(sb.role(9)))

# ---- B11: `bits = "inherit"` keeps the art but not the identity --------------
# The generator never writes `inherit`; a hand-written bundle does, and a trail
# or burst with `target = "bit"` reads this answer. Identity is timing now: the
# first missile is the round, the one built by its burst is a bit.
flight("test.inherit", track=False, bits="inherit")
step(11, 500, "test.inherit")
check("the first missile of an inheriting weapon is the round", sb.role(11) == "main", repr(sb.role(11)))
step(12, 500, "test.inherit")
check("the missile built by its burst is a bit", sb.role(12) == "bit", repr(sb.role(12)))

flight("test.nobits", track=False)
step(13, 500, "test.nobits")
check(
    "and a round of a plain weapon is still the round",
    sb.role(13) == "main",
    repr(sb.role(13)),
)

# ---- The banana cluster regression -----------------------------------------
# WA can put the cluster sprite in the round's render slot (`clustlet`): the
# main missile of a cluster record came out with a nonzero `m.sprite` and was
# classified as a bit, while its bits carried 0 and were called rounds. Timing
# must get both right without reading the sprite at all.
flight("test.cluster", track=False, bits=bits_table())
step(20, 54, "test.cluster")          # the round, carrying clustlet's id
check("a round carrying the cluster sprite is still the round", sb.role(20) == "main", repr(sb.role(20)))
step(21, 0, "test.cluster")           # the burst
step(22, 0, "test.cluster")
check("the frags built by its burst are bits", sb.role(21) == "bit" and sb.role(22) == "bit", f"{sb.role(21)}, {sb.role(22)}")
# A later turn is far outside the burst window, so its shot is a round again.
advance(10)
step(23, 54, "test.cluster")
check("a shot after the burst window is a new round", sb.role(23) == "main", repr(sb.role(23)))

# The engine can build the burst on the frame the round was last seen and list
# the new bits before it drops the round. That same-frame sighting is still a
# bit because it is at the round's position; a shot from the muzzle is not.
flight("test.same", track=False, bits=bits_table())
WORLD["frame"] += 1
call(60, 54, "test.same", 1000, 1000)
call(61, 0, "test.same", 1000, 1000)
# The same-frame sighting is ambiguous, so it is decided next frame, when the
# round is gone.
WORLD["frame"] += 1
call(61, 0, "test.same", 1000, 1000)
check("a burst on the round's own frame is a bit", sb.role(61) == "bit", repr(sb.role(61)))
call(62, 54, "test.same", 500, 500)
check("a shot from the muzzle on that frame is a round", sb.role(62) == "main", repr(sb.role(62)))

# A fire sequence fires a second round while the first is still in the air.
# That is a round, not a frag, even when both are seen on the same frame; the
# ambiguous frame is decided when the first round is still alive.
flight("test.seq", track=False, bits=bits_table())
WORLD["frame"] += 1
call(30, 54, "test.seq")
call(31, 54, "test.seq")
WORLD["frame"] += 1
call(30, 54, "test.seq")
call(31, 54, "test.seq")
check("a second shot while the round is alive is a round", sb.role(31) == "main", repr(sb.role(31)))
step(32, 0, "test.seq")
check("and only the burst's missiles are bits", sb.role(32) == "bit", repr(sb.role(32)))

# The burst is at the round's position; a shot leaves the muzzle. A new round
# that appears inside the burst window but far from the dead round is a round,
# which keeps a fire sequence of cluster rounds apart.
flight("test.place", track=False, bits=bits_table())
step(50, 54, "test.place", 1000, 1000)
step(51, 0, "test.place", 1032, 1000)
check("a frag at the round's position is a bit", sb.role(51) == "bit", repr(sb.role(51)))
step(52, 54, "test.place", 500, 500)
check("a shot far from the dead round is a round", sb.role(52) == "main", repr(sb.role(52)))

# A window of zero is the exact burst frame only; the harness's step gives the
# bits one frame of slack, so use a weapon with `bit_window = 1` to prove the
# option is read, then a far shot stays a round.
flight("test.window", track=False, bits=bits_table(), bit_window=1)
step(40, 54, "test.window")
step(41, 0, "test.window")
check("bit_window = 1 still catches the burst", sb.role(41) == "bit", repr(sb.role(41)))
advance(4)
step(42, 54, "test.window")
check("bit_window = 1 ends before the next shot", sb.role(42) == "main", repr(sb.role(42)))

# ---- Owner: the follower is spawned when no worm has the turn ---------------
# A worm that lost control leaves no turn worm while its shot is in the air. The
# spawn used to fail every frame there, with WA's sprite already hidden, so the
# round flew with no art at all.
WORMS.clear()
flight("test.owner", track=False)
before = len(SPAWNS)
step(70, 0, "test.owner")
check("with no turn worm the follower is still spawned", len(SPAWNS) == before + 1, str(len(SPAWNS) - before))
check("and is no team's", len(SPAWNS) > before and SPAWNS[-1]["owner"] == "none", repr(SPAWNS[-1]["owner"]) if len(SPAWNS) > before else "none spawned")
WORMS.append({"id": 3, "turn": True})
step(71, 0, "test.owner", 400, 400)
check("with a turn worm it is that worm's", SPAWNS[-1]["owner"] is not None and SPAWNS[-1]["owner"]["id"] == 3, repr(SPAWNS[-1]["owner"]))
WORMS.clear()

# ---- The deferred frame does not show WA's stock sprite ----------------------
# A burst listed on the round's own frame is decided a frame later. WA draws
# `m.sprite` in between, which showed its stock clustlet (54) for one frame at
# every split. The builder hides it during the wait and keeps it as the signal.
flight("test.flash", track=False, bits=bits_table())
WORLD["frame"] += 1
call(80, 54, "test.flash", 1000, 1000)
# One missile across both phases: `m.sprite` is the missile's own field in WA,
# so a write in one phase is what WA draws after the frame.
bit = missile(81, 54, "test.flash", 1000, 1000)
for phase in ("pre", "post"):
    bit.phase = phase
    for fn in FRAMES:
        fn(bit)
check("a burst bit waiting for its answer hides WA's sprite", bit.sprite == 0, repr(bit.sprite))
check("and is not decided yet", sb.role(81) is None, repr(sb.role(81)))
WORLD["frame"] += 1
call(81, 0, "test.flash", 1000, 1000)
check("the next frame it is a bit", sb.role(81) == "bit", repr(sb.role(81)))

# ---- A state switch keeps its actor -----------------------------------------
# Homing art from `arm` on: the follower used to be despawned and a new one
# spawned with no motion history, so the switch frame drew untweened. The same
# actor now takes the new sheet with `a:look`, and keeps its history.
homing = lua.table_from({"sheet": "sprites/test/homing.png", "arm": 100, "time": 0, "anim": "track"})
flight("test.look", track=False, homing=homing)
spawned, looked, despawned = len(SPAWNS), len(LOOKS), len(DESPAWNS)
for _ in range(10):  # 200 ms: past `arm`
    step(90, 0, "test.look")
check("a state switch spawns no second actor", len(SPAWNS) - spawned == 1, str(len(SPAWNS) - spawned))
check("and despawns none", len(DESPAWNS) == despawned, str(len(DESPAWNS) - despawned))
new_looks = LOOKS[looked:]
check(
    "the follower takes the homing sheet in place",
    len(new_looks) == 1 and new_looks[0][1] == "sprites/test/homing.png",
    repr([sheet for _, sheet in new_looks]),
)

# ---- A custom brush trail is wired into the same post frame ------------------
# The generator writes `trail = { ... }` next to the sheet. The builder must
# create the pool at install/resolve time, emit after the missile is drawn, and
# the module's draw hook must receive seven values per particle.
flight(
    "test.trail",
    track=False,
    trail=lua.table_from(
        {
            "sheet": "sprites/test/trail.png",
            "cell_w": 16,
            "cell_h": 16,
            "frames": 2,
            "power": 50,
            "speed": 100,
            "life": 20,
            "life_jitter": 0,
            "scale_start": 1,
            "scale_end": 1,
            "alpha_start": 1,
            "alpha_end": 1,
            "rotate": "none",
            "spin_min": 0,
            "spin_max": 0,
            "gravity": 0,
            "drag": 1,
            "spread": 0,
            "jitter": 0,
            "inherit_vel": 0,
            "offset_x": 0,
            "offset_y": 0,
            "r": 255,
            "g": 255,
            "b": 255,
            "blend": "add",
            "depth": "FRONT",
            "max_particles": 32,
        }
    ),
)
step(95, 0, "test.trail")
step(96, 0, "test.trail")
TRAIL_BOXES.clear()
for fn in DRAW_HOOKS:
    fn()
check("a custom trail creates its brush", len(TRAIL_BRUSHES) == 1, str(len(TRAIL_BRUSHES)))
if TRAIL_BRUSHES:
    check(
        "the brush names the trail sheet, blend and depth",
        TRAIL_BRUSHES[-1].spec.get("sprite") == "sprites/test/trail.png"
        and TRAIL_BRUSHES[-1].spec.get("blend") == "add"
        and TRAIL_BRUSHES[-1].spec.get("depth") == 9,
        str(TRAIL_BRUSHES[-1].spec),
    )
check("the draw hook received particles", len(TRAIL_BOXES) == 1 and len(TRAIL_BOXES[0]) == 28, str(TRAIL_BOXES))
if TRAIL_BOXES:
    check("each particle is seven values", len(TRAIL_BOXES[0]) % 7 == 0)
    check("the particle uses the trail cell", TRAIL_BOXES[0][2] == 16 and TRAIL_BOXES[0][3] == 16)
    check("the trail frame is in range", 0 <= TRAIL_BOXES[0][5] <= 1, str(TRAIL_BOXES[0][5]))

# ---- Mid-flight swap: after time threshold or key press ----------------------
# 1. Time threshold trigger (`trigger = "time"`, `after_ms = 60`)
swap_time = lua.table_from({
    "trigger": "time",
    "after_ms": 60,
    "sheet": "sprites/test/swap.png",
    "anim": "track",
})
flight("test.swap_time", track=False, swap=swap_time)
looked = len(LOOKS)
step(101, 0, "test.swap_time")  # 20 ms
step(101, 0, "test.swap_time")  # 40 ms
check("time swap holds base sheet before after_ms", len(LOOKS) == looked, repr(LOOKS[looked:]))
step(101, 0, "test.swap_time")  # 60 ms
check(
    "time swap switches to swap sheet at after_ms via look",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/swap.png",
    repr(LOOKS[looked:]),
)

# 2. Spacebar trigger (`trigger = "space"`): must arm after launch release
swap_space = lua.table_from({
    "trigger": "space",
    "sheet": "sprites/test/swap_space.png",
    "anim": "rotation",
})
flight("test.swap_space", track=False, swap=swap_space)
looked = len(LOOKS)
WORLD["keys"]["space"] = True  # still held from firing
step(102, 0, "test.swap_space")
step(102, 0, "test.swap_space")
check("space swap ignores Space held at launch", len(LOOKS) == looked, repr(LOOKS[looked:]))
WORLD["keys"]["space"] = False  # release arms swap
step(102, 0, "test.swap_space")
check("space swap stays on base while released", len(LOOKS) == looked, repr(LOOKS[looked:]))
WORLD["keys"]["space"] = True  # press triggers swap
step(102, 0, "test.swap_space")
check(
    "space swap switches sheet on next Space press",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/swap_space.png",
    repr(LOOKS[looked:]),
)
WORLD["keys"]["space"] = False

# 3. Either trigger (`trigger = "either"`, `after_ms = 100`) swaps early on Space
swap_either = lua.table_from({
    "trigger": "either",
    "after_ms": 100,
    "sheet": "sprites/test/swap_either.png",
    "anim": "none",
})
flight("test.swap_either", track=False, swap=swap_either)
looked = len(LOOKS)
step(103, 0, "test.swap_either")  # 20 ms, space=False arms
WORLD["keys"]["space"] = True
step(103, 0, "test.swap_either")  # 40 ms < 100 ms, space press swaps early
check(
    "either swap switches early on Space press before after_ms",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/swap_either.png",
    repr(LOOKS[looked:]),
)
WORLD["keys"]["space"] = False

# 4. Key-name triggers (`shift` and numeric `digit`)
swap_shift = lua.table_from({
    "trigger": "shift",
    "sheet": "sprites/test/swap_shift.png",
    "anim": "track",
})
flight("test.swap_shift", track=False, swap=swap_shift)
looked = len(LOOKS)
WORLD["keys"]["shift"] = True  # held at spawn
step(104, 0, "test.swap_shift")
check("shift swap ignores Shift held at launch", len(LOOKS) == looked, repr(LOOKS[looked:]))
WORLD["keys"]["shift"] = False
step(104, 0, "test.swap_shift")  # armed
WORLD["keys"]["shift"] = True
step(104, 0, "test.swap_shift")
check(
    "shift swap switches sheet on Shift press after release",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/swap_shift.png",
    repr(LOOKS[looked:]),
)
WORLD["keys"]["shift"] = False

swap_digit = lua.table_from({
    "trigger": "digit",
    "sheet": "sprites/test/swap_digit.png",
    "anim": "track",
})
flight("test.swap_digit", track=False, swap=swap_digit)
looked = len(LOOKS)
step(105, 0, "test.swap_digit")  # digit=None -> armed
WORLD["keys"]["digit"] = 0
step(105, 0, "test.swap_digit")  # digit=0 (~= nil) -> triggers!
check(
    "digit swap treats digit=0 as pressed (~= nil)",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/swap_digit.png",
    repr(LOOKS[looked:]),
)
WORLD["keys"].pop("digit", None)

# 5. Per-role swaps (`bits`, `homing`, `bits.homing`, `roam`, `dig`) and `bits = "inherit"`
flight(
    "test.swap_roles",
    track=False,
    is_bit=lambda m: m["id"] >= 200,
    swap=lua.table_from({"trigger": "time", "after_ms": 40, "sheet": "sprites/test/main_swap.png"}),
    homing=lua.table_from({
        "arm": 60,
        "time": 200,
        "sheet": "sprites/test/homing.png",
        "swap": lua.table_from({"trigger": "q", "sheet": "sprites/test/homing_swap.png"}),
    }),
    bits=lua.table_from({
        "sheet": "sprites/test/bit.png",
        "swap": lua.table_from({"trigger": "ctrl", "sheet": "sprites/test/bit_swap.png"}),
        "homing": lua.table_from({
            "arm": 40,
            "time": 200,
            "sheet": "sprites/test/homing_bit.png",
            "swap": lua.table_from({"trigger": "tab", "sheet": "sprites/test/homing_bit_swap.png"}),
        }),
    }),
)
looked = len(LOOKS)
step(106, 0, "test.swap_roles")   # 20ms: main, q/ctrl/tab armed
step(106, 0, "test.swap_roles")   # 40ms: main swaps to main_swap
check(
    "main role swaps independently at 40 ms",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/main_swap.png",
    repr(LOOKS[looked:]),
)
step(106, 0, "test.swap_roles")   # 60ms: homing window starts (homing.png)
WORLD["keys"]["q"] = True
step(106, 0, "test.swap_roles")   # 80ms: homing role swaps on Q
WORLD["keys"]["q"] = False
check(
    "homing role swaps on Q inside homing window",
    LOOKS[-1][1] == "sprites/test/homing_swap.png",
    repr(LOOKS[looked:]),
)
step(201, 0, "test.swap_roles")   # 20ms: bit, arms ctrl/tab
WORLD["keys"]["ctrl"] = True
step(201, 0, "test.swap_roles")   # 40ms: homing_bit starts
WORLD["keys"]["ctrl"] = False
WORLD["keys"]["tab"] = True
step(201, 0, "test.swap_roles")   # 60ms: homing_bit swaps on Tab
WORLD["keys"]["tab"] = False
check(
    "homing_bit role swaps on Tab independently of main",
    LOOKS[-1][1] == "sprites/test/homing_bit_swap.png",
    repr(LOOKS[looked:]),
)

# `bits = "inherit"` inherits `main.swap` independently per missile id
flight(
    "test.inherit_swap",
    track=False,
    is_bit=lambda m: m["id"] >= 300,
    bits="inherit",
    swap=lua.table_from({"trigger": "alt", "sheet": "sprites/test/inherit_swap.png"}),
)
looked = len(LOOKS)
step(110, 0, "test.inherit_swap")  # main arms alt
step(301, 0, "test.inherit_swap")  # bit arms alt
WORLD["keys"]["alt"] = True
step(110, 0, "test.inherit_swap")
step(301, 0, "test.inherit_swap")
WORLD["keys"]["alt"] = False
check(
    "bits = 'inherit' lets both main and bit trigger main.swap independently",
    len(LOOKS) - looked == 2
    and LOOKS[-2][1] == "sprites/test/inherit_swap.png"
    and LOOKS[-1][1] == "sprites/test/inherit_swap.png",
    repr(LOOKS[looked:]),
)

# `roam` role swap + `dig` role swap + swap trail inheritance
TRAIL_BRUSHES.clear()
TRAIL_BOXES.clear()
flight(
    "test.roam_dig_swap",
    track=False,
    roam=lua.table_from({
        "walk": 900,
        "fly": 699,
        "sheet": "sprites/test/roam.png",
        "swap": lua.table_from({"trigger": "jump", "sheet": "sprites/test/roam_swap.png"}),
    }),
    trail=lua.table_from({"sheet": "sprites/test/base_trail.png", "rate": 1}),
    dig=lua.table_from({
        "anim": "track",
        "swap": lua.table_from({"trigger": "time", "after_ms": 20, "sheet": "sprites/test/dig_swap.png"}),
    }),
)
looked = len(LOOKS)
step(111, 900, "test.roam_dig_swap")  # walk frame (WA draws)
WORLD["keys"]["space"] = True
step(111, 699, "test.roam_dig_swap")  # takeoff -> roam.png, jump armed
WORLD["keys"]["space"] = False
WORLD["keys"]["jump"] = True
step(111, 699, "test.roam_dig_swap")  # roam swaps on W (jump)
WORLD["keys"]["jump"] = False
check(
    "roam role swaps on W (jump) after takeoff",
    any(s == "sprites/test/roam_swap.png" for _, s in LOOKS[looked:]),
    repr(LOOKS[looked:]),
)

# Dig swap + trail inheritance
flight(
    "test.dig_swap",
    track=False,
    trail=lua.table_from({"sheet": "sprites/test/base_trail.png", "rate": 1}),
    dig=lua.table_from({
        "anim": "track",
        "trail": lua.table_from({"sheet": "sprites/test/dig_trail.png", "rate": 1}),
        "swap": lua.table_from({"trigger": "time", "after_ms": 40, "sheet": "sprites/test/dig_swap.png"}),
    }),
)
looked = len(LOOKS)
WORLD["solid"] = True
step(112, 0, "test.dig_swap")  # 20ms: spawns base sheet while digging
step(112, 0, "test.dig_swap")  # 40ms: swaps to dig_swap.png via look
WORLD["solid"] = False
check(
    "dig role swaps to dig_swap.png while digging",
    len(LOOKS) - looked >= 1 and LOOKS[-1][1] == "sprites/test/dig_swap.png",
    repr(LOOKS[looked:]),
)
TRAIL_BOXES.clear()
for fn in DRAW_HOOKS:
    fn()
check(
    "dig.swap without its own trail inherits dig.trail",
    len(TRAIL_BOXES) >= 1 and any(b.spec.get("sprite") == "sprites/test/dig_trail.png" for b in TRAIL_BRUSHES),
    str([b.spec.get("sprite") for b in TRAIL_BRUSHES]),
)

# ---- Engine missile-state fields (WormBench commit f3e0db077) ----------------
# 1. `m.is_bit`: engine boolean classifies without opts.is_bit or burst timing
flight("test.native_bit", track=False, bits=bits_table())
step(201, 0, "test.native_bit", extra={"is_bit": False})
step(202, 0, "test.native_bit", extra={"is_bit": True})
check(
    "native m.is_bit classifies main vs bit without burst heuristics",
    sb.role(201) == "main" and sb.role(202) == "bit",
    f"201={sb.role(201)}, 202={sb.role(202)}",
)

# 2. `m.homing`: overrides arm/time timer when exposed
flight(
    "test.native_homing",
    track=False,
    homing=lua.table_from({
        "sheet": "sprites/test/homing.png",
        "arm": 40,
        "time": 100,
        "anim": "track",
    }),
)
looked = len(LOOKS)
# Past arm=40ms (3 frames = 60ms), m.homing=False still stays on base
for _ in range(3):
    step(210, 0, "test.native_homing", extra={"action": "homing", "state": "arming", "homing": False})
check(
    "native m.homing=False stays on base sheet even past arm timer",
    len(LOOKS) == looked,
    repr(LOOKS[looked:]),
)
step(210, 0, "test.native_homing", extra={"action": "homing", "state": "locked", "homing": True})
check(
    "native m.homing=True switches to homing sheet via look",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/homing.png",
    repr(LOOKS[looked:]),
)
step(210, 0, "test.native_homing", extra={"action": "homing", "state": "expired", "homing": False})
check(
    "native m.homing=False after lock reverts to base sheet",
    len(LOOKS) - looked == 2 and LOOKS[-1][1] == "sprites/test/missile.png",
    repr(LOOKS[looked:]),
)

# 3. `m.action == "dig"` + `m.state == "digging"` (primary and cluster bits)
flight(
    "test.native_dig",
    track=False,
    bits=bits_table(),
    dig=lua.table_from({"sheet": "sprites/test/dig.png", "anim": "track"}),
)
WORLD["solid"] = True
looked = len(LOOKS)
step(220, 0, "test.native_dig", extra={"action": "dig", "state": "diving", "is_bit": False})
check(
    "native dig: state='diving' does not dig even when terrain is solid",
    len(LOOKS) == looked,
    repr(LOOKS[looked:]),
)
WORLD["solid"] = False
step(220, 0, "test.native_dig", extra={"action": "dig", "state": "digging", "is_bit": False})
check(
    "native dig: state='digging' switches to dig sheet even with solid=False",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/dig.png",
    repr(LOOKS[looked:]),
)
WORLD["solid"] = True
step(220, 0, "test.native_dig", extra={"action": "dig", "state": "done", "is_bit": False})
check(
    "native dig: state='done' reverts to base sheet even when terrain is solid",
    len(LOOKS) - looked == 2 and LOOKS[-1][1] == "sprites/test/missile.png",
    repr(LOOKS[looked:]),
)
# Digging cluster bit (m.is_bit=True) and non-dig action ("none")
spawns_before = len(SPAWNS)
looked = len(LOOKS)
WORLD["solid"] = False
step(221, 0, "test.native_dig", extra={"action": "dig", "state": "digging", "is_bit": True})
check(
    "native dig: works identically on digging cluster bits (is_bit=True)",
    len(SPAWNS) == spawns_before + 1
    and SPAWNS[-1]["sprite"] == "sprites/test/dig.png"
    and len(LOOKS) == looked,
    f"spawns={len(SPAWNS)-spawns_before}, sprite={SPAWNS[-1]['sprite'] if SPAWNS else None}",
)
looked = len(LOOKS)
WORLD["solid"] = True
step(222, 0, "test.native_dig", extra={"action": "none", "is_bit": False})
check(
    "native dig: m.action='none' does not fall back to terrain probes",
    len(LOOKS) == looked,
    repr(LOOKS[looked:]),
)
WORLD["solid"] = False

# 4. `m.action == "roam"` flight + pre-takeoff `roam_cfg` bugfix
# 4a. Custom walk (`main`) + custom fly (`roam.sheet`), no stock `walk` id
flight(
    "test.native_roam_custom",
    track=False,
    roam=lua.table_from({"sheet": "sprites/test/roam_fly.png", "anim": "track"}),
)
WORLD["keys"]["space"] = False
spawns_before = len(SPAWNS)
looked = len(LOOKS)
step(230, 0, "test.native_roam_custom", extra={"action": "roam", "state": "walking", "is_bit": False})
check(
    "pre-takeoff roam_cfg bugfix: walking animal draws main sheet before takeoff",
    len(SPAWNS) == spawns_before + 1
    and SPAWNS[-1]["sprite"] == "sprites/test/missile.png"
    and len(LOOKS) == looked,
    f"spawn={SPAWNS[-1]['sprite'] if SPAWNS else None}, looks={LOOKS[looked:]}",
)
step(230, 0, "test.native_roam_custom", extra={"action": "roam", "state": "flying", "is_bit": False})
check(
    "native roam: state='flying' switches to roam_fly.png without Space key",
    len(LOOKS) - looked == 1 and LOOKS[-1][1] == "sprites/test/roam_fly.png",
    repr(LOOKS[looked:]),
)
step(230, 0, "test.native_roam_custom", extra={"action": "roam", "state": "swimming", "is_bit": False})
check(
    "native roam: state='swimming' keeps roam_fly.png",
    len(LOOKS) - looked == 1,
    repr(LOOKS[looked:]),
)
step(230, 0, "test.native_roam_custom", extra={"action": "roam", "state": "falling", "is_bit": False})
check(
    "native roam: state='falling' exits flight art back to main sheet",
    len(LOOKS) - looked == 2 and LOOKS[-1][1] == "sprites/test/missile.png",
    repr(LOOKS[looked:]),
)

# 4b. Stock walk (`walk = 900`): stays native while walking, takes over on state='flying'
flight(
    "test.native_roam_stock",
    track=False,
    roam=lua.table_from({"walk": 900, "fly": 699, "sheet": "sprites/test/roam_fly.png", "anim": "track"}),
)
spawns_before = len(SPAWNS)
step(231, 900, "test.native_roam_stock", extra={"action": "roam", "state": "walking", "is_bit": False})
check(
    "native roam stock walk: stays NATIVE (no follower) while state='walking'",
    len(SPAWNS) == spawns_before,
    str(len(SPAWNS) - spawns_before),
)
step(231, 900, "test.native_roam_stock", extra={"action": "roam", "state": "flying", "is_bit": False})
check(
    "native roam stock walk: spawns roam_fly.png on state='flying' without Space",
    len(SPAWNS) == spawns_before + 1 and SPAWNS[-1]["sprite"] == "sprites/test/roam_fly.png",
    str(SPAWNS[-1]["sprite"] if len(SPAWNS) > spawns_before else None),
)

# 5. `m.action == "roam"` groundedness (`walking` vs `airborne` / `underwater`)
flight(
    "test.native_roam_ground",
    track=False,
    anim="roam",
    roam=True,
    tilt=lua.table_from({"rest": 90, "up": 25, "down": 25}),
)
GFX_CALLS.clear()
step(232, 0, "test.native_roam_ground", vx=2.0, vy=-10.0, extra={"action": "roam", "state": "walking", "is_bit": False})
walk_angle = GFX_CALLS[-1][1]["angle"]
GFX_CALLS.clear()
step(232, 0, "test.native_roam_ground", vx=2.0, vy=-10.0, extra={"action": "roam", "state": "airborne", "is_bit": False})
air_angle = GFX_CALLS[-1][1]["angle"]
GFX_CALLS.clear()
step(232, 0, "test.native_roam_ground", vx=2.0, vy=-10.0, extra={"action": "roam", "state": "underwater", "is_bit": False})
water_angle = GFX_CALLS[-1][1]["angle"]
check(
    "native roam groundedness: walking clamps tilt (65 deg), airborne/underwater track full pitch (<20 deg)",
    abs(walk_angle - 65.0) < 0.01 and air_angle < 20.0 and water_angle < 20.0,
    f"walk={walk_angle}, air={air_angle}, water={water_angle}",
)

# 6. Opt-in `turn_rate` smoothing vs instant snap default
flight("test.turn_rate_snap", track=False, anim="track")
GFX_CALLS.clear()
step(240, 0, "test.turn_rate_snap", vx=5.0, vy=0.0)
snap_start = GFX_CALLS[-1][1]["angle"]
GFX_CALLS.clear()
step(240, 0, "test.turn_rate_snap", vx=0.0, vy=5.0)
snap_next = GFX_CALLS[-1][1]["angle"]

flight("test.turn_rate_smooth", track=False, anim="track", turn_rate=0.25)
GFX_CALLS.clear()
step(241, 0, "test.turn_rate_smooth", vx=5.0, vy=0.0)
smooth_start = GFX_CALLS[-1][1]["angle"]
GFX_CALLS.clear()
step(241, 0, "test.turn_rate_smooth", vx=0.0, vy=5.0)
smooth_step1 = GFX_CALLS[-1][1]["angle"]
GFX_CALLS.clear()
step(241, 0, "test.turn_rate_smooth", vx=0.0, vy=5.0)
smooth_step2 = GFX_CALLS[-1][1]["angle"]
check(
    "turn_rate: default snaps 90 -> 180 deg in 1 tick while turn_rate=0.25 interpolates monotonically",
    abs(snap_start - 90.0) < 0.01
    and abs(snap_next - 180.0) < 0.01
    and abs(smooth_start - 90.0) < 0.01
    and abs(smooth_step1 - 112.5) < 0.01
    and smooth_step1 < smooth_step2 < 180.0,
    f"snap=({snap_start}->{snap_next}), smooth=({smooth_start}->{smooth_step1}->{smooth_step2})",
)

# 7. `play_to_completion`: fixed record fuse, user-selectable digit fuse, and zero-fuse fallback
WEAPON_DATA["test.ptc_fixed"] = lua.table_from({
    "missile": {"fuse": 5000, "countdown": 5000},
})
spawns_ptc = len(SPAWNS)
flight("test.ptc_fixed", track=False, anim="none", cyclical=5, play_to_completion=True)
step(301, 0, "test.ptc_fixed")  # elapsed 0ms -> frame 0
ptc_f0 = SPAWNS[spawns_ptc]["frame_log"][-1] if len(SPAWNS) > spawns_ptc else None
for _ in range(125):
    step(301, 0, "test.ptc_fixed")  # elapsed 2500ms -> t=0.5 -> frame 2
ptc_mid = SPAWNS[spawns_ptc]["frame_log"][-1] if len(SPAWNS) > spawns_ptc else None
for _ in range(125):
    step(301, 0, "test.ptc_fixed")  # elapsed 5000ms -> t=1.0 -> frame 4
ptc_end = SPAWNS[spawns_ptc]["frame_log"][-1] if len(SPAWNS) > spawns_ptc else None
for _ in range(25):
    step(301, 0, "test.ptc_fixed")  # past fuse -> stays clamped at frame 4
ptc_clamp = SPAWNS[spawns_ptc]["frame_log"][-1] if len(SPAWNS) > spawns_ptc else None
check(
    "play_to_completion fixed 5000ms fuse: advances 0 -> 2 -> 4 and clamps past 5000ms",
    ptc_f0 == 0 and ptc_mid == 2 and ptc_end == 4 and ptc_clamp == 4,
    f"f0={ptc_f0}, mid={ptc_mid}, end={ptc_end}, clamp={ptc_clamp}",
)

WEAPON_DATA["test.ptc_digit"] = lua.table_from({
    "missile": {"fuse": 0, "countdown": 5000},
})
WORMS.append({"id": 1, "turn": True, "aiming": True, "weapon": "test.ptc_digit", "state": "aim"})
spawns_digit = len(SPAWNS)
flight("test.ptc_digit", track=False, anim="none", cyclical=5, play_to_completion=True)
advance(1)
WORLD["keys"]["digit"] = 2
for fn in ON_FRAMES:
    fn()
WORLD["keys"]["digit"] = None
step(302, 0, "test.ptc_digit")
d_f0 = SPAWNS[spawns_digit]["frame_log"][-1] if len(SPAWNS) > spawns_digit else None
for _ in range(50):
    step(302, 0, "test.ptc_digit")  # 1000ms out of 2000ms -> frame 2
d_mid = SPAWNS[spawns_digit]["frame_log"][-1] if len(SPAWNS) > spawns_digit else None
for _ in range(50):
    step(302, 0, "test.ptc_digit")  # 2000ms -> frame 4
d_end = SPAWNS[spawns_digit]["frame_log"][-1] if len(SPAWNS) > spawns_digit else None
WORMS.pop()
check(
    "play_to_completion user-selectable fuse (digit 2 = 2000ms): completes over 2000ms",
    d_f0 == 0 and d_mid == 2 and d_end == 4,
    f"f0={d_f0}, mid={d_mid}, end={d_end}",
)

WEAPON_DATA["test.ptc_zero"] = lua.table_from({
    "missile": {"fuse": 0, "countdown": 0},
})
spawns_zero = len(SPAWNS)
flight("test.ptc_zero", track=False, anim="none", cyclical=5, play_to_completion=True, anim_speed=1.0)
for _ in range(15):
    step(303, 0, "test.ptc_zero")
zero_frames = list(SPAWNS[spawns_zero]["frame_log"]) if len(SPAWNS) > spawns_zero else []
check(
    "play_to_completion zero-fuse weapon falls back to cyclical playback",
    len(zero_frames) == 15 and zero_frames[-1] > 0,
    f"frames={zero_frames}",
)

if fails > 0:
    print(f"\n{fails} check(s) failed")
    sys.exit(1)
print("\nall checks passed")
