'use client';

import React, { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import type { MealPlan } from '@/types/crm';
import { addCalendarDays, nightsBetween, todayInIST } from '@/lib/tariff-calculator';
import { backdatedStatus } from '@/lib/backdated-rules';

/**
 * Admin: enter a stay that started before today (walk-in or phone guest recorded late).
 * Booking only: no advance (a manager records collections) and nothing is sent to the guest.
 */
export default function BackdatedBookingForm({ onClose }: { onClose: () => void }) {
  const { rooms, calculateDynamicTariff, createBackdatedBooking, showToast } = useCRM();
  const today = todayInIST();
  const yesterday = addCalendarDays(today, -1);
  const sortedRooms = useMemo(() => [...rooms].sort((a, b) => a.roomNumber - b.roomNumber), [rooms]);
  const [f, setF] = useState({
    roomId: sortedRooms[0]?.id || '',
    checkInDate: yesterday,
    checkOutDate: today,
    mealPlan: 'CP' as MealPlan,
    adultsCount: 2,
    childrenCount: 0,
    rate: '' as string,
    guestName: '',
    guestPhone: '',
    idType: 'Aadhaar Card',
    idNumber: '',
    reason: '',
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const nights = nightsBetween(f.checkInDate, f.checkOutDate) ?? 0;
  const tariff = useMemo(() => {
    if (!f.roomId || nights < 1) return null;
    try {
      return calculateDynamicTariff(f.roomId, f.checkInDate, f.checkOutDate, f.mealPlan, f.adultsCount, f.childrenCount);
    } catch {
      return null;
    }
  }, [calculateDynamicTariff, f.roomId, f.checkInDate, f.checkOutDate, f.mealPlan, f.adultsCount, f.childrenCount, nights]);
  const liveRate = tariff ? Math.round(tariff.baseAmount / Math.max(1, tariff.nights)) : null;
  const rate = f.rate === '' ? liveRate ?? 0 : Math.max(0, Number(f.rate) || 0);
  const extras = tariff ? tariff.extraAdultsCharge + tariff.extraChildrenCharge : 0;
  const total = rate * Math.max(0, nights) + extras;
  const status = nights >= 1 ? backdatedStatus(f.checkOutDate, today) : null;

  const problem =
    !f.roomId ? 'Choose a room.'
    : f.checkInDate >= today ? 'Check-in must be before today (use the tape chart for today and later).'
    : nights < 1 ? 'Check-out must be after check-in.'
    : nights > 60 ? 'A stay can be at most 60 nights.'
    : f.guestName.trim().length < 2 ? 'Enter the guest’s name.'
    : f.guestPhone.replace(/\D/g, '').length < 10 ? 'Enter the guest’s mobile number.'
    : status === 'checked_in' && !f.idNumber.trim() ? 'The guest is still in-house: enter their ID number.'
    : f.reason.trim().length < 3 ? 'Give a reason (e.g. walk-in on 12 Oct, entered late).'
    : null;

  const save = async () => {
    if (problem) {
      showToast(problem, 'error');
      return;
    }
    setSaving(true);
    const done = await createBackdatedBooking({
      reason: f.reason.trim(),
      roomId: f.roomId,
      checkInDate: f.checkInDate,
      checkOutDate: f.checkOutDate,
      mealPlan: f.mealPlan,
      adultsCount: f.adultsCount,
      childrenCount: f.childrenCount,
      roomRatePerNight: rate,
      extraAdultsCount: tariff?.extraAdultsCount || 0,
      extraAdultChargePerNight: tariff?.extraAdultRate || 0,
      extraChildrenCount: tariff?.extraChildrenCount || 0,
      extraChildChargePerNight: tariff?.extraChildRate || 0,
      guestName: f.guestName.trim(),
      guestPhone: f.guestPhone.trim(),
      idType: f.idType,
      idNumber: f.idNumber.trim() || undefined,
    });
    setSaving(false);
    if (done) onClose();
  };

  const field = 'px-2 py-1.5 rounded-lg border border-sand-300 bg-white';
  const label = 'flex flex-col gap-1 font-semibold text-forest-700';
  return (
    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-xs space-y-3">
      <p className="font-bold text-forest-950 flex items-center gap-1.5">
        <History className="w-4 h-4" /> Add a past booking (admin)
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <label className={label}>Room
          <select value={f.roomId} onChange={(e) => set({ roomId: e.target.value })} className={field}>
            {sortedRooms.map((r) => (
              <option key={r.id} value={r.id}>{r.roomNumber} · {r.name}</option>
            ))}
          </select>
        </label>
        <label className={label}>Check-in
          <input type="date" value={f.checkInDate} max={yesterday} onChange={(e) => set({ checkInDate: e.target.value })} className={field} />
        </label>
        <label className={label}>Check-out
          <input type="date" value={f.checkOutDate} min={addCalendarDays(f.checkInDate, 1) || undefined} onChange={(e) => set({ checkOutDate: e.target.value })} className={field} />
        </label>
        <label className={label}>Meal plan
          <select value={f.mealPlan} onChange={(e) => set({ mealPlan: e.target.value as MealPlan })} className={field}>
            <option value="EP">EP (room only)</option>
            <option value="CP">CP (breakfast)</option>
            <option value="MAP">MAP (breakfast + dinner)</option>
            <option value="AP">AP (all meals)</option>
          </select>
        </label>
        <label className={label}>Adults
          <input type="number" min={1} max={20} value={f.adultsCount} onChange={(e) => set({ adultsCount: Math.max(1, Number(e.target.value) || 1) })} className={field} />
        </label>
        <label className={label}>Children
          <input type="number" min={0} max={20} value={f.childrenCount} onChange={(e) => set({ childrenCount: Math.max(0, Number(e.target.value) || 0) })} className={field} />
        </label>
        <label className={label}>Rate / night (₹)
          <input type="number" min={0} value={f.rate} placeholder={liveRate !== null ? String(liveRate) : 'Enter rate'} onChange={(e) => set({ rate: e.target.value })} className={field} />
        </label>
        <label className={label}>Guest phone
          <input value={f.guestPhone} onChange={(e) => set({ guestPhone: e.target.value })} inputMode="tel" className={field} />
        </label>
        <label className={`${label} col-span-2`}>Guest name
          <input value={f.guestName} onChange={(e) => set({ guestName: e.target.value })} className={field} />
        </label>
        <label className={label}>ID type
          <select value={f.idType} onChange={(e) => set({ idType: e.target.value })} className={field}>
            {['Aadhaar Card', 'Passport', 'Driving Licence', 'Voter ID', 'PAN Card'].map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className={label}>ID number{status === 'checked_in' ? ' *' : ''}
          <input value={f.idNumber} onChange={(e) => set({ idNumber: e.target.value })} className={field} />
        </label>
        <label className={`${label} col-span-2 sm:col-span-4`}>Reason (required)
          <input value={f.reason} onChange={(e) => set({ reason: e.target.value })} placeholder="e.g. phone guest, stayed 12–14 Oct, not entered at the time" className={field} />
        </label>
      </div>
      <p className="text-forest-800">
        {nights >= 1 ? (
          <>
            {nights} night{nights > 1 ? 's' : ''} · room total ₹{Math.round(total).toLocaleString('en-IN')}
            {extras > 0 ? ` (incl. ₹${Math.round(extras).toLocaleString('en-IN')} extra guests)` : ''} · saved as{' '}
            <strong>{status === 'checked_out' ? 'checked out (stay over)' : 'checked in (guest still here)'}</strong>
          </>
        ) : (
          'Choose the dates.'
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <button disabled={saving} onClick={() => void save()} className="px-3 py-2 rounded-lg bg-[#25479E] text-white font-bold disabled:opacity-60">
          {saving ? 'Saving…' : 'Save past booking'}
        </button>
        <button onClick={onClose} className="px-3 py-2 rounded-lg border border-sand-300 font-bold bg-white">Close</button>
      </div>
      <p className="text-[11px] text-forest-700">
        The room is checked against other bookings, holds and guests who stayed in it on those nights. The bill gets the room charges only:
        any money the guest paid is recorded by a manager as a collection. Nothing is sent to the guest. The entry, with your reason, is kept in the audit log.
      </p>
    </div>
  );
}
