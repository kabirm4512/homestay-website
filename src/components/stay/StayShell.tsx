'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import { BellRing, Compass, Home, Languages, Lock, UtensilsCrossed, UserRound } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import { I18nProvider } from './I18n';
import { LANG_COOKIE, LANG_NAMES, STAY_LANGS, StayLang, translate } from '@/lib/stay/i18n/t';
import type { StayTab } from '@/lib/stay/phase';

const TABS: { tab: StayTab; href: string; icon: typeof Home; label: string }[] = [
  { tab: 'home', href: '/stay', icon: Home, label: 'tabs.home' },
  { tab: 'explore', href: '/stay/explore', icon: Compass, label: 'tabs.explore' },
  { tab: 'dine', href: '/stay/dine', icon: UtensilsCrossed, label: 'tabs.dine' },
  { tab: 'requests', href: '/stay/requests', icon: BellRing, label: 'tabs.requests' },
  { tab: 'me', href: '/stay/me', icon: UserRound, label: 'tabs.me' },
];

/**
 * The guest app frame: a phone-width column (centred on desktop), the header with the
 * property name and language switcher, and five tabs. A tab the stage of the stay does not
 * allow is shown locked; tapping it says why in one line.
 */
export default function StayShell({
  lang,
  dict,
  propertyName,
  tabs,
  closedReasons,
  cartKey,
  cartOpen,
  children,
}: {
  lang: StayLang;
  dict: Record<string, string>;
  propertyName: string;
  tabs: Record<StayTab, boolean>;
  closedReasons: Record<StayTab, string>;
  /** This stay's cart on the device; removed once food can no longer be ordered. */
  cartKey: string;
  cartOpen: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname() || '/stay';
  const router = useRouter();
  const { showToast } = useCRM();
  const [switching, startSwitch] = useTransition();
  const t = (k: string) => translate(dict, k);

  useEffect(() => {
    if (cartOpen) return;
    try {
      localStorage.removeItem(cartKey);
    } catch {}
  }, [cartKey, cartOpen]);

  const changeLang = (next: string) => {
    // Remembered on this device for a year
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=${365 * 24 * 3600}; samesite=lax`;
    startSwitch(() => router.refresh());
  };

  const isActive = (href: string) => (href === '/stay' ? pathname === '/stay' : pathname.startsWith(href));

  return (
    <I18nProvider lang={lang} dict={dict}>
      <div className="min-h-[100dvh] bg-[#EFE8DA]">
        <div className="relative mx-auto min-h-[100dvh] w-full max-w-[440px] bg-sand-50 shadow-[0_0_40px_rgba(20,40,32,0.08)]">
          <header className="sticky top-0 z-40 flex items-center justify-between gap-3 bg-forest-950/95 px-4 py-2 text-white backdrop-blur">
            <span className="font-serif text-[17px] font-bold leading-tight truncate">{propertyName}</span>
            <label className="relative flex items-center gap-1.5 rounded-full border border-white/25 pl-2.5 pr-1 min-h-[44px]">
              <Languages className="w-4 h-4 text-[#C5A059]" aria-hidden />
              <span className="sr-only">{t('lang.label')}</span>
              <select
                value={lang}
                disabled={switching}
                onChange={(e) => changeLang(e.target.value)}
                className="appearance-none bg-transparent pr-2 text-[13px] font-semibold text-white outline-none min-h-[44px]"
              >
                {STAY_LANGS.map((l) => (
                  <option key={l} value={l} className="text-forest-950">
                    {LANG_NAMES[l]}
                  </option>
                ))}
              </select>
            </label>
          </header>

          <main className="pb-[calc(76px+env(safe-area-inset-bottom))]">{children}</main>

          <nav
            aria-label="Guest app"
            className="fixed bottom-0 left-1/2 z-50 w-full max-w-[440px] -translate-x-1/2 border-t border-sand-200 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
          >
            <ul className="grid grid-cols-5">
              {TABS.map(({ tab, href, icon: Icon, label }) => {
                const open = tabs[tab];
                const active = isActive(href);
                const inner = (
                  <>
                    <span className="relative">
                      <Icon className={`w-[22px] h-[22px] ${active ? 'text-forest-900' : open ? 'text-forest-600' : 'text-gray-300'}`} aria-hidden />
                      {!open && <Lock className="absolute -right-2 -top-1 w-3 h-3 text-gray-400" aria-hidden />}
                    </span>
                    <span className={`text-[11px] leading-tight ${active ? 'font-bold text-forest-950' : open ? 'font-semibold text-forest-700' : 'text-gray-400'}`}>
                      {t(label)}
                    </span>
                  </>
                );
                return (
                  <li key={tab}>
                    {open ? (
                      <Link href={href} aria-current={active ? 'page' : undefined} className="flex min-h-[60px] flex-col items-center justify-center gap-1 px-1">
                        {inner}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        aria-disabled="true"
                        onClick={() => showToast(closedReasons[tab], 'info')}
                        className="flex w-full min-h-[60px] flex-col items-center justify-center gap-1 px-1"
                      >
                        {inner}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </div>
    </I18nProvider>
  );
}
