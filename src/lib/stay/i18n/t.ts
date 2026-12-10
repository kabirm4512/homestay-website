import type en from './en.json';

/**
 * Guest app text. The app's own words come from dictionary files with identical keys
 * (en, bn, hi); catalogue content (menu names, place descriptions) shows exactly as entered.
 * Pure and tiny: the server picks the dictionary, the browser only receives the active one.
 */

export const STAY_LANGS = ['en', 'bn', 'hi'] as const;
export type StayLang = (typeof STAY_LANGS)[number];
export type StayDict = typeof en;
export type StayKey = keyof StayDict;
export const LANG_COOKIE = 'savera_lang';

export const LANG_NAMES: Record<StayLang, string> = { en: 'English', bn: 'বাংলা', hi: 'हिन्दी' };

export function isStayLang(v: unknown): v is StayLang {
  return typeof v === 'string' && (STAY_LANGS as readonly string[]).includes(v);
}

/** Looks up a key and fills {placeholders}. Unknown keys return the key (never throws). */
export function translate(dict: Record<string, string>, key: string, vars?: Record<string, string | number>): string {
  const raw = dict[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
}

/** BCP-47 locale for dates and numbers in each language. */
export const LOCALES: Record<StayLang, string> = { en: 'en-IN', bn: 'bn-IN', hi: 'hi-IN' };
