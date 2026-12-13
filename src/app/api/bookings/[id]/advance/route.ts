import { z } from 'zod';
import { handler, ok, readJson, clientIp } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { recordBookingAdvance } from '@/lib/server/booking-advance';

export const dynamic = 'force-dynamic';

const Body = z.object({
  amount: z.number().positive('Enter an amount above ₹0.').max(1_000_000),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'card']),
  transactionReference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(300).optional(),
  signOffConfirmed: z.literal(true, { errorMap: () => ({ message: 'Please tick the confirmation to sign this advance.' }) }),
});

/**
 * Manager: record an advance on an existing front-desk booking (or a part payment for a guest
 * in-house). Signed and server-stamped like every collection: it goes on the booking's bill,
 * into the day's collections and into the manager's cash book.
 */
export const POST = handler('bookings.record_advance', async (request: Request, ctx: { params: { id: string } }) => {
  const staff = await requireStaff(request, ROLES.MANAGERS);
  const body = await readJson(request, Body);
  return ok(await recordBookingAdvance(ctx.params.id, body, staff, clientIp(request)), { status: 201 });
});
