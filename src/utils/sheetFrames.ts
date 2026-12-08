/**
 * Vertical sheet slicing, the way the engine does it.
 *
 * `crates/engine/src/sprite.rs` (and the loader behind `initgraphic`) treats a
 * declared `frames` count as a plain vertical division of the image: frame `i`
 * is the rectangle `(0, i * height / frames, width, height / frames)`. When the
 * height is not a multiple of the frame count that rectangle is not an integer,
 * the loader refuses the sheet and the sprite is missing for the whole weapon,
 * which is why the editor warns before an export can carry it.
 */
/** The most frames a builder sheet control accepts. */
export const MAX_SHEET_FRAMES = 128;

export interface FrameFit {
  /** `height / frames`, floored, in pixels. */
  cell: number;
  /** Pixels left over by the division; 0 means the sheet slices evenly. */
  remainder: number;
  ok: boolean;
  /** Frame counts (2..128) that divide the height evenly, for the suggestion. */
  divisors: number[];
}

export function frameFit(
  width: number | undefined,
  height: number | undefined,
  frames: number | undefined,
): FrameFit | null {
  if (!width || !height || !frames || frames <= 1) return null;
  const remainder = height % frames;
  const divisors: number[] = [];
  for (let n = 2; n <= Math.min(MAX_SHEET_FRAMES, height); n += 1) {
    if (height % n === 0) divisors.push(n);
  }
  return { cell: Math.floor(height / frames), remainder, ok: remainder === 0, divisors };
}

export interface EngineSpriteStripLayout {
  orientation: 'vertical' | 'horizontal';
  frames: number;
  cellW: number;
  cellH: number;
}

/**
 * Matches WormForgeNew (`crates/gfx/src/sheet_settings.rs` & `lib.rs`):
 * - Explicit `declaredFrames` >= 1 always slices vertically (`slice_rows`).
 * - GIFs use their native frame timing (`frames = 1` here).
 * - Undeclared PNG strips check horizontal columns first (`columns > 1 && w > h && w % columns === 0`),
 *   then vertical square cells (`h > w && w > 0 && h % w === 0`), otherwise a single frame.
 */
export function resolveEngineSpriteStrip(
  width: number | undefined,
  height: number | undefined,
  opts?: { declaredFrames?: number; columns?: number; isGif?: boolean },
): EngineSpriteStripLayout {
  const w = Math.max(0, width ?? 0);
  const h = Math.max(0, height ?? 0);
  if (w <= 0 || h <= 0 || opts?.isGif) {
    return { orientation: 'vertical', frames: 1, cellW: w, cellH: h };
  }

  const declared = opts?.declaredFrames;
  if (declared !== undefined && Number.isFinite(declared) && Math.round(declared) >= 1) {
    const n = Math.round(declared);
    return { orientation: 'vertical', frames: n, cellW: w, cellH: h / n };
  }

  const cols = Math.max(1, Math.round(opts?.columns ?? 1));
  if (cols > 1 && w % cols === 0 && Math.floor(w / cols) > 0 && w > h) {
    return { orientation: 'horizontal', frames: cols, cellW: w / cols, cellH: h };
  }
  if (h > w && w > 0 && h % w === 0) {
    return { orientation: 'vertical', frames: Math.floor(h / w), cellW: w, cellH: w };
  }
  return { orientation: 'vertical', frames: 1, cellW: w, cellH: h };
}

/**
 * Preview-side strip resolver: treats `configuredFrames > 1` as an explicit
 * vertical declaration, and falls back to undeclared WormForgeNew inference
 * (`columns = 8` for projectile strips or `columns = 1` elsewhere) when `<= 1`.
 */
export function resolvePreviewSpriteStrip(
  width: number | undefined,
  height: number | undefined,
  configuredFrames: number | undefined,
  opts?: { columns?: number; isGif?: boolean },
): EngineSpriteStripLayout {
  if (configuredFrames !== undefined && Number.isFinite(configuredFrames) && Math.round(configuredFrames) > 1) {
    return resolveEngineSpriteStrip(width, height, {
      declaredFrames: Math.round(configuredFrames),
      isGif: opts?.isGif,
    });
  }
  return resolveEngineSpriteStrip(width, height, {
    columns: opts?.columns ?? 1,
    isGif: opts?.isGif,
  });
}
