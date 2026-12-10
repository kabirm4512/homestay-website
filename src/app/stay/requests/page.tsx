import RequestPicker from '@/components/stay/RequestPicker';
import ClosedTab from '@/components/stay/ClosedTab';
import StatusChip from '@/components/stay/StatusChip';
import AutoRefresh from '@/components/stay/AutoRefresh';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getGuestAppSettings } from '@/lib/server/stay/settings-repo';
import { guestRequestView, listRequestsForBooking, MAX_OPEN_REQUESTS } from '@/lib/server/stay/requests';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { translate } from '@/lib/stay/i18n/t';
import { istClock } from '@/lib/stay/kitchen';
import { formatClock, formatDateTime } from '@/lib/stay/format';
import { REQUEST_GROUPS } from '@/lib/stay/settings';
import { REQUEST_TONES } from '@/lib/stay/status';

export const dynamic = 'force-dynamic';

/** Half-hour slots from about half an hour from now until 22:00 (India time). */
function laterToday(now: number): string[] {
  const { time } = istClock(now + 30 * 60 * 1000);
  const [h, m] = time.split(':').map(Number);
  const out: string[] = [];
  for (let mins = Math.ceil((h * 60 + m) / 30) * 30; mins <= 22 * 60; mins += 30) {
    out.push(`${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`);
  }
  return out;
}

/** Requests: housekeeping, maintenance and front desk, and the status of what was asked. */
export default async function RequestsPage() {
  const ctx = await getStayContextForPage();
  if (!ctx) return null;
  if (!ctx.caps.serviceRequests) return <ClosedTab tab="requests" />;
  const [lang, settings, rows] = await Promise.all([requestLang(), getGuestAppSettings(), listRequestsForBooking(ctx.relatedIds)]);
  const dict = dictionaryFor(lang) as Record<string, string>;
  const t = (k: string, v?: Record<string, string | number>) => translate(dict, k, v);
  const groups = REQUEST_GROUPS.map((g) => ({
    key: g,
    label: t(`rq.group.${g}`),
    types: settings.requestTypes
      .filter((ty) => ty.active && ty.group === g)
      .map((ty) => ({ id: ty.id, icon: ty.icon, group: ty.group, label: ty.label || t(`rq.${ty.builtin}`) })),
  })).filter((g) => g.types.length > 0);
  const mine = rows.map((r) => guestRequestView(r, settings.requestTypes, dict));
  const open = mine.filter((r) => r.status === 'received' || r.status === 'in_progress');
  const b = ctx.booking;

  return (
    <div className="space-y-5 px-4 pt-4 pb-[88px]">
      <AutoRefresh active={open.length > 0} />
      <div>
        <h1 className="font-serif text-2xl font-bold text-forest-950">{t('requests.title')}</h1>
        <p className="mt-1 text-sm text-forest-700">{t('requests.intro')}</p>
        {open.length >= MAX_OPEN_REQUESTS && <p className="mt-2 rounded-xl bg-amber-50 p-2 text-sm text-amber-900">{t('requests.tooMany', { n: MAX_OPEN_REQUESTS })}</p>}
      </div>
      <RequestPicker groups={groups} roomLabel={b.roomNumber ? `${b.roomNumber}` : b.bookingReference} laterSlots={laterToday(Date.now())} />

      <section className="space-y-2" aria-labelledby="rq-mine">
        <h2 id="rq-mine" className="font-serif text-xl font-bold text-forest-950">
          {t('requests.yours')}
        </h2>
        {mine.length === 0 ? (
          <p className="text-sm text-forest-700">{t('requests.none')}</p>
        ) : (
          <ul className="divide-y divide-sand-100 rounded-3xl border border-sand-200 bg-white">
            {mine.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-forest-950">{r.label}</p>
                  <p className="text-xs text-forest-600">
                    {formatDateTime(r.createdAt, lang)}
                    {r.scheduledFor !== 'now' ? ` · ${t('requests.at', { time: formatClock(r.scheduledFor, lang) })}` : ''}
                  </p>
                  {r.note && <p className="mt-0.5 text-sm text-forest-700">{r.note}</p>}
                  {r.status === 'declined' && r.declineReason && <p className="mt-0.5 text-sm text-rose-800">{t('requests.declinedReason', { reason: r.declineReason })}</p>}
                </div>
                <StatusChip tone={REQUEST_TONES[r.status]} label={t(`requestStatus.${r.status}`)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
