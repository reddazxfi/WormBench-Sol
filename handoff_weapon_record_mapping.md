# Handoff: mapping canister, herding and missile.bit in WA weapon records

For the WormBench engine maintainer (`WormForgeNew`, engine checkout). Source of the
questions: the Sol weapon editor (`WormForge Weapon Editor`), whose record decoder already
carries the canister as a separate family and wants the remaining words named on both sides.

Every VAs below was rechecked against `myre/WA.exe` (3.8.1) this pass. Where a claim is
unproven the text says so; nothing here should be merged as fact before it is tested.

## 0. Offsets: file and record differ by 4

A `.wep` is `magic(4) checksum(8) record(0x1D0) strings`, so a record word at entry `+X`
sits at file offset `X + 4`. PXLEdit labels are file offsets; the engine's
`crates/game/src/offsets.rs` and `crates/weapons/src/record.rs` labels are entry offsets.
Every table below gives both. `reqs/herding_clone_sheep.pxl` says PX Herding is at file
`0x38`, which is entry `+0x34`, the word the engine already calls `fires.subtype`.

Record entry: `size 0x1D0`, `name1 +0x00`, `name2 +0x04`, `panel_state +0x08`,
`remember_selection +0x0C`, `available_in_caves +0x10`, `shots +0x14`,
`ends_turn +0x18`, `retreat +0x1C`, `creates_projectile +0x20`, `availability +0x24`,
`crate_collect +0x28`, `fires.type +0x30`, `fires.subtype +0x34`, `fires.method +0x38`,
fire params `+0x3C .. +0x1CF`. Note `crate_collect` (`+0x28`) is ammo per crate, not the
crate probability; the probability is the scheme's `% x 20` overlay onto `availability`
(`+0x24`), per `re/WeaponEntry.toml`.

## 1. Gas canister (`canister_WEAP.wep`, PXL `weapon_gas_canister`)

### 1.1 What the record says

700 bytes, entry `(2, 3)`: `fires.type 2` (placed), `fires.method 3`. WA builds no missile
`Family::of` with that pair; it currently falls through to `Missile` in
`crates/weapons/src/record.rs:35`, and `missile_boom.rs:444` (`builds_missile`) refuses to
launch it. So today a canister record is decoded as a launcher it is not.

| Entry | File | Value | Editor name |
|---|---|---|---|
| `+0x0C` | `0x10` | 0 | `handling.remember_selection` |
| `+0x10` | `0x14` | 1 | `handling.available_in_caves` |
| `+0x14` | `0x18` | 1 | `handling.shots` |
| `+0x18` | `0x1C` | 0 | `handling.ends_turn` |
| `+0x1C` | `0x20` | 5000 | `handling.retreat` |
| `+0x20` | `0x24` | 1 | `fires.creates_projectile` |
| `+0x24` | `0x28` | 10 | availability (scheme overlay) |
| `+0x28` | `0x2C` | 1 | `crate_collect` |
| `+0x30` | `0x34` | 2 | `fires.type` (placed) |
| `+0x34` | `0x38` | 0 (throw herd count) | `fires.subtype` |
| `+0x38` | `0x3C` | 3 (throw action: canister) | `fires.method` |
| `+0x3C` | `0x40` | 555 | sprite while the canister lies on the ground |
| `+0x40` | `0x44` | 556 | sprite while the canister flies |
| `+0x44` | `0x48` | 10 | disease points per exposure |
| `+0x48` | `0x4C` | 50 | max damage one canister deals |
| `+0x4C .. +0x1CF` | `0x50 .. 0x1D3` | launcher body leftovers | not read by the canister |

The four style words are the first words of the normal fire-params slab, which is why a
`(1, 1)` flame-thrower record writes `s_count/s_spread/s_life/s_speed` there
(`wep.rs` PATCH_NAMES `s_*`) and a `(2, 3)` canister writes this style. Same four words,
family-dependent meaning. That is the single most useful thing to name on the engine side:

- `crates/weapons/src/record.rs`: new `Family::Canister` for `(2, 3)`, with fields
  `canister.sprite_inactive` `0x3C` (`Kind::Sprite`), `canister.sprite_active` `0x40`
  (`Kind::Sprite`), `canister.disease_points` `0x44` (`Kind::Int`),
  `canister.max_damage` `0x48` (`Kind::Int`). Nothing else in the slab belongs to it, so
  `refuse()` should reject every other field for this family, as it does for `spray`.
