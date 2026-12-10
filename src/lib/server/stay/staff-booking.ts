import type { Booking } from '@/types';
import type { CRMBooking } from '@/types/crm';
import { getSql } from '../db';
import { HttpError } from '../http';
import { BookingRow, crmFromRow, getBookingRow, webFromRow } from '../repos/bookings';

/**
 * A booking as the staff side of the guest app sees it: front-desk bookings and website
 * requests alike, with the ids that belong to the same stay (a website request and the desk
 * booking made from it).
 */
export interface StaffStayBooking {
  id: string;
  kind: 'web' | 'crm';
  status: string;
  reference: string;
  guestName: string;
  guestPhone: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  roomNumber: number;
  relatedIds: string[];
  deleted: boolean;
}

const asDate = (v: string | Date) => (typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10));

export async function staffStayBooking(bookingId: string): Promise<StaffStayBooking> {
  const row: BookingRow | null = await getBookingRow(bookingId);
  if (!row) throw new HttpError(404, 'Booking not found.');
  const relatedIds = [row.id];
  if (row.kind === 'crm') {
    const b: CRMBooking = crmFromRow(row);
    if (b.sourceBookingId) relatedIds.push(b.sourceBookingId);
    return {
      id: row.id,
      kind: 'crm',
      status: row.status,
      reference: row.reference,
      guestName: b.guest?.fullName || 'Guest',
      guestPhone: b.guest?.whatsappNumber || b.guest?.phone || '',
      checkIn: asDate(row.check_in),
      checkOut: asDate(row.check_out),
      adults: b.adultsCount || 1,
      children: b.childrenCount || 0,
      roomNumber: b.roomNumber || 0,
      relatedIds,
      deleted: Boolean(row.deleted_at),
    };
  }
  const w: Booking = webFromRow(row);
  const sql = getSql();
  const desks = await sql<{ id: string }[]>`select id from pms.bookings where kind = 'crm' and linked_booking_id = ${row.id}`;
  relatedIds.push(...desks.map((d) => d.id));
  return {
    id: row.id,
    kind: 'web',
    status: row.status,
    reference: row.reference,
    guestName: w.guest_name || 'Guest',
    guestPhone: w.phone || '',
    checkIn: w.check_in,
    checkOut: w.check_out,
    adults: w.adults_count || 1,
    children: w.children_count || 0,
    roomNumber: 0,
    relatedIds,
    deleted: Boolean(row.deleted_at),
  };
}

/** Bookings a stay link can be made for: confirmed (or a desk hold) and not over. */
export function linkProblem(b: StaffStayBooking): string | null {
  if (b.deleted || b.status === 'cancelled') return 'This booking is cancelled.';
  if (b.kind === 'web' && b.status !== 'confirmed') return 'Confirm the website booking first.';
  if (b.kind === 'web' && b.status === 'completed') return 'This stay is over.';
  return null;
}
