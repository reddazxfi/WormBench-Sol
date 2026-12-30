import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import {
  STOCK_SPRITE_OPTIONS,
  commitStockSprite,
  decodeRecordId,
  resolveStockSprite,
  stockSpriteId,
  stockSpriteName,
} from '../data/stockSprites';
import { stockSpritePreviewFor } from '../utils/stockSpritePreview';
import { t as __t, count , Rich } from '../i18n';


/** Frame 0 of a resolved stock sprite, shown under any sprite field. */
export const StockSpriteThumb: React.FC<{ value: unknown }> = ({ value }) => {
  const preview = stockSpritePreviewFor(value);
  if (!preview) {
    const resolved = resolveStockSprite(value);
    const missing =
      typeof resolved === 'number' ? stockSpriteName(decodeRecordId(resolved).id) : resolved;
    if (!missing) return null;
    return (
      <p
        className="pt-1 text-[10px] text-stone-500 dark:text-stone-400"
        title={__t("Stock previews come from this install's Gfx.dir. Some sprites are not stored there.")}
      >
        <Rich
          text="No Gfx.dir preview for {name}; the editor falls back to its placeholder art."
          vars={{ name: missing }}
        />
      </p>
    );
  }
  return (
    <div className="flex items-center gap-2 pt-1">
      <div
        aria-label={__t("{name} vanilla sprite", { name: preview.name })}
        title={__t('Vanilla preview from Gfx.dir. {count}.', { count: count(preview.frames, 'frame') })}
        className="h-12 w-12 shrink-0 rounded border border-stone-200 bg-stone-100 bg-no-repeat dark:border-stone-700 dark:bg-stone-800"
        style={{
          backgroundImage: `url("${preview.url}")`,
          backgroundSize: `48px ${(48 * preview.height * preview.frames) / preview.width}px`,
          backgroundPosition: '0 0',
          imageRendering: 'pixelated',
        }}
      />
      <span className="text-[10px] text-stone-500 dark:text-stone-400">
<Rich text="Vanilla {name}{id}" vars={{ name: preview.name, id: preview.id !== null ? ` (#${preview.id})` : '' }} />
      </span>
    </div>
  );
};
/**
 * A record sprite field's value: a WA stock name or an id, never free text.
 * The engine names the field in its install error because an unknown string is
 * read as a bundle path, so the picker resolves what was typed and says loudly
 * when it cannot.
 */
export const StockSpriteInput: React.FC<{
  id: string;
  label: string;
  code?: string;
  desc?: string;
  /** Current value: a name, an id, or a number when `numeric`. */
  value: string | number;
  onChange: (value: string) => void;
  /** Offer the whole stock table; otherwise only `options`. */
  options?: ReadonlyArray<{ name: string; id: number; label: string }>;
  /** Emit an id (`"609"`) rather than the raw text. */
  numeric?: boolean;
  /** Shown when the field is empty, e.g. `0`. */
  placeholder?: string;
  disabled?: boolean;
}> = ({ id, label, code, desc, value, onChange, options, numeric, placeholder, disabled }) => {
  // A numeric field keeps what is typed until it names a sprite, so a name can
  // be typed letter by letter; leaving the box shows the committed value again.
  const [draft, setDraft] = useState<string | null>(null);
  const committed = value === undefined || value === null ? '' : String(value);
  const raw = numeric && draft !== null ? draft : committed;
  const decoded = decodeRecordId(Number(raw));
  const resolved = resolveStockSprite(raw === '' ? undefined : raw);
  const list = options ?? STOCK_SPRITE_OPTIONS;
  const tooltip = [desc, code ? __t('Field: {code}', { code }) : undefined].filter(Boolean).join('\n') || undefined;

  const handle = (text: string) => {
    if (!numeric) {
      onChange(text);
      return;
    }
    setDraft(text);
    const next = commitStockSprite(text);
    if (next !== undefined) onChange(next);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-1">
        <label
          htmlFor={id}
          className="text-xs font-semibold text-stone-700 dark:text-stone-300 truncate cursor-pointer"
          title={tooltip}
        >
          {label}
        </label>
        {tooltip && (
          <span
            className="-m-1.5 p-1.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-help shrink-0 transition-colors"
            title={tooltip}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </span>
        )}
      </div>
      <input
        id={id}
        type="text"
        list={`${id}-sprites`}
        value={raw}
        placeholder={placeholder}
        disabled={disabled}
        title={tooltip}
        onChange={(e) => handle(e.target.value)}
        onBlur={() => setDraft(null)}
        className="w-full text-xs font-mono px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-white disabled:opacity-50"
      />
      <datalist id={`${id}-sprites`}>
        {list.map((sprite) => (
          <option key={sprite.name} value={sprite.name}>
            {__t(sprite.label)}
          </option>
        ))}
      </datalist>
      {decoded.flagged && (
        <p className="text-[10px] text-amber-700 dark:text-amber-300">
          {__t('0x{hex} is 0x10000 + {id} (id {id}).', {
            hex: Number(raw).toString(16).toUpperCase(),
            id: decoded.id,
          })}
        </p>
      )}
      {raw !== '' && resolved === null ? (
        <p className="text-[10px] text-rose-600 dark:text-rose-400">
          {__t("Not a WA stock sprite: pick a name from the list or a valid id.")}
        </p>
      ) : (
        raw !== '' &&
        resolved !== null &&
        resolved !== 0 && (
          <p className="text-[10px] text-stone-500 dark:text-stone-400">
            →{' '}
            {typeof resolved === 'number'
              ? `${stockSpriteName(resolved) ?? __t('unknown')} (#${resolved})`
              : `${resolved} (#${stockSpriteId(resolved) ?? '?'})`}
          </p>
        )
      )}
      <StockSpriteThumb value={raw} />
    </div>
  );
};
