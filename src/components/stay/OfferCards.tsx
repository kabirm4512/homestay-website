import Image from 'next/image';
import Link from 'next/link';
import { Car, Gift, Sparkles } from 'lucide-react';
import type { OfferCatalog } from '@/lib/server/stay/offers';
import { inr } from '@/lib/stay/format';

/** Home: "Celebrate your stay", "Room extras & more" and "Cabs & transfers" grids (server-rendered). */
export default function OfferCards({ catalog, t, pickupsOnly }: { catalog: OfferCatalog; t: (k: string, v?: Record<string, string | number>) => string; pickupsOnly: boolean }) {
  const gstNote = (rate: number) => (rate > 0 ? ` ${t('offer.plusGst')}` : '');
  const card = 'group overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-sm flex flex-col';
  const thumb = (src: string | undefined, Icon: typeof Gift) =>
    src ? (
      <div className="relative aspect-[4/3] w-full bg-sand-100">
        <Image src={src} alt="" fill sizes="(max-width: 440px) 50vw, 210px" className="object-cover" />
      </div>
    ) : (
      <div className="aspect-[4/3] w-full bg-gradient-to-br from-sand-100 to-sand-200 flex items-center justify-center" aria-hidden>
        <Icon className="w-9 h-9 text-[#C5A059]" />
      </div>
    );
  return (
    <>
      {[
        { key: 'celebrate', items: catalog.celebrations.filter((c) => c.kind === 'celebration'), Icon: Gift },
        { key: 'extras', items: catalog.celebrations.filter((c) => c.kind !== 'celebration'), Icon: Sparkles },
      ].map(({ key, items, Icon }) =>
        items.length > 0 ? (
          <section key={key} className="px-4 space-y-3" aria-labelledby={`offers-${key}`}>
            <h2 id={`offers-${key}`} className="font-serif text-xl font-bold text-forest-950">
              {t(`offers.${key}`)}
            </h2>
            <ul className="grid grid-cols-2 gap-3">
              {items.map((c) => (
                <li key={c.id}>
                  <Link href={`/stay/offers/${c.id}`} className={card}>
                    {thumb(c.images[0], Icon)}
                    <div className="p-3 space-y-1">
                      <p className="text-[14px] font-bold leading-snug text-forest-950">{c.title}</p>
                      <p className="text-sm">
                        <span className="font-bold text-forest-900">{inr(c.price)}</span>
                        {c.unit !== 'per_item' ? <span className="text-xs text-forest-700"> {t(`offers.unit.${c.unit}`)}</span> : null}
                        {c.originalPrice ? <span className="ml-1.5 text-xs text-gray-500 line-through">{inr(c.originalPrice)}</span> : null}
                        <span className="text-[11px] text-forest-600">{gstNote(catalog.gst.celebration)}</span>
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null
      )}
      {catalog.rides.length > 0 && (
        <section className="px-4 space-y-3" aria-labelledby="offers-rides">
          <h2 id="offers-rides" className="font-serif text-xl font-bold text-forest-950">
            {t('offers.rides')}
          </h2>
          {pickupsOnly && <p className="text-sm text-forest-700">{t('offers.pickupsOnly')}</p>}
          <ul className="grid grid-cols-2 gap-3">
            {catalog.rides.map((r) => (
              <li key={r.id}>
                <Link href={`/stay/offers/${r.id}`} className={card}>
                  {thumb(r.images[0], Car)}
                  <div className="p-3 space-y-1">
                    <p className="text-[14px] font-bold leading-snug text-forest-950">{r.label || t(`offers.ride.${r.tier}`)}</p>
                    <p className="text-sm text-forest-800">
                      {r.fromPrice !== null ? t('offers.from', { price: inr(r.fromPrice) }) : t('offers.priceOnRequest')}
                      <span className="text-[11px] text-forest-600">{r.fromPrice !== null ? gstNote(catalog.gst.ride) : ''}</span>
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
