# WormBench Sol Weapon Studio: Viewport Workbench Redesign Specification

> **Document Purpose**: Complete, self-contained architectural and implementation blueprint for redesigning **WormBench Sol Weapon Studio** into a unified **Viewport Workbench** (inspired by Blender / 3D-app viewports and tailored to 2D Worms Armageddon pixel art).
>
> **Target Implementer**: This specification is written for an implementer working directly on the **WormBench Sol Weapon Studio** repository without external access to the WormBench engine source, decompilation dumps, or local game installations. Every binary format, component signature, theme token, and behavioral contract needed is specified in full below.

---

## 1. Executive Overview & Non-Negotiable Rules

### 1.1 Vision
Replace the current 4-tab layout (`Weapon Record`, `Hold & Sprites`, `Lua Libraries`, `Bundle & Export`) with **one full-viewport Viewport Workbench** (`h-screen w-screen overflow-hidden` on desktop `lg+`, clean responsive split below `lg`):
- **No top-level workspace tabs. Everything happens on one screen.**
- **One completely unified 50 Hz battlefield viewport** at the center: projectiles, beams (including Pre-Buffer Beams), Fire Sequential barrages, melee swings, airstrikes, hitscan firearms, mines/dynamite, flame streams, Armageddon meteors, teleports, hold art, muzzle flashes, flight particle trails, ribbon trails, emitters, explosion bursts/blasts, and terrain stamps all render live together in world space.
- **No concept switcher** (do NOT build "Armory" or "Modular Split Dock" modes, and do NOT keep a "Redesign Preview" tab). Build **Viewport Workbench** as the single, cohesive application shell.
- **Visual-showcase simulation only (no proprietary WA physics)**: Do NOT attempt to reverse-engineer or emulate Worms Armageddon's private bounce physics or exact projectile flight speeds. Projectiles in the Unified Stage use clean, deterministic, illustrative visual arcs strictly to let authors inspect **Hold Art, Muzzle Flash, Flight Sprite, Flight Particle Trail, Ribbon Trail, Emitter, Explosion Burst/Blast, Cluster/Fire visual spread, and Terrain Stamps**.

### 1.2 Hard Styling, Copy, and Safety Constraints
1. **Zero em dashes (`U+2014`)** anywhere in UI copy, tooltips, Lua comments, docs, or code comments. Always use commas, colons, or parentheses instead.
2. **No legacy `"API 4"` + `".0"` UI wording** anywhere. Say `"WormBench format"` or `"WormBench bundle"`.
3. **No `emerald-*` or `green-*` Tailwind utility classes** anywhere in components (including replacing the existing `emerald-*` export success notice/button states in `App.tsx` and `Sidebar.tsx`). Use the semantic Sol palette: `forge-*` (celestial blue), `amber-*` (solar gold), `sky-*` (art/setup), and `rose-*` / `red-*` (destructive/blockers).
4. **Light Mode is the first-visit default** (`localStorage['wf_theme_v2']`, default `'light'`), with full **Sol Midnight Cosmos (Dark)** support aligned to `public/assets/wormbench-sol-icon.png`. Never hardcode dark-only `#090c12` / `#131722` slate surfaces across the workbench chrome.
5. **Pixel-art crispness**: All weapon icons, worm sprites, hold art, beams, stamps, and WA level textures MUST use `image-rendering: pixelated` in CSS and `ctx.imageSmoothingEnabled = false` on canvas contexts.
6. **Subpath-safe assets**: Resolve every `public/` asset through `assetUrl()` from `src/utils/assetUrl.ts` (`base: './'` for GitHub Pages and Tauri).
7. **Zero-safe numbers & batched updates**: Always use `??` (never `||`) for record numbers/booleans so `0` and `false` survive. Never call `onChange` twice in one handler on stale `project`; batch patches into one `onChange({...})` call.
8. **Strict export isolation**: Stage backdrop themes (`Sol Cosmos`, `Lowpoly`, loaded `level.dir` / `.png` maps) and optional preview-only local WA weapon icons live strictly in preview UI state. They MUST NEVER be copied into `packExporter.ts`, `modExporter.ts`, or exported `.zip` bundles.

---

## 2. Audit of the Outdated `reqs/redesign` Prototype

The prototype under `reqs/redesign/` is pinned on a snapshot ~1 week behind the current repository and has structural flaws that MUST be resolved rather than copied:

| Prototype Issue | Required Fix in Final Redesign |
|---|---|
| **Concept switcher (`workbench` / `armory` / `studio`)** | Remove completely. Ship only the polished **Viewport Workbench** as the main app (`App.tsx`). |
| **Hardcoded generic dark slate + orange (`#090c12`, `#131722`, `#f97316`)** | Replace with **Sol Daylight (light)** and **Sol Midnight Cosmos (dark)** semantic tokens matching `wormbench-sol-icon.png`. |
| **Stale branding (`wormforge-logo.png`, `WormForge/Mods/`)** | Use `public/assets/wormbench-sol-icon.png`, `public/assets/wormbench-sol-mark.png`, and `WormBench/Mods/<folder>/`. |
| **Left rail vs Right sidebar mismatch** | Left rail (dark compact icon strip) and right sidebar (flat form) had mismatched surfaces, headers, and collapse affordances. Unify both under shared `WorkbenchChrome` tokens, matching 36 px headers, matching collapse toggles, and balanced spacing. |
| **Missing preview icons everywhere** | Add `WeaponIconThumb` and `BundleIconThumb` across the Top Header, Right Bundle Weapon List, Loadout card, Donor picker, and Multi-weapon switcher. |
| **Duplicate incomplete `InspectorContent.tsx` (~70% features missing)** | **Discard `InspectorContent.tsx` entirely.** Host the real existing editor components (`WeaponSettings`, `RecordEditor`, `MeleeCard`, `AirstrikeCard`, `BeamCard`, `BeamPreBufferCard`, `EffectsCards`, `EmitterCard`, `FireSequenceCard`, `TerrainStampCard`, `FlightTrailModal`, `MuzzleFlashModal`, `LuaPreviewModal`, etc.) inside Workbench windows so zero fields are ever lost. |
| **Missing week-recent features** | Restore `BeamPreBufferCard.tsx`, `FlightTrailModal.tsx`, `MuzzleFlashModal.tsx`, `PoisonDoseField.tsx`, `flame` (`flame_thrower`), `armageddon` (subtype 24), `wf.sdk` effects (`custom_explosion`, `px.electric` / `taze_mine`), and `checkLua` blocking findings. |
| **Incomplete `UnifiedStageCanvas.tsx`** | Expand from basic projectile + old beam into a modular `src/stage/` 50 Hz engine covering all 9 `fireType` modes, Pre-Buffer Beams, Melee swings + scan box, Airstrikes, Flight Particle Trails, Muzzle Flashes, full Ribbon/Burst/Emitter/Stamp visuals, and hot-swappable WA level backdrops. |
| **Generic grey rectangle backdrop** | Replace with the **Sol Cosmos** original backdrop (matching the Sol icon) plus hot-swappable **WA Level / Map** theme support (`DIR\x1A`, `IMG\x1A`, `waLV` PNG). |

