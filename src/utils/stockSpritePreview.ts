import { STOCK_SPRITE_PREVIEWS, STOCK_SPRITE_PREVIEW_ALIASES } from '../data/stockSpritePreview';
import type { StockSpritePreviewMeta } from '../data/stockSpritePreview';
import { decodeRecordId, resolveStockSprite, stockSpriteName } from '../data/stockSprites';
import { assetUrl } from './assetUrl';

export interface StockSpritePreview extends StockSpritePreviewMeta {
  name: string;
  file: string;
  url: string;
}

/**
 * Resolve a record sprite value (a stock name or id) to one of the PNG atlases
 * dumped from Gfx.dir. The picker and the native-art previews share this so an
 * id such as 56 and the name `hgrenade` show the same picture.
 */
export function stockSpritePreviewFor(value: unknown): StockSpritePreview | null {
  const resolved = resolveStockSprite(value);
  if (resolved === null || resolved === 0) return null;
  const rawName =
    typeof resolved === 'number'
      ? stockSpriteName(decodeRecordId(resolved).id)
      : resolved;
  if (!rawName) return null;
  const name = rawName.toLowerCase();
  let file = STOCK_SPRITE_PREVIEW_ALIASES[name] ?? name;
  let meta = STOCK_SPRITE_PREVIEWS[file];
  if (!meta) {
    const base = file.replace(/_2$/, '');
    meta = STOCK_SPRITE_PREVIEWS[base];
    if (meta) file = base;
  }
  if (!meta) return null;
  return {
    ...meta,
    name,
    file,
    url: assetUrl(`assets/wa-stock/${file}.png`),
  };
}

export function stockSpritePreviewUrl(value: unknown): string | null {
  return stockSpritePreviewFor(value)?.url ?? null;
}