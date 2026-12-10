import { z } from 'zod';
import { handler, ok, readJson, clientIp } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { listRequestsForStaff, REQUEST_STATUSES, updateRequestStatus } from '@/lib/server/stay/requests';
import { getSql } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

/** Staff (admin / manager): guest service requests, open first, plus those closed in the last day. */
export const GET = handler('stay_requests.staff_list', async (request: Request) => {
  await requireStaff(request, ROLES.MANAGERS);
  const rows = await listRequestsForStaff();
  const ids = Array.from(new Set(rows.map((r) => r.booking_id)));
  const sql = getSql();
  const bookings = ids.length
    ? await sql<{ id: string; reference: string; guest: string | null }[]>`
        select id, reference, coalesce(data->'guest'->>'fullName', data->>'guest_name') as guest from pms.bookings where id = any(${ids})`
    : [];
  const byId = new Map(bookings.map((b) => [b.id, b]));
  return ok({
    requests: rows.map((r) => ({
      id: r.id,
      bookingId: r.booking_id,
      bookingReference: byId.get(r.booking_id)?.reference || '',
      guestName: byId.get(r.booking_id)?.guest || 'Guest',
      roomNumber: r.room_number,
      label: r.label,
      group: r.group_key,
      scheduledFor: r.scheduled_for,
      note: r.note || '',
      status: r.status,
      declineReason: r.decline_reason || '',
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      updatedByName: r.updated_by_name || '',
    })),
  });
});

const Body = z.object({
  id: z.string().min(1).max(100),
  status: z.enum(REQUEST_STATUSES),
  reason: z.string().trim().max(300).optional(),
});

/** Staff: Received → In progress → Done, or Declined with a reason the guest sees. */
export const PATCH = handler('stay_requests.update', async (request: Request) => {
  const staff = await requireStaff(request, ROLES.MANAGERS);
  const body = await readJson(request, Body);
  const row = await updateRequestStatus({ id: body.id, status: body.status, reason: body.reason, staff, ip: clientIp(request) });
  return ok({ request: { id: row.id, status: row.status, declineReason: row.decline_reason || '' } });
});
