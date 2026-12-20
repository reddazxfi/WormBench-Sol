import React from 'react';
import { t as __t, tc as __tc } from '../../i18n';

export interface SliderPreset {
  label: string;
  value: number;
  ctx?: string;
}

interface SimpleSliderProps {
  id: string;
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (value: number) => string;
  presets?: SliderPreset[];
  onChange: (value: number) => void;
}

export const SimpleSlider: React.FC<SimpleSliderProps> = ({
  id,
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  formatValue,
  presets,
  onChange,
}) => {
  const clamped = Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
  const shown = formatValue ? formatValue(clamped) : String(clamped);

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label
          htmlFor={id}
          className="text-xs font-semibold text-stone-800 dark:text-stone-200 cursor-pointer"
        >
          {__t(label)}
        </label>
        <span className="font-mono text-xs font-semibold tabular-nums text-forge-700 dark:text-forge-300">
          {shown}
        </span>
      </div>

      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={clamped}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-stone-200 accent-forge-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forge-500 dark:bg-stone-700 dark:accent-forge-400"
      />

      {presets && presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
          {presets.map((p) => {
            const active = Math.abs(clamped - p.value) <= step * 0.51;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => onChange(p.value)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-forge-600 text-white dark:bg-forge-500'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200 hover:text-stone-900 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
                }`}
              >
                {p.ctx ? __tc(p.ctx, p.label) : __t(p.label)}
              </button>
            );
          })}
        </div>
      )}

      {hint && (
        <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
          {__t(hint)}
        </p>
      )}
    </div>
  );
};

interface SimpleSwitchProps {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export const SimpleSwitch: React.FC<SimpleSwitchProps> = ({
  id,
  label,
  hint,
  checked,
  onChange,
}) => {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0 flex-1">
        <label
          htmlFor={id}
          className="block text-xs font-semibold text-stone-800 dark:text-stone-200 cursor-pointer"
        >
          {__t(label)}
        </label>
        {hint && (
          <p className="mt-0.5 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
            {__t(hint)}
          </p>
        )}
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forge-500 cursor-pointer ${
          checked
            ? 'bg-forge-600 dark:bg-forge-500'
            : 'bg-stone-300 dark:bg-stone-700'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
};

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  ctx?: string;
}

interface SimpleSegmentedProps<T extends string> {
  label?: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
}

export function SimpleSegmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: SimpleSegmentedProps<T>) {
  const activeOpt = options.find((o) => o.value === value);
  return (
    <div className="space-y-1.5">
      {label && (
        <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
          {__t(label)}
        </div>
      )}
      <div
        role="radiogroup"
        aria-label={label ? __t(label) : undefined}
        className="flex flex-wrap gap-1 rounded-lg bg-stone-100 p-1 dark:bg-stone-800/90"
      >
        {options.map((opt) => {
          const isActive = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={isActive}
              onClick={() => onChange(opt.value)}
              className={`min-w-0 flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-white text-stone-950 shadow-xs dark:bg-stone-900 dark:text-white'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              {opt.ctx ? __tc(opt.ctx, opt.label) : __t(opt.label)}
            </button>
          );
        })}
      </div>
      {activeOpt?.hint && (
        <p className="text-[11px] leading-snug text-stone-500 dark:text-stone-400">
          {__t(activeOpt.hint)}
        </p>
      )}
    </div>
  );
}

interface SimpleSectionProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export const SimpleSection: React.FC<SimpleSectionProps> = ({ title, subtitle, children }) => {
  return (
    <section className="space-y-4 border-b border-stone-200/80 pb-6 last:border-b-0 last:pb-2 dark:border-stone-800">
      <div>
        <h3 className="font-heading text-sm font-bold tracking-tight text-stone-900 dark:text-stone-100">
          {__t(title)}
        </h3>
        {subtitle && (
          <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
            {__t(subtitle)}
          </p>
        )}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
};
