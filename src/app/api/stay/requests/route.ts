import { z } from 'zod';
import { handler, ok, readJson, HttpError, clientIp } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { requireCap, requireStay, stayActor } from '@/lib/server/stay/context';
import { getGuestAppSettings } from '@/lib/server/stay/settings-repo';
import { createServiceRequests, guestRequestView, listRequestsForBooking, staffLabel } from '@/lib/server/stay/requests';
import { dictionaryFor, pickLang } from '@/lib/stay/i18n/dictionaries';
import { LANG_COOKIE } from '@/lib/stay/i18n/t';
import { readCookie } from '@/lib/server/auth/tokens';
import { istClock } from '@/lib/stay/kitchen';

export const dynamic = 'force-dynamic';

/** Guest: their requests (any stage of the stay where My Stay is open). */
export const GET = handler('stay.requests.list', async (request: Request) => {
  await rateLimit(request, 'stay_read', 240, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'orderHistory');
  const [rows, settings] = await Promise.all([listRequestsForBooking(ctx.relatedIds), getGuestAppSettings()]);
  const dict = dictionaryFor(pickLang(readCookie(request, LANG_COOKIE) || undefined, request.headers.get('accept-language')));
  return ok({ requests: rows.map((r) => guestRequestView(r, settings.requestTypes, dict)) });
});

const Body = z.object({
  typeIds: z.array(z.string().min(1).max(80)).min(1).max(10),
  when: z.union([z.literal('now'), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]),
  note: z.string().trim().max(300).optional(),
});

/**
 * Guest: send one or more requests (checked-in guests). Free: never a folio charge. At most
 * 10 open requests per booking. "Later today" must be a time still ahead today (India time).
 */
export const POST = handler('stay.requests.create', async (request: Request) => {
  await rateLimit(request, 'stay_write', 60, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'serviceRequests');
  const body = await readJson(request, Body);
  const settings = await getGuestAppSettings();
  const active = new Map(settings.requestTypes.filter((t) => t.active).map((t) => [t.id, t]));
  const ids = Array.from(new Set(body.typeIds));
  const types = ids.map((id) => active.get(id));
  if (types.some((t) => !t)) throw new HttpError(400, 'One of these requests is no longer offered. Please refresh.', 'OFFER_UNAVAILABLE');
  if (body.when !== 'now' && body.when <= istClock(Date.now()).time) {
    throw new HttpError(400, 'Please choose a time later today.', 'LATER_TODAY');
  }
  const b = ctx.booking;
  const rows = await createServiceRequests({
    bookingIds: ctx.relatedIds,
    bookingId: b.id,
    roomNumber: b.roomNumber,
    guestName: b.guest?.fullName || 'Guest',
    items: types.map((t) => ({ typeId: t!.id, label: staffLabel(t!), group: t!.group })),
    scheduledFor: body.when,
    note: body.note,
    actor: stayActor(ctx),
    ip: clientIp(request),
  });
  return ok({ requests: rows.map((r) => ({ id: r.id, status: r.status })) }, { status: 201 });
});
