import { z } from 'zod';
import { handler, ok, readJson, HttpError, clientIp } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { getStaff, requireStaff, ROLES, type StaffContext } from '@/lib/server/auth/staff-session';
import { getGuestBooking } from '@/lib/server/auth/guest-session';
import { getCrmBooking, rowToGuestBooking } from '@/lib/server/repos/bookings';
import { requestTransport } from '@/lib/server/guest-services';

export const dynamic = 'force-dynamic';

const Body = z.object({
  bookingId: z.string().max(100).optional(),
  serviceType: z.enum(['point_to_point', 'vehicle_rental']),
  routeId: z.string().max(100).optional(),
  vehicleTier: z.enum(['wagonr', 'sedan', 'suv']).optional(),
  modifiers: z.array(z.string().max(120)).max(10).optional(),
  rentalVehicleId: z.string().max(100).optional(),
  pickupDatetime: z.string().min(10).max(30),
  returnDatetime: z.string().max(30).optional(),
  pickupLocation: z.string().max(200).optional(),
  destinationNotes: z.string().max(500).optional(),
  guestContactPhone: z.string().max(20).optional(),
});

/**
 * Transfer / rental request from the in-room concierge or guest portal, or a manager adding
 * it to the guest's bill from the CRM (priced on the server). Kitchen accounts are refused.
 */
export const POST = handler('guest.transport', async (request: Request) => {
  const body = await readJson(request, Body);
  let staff: StaffContext | undefined;
  let booking;
  let actor: string;
  if (await getStaff(request)) {
    staff = await requireStaff(request, ROLES.MANAGERS);
    await rateLimit(request, 'transport-desk', 120, 10 * 60, staff.id);
    booking = body.bookingId ? await getCrmBooking(body.bookingId) : null;
    if (!booking) throw new HttpError(404, 'Booking not found.');
    actor = `staff:${staff.id}`;
  } else {
    await rateLimit(request, 'transport', 10, 10 * 60);
    const row = await getGuestBooking(request);
    if (!row || (body.bookingId && row.id !== body.bookingId)) {
      throw new HttpError(401, 'Please scan the QR code in your room or sign in with your Booking ID and mobile number.', 'GUEST_AUTH_REQUIRED');
    }
    booking = rowToGuestBooking(row);
    actor = `guest:${row.id}`;
  }
  const result = await requestTransport({ ...body, booking, actor, ip: clientIp(request), staff });
  return ok(result, { status: 201 });
});
