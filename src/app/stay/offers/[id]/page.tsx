import Image from 'next/image';
import Link from 'next/link';
import { Car, ChevronLeft, Gift, Sparkles } from 'lucide-react';
import OfferForm, { FormOffer } from '@/components/stay/OfferForm';
import RichText from '@/components/stay/RichText';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { loadOfferCatalog } from '@/lib/server/stay/offers';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { translate } from '@/lib/stay/i18n/t';
import { inr } from '@/lib/stay/format';
import { bookableDates } from '@/lib/stay/offers';

export const dynamic = 'force-dynamic';

/** Add-on detail: photos, description, terms and the booking form shaped by the item. */
export default async function OfferPage({ params, searchParams }: { params: { id: string }; searchParams: { destination?: string } }) {
  const ctx = await getStayContextForPage();
  if (!ctx) return null;
  const [lang, catalog] = await Promise.all([requestLang(), loadOfferCatalog(ctx)]);
  const t = (k: string, v?: Record<string, string | number>) => translate(dictionaryFor(lang), k, v);
  const celebration = catalog.celebrations.find((c) => c.id === params.id);
  const ride = catalog.rides.find((r) => r.id === params.id);
  const back = (
    <Link href="/stay" className="-ml-2 inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-forest-700">
      <ChevronLeft className="w-4 h-4" aria-hidden /> {t('offer.back')}
    </Link>
  );
  if (!celebration && !ride) {
    return (
      <div className="space-y-3 p-4">
        {back}
        <p className="rounded-2xl bg-white border border-sand-200 p-4 text-forest-800">
          {params.id.startsWith('ride_') && !ctx.caps.allRides && ctx.caps.phase !== 'departed' ? t('offer.checkInFirst') : t('offer.notAvailable')}
        </p>
      </div>
    );
  }

  const b = ctx.booking;
  const forLabel = b.roomNumber ? t('offer.room', { room: b.roomNumber }) : t('offer.yourBooking', { ref: b.bookingReference });
  const images = celebration ? celebration.images : ride!.images;
  const title = celebration ? celebration.title : ride!.label || t(`offers.ride.${ride!.tier}`);
  const description = celebration ? celebration.description : ride!.description;
  const terms = celebration ? celebration.terms : ride!.terms;
  const Icon = celebration ? (celebration.kind === 'celebration' ? Gift : Sparkles) : Car;
  const formOffer: FormOffer = celebration
    ? { kind: 'celebration', id: celebration.id, price: celebration.price, maxQuantity: celebration.maxQuantity, dates: [], unit: celebration.unit, nights: celebration.nights }
    : { kind: 'ride', tier: ride!.tier, routes: ride!.routes.map((r) => ({ id: r.id, title: r.title, prices: r.prices, dates: r.dates })), quoteDates: ride!.quoteDates };
  if (celebration && formOffer.kind === 'celebration' && celebration.unit !== 'per_night') {
    formOffer.dates = bookableDates({
      rule: 'nights',
      checkIn: b.checkInDate,
      checkOut: b.checkOutDate,
      today: ctx.today,
      now: Date.now(),
      leadHours: celebration.leadHours,
      slots: celebration.timeSlots,
    });
  }

  return (
    <div className="pb-6">
      {images.length > 0 ? (
        <div className="stay-scroll-x flex snap-x snap-mandatory overflow-x-auto" aria-roledescription="carousel">
          {images.map((src, i) => (
            <div key={src} className="relative aspect-[4/3] w-full shrink-0 snap-center bg-sand-100">
              <Image src={src} alt="" fill priority={i === 0} sizes="(max-width: 440px) 100vw, 440px" className="object-cover" />
            </div>
          ))}
        </div>
      ) : (
        <div className="aspect-[16/7] w-full bg-gradient-to-br from-sand-100 to-sand-200 flex items-center justify-center" aria-hidden>
          <Icon className="w-12 h-12 text-[#C5A059]" />
        </div>
      )}
      <div className="space-y-4 p-4">
        {back}
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest-950">{title}</h1>
          {celebration && (
            <p className="mt-1 text-lg">
              <span className="font-bold text-forest-900">{inr(celebration.price)}</span>
              {celebration.unit !== 'per_item' ? <span className="text-sm text-forest-700"> {t(`offers.unit.${celebration.unit}`)}</span> : null}
              {celebration.originalPrice ? <span className="ml-2 text-sm text-gray-500 line-through">{inr(celebration.originalPrice)}</span> : null}
              {catalog.gst.celebration > 0 ? <span className="ml-1 text-xs text-forest-600">{t('offer.plusGst')}</span> : null}
            </p>
          )}
          {ride && catalog.rides.length > 1 && (
            <nav aria-label={t('offer.vehicle')} className="stay-scroll-x mt-3 flex gap-2 overflow-x-auto">
              {catalog.rides.map((r) => (
                <Link
                  key={r.id}
                  href={`/stay/offers/${r.id}${searchParams.destination ? `?destination=${encodeURIComponent(searchParams.destination)}` : ''}`}
                  aria-current={r.id === ride.id ? 'page' : undefined}
                  className={`min-h-[44px] shrink-0 rounded-xl border px-3 text-sm font-semibold flex items-center ${
                    r.id === ride.id ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 bg-white text-forest-900'
                  }`}
                >
                  {r.label || t(`offers.ride.${r.tier}`)}
                </Link>
              ))}
            </nav>
          )}
        </div>
        {description && <RichText text={description} className="text-[15px] leading-relaxed text-forest-800" />}
        {terms && (
          <details className="rounded-2xl border border-sand-200 bg-white p-3">
            <summary className="min-h-[32px] cursor-pointer text-sm font-bold text-forest-900">{t('offer.terms')}</summary>
            <RichText text={terms} className="mt-2 text-sm text-forest-700" />
          </details>
        )}
        <OfferForm
          offer={formOffer}
          gstRate={celebration ? catalog.gst.celebration : catalog.gst.ride}
          forLabel={forLabel}
          initialDestination={typeof searchParams.destination === 'string' ? searchParams.destination.slice(0, 120) : undefined}
          canQuote={Boolean(ride && ctx.caps.allRides && ctx.caps.serviceRequests && ride.quoteDates.length > 0)}
        />
      </div>
    </div>
  );
}
