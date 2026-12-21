/**
 * Vertical anchor correction for an actor preview sprite.
 *
 * Mirrors WormBench runtime anchoring:
 * - `origin === 'center'`: both native (`crates/engine/src/actor.rs`) and Lua
 *   draw (`wfws_actor.lua`) draw the cell center at `(a.x, a.y)` with no
 *   opaque-pixel shift.
 * - `origin === 'bottom'` via Lua draw (`art_uses_lua_draw` in
 *   `wfws_actor.lua`): draws cell bottom at `a.y + offset_y` for custom
 *   sprites (`oy = offset_y - bh * 0.5`), or cell center for stock sprites.
 * - `origin === 'bottom'` via native draw (`actor.rs`): reads the strip-wide
 *   `feet_platform()` (`crates/gfx/src/lib.rs`) and aligns row `feet_y` to
 *   `a.y` via `blit_y = y - (feet_y - h / 2)`.
 */
export interface ActorSpriteFeetPlatform {
  width: number;
  height: number;
  /** Lowest opaque row across all frames in the strip, 0-based inside a cell. */
  y: number;
  /** Leftmost opaque pixel on each frame's lowest opaque row. */
  x0: number;
  /** Rightmost opaque pixel on each frame's lowest opaque row. */
  x1: number;
}

/**
 * Pixels to move the rendered cell down (from `-renderedHeight / 2` for bottom
 * origin, or `0` for center origin) to match WormBench's anchor point.
 */
export function actorSpriteAnchorShift(
  origin: 'bottom' | 'center',
  isStock: boolean,
  cellHeight: number,
  renderedHeight: number,
  feet: Pick<ActorSpriteFeetPlatform, 'y'> | null,
): number {
  if (origin !== 'bottom') return 0;
  if (isStock) return 0;
  if (!feet || cellHeight <= 0 || renderedHeight <= 0) return 0;
  const feetY = Math.max(0, Math.min(cellHeight - 1, feet.y));
  // Matches actor.rs: blit_y = y - (feet_y - h / 2) = y - h / 2 + (h - feet_y)
  return ((cellHeight - feetY) / cellHeight) * renderedHeight;
}
