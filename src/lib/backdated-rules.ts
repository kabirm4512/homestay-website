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

// ------------------------------------------------------------------ back-dated check-in / check-out
/**
 * Admins may record that a guest checked in or out earlier than now (the desk forgot to
 * press the button). A time within this window of "now" is just now: no reason needed.
 */
export const BACKDATE_TOLERANCE_MS = 10 * 60 * 1000;

/** The shortest reason accepted for a back-dated check-in or check-out. */
export const BACKDATE_REASON_MIN = 3;

/** True when `at` is later than `now` by more than the tolerance (never accepted). */
export function isFutureStamp(at: string | undefined | null, now: Date = new Date()): boolean {
  if (!at) return false;
  const t = new Date(at).getTime();
  return !Number.isNaN(t) && t - now.getTime() > BACKDATE_TOLERANCE_MS;
}

/** True when `at` is meaningfully earlier than `now` (more than the tolerance). */
export function isBackdatedStamp(at: string | undefined | null, now: Date = new Date()): boolean {
  if (!at) return false;
  const t = new Date(at).getTime();
  if (Number.isNaN(t)) return false;
  return now.getTime() - t > BACKDATE_TOLERANCE_MS;
}

/**
 * Why a back-dated check-in or check-out time cannot be used for this stay, or null.
 * Check-in: on or after the booked arrival day and before the booked departure day.
 * Check-out: after the guest checked in, not before the arrival day. Neither in the future.
 */
export function backdatedStampProblem(
  kind: 'check_in' | 'check_out',
  at: string | undefined | null,
  booking: Pick<CRMBooking, 'checkInDate' | 'checkOutDate' | 'checkedInAt'>,
  now: Date = new Date()
): string | null {
  const t = at ? new Date(at) : null;
  if (!t || Number.isNaN(t.getTime())) return 'Enter a valid date and time.';
  if (t.getTime() - now.getTime() > BACKDATE_TOLERANCE_MS) return 'The time cannot be in the future.';
  const day = todayInIST(t);
  if (kind === 'check_in') {
    if (day < booking.checkInDate) {
      return `This stay starts on ${booking.checkInDate}. To record an earlier arrival, change the booking dates first (Edit on the Bookings list).`;
    }
    if (day >= booking.checkOutDate) {
      return `This stay ends on ${booking.checkOutDate}. The check-in time must be before the departure day.`;
    }
    return null;
  }
  if (day < booking.checkInDate) return `The check-out time cannot be before the arrival day (${booking.checkInDate}).`;
  if (booking.checkedInAt) {
    const inAt = new Date(booking.checkedInAt);
    if (!Number.isNaN(inAt.getTime()) && t.getTime() <= inAt.getTime()) {
      return `The guest checked in at ${formatIST(inAt)}. The check-out time must be after that.`;
    }
  }
  return null;
}

/** "28 Oct 2026, 14:05" in India time (for messages and activity notes). */
export function formatIST(d: Date | string): string {
  const t = typeof d === 'string' ? new Date(d) : d;
  return t.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

/** A datetime-local value ("2026-10-28T14:05") read as India time, as an ISO timestamp. */
export function istLocalToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const t = new Date(`${local}:00+05:30`);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

/** An ISO timestamp as a datetime-local value in India time (for the date-time inputs). */
export function isoToIstLocal(iso: string | Date): string {
  const t = typeof iso === 'string' ? new Date(iso) : iso;
  const shifted = new Date(t.getTime() + 330 * 60 * 1000);
  return shifted.toISOString().slice(0, 16);
}