---

## 3. Visual Identity: WormBench Sol (Light & Midnight Cosmos)

### 3.1 Brand Artwork & Palette
Inspect `public/assets/wormbench-sol-icon.png` and `public/assets/wormbench-sol-mark.png`:
- **Icon motifs**: Deep midnight cosmos navy (`#071222` to `#0d1e36`), luminous solar gold crescent sun with orange-gold rays (`#fde047`, `#fbbf24`, `#ca8a04`), pixel bee accent, deep black lunar core with cyan/white/violet pixel stars, and a small purple pixel tulip.
- **Typography**: Already configured in `src/index.css`: `Plus Jakarta Sans` (body), `Chakra Petch` (`.font-heading`), `IBM Plex Mono` (`.font-mono`, `tabular-nums` for frame counters, angles, and damage readouts).

### 3.2 Semantic CSS Tokens (`src/index.css`)
Extend `src/index.css` with Workbench chrome variables so every floating window, rail, HUD glass pill, and input adapts cleanly to Light and Dark mode:

| Token | Light Mode (`html`) | Dark Mode (`html.dark`, Sol Midnight Cosmos) | Usage |
|---|---|---|---|
| `--color-forge-500/600` | `#0ea5e9` / `#0277bd` | `#0284c7` / `#0ea5e9` | Primary selection, active focus rings, export button |
| `--color-slider` | `#ca8a04` (Solar Gold) | `#56c4f9` (Starlight Cyan) | Range inputs (`input[type='range']`) |
| `--wb-bg` | `#f5f5f4` (`stone-100`) | `#071222` (Deep Cosmos) | App outer canvas |
| `--wb-chrome` | `rgba(255, 255, 255, 0.96)` | `rgba(13, 30, 54, 0.96)` | Top bar, left rail, right sidebar, bottom bar |
| `--wb-panel` | `rgba(255, 255, 255, 0.94)` | `rgba(13, 30, 54, 0.92)` | Floating / docked inspector windows (with `backdrop-blur-md`) |
| `--wb-panel-header` | `#fafaf9` | `rgba(22, 45, 77, 0.72)` | Draggable window titlebars & sidebar section headers |
| `--wb-well` | `#f5f5f4` | `rgba(7, 18, 34, 0.88)` | Inputs, segmented controls, inner wells |
| `--wb-border` | `rgba(214, 211, 209, 0.9)` | `rgba(54, 88, 135, 0.48)` | 1 px dividers across all rails and windows |
| `--wb-hud` | `rgba(255, 255, 255, 0.88)` | `rgba(7, 18, 34, 0.84)` | In-viewport floating playback/status glass pills |
| `--wb-solar` | `#d97706` / `#fef3c7` | `#fbbf24` / `rgba(251, 191, 36, 0.16)` | Fire button, active recording dots, highlight chips |

### 3.3 Preview Icons System (`WeaponIconThumb` & `BundleIconThumb`)
Create two small, reusable pixel-crisp components under `src/components/workbench/`:
1. **`WeaponIconThumb`**:
   - Props: `{ project: WeaponProject; size?: 'sm' | 'md' | 'lg'; waIconUrl?: string }`.
   - Resolution order:
     1. `project.customIconPreview` (user-uploaded or `.pxl`-picked icon).
     2. Optional preview-only WA icon from the user's loaded local WA icon folder / `Gfx.dir` (keyed by `STOCK_BY_ID[project.slot]?.icon` or `project.panel_icon`, e.g. `grenade` -> `grenade.1.png`, chroma-keyed transparent in memory).
     3. Clean Worms-style pixel badge showing the archetype color accent (`forge`, `amber`, `sky`, `rose`) + short uppercase slot tag (e.g., `GRN`, `BAZ`, `BEM`, `MEL`, `AIR`).
   - Rendered everywhere: Top Header active weapon pill, Right Bundle weapon list rows, Weapon Loadout window, and Stock Donor selector.
2. **`BundleIconThumb`**:
   - Props: `{ pack: PackProject; onUploadIcon: (file: File) => void; onClearIcon: () => void; ... }`.
   - Mirrors `PackSettingsCard`'s fallback rule: `pack.iconPreview ?? firstWeaponWithCustomIcon?.customIconPreview` -> initials badge.

---

## 4. Workbench Shell, Symmetrical Sidebars & Window System

### 4.1 Desktop Viewport Layout (`lg` and above)

```text
+---------------------------------------------------------------------------------------------------+
| TOP BAR (44px, --wb-chrome, border-b --wb-border)                                                 |
| [Sol Icon] WormBench Sol | [32px WeaponIconThumb] Name · kind · slot | [Ctrl+K Find knob/panel..] |
| [Stage | Worm | Targets | Sky | 1:1] [Zoom - 100% +] [Grid][Guides][Wall] [FIRE!] [Theme] [L][R]  |
+-------+---------------------------------------------------------------------------+---------------+
| LEFT  | CENTER UNIFIED 50 Hz VIEWPORT (flex-1, relative, overflow-hidden)         | RIGHT BUNDLE  |
| TOOL  |                                                                           | SIDEBAR       |
| RAIL  |  [Floating Draggable / Roll-up / Pin-to-Dock Windows]                     | (276px, same  |
| (60px |  (scoped cleanly inside viewport; Cascade / Hide All / Pin to Side)       | --wb-chrome & |
|  or   |                                                                           |  36px header) |
| 180px)|  Top-Right Readout Pill (--wb-hud):                                       |               |
|       |   Phase · Aim +14 deg · Theme: Sol Cosmos · [Lua: 0 err / N warn]         | [Bundle Card] |
| Weapon|                                                                           |  Icon, Name,  |
| -Load |                                                                           |  ID, Author,  |
| -Hold |                    [ UNIFIED 50 Hz WORLD STAGE ]                          |  Ver, Profile |
|       |                     (1280 x 640 virtual world)                            |  Replaces     |
| Record|                                                                           |               |
| (dyn) |                                                                           | [Weapons (N)] |
| -Phys |                                                                           |  Visual rows  |
| -Act  |                                                                           |  w/ 28px icon,|
| -Payl |                                                                           |  kind, +Add / |
| -Sprt |                                                                           |  Import / Dup |
|       |                                                                           |  Up / Dn / Rm |
| FX    |                                                                           |               |
| -Seq  |  Bottom In-Viewport Simulation Bar (--wb-hud, always visible):            | [Snapshot]    |
| -FX   |   [Play/Pause] [Step +1f] [Loop/1x] [Replay] [Scrubber F 000/132]         |  Clickable    |
| -Audio|   [Pose: Auto|Aim|Buf|Fire] [Aim -60..+72] [Face L/R] [Level Theme...]   |  telemetry    |
|       |                                                                           |  rows -> open |
| Code  |                                                                           |  window + cam |
+-------+---------------------------------------------------------------------------+---------------+
| BOTTOM I/O & STATUS BAR (38px, --wb-chrome, border-t --wb-border)                                 |
| [Export Mod (.zip)] [Read .wep] [Read .pxl (n)] [Read Mods] | WormBench/Mods/<id>/ | [Credits (i)]|
+---------------------------------------------------------------------------------------------------+
```

