import React from 'react';
import { LOCALES, setLocale, t, useLocale, type Locale } from '../i18n';

export const LanguagePicker: React.FC<{ className?: string }> = ({ className }) => {
  const locale = useLocale();
  return (
    <select
      value={locale}
      onChange={(e) => void setLocale(e.target.value as Locale)}
      title={t('Interface language')}
      aria-label={t('Interface language')}
      className={
        (className ? className + ' ' : '') +
        'h-7 max-w-[130px] cursor-pointer rounded-md border border-stone-200 bg-white px-1.5 text-[11px] font-medium text-stone-600 outline-none transition-colors hover:bg-stone-100 focus-visible:ring-2 focus-visible:ring-forge-500/40 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
      }
    >
      {LOCALES.map((l) => (
        <option key={l.id} value={l.id}>
          {l.label}
        </option>
      ))}
    </select>
  );
};
