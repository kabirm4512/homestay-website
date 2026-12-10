import { getSql } from '../db';

/**
 * Online check-in progress for a stay: how many adults have registered (submitted or
 * verified cards), against the adults on the booking. Children are optional.
 */
export async function registrationProgress(bookingIds: string[], adults: number): Promise<{ registered: number; required: number }> {
  const sql = getSql();
  const rows = await sql<{ n: number }[]>`
    select count(distinct slot)::int as n from pms.guest_registrations
    where booking_id = any(${bookingIds}) and is_child = false and status in ('submitted', 'verified')`;
  const required = Math.max(1, adults || 1);
  return { registered: Math.min(required, rows[0]?.n ?? 0), required };
}