### 4.2 Symmetrical Left & Right Sidebars (`WorkbenchChrome`)
- Both sidebars share the exact same `--wb-chrome` background, `--wb-border` 1 px border, and a matching **36 px top sub-header** (`Tools` + expand-labels toggle on the left; `Bundle` + collapse button on the right, both controllable from the Top Bar `[L]` / `[R]` buttons).
- **Left Tool Rail (`WorkbenchLeftRail.tsx`)**:
  - Supports **Compact Icon Rail (60 px)** and **Expanded Rail (180 px)** with one toggle button.
  - Dynamically adapts its **Record** group directly from `visibleRecordTabs(...)` in `src/data/recordTabs.tsx`:
    - **Weapon Group**:
      - `loadout`: **Loadout** (Identity, Fire Type, Donor, Options)
      - `hold`: **Hold & Art** (Hold Grip, Buffer/Fire Poses, Worm Sprites, Flight Builder, Swing Clip, Muzzle Flash, Flight Trail)
    - **Record Group** (dynamic based on `project.fireType`, `teleport`, `body.fuse`, `fireSequenceMissileActive(project)`, `specialSubtype`):
      - Projectile / Dynamite / Sequenced Firearm / Airstrike Bombs: `missile` (Physics), `action` (Action), `burst` (Payload), `sprite` (Flight & Native Sprites)
      - Beam (`fireType === 'beam'`): `beam` (Beam & Cone), `beam_prebuffer` (Pre-Buffer), `beam_explosion` (Impact FX)
      - Melee (`fireType === 'melee'`): `melee` (Melee Strike)
      - Airstrike (`fireType === 'cursor' && !teleport`): `airstrike` (Flyover & Plane) + bomb record tools below
      - Firearm (`hitscan` without sequence missile): `gun` (Firearm Specs)
      - Spray (`spray`): `flame` (Flame Thrower)
      - Special (`special`): `armageddon` (when `specialSubtype === ARMAGEDDON_SUBTYPE` (24)) + `gun_mine` (Special Tool)
      - Mine (`drop && !fuse`), Arrow (`arrow`), Teleport (`cursor && teleport`): `gun_mine` (Setup)
    - **FX & Sequences Group**:
      - `fire_sequence`: **Sequence** (shown whenever `supportsFireSequence(project)` is true; amber active dot when enabled)
      - `effects`: **FX Libraries** (Ribbon Trail, Explosion Burst/Blast, Emitter, Terrain Stamp; shows active count badge)
      - `audio`: **Custom Audio** (shown when launch/explosion/interval sound is supported; active dot when WAVs loaded)
    - **Output Group**:
      - `code`: **Lua & Export** (`LuaPreviewModal` inline, `callbacks`, `CarriedLuaPanel`, `BundleDependencies`; displays red/amber badge from `checkLua(project)` when errors or warnings exist)

### 4.3 Right Bundle Sidebar (`WorkbenchRightSidebar.tsx`)
Replaces both `PackSettingsCard.tsx` and `PackRail.tsx` in one unified, uncluttered column:
1. **Bundle Identity Card**:
   - `BundleIconThumb` (Upload PNG, Pick from `.pxl`, Clear).
   - Output folder preview (`WormBench/Mods/<sanitizeModFolder(pack.id)}/`).
   - When `pack.weapons.length === 1`: displays clear note that Bundle ID, Name, Author, and Version stay synced to the sole weapon (`syncPackToSoleWeapon`), while still exposing **Profile Name**, **Replaces Bundles**, and **Profile Description**.
   - When `pack.weapons.length > 1`: exposes editable **Bundle ID** (calling `renamespaceWeapons`), **Bundle Name**, **Author**, **Version**, **Profile Name**, **Replaces Bundles**, and **Profile Description**.
2. **Bundle Weapons List**:
   - Toolbar: `+ Blank`, `Import Mod`, `Duplicate`, `Up`, `Down`, `Remove` (disabled when `weapons.length <= 1`).
   - Scrollable visual weapon list (or compact filterable list when > 8 weapons): each row shows `28x28` `WeaponIconThumb`, index `#1`, weapon name, `weaponKindLabel(w)`, and active celestial highlight.
3. **Active Weapon Telemetry**:
   - Compact clickable key/value rows (`Kind / Donor`, `Damage / Radius`, `Action / Payload`, `Fire Sequence`, `FX Active`, `Terrain Stamp`, `Lua Check`). Clicking any row opens/focuses that window AND smoothly moves the viewport camera preset to the relevant zone (`Worm`, `Targets`, `Sky`, `Stage`).

### 4.4 Floating Window Manager + Pin-to-Dock (`WorkbenchWindowManager.tsx`)
- **Default**: Draggable, roll-up/collapsible floating windows clamped inside the center viewport, with z-index focus on click, `Cascade`, and `Hide All` controls.
- **Window Width Tiers**:
  - `compact` (`340px`–`380px`): Loadout, Physics, Action, Payload, Sequence, Audio, etc.
  - `wide` (`520px`–`620px`): Hold & Art, Melee Strike table, Airstrike, Beam, FX Libraries, Lua & Export (`LuaPreviewModal` + `CarriedLuaPanel`).
  - Users can drag a right-edge resize handle or click **Pin to Side Dock** on any window header to dock it cleanly alongside the right edge of the viewport without covering the firing range.
