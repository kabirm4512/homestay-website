'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Minus, Plus } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import { useErrorText, useLang, useT } from './I18n';
import { stayApi } from '@/lib/stay/api';
import { formatClock, formatDay, inr } from '@/lib/stay/format';
import type { DateChoice } from '@/lib/stay/offers';
import type { AddonUnit } from '@/lib/addon-catalog';

export type FormOffer =
  | { kind: 'celebration'; id: string; price: number; maxQuantity: number; dates: DateChoice[]; unit: AddonUnit; nights: string[] }
  | {
      kind: 'ride';
      tier: 'wagonr' | 'sedan' | 'suv';
      routes: { id: string; title: string; prices: Record<string, number>; dates: DateChoice[] }[];
      quoteDates: DateChoice[];
    };

const QUOTE = '__quote__';

/**
 * The booking form of an add-on: option (route), date chips within the stay, time-slot chips,
 * quantity and a note; the room is filled in from the booking. The server prices it again
 * and the line waits for staff confirmation.
 */
export default function OfferForm({
  offer,
  gstRate,
  forLabel,
  initialDestination,
  canQuote,
}: {
  offer: FormOffer;
  gstRate: number;
  forLabel: string;
  initialDestination?: string;
  canQuote: boolean;
}) {
  const t = useT();
  const lang = useLang();
  const errorText = useErrorText();
  const router = useRouter();
  const { showToast } = useCRM();
  const [routeId, setRouteId] = useState<string>(() => {
    if (offer.kind !== 'ride') return '';
    if (initialDestination && canQuote) return QUOTE;
    return offer.routes[0]?.id || (canQuote ? QUOTE : '');
  });
  const [destination, setDestination] = useState(initialDestination || '');
  const dates: DateChoice[] = useMemo(() => {
    if (offer.kind === 'celebration') return offer.dates;
    if (routeId === QUOTE) return offer.quoteDates;
    return offer.routes.find((r) => r.id === routeId)?.dates || [];
  }, [offer, routeId]);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Per-night add-ons (e.g. a room heater): every night left is chosen to start with.
  const perNight = offer.kind === 'celebration' && offer.unit === 'per_night';
  const [nights, setNights] = useState<string[]>(() => (offer.kind === 'celebration' && offer.unit === 'per_night' ? offer.nights : []));
  const toggleNight = (n: string) => setNights((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort()));

  const chosenDate = dates.find((d) => d.date === date) ? date : dates[0]?.date || '';
  const slots = dates.find((d) => d.date === chosenDate)?.slots || [];
  const chosenTime = slots.includes(time) ? time : '';
  const isQuote = offer.kind === 'ride' && routeId === QUOTE;
  const route = offer.kind === 'ride' ? offer.routes.find((r) => r.id === routeId) : undefined;
  const unit = offer.kind === 'celebration' ? offer.price : route ? route.prices[chosenDate] ?? Object.values(route.prices)[0] ?? 0 : 0;
  const amount = unit * (perNight ? nights.length : offer.kind === 'celebration' ? quantity : 1);
  const ready = perNight
    ? nights.length > 0
    : Boolean(chosenDate && chosenTime && (!isQuote || destination.trim().length >= 2) && (offer.kind === 'celebration' || isQuote || route));

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const body = perNight
      ? { kind: 'addon_nights', offerId: offer.kind === 'celebration' ? offer.id : '', nights, note: note.trim() || undefined }
      : offer.kind === 'celebration'
        ? { kind: 'celebration', offerId: offer.id, date: chosenDate, time: chosenTime, quantity, note: note.trim() || undefined }
        : isQuote
        ? { kind: 'ride_quote', tier: offer.tier, date: chosenDate, time: chosenTime, destination: destination.trim(), note: note.trim() || undefined }
        : { kind: 'ride', tier: offer.tier, routeId, date: chosenDate, time: chosenTime, note: note.trim() || undefined };
    const r = await stayApi('/api/stay/addons', { method: 'POST', body });
    setBusy(false);
    if (!r.ok) {
      showToast(errorText(r.json?.code, r.status), 'error');
      return;
    }
    showToast(isQuote ? t('offer.quoteSent') : t('offer.requested'));
    router.push('/stay/me');
    router.refresh();
  };

  const chip = (active: boolean) =>
    `min-h-[44px] shrink-0 rounded-xl border px-3 text-sm font-semibold ${active ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 bg-white text-forest-900'}`;
  const field = 'w-full min-h-[48px] rounded-xl border border-sand-300 bg-white px-3 text-[15px] text-forest-950';

  return (
    <div className="space-y-5">
      {offer.kind === 'ride' && (
        <div className="space-y-2">
          <label htmlFor="offer-route" className="block text-sm font-bold text-forest-900">
            {t('offer.route')}
          </label>
          <select id="offer-route" value={routeId} onChange={(e) => setRouteId(e.target.value)} className={field}>
            {offer.routes.map((r) => {
              const p = r.prices[r.dates[0]?.date] ?? Object.values(r.prices)[0];
              return (
                <option key={r.id} value={r.id}>
                  {r.title}
                  {p ? ` · ${inr(p)}` : ''}
                </option>
              );
            })}
            {canQuote && <option value={QUOTE}>{t('offer.sightseeing')}</option>}
          </select>
          {isQuote && (
            <>
              <label htmlFor="offer-destination" className="block pt-1 text-sm font-bold text-forest-900">
                {t('offer.destination')}
              </label>
              <input
                id="offer-destination"
                value={destination}
                maxLength={120}
                onChange={(e) => setDestination(e.target.value)}
                placeholder={t('offer.destinationPlaceholder')}
                className={field}
              />
              <p className="text-sm text-forest-700">{t('offer.quoteNote')}</p>
            </>
          )}
        </div>
      )}

      {perNight ? (
        offer.kind === 'celebration' && offer.nights.length === 0 ? (
          <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{t('offer.noNights')}</p>
        ) : (
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-forest-900">{t('offer.nights')}</legend>
            <p className="text-sm text-forest-700">{t('offer.nightsHint')}</p>
            <div className="grid grid-cols-2 gap-2">
              {offer.kind === 'celebration' &&
                offer.nights.map((n) => (
                  <button key={n} type="button" aria-pressed={nights.includes(n)} onClick={() => toggleNight(n)} className={chip(nights.includes(n))}>
                    {t('offer.nightOf', { day: formatDay(n, lang) })}
                  </button>
                ))}
            </div>
          </fieldset>
        )
      ) : dates.length === 0 ? (
        <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{t('offer.noDates')}</p>
      ) : (
        <>
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-forest-900">{t('offer.date')}</legend>
            <div className="stay-scroll-x -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {dates.map((d) => (
                <button key={d.date} type="button" aria-pressed={d.date === chosenDate} onClick={() => setDate(d.date)} className={chip(d.date === chosenDate)}>
                  {formatDay(d.date, lang)}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-forest-900">{t('offer.time')}</legend>
            <div className="grid grid-cols-3 gap-2">
              {slots.map((s) => (
                <button key={s} type="button" aria-pressed={s === chosenTime} onClick={() => setTime(s)} className={chip(s === chosenTime)}>
                  {formatClock(s, lang)}
                </button>
              ))}
            </div>
          </fieldset>
        </>
      )}

      {offer.kind === 'celebration' && !perNight && offer.maxQuantity > 1 && (
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-forest-900">{t('offer.quantity')}</span>
          <div className="flex items-center gap-1 rounded-xl border border-sand-300 bg-white">
            <button type="button" aria-label={t('offer.decrease')} onClick={() => setQuantity((q) => Math.max(1, q - 1))} className="flex h-11 w-11 items-center justify-center">
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-6 text-center font-bold" aria-live="polite">
              {quantity}
            </span>
            <button type="button" aria-label={t('offer.increase')} onClick={() => setQuantity((q) => Math.min(offer.maxQuantity, q + 1))} className="flex h-11 w-11 items-center justify-center">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <label htmlFor="offer-note" className="block text-sm font-bold text-forest-900">
          {t('offer.note')}
        </label>
        <textarea id="offer-note" value={note} maxLength={300} rows={2} onChange={(e) => setNote(e.target.value)} placeholder={t('offer.notePlaceholder')} className={`${field} py-2`} />
      </div>

      <div className="rounded-2xl border border-sand-200 bg-white p-3 text-sm space-y-1">
        <div className="flex justify-between text-forest-700">
          <span>{t('offer.for')}</span>
          <span className="font-semibold text-forest-950">{forLabel}</span>
        </div>
        {perNight && nights.length > 0 && (
          <div className="flex justify-between text-forest-700">
            <span>{t('offer.nightsCount', { n: nights.length })}</span>
            <span className="font-semibold text-forest-950">
              {inr(unit)} × {nights.length}
            </span>
          </div>
        )}
        {!isQuote && (
          <div className="flex justify-between text-base">
            <span className="font-bold text-forest-900">{t('offer.total')}</span>
            <span className="font-bold text-forest-950">
              {inr(amount)}
              {gstRate > 0 ? <span className="ml-1 text-xs font-semibold text-forest-600">{t('offer.plusGst')}</span> : null}
            </span>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={!ready || busy}
        onClick={() => void submit()}
        className="w-full min-h-[52px] rounded-2xl bg-forest-900 px-4 text-[15px] font-bold text-white disabled:opacity-50"
      >
        {busy ? t('offer.sending') : isQuote ? t('offer.submitQuote') : t('offer.submit')}
      </button>
      {!isQuote && <p className="text-center text-xs text-forest-600">{t('offer.awaiting')}</p>}
    </div>
  );
}
