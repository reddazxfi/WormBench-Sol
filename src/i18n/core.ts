import { useSyncExternalStore } from 'react';

export type Locale = 'en' | 'ru' | 'es' | 'pt-BR';

export interface Catalog {
  messages: Record<string, string>;
  plurals?: Record<string, string[]>;
}

export const LOCALES: { id: Locale; label: string; english: string }[] = [
  { id: 'en', label: 'English', english: 'English' },
  { id: 'ru', label: 'Русский', english: 'Russian' },
  { id: 'es', label: 'Español', english: 'Spanish' },
  { id: 'pt-BR', label: 'Português (Brasil)', english: 'Brazilian Portuguese' },
];

export const LOCALE_STORAGE_KEY = 'wf_locale_v1';

export function isLocale(v: string | null | undefined): v is Locale {
  return v === 'en' || v === 'ru' || v === 'es' || v === 'pt-BR';
}

export function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch { /* storage blocked */ }
  const tags = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  for (const tag of tags) {
    const low = (tag || '').toLowerCase();
    if (low === 'ru' || low.startsWith('ru-')) return 'ru';
    if (low === 'pt-br' || low.startsWith('pt-br')) return 'pt-BR';
    if (low === 'es' || low.startsWith('es-')) return 'es';
  }
  return 'en';
}

const loaders: Record<Locale, () => Promise<Catalog>> = {
  en: async () => ({ messages: {} }),
  ru: () => import('./catalog/ru').then((m) => m.default),
  es: () => import('./catalog/es').then((m) => m.default),
  'pt-BR': () => import('./catalog/pt-BR').then((m) => m.default),
};

let current: Locale = 'en';
let messages: Record<string, string> = {};
let plurals: Record<string, string[]> = {};
let numFmt = new Intl.NumberFormat('en');
let prFmt: Intl.PluralRules = new Intl.PluralRules('en');

const PLURAL_INDEX: Record<Locale, Partial<Record<Intl.LDMLPluralRule, number>>> = {
  en: { one: 0, other: 1 },
  ru: { one: 0, few: 1, many: 2, other: 2 },
  es: { one: 0, many: 1, other: 1 },
  'pt-BR': { one: 0, many: 1, other: 1 },
};

const listeners = new Set<() => void>();

function publish() {
  document.documentElement.lang = current;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function getLocale(): Locale { return current; }

export async function initI18n(): Promise<void> {
  await applyLocale(detectLocale(), false);
}

export async function setLocale(next: Locale): Promise<void> {
  if (next === current) return;
  await applyLocale(next, true);
}

async function applyLocale(next: Locale, persist: boolean) {
  const cat = await loaders[next]();
  current = next;
  messages = cat.messages ?? {};
  plurals = cat.plurals ?? {};
  numFmt = new Intl.NumberFormat(next, { maximumFractionDigits: 2 });
  prFmt = new Intl.PluralRules(next);
  if (persist) {
    try { localStorage.setItem(LOCALE_STORAGE_KEY, next); } catch { /* storage blocked */ }
  }
  publish();
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, () => 'en');
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const raw = current === 'en' ? key : (messages[key] ?? key);
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

export function tn(n: number, key: string): string {
  const forms = plurals[key];
  if (!forms || forms.length === 0) return key;
  const cat = prFmt.select(n);
  const idx = PLURAL_INDEX[current][cat] ?? forms.length - 1;
  return forms[Math.min(idx, forms.length - 1)];
}

export function fmtNum(n: number, maxFrac = 2): string {
  if (!Number.isFinite(n)) return String(n);
  if (maxFrac === 0) return new Intl.NumberFormat(current, { maximumFractionDigits: 0 }).format(n);
  return new Intl.NumberFormat(current, { maximumFractionDigits: maxFrac }).format(n);
}

export function fmtDateTime(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  return new Intl.DateTimeFormat(current, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

export function count(n: number, key: string): string {
  return fmtNum(n, 0) + ' ' + tn(n, key);
}
