import { z } from 'zod';
import { handler, ok, readJson, clientIp } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { createBackdatedBooking } from '@/lib/server/booking-amend';

export const dynamic = 'force-dynamic';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD dates.');

const Body = z.object({
  reason: z.string().trim().min(3, 'Please give a reason for entering this past stay.').max(300),
  roomId: z.string().min(1).max(100),
  checkInDate: date,
  checkOutDate: date,
  mealPlan: z.enum(['EP', 'CP', 'MAP', 'AP']),
  adultsCount: z.number().int().min(1).max(20),
  childrenCount: z.number().int().min(0).max(20),
  roomRatePerNight: z.number().min(0).max(500000),
  extraAdultsCount: z.number().int().min(0).max(20).optional(),
  extraAdultChargePerNight: z.number().min(0).max(100000).optional(),
  extraChildrenCount: z.number().int().min(0).max(20).optional(),
  extraChildChargePerNight: z.number().min(0).max(100000).optional(),
  guestName: z.string().trim().min(2, 'Enter the guest’s name.').max(120),
  guestPhone: z.string().trim().min(10, 'Enter the guest’s mobile number.').max(20),
  guestEmail: z.string().trim().max(200).optional(),
  idType: z.string().trim().max(60).optional(),
  idNumber: z.string().trim().max(40).optional(),
  specialRequests: z.string().max(1000).optional(),
});

/**
 * Admin: enter a stay that started before today (recorded late). Reason required, audited,
 * no guest messages. Managers and guests are refused here and by the database guard.
 */
export const POST = handler('bookings.backdated', async (request: Request) => {
  const staff = await requireStaff(request, ROLES.ADMIN);
  const body = await readJson(request, Body);
  return ok({ ...(await createBackdatedBooking(body, staff, clientIp(request))) }, { status: 201 });
});
