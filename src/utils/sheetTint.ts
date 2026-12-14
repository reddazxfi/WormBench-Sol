/**
 * The effects SDK's sheets are white-on-black and the game multiplies them by
 * the effect colour, so a preview makes one tinted copy and reuses it: the
 * texture keeps its shading, and the black background adds nothing under an
 * additive (`lighter`) composite.
 *
 * Shared by every effect preview so a sheet is tinted the same way in all of
 * them (`ExplosionPreview`, `RibbonTrailPreview`, `EmitterPreview`).
 */
export function tintedSheet(image: HTMLImageElement, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = normalizeTintHex(color);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Multiplies colour into an RGBA sprite while preserving transparent pixels
 * via `destination-in`, avoiding opaque bounding-box fills on non-additive sprites.
 */
export function tintedAlphaSheet(image: HTMLImageElement, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = normalizeTintHex(color);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(image, 0, 0);
  return canvas;
}

/**
 * Any colour the hex inputs accept, as the `#rrggbb` Canvas 2D takes.
 *
 * The generator reads `ff8800` and `#f80` as orange (`hexToRgb`), but Canvas
 * rejects a colour without its `#` and keeps the old fill (black), so a pasted
 * code made the whole effect vanish in the preview while it exported in colour.
 * Anything that is not 3 or 6 hex digits is white, the untinted sheet.
 */
export function normalizeTintHex(color: string): string {
  const hex = (color || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(hex)) return `#${hex.toLowerCase()}`;
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return `#${hex
      .split('')
      .map((c) => c + c)
      .join('')
      .toLowerCase()}`;
  }
  return '#ffffff';
}

/**
 * Snap a tint to a coarse RGB grid so animated rainbow and interpolated
 * colours reuse a small, bounded set of tinted canvases. White is special
 * cased to stay exact, because the renderers use it as the "untinted" key.
 */
export function quantizeTintHex(color: string, step = 16): string {
 const norm = normalizeTintHex(color);
 if (norm === '#ffffff') return norm;
 const value = Number.parseInt(norm.slice(1), 16);
 const safeStep = Math.max(1, Math.min(255, Math.round(step)));
 const snap = (channel: number) => {
 const q = Math.round(channel / safeStep) * safeStep;
 return Math.max(0, Math.min(255, q));
 };
 const r = snap((value >> 16) & 255);
 const g = snap((value >> 8) & 255);
 const b = snap(value & 255);
 return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Read from a tint canvas cache and refresh the key's recency. */
export function getCachedCanvas(
 cache: Map<string, HTMLCanvasElement>,
 key: string,
): HTMLCanvasElement | undefined {
 const hit = cache.get(key);
 if (hit) {
 cache.delete(key);
 cache.set(key, hit);
 }
 return hit;
}

/** Insert into a tint canvas cache, evicting only the oldest entry when full. */
export function setCachedCanvas(
 cache: Map<string, HTMLCanvasElement>,
 key: string,
 canvas: HTMLCanvasElement,
 maxEntries = 320,
): HTMLCanvasElement {
 if (!cache.has(key) && cache.size >= maxEntries) {
 const oldest = cache.keys().next().value;
 if (oldest !== undefined) cache.delete(oldest);
 }
 cache.set(key, canvas);
 return canvas;
}

/** `#rrggbb` to the 0-255 components the sheets are tinted by. */
export function parseHexColour(color: string): { r: number; g: number; b: number } {
  const value = parseInt(normalizeTintHex(color).slice(1), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

/** `#rrggbb` for a triplet, which is how a tinted sheet is cached by colour. */
export function hexOf(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${((1 << 24) | (clamp(r) << 16) | (clamp(g) << 8) | clamp(b)).toString(16).slice(1)}`;
}
