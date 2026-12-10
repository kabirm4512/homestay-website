import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import MessageScreen from '@/components/stay/MessageScreen';
import StayShell from '@/components/stay/StayShell';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getPropertyInfo } from '@/lib/server/stay/settings-repo';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { closedTabReasonKey, STAY_TABS, StayTab } from '@/lib/stay/phase';
import { cartKey } from '@/lib/stay/cart-key';
import './stay.css';

// Self-hosted (OFL-1.1, see src/app/fonts). Script-only subsets: downloaded only when Bengali
// or Hindi text is on screen; Latin text keeps the site's fonts.
const notoBengali = localFont({ src: '../fonts/NotoSansBengali-wght.woff2', variable: '--font-noto-bengali', display: 'swap', preload: false, weight: '100 900' });
const notoDevanagari = localFont({ src: '../fonts/NotoSansDevanagari-wght.woff2', variable: '--font-noto-devanagari', display: 'swap', preload: false, weight: '100 900' });

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Your stay',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#142820' };

/**
 * The guest stay app (/stay). The server reads the guest session, works out the stage of the
 * stay and renders in the guest's language; a closed stay gets a single status screen.
 */
export default async function StayLayout({ children }: { children: React.ReactNode }) {
  const [ctx, lang, property] = await Promise.all([getStayContextForPage(), requestLang(), getPropertyInfo()]);
  const dict = dictionaryFor(lang);
  const fonts = `${notoBengali.variable} ${notoDevanagari.variable} ${lang === 'bn' ? 'stay-script-bn' : lang === 'hi' ? 'stay-script-hi' : ''}`;

  if (!ctx || ctx.caps.phase === 'cancelled') {
    const title = !ctx ? dict['link.noSession.title'] : ctx.caps.closedReason === 'lapsed' ? dict['status.lapsed.title'] : dict['status.cancelled.title'];
    const body = !ctx ? dict['link.noSession.body'] : ctx.caps.closedReason === 'lapsed' ? dict['status.lapsed.body'] : dict['status.cancelled.body'];
    return (
      <div className={fonts} lang={lang}>
        <MessageScreen
          propertyName={property.name}
          title={title}
          body={body}
          phone={property.phone}
          phoneSecondary={property.phoneSecondary}
          whatsapp={property.whatsapp}
          callLabel={dict['contact.call']}
          whatsappLabel={dict['contact.whatsapp']}
          extra={
            !ctx ? (
              <a href="/guest-portal" className="min-h-[48px] rounded-2xl border border-sand-300 font-bold flex items-center justify-center">
                {dict['link.noSession.signIn']}
              </a>
            ) : null
          }
        />
      </div>
    );
  }

  const closedReasons = Object.fromEntries(STAY_TABS.map((tab) => [tab, dict[closedTabReasonKey(tab, ctx.caps.phase) as keyof typeof dict]])) as Record<StayTab, string>;
  return (
    <div className={fonts} lang={lang}>
      <StayShell
        lang={lang}
        dict={dict}
        propertyName={property.name}
        tabs={ctx.caps.tabs}
        closedReasons={closedReasons}
        cartKey={cartKey(ctx.booking.id)}
        cartOpen={ctx.caps.foodOrdering}
      >
        {children}
      </StayShell>
    </div>
  );
}
