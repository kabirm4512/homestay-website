import { getSql } from '../db';
import { audit } from '../audit';
import { raiseStaffAlert } from '../alerts';
import type { StayContext } from './context';

/**
 * Guest feedback: 1–5 stars and an optional comment, one per booking, editable. Every rating
 * is stored the same way and every guest then sees the same Google review button: guests are
 * never routed by their rating (Google's review policy). Ratings of 3 or less alert the owner.
 */

export interface FeedbackRow {
  booking_id: string;
  rating: number;
  comment: string | null;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

export const LOW_RATING = 3;

export async function getFeedback(bookingIds: string[]): Promise<FeedbackRow | null> {
  const sql = getSql();
  const rows = await sql<FeedbackRow[]>`select * from pms.guest_feedback where booking_id = any(${bookingIds}) order by updated_at desc limit 1`;
  return rows[0] || null;
}

export async function saveFeedback(ctx: Pick<StayContext, 'booking' | 'relatedIds'>, rating: number, comment: string, actor: string, ip?: string): Promise<FeedbackRow> {
  const sql = getSql();
  const existing = await getFeedback(ctx.relatedIds);
  const id = existing?.booking_id || ctx.booking.id;
  const rows = await sql<FeedbackRow[]>`
    insert into pms.guest_feedback (booking_id, rating, comment, created_by)
    values (${id}, ${rating}, ${comment || null}, ${actor})
    on conflict (booking_id) do update set rating = excluded.rating, comment = excluded.comment, updated_at = now()
    returning *`;
  const row = rows[0];
  await audit({ actor, action: existing ? 'update' : 'create', entity: 'guest_feedback', entityId: id, before: existing, after: row, ip });
  const changed = !existing || existing.rating !== row.rating || (existing.comment || '') !== (row.comment || '');
  if (row.rating <= LOW_RATING && changed) {
    const b = ctx.booking;
    await raiseStaffAlert({
      type: 'feedback',
      audience: 'admin',
      roomNumber: b.roomNumber || 0,
      guestName: b.guest?.fullName || 'Guest',
      orderDetails: `${'★'.repeat(row.rating)}${'☆'.repeat(5 - row.rating)} ${b.bookingReference}${row.comment ? ` — “${row.comment.slice(0, 240)}”` : ''}`,
      totalAmount: 0,
    });
  }
  return row;
}

export interface FeedbackListItem {
  bookingId: string;
  reference: string;
  guestName: string;
  roomNumber: number | null;
  rating: number;
  comment: string;
  updatedAt: string;
}

/** Admin: the most recent feedback, newest first. */
export async function recentFeedback(limit = 50): Promise<FeedbackListItem[]> {
  const sql = getSql();
  const rows = await sql<{ booking_id: string; rating: number; comment: string | null; updated_at: Date; reference: string | null; guest: string | null; room: string | null }[]>`
    select f.booking_id, f.rating, f.comment, f.updated_at, b.reference,
           coalesce(b.data->'guest'->>'fullName', b.data->>'guest_name') as guest,
           b.data->>'roomNumber' as room
    from pms.guest_feedback f left join pms.bookings b on b.id = f.booking_id
    order by f.updated_at desc limit ${limit}`;
  return rows.map((r) => ({
    bookingId: r.booking_id,
    reference: r.reference || '',
    guestName: r.guest || 'Guest',
    roomNumber: r.room ? Number(r.room) || null : null,
    rating: r.rating,
    comment: r.comment || '',
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}
