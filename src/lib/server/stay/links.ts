import crypto from 'crypto';
import { getSql, SqlOrTx, withTx } from '../db';
import { addCalendarDays } from '@/lib/tariff-calculator';

/**
 * Private stay links: https://<site>/s/<token>. The token is 32 random bytes (base64url);
 * only its SHA-256 hash is stored, so the database never holds a usable link. One active
 * link per booking: making a new one revokes the old one. Tokens are never logged.
 */

export const STAY_LINK_DAYS_AFTER_CHECKOUT = 14;

export interface StayLinkRow {
  id: string;
  booking_id: string;
  created_by: string;
  created_by_name: string | null;
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  last_used_at: Date | null;
}

export function newStayToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashStayToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/** A token as it can appear in /s/<token>: 43 base64url characters. */
export function looksLikeStayToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** End of the 14th day after check-out, India time. */
export function stayLinkExpiry(checkOut: string): Date {
  return new Date(`${addCalendarDays(checkOut, STAY_LINK_DAYS_AFTER_CHECKOUT)}T23:59:59+05:30`);
}

/**
 * Makes a new link for a booking and revokes any active one for the same booking (and for
 * related bookings: a website request and the desk booking made from it share a stay).
 * Returns the token once; it cannot be read back later.
 */
export async function createStayLink(input: {
  bookingId: string;
  relatedBookingIds?: string[];
  checkOut: string;
  actor: string;
  actorName?: string;
}): Promise<{ token: string; link: StayLinkRow; revoked: string[] }> {
  const token = newStayToken();
  const id = `sl-${crypto.randomUUID()}`;
  const ids = Array.from(new Set([input.bookingId, ...(input.relatedBookingIds || [])]));
  return withTx(async (tx) => {
    const revoked = await tx<{ id: string }[]>`
      update pms.stay_links set revoked_at = now(), revoked_by = ${input.actor}
      where booking_id = any(${ids}) and revoked_at is null
      returning id`;
    const rows = await tx<StayLinkRow[]>`
      insert into pms.stay_links (id, booking_id, token_hash, created_by, created_by_name, expires_at)
      values (${id}, ${input.bookingId}, ${hashStayToken(token)}, ${input.actor}, ${input.actorName || null}, ${stayLinkExpiry(input.checkOut)})
      returning id, booking_id, created_by, created_by_name, created_at, expires_at, revoked_at, last_used_at`;
    return { token, link: rows[0], revoked: revoked.map((r) => r.id) };
  });
}

/** Revokes every active link of these bookings. */
export async function revokeStayLinks(bookingIds: string[], actor: string, db?: SqlOrTx): Promise<string[]> {
  const sql = db || getSql();
  const rows = await sql<{ id: string }[]>`
    update pms.stay_links set revoked_at = now(), revoked_by = ${actor}
    where booking_id = any(${bookingIds}) and revoked_at is null
    returning id`;
  return rows.map((r) => r.id);
}

/** The link for a token, if it exists, is not revoked and has not expired. */
export async function findUsableStayLink(token: string): Promise<StayLinkRow | null> {
  if (!looksLikeStayToken(token)) return null;
  const sql = getSql();
  const rows = await sql<StayLinkRow[]>`
    select id, booking_id, created_by, created_by_name, created_at, expires_at, revoked_at, last_used_at
    from pms.stay_links where token_hash = ${hashStayToken(token)}`;
  const link = rows[0];
  if (!link || link.revoked_at || new Date(link.expires_at).getTime() <= Date.now()) return null;
  return link;
}

/** Records the use; if the stay was extended, the link now lasts until 14 days after the new check-out. */
export async function touchStayLink(id: string, checkOut: string): Promise<void> {
  const sql = getSql();
  await sql`update pms.stay_links set last_used_at = now(), expires_at = greatest(expires_at, ${stayLinkExpiry(checkOut)}) where id = ${id}`;
}

/** True while a link is neither revoked nor expired (checked on every stay-app request). */
export async function isStayLinkUsable(id: string, bookingId: string): Promise<boolean> {
  const sql = getSql();
  const rows = await sql<{ ok: boolean }[]>`
    select (revoked_at is null and expires_at > now()) as ok
    from pms.stay_links where id = ${id} and booking_id = ${bookingId}`;
  return Boolean(rows[0]?.ok);
}

/** The active link of any of these bookings (for the staff panel), newest first. */
export async function activeStayLink(bookingIds: string[]): Promise<StayLinkRow | null> {
  const sql = getSql();
  const rows = await sql<StayLinkRow[]>`
    select id, booking_id, created_by, created_by_name, created_at, expires_at, revoked_at, last_used_at
    from pms.stay_links
    where booking_id = any(${bookingIds}) and revoked_at is null and expires_at > now()
    order by created_at desc limit 1`;
  return rows[0] || null;
}
