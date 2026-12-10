import { z } from 'zod';
import { handler, ok, readJson, HttpError, clientIp } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { audit } from '@/lib/server/audit';
import { activeStayLink, createStayLink, revokeStayLinks, StayLinkRow } from '@/lib/server/stay/links';
import { linkProblem, staffStayBooking } from '@/lib/server/stay/staff-booking';
import { registrationProgress } from '@/lib/server/stay/registrations-progress';
import { getPropertyInfo } from '@/lib/server/stay/settings-repo';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { STAY_LINK_DAYS_AFTER_CHECKOUT } from '@/lib/server/stay/links';

export const dynamic = 'force-dynamic';

function linkView(l: StayLinkRow | null) {
  if (!l) return null;
  return {
    id: l.id,
    bookingId: l.booking_id,
    createdAt: new Date(l.created_at).toISOString(),
    createdByName: l.created_by_name || '',
    expiresAt: new Date(l.expires_at).toISOString(),
    lastUsedAt: l.last_used_at ? new Date(l.last_used_at).toISOString() : null,
  };
}

/**
 * Staff (admin / manager): the guest app link panel of a booking. Only a hash of each token
 * is stored, so a link can be copied only when it is made; "Regenerate" makes a new one and
 * the old link (and any session opened from it) stops working.
 */
export const GET = handler('stay_links.get', async (request: Request) => {
  await requireStaff(request, ROLES.MANAGERS);
  const bookingId = new URL(request.url).searchParams.get('bookingId') || '';
  if (!bookingId || bookingId.length > 100) throw new HttpError(400, 'Booking id is required.');
  const b = await staffStayBooking(bookingId);
  const [link, progress, property] = await Promise.all([activeStayLink(b.relatedIds), registrationProgress(b.relatedIds, b.adults), getPropertyInfo()]);
  return ok({
    propertyName: property.name,
    link: linkView(link),
    canCreate: !linkProblem(b),
    problem: linkProblem(b),
    guest: { name: b.guestName, phone: b.guestPhone },
    checkIn: progress,
    stayOver: addCalendarDays(b.checkOut, STAY_LINK_DAYS_AFTER_CHECKOUT) < todayInIST(),
  });
});

const Body = z.object({
  bookingId: z.string().min(1).max(100),
  action: z.enum(['create', 'revoke']).default('create'),
});

export const POST = handler('stay_links.create', async (request: Request) => {
  const staff = await requireStaff(request, ROLES.MANAGERS);
  const { bookingId, action } = await readJson(request, Body);
  const b = await staffStayBooking(bookingId);
  const actor = `staff:${staff.id}`;
  if (action === 'revoke') {
    const revoked = await revokeStayLinks(b.relatedIds, actor);
    await audit({ actor, action: 'stay_link_revoke', entity: 'booking', entityId: b.id, after: { revoked }, ip: clientIp(request) });
    return ok({ link: null, revoked: revoked.length });
  }
  const problem = linkProblem(b);
  if (problem) throw new HttpError(409, problem, 'LINK_NOT_ALLOWED');
  if (addCalendarDays(b.checkOut, STAY_LINK_DAYS_AFTER_CHECKOUT) < todayInIST()) {
    throw new HttpError(409, 'This stay ended more than two weeks ago.', 'LINK_NOT_ALLOWED');
  }
  const related = b.relatedIds.filter((id) => id !== b.id);
  const { token, link, revoked } = await createStayLink({ bookingId: b.id, relatedBookingIds: related, checkOut: b.checkOut, actor, actorName: staff.fullName });
  // The token itself is never written to the audit log or any log.
  await audit({ actor, action: revoked.length ? 'stay_link_regenerate' : 'stay_link_create', entity: 'booking', entityId: b.id, after: { linkId: link.id, revoked }, ip: clientIp(request) });
  return ok({ path: `/s/${token}`, link: linkView(link), regenerated: revoked.length > 0 }, { status: 201 });
});
