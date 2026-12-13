'use client';

import React, { useState } from 'react';
import { AlertCircle, Banknote, Building, CreditCard, IndianRupee, ShieldCheck, Smartphone, X } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import type { CRMBooking, GuestFolio, PaymentMethod } from '@/types/crm';
import { advanceFromBill } from '@/lib/booking-advance';

const METHODS: { id: PaymentMethod; label: string; icon: React.ElementType }[] = [
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'bank_transfer', label: 'Bank', icon: Building },
  { id: 'card', label: 'Card', icon: CreditCard },
];
const METHOD_WORD: Record<PaymentMethod, string> = { upi: 'UPI', cash: 'cash', bank_transfer: 'bank transfer', card: 'card' };
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Front desk: a manager records an advance received after the booking was made (or a part
 * payment while the guest is in-house). The server signs it with the manager's account and
 * the server time; it goes on the bill and into that manager's cash book.
 */
export default function RecordAdvanceModal({ booking, folio, onClose }: { booking: CRMBooking; folio: GuestFolio | null; onClose: () => void }) {
  const { recordBookingAdvance, currentUser } = useCRM();
  const inHouse = booking.bookingStatus === 'checked_in';
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [signOff, setSignOff] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const billTotal = folio ? folio.netPayable : booking.totalRoomAmount;
  const paid = folio ? folio.totalPaid : advanceFromBill(null, booking);
  const due = folio ? folio.balanceDue : Math.max(0, billTotal - paid);
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  const extra = Math.round((value - due) * 100) / 100;
  const title = inHouse ? 'Record payment' : 'Record advance';
  const field = 'w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white';

  const submit = async () => {
    if (!(value > 0)) return setError('Enter the amount received.');
    if (!signOff) return setError('Tick the confirmation to sign this amount.');
    setError(null);
    setSaving(true);
    const done = await recordBookingAdvance(booking.id, {
      amount: value,
      paymentMethod: method,
      transactionReference: method === 'cash' ? undefined : reference.trim() || undefined,
      note: note.trim() || undefined,
      signOffConfirmed: true,
    });
    setSaving(false);
    if (done) onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] bg-forest-950/70 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[94vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="bg-emerald-700 text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center">
              <IndianRupee className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-serif font-bold text-lg">{title}</h3>
              <p className="text-[11px] text-white/80">
                {booking.guest.fullName} · #{booking.bookingReference} · Room {booking.roomNumber}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs text-forest-950">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-sand-50 border border-sand-200 p-2">
              <span className="block text-[10px] uppercase font-bold text-forest-600">Bill</span>
              <span className="font-mono font-bold">{rupees(billTotal)}</span>
            </div>
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2">
              <span className="block text-[10px] uppercase font-bold text-emerald-800">Paid so far</span>
              <span className="font-mono font-bold text-emerald-900">{rupees(paid)}</span>
            </div>
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-2">
              <span className="block text-[10px] uppercase font-bold text-rose-800">Balance due</span>
              <span className="font-mono font-bold text-rose-900">{rupees(due)}</span>
            </div>
          </div>

          <label className="space-y-1 block">
            <span className="font-bold block">Amount received (₹)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setSignOff(false);
              }}
              className={`${field} font-mono text-sm font-bold`}
            />
          </label>
          {due > 0 && (
            <button
              type="button"
              onClick={() => {
                setAmount(String(due));
                setSignOff(false);
              }}
              className="min-h-[36px] px-3 rounded-full border border-emerald-300 bg-emerald-50 text-emerald-900 font-bold text-[11px]"
            >
              Full balance {rupees(due)}
            </button>
          )}

          <div className="space-y-1">
            <span className="font-bold block">Paid by</span>
            <div className="grid grid-cols-4 gap-1.5">
              {METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={method === m.id}
                  onClick={() => {
                    setMethod(m.id);
                    setSignOff(false);
                  }}
                  className={`min-h-[48px] rounded-xl border font-bold flex flex-col items-center justify-center gap-0.5 ${
                    method === m.id ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-sand-50 text-forest-800 border-sand-200 hover:bg-sand-100'
                  }`}
                >
                  <m.icon className="w-4 h-4" />
                  <span className="text-[10px]">{m.label}</span>
                </button>
              ))}
            </div>
          </div>

          {method !== 'cash' && (
            <label className="space-y-1 block">
              <span className="font-bold block">Reference (UTR / transaction id) — optional</span>
              <input value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} className={`${field} font-mono`} />
            </label>
          )}

          <label className="space-y-1 block">
            <span className="font-bold block">Note — optional</span>
            <input value={note} maxLength={300} placeholder="e.g. paid by the guest's brother" onChange={(e) => setNote(e.target.value)} className={field} />
          </label>

          {value > 0 && extra > 0.009 && (
            <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-900 flex gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              This is {rupees(extra)} more than the balance due. The extra shows on the bill as credit owed to the guest.
            </p>
          )}
          {booking.groupId && <p className="text-[11px] text-forest-600">This is a group booking. The amount goes on room {booking.roomNumber}&apos;s bill.</p>}

          {value > 0 && (
            <label className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <input type="checkbox" checked={signOff} onChange={(e) => setSignOff(e.target.checked)} className="mt-0.5" />
              <span className="text-emerald-950">
                <ShieldCheck className="w-3.5 h-3.5 inline mr-1 text-emerald-700" />
                I, <strong>{currentUser?.fullName}</strong>, confirm I received <strong>{rupees(value)}</strong> by {METHOD_WORD[method]}. Signed with my account and the server time; it counts in my cash book.
              </span>
            </label>
          )}

          {error && (
            <p className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-rose-800 flex gap-1.5" role="alert">
              <AlertCircle className="w-4 h-4 shrink-0" /> {error}
            </p>
          )}
        </div>

        <div className="border-t border-sand-200 px-5 py-3 flex justify-end gap-2 shrink-0">
          <button type="button" onClick={onClose} className="min-h-[44px] px-4 py-2.5 rounded-xl border border-sand-300 font-bold text-xs">
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !(value > 0) || !signOff}
            onClick={() => void submit()}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs disabled:opacity-50"
          >
            {saving ? 'Saving…' : value > 0 ? `Record ${rupees(value)}` : title}
          </button>
        </div>
      </div>
    </div>
  );
}
