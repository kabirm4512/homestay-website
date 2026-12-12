import { z } from 'zod';
import { handler, ok, readJson, HttpError, clientIp } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { requireCap, requireStay, stayActor } from '@/lib/server/stay/context';
import { loadOfferCatalog } from '@/lib/server/stay/offers';
import { createServiceRequests } from '@/lib/server/stay/requests';
import { placeAddon, requestTransport } from '@/lib/server/guest-services';
import { CAB_QUOTE_REQUEST } from '@/lib/stay/settings';
import { slotProblem, VEHICLE_TIERS } from '@/lib/stay/offers';
import { formatDay } from '@/lib/stay/format';

export const dynamic = 'force-dynamic';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const note = z.string().trim().max(300).optional();

const Body = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('celebration'), offerId: z.string().min(1).max(100), date, time, quantity: z.number().int().min(1).max(20).default(1), note }),
  /** A per-night add-on (e.g. a room heater): the nights of the stay it is wanted for. */
  z.object({ kind: z.literal('addon_nights'), offerId: z.string().min(1).max(100), nights: z.array(date).min(1).max(60), note }),
  z.object({ kind: z.literal('ride'), tier: z.enum(VEHICLE_TIERS), routeId: z.string().min(1).max(100), date, time, note }),
  z.object({ kind: z.literal('ride_quote'), tier: z.enum(VEHICLE_TIERS), date, time, destination: z.string().trim().min(2).max(120), note }),
]);

const SLOT_MESSAGES = {
  DATE_OUTSIDE_STAY: 'Please choose a date during your stay.',
  NOT_A_SLOT: 'Please choose one of the times shown.',
  TOO_SOON: 'That time is too soon to arrange. Please choose a later time.',
} as const;

/**
 * Guest: book a catalogue add-on (a celebration, or a room extra for chosen nights) or a cab,
 * or ask for a cab quote. The server checks the stage of
 * the stay, the date (within the stay), the time slot and the lead time, then places the
 * request through the existing guest-services functions, which price it from the live
 * catalogue and put it on the bill as a line awaiting staff confirmation. A quote for another
 * destination is a free request: staff call back with a price.
 */
export const POST = handler('stay.addons', async (request: Request) => {
  await rateLimit(request, 'stay_write', 60, 10 * 60);
  const ctx = await requireStay(request);
  const body = await readJson(request, Body);
  const actor = stayActor(ctx);
  const ip = clientIp(request);
  const b = ctx.booking;
  const catalog = await loadOfferCatalog(ctx);
  if (body.kind === 'addon_nights') {
    requireCap(ctx, 'celebrations');
    const offer = catalog.celebrations.find((c) => c.id === body.offerId && c.unit === 'per_night');
    if (!offer) throw new HttpError(404, 'This is not available right now.', 'OFFER_UNAVAILABLE');
    const nights = Array.from(new Set(body.nights)).sort();
    if (nights.some((n) => !offer.nights.includes(n))) throw new HttpError(409, SLOT_MESSAGES.DATE_OUTSIDE_STAY, 'DATE_OUTSIDE_STAY');
    const { order } = await placeAddon({
      booking: b,
      addonId: offer.celebrationId,
      quantity: nights.length,
      notes: `Nights of ${nights.map((n) => formatDay(n, 'en')).join(', ')}${body.note ? `. ${body.note}` : ''}`,
      actor,
      ip,
    });
    return ok({ kind: 'celebration', order: { id: order.id, orderNumber: order.orderNumber, totalAmount: order.totalAmount, status: order.status } }, { status: 201 });
  }

  const slot = body;
  const when = `${formatDay(slot.date, 'en')} at ${slot.time}`;
  const check = (rule: Parameters<typeof slotProblem>[0]['rule'], leadHours: number, slots: string[]) => {
    const problem = slotProblem({ rule, checkIn: b.checkInDate, checkOut: b.checkOutDate, today: ctx.today, now: Date.now(), leadHours, slots, date: slot.date, time: slot.time });
    if (problem) throw new HttpError(409, SLOT_MESSAGES[problem], problem);
  };

  if (body.kind === 'celebration') {
    requireCap(ctx, 'celebrations');
    const offer = catalog.celebrations.find((c) => c.id === body.offerId && c.unit !== 'per_night');
    if (!offer) throw new HttpError(404, 'This is not available right now.', 'OFFER_UNAVAILABLE');
    check('nights', offer.leadHours, offer.timeSlots);
    const quantity = Math.min(body.quantity ?? 1, offer.maxQuantity);
    const { order } = await placeAddon({
      booking: b,
      addonId: offer.celebrationId,
      quantity,
      notes: `For ${when}${body.note ? `. ${body.note}` : ''}`,
      actor,
      ip,
    });
    return ok({ kind: 'celebration', order: { id: order.id, orderNumber: order.orderNumber, totalAmount: order.totalAmount, status: order.status } }, { status: 201 });
  }

  const ride = catalog.rides.find((r) => r.tier === body.tier);
  if (body.kind === 'ride_quote') {
    requireCap(ctx, 'allRides');
    requireCap(ctx, 'serviceRequests');
    if (!ride) throw new HttpError(404, 'This is not available right now.', 'OFFER_UNAVAILABLE');
    check('during_stay', ride.leadHours, ride.timeSlots);
    const tierName = { wagonr: 'Hatchback', sedan: 'Sedan', suv: 'SUV' }[body.tier];
    const rows = await createServiceRequests({
      bookingIds: ctx.relatedIds,
      bookingId: b.id,
      roomNumber: b.roomNumber,
      guestName: b.guest?.fullName || 'Guest',
      items: [{ typeId: CAB_QUOTE_REQUEST.id, label: `Cab quote: ${body.destination}`, group: CAB_QUOTE_REQUEST.group }],
      scheduledFor: 'now',
      note: `${ride.label || tierName} on ${when}${body.note ? `. ${body.note}` : ''}`,
      actor,
      ip,
    });
    return ok({ kind: 'ride_quote', request: { id: rows[0].id, status: rows[0].status } }, { status: 201 });
  }

  const route = ride?.routes.find((r) => r.id === body.routeId);
  if (!ride || !route) {
    // Not offered at this stage (e.g. a drop before check-in), or no longer active
    requireCap(ctx, 'allRides');
    throw new HttpError(404, 'This is not available right now.', 'OFFER_UNAVAILABLE');
  }
  requireCap(ctx, route.rule === 'arrival_day' ? 'pickupRides' : 'allRides');
  check(route.rule, ride.leadHours, ride.timeSlots);
  const { request: dispatch } = await requestTransport({
    booking: b,
    serviceType: 'point_to_point',
    routeId: route.id,
    vehicleTier: body.tier,
    pickupDatetime: `${body.date}T${body.time}`,
    pickupLocation: route.origin,
    destinationNotes: body.note,
    guestContactPhone: b.guest?.phone,
    actor,
    ip,
  });
  return ok(
    { kind: 'ride', request: { id: dispatch.id, requestNumber: dispatch.requestNumber, quotedPrice: dispatch.quotedPrice, status: dispatch.dispatchStatus } },
    { status: 201 }
  );
});
