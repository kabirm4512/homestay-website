import crypto from 'crypto';
import type { CRMBooking, FolioPayment, GuestFolio, ManagerActivityLog, PaymentMethod } from '@/types/crm';
import { HttpError } from './http';
import type { StaffContext } from './auth/staff-session';
import { crmFromRow, getBookingRow } from './repos/bookings';
import { upsertRecord } from './repos/records';
import { getGstConfig } from './repos/settings';
import { audit } from './audit';
import { ensureFolioTx, withFolioLock } from './folio-store';
import { applyPaymentRules, assertCanRecordMoney } from './money-rules';
import { recalculateFolioTotals } from '@/lib/folio';
import { advanceNote, advanceProblem } from '@/lib/booking-advance';
import { todayInIST } from '@/lib/tariff-calculator';

export interface BookingAdvanceInput {
  amount: number;
  paymentMethod: PaymentMethod;
  transactionReference?: string;
  note?: string;
  signOffConfirmed: boolean;
}

/** A desk booking saves its bill a moment after the booking; until then, don't open a second one. */
const NEW_BOOKING_GRACE_MS = 2 * 60 * 1000;

/**
 * Manager: record an advance (or, for a guest in-house, a part payment) on a booking that
 * already exists. It is an ordinary collection on the booking's bill, signed with the
 * manager's account and the server time, so it shows on the bill, in the day's collections
 * and in that manager's cash book (cash in hand). An activity-log entry is written too.
 */
export async function recordBookingAdvance(
  bookingId: string,
  input: BookingAdvanceInput,
  staff: StaffContext,
  ip?: string
): Promise<{ folio: GuestFolio; payment: FolioPayment; activity: ManagerActivityLog }> {
  assertCanRecordMoney(staff, 'collection');
  if (input.signOffConfirmed !== true) throw new HttpError(400, 'Please tick the confirmation to sign this advance.', 'SIGN_OFF_REQUIRED');

  const row = await getBookingRow(bookingId);
  if (!row || row.kind !== 'crm' || row.deleted_at) throw new HttpError(404, 'Booking not found.');
  const booking: CRMBooking = crmFromRow(row);
  const problem = advanceProblem(booking, todayInIST());
  if (problem) throw new HttpError(409, problem, 'ADVANCE_NOT_ALLOWED');
  const isNew = Date.now() - new Date(row.created_at).getTime() < NEW_BOOKING_GRACE_MS;

  const gst = await getGstConfig();
  const actor = `staff:${staff.id}`;
  const paymentId = `pay-${crypto.randomUUID()}`;

  return withFolioLock(booking.id, async (tx, current) => {
    if (!current && isNew) {
      throw new HttpError(409, 'This booking’s bill is still being saved. Try again in a few seconds.', 'BILL_NOT_SAVED');
    }
    const base = await ensureFolioTx(tx, current, booking, actor);
    if (base.status === 'void') {
      throw new HttpError(409, 'An admin voided this booking’s bill. Ask an admin before recording money on it.', 'FOLIO_VOID');
    }

    const draft = {
      id: paymentId,
      folioId: base.id,
      kind: 'payment',
      amount: input.amount,
      paymentMethod: input.paymentMethod,
      transactionReference: input.transactionReference?.trim() || undefined,
      receiptNotes: advanceNote(booking, input.note),
      signOffConfirmed: true,
    } as FolioPayment;
    // The shared money rules sign it: manager only, server time, amount and method checked.
    const payments = applyPaymentRules(base, { ...base, payments: [draft, ...base.payments] }, staff);
    const saved = recalculateFolioTotals(base, base.charges, payments, gst);
    const payment = saved.payments.find((p) => p.id === paymentId);
    if (!payment) throw new HttpError(500, 'The advance could not be recorded. Please try again.');

    await upsertRecord('folios', saved, actor, tx);

    const activity: ManagerActivityLog = {
      id: `log-${crypto.randomUUID()}`,
      timestamp: payment.signedOffAt || new Date().toISOString(),
      managerId: staff.id,
      managerName: staff.fullName,
      action: 'advance_received',
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      roomNumber: booking.roomNumber,
      guestName: booking.guest?.fullName || base.guestName || 'Guest',
      amount: payment.amount,
      paymentMethod: payment.paymentMethod,
      notes: payment.receiptNotes,
    };
    await upsertRecord('activityLogs', activity, actor, tx);
    await audit({ actor, action: 'advance_recorded', entity: 'folios', entityId: saved.id, before: current, after: saved, ip }, tx);
    return { folio: saved, payment, activity };
  });
}