- **Quick-Find (`Ctrl+K` / Top Bar Search)**:
  - Indexes all Workbench panels AND parameter keywords (e.g. `poison`, `taze`, `pre-buffer`, `torch`, `drill`, `clamp`, `699`, `stamp`, `muzzle`, `roam`, `replaces`, `options`, `carried`).
  - Pressing `Enter` opens/focuses the matching window and auto-selects the matching sub-tab inside it.
- **Keyboard Shortcuts** (ignored when focus is inside `INPUT`, `TEXTAREA`, `SELECT`, or `contentEditable`):
  - `Ctrl+K` / `Cmd+K`: Focus Quick-Find search
  - `Space`: Fire / Replay shot
  - `P`: Play / Pause 50 Hz simulation
  - `1`–`6`: Toggle primary rail tools (`Loadout`, `Hold & Art`, primary `Record`, `Sequence`, `FX Libraries`, `Lua & Export`)
  - `Escape`: Close Quick-Find or collapse/close the topmost modal/window

### 4.5 Responsive Narrow / Mobile Layout (`< 1024px`)
- Stacks cleanly into: Top compact bar (Sol icon, weapon name + icon, quick import/export/theme buttons) -> Unified Stage pinned at `42vh` with compact HUD -> Bottom tabbed inspector drawer switching between Left Rail tools and the Right Bundle manager.

---

## 5. Complete Feature Parity Matrix (Zero-Duplication Component Hosting)

**Rule**: Do NOT re-implement weapon forms in a new `InspectorContent.tsx`. Every existing component in `src/components/` already encodes subtle `recordField` donor baselines, `NumberInput` draft buffering, `TooltipLabel` hints, `StockSpriteInput` auto-resolution, `SheetFrameWarning` strip height checks, and `PxlPickerModal` triggers. Add optional `compact?: boolean` and `hidePreview?: boolean` props (or a lightweight `WorkbenchContext`) to mount the **real** components directly inside Workbench windows.

