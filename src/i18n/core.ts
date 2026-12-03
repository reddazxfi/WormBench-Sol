import { useSyncExternalStore } from 'react';
import { DEFAULT_LOCALE, LOCALES, isLocale, type Catalog, type Locale } from './registry';

export type { Locale, Catalog } from './registry';

export const LOCALE_STORAGE_KEY = 'wf_locale_v1';

export { LOCALES, isLocale };

const PLURAL_INDEX: Record<Locale, Partial<Record<Intl.LDMLPluralRule, number>>> = {
  en: { one: 0, other: 1 },
  ru: { one: 0, few: 1, many: 2, other: 2 },
  es: { one: 0, many: 1, other: 1 },
  'pt-BR': { one: 0, many: 1, other: 1 },
};

let current: Locale = DEFAULT_LOCALE;
let messages: Record<string, string> = {};
let plurals: Record<string, string[]> = {};
let prFmt: Intl.PluralRules = new Intl.PluralRules(DEFAULT_LOCALE);
let loadSeq = 0;

const numFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();
const listeners = new Set<() => void>();

function publish() {
  if (typeof document !== 'undefined') document.documentElement.lang = current;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLocale(): Locale {
  return current;
}

function matchTag(tag: string): Locale | null {
  const low = tag.toLowerCase();
  for (const def of LOCALES) {
    if (!def.readyForAutoDetect) continue;
    const id = def.id.toLowerCase();
    if (low === id || low.startsWith(id + '-')) return def.id;
    const base = id.split('-')[0];
    if (def.id !== 'en' && (low === base || low.startsWith(base + '-'))) return def.id;
  }
  return null;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function readTauriLocale(): Promise<Locale | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const saved = await invoke<string | null>('read_locale_config');
    return isLocale(saved) ? saved : null;
  } catch {
    return null;
  }
}

async function writeTauriLocale(locale: Locale): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('write_locale_config', { locale });
  } catch {
    /* ignore config write failure */
  }
}

export function detectLocale(): Locale {
  if (typeof window !== 'undefined') {
    const requested = new URLSearchParams(window.location.search).get('lang');
    if (isLocale(requested)) return requested;
  }
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    /* storage blocked */
  }
  const tags = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  for (const tag of tags) {
    const matched = matchTag(tag || '');
    if (matched) return matched;
  }
  return DEFAULT_LOCALE;
}

export async function initI18n(): Promise<void> {
  if (typeof window !== 'undefined') {
    const requested = new URLSearchParams(window.location.search).get('lang');
    if (isLocale(requested)) {
      await applyLocale(requested, false);
      return;
    }
  }
  let hasSavedLocal = false;
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) {
      hasSavedLocal = true;
      await applyLocale(saved, false);
      return;
    }
  } catch {
    /* storage blocked */
  }
  if (!hasSavedLocal && isTauriRuntime()) {
    const cfgLocale = await readTauriLocale();
    if (cfgLocale) {
      await applyLocale(cfgLocale, true);
      return;
    }
  }
  await applyLocale(detectLocale(), false);
}

export async function setLocale(next: Locale): Promise<void> {
  if (next === current) return;
  await applyLocale(next, true);
}

async function applyLocale(next: Locale, persist: boolean) {
  const seq = ++loadSeq;
  const def = LOCALES.find((entry) => entry.id === next);
  const cat: Catalog = def ? await def.load() : { messages: {} };
  if (seq !== loadSeq) return;
  current = next;
  messages = cat.messages ?? {};
  plurals = cat.plurals ?? {};
  prFmt = new Intl.PluralRules(next);
  if (persist) {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      /* storage blocked */
    }
    if (isTauriRuntime()) {
      void writeTauriLocale(next);
    }
  }
  publish();
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, () => DEFAULT_LOCALE);
}

function lookup(key: string): string {
  if (current === 'en') return key;
  return messages[key] ?? key;
}

function interpolate(raw: string, vars?: Record<string, string | number>): string {
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

export function t(key: string, vars?: Record<string, string | number>): string {
  return interpolate(lookup(key), vars);
}

// Context-aware lookup for short labels whose English text is ambiguous.
// Translators provide "context::text" entries; plain text stays the fallback.
export function tc(context: string, text: string, vars?: Record<string, string | number>): string {
  const raw = lookup(context + '::' + text) === context + '::' + text ? lookup(text) : lookup(context + '::' + text);
  return interpolate(raw, vars);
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
  const key = current + '|' + maxFrac;
  let fmt = numFormats.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(current, { maximumFractionDigits: maxFrac });
    numFormats.set(key, fmt);
  }
  return fmt.format(n);
}

export function fmtDateTime(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  let fmt = dateFormats.get(current);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(current, { dateStyle: 'medium', timeStyle: 'short' });
    dateFormats.set(current, fmt);
  }
  return fmt.format(d);
}

export function count(n: number, key: string): string {
  return fmtNum(n, 0) + ' ' + tn(n, key);
}