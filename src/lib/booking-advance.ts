import type { CRMBooking, GuestFolio, StaffRole } from '@/types/crm';
import { paymentEffect } from './folio';
import { roundMoney } from './gst';

/**
 * Advances recorded after a booking exists (front desk). An advance is an ordinary signed
 * collection on the booking's bill: it counts towards what the guest has paid, in the day's
 * collections, and in the recording manager's cash book.
 */

/** Only a manager account records money (admins review and void). */
export function canRecordAdvance(role: StaffRole | undefined | null): boolean {
  return role === 'manager';
}

/**
 * Why an advance cannot be recorded on this booking now, or null if it can.
 * Allowed for confirmed stays that have not ended, and for guests in-house (a part payment).
 */
export function advanceProblem(booking: Pick<CRMBooking, 'bookingStatus' | 'checkOutDate'>, today: string): string | null {
  if (booking.bookingStatus === 'checked_in') return null;
  if (booking.bookingStatus === 'confirmed') {
    return booking.checkOutDate >= today ? null : 'This stay has already ended. Record the payment from the bill on the Bookings list.';
  }
  if (booking.bookingStatus === 'hold') return 'Confirm this booking before recording an advance.';
  if (booking.bookingStatus === 'checked_out') return 'The guest has checked out. Record the payment from the bill on the Bookings list.';
  return 'An advance can only be recorded on a confirmed or in-house booking.';
}

/**
 * What the guest paid before arriving, from the bill: live payments collected before the
 * check-in time (all of them while the guest has not arrived), refunds deducted.
 * Without a bill, the amount entered on the booking form.
 */
export function advanceFromBill(folio: GuestFolio | null | undefined, booking: Pick<CRMBooking, 'checkedInAt' | 'advancePaid'>): number {
  if (!folio) return booking.advancePaid || 0;
  const cutoff = booking.checkedInAt || '';
  const before = folio.payments.filter((p) => !cutoff || (p.collectedAt || '') < cutoff);
  return Math.max(0, roundMoney(before.reduce((s, p) => s + paymentEffect(p), 0)));
}

/** The note kept on the collection (shown in the cash book and on the bill). */
export function advanceNote(booking: Pick<CRMBooking, 'bookingStatus' | 'bookingReference'>, note?: string): string {
  const what = booking.bookingStatus === 'checked_in' ? 'Part payment' : 'Advance';
  return [`${what} for booking ${booking.bookingReference}`, (note || '').trim()].filter(Boolean).join(' · ').slice(0, 500);
}