- `crates/weapons/src/wep.rs`: PATCH_NAMES for the same four, so the web editor and
  `raw` keep working.
- `web/weapon-editor/wep_schema.js`: `FIRE_METHODS` needs `[3, "Thrown canister"]`;
  today `fire_method` is only offered for `ft 1` and `ft 2`, and only `1`/`2`/`3`/`4` exist.
  `record_fields.json` regenerates from `fields_json()`.
- `docs/weapon-records.md`: a `canister` row in the family table and a section for the four
  fields, plus a note that the rest of the slab is ignored.

### 1.2 Behaviour is hardcoded, not in the record

Confirmed bytes in `myre/WA.exe`:

- Ctor `0x501A80`. `mov eax, 0x1388` at `0x501B5C`, then three stores (`mov [ebx+0xFC], eax`,
  `mov [ebx+0x100], eax`, `mov [ebx+0x104], eax`): 5000 into `+0xFC`, `+0x100` and
  `+0x104` of the placed entity, arm delay, gas life and a third timer, all 5 s.
  At `0x501ABC` the ctor loads `mov eax, [0x664248]` and calls the engine's string helper
  (`0x4FEE00`) with it (`push eax`), so the placed entity's name comes from a pointer in
  data, not from the record's `name1`. `0x664248` lies past the mapped image in this
  `WA.exe` (file length `0x36F000`, image base `0x400000`), so it is filled at run time;
  resolve it in Ghidra before stating what the in-game name is.
- Update `0x502090` (vtable slot 2) subtracts `0x14` (20) per call, 250 calls = 5 s. No
  record read.
- `GetSprite` `0x502400` is `mov eax, [ecx+0x120]; ret`.

Consequence: the two sprite ids and the two gameplay numbers are the only per-canister
knobs the record offers. Arm time, gas duration and disease tick are per-class constants.
If the engine wants those configurable it needs a Lua-side override, not a record field.

### 1.3 Why the engine needs this at all

`crates/engine/src/apply.rs:743` retargets every installed sprite field with
`entry.retarget_sprite_id`, which walks `+0x60, +0x64, +0x68, +0xAC, +0xDC, +0xE0, +0xE4,
- cluster sprite, cluster timer` (`crates/game/src/weapon.rs:181`). For a `(2, 3)` record
those are the canister's style words plus unused launcher bytes. A pack that installs art
on a canister slot therefore writes its flight sprite into `+0x44` (disease points) and
`+0x48` (max damage). A `Family::Canister` plus a canister-specific retarget (or none,
because the record has no flight sprite to follow) fixes that.

Editor side is already done and can be the reference implementation:
`src/utils/wepParser.ts:216` (`isCanister`), `src/components/CanisterCard.tsx`,
`src/utils/canisterWep.ts`. A canister exports by carrying the original `.wep` patch
(`src/utils/pxl/importPxlWeapon.ts:163`), because there are no named Lua keys yet.

### 1.4 Test pack already proving the editor side

`test_pack/wftest_pack` slots 86 (`WF 86 Gas Canister`, from the PX record) and 87
(`WF 87 Canister Tuned`, style words changed). Once the engine has the family, those two
are the acceptance case: the sprite ids must reach `+0x3C`/`+0x40` and disease damage must
follow `+0x44`/`+0x48`.

## 2. Herding (`reqs/herding_clone_sheep.pxl`, `map_herding.md`)

### 2.1 What the data shows

Seven weapon entries in that PXL are byte-identical except one word: `clonedsheep_WEAP1..6`
carry 1..6 and `clonedsheep_WEAP78` carries 67, all at file `0x38`, entry `+0x34`.
All seven have `fires.type 2`, `fires.method 2` and `handling.shots 1`.

The `myre/pxl_extracted` tree agrees on the layout: a single merged
`myre/pxl_extracted/weapon_sheep_cloned/weapons/clonedsheep_WEAP.wep` (704 bytes), so the
whole-file diff that produced `clonedsheep_WEAP1..6` and `clonedsheep_WEAP78` has to come
from the note's tool, not from this extract. Re-run that split before relying on the exact
names.

