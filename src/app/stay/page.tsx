import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import QuickActions from '@/components/stay/QuickActions';
import WeatherChip from '@/components/stay/WeatherChip';
import OfferCards from '@/components/stay/OfferCards';
import ReservationCard from '@/components/stay/ReservationCard';
import FeedbackCard from '@/components/stay/FeedbackCard';
import { getFeedback } from '@/lib/server/stay/feedback';
import { loadOfferCatalog } from '@/lib/server/stay/offers';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getGuestAppSettings, getPropertyInfo, getWifiNetworks } from '@/lib/server/stay/settings-repo';
import { heroImage, resolveQuickActions } from '@/lib/server/stay/home';
import { registrationProgress } from '@/lib/server/stay/registrations-progress';
import { getStayWeather } from '@/lib/server/stay/weather';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { translate } from '@/lib/stay/i18n/t';

export const dynamic = 'force-dynamic';

async function Weather({ lat, lng }: { lat: number | null; lng: number | null }) {
  const weather = await getStayWeather(lat, lng);
  return weather ? <WeatherChip weather={weather} /> : null;
}

export default async function StayHome() {
  const ctx = await getStayContextForPage();
  if (!ctx) return null; // the layout shows the sign-in screen
  const [lang, settings, property, wifi] = await Promise.all([requestLang(), getGuestAppSettings(), getPropertyInfo(), getWifiNetworks()]);
  const dict = dictionaryFor(lang);
  const t = (k: string, v?: Record<string, string | number>) => translate(dict, k, v);
  const b = ctx.booking;
  const offersOpen = ctx.caps.celebrations || ctx.caps.pickupRides || ctx.caps.allRides;
  const [hero, progress, catalog, feedback] = await Promise.all([
    heroImage(settings),
    registrationProgress(ctx.relatedIds, b.adultsCount || 1),
    offersOpen ? loadOfferCatalog(ctx) : Promise.resolve(null),
    ctx.caps.feedback ? getFeedback(ctx.relatedIds) : Promise.resolve(null),
  ]);
  const firstName = (b.guest?.fullName || '').trim().split(/\s+/)[0] || '';
  const actions = resolveQuickActions(settings, ctx, property, wifi.length, dict);
  const phase = ctx.caps.phase;
  const allRegistered = progress.registered >= progress.required;

  const main =
    phase === 'in_house'
      ? { href: '/stay/requests', label: t('home.main.request') }
      : phase === 'departed'
      ? { href: '/stay/me?view=bill', label: t('home.main.bill') }
      : { href: '/stay/check-in', label: allRegistered ? t('home.main.allRegistered') : t('home.main.checkin') };
  const showRules = settings.houseRules.length > 0;

  return (
    <div className="space-y-5 pb-4">
      {hero ? (
        <div className="relative aspect-[16/9] w-full overflow-hidden bg-sand-200">
          <Image src={hero} alt="" fill priority sizes="(max-width: 440px) 100vw, 440px" className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-forest-950/40 to-transparent" />
        </div>
      ) : (
        <div className="h-24 bg-gradient-to-br from-forest-900 to-forest-700" aria-hidden />
      )}

      <div className={`-mt-10 relative z-10 grid gap-2 px-4 ${showRules ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <Link href={main.href} className="min-h-[52px] rounded-2xl bg-forest-900 px-3 text-center text-[14px] font-bold text-white shadow-lg flex items-center justify-center">
          {main.label}
        </Link>
        {showRules && (
          <Link href="/stay/rules" className="min-h-[52px] rounded-2xl bg-white px-3 text-center text-[14px] font-bold text-forest-900 shadow-lg border border-sand-200 flex items-center justify-center">
            {t('home.rules')}
          </Link>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 px-4">
        <h1 className="font-serif text-2xl font-bold text-forest-950 truncate">{firstName ? t('home.greeting', { name: firstName }) : t('home.welcome')}</h1>
        {ctx.caps.weather && (
          <Suspense fallback={<span className="h-11 w-20 rounded-full bg-sand-100 animate-pulse" aria-hidden />}>
            <Weather lat={settings.weather.lat} lng={settings.weather.lng} />
          </Suspense>
        )}
      </div>

      <div className="px-4">
        <ReservationCard ctx={ctx} t={t} lang={lang} property={property} progress={ctx.caps.onlineCheckIn ? progress : null} />
      </div>

      <QuickActions
        actions={actions}
        contact={{ phone: property.phone, phoneSecondary: property.phoneSecondary, whatsapp: property.whatsapp, address: property.address }}
      />

      {catalog && <OfferCards catalog={catalog} t={t} pickupsOnly={!ctx.caps.allRides} />}

      {ctx.caps.feedback && (
        <div className="px-4">
          <FeedbackCard
            initial={feedback ? { rating: feedback.rating, comment: feedback.comment || '' } : null}
            googleReviewUrl={settings.links.googleReviewUrl}
            departed={phase === 'departed'}
          />
        </div>
      )}
    </div>
  );
}
