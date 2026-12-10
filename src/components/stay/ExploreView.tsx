'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Car, Clock, ExternalLink, MapPin, Mountain, Navigation, ShoppingBag, UtensilsCrossed, Pill } from 'lucide-react';
import Sheet from './Sheet';
import { useT } from './I18n';
import RichText from './RichText';
import type { PlaceCategory } from '@/lib/stay/settings';

export interface ExplorePlace {
  id: string;
  name: string;
  category: PlaceCategory;
  photos: string[];
  description: string;
  lat: number | null;
  lng: number | null;
  distanceNote: string;
  bestTime: string;
}

const CATEGORY_ICONS: Record<PlaceCategory, typeof Mountain> = { sightseeing: Mountain, food: UtensilsCrossed, shopping: ShoppingBag, essentials: Pill };

const mapsSearchUrl = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/**
 * Explore: category chips and photo cards; a card opens a bottom sheet with the photo,
 * description, distance from the property, best time, a map (Maps Embed when a key is set,
 * otherwise a static card), "Open in Maps" and "Ask for a cab here".
 */
export default function ExploreView({
  places,
  propertyName,
  mapsEmbedKey,
  cabHref,
}: {
  places: ExplorePlace[];
  propertyName: string;
  mapsEmbedKey: string;
  /** Where "Ask for a cab here" goes (a ride offer); null when cabs to places can't be booked yet. */
  cabHref: string | null;
}) {
  const t = useT();
  const [category, setCategory] = useState<PlaceCategory | 'all'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const categories = useMemo(() => (['sightseeing', 'food', 'shopping', 'essentials'] as PlaceCategory[]).filter((c) => places.some((p) => p.category === c)), [places]);
  const shown = category === 'all' ? places : places.filter((p) => p.category === category);
  const open = places.find((p) => p.id === openId) || null;

  if (places.length === 0) {
    return <p className="rounded-2xl border border-sand-200 bg-white p-4 text-forest-800">{t('explore.empty')}</p>;
  }

  const chip = (key: PlaceCategory | 'all', label: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={category === key}
      onClick={() => setCategory(key)}
      className={`min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-semibold ${category === key ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 bg-white text-forest-900'}`}
    >
      {label}
    </button>
  );

  return (
    <>
      {categories.length > 1 && (
        <div className="stay-scroll-x -mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label={t('explore.title')}>
          {chip('all', t('explore.all'))}
          {categories.map((c) => chip(c, t(`explore.cat.${c}`)))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="text-sm text-forest-700">{t('explore.emptyCategory')}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3">
          {shown.map((p) => {
            const Icon = CATEGORY_ICONS[p.category];
            return (
              <li key={p.id}>
                <button type="button" onClick={() => setOpenId(p.id)} className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-sand-200 bg-white text-left shadow-sm">
                  {p.photos[0] ? (
                    <div className="relative aspect-[4/3] w-full bg-sand-100">
                      <Image src={p.photos[0]} alt="" fill sizes="(max-width: 440px) 50vw, 210px" className="object-cover" />
                    </div>
                  ) : (
                    <div className="flex aspect-[4/3] w-full items-center justify-center bg-gradient-to-br from-sand-100 to-sand-200" aria-hidden>
                      <Icon className="h-9 w-9 text-[#C5A059]" />
                    </div>
                  )}
                  <span className="flex flex-1 flex-col gap-0.5 p-3">
                    <span className="font-semibold leading-snug text-forest-950">{p.name}</span>
                    {p.distanceNote && <span className="text-xs text-forest-600">{p.distanceNote}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet open={Boolean(open)} onClose={() => setOpenId(null)} title={open?.name || t('explore.details')} closeLabel={t('common.close')}>
        {open && (
          <div className="space-y-4">
            {open.photos.length > 0 && (
              <div className="stay-scroll-x -mx-5 flex snap-x gap-2 overflow-x-auto px-5">
                {open.photos.map((src, i) => (
                  <div key={src} className="relative aspect-[4/3] w-[85%] shrink-0 snap-center overflow-hidden rounded-2xl bg-sand-100">
                    <Image src={src} alt={i === 0 ? open.name : ''} fill sizes="380px" className="object-cover" />
                  </div>
                ))}
              </div>
            )}
            {open.description && <RichText text={open.description} className="text-[15px] leading-relaxed text-forest-800" />}
            {(open.distanceNote || open.bestTime) && (
              <dl className="space-y-2 rounded-2xl bg-sand-50 p-3 text-sm">
                {open.distanceNote && (
                  <div className="flex gap-2">
                    <Navigation className="mt-0.5 h-4 w-4 shrink-0 text-[#C5A059]" aria-hidden />
                    <div>
                      <dt className="font-bold text-forest-900">{t('explore.fromProperty', { property: propertyName })}</dt>
                      <dd className="text-forest-800">{open.distanceNote}</dd>
                    </div>
                  </div>
                )}
                {open.bestTime && (
                  <div className="flex gap-2">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#C5A059]" aria-hidden />
                    <div>
                      <dt className="font-bold text-forest-900">{t('explore.bestTime')}</dt>
                      <dd className="text-forest-800">{open.bestTime}</dd>
                    </div>
                  </div>
                )}
              </dl>
            )}
            {open.lat !== null && open.lng !== null ? (
              mapsEmbedKey ? (
                <iframe
                  title={t('explore.map', { name: open.name })}
                  src={`https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(mapsEmbedKey)}&q=${open.lat},${open.lng}&zoom=14`}
                  loading="lazy"
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="aspect-[4/3] w-full rounded-2xl border border-sand-200"
                />
              ) : (
                <div className="flex items-center gap-3 rounded-2xl border border-sand-200 bg-white p-4">
                  <MapPin className="h-8 w-8 shrink-0 text-[#C85A32]" aria-hidden />
                  <div className="min-w-0 text-sm">
                    <p className="font-bold text-forest-950">{open.name}</p>
                    <p className="text-forest-600">
                      {open.lat.toFixed(4)}, {open.lng.toFixed(4)}
                    </p>
                  </div>
                </div>
              )
            ) : (
              <p className="rounded-2xl border border-sand-200 bg-white p-3 text-sm text-forest-700">{t('explore.noMap')}</p>
            )}
            <div className="grid gap-2">
              {open.lat !== null && open.lng !== null && (
                <a
                  href={mapsSearchUrl(open.lat, open.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-forest-900 text-[15px] font-bold text-forest-900"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden /> {t('explore.openInMaps')}
                </a>
              )}
              {cabHref ? (
                <Link
                  href={`${cabHref}?destination=${encodeURIComponent(open.name)}`}
                  className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-forest-900 text-[15px] font-bold text-white"
                >
                  <Car className="h-4 w-4" aria-hidden /> {t('explore.askCab')}
                </Link>
              ) : (
                <p className="text-center text-xs text-forest-600">{t('explore.cabAfterCheckIn')}</p>
              )}
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}
