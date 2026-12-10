import Link from 'next/link';
import { BedDouble, CalendarDays, ChevronRight, ClipboardCheck, Users } from 'lucide-react';
import type { StayContext } from '@/lib/server/stay/context';
import type { PropertyInfo } from '@/lib/server/stay/settings-repo';
import { statusChipKey } from '@/lib/server/stay/home';
import { formatDay } from '@/lib/stay/format';
import type { StayLang } from '@/lib/stay/i18n/t';
import { nightsBetween } from '@/lib/tariff-calculator';

/** The reservation card (Home and My Stay): reference, room, dates and times, guests, nights, status; the check-in pill when it applies. */
export default function ReservationCard({
  ctx,
  t,
  lang,
  property,
  progress,
}: {
  ctx: StayContext;
  t: (k: string, v?: Record<string, string | number>) => string;
  lang: StayLang;
  property: PropertyInfo;
  progress: { registered: number; required: number } | null;
}) {
  const b = ctx.booking;
  const nights = nightsBetween(b.checkInDate, b.checkOutDate) || b.totalNights || 1;
  const adults = b.adultsCount || 1;
  const children = b.childrenCount || 0;
  const allRegistered = progress ? progress.registered >= progress.required : false;
  return (
    <section className="rounded-3xl border border-sand-200 bg-white p-4 shadow-sm" aria-label={t('home.reservation')}>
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
      {progress && (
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
  );
}