### 2.2 The catch

In WA 3.8.1 `+0x34` is a behaviour selector, not a count: `hold_pose` for type 1,
`special_subtype` for type 4, `subtype_param` elsewhere. Mad Cow stores 1 there and still
releases 3, because `StartFiring` copies the worm's own `+0x2C4` (initialised 3) into the
release counter `+0x294`. So changing this word alone must not be expected to change herd
size under native semantics. What the PX records do cheaply is select a small set of
hardcoded behaviours by number, which is why their numbers stop at 6 plus 67.

### 2.3 What to do about it

Pick one and say so in the docs, because "herding = `fires.subtype`" as a count is wrong:

1. Name it honestly. Keep `fires.subtype` as is (`wep.rs` already calls it
   `special_subtype` / `subtype_param`), and document that PX uses it as a herd selector
   for cloned sheep. No engine change; the editor already round-trips it.
2. Add a read-only derived field `herd.count` for records whose subtype is one of the PX
   values, resolved by table, and refuse writes with a message pointing at the subtype.
   Cheap, cannot desync a replay.
3. Make a real count. Either override the worm's `+0x2C4` per weapon at fire time in the
   engine, or expose `herd.count` that the engine implements by writing `+0x294` in the
   same place `StartFiring` does. This is simulation state, so it must be lockstep-safe and
   covered by a replay fixture; get a native test in first.

Recommendation: 1 now, 3 later with a fixture. Do not merge 2 as `herd.count` if 3 is
planned, or the name will change meaning.

## 3. `missile.bit` at missile entity `+0x150`

`re/MissileEntity.toml` says: "Start of the shoot description the ctor copies (team first);
`+0x150` is its pellet index, non-zero for a cluster bit." That description is the
`0x2C`-byte shoot record `FireWeapon__GunFireSingle` documents (`re/FireWeapon.toml`,
`EDI = 0x2C-byte shoot description`), copied by the missile ctor `0x507D10`.

So entity `+0x150` is not a record field and cannot be set from a `.wep`. It is a
per-entity flag the engine could surface read-only:

- `wa` projectile handle: `is_bit` / `pellet` boolean, read at `+0x150`.
- The editor already computes the same split from the record side:
  `bit_window` / `bit_radius` / `is_bit` in `wfws_sprite_builder.lua` (`sb.role`),
  so the two sides can be cross-checked against each other in a fixture.
- Worth doing because it removes guesswork in sprite role assignment for cluster bombs.
  It is a read, so it is replay-safe and small.

If the maintainer wants it writable, do not: it is copied state, and writing it would split
the entity from the parent's bit list.

## 4. Other record words the engine does not name yet

Gap analysis over the engine's `record.rs` field table, `wep_schema.js` and the 465 valid
weapon entries in `myre/pxl_extracted` (`--------- Bows_.wep` style section separators and
broken extract rows excluded). Numbers are usage in that corpus, so they are a guide to
what mods actually set, not to what WA reads.

### 4.1 `+0x1C8`, the word the engine schema calls `power_pct` and hides

Present in 465 of 465 records, values `0, 1, 2, 3, 10, 14, 15, 30, 50, 64, 86, 87, 99,
100, 255, 1000, 4000, ...`: a percentage-like column, not a sprite. `record.rs` does not
name it. `web/weapon-editor/wep_schema.js:108` calls it `power_pct` and `:109` calls `+0x1CC`
`weight2`. `+0x1CC` in the corpus is almost always 0 (`0` 75 times, `1..450` the rest, one
`555`). Neither is in `fields()`, so a pack cannot write them by name.

Action: settle what these two are (PX `CWeaponLaunch` and OpenWA may both have them), then
either name them in `record.rs` or delete them from the web schema. A hidden field in one
tool and an unnamed field in the other is the worst of both.

### 4.2 The canister's four words, see section 1

Already a concrete gap: `(2, 3)` is silently `Missile`.

### 4.3 `fires.subtype` semantics for placed and throw records

