import type { CRMBooking } from '@/types/crm';
import { todayInIST } from '@/lib/tariff-calculator';

/**
 * Back-dated bookings: a stay whose check-in is before today (IST). Only admins enter or
 * change them, through the Bookings list (reason required, audited, no guest messages).
 * The database has the same rule (supabase/migrations/20261018000000_backdated_bookings.sql).
 */

type Stay = Pick<CRMBooking, 'checkInDate' | 'checkOutDate' | 'roomId'>;

export function isBackdatedStay(checkInDate: string, today = todayInIST()): boolean {
  return checkInDate < today;
}

/**
 * True when saving `after` over `before` writes history: a new booking starting before
 * today, a date moved from or into the past, or a past stay moved to another room.
 * Status-only changes (check-in, check-out, cancel) never count.
 */
export function changesPast(before: Stay | null, after: Stay, today = todayInIST()): boolean {
  if (!before) return after.checkInDate < today;
  if (after.checkInDate !== before.checkInDate && (before.checkInDate < today || after.checkInDate < today)) return true;
  if (after.checkOutDate !== before.checkOutDate && (before.checkOutDate < today || after.checkOutDate < today)) return true;
  if (after.roomId !== before.roomId && before.checkInDate < today) return true;
  return false;
}

/**
 * The night a checked-out stay actually freed its room: the check-out date, or the day the
 * guest left if that was earlier. (Check-out day itself is free for the next guest.)
 */
export function checkedOutUntil(b: Pick<CRMBooking, 'checkOutDate' | 'checkedOutAt'>): string {
  if (!b.checkedOutAt) return b.checkOutDate;
  const t = new Date(b.checkedOutAt);
  if (Number.isNaN(t.getTime())) return b.checkOutDate;
  const left = todayInIST(t);
  return left < b.checkOutDate ? left : b.checkOutDate;
}

/** The status a back-dated booking is entered with: the stay is over, or the guest is still in. */
export function backdatedStatus(checkOutDate: string, today = todayInIST()): 'checked_out' | 'checked_in' {
  return checkOutDate <= today ? 'checked_out' : 'checked_in';
}
