'use client';

import { createContext, useCallback, useContext } from 'react';
import { StayLang, translate } from '@/lib/stay/i18n/t';

/** The active dictionary for the guest app's browser components (the server sends only this one). */
const I18nContext = createContext<{ lang: StayLang; dict: Record<string, string> }>({ lang: 'en', dict: {} });

export function I18nProvider({ lang, dict, children }: { lang: StayLang; dict: Record<string, string>; children: React.ReactNode }) {
  return <I18nContext.Provider value={{ lang, dict }}>{children}</I18nContext.Provider>;
}

export function useT() {
  const { dict } = useContext(I18nContext);
  return useCallback((key: string, vars?: Record<string, string | number>) => translate(dict, key, vars), [dict]);
}

export function useLang(): StayLang {
  return useContext(I18nContext).lang;
}

/** Maps an API error to the guest's language (server messages are English). */
export function useErrorText() {
  const t = useT();
  return useCallback(
    (code: string | undefined, status?: number) => {
      if (status === 401 || code === 'STAY_AUTH_REQUIRED') return t('errors.session');
      if (code === 'NOT_AVAILABLE_NOW' || code === 'NOT_CHECKED_IN') return t('errors.notNow');
      if (code === 'OFFLINE') return t('errors.offline');
      // A specific reason first (e.g. too many open requests is also a 429).
      if (code && t(`errors.code.${code}`) !== `errors.code.${code}`) return t(`errors.code.${code}`);
      if (code === 'RATE_LIMITED' || status === 429) return t('errors.rateLimited');
      return t('errors.generic');
    },
    [t]
  );
}