`wep.rs` has three different names for one word (`special_subtype`, `subtype_param`,
and the PX herding meaning). `fire_method` values in the corpus for type 2 go up to `8`,
and `type 1 / method 1` is the spray. If PX numbers `+0x34` per method, that table should
live in one place (`record.rs`) and be quoted by the docs, rather than be rediscovered.

### 4.4 `+0x10` (`available_in_caves`)

Already named. Note only: `re/WeaponEntry.toml` still calls it `defined`. Rename for
consistency so the next reader does not think there are two flags.

### 4.5 `+0x08` `panel_state`

Never written by any record in the corpus (0 everywhere). Keep it unnamed in `record.rs`,
but say so in a comment, so it is not re-investigated as a missing field.

### 4.6 Sprite word high bits

`wep_schema.js` documents `alt_sprite` as `+65536` (`0x10000`) tagged (`Dynamite 65602`
= sprite 66 lit). `record.rs` `Kind::Sprite` writes the whole dword
(`write_mask` is `u32::MAX`), so a named sprite write clears any inherited flag on that
word. If a record legitimately carries `0x10000 | id`, a named write silently drops the
flag. Either mask the write to 16 bits in `Kind::Sprite`, or document that flags must be
set through `raw`. This one is a data-loss bug candidate, not just a naming gap.

### 4.7 `weapon_sprite` (`+0x2C` in the editor, `+0x1E0` in the canister file's strings
header)

The editor reads `rawOffsets[0x2C]` as `wepWeaponSprite` (`wepParser.ts:205`); the engine
has no name for it and `record.rs` does not list it. Corpus values overlap with sprite
ids, so it is plausibly the panel icon or the worm's held sheet override. Worth one
afternoon: set it on a stock clone, look at the panel.

### 4.8 Non-word tails: what `.wep` carries beyond `0x1D0`

Most records end exactly after `string1` and `string2` (about 150 bytes of strings).
Others run to 26 to 168 bytes past the second string, every tail starts with eight zero
bytes, then a length and a name (`%` + 9 dashes for the section separators). So there is a
third and later string slot that no tool edits: most likely the crate description or the
`Name` PX shows in its own weapon list. Worth mapping, because it is free text mods
already carry and the engine drops.

Related, editor side bug, reported here for completeness: `parseWepBinary`
(`src/utils/wepParser.ts:178`) reads the name from absolute file `0x1E4`, which is the
canister's layout. For an ordinary 692-byte record the string table starts at
`0x1D4 + name1 + name2`, so the decoded name is the file name, not the record name. Part
5 depends on knowing where the string table really is.

## 5. Things we may want next, in order of value

1. `Family::Canister` with the four named words, and the sprite retarget fixed for it.
   Small, unblocks the editor's canister export and the two test weapons.
2. `missile.bit` as a read-only Lua projectile flag. Tiny, removes guesswork for cluster
   art and behaviour.
3. A decision on herding so the editor and the docs agree. Naming only is safe; a real
   count needs a native fixture.
4. `+0x1C8` / `+0x1CC`: name them once, in one place, for both tools.
5. Track whether `Kind::Sprite` writes should preserve `0x10000`, see 4.6; this is a
   data-loss candidate, not cosmetic.
6. String table after `string2`: map it, then let the editor read names correctly and let
   the engine show them.
7. A shared fixture: dump the 465 valid entries from `myre/pxl_extracted` into a JSON
   table (word values plus how many records use each), commit it, and add a test that
   fails when `fields()` and the web schema drift apart. The `/now` version of this is the
   corpus already extracted in `myre/pxl_extracted`; the `wep_schema.js` and `fields_json()`
   split is exactly where drift already happened.

## 6. Editor side, already shipped (context for the engine work)

- `src/utils/wepParser.ts`: `isCanister` guard on `(2, 3)`.
- `src/components/CanisterCard.tsx`, `src/utils/canisterWep.ts`: the four words.
- `src/utils/pxl/importPxlWeapon.ts`: canister PXL imports carry the `.wep`.
- `test_pack/wftest_pack`: slots 86, 87 (canister) and 88, 89 (sprite swap by Space and
  by time).

No editor change is needed for the engine work above. If the engine adds
`Family::Canister` and named fields, the editor can drop `canisterWep.ts` patching in
favour of named record keys.