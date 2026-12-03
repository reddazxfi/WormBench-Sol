// Single source of truth for supported locales.
// Adding a language means adding one entry here plus its catalog folder.

export type Locale = 'en' | 'ru' | 'es' | 'pt-BR';

export interface Catalog {
  messages: Record<string, string>;
  plurals?: Record<string, string[]>;
}

export interface LocaleDef {
  id: Locale;
  label: string;
  english: string;
  tier: 'core' | 'community';
  readyForAutoDetect: boolean;
  load: () => Promise<Catalog>;
}

export const LOCALES: LocaleDef[] = [
  {
    id: 'en',
    label: 'English',
    english: 'English',
    tier: 'core',
    readyForAutoDetect: true,
    load: async () => ({
      messages: {},
      plurals: (await import('./locales/en/plurals.json')).default as Record<string, string[]>,
    }),
  },
  {
    id: 'ru',
    label: 'Русский',
    english: 'Russian',
    tier: 'core',
    readyForAutoDetect: false,
    load: () => import('./locales/ru').then((m) => m.default),
  },
  {
    id: 'es',
    label: 'Español',
    english: 'Spanish',
    tier: 'core',
    readyForAutoDetect: false,
    load: () => import('./locales/es').then((m) => m.default),
  },
  {
    id: 'pt-BR',
    label: 'Português (Brasil)',
    english: 'Brazilian Portuguese',
    tier: 'core',
    readyForAutoDetect: false,
    load: () => import('./locales/pt-BR').then((m) => m.default),
  },
];

export const DEFAULT_LOCALE: Locale = 'en';

export function isLocale(value: string | null | undefined): value is Locale {
  return LOCALES.some((entry) => entry.id === value);
}

export function getLocaleDef(id: Locale): LocaleDef {
  const def = LOCALES.find((entry) => entry.id === id);
  if (!def) throw new Error('Unknown locale: ' + id);
  return def;
}