import { cache } from 'react';
import type { CRMBooking } from '@/types/crm';
import type { Booking } from '@/types';
import { getSql } from '../db';
import { HttpError } from '../http';
import { readCookie } from '../auth/tokens';
import { GUEST_COOKIE, readGuestClaims } from '../auth/guest-session';
import { BookingRow, crmFromRow, getBookingRow, rowToGuestBooking } from '../repos/bookings';
import { isStayLinkUsable } from './links';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { capabilitiesFor, StayCapabilities, stayPhase, StayStatus } from '@/lib/stay/phase';

/**
 * Who is using the stay app, for which booking, and what they may do right now.
 *
 * The guest session cookie is the existing one (savera_guest): from a stay link, from
 * Booking ID + mobile sign-in, or from the in-room QR. A website request resolves to the
 * desk booking made from it once a room is assigned, so a link sent before arrival keeps
 * working through the stay. Every stay API checks `caps` before it writes.
 */

export interface StayContext {
  /** The booking id in the session cookie. */
  sessionBookingId: string;
  /** Set when the session was opened from a stay link. */
  linkId?: string;
  /** The booking the app shows (front-desk shape). Contains staff-only fields: never send it whole. */
  booking: CRMBooking;
  kind: 'web' | 'crm';
  /** This booking and the website request it came from (or the desk booking made from it). */
  relatedIds: string[];
  status: StayStatus;
  caps: StayCapabilities;
  today: string;
}

const asDate = (v: string | Date) => (typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10));

function webStatus(status: string): StayStatus {
  if (status === 'cancelled') return 'cancelled';
  if (status === 'completed') return 'checked_out';
  if (status === 'confirmed') return 'confirmed';
  return 'hold'; // a request the desk has not confirmed yet
}

/** The desk booking made from a website request, if any (an in-house one first). */
async function deskBookingFor(webId: string): Promise<BookingRow | null> {
  const sql = getSql();
  const rows = await sql<BookingRow[]>`
    select * from pms.bookings
    where kind = 'crm' and linked_booking_id = ${webId} and status <> 'cancelled' and deleted_at is null
    order by (status = 'checked_in') desc, (status in ('confirmed', 'hold')) desc, check_in asc, created_at asc
    limit 1`;
  return rows[0] || null;
}

export async function loadStayContext(cookieValue: string | null | undefined): Promise<StayContext | null> {
  const claims = readGuestClaims(cookieValue);
  if (!claims) return null;
  const row = await getBookingRow(claims.bid);
  if (!row) return null;
  const today = todayInIST();

  if (claims.lid) {
    if (!(await isStayLinkUsable(claims.lid, row.id))) return null;
  } else if (row.status !== 'checked_in' && addCalendarDays(asDate(row.check_out), 2) < today) {
    // Sign-in and QR sessions: the existing rule (until two days after check-out).
    return null;
  }

  let booking: CRMBooking;
  let status: StayStatus;
  let kind: 'web' | 'crm' = row.kind;
  const relatedIds = [row.id];
  if (row.kind === 'web') {
    const desk = await deskBookingFor(row.id);
    if (desk) {
      booking = crmFromRow(desk);
      status = desk.status as StayStatus;
      kind = 'crm';
      relatedIds.push(desk.id);
    } else {
      booking = rowToGuestBooking(row);
      status = webStatus(row.status);
      booking = { ...booking, bookingStatus: status };
      const web = row.data as Booking;
      if (web?.room_name) booking.roomName = web.room_name;
    }
  } else {
    booking = crmFromRow(row);
    status = row.status as StayStatus;
    if (booking.sourceBookingId) relatedIds.push(booking.sourceBookingId);
  }
  if (row.deleted_at) status = 'cancelled';

  const caps = capabilitiesFor(stayPhase({ status, checkIn: booking.checkInDate, checkOut: booking.checkOutDate, today }), status);
  return {
    sessionBookingId: row.id,
    ...(claims.lid ? { linkId: claims.lid } : {}),
    booking,
    kind,
    relatedIds,
    status,
    caps,
    today,
  };
}

export function getStayContext(request: Request): Promise<StayContext | null> {
  return loadStayContext(readCookie(request, GUEST_COOKIE));
}

/** For server components: one lookup per request. */
export const getStayContextForPage = cache(async (): Promise<StayContext | null> => {
  const { cookies } = await import('next/headers');
  return loadStayContext(cookies().get(GUEST_COOKIE)?.value);
});

export async function requireStay(request: Request): Promise<StayContext> {
  const ctx = await getStayContext(request);
  if (!ctx) throw new HttpError(401, 'Please open your stay link again.', 'STAY_AUTH_REQUIRED');
  return ctx;
}

type CapabilityKey = Exclude<keyof StayCapabilities, 'phase' | 'closedReason' | 'tabs'>;

/** Refuses a request the current phase does not allow (same rules as the screens). */
export function requireCap(ctx: StayContext, key: CapabilityKey): void {
  if (!ctx.caps[key]) {
    throw new HttpError(403, 'This is not available at this stage of your stay.', 'NOT_AVAILABLE_NOW');
  }
}

/** The actor recorded in the audit log for guest writes. */
export function stayActor(ctx: StayContext): string {
  return `guest:${ctx.sessionBookingId}`;
}
