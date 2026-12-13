import { describe, expect, it } from 'vitest';
import { DEFAULT_GST_CONFIG } from '@/lib/gst';
import { recalculateFolioTotals } from '@/lib/folio';
import { applyPaymentRules } from '@/lib/server/money-rules';
import { advanceFromBill, advanceNote, advanceProblem, canRecordAdvance } from '@/lib/booking-advance';
import type { FolioCharge, FolioPayment, GuestFolio } from '@/types/crm';

const manager = { id: 'm1', email: 'm@x', fullName: 'Pema', role: 'manager' as const, mustChangePassword: false };
const admin = { id: 'a1', email: 'a@x', fullName: 'Owner', role: 'admin' as const, mustChangePassword: false };
const today = '2026-12-13';
const pay = (o: Partial<FolioPayment>): FolioPayment => ({ id: `p-${Math.random()}`, folioId: 'f', amount: 1000, paymentMethod: 'upi', collectedAt: '2026-12-01T05:00:00Z', ...o });
const room: FolioCharge = { id: 'c1', folioId: 'f', category: 'room_tariff', chargeStatus: 'posted', title: 'Room', amount: 25200, postedAt: '2026-12-01T05:00:00Z', taxAmount: 0 };
const folio = (o: Partial<GuestFolio> = {}): GuestFolio => ({
  id: 'f', bookingId: 'b1', guestId: 'g', guestName: 'Monalisa', roomNumber: 101, roomName: 'R101', folioNumber: 'F1', status: 'open',
  totalRoomCharges: 0, totalFbCharges: 0, totalAddonCharges: 0, totalTax: 0, discountAmount: 0, netPayable: 0, totalPaid: 0, balanceDue: 0,
  charges: [room], payments: [], ...o,
});

describe('who can record an advance, and on which bookings', () => {
  it('managers only (admins review and void)', () => {
    expect(canRecordAdvance('manager')).toBe(true);
    expect(canRecordAdvance('admin')).toBe(false);
    expect(canRecordAdvance('kitchen_staff')).toBe(false);
    expect(canRecordAdvance(undefined)).toBe(false);
  });

  it('confirmed stays that have not ended, and guests in-house', () => {
    expect(advanceProblem({ bookingStatus: 'confirmed', checkOutDate: '2027-01-22' }, today)).toBeNull();
    expect(advanceProblem({ bookingStatus: 'confirmed', checkOutDate: today }, today)).toBeNull();
    expect(advanceProblem({ bookingStatus: 'checked_in', checkOutDate: '2026-12-10' }, today)).toBeNull();
    expect(advanceProblem({ bookingStatus: 'confirmed', checkOutDate: '2026-12-12' }, today)).toMatch(/already ended/);
    expect(advanceProblem({ bookingStatus: 'hold', checkOutDate: '2027-01-22' }, today)).toMatch(/Confirm/);
    expect(advanceProblem({ bookingStatus: 'checked_out', checkOutDate: '2026-12-12' }, today)).toMatch(/checked out/);
    expect(advanceProblem({ bookingStatus: 'cancelled', checkOutDate: '2027-01-22' }, today)).not.toBeNull();
  });
});

describe('the advance shown for a booking comes from the bill', () => {
  it('before arrival: every live payment, refunds deducted, voided ones ignored', () => {
    const f = folio({ payments: [pay({ amount: 5000 }), pay({ amount: 2000 }), pay({ amount: 500, kind: 'refund' }), pay({ amount: 9000, voidedAt: '2026-12-02T00:00:00Z' })] });
    expect(advanceFromBill(f, { advancePaid: 0 })).toBe(6500);
  });

  it('after check-in: only what was paid before the guest arrived', () => {
    const f = folio({ payments: [pay({ amount: 5000, collectedAt: '2026-12-01T05:00:00Z' }), pay({ amount: 3000, collectedAt: '2026-12-14T09:00:00Z' })] });
    expect(advanceFromBill(f, { checkedInAt: '2026-12-13T08:00:00Z' })).toBe(5000);
  });

  it('a payment recorded later shows even though the booking was saved with no advance', () => {
    expect(advanceFromBill(folio({ payments: [pay({ amount: 4000 })] }), { advancePaid: 0 })).toBe(4000);
  });

  it('no bill yet: the amount typed on the booking form', () => {
    expect(advanceFromBill(null, { advancePaid: 2500 })).toBe(2500);
    expect(advanceFromBill(undefined, {})).toBe(0);
  });

  it('the note says what it was for', () => {
    expect(advanceNote({ bookingStatus: 'confirmed', bookingReference: 'SH-2K2701004' }, '  paid by brother ')).toBe('Advance for booking SH-2K2701004 · paid by brother');
    expect(advanceNote({ bookingStatus: 'checked_in', bookingReference: 'SH-1' })).toBe('Part payment for booking SH-1');
  });
});

describe('recording an advance after the booking was made', () => {
  const draft = { id: 'pay-new', folioId: 'f', kind: 'payment', amount: 5000, paymentMethod: 'upi', transactionReference: 'UTR123', receiptNotes: 'Advance for booking SH-1', signOffConfirmed: true } as FolioPayment;
  const now = new Date('2026-12-13T08:20:00Z');

  it('is signed with the manager’s account and the server time (this is what the cash book counts)', () => {
    const before = recalculateFolioTotals(folio(), [room], [], DEFAULT_GST_CONFIG);
    const payments = applyPaymentRules(before, { ...before, payments: [{ ...draft, collectedAt: '2020-01-01T00:00:00Z', signedOffById: 'someone-else' }, ...before.payments] }, manager, now);
    const p = payments.find((x) => x.id === 'pay-new')!;
    expect(p).toMatchObject({ amount: 5000, paymentMethod: 'upi', transactionReference: 'UTR123', signedOffById: 'm1', signedOffByName: 'Pema', collectedById: 'm1' });
    expect(p.collectedAt).toBe(now.toISOString());
    expect(p.signedOffAt).toBe(now.toISOString());
    const after = recalculateFolioTotals(before, before.charges, payments, DEFAULT_GST_CONFIG);
    expect(after.totalPaid).toBe(5000);
    expect(after.balanceDue).toBe(20200);
    expect(advanceFromBill(after, {})).toBe(5000);
  });

  it('keeps advances already on the bill', () => {
    const existing = pay({ id: 'p-old', amount: 3000, signedOffById: 'm1' });
    const before = recalculateFolioTotals(folio({ payments: [existing] }), [room], [existing], DEFAULT_GST_CONFIG);
    const payments = applyPaymentRules(before, { ...before, payments: [draft, ...before.payments] }, manager, now);
    expect(payments.map((p) => p.id).sort()).toEqual(['p-old', 'pay-new']);
    expect(recalculateFolioTotals(before, before.charges, payments, DEFAULT_GST_CONFIG).totalPaid).toBe(8000);
  });

  it('is refused for an admin and without the sign-off', () => {
    const before = folio();
    expect(() => applyPaymentRules(before, { ...before, payments: [draft] }, admin, now)).toThrow(/manager/);
    expect(() => applyPaymentRules(before, { ...before, payments: [{ ...draft, signOffConfirmed: false }] }, manager, now)).toThrow(/confirmation/);
  });
});
