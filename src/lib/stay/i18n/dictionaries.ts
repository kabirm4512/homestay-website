import en from './en.json';
import bn from './bn.json';
import hi from './hi.json';
import { isStayLang, LANG_COOKIE, StayDict, StayLang } from './t';

/** Server only: all three dictionaries live here; a page sends the browser just the active one. */
const DICTS: Record<StayLang, StayDict> = { en, bn, hi };

export function dictionaryFor(lang: StayLang): StayDict {
  return DICTS[lang];
}

/** The guest's language: their saved choice on this device, else their browser's, else English. */
export function pickLang(cookieValue: string | undefined, acceptLanguage: string | null): StayLang {
  if (isStayLang(cookieValue)) return cookieValue;
  const accept = (acceptLanguage || '').toLowerCase();
  for (const part of accept.split(',')) {
    const code = part.trim().slice(0, 2);
    if (code === 'bn' || code === 'hi' || code === 'en') return code;
  }
  return 'en';
}

export async function requestLang(): Promise<StayLang> {
  const { cookies, headers } = await import('next/headers');
  return pickLang(cookies().get(LANG_COOKIE)?.value, headers().get('accept-language'));
}

export { LANG_COOKIE };
