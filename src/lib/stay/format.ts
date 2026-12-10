import { LOCALES, StayLang } from './i18n/t';

/**
 * Dates and money for the guest app. Dates are calendar days in India time, written in the
 * guest's language; numbers use Latin digits everywhere so prices and times read the same.
 */

const locale = (lang: StayLang) => `${LOCALES[lang]}-u-nu-latn`;

export function formatDay(date: string, lang: StayLang, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
  const d = new Date(`${date.slice(0, 10)}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return date;
  return new Intl.DateTimeFormat(locale(lang), { ...opts, timeZone: 'Asia/Kolkata' }).format(d);
}

export function formatDateTime(iso: string, lang: StayLang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(d);
}

/** "19:30" → "7:30 pm" (en) or the 24-hour clock written in the guest's language. */
export function formatClock(hhmm: string, lang: StayLang): string {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return hhmm;
  const d = new Date(`2026-01-01T${hhmm}:00+05:30`);
  return new Intl.DateTimeFormat(locale(lang), { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(d);
}

export function inr(amount: number): string {
  return `₹${Math.round(amount * 100) / 100 === Math.round(amount) ? Math.round(amount).toLocaleString('en-IN') : amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
