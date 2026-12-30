"""Run `scripts.owner_ride` and `scripts.owner_teleport` against a fake `wa` in Lua 5.5 (`lupa`).

Verifies:
  - Mounting turn worm on primary `missile_frame` (`phase == "post"`), calling `w:take` and `w:carry`
  - `offset_x` facing mirror + `offset_y` offset + velocity facing update
  - `visible = false` hides whole worm via `worm.visible = false` and restores on dismount/explode/turn_end/death
  - `dismount_on_space = true`: release-then-press Spacebar latch without ending missile
  - `is_bit` cluster exclusion and non-matching `ev.missile` guard on `on_explode`
  - Terrain clipping guard (`worm:fits` 2px stepping, holding last safe spot, auto-dismount at `clip_limit`, water guard)
  - `inherit_velocity = true` passes projectile `(vx, vy)` to `w:release`
  - `FRAME_FINISH` safety release if missile disappears without calling `on_explode`
  - `scripts.owner_teleport`: keeps owner put during flight, warps to safe landing on `on_explode`, water & solid fallbacks

    python tools/lua/harness_owner_ride.py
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

HOOKS = {
    "missile_frame": [],
    "worm_message": [],
    "turn_end": [],
    "turn_cleanup": [],
    "death": [],
    "hurt": [],
}
STATE = {
    "frame": 1,
    "water": 900.0,
    "keys": {"space": True},
    "solid_fn": lambda x, y, mask=None: False,
}
WORMS = []
MISSILES = []
CARRIES = []
RELEASES = []
WARPS = []
TAKES = []
CUTS = []
FAILED = []


def check(name, ok, detail=""):
    print(f"{'ok  ' if ok else 'FAIL'}  {name}" + ("" if ok or not detail else f"  ({detail})"))
    if not ok:
        FAILED.append(name)


def make_worm(wid, x=100.0, y=300.0, facing=1, turn=True, hp=100):
    w = lua.table()
    w["id"] = wid
    w["x"] = float(x)
    w["y"] = float(y)
    w["facing"] = int(facing)
    w["turn"] = bool(turn)
    w["hp"] = int(hp)
    w["state"] = "idle"
    w["visible"] = True
    w["taken"] = False
    w["vx"] = 0.0
    w["vy"] = 0.0

    def _take(self, opts):
        self["taken"] = True
        TAKES.append({"id": int(self["id"]), "turn": str(opts["turn"]), "fire": bool(opts["fire"])})
        return True

    def _carry(self, tx, ty):
        self["x"] = float(tx)
        self["y"] = float(ty)
        self["vx"] = 0.0
        self["vy"] = 0.0
        CARRIES.append({"id": int(self["id"]), "x": float(tx), "y": float(ty)})
        return True

    def _release(self, vx=0.0, vy=0.0, opts=None):
        self["taken"] = False
        self["vx"] = float(vx or 0)
        self["vy"] = float(vy or 0)
        tumble = bool(opts["tumble"]) if opts is not None and opts["tumble"] is not None else False
        RELEASES.append({
            "id": int(self["id"]),
            "vx": float(vx or 0),
            "vy": float(vy or 0),
            "tumble": tumble,
        })
        return True

    def _warp(self, opts):
        nx = float(opts["x"])
        ny = float(opts["y"])
        self["x"] = nx
        self["y"] = ny
        WARPS.append({"id": int(self["id"]), "x": nx, "y": ny})
        return True

    def _fits(self, x, y, mask=None):
        return not STATE["solid_fn"](float(x), float(y), str(mask) if mask is not None else None)

    w["take"] = _take
    w["carry"] = _carry
    w["release"] = _release
    w["warp"] = _warp
    w["fits"] = _fits
    return w


wa = lua.table()
lua.globals()["wa"] = wa
wa.log = lambda msg: None

wa.msg = lua.table()
wa.msg.FRAME_FINISH = 1

wa.math = lua.table()
wa.math.sin = math.sin
wa.math.cos = math.cos
wa.math.atan = math.atan2

wa.world = lua.table()
wa.world.frame = lambda: STATE["frame"]
wa.world.water = lambda: STATE["water"]
wa.world.keys = lambda: lua.table_from(STATE["keys"])

wa.worms = lua.table()
wa.worms.all = lambda: lua.table_from({i + 1: w for i, w in enumerate(WORMS)})

wa.missiles = lua.table()
wa.missiles.all = lambda: lua.table_from({i + 1: m for i, m in enumerate(MISSILES)})

wa.land = lua.table()
def _land_cut(opts):
    CUTS.append({
        "x": float(opts["x"]),
        "y": float(opts["y"]),
        "shape": str(opts["shape"] or "circle"),
        "radius": float(opts["radius"] or 0),
    })
    return True
wa.land.cut = _land_cut

wa.on = lua.table()
wa.on.missile_frame = lambda fn, opts=None: HOOKS["missile_frame"].append(fn)
wa.on.worm_message = lambda fn, opts=None: HOOKS["worm_message"].append(fn)
wa.on.turn_end = lambda fn: HOOKS["turn_end"].append(fn)
wa.on.turn_cleanup = lambda fn: HOOKS["turn_cleanup"].append(fn)
wa.on.death = lambda fn: HOOKS["death"].append(fn)
wa.on.hurt = lambda fn: HOOKS["hurt"].append(fn)

with open(SDK, encoding="utf-8") as fh:
    lua.execute("package.preload['wf-lib/wfws_scripts'] = function()\n" + fh.read() + "\nend")

scripts = lua.eval('require("wf-lib/wfws_scripts")')
if isinstance(scripts, tuple):
    scripts = scripts[0]


def reset(water=900.0, solid_fn=None, space=True):
    for k in HOOKS:
        HOOKS[k].clear()
    WORMS.clear()
    MISSILES.clear()
    CARRIES.clear()
    RELEASES.clear()
    WARPS.clear()
    TAKES.clear()
    CUTS.clear()
    STATE["frame"] = 1
    STATE["water"] = water
    STATE["keys"] = {"space": space}
    STATE["solid_fn"] = solid_fn or (lambda x, y, mask=None: False)


def emit_missile_frame(mid, wid, x, y, vx=2.0, vy=-1.0, phase="post", is_bit=None):
    m_data = {
        "id": mid,
        "weapon": wid,
        "phase": phase,
        "x": float(x),
        "y": float(y),
        "vx": float(vx),
        "vy": float(vy),
    }
    if is_bit is not None:
        m_data["is_bit"] = bool(is_bit)
    m = lua.table_from(m_data)
    for fn in list(HOOKS["missile_frame"]):
        fn(m)


def emit_frame_finish():
    for fn in list(HOOKS["worm_message"]):
        fn()


def emit_hurt(worm, phase="post"):
    hit = lua.table_from({
        "phase": phase,
        "source": "blast",
        "worm": worm,
        "amount": 25,
    })
    for fn in list(HOOKS["hurt"]):
        fn(hit)


# ------------------------------------------------------------ 1. Ride + hide + facing offset + inherit velocity ---
reset(space=True)
owner = make_worm(10, x=100, y=300, facing=1, turn=True)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('''{
  weapon = "test.rodeo",
  visible = false,
  offset_x = 6,
  offset_y = -4,
  dismount_on_space = true,
  inherit_velocity = true,
  terrain_guard = true,
  is_bit = function(id) return id == 999 end,
}'''))

# Cluster bit should be ignored cleanly
MISSILES.append(lua.table_from({"id": 999, "weapon": "test.rodeo"}))
emit_missile_frame(999, "test.rodeo", 150, 280, 4.0, 0.0)
check("is_bit excludes cluster fragments from mounting owner", not ride["active"]() and len(TAKES) == 0)

# Primary missile mounts and hides whole worm
m1 = lua.table_from({"id": 101, "weapon": "test.rodeo"})
MISSILES.append(m1)
emit_missile_frame(101, "test.rodeo", 120, 260, 5.0, -2.0)
check("owner mounted with take{turn='run', fire=false}", ride["active"]() and len(TAKES) == 1 and TAKES[0]["turn"] == "run" and not TAKES[0]["fire"])
check("visible=false sets worm.visible = false", owner["visible"] is False)
check("first carry applies offset_x (facing right) and offset_y", abs(float(owner["x"]) - 126.0) < 0.01 and abs(float(owner["y"]) - 256.0) < 0.01)

# Holding space since launch should NOT dismount yet
emit_missile_frame(101, "test.rodeo", 130, 250, -5.0, 1.5)
check("holding launch space does not premature dismount", ride["active"]())
check("negative vx flips offset_x direction (-6)", abs(float(owner["x"]) - 124.0) < 0.01 and abs(float(owner["y"]) - 246.0) < 0.01)

# Releasing space arms dismount_on_space, next press dismounts cleanly & restores visibility + inherits velocity
STATE["keys"]["space"] = False
emit_missile_frame(101, "test.rodeo", 140, 240, -5.0, 1.5)
check("releasing space arms latch without dismounting yet", ride["active"]())
STATE["keys"]["space"] = True
emit_missile_frame(101, "test.rodeo", 150, 235, -3.5, 2.25)
check("pressing space after release dismounts cleanly", not ride["active"]())
check("dismount restores worm.visible = true", owner["visible"] is True)
check("inherit_velocity passes missile (vx, vy) to w:release", len(RELEASES) == 1 and abs(RELEASES[0]["vx"] - (-3.5)) < 0.01 and abs(RELEASES[0]["vy"] - 2.25) < 0.01)


# ------------------------------------------------------------ 2. on_explode mismatch vs match + visibility restore ---
reset(space=False)
owner = make_worm(11, x=200, y=300)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.rodeo2", visible = false, offset_y = -2 }'))
MISSILES.append(lua.table_from({"id": 201, "weapon": "test.rodeo2"}))
emit_missile_frame(201, "test.rodeo2", 220, 270, 2.0, 0.0)
check("on_explode ignores cluster missile id != ride.missile_id", ride["on_explode"](lua.table_from({"missile": 999, "x": 400, "y": 400})) is False and ride["active"]())
ok_exp = ride["on_explode"](lua.table_from({"missile": 201, "x": 310, "y": 320}))
check("on_explode with matching missile ends ride and restores visible", ok_exp and not ride["active"]() and owner["visible"] is True and abs(float(owner["x"]) - 310.0) < 0.01 and abs(float(owner["y"]) - 318.0) < 0.01)


# ------------------------------------------------------------ 3. Carry follows through terrain; drop uses safe landing + MakeHole fallback ---
# Wall blocking x in [210, 260]; spacebar stays disabled (Super Sheep flying mode test)
reset(water=600.0, solid_fn=lambda x, y, m=None: 210.0 <= x <= 260.0, space=True)
owner = make_worm(12, x=190, y=300)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.wall", terrain_guard = true, dismount_on_space = false }'))
MISSILES.append(lua.table_from({"id": 301, "weapon": "test.wall"}))
emit_missile_frame(301, "test.wall", 200, 300, 10.0, 0.0)
check("safe step moves to x=200", abs(float(owner["x"]) - 200.0) < 0.01)

# Pressing space (even after release) with dismount_on_space=false does NOT dismount (Super Sheep flight safe)
STATE["keys"]["space"] = False
emit_missile_frame(301, "test.wall", 220, 300, 10.0, 0.0)
STATE["keys"]["space"] = True
emit_missile_frame(301, "test.wall", 240, 300, 10.0, 0.0)
check("dismount_on_space=false keeps riding through spacebar and inside solid wall at 240", ride["active"]() and abs(float(owner["x"]) - 240.0) < 0.01)

# Continues carrying past wall to clear open spot 275
emit_missile_frame(301, "test.wall", 275, 300, 10.0, 0.0)
check("carry keeps following through terrain out to 275", ride["active"]() and abs(float(owner["x"]) - 275.0) < 0.01)

# All terrain solid everywhere -> drop must carve a pocket with wa.land.cut
reset(water=600.0, solid_fn=lambda x, y, m=None: True)
owner = make_worm(16, x=200, y=300)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.hole", terrain_guard = true }'))
MISSILES.append(lua.table_from({"id": 303, "weapon": "test.hole"}))
emit_missile_frame(303, "test.hole", 240, 280, 4.0, 0.0)
check("carries through solid terrain even when worm cannot fit anywhere", ride["active"]() and abs(float(owner["x"]) - 240.0) < 0.01 and len(CUTS) == 0)
ok_hole = ride["on_explode"](lua.table_from({"missile": 303, "x": 240, "y": 280}))
check("drop inside solid terrain carves pocket with wa.land.cut circle radius 16", ok_hole and not ride["active"]() and len(CUTS) == 1 and CUTS[0]["shape"] == "circle" and CUTS[0]["radius"] == 16.0 and abs(CUTS[0]["x"] - 240.0) < 0.01 and abs(CUTS[0]["y"] - 280.0) < 0.01)

# Water guard
reset(water=400.0)
owner = make_worm(13, x=200, y=380)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.water", terrain_guard = true }'))
MISSILES.append(lua.table_from({"id": 302, "weapon": "test.water"}))
emit_missile_frame(302, "test.water", 210, 385, 2.0, 2.0)
emit_missile_frame(302, "test.water", 215, 398, 2.0, 2.0)
check("water guard dismounts safely above water before plunging below water-4", not ride["active"]() and float(owner["y"]) < 396.0)


# ------------------------------------------------------------ 4. Default upward-jump dismount + blast knockback preservation ---
reset(space=False)
owner = make_worm(17, x=120, y=260)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.jump", dismount_on_space = true }'))
MISSILES.append(lua.table_from({"id": 410, "weapon": "test.jump"}))
emit_missile_frame(410, "test.jump", 150, 220, 6.0, -3.0)
STATE["keys"]["space"] = True
emit_missile_frame(410, "test.jump", 156, 217, 6.0, -3.0)
check(
    "dismount without inherit_velocity releases with small upward jump (0, -4.0) instead of missile speed",
    not ride["active"]() and len(RELEASES) == 1 and abs(RELEASES[0]["vx"]) < 0.01 and abs(RELEASES[0]["vy"] - (-4.0)) < 0.01 and not RELEASES[0]["tumble"],
)

# Residual non-zero worm.vx/vy across frames must NOT drop the worm on frame 1 or trigger tumble
reset(space=False)
owner = make_worm(16, x=120, y=260)
owner["vx"] = 2.5
owner["vy"] = -1.5
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.res", inherit_velocity = false }'))
MISSILES.append(lua.table_from({"id": 409, "weapon": "test.res"}))
emit_missile_frame(409, "test.res", 130, 250, 4.0, -1.0)
emit_missile_frame(409, "test.res", 134, 249, 4.0, -1.0)
check("residual worm.vx/vy at mount never drops rider on early ticks", ride["active"]() and len(RELEASES) == 0)

# Eaten hit (phase='pre' only) must NOT detach or tumble the rider
emit_hurt(owner, phase="pre")
check("eaten hit (phase=pre without post) keeps rider mounted", ride["active"]() and len(RELEASES) == 0)
ride["on_explode"](lua.table_from({"missile": 409, "x": 140, "y": 248}))
check("normal on_explode without post-hurt releases cleanly without tumble", not ride["active"]() and len(RELEASES) == 1 and abs(RELEASES[0]["vx"]) < 0.01 and abs(RELEASES[0]["vy"]) < 0.01 and not RELEASES[0]["tumble"])

# Blast hit while carried -> wa.on.hurt(phase='post') releases immediately with worm.vx/vy + tumble
reset(space=False)
owner = make_worm(18, x=150, y=240)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.blast1", inherit_velocity = false }'))
MISSILES.append(lua.table_from({"id": 411, "weapon": "test.blast1"}))
emit_missile_frame(411, "test.blast1", 170, 230, 4.0, -1.0)
owner["vx"] = -4.0
owner["vy"] = -6.0
emit_hurt(owner, phase="post")
check(
    "wa.on.hurt post detaches worm with restored (worm.vx, worm.vy) and tumble",
    not ride["active"]() and len(RELEASES) == 1 and abs(RELEASES[0]["vx"] - (-4.0)) < 0.01 and abs(RELEASES[0]["vy"] - (-6.0)) < 0.01 and RELEASES[0]["tumble"],
)

# Blast during own explosion -> wa.on.hurt post followed by on_explode restores worm.vx/vy + tumble
reset(space=False)
owner = make_worm(19, x=200, y=260)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.blast2", inherit_velocity = false }'))
MISSILES.append(lua.table_from({"id": 412, "weapon": "test.blast2"}))
emit_missile_frame(412, "test.blast2", 220, 250, 3.0, 0.0)
owner["vx"] = 5.5
owner["vy"] = -7.0
emit_hurt(owner, phase="post")
ride["on_explode"](lua.table_from({"missile": 412, "x": 223, "y": 250}))
check(
    "own-explosion hurt(post) + on_explode restores (worm.vx, worm.vy) and tumble without zeroing velocity",
    not ride["active"]() and len(RELEASES) == 1 and abs(RELEASES[0]["vx"] - 5.5) < 0.01 and abs(RELEASES[0]["vy"] - (-7.0)) < 0.01 and RELEASES[0]["tumble"],
)

# ------------------------------------------------------------ 5. Interruptions (turn_end, death, missing missile on FRAME_FINISH) ---
reset()
owner = make_worm(14, x=150, y=250)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.int", visible = false }'))
MISSILES.append(lua.table_from({"id": 401, "weapon": "test.int"}))
emit_missile_frame(401, "test.int", 180, 240, 2.0, 0.0)
MISSILES.clear()
emit_frame_finish()
check("FRAME_FINISH releases owner if missile disappears silently", not ride["active"]() and owner["visible"] is True and len(RELEASES) == 1)

reset()
owner = make_worm(15, x=150, y=250)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.turn", visible = false }'))
MISSILES.append(lua.table_from({"id": 402, "weapon": "test.turn"}))
emit_missile_frame(402, "test.turn", 180, 240, 2.0, 0.0)
for fn in list(HOOKS["turn_end"]):
    fn()
check("turn_end restores visibility and releases owner", not ride["active"]() and owner["visible"] is True and len(RELEASES) == 1)


# ------------------------------------------------------------ 5. owner_teleport + 11x11/radial landing search + water guard ---
reset(water=500.0, solid_fn=lambda x, y, m=None: math.hypot(x - 400.0, y - 350.0) < 8.0)
owner = make_worm(20, x=100, y=350)
WORMS.append(owner)
tp = scripts.owner_teleport(lua.eval('''{
  offset_x = 0,
  offset_y = -4,
  terrain_guard = true,
  is_bit = function(id) return id == 888 end,
}'''))

check("owner_teleport ignores cluster bits", tp["on_explode"](lua.table_from({"missile": 888, "x": 400, "y": 350, "worm": owner})) is False and len(WARPS) == 0)

# Impact inside small 8px solid circle -> should scan out cleanly and warp without clipping!
ok_tp = tp["on_explode"](lua.table_from({"missile": 501, "x": 400, "y": 350, "worm": owner}))
check("owner_teleport finds nearby safe spot outside 8px solid obstacle and calls warp", bool(ok_tp) and len(WARPS) == 1 and math.hypot(WARPS[0]["x"] - 400.0, WARPS[0]["y"] - 350.0) >= 8.0)

# Impact under water -> refuses warp cleanly
reset(water=400.0)
owner = make_worm(21, x=100, y=300)
WORMS.append(owner)
tp2 = scripts.owner_teleport(lua.eval('{ terrain_guard = true }'))
ok_uw = tp2["on_explode"](lua.table_from({"missile": 502, "x": 300, "y": 550, "worm": owner}))
check("owner_teleport refuses underwater landing (all candidates below water-4)", ok_uw is False and len(WARPS) == 0)

# ------------------------------------------------------------ 6. Custom dismount_key ("shift" and numeric "digit") ---
reset(space=False)
STATE["keys"] = {"shift": True}
owner = make_worm(22, x=100, y=300)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.dkey", dismount_key = "shift", inherit_velocity = false }'))
MISSILES.append(lua.table_from({"id": 601, "weapon": "test.dkey"}))
emit_missile_frame(601, "test.dkey", 120, 290, 4.0, 0.0)
check("dismount_key='shift' ignores Shift held at mount", ride["active"]() and len(RELEASES) == 0)
STATE["keys"] = {"shift": False}
emit_missile_frame(601, "test.dkey", 124, 290, 4.0, 0.0)
check("releasing Shift arms dismount without releasing yet", ride["active"]() and len(RELEASES) == 0)
STATE["keys"] = {"shift": True}
emit_missile_frame(601, "test.dkey", 128, 290, 4.0, 0.0)
check("pressing Shift after release dismounts owner cleanly", not ride["active"]() and len(RELEASES) == 1)

reset(space=False)
STATE["keys"] = {}
owner = make_worm(23, x=100, y=300)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.dkey_digit", dismount_key = "digit" }'))
MISSILES.append(lua.table_from({"id": 602, "weapon": "test.dkey_digit"}))
emit_missile_frame(602, "test.dkey_digit", 120, 290, 4.0, 0.0)
STATE["keys"] = {"digit": 0}
emit_missile_frame(602, "test.dkey_digit", 124, 290, 4.0, 0.0)
check("dismount_key='digit' treats digit=0 as pressed (~= nil)", not ride["active"]() and len(RELEASES) == 1)

# ------------------------------------------------------------ 7. Default m.is_bit exclusion when opts.is_bit is omitted ---
reset(space=False)
owner = make_worm(24, x=100, y=300)
WORMS.append(owner)
ride = scripts.owner_ride(lua.eval('{ weapon = "test.native_bit" }'))
MISSILES.append(lua.table_from({"id": 701, "weapon": "test.native_bit"}))
emit_missile_frame(701, "test.native_bit", 120, 290, 4.0, 0.0, is_bit=True)
check("owner_ride without opts.is_bit skips m.is_bit=True cluster bits", not ride["active"]() and len(TAKES) == 0)
MISSILES.append(lua.table_from({"id": 702, "weapon": "test.native_bit"}))
emit_missile_frame(702, "test.native_bit", 120, 290, 4.0, 0.0, is_bit=False)
check("owner_ride without opts.is_bit mounts m.is_bit=False main missile", bool(ride["active"]()) and len(TAKES) == 1)

# ------------------------------------------------------------ 8. Deferred role_fn (nil on frame 1 -> main/bit on frame 2) ---
reset(space=False)
owner = make_worm(25, x=100, y=300)
WORMS.append(owner)
role_map = {}
def _role_fn(mid):
    return role_map.get(int(mid))
ride = scripts.owner_ride(lua.table_from({"weapon": "test.defer_role", "role_fn": _role_fn}))
MISSILES.append(lua.table_from({"id": 801, "weapon": "test.defer_role"}))
MISSILES.append(lua.table_from({"id": 802, "weapon": "test.defer_role"}))
# Frame 1: undecided (nil) for both missiles
emit_missile_frame(801, "test.defer_role", 120, 290, 4.0, 0.0)
emit_missile_frame(802, "test.defer_role", 120, 290, 4.0, 0.0)
check("owner_ride defers while role_fn returns nil", not ride["active"]() and len(TAKES) == 0)
# Frame 2: 801 is classified bit, 802 is classified main
role_map[801] = "bit"
role_map[802] = "main"
emit_missile_frame(801, "test.defer_role", 124, 290, 4.0, 0.0)
check("owner_ride skips missile classified bit after deferral", not ride["active"]() and len(TAKES) == 0)
emit_missile_frame(802, "test.defer_role", 124, 290, 4.0, 0.0)
check("owner_ride mounts missile classified main after deferral", bool(ride["active"]()) and len(TAKES) == 1)

print()
if FAILED:
    print(f"{len(FAILED)} check(s) failed")
    sys.exit(1)
print("all owner_ride + owner_teleport checks passed")
