import { MessageCircle, Phone } from 'lucide-react';
import MyStayView, { BillView } from '@/components/stay/MyStayView';
import ReservationCard from '@/components/stay/ReservationCard';
import ClosedTab from '@/components/stay/ClosedTab';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getGuestAppSettings, getPropertyInfo } from '@/lib/server/stay/settings-repo';
import { registrationProgress } from '@/lib/server/stay/registrations-progress';
import { loadTimeline } from '@/lib/server/stay/timeline';
import { folioForGuest } from '@/lib/server/guest-services';
import { getGstConfig } from '@/lib/server/repos/settings';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { translate } from '@/lib/stay/i18n/t';
import { composeBill, renderBillHtml, SERVICE_SECTIONS, BILL_SECTIONS } from '@/lib/bill-composer';
import { splitGuestBills, GuestBill } from '@/lib/guest-bills';
import { telHref, waHref } from '@/lib/contact-format';

export const dynamic = 'force-dynamic';

const billView = (bill: GuestBill): BillView => ({
  kind: bill.kind,
  lines: bill.lines.filter((l) => !l.pending).map(({ id, title, amount, date }) => ({ id, title, amount, date })),
  pending: bill.lines.filter((l) => l.pending).map(({ id, title, amount, date }) => ({ id, title, amount, date })),
  subtotal: bill.subtotal,
  discount: bill.discount,
  tax: bill.tax,
  total: bill.total,
  paid: bill.paid,
  balance: bill.balance,
});

/** My Stay: reservation summary, then Orders (timeline) and Bill; read-only after departure. */
export default async function MyStayPage({ searchParams }: { searchParams: { view?: string } }) {
  const ctx = await getStayContextForPage();
  if (!ctx) return null;
  if (!ctx.caps.myStay) return <ClosedTab tab="me" />;
  const [lang, settings, property, gst] = await Promise.all([requestLang(), getGuestAppSettings(), getPropertyInfo(), getGstConfig()]);
  const dict = dictionaryFor(lang) as Record<string, string>;
  const t = (k: string, v?: Record<string, string | number>) => translate(dict, k, v);
  const b = ctx.booking;
  const [timeline, folio, progress] = await Promise.all([
    loadTimeline(ctx.relatedIds, settings.requestTypes, dict),
    ctx.kind === 'crm' ? folioForGuest(b) : Promise.resolve(null),
    registrationProgress(ctx.relatedIds, b.adultsCount || 1),
  ]);
  const { room, services, totalDue } = splitGuestBills(folio, b, gst);
  // Print pages come from the same folio figures (the desk's bill composer).
  const stays = [{ booking: b, folio }];
  const header = { name: property.name, address: property.address, phone: property.phone };
  const page = (sections: typeof BILL_SECTIONS, title: string) => renderBillHtml(composeBill(stays, sections, gst), { format: 'a4', header, title, showPending: true });
  const printPages = {
    room: page(['room'], 'Room bill'),
    services: page(SERVICE_SECTIONS, 'Services bill'),
    both: page(BILL_SECTIONS, 'Bill'),
  };
  const departed = ctx.caps.phase === 'departed';

  return (
    <div className="space-y-4 px-4 pt-4 pb-[88px]">
      <h1 className="font-serif text-2xl font-bold text-forest-950">{t('me.title')}</h1>
      {departed && <p className="rounded-2xl bg-sand-100 p-3 text-sm text-forest-800">{t('me.readOnly')}</p>}
      <ReservationCard ctx={ctx} t={t} lang={lang} property={property} progress={ctx.caps.onlineCheckIn ? progress : null} />
      <MyStayView initialView={searchParams.view === 'bill' ? 'bill' : 'orders'} timeline={timeline} bills={[billView(room), billView(services)]} totalDue={totalDue} printPages={printPages} />
      <section className="space-y-2" aria-labelledby="me-contact">
        <h2 id="me-contact" className="font-serif text-lg font-bold text-forest-950">
          {t('me.contact')}
        </h2>
        <div className="grid grid-cols-2 gap-2">
          <a href={telHref(property.phone)} className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-sand-300 bg-white text-sm font-bold text-forest-900">
            <Phone className="h-4 w-4" aria-hidden /> {t('contact.call')}
          </a>
          <a href={waHref(property.whatsapp)} target="_blank" rel="noopener noreferrer" className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-sand-300 bg-white text-sm font-bold text-forest-900">
            <MessageCircle className="h-4 w-4" aria-hidden /> {t('contact.whatsapp')}
          </a>
        </div>
      </section>
    </div>
  );
}
