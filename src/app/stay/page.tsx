import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BedDouble, CalendarDays, ChevronRight, ClipboardCheck, Users } from 'lucide-react';
import QuickActions from '@/components/stay/QuickActions';
import WeatherChip from '@/components/stay/WeatherChip';
import OfferCards from '@/components/stay/OfferCards';
import { loadOfferCatalog } from '@/lib/server/stay/offers';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getGuestAppSettings, getPropertyInfo, getWifiNetworks } from '@/lib/server/stay/settings-repo';
import { heroImage, resolveQuickActions, statusChipKey } from '@/lib/server/stay/home';
import { registrationProgress } from '@/lib/server/stay/registrations-progress';
import { getStayWeather } from '@/lib/server/stay/weather';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { translate } from '@/lib/stay/i18n/t';
import { formatDay } from '@/lib/stay/format';
import { nightsBetween } from '@/lib/tariff-calculator';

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
  const [hero, progress, catalog] = await Promise.all([
    heroImage(settings),
    registrationProgress(ctx.relatedIds, b.adultsCount || 1),
    offersOpen ? loadOfferCatalog(ctx) : Promise.resolve(null),
  ]);
  const firstName = (b.guest?.fullName || '').trim().split(/\s+/)[0] || '';
  const nights = nightsBetween(b.checkInDate, b.checkOutDate) || b.totalNights || 1;
  const adults = b.adultsCount || 1;
  const children = b.childrenCount || 0;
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

      <section className="mx-4 rounded-3xl border border-sand-200 bg-white p-4 shadow-sm" aria-label={t('home.reservation')}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-forest-600">{t('home.reference')}</p>
            <p className="font-mono text-base font-bold text-forest-950 break-all">{b.bookingReference}</p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900">{t(statusChipKey(ctx))}</span>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div className="col-span-2 flex items-start gap-2">
            <BedDouble className="mt-0.5 w-4 h-4 shrink-0 text-[#C5A059]" aria-hidden />
            <div>
              <dt className="sr-only">{t('home.room')}</dt>
              <dd className="font-semibold text-forest-950">
                {b.roomNumber ? `${b.roomName} · ${t('home.room')} ${b.roomNumber}` : <span className="font-normal text-forest-700">{b.roomName ? `${b.roomName} · ` : ''}{t('home.roomPending')}</span>}
              </dd>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <CalendarDays className="mt-0.5 w-4 h-4 shrink-0 text-[#C5A059]" aria-hidden />
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-forest-600">{t('home.checkIn')}</dt>
              <dd className="font-semibold text-forest-950">{formatDay(b.checkInDate, lang)}</dd>
              {property.checkInTime && <dd className="text-xs text-forest-700">{t('home.from', { time: property.checkInTime })}</dd>}
            </div>
          </div>
          <div className="flex items-start gap-2">
            <CalendarDays className="mt-0.5 w-4 h-4 shrink-0 text-[#C5A059]" aria-hidden />
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-forest-600">{t('home.checkOut')}</dt>
              <dd className="font-semibold text-forest-950">{formatDay(b.checkOutDate, lang)}</dd>
              {property.checkOutTime && <dd className="text-xs text-forest-700">{t('home.by', { time: property.checkOutTime })}</dd>}
            </div>
          </div>
          <div className="col-span-2 flex items-center gap-2 text-forest-800">
            <Users className="w-4 h-4 shrink-0 text-[#C5A059]" aria-hidden />
            <dt className="sr-only">{t('home.guests')}</dt>
            <dd>
              {adults === 1 ? t('home.adults.one') : t('home.adults.other', { n: adults })}
              {children > 0 ? ` · ${children === 1 ? t('home.children.one') : t('home.children.other', { n: children })}` : ''}
              {' · '}
              {nights === 1 ? t('home.nights.one') : t('home.nights.other', { n: nights })}
            </dd>
          </div>
        </dl>
        {ctx.caps.onlineCheckIn && (
          <Link
            href="/stay/check-in"
            className={`mt-3 flex min-h-[44px] items-center justify-between gap-2 rounded-2xl px-3 text-sm font-semibold ${
              allRegistered ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'
            }`}
          >
            <span className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4" aria-hidden />
              {t('home.registration', { done: progress.registered, total: progress.required })}
            </span>
            <ChevronRight className="w-4 h-4" aria-hidden />
          </Link>
        )}
      </section>

      <QuickActions
        actions={actions}
        contact={{ phone: property.phone, phoneSecondary: property.phoneSecondary, whatsapp: property.whatsapp, address: property.address }}
      />

      {catalog && <OfferCards catalog={catalog} t={t} pickupsOnly={!ctx.caps.allRides} />}
    </div>
  );
}
