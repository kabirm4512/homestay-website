'use client';

import { useEffect, useMemo, useState } from 'react';
import { Printer, Receipt, X } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import type { CRMBooking } from '@/types/crm';
import { folioForBooking } from '@/lib/folio-links';
import { BILL_SECTIONS, BillSection, composeBill, SECTION_NAMES, stayBillSections } from '@/lib/bill-composer';
import { BillFormat, BillHeader, DEFAULT_BILL_FORMAT, isBillFormat, renderBillHtml } from '@/lib/bill-render';
import { printHtml } from '@/lib/print-html';

const inr = (n: number) => `₹${(Math.round(n * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/**
 * Print a bill at the desk: choose which parts to include (room, food, transfers, rentals,
 * celebrations and add-ons, other), combine a group's rooms, and print a 58 mm or 80 mm
 * receipt (or save it as a PDF from the print dialog). Figures come straight from the folio;
 * nothing is changed or saved.
 */
export default function PrintBillModal({ booking, onClose }: { booking: CRMBooking | null; onClose: () => void }) {
  const { bookings, folios, gstConfig } = useCRM();
  const [header, setHeader] = useState<BillHeader | null>(null);
  const [sections, setSections] = useState<BillSection[]>(BILL_SECTIONS);
  const [roomIds, setRoomIds] = useState<string[]>([]);
  const [format, setFormatState] = useState<BillFormat>(DEFAULT_BILL_FORMAT);
  // The desk's printer doesn't change: remember the roll width on this device.
  useEffect(() => {
    try {
      const saved = localStorage.getItem('savera_bill_format');
      if (isBillFormat(saved)) setFormatState(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const setFormat = (f: BillFormat) => {
    setFormatState(f);
    try {
      localStorage.setItem('savera_bill_format', f);
    } catch {
      /* storage unavailable */
    }
  };
  const [billTo, setBillTo] = useState('');
  const [showPending, setShowPending] = useState(true);
  const [showAccount, setShowAccount] = useState(true);

  const group = useMemo(() => {
    if (!booking) return [];
    const list = booking.groupId ? bookings.filter((b) => b.groupId === booking.groupId && b.bookingStatus !== 'cancelled') : [booking];
    return [...list].sort((a, b) => a.roomNumber - b.roomNumber);
  }, [booking, bookings]);

  useEffect(() => {
    if (!booking) return;
    setRoomIds([booking.id]);
    setSections(BILL_SECTIONS);
    setBillTo(booking.guest?.fullName || '');
  }, [booking]);

  useEffect(() => {
    if (!booking || header) return;
    let cancelled = false;
    fetch('/api/stay-admin/property', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => !cancelled && setHeader(j?.property || { name: '', address: '', phone: '' }))
      .catch(() => !cancelled && setHeader({ name: '', address: '', phone: '' }));
    return () => {
      cancelled = true;
    };
  }, [booking, header]);

  const stays = useMemo(() => group.filter((b) => roomIds.includes(b.id)).map((b) => ({ booking: b, folio: folioForBooking(folios, b) })), [group, roomIds, folios]);
  // What each section holds across the chosen rooms (to show amounts and grey out empty ones).
  const perSection = useMemo(() => {
    const out = Object.fromEntries(BILL_SECTIONS.map((s) => [s, { total: 0, lines: 0, pending: 0 }])) as Record<BillSection, { total: number; lines: number; pending: number }>;
    for (const s of stays) {
      const all = stayBillSections(s.folio, s.booking, gstConfig);
      for (const k of BILL_SECTIONS) {
        out[k].total += all[k].total;
        out[k].lines += all[k].lines.length;
        out[k].pending += all[k].pendingLines.length;
      }
    }
    return out;
  }, [stays, gstConfig]);
  const bill = useMemo(() => composeBill(stays, sections, gstConfig), [stays, sections, gstConfig]);
  const title = useMemo(() => {
    if (sections.length === BILL_SECTIONS.length || sections.length === 0) return 'Bill';
    if (sections.length === 1) return `${SECTION_NAMES[sections[0]]} bill`;
    if (!sections.includes('room')) return 'Services bill';
    return 'Bill';
  }, [sections]);
  const html = useMemo(
    () =>
      header
        ? renderBillHtml(bill, { format, header: { name: header.name || 'Bill', address: header.address, phone: header.phone }, title, billTo: billTo.trim() || undefined, showPending, showAccount })
        : '',
    [bill, format, header, title, billTo, showPending, showAccount]
  );

  if (!booking) return null;
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const field = 'w-full min-h-[40px] rounded-xl border border-sand-300 bg-white px-3 text-xs';

  return (
    <div className="fixed inset-0 z-[70] bg-forest-950/70 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-4xl rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[94vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Print bill"
      >
        <div className="bg-forest-950 text-white px-5 py-4 flex items-center justify-between">
          <div>
            <h3 className="font-serif font-bold text-lg flex items-center gap-2">
              <Receipt className="w-5 h-5 text-[#C5A059]" /> Print bill
            </h3>
            <p className="text-[11px] text-white/70">
              {booking.guest?.fullName} · {booking.bookingReference}
              {group.length > 1 ? ` · group of ${group.length} rooms` : ` · Room ${booking.roomNumber}`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid md:grid-cols-[320px_1fr]">
          <div className="p-4 space-y-4 text-xs text-forest-950 border-b md:border-b-0 md:border-r border-sand-200">
            <fieldset className="space-y-1.5">
              <legend className="font-bold mb-1">Include</legend>
              {BILL_SECTIONS.map((s) => {
                const info = perSection[s];
                const empty = info.lines === 0 && info.pending === 0 && !(s === 'room' && info.total !== 0);
                return (
                  <label key={s} className={`flex items-center justify-between gap-2 min-h-[36px] rounded-xl border px-2.5 ${empty ? 'border-sand-100 text-forest-400' : 'border-sand-200'}`}>
                    <span className="flex items-center gap-2">
                      <input type="checkbox" checked={sections.includes(s)} onChange={() => setSections((x) => toggle(x, s))} />
                      {SECTION_NAMES[s]}
                    </span>
                    <span className="font-mono">{empty ? '—' : inr(info.total)}</span>
                  </label>
                );
              })}
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setSections(BILL_SECTIONS)} className="underline font-semibold">
                  Everything
                </button>
                <button type="button" onClick={() => setSections(['room'])} className="underline font-semibold">
                  Room only
                </button>
                <button type="button" onClick={() => setSections(BILL_SECTIONS.filter((s) => s !== 'room'))} className="underline font-semibold">
                  Services only
                </button>
              </div>
            </fieldset>

            {group.length > 1 && (
              <fieldset className="space-y-1.5">
                <legend className="font-bold mb-1">Rooms</legend>
                <label className="flex items-center gap-2 min-h-[36px] font-semibold">
                  <input
                    type="checkbox"
                    checked={roomIds.length === group.length}
                    onChange={(e) => setRoomIds(e.target.checked ? group.map((b) => b.id) : [booking.id])}
                  />
                  Combine all {group.length} rooms of the group
                </label>
                {group.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 min-h-[32px] pl-5">
                    <input type="checkbox" checked={roomIds.includes(b.id)} onChange={() => setRoomIds((x) => (x.includes(b.id) && x.length === 1 ? x : toggle(x, b.id)))} />
                    Room {b.roomNumber} · {b.guest?.fullName}
                  </label>
                ))}
              </fieldset>
            )}

            <fieldset className="space-y-1.5">
              <legend className="font-bold mb-1">Receipt printer paper</legend>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['receipt58', '58 mm roll'],
                    ['receipt80', '80 mm roll'],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={format === v}
                    onClick={() => setFormat(v)}
                    className={`min-h-[40px] rounded-xl border font-bold ${format === v ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            <label className="block space-y-1">
              <span className="font-bold">Bill to</span>
              <input value={billTo} maxLength={120} onChange={(e) => setBillTo(e.target.value)} className={field} placeholder="Guest or company name" />
            </label>
            <label className="flex items-center gap-2 min-h-[32px]">
              <input type="checkbox" checked={showPending} onChange={(e) => setShowPending(e.target.checked)} /> List items awaiting confirmation (not billed)
            </label>
            <label className="flex items-center gap-2 min-h-[32px]">
              <input type="checkbox" checked={showAccount} onChange={(e) => setShowAccount(e.target.checked)} /> Show the whole stay’s balance on a partial bill
            </label>

            <div className="rounded-2xl bg-sand-50 border border-sand-200 p-3 space-y-1">
              <div className="flex justify-between"><span>Total</span><span className="font-mono font-bold">{inr(bill.total)}</span></div>
              <div className="flex justify-between text-emerald-700"><span>Paid</span><span className="font-mono">−{inr(bill.paid)}</span></div>
              <div className="flex justify-between font-bold"><span>{bill.balance > 0 ? 'Balance due' : 'Settled'}</span><span className="font-mono">{inr(Math.max(0, bill.balance))}</span></div>
              {bill.pendingTotal > 0 && <p className="text-amber-800">{inr(bill.pendingTotal)} awaiting confirmation is not included.</p>}
            </div>
          </div>

          <div className="bg-sand-100 p-3 min-h-[360px]">
            {html ? (
              <iframe title="Bill preview" srcDoc={html} className="mx-auto block h-full min-h-[520px] w-[360px] max-w-full rounded-lg" />
            ) : (
              <div className="h-full min-h-[360px] rounded-xl bg-white animate-pulse" aria-hidden />
            )}
          </div>
        </div>

        <div className="border-t border-sand-200 px-5 py-3 flex items-center justify-end gap-2">
          <span className="mr-auto text-[11px] text-forest-600">Prints only as much paper as the bill needs. For a PDF, choose “Save as PDF”.</span>
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-sand-300 font-bold text-xs">
            Close
          </button>
          <button
            type="button"
            disabled={!html || sections.length === 0}
            onClick={() => printHtml(html)}
            className="px-5 py-2.5 rounded-xl bg-forest-900 hover:bg-forest-800 text-white font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            <Printer className="w-4 h-4" /> Print
          </button>
        </div>
      </div>
    </div>
  );
}
