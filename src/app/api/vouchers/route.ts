import { z } from 'zod';
import { NextResponse } from 'next/server';
import { handler, ok, readJson, NO_STORE } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { voucherGroupProgress, voucherPath } from '@/lib/server/vouchers';

export const dynamic = 'force-dynamic';

const Body = z.object({ bookingId: z.string().min(1).max(100) });

/**
 * Manager / admin: the shareable voucher link for a booking (covers its whole group).
 * Given only once the server holds every room of the group, so a voucher never goes out
 * with rooms missing; until then 409 GROUP_INCOMPLETE with how many are saved.
 */
export const POST = handler('vouchers.link', async (request: Request) => {
  await requireStaff(request, ROLES.MANAGERS);
  const { bookingId } = await readJson(request, Body);
  const progress = await voucherGroupProgress(bookingId);
  if (!progress.found) {
    return NextResponse.json(
      { success: false, error: 'This booking is still being saved. Try again in a moment.', code: 'GROUP_INCOMPLETE', saved: 0, expected: 1 },
      { status: 409, headers: NO_STORE }
    );
  }
  if (progress.saved < progress.expected) {
    return NextResponse.json(
      {
        success: false,
        error: `Rooms are still being saved (${progress.saved} of ${progress.expected}). Try again in a moment.`,
        code: 'GROUP_INCOMPLETE',
        saved: progress.saved,
        expected: progress.expected,
      },
      { status: 409, headers: NO_STORE }
    );
  }
  return ok({ path: voucherPath(bookingId), rooms: progress.expected });
});
