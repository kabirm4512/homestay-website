'use client';

import { useEffect, useState } from 'react';
import { BellRing, Car, Clock, Gift, Printer, Sparkles, UtensilsCrossed } from 'lucide-react';
import Sheet from './Sheet';
import StatusChip from './StatusChip';
import { useLang, useT } from './I18n';
import { formatClock, formatDateTime, inr } from '@/lib/stay/format';
import { printHtml } from '@/lib/print-html';
import { BillFormat, BillHeader, DEFAULT_BILL_FORMAT, isBillFormat, renderBillHtml } from '@/lib/bill-render';
import type { ComposedBill } from '@/lib/bill-composer';
import type { ChipTone } from '@/lib/stay/status';

export interface TimelineView {
  id: string;
  kind: 'food' | 'celebration' | 'addon' | 'ride' | 'request';
  title: string;
  at: string;
  when?: string;
  amount: number | null;
  chipKey: string;
  tone: ChipTone;
  note?: string;
}

export interface BillLineView {
  id: string;
  title: string;
  amount: number;
  date: string;
}
export interface BillView {
  kind: 'room' | 'services';
  lines: BillLineView[];
  pending: BillLineView[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paid: number;
  balance: number;
}

const KIND_ICON = { food: UtensilsCrossed, celebration: Gift, addon: Sparkles, ride: Car, request: BellRing };

/** My Stay: the Orders timeline and the Room / Services bills (print or save as PDF). */
export default function MyStayView({
  initialView,
  timeline,
  bills,
  totalDue,
  printBills,
  billHeader,
}: {
  initialView: 'orders' | 'bill';
  timeline: TimelineView[];
  bills: BillView[];
  totalDue: number;
  /** The same folio figures, composed for printing (the desk's bill composer). */
  printBills: { room: ComposedBill; services: ComposedBill; both: ComposedBill };
  billHeader: BillHeader;
}) {
  const t = useT();
  const lang = useLang();
  const [view, setView] = useState(initialView);
  const [printOpen, setPrintOpen] = useState(false);
  const [paper, setPaper] = useState<BillFormat>(DEFAULT_BILL_FORMAT);
  useEffect(() => {
    try {
      const saved = localStorage.getItem('savera_bill_format');
      if (isBillFormat(saved)) setPaper(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const choosePaper = (f: BillFormat) => {
    setPaper(f);
    try {
      localStorage.setItem('savera_bill_format', f);
    } catch {
      /* storage unavailable */
    }
  };
  const TITLES = { room: 'Room bill', services: 'Services bill', both: 'Bill' } as const;
  const seg = (v: 'orders' | 'bill', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === v}
      onClick={() => setView(v)}
      className={`min-h-[44px] flex-1 rounded-xl text-sm font-bold ${view === v ? 'bg-white text-forest-950 shadow-sm' : 'text-forest-700'}`}
    >
      {label}
    </button>
  );
  const amountRow = (label: string, value: string, strong = false, tone = '') => (
    <div className={`flex justify-between ${strong ? 'pt-1 text-[15px] font-bold text-forest-950' : 'text-forest-700'} ${tone}`}>
      <span>{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex gap-1 rounded-2xl bg-sand-100 p-1" role="tablist" aria-label={t('me.title')}>
        {seg('orders', t('me.orders'))}
        {seg('bill', t('me.bill'))}
      </div>

      {view === 'orders' ? (
        timeline.length === 0 ? (
          <p className="rounded-2xl border border-sand-200 bg-white p-4 text-sm text-forest-700">{t('me.noOrders')}</p>
        ) : (
          <ul className="divide-y divide-sand-100 rounded-3xl border border-sand-200 bg-white" role="tabpanel">
            {timeline.map((item) => {
              const Icon = KIND_ICON[item.kind];
              return (
                <li key={item.id} className="flex items-start gap-3 px-4 py-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sand-100" aria-hidden>
                    <Icon className="h-4 w-4 text-[#C5A059]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-forest-600">{t(`me.kind.${item.kind}`)}</p>
                    <p className="font-semibold leading-snug text-forest-950 break-words">{item.title}</p>
                    <p className="text-xs text-forest-600">
                      {formatDateTime(item.at, lang)}
                      {item.kind === 'ride' && item.when ? ` · ${t('me.pickup', { when: formatDateTime(item.when, lang) })}` : ''}
                      {item.kind === 'request' && item.when && item.when !== 'now' ? ` · ${t('me.at', { time: formatClock(item.when, lang) })}` : ''}
                    </p>
                    {item.note && <p className="mt-0.5 text-xs text-rose-800">{item.note}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusChip tone={item.tone} label={t(item.chipKey)} />
                    {item.amount !== null && item.amount > 0 && <span className="font-mono text-sm font-bold text-forest-950">{inr(item.amount)}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : (
        <div className="space-y-3" role="tabpanel">
          {bills.map((bill) => (
            <section key={bill.kind} className="space-y-2 rounded-3xl border border-sand-200 bg-white p-4" aria-labelledby={`bill-${bill.kind}`}>
              <h2 id={`bill-${bill.kind}`} className="font-serif text-lg font-bold text-forest-950">
                {bill.kind === 'room' ? t('me.roomBill') : t('me.servicesBill')}
              </h2>
              {bill.lines.length === 0 && bill.pending.length === 0 ? (
                <p className="text-sm text-forest-600">{t('me.noCharges')}</p>
              ) : (
                <ul className="divide-y divide-sand-100 text-sm">
                  {bill.lines.map((l) => (
                    <li key={l.id} className="flex justify-between gap-3 py-2">
                      <span className="min-w-0 break-words text-forest-900">{l.title}</span>
                      <span className="shrink-0 font-mono font-semibold">{inr(l.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {bill.pending.length > 0 && (
                <div className="rounded-2xl bg-amber-50 p-3 text-sm">
                  <p className="flex items-center gap-1.5 font-bold text-amber-900">
                    <Clock className="h-4 w-4" aria-hidden /> {t('me.awaitingTitle')}
                  </p>
                  <ul className="mt-1 space-y-1">
                    {bill.pending.map((l) => (
                      <li key={l.id} className="flex justify-between gap-3 text-amber-900">
                        <span className="min-w-0 break-words">{l.title}</span>
                        <span className="shrink-0 font-mono">{inr(l.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="space-y-1 border-t border-sand-200 pt-2 text-sm">
                {amountRow(t('me.subtotal'), inr(bill.subtotal))}
                {bill.discount > 0 && amountRow(t('me.discount'), `−${inr(bill.discount)}`, false, 'text-emerald-700')}
                {bill.tax > 0 && amountRow(t('me.gst'), inr(bill.tax))}
                {amountRow(t('me.total'), inr(bill.total), true)}
                {amountRow(t('me.paid'), `−${inr(bill.paid)}`, false, 'text-emerald-700')}
                {amountRow(bill.balance > 0 ? t('me.balance') : t('me.settled'), inr(Math.max(0, bill.balance)), true, bill.balance > 0 ? 'text-rose-700' : 'text-emerald-700')}
              </div>
            </section>
          ))}
          <div className="flex items-center justify-between rounded-2xl bg-forest-950 px-4 py-3 text-white">
            <span className="text-sm font-semibold">{t('me.totalDue')}</span>
            <span className="font-mono text-lg font-bold">{inr(Math.max(0, totalDue))}</span>
          </div>
          <p className="text-xs text-forest-600">{t('me.paymentsNote')}</p>
          <button type="button" onClick={() => setPrintOpen(true)} className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-forest-900 text-[15px] font-bold text-forest-900">
            <Printer className="h-4 w-4" aria-hidden /> {t('me.print')}
          </button>
        </div>
      )}

      <Sheet open={printOpen} onClose={() => setPrintOpen(false)} title={t('me.printWhich')} closeLabel={t('common.close')}>
        <div className="space-y-4">
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-bold text-forest-900">{t('me.paper')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['receipt58', 'receipt80'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={paper === f}
                  onClick={() => choosePaper(f)}
                  className={`min-h-[44px] rounded-xl border text-sm font-bold ${paper === f ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 text-forest-900'}`}
                >
                  {f === 'receipt58' ? t('me.paper58') : t('me.paper80')}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-2">
            {(
              [
                ['room', t('me.roomBill')],
                ['services', t('me.servicesBill')],
                ['both', t('me.printBoth')],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setPrintOpen(false);
                  printHtml(renderBillHtml(printBills[k], { format: paper, header: billHeader, title: TITLES[k], showPending: true }));
                }}
                className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-sand-300 text-[15px] font-bold text-forest-900"
              >
                <Printer className="h-4 w-4" aria-hidden /> {label}
              </button>
            ))}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
