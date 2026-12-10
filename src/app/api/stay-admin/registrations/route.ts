import { z } from 'zod';
import { handler, ok, readJson, HttpError, clientIp } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { audit } from '@/lib/server/audit';
import { staffStayBooking } from '@/lib/server/stay/staff-booking';
import { registrationProgress } from '@/lib/server/stay/registrations-progress';
import { getRegistration, rowsForStay, setRegistrationStatus, staffView } from '@/lib/server/stay/registrations';
import { EMPTY_REGISTRATION } from '@/lib/stay/registration';

export const dynamic = 'force-dynamic';

/** Staff (admin / manager): a booking's online check-in cards; ID numbers masked. */
export const GET = handler('stay_registrations.list', async (request: Request) => {
  await requireStaff(request, ROLES.MANAGERS);
  const bookingId = new URL(request.url).searchParams.get('bookingId') || '';
  if (!bookingId || bookingId.length > 100) throw new HttpError(400, 'Booking id is required.');
  const b = await staffStayBooking(bookingId);
  const [rows, progress] = await Promise.all([rowsForStay(b.relatedIds), registrationProgress(b.relatedIds, b.adults)]);
  return ok({
    adults: b.adults,
    children: b.children,
    progress,
    registrations: Array.from(rows.values()).sort((x, y) => x.slot - y.slot).map(staffView),
  });
});

const Body = z.object({ id: z.string().min(1).max(100), action: z.enum(['reveal', 'verify', 'reopen']) });

/**
 * Staff: "reveal" shows the full passport / visa numbers (the authorised document view, audited);
 * "verify" marks a submitted card checked; "reopen" lets the guest edit it again.
 */
export const POST = handler('stay_registrations.action', async (request: Request) => {
  const staff = await requireStaff(request, ROLES.MANAGERS);
  const body = await readJson(request, Body);
  const ip = clientIp(request);
  if (body.action === 'reveal') {
    const row = await getRegistration(body.id);
    if (!row) throw new HttpError(404, 'Registration not found.');
    const d = { ...EMPTY_REGISTRATION, ...(row.data || {}) };
    await audit({ actor: staff.email, action: 'reveal_id_numbers', entity: 'guest_registration', entityId: row.id, after: { bookingId: row.booking_id, slot: row.slot }, ip });
    return ok({ docNumber: d.docNumber, visaNumber: d.visaNumber }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const row = await setRegistrationStatus(body.id, body.action === 'verify' ? 'verified' : 'draft', staff, ip);
  return ok({ registration: staffView(row) });
});