| Workbench Window ID | Real Components Mounted | Adaptation Notes (`hidePreview` / `compact`) |
|---|---|---|
| `loadout` | `WeaponSettings.tsx` + `WeaponOptionsPanel.tsx` | Compact spacing; show `WeaponIconThumb` in header; preserve all 9 `FireType` modes, all 70 donors from `stockDonors.json`, `.wep` baseline toggle, `slot`, `defaults`, handling, and `[[components.options]]`. |
| `hold` | `HoldInspectorPanel.tsx` (extracted from `HoldPreview.tsx`'s right controls) + `WormSpritesPanel.tsx` + `FlightRoleEditor.tsx` + `FlightTrailModal.tsx` + `MuzzleFlashModal.tsx` | Sub-tabs inside window: **Hold Grip** (Aim/Buffer/Firing strips, radius/rot/scale/offsets, `drawHand`, `extraHand`, `aimClamp`), **Worm Sprites** (`WormSpritesPanel`), **Flight Art** (`FlightRoleEditor` for `main`, `bit`, `homing`, `homing_bit`, `roam`, `dig` + `roamSheets` grounded/699), **Swing Clip** (`aimClip` keyframes). Remove duplicate `HoldPreview` mini-canvas; Muzzle Flash & Flight Trail modals remain openable from Hold & Flight Art and preview live on the Unified Stage. |
| `missile`, `action`, `burst`, `sprite`, `gun`, `flame`, `armageddon`, `gun_mine`, `callbacks` | `RecordEditor.tsx` (render individual section by `activeSubTab` without outer page shell) | Preserves every field: `body`, `collisionMasks`, `bounce`, `homing`, `roamConfig`, `digConfig`, `clustlet` (`burst_bit*`), `fireConfig`, `PoisonDoseField`, `StockSpriteInput`, `SheetFrameWarning`, `recordOverrides`, `flame_thrower`, `armageddon.meteor` (subtype 24), and `enableCustomLua` / `customLuaSnippet`. |
| `beam` | `BeamCard.tsx` (`hidePreview = true`) | Add "Focus Beam" button; live beam + kinks + cone + `cutShape` renders in Unified Stage. |
| `beam_prebuffer` | `BeamPreBufferCard.tsx` (`hidePreview = true`) | Add "Focus Muzzle" button; live pre-buffer rails, orb, motes, and flicker render in Unified Stage. |
| `beam_explosion` | `ExplosionEffectCard` from `EffectsCards.tsx` (`hidePreview = true`) | Uses existing beam impact explosion mode (`burst` vs `custom_explosion` `blast`) + `PoisonDoseField` + `electricTazeMines`. |
| `melee` | `MeleeCard.tsx` | Unchanged controls; live swing clip + red `meleeScan` box + multi-strike hits + knockback/lift + poison + `taze_mine` render on Unified Stage. |
| `airstrike` | `AirstrikeCard.tsx` (`hidePreview = true`, keeping `AirstrikePreview.tsx` untouched as reference) | Add "Frame Sky + Targets" button; live aircraft flyover, articulated wings/props, 7 drop patterns, and bombs render on Unified Stage. |
| `fire_sequence` | `FireSequenceCard.tsx` | Live barrage cadence, initial wind-up buffer, custom intervals, pellets, and spread render on Unified Stage across projectiles, hitscan, and beams. |
| `effects` | Sub-tabs: **Ribbon Trail** (`RibbonTrailCard`), **Explosion Burst** (`ExplosionEffectCard`), **Emitter** (`EmitterCard`), **Terrain Stamp** (`TerrainStampCard`), all with `hidePreview = true` | Remove duplicate mini-canvases inside cards; all 4 libraries compose simultaneously on the Unified Stage in exact engine depth order. |
| `audio` | `CustomSoundsCard` from `EffectsCards.tsx` | Launch, explosion, and flight-interval WAV uploads + priorities + audio play test. |
| `code` | `LuaPreviewModal.tsx` (`inline`), `CarriedLuaPanel.tsx`, `BundleDependencies.tsx`, `RecordEditor` (`callbacks`) | Default wide/dockable window showing live Lua, `mod.toml`, `profiles/<Name>.toml`, `checkLua` diagnostics (`LuaFindings`), carried hooks/registrations, and extra dependencies. |
| **Modals & Global Helpers** | `WepImportModal.tsx`, `ModBrowserModal.tsx`, `PxlLibraryModal.tsx`, `PxlPickerModal.tsx`, `TooltipTap.tsx` | Triggered from Bottom Bar / `PxlLibraryContext`; keep `importWarnings` dismissible alert banner and `exportNotice` toast (updated from `emerald-*` to `forge-*`/`amber-*`). |

### 5.1 Protected Backend & Domain Modules (Do NOT Modify)
Keep these files completely intact:
- `src/types/weapon.ts` and `src/types/pxl.ts`
- `src/utils/luaGenerator.ts`, `src/utils/luaCheck.ts`, `src/utils/luaText.ts`, `src/utils/api4Migration.ts`
- `src/utils/wepParser.ts`, `src/utils/donorRebase.ts`, `src/utils/recordField.ts`, `src/utils/weaponId.ts`
- `src/utils/pack.ts`, `src/utils/packExporter.ts`, `src/utils/modExporter.ts`, `src/utils/sheetDedupe.ts`
- `src/utils/modLib/*` and `src/utils/pxl/*`
- `src/data/stockDonors.json`, `src/data/stockDonors.ts`, `src/data/stockWeapons.ts`, `src/data/recordSchema.ts`
- Preserve `updateProject` in `App.tsx` (merging patch -> `rebaseToDonor` on `based_on` change -> `withWeapon` -> `syncPackToSoleWeapon` / `foldWeaponIntoBundle` + `retargetWeaponArt`) and `Credits & Legal Disclaimer` copy verbatim from `App.tsx`.

---

## 6. Completely Unified 50 Hz World Stage (`src/stage/`)

### 6.1 Modular Directory Structure
Do not put 1,500+ lines into a single canvas component. Split simulation, rendering, and React camera/pointer handling cleanly:

```text
src/stage/
├─ types.ts                 # StageTheme, CameraPreset, CameraState, PosePreviewMode, SimSnapshot, StageHandle
├─ stageSim.ts              # 50 Hz lockstep simulation orchestrator dispatching by fireType & fireSequence
├─ sim/
│  ├─ projectileSim.ts      # Illustrative visual arc, wind/gravity feel, homing steer, roam hop, dig path, cluster/fire burst fan
│  ├─ beamSim.ts            # Buffer/pre_buffer, instant/advancing/sustained beam, live aim, kink seeds, branches, cut shapes
│  ├─ meleeSim.ts           # aimClip keyframe evaluation, meleeScan box hit test, multi-strike ticks, target knockback/lift
│  ├─ airstrikeSim.ts       # Wraps src/utils/airstrikeSim.ts in world coordinates + spawns full bomb visual trajectories
│  ├─ specialSim.ts         # Firearm hitscan tracers, Mine proximity / Dynamite fuse, Flame stream, Armageddon meteors, Teleport
│  └─ fxSim.ts              # Unified pools: RibbonTrail, FlightTrail particles, MuzzleFlash, Explosion Burst/Blast, Emitter (muzzle+round)
├─ render/
│  ├─ backdropRenderer.ts   # Draws active StageTheme (Sol Cosmos default or WA level/map) + destructible crater mask + water
│  ├─ actorRenderer.ts      # Shooter worm (drawHoldOverlay + aimClip + wormSprites + extraHand) & target worms (idle/hurt/poison/taze)
│  ├─ beamRenderer.ts       # Exact BeamPreview.tsx visuals (pre_buffer rails/orb/motes, 3x kinks, end_sprite caps, drill/torch/circle cuts)
│  ├─ fxRenderer.ts         # Exact RibbonTrailPreview, ExplosionPreview, EmitterPreview, muzzlePreview, FlightTrail visuals
│  ├─ airstrikeRenderer.ts  # Aircraft body, articulated wings/tail/props, drop markers, strafe rays, crash FX
│  └─ overlayRenderer.ts    # Pixel calibration grid, aim/cone/melee-box/stamp-clearance guides, blast rings, damage/poison popups
└─ UnifiedStageCanvas.tsx   # Canvas host: 50 Hz tick loop, 60 fps camera lerp, pointer aim/pan/wheel zoom, cursor click, theme drop
```

### 6.2 Unified World Layout & Camera System
- **Virtual World (`1280 x 640`)**:
  - **Sky Corridor (`y: 40..170`)**: Open air space above terrain for Airstrike flyovers and Armageddon meteors.
  - **Shooter Terrace (`x: 240, y: 410`)**: Left island ground terrace with optional **Facing Left (`-1`) / Right (`+1`)** toggle in the Stage HUD.
  - **Target #1 (Melee / Close Ground, `x: 295, y: 410`)**: Positioned inside typical melee scan reach from the shooter (`~55 px` ahead) so Melee swings visibly connect and launch the target worm!
  - **Target #2 (Elevated Bridge / Ledge, `x: 610, y: 332`)**: Sitting atop a bridge/ledge (`x: 540..680, y: 352`) rendered with `bridge-l/mid/r` tiles when a WA theme is loaded. Tests elevated shots, homing, beam angle, and airstrikes.
  - **Target #3 (Far Ground, `x: 820, y: 410`)**: Tests long-range arcs, cluster spreads, and sustained beams.
  - **Toggleable Destructible Test Wall (`x: 960, y: 180..430`)**: Tests beam terrain stop (`stopOnTerrain`), `drill`/`torch`/`circle` beam cutting, dig burrowing, and `terrainStamp` embedding.
  - **Water Line (`y: 575..640`)**: Bottom water strip tinted from theme `waterColor`.
- **Camera Presets & Controls**:
  - `Stage` (full battlefield overview), `Worm` (tight `2.6x` close-up on shooter grip, aim/buffer/firing strips, muzzle flash, melee scan box), `Targets` (focused on target worms, blast rings, craters, terrain stamps), `Sky` (zoomed out / shifted upward to frame Airstrike flyovers + target zone, auto-suggested when selecting Airstrike), `1:1` (true 1:1 game pixel scale).
  - Smooth 60 fps lerp between camera targets; scroll wheel zooms around cursor/center; middle-drag, right-drag, or `Shift + Left-Drag` pans; **Left-Drag** aims (or moves Airstrike/Teleport cursor target when `fireType === 'cursor'`).

### 6.3 Physics Boundary & Exact Visual Fidelity Rules
1. **No Private WA Physics**: Projectile arcs in `projectileSim.ts` must NOT attempt to replicate WA's internal fixed-point velocity scaling or bounce collision solver. Use clean, smooth illustrative trajectories parameterized gently by `speed_pct`, `gravity_pct`, `wind_pct`, `action` (`none`, `bounce`, `homing`, `roam`, `dig`), and `burst` (`nothing`, `clusters`, `fire`) so the author clearly sees the weapon's visual loop: **launch pose -> muzzle FX -> flight sprite + trail + emitter -> detonation/clusters/stamp**.
2. **Exact SDK Visual Math IS Kept**: Where the editor models its own Lua SDKs (`wfws.sdk` and `wf.sdk`), keep the existing exact preview math from the current repo:
   - **Hold & Swing**: `drawHoldLayer.ts` (`drawHoldOverlay`), `aimClip.ts` (`evalClip`), `wormSprites` pose previews, `handType`, `extraHand`, `aimClamp` arc indicator.
   - **Beams & Pre-Buffer**: Port the visual algorithms from `src/components/BeamPreview.tsx` (`beamKinks`, 3x kink amplitude, `end_sprite` inward caps, `pre_buffer` `grow`/`full`/twin-rail `converge` + orb + motes + flicker, `cutShape` `'circle' | 'drill' | 'torch'` crater masks, `retract`/`fade`, `rainbow`/tint, `BEAM_ART_STYLE_URLS` from `src/data/beamAssets.ts`).
   - **Melee**: `meleeStrikes` hit timing, `meleeScan` red bounding box (`follow_swing` aware), `aimClip` swing animation, target worm launch + `lift` arc, `PoisonDoseField` poison badge, and `taze_mine` electric spark arc.
   - **Airstrike**: Reuse `src/utils/airstrikeSim.ts` (`simulateAirstrike` / `SIM_WORLD_W = 1280`) directly in the Unified Stage sky corridor; render articulated aircraft parts (`AirstrikePreview.tsx` stays in repo untouched as reference), drop markers, strafe tracers, crash FX, and spawn full bomb visuals (with the weapon's `missileSprite`, `ribbonTrail`, `flightTrail`, `explosionEffect`, `terrainStamp`).
   - **Fire Sequential**: Use `computeBeamSequenceSchedule` and `fireSequence` config across projectiles, hitscan, and beams (`firstDelayMs` buffer glow + `buffer` pose, `intervalMs` / `customIntervalsMs` cadence, `burstSize` pellets, `spreadDeg` fan, `firing` pose per shot).
   - **Muzzle Flash**: Reuse `src/utils/muzzlePreview.ts` (`computeMuzzlePoint`, `MUZZLE_FX_SHEETS`, `MUZZLE_SPARK_URLS`).
   - **Flight Particle Trail**: Port the particle pool from `src/components/FlightTrailModal.tsx` (`power`, `speed`, `lifeFrames`, `scaleStart/End`, `alphaStart/End`, `gravity`, `drag`, `spreadDeg`, `jitterPx`, `inheritVel`, `color/colorEnd/rainbow`, `blend`, `bubblesPerSecond`).
   - **Ribbon Trail**: Port `RibbonTrailPreview.tsx` (`max`, `every`, `vanish`, `coreWidth`, `glowWidth`, `noise` 257-entry table, `rainbow`, `color`).
   - **Explosion Burst / Blast**: Port `ExplosionPreview.tsx` (`mode: 'burst' | 'blast'`, ring + squashed lens `beam.png`/`beam_glow.png`, star flare, shockwave, smoke `cloud.png`, embers/sparks, `segCount`, `burstFade`).
   - **Emitter**: Port `EmitterPreview.tsx` (muzzle anchor vs round anchor + `carry` handoff, `bolts` growth + `dome * t * (1 - t)`, `ring` 3-pass ellipse, `spark` 10-frame 60x60 quad, `glow` blob, `trail`).
   - **Terrain Stamp**: Render `terrainStamp` at impact (`stampAngleForFrame` in degrees, `onImpact` vs `fixedAngle`, `wormClearance` red clearance box when blocked, `soften` blend, `pierce` flash vs blast).
   - **Depth Order**: Render strictly in engine order: `Sky & Backdrop` -> `Terrain + Craters + Terrain Stamps` -> `BEHIND FX` -> `Target Worms` -> `Shooter Worm + Hold` -> `Projectiles / Beams / Aircraft` -> `EFFECTS` -> `FRONT` -> `HUD Guides & Damage/Poison Tags`.

---

## 7. Hot-Swappable WA Level Backdrop & Clean-Room Asset Engine (`src/utils/waAssets/`)

### 7.1 `StageTheme` Contract & Built-In Themes
Define `StageTheme` in `src/stage/types.ts`:

```ts
export interface StageTheme {
  id: string;
  name: string;
  source: 'builtin' | 'community' | 'user-wa-dir' | 'user-map-png';
  attribution?: string;
  skyCanvas?: HTMLCanvasElement;       // Stretched sky gradient (e.g. gradient.img)
  isNight?: boolean;                   // Enables Sol Cosmos starfield & solar eclipse horizon
  terrainTile?: HTMLCanvasElement;     // Tiled foreground land texture (text.img)
  soilTile?: HTMLCanvasElement;        // Tiled crater / deep interior texture (soil.img)
  grassStrip?: HTMLCanvasElement;      // Tiled top-crust grass/rim strip (grass.img)
  bridgeLeft?: HTMLCanvasElement;      // bridge-l.img for elevated ledge left cap
  bridgeMid?: HTMLCanvasElement;       // bridge.img for elevated ledge span
  bridgeRight?: HTMLCanvasElement;     // bridge-r.img for elevated ledge right cap
  props?: { name: string; canvas: HTMLCanvasElement }[]; // Background scenic props
  mapCanvas?: HTMLCanvasElement;       // Optional full-stage waLV PNG image map backdrop
  waterColor: string;                  // Water body fill color (from fill.img or theme)
  gridColor: string;                   // Calibration grid stroke rgba
}
```

Ship **two original built-in themes** + **one reserved community slot**:
1. **`Sol Cosmos` (Default Built-in, 100% Original)**: Matches `public/assets/wormbench-sol-icon.png`:
   - Deep midnight cosmos vertical sky (`#071222` -> `#0d1e36` -> `#152c4e`), deterministic pixel starfield (`4px` / `2px` pixel crosses in white, cyan `#7dd3fc`, and cosmic violet `#a855f7`), subtle eclipsed golden crescent sun (`#fde047` / `#ca8a04`) low on the horizon, faceted low-poly dark indigo rock terrain with a crisp starlit cyan-slate top crust, stylized low-poly bridge platform, and shimmering dark cosmos water.
2. **`Sol Daylight` (Built-in Light Stage)**:
   - Clean crisp sky blue (`#dbeafe` -> `#f0f9ff`) with soft clouds, warm sunlit low-poly stone terrain, and olive-teal grass rim so dark/black weapon sprites read effortlessly in Light Mode.
3. **Reserved `lowpoly` Community Slot (`public/assets/stage-themes/lowpoly/`)**:
   - Check on startup for an optional `theme.json` manifest (placed only if/when the author of the community `Lowpoly` theme grants permission). If absent, keep the slot hidden and allow the user to load their local `Lowpoly #7c5719` (or any WA theme) in 1 click via the Level Theme Picker.

### 7.2 Clean-Room WA Binary Format Specifications
Implement these parsers cleanly in TypeScript under `src/utils/waAssets/` from the public binary layouts below.

#### A. `src/utils/waAssets/readDir.ts` (`DIR\x1A` Archive Parser)
WA `.dir` archives (`level.dir`, `water.dir`, `Gfx.dir`) use a 1024-bucket hash directory:
- **Header**:
  - Bytes `0..3`: ASCII `"DIR\x1A"` (`0x44, 0x49, 0x52, 0x1A`). Reject if mismatch.
  - Bytes `4..7`: `uint32 LE` archive size.
  - Bytes `8..11`: `uint32 LE` directory offset `doff`.
- **Directory at `doff`**:
  - Skip 4 bytes (`doff + 0..3`, directory header word).
  - Read `1024` `uint32 LE` bucket offsets at `doff + 4 + h * 4` (`h = 0..1023`).
  - For each bucket where `o !== 0`, walk linked entries while `o !== 0`:
    - Entry base `e = doff + o`
    - `next = uint32LE(e + 0)` (offset relative to `doff`, `0` terminates chain)
    - `dataOffset = uint32LE(e + 4)` (absolute offset in file)
    - `size = uint32LE(e + 8)` (byte length)
    - `name`: null-terminated Latin-1/ASCII string starting at `e + 12`, lowercased.
    - Store `entries.set(name, bytes.subarray(dataOffset, dataOffset + size))`.
    - Set `o = next`.

#### B. `src/utils/waAssets/readImg.ts` (`IMG\x1A` Image Decoder)
WA `.img` files (`gradient.img`, `text.img`, `soil.img`, `grass.img`, `bridge*.img`, `fill.img`, props):
- **Header**:
  - Bytes `0..3`: ASCII `"IMG\x1A"` (`0x49, 0x4D, 0x47, 0x1A`). Reject if mismatch.
  - Bytes `4..7`: `uint32 LE` total size.
  - Start cursor `p = 8`. Read `flags = uint16LE(p); p += 2`.
  - **Optional embedded name**: If `(flags & 0x3FF6) !== 0` (meaning extra bits other than `0x8000` palette, `0x4000` compressed, `0x0008` / `0x0001` bpp bits are set, indicating ASCII text):
    - Rewind `p -= 2`, advance `p` past the null terminator (`0x00`), then read `flags = uint16LE(p); p += 2`.
  - **Palette (`flags & 0x8000`)**:
    - `palCount = uint16LE(p); p += 2`.
    - Read `palCount` RGB triplets (`3` bytes each: `R, G, B`) into palette slots `1..palCount` (index `0` is ALWAYS transparent `alpha = 0`!). Advance `p += palCount * 3`.
    - Note: pixel color map maps raw index `0 -> 0` and `i -> i` for `1..min(255, palCount)`.
  - **Dimensions & Stride**:
    - `width = uint16LE(p)`, `height = uint16LE(p + 2)`, `p += 4`.
    - `bpp = flags & 0xFF` (supports `1` or `8`).
    - `stride = ((Math.floor((width * bpp + 7) / 8)) + 3) & ~3` (4-byte aligned row stride).
    - Align `p` up to next 4-byte boundary: `while ((p & 3) !== 0) p += 1;`.
- **Pixel Decoding** into `px = new Uint8Array(stride * height)`:
  - **Compressed (`flags & 0x4000`)**:
    - Loop with source `s = p`, dest `d = 0`:
      - Read `a = src[s]`.
      - If `a < 0x80`: literal pixel `px[d++] = a; s += 1; continue;`.
      - Else (`a >= 0x80`): read `b = src[s + 1]`.
        - `off = ((a << 8) | b) & 0x7FF`
        - `n = (a >> 3) & 0xF`
        - If `n !== 0`: `back = off + 1`, `count = n + 2`, `step = 2`.
        - Else if `off === 0`: end of stream (`break`).
        - Else (`n === 0 && off !== 0`): `back = off`, `count = src[s + 2] + 18`, `step = 3`.
        - Copy `count` bytes: `for (k = 0; k < count; k++) { px[d] = px[d - back]; d++; }`, then `s += step`.
  - **Uncompressed (`(flags & 0x4000) === 0`)**:
    - `rowBytes = Math.floor((width * bpp + 7) / 8)`.
    - For `y = 0..height - 1`, copy `src[p + y * rowBytes .. p + (y + 1) * rowBytes]` into `px[y * stride ..]`.
- **Convert to RGBA `HTMLCanvasElement`**:
  - For `bpp === 8`: pixel index `0` -> `[0, 0, 0, 0]`; index `idx > 0` -> `[R[idx], G[idx], B[idx], 255]`.
  - For `bpp === 1`: bit `7 - (x & 7)` of byte `px[y * stride + (x >> 3)]`: `0` -> transparent, `1` -> white `[255, 255, 255, 255]` (or palette entry 1 if present).

#### C. `src/utils/waAssets/readLevelTheme.ts` (Theme Assembly)
Given `levelDirBytes` (and optional `waterDirBytes`) + `themeName`:
1. Parse `level.dir` via `readDir`.
2. Decode key textures if present:
   - `gradient.img` -> `skyCanvas`
   - `text.img` -> `terrainTile`
   - `soil.img` -> `soilTile`
   - `grass.img` -> `grassStrip`
   - `bridge-l.img`, `bridge.img`, `bridge-r.img` -> `bridgeLeft`, `bridgeMid`, `bridgeRight`
3. Parse `index.txt` (newline-separated prop base names, e.g. `mountain`, `arbol`, `roca`, `piedras`): decode up to 5 scenic props (`<name>.img`) to place softly behind the battlefield silhouette (ignoring `.spr` files unless needed).
4. If `water.dir` is provided, decode `fill.img` and sample its center pixel RGB as `waterColor` (fallback `'#1e3a5f'`).

#### D. `src/utils/waAssets/readMapPng.ts` (WA Image Map Loader)
For user-loaded WA PNG image maps (`waLV` / `w2lv`):
- Decode via `createImageBitmap` onto an offscreen canvas.
- Pixels where `R === 0 && G === 0 && B === 0` (black palette index 0 in WA maps) are converted to `alpha = 0` so the sky gradient shows behind the map silhouette!
- Render the resulting `mapCanvas` behind the worms/projectiles (scaled cleanly into the stage).

#### E. `src/utils/waAssets/chromaKey.ts` (Optional Local Sprite Pack Loader)
Users may optionally load PNGs from local extracted WA Sprite Packs (which have an opaque solid palette background color at pixel `(0, 0)`):
- Sample corner `(0, 0)` RGB; set `alpha = 0` for exact matching background pixels on an offscreen canvas, returning a crisp `data:` / `blob:` URL for preview-only `WeaponIconThumb` lookup.

### 7.3 Hot-Swap UX, Persistence & Tauri Integration
- **Level Theme Picker (`StageThemeModal.tsx` + quick switcher in Stage HUD)**:
  - Shows visual theme cards (`Sol Cosmos`, `Sol Daylight`, reserved `Lowpoly` if installed, plus user-loaded themes).
  - Accepts drag-and-drop or file/folder picker for:
    - A WA theme folder (containing `level.dir` + optional `water.dir`), OR
    - A standalone `level.dir` file, OR
    - A WA `.png` image map.
  - **IndexedDB Cache (`src/utils/waAssets/themeStore.ts`)**: Stores serialized PNG blobs of user-loaded themes under `wf_stage_themes_v1` + remembers `localStorage['wf_active_stage_theme']` so hot-swapped levels survive page reloads.
  - **Tauri Desktop Bonus (`isDesktopBuild()`)**: Uses `@tauri-apps/plugin-dialog` (`open({ directory: true })`) + `@tauri-apps/plugin-fs` to scan a user-selected `DATA/Level/` folder, listing every theme folder (`Lowpoly #7c5719`, `Space`, `Forest`, `Hell`, `Manhattan`, etc.) for instant 1-click hot-swapping without copying game assets.

---

## 8. Phased Implementation Plan & Verification Checklist

### Phase 1: Sol Design Tokens & Preview Icon Infrastructure
- Update `src/index.css` with `--wb-*` chrome/panel/well/hud tokens for Light Mode (default) and Midnight Cosmos Dark Mode.
- Replace all `emerald-*` classes in `src/App.tsx` and `src/components/Sidebar.tsx` (or new Workbench shell) with `forge-*` / `amber-*`.
- Build `src/components/workbench/WeaponIconThumb.tsx` and `src/components/workbench/BundleIconThumb.tsx`.

### Phase 2: Clean-Room WA Level Asset Engine
- Create `src/utils/waAssets/readDir.ts`, `readImg.ts`, `readMapPng.ts`, `readLevelTheme.ts`, `chromaKey.ts`, and `themeStore.ts`.
- Create `tools/check_wa_assets.ts` to test `DIR\x1A` and `IMG\x1A` (raw, RLE, 1bpp, 8bpp, named header) round-trips using synthetic binary fixtures.

### Phase 3: Modular Unified 50 Hz World Stage (`src/stage/`)
- Implement `src/stage/types.ts`, `backdropRenderer.ts` (including original **Sol Cosmos** & **Sol Daylight** procedural pixel worlds + WA theme rendering), `sim/*`, `render/*`, `stageSim.ts`, and `UnifiedStageCanvas.tsx`.
- Verify all 9 `fireType` archetypes, `beam` + `preBuffer` + `cutShape`, `fireSequence`, `melee`, `airstrike` (wrapping `src/utils/airstrikeSim.ts`), `flightTrail`, `muzzleFlash`, `ribbonTrail`, `explosionEffect`, `emitter`, and `terrainStamp` compose simultaneously at 50 Hz.

### Phase 4: Workbench Chrome, Symmetrical Sidebars & Window Manager
- Build `src/components/workbench/`:
  - `WorkbenchTopBar.tsx`
  - `WorkbenchLeftRail.tsx`
  - `WorkbenchRightSidebar.tsx`
  - `WorkbenchBottomBar.tsx`
  - `WorkbenchStageHud.tsx`
  - `WorkbenchWindowManager.tsx` (draggable, roll-up, resize, `Pin to Dock`, `Cascade`, `Hide All`, `Ctrl+K` Quick-Find)
  - `StageThemeModal.tsx`

### Phase 5: Real Component Adaptation & `App.tsx` Integration
- Add `hidePreview?: boolean` / `compact?: boolean` support to `BeamCard`, `BeamPreBufferCard`, `AirstrikeCard`, `EffectsCards`, `EmitterCard`, `RecordEditor`, `WeaponSettings`, `MeleeCard`, `FireSequenceCard`, `TerrainStampCard`, `LuaPreviewModal`, `CarriedLuaPanel`, `BundleDependencies`.
- Extract `HoldPreview.tsx` controls into `HoldInspectorPanel.tsx` (keeping `FlightRoleEditor`, `WormSpritesPanel`, `aimClip` keyframes, and `FlightTrailModal` / `MuzzleFlashModal` triggers).
- Rewire `src/App.tsx` to render the Viewport Workbench shell while keeping `PackProject` state, `updateProject`, `rebaseToDonor`, import modals, `PxlLibraryContext`, `TooltipTap`, `importWarnings`, `exportNotice`, and full disclaimer intact.
- Keep `src/components/AirstrikePreview.tsx` in place as reference only; remove redundant legacy `Sidebar.tsx`, `EffectsWorkspace.tsx`, and unused `reqs/redesign/` mock files once replaced.

### Phase 6: Verification & Regression Suite
Run every check after completion:
1. `bun run lint` (`tsc --noEmit`, 0 errors)
2. `bun run build` (`vite build -> dist/`, test under a subpath `/repo/` to verify `assetUrl()`)
3. `bun run tools/check_wa_assets.ts`
4. Full existing suite:
   - `bun run tools/check_stock_donors.ts`
   - `bun run tools/check_copyfrom.ts`
   - `bun run tools/check_sheet_dedupe.ts`
   - `bun run tools/check_pack_roundtrip.ts`
   - `bun run tools/check_pack_fixture.ts`
   - `bun run tools/check_generator_edges.ts`
   - `bun run tools/check_mod_import.ts`
   - `bun run tools/check_lua_hooks.ts`
   - `bun run tools/check_carried_lua.ts`
   - `bun run tools/check_lua_rules.ts`
   - `bun run tools/check_module_scan.ts`
   - `bun run tools/check_pxl.ts`
   - `bun run tools/audit_records.ts`
5. Browser visual & interactive smoke check:
   - Default Light Mode + Midnight Cosmos Dark Mode contrast and symmetrical sidebars
   - Quick-Find (`Ctrl+K`), floating drag/roll-up/pin-to-dock, weapon add/duplicate/reorder/remove
   - Live Unified Stage inspection for Projectile, Beam (+ Pre-Buffer), Fire Sequential, Melee, Airstrike, Flame, Mine, Terrain Stamp
   - `.wep` / `.pxl` / mod import and `.zip` export validation
   - Confirm zero em dashes (`U+2014`), zero legacy `"API 4"` + `".0"` strings, and zero `emerald-*` / `green-*` utility classes in `src/`.
