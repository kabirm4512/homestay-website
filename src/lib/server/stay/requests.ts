import crypto from 'crypto';
import { getSql, withTx } from '../db';
import { HttpError } from '../http';
import { audit } from '../audit';
import { raiseStaffAlert } from '../alerts';
import en from '@/lib/stay/i18n/en.json';
import type { RequestGroup, ServiceRequestType } from '@/lib/stay/settings';

/**
 * Service requests from the guest app (housekeeping, maintenance, front desk, cab quotes).
 * Free: they never become a folio charge. Each raises a staff alert and shows in the
 * operations view; staff move it Received → In progress → Done, or decline it with a reason.
 */

export const MAX_OPEN_REQUESTS = 10;
export const REQUEST_STATUSES = ['received', 'in_progress', 'done', 'declined'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export interface ServiceRequestRow {
  id: string;
  booking_id: string;
  room_number: number | null;
  request_type: string;
  label: string;
  group_key: string;
  scheduled_for: string;
  note: string | null;
  status: RequestStatus;
  decline_reason: string | null;
  created_at: Date;
  updated_at: Date;
  updated_by_name: string | null;
}

/** The English label staff see (guests see their own language in the app). */
export function staffLabel(type: Pick<ServiceRequestType, 'builtin' | 'label'>): string {
  if (type.label) return type.label;
  const key = `rq.${type.builtin}` as keyof typeof en;
  return (en as Record<string, string>)[key] || type.builtin || 'Request';
}

export async function createServiceRequests(input: {
  bookingIds: string[];
  bookingId: string;
  roomNumber: number;
  guestName: string;
  items: { typeId: string; label: string; group: RequestGroup }[];
  scheduledFor: string;
  note?: string;
  actor: string;
  ip?: string;
}): Promise<ServiceRequestRow[]> {
  if (input.items.length === 0) throw new HttpError(400, 'Choose at least one request.');
  const rows = await withTx(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`svc:${input.bookingId}`}))`;
    const [open] = await tx<{ n: number }[]>`
      select count(*)::int as n from pms.service_requests
      where booking_id = any(${input.bookingIds}) and status in ('received', 'in_progress')`;
    if ((open?.n ?? 0) + input.items.length > MAX_OPEN_REQUESTS) {
      throw new HttpError(429, 'You have many open requests. Please wait for those to be done, or call the front desk.', 'TOO_MANY_REQUESTS');
    }
    const out: ServiceRequestRow[] = [];
    for (const item of input.items) {
      const inserted = await tx<ServiceRequestRow[]>`
        insert into pms.service_requests (id, booking_id, room_number, request_type, label, group_key, scheduled_for, note, created_by)
        values (${`srq-${crypto.randomUUID()}`}, ${input.bookingId}, ${input.roomNumber || null}, ${item.typeId}, ${item.label.slice(0, 80)},
                ${item.group}, ${input.scheduledFor}, ${input.note?.slice(0, 500) || null}, ${input.actor})
        returning *`;
      out.push(inserted[0]);
    }
    return out;
  });
  const when = input.scheduledFor === 'now' ? 'now' : `at ${input.scheduledFor}`;
  await raiseStaffAlert({
    type: 'service_request',
    roomNumber: input.roomNumber || 0,
    guestName: input.guestName,
    orderDetails: `🛎️ ${rows.map((r) => r.label).join(', ')} (${when})${input.note ? ` — ${input.note.slice(0, 200)}` : ''}`,
    totalAmount: 0,
  });
  for (const r of rows) {
    await audit({ actor: input.actor, action: 'create', entity: 'service_request', entityId: r.id, after: r, ip: input.ip });
  }
  return rows;
}

export async function listRequestsForBooking(bookingIds: string[]): Promise<ServiceRequestRow[]> {
  const sql = getSql();
  return sql<ServiceRequestRow[]>`
    select * from pms.service_requests where booking_id = any(${bookingIds}) order by created_at desc limit 200`;
}

/** Staff: open requests, and those closed in the last day. */
export async function listRequestsForStaff(): Promise<ServiceRequestRow[]> {
  const sql = getSql();
  return sql<ServiceRequestRow[]>`
    select * from pms.service_requests
    where status in ('received', 'in_progress') or updated_at > now() - interval '24 hours'
    order by (status in ('received', 'in_progress')) desc, created_at desc
    limit 300`;
}

const NEXT: Record<RequestStatus, RequestStatus[]> = {
  received: ['in_progress', 'done', 'declined'],
  in_progress: ['done', 'declined'],
  done: [],
  declined: [],
};

export async function updateRequestStatus(input: {
  id: string;
  status: RequestStatus;
  reason?: string;
  staff: { id: string; fullName: string };
  ip?: string;
}): Promise<ServiceRequestRow> {
  const actor = `staff:${input.staff.id}`;
  if (input.status === 'declined' && (input.reason || '').trim().length < 3) {
    throw new HttpError(400, 'Write the reason for declining (the guest sees it).', 'REASON_REQUIRED');
  }
  return withTx(async (tx) => {
    const [before] = await tx<ServiceRequestRow[]>`select * from pms.service_requests where id = ${input.id} for update`;
    if (!before) throw new HttpError(404, 'Request not found.');
    if (before.status === input.status) return before;
    if (!NEXT[before.status].includes(input.status)) {
      throw new HttpError(409, `A ${before.status.replace('_', ' ')} request cannot be moved to ${input.status.replace('_', ' ')}.`, 'BAD_TRANSITION');
    }
    const [after] = await tx<ServiceRequestRow[]>`
      update pms.service_requests
      set status = ${input.status}, decline_reason = ${input.status === 'declined' ? input.reason!.trim().slice(0, 300) : null},
          updated_at = now(), updated_by = ${actor}, updated_by_name = ${input.staff.fullName}
      where id = ${input.id}
      returning *`;
    await audit({ actor, action: 'status_change', entity: 'service_request', entityId: input.id, before, after, ip: input.ip }, tx);
    return after;
  });
}

/** A request as the guest sees it, in their language. */
export interface GuestRequestView {
  id: string;
  label: string;
  group: string;
  status: RequestStatus;
  scheduledFor: string;
  note: string;
  declineReason: string;
  createdAt: string;
  updatedAt: string;
}

export function guestRequestView(row: ServiceRequestRow, types: ServiceRequestType[], dict: Record<string, string>): GuestRequestView {
  let label = row.label;
  if (row.request_type === 'rq-cab-quote') {
    label = `${dict['rq.cab_quote'] || 'Cab quote'}: ${row.label.replace(/^Cab quote:\s*/, '')}`;
  } else {
    const type = types.find((t) => t.id === row.request_type);
    if (type && !type.label && type.builtin && dict[`rq.${type.builtin}`]) label = dict[`rq.${type.builtin}`];
  }
  return {
    id: row.id,
    label,
    group: row.group_key,
    status: row.status,
    scheduledFor: row.scheduled_for,
    note: row.note || '',
    declineReason: row.decline_reason || '',
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}
