import type { NextResponse } from 'next/server';
import { createToken, verifyToken, readCookie, cookieOptions } from './tokens';
import { getBookingRow, BookingRow } from '../repos/bookings';
import { isStayLinkUsable } from '../stay/links';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';

/**
 * Guest session: proves the browser belongs to the guest of one booking. Issued after
 * booking reference + phone sign-in, or after scanning the in-room QR code (room token)
 * while that room has an active booking. Valid until two days after check-out.
 * A session opened from a private stay link (/s/<token>) carries the link id and lasts as
 * long as the link (check-out + 14 days); revoking the link ends it (src/lib/server/stay).
 */
export const GUEST_COOKIE = 'savera_guest';
const MAX_SECONDS = 30 * 24 * 60 * 60;

export interface GuestClaims extends Record<string, unknown> {
  t: 'guest';
  bid: string;
  /** Stay link id, for sessions opened from a stay link. */
  lid?: string;
}

export function issueGuestSession(
  response: NextResponse,
  bookingId: string,
  checkOut: string,
  opts: { daysAfterCheckOut?: number; linkId?: string } = {}
): void {
  const until = new Date(`${addCalendarDays(checkOut, opts.daysAfterCheckOut ?? 2)}T23:59:59+05:30`).getTime();
  const seconds = Math.max(3600, Math.min(MAX_SECONDS, Math.floor((until - Date.now()) / 1000)));
  const claims: GuestClaims = { t: 'guest', bid: bookingId, ...(opts.linkId ? { lid: opts.linkId } : {}) };
  response.cookies.set(GUEST_COOKIE, createToken(claims, seconds), cookieOptions(seconds));
}

/** The verified guest session claims, or null. */
export function readGuestClaims(cookieValue: string | null | undefined): GuestClaims | null {
  const claims = verifyToken<GuestClaims>(cookieValue);
  if (!claims || claims.t !== 'guest' || typeof claims.bid !== 'string') return null;
  return claims;
}

export function clearGuestSession(response: NextResponse): void {
  response.cookies.set(GUEST_COOKIE, '', { ...cookieOptions(0), maxAge: 0 });
}

/** The booking this browser is signed in to as a guest, if still valid. */
export async function getGuestBooking(request: Request): Promise<BookingRow | null> {
  const claims = verifyToken<GuestClaims>(readCookie(request, GUEST_COOKIE));
  if (!claims || claims.t !== 'guest' || typeof claims.bid !== 'string') return null;
  // A session opened from a stay link ends when the link is replaced or turned off.
  if (claims.lid && !(await isStayLinkUsable(claims.lid, claims.bid))) return null;
  const row = await getBookingRow(claims.bid);
  if (!row || row.status === 'cancelled') return null;
  const checkOut = typeof row.check_out === 'string' ? row.check_out.slice(0, 10) : row.check_out.toISOString().slice(0, 10);
  // An in-house guest keeps access until checked out, even past the booked check-out date.
  if (row.status !== 'checked_in' && addCalendarDays(checkOut, 2) < todayInIST()) return null;
  return row;
}
