/**
 * Guest app add-ons: celebrations and cabs go through the existing guest-services path,
 * priced on the server, inside the stay and outside the lead time only.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/stay-addons.test.ts
 *
 * Never point this at the live site or database: it creates a test room (951), bookings,
 * orders and transport requests, and changes the guest-app offer settings while it runs.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { transferRate } from '@/lib/transport-pricing';
import { rideDateRule } from '@/lib/stay/offers';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, clearRooms, deskBooking, ensureTestRoom, insertBooking, removeTestRoom, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;
const ROOM = { id: 'room-it-951', roomNumber: 951 };

run('Guest app: add-ons (integration)', () => {
  const admin = new Client();
  const sql = canRun ? testDb() : (null as never);
  const today = todayInIST();
  let offersBefore: unknown = null;
  let drop: any;
  let sightseeing: any;
  let seasons: any[] = [];

  const folioLines = async (bookingId: string) => {
    const rows = await sql<{ data: any }[]>`select data from pms.records where collection = 'folios' and data->>'bookingId' = ${bookingId}`;
    return rows.flatMap((r) => r.data.charges || []);
  };

  const guestFor = async (status: 'checked_in' | 'confirmed', checkInDate: string, checkOutDate: string) => {
    const id = `bk-it-addon-${uid()}`;
    await clearRooms(sql, [ROOM.id]);
    await insertBooking(sql, deskBooking({ id, roomId: ROOM.id, roomNumber: ROOM.roomNumber, checkInDate, checkOutDate }), status);
    const link = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
    expect(link.status, link.json?.error).toBe(201);
    const guest = new Client();
    await guest.raw(link.json.path);
    return { id, guest };
  };

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    await ensureTestRoom(admin, ROOM.id, ROOM.roomNumber, 'Add-ons Test Room');
    const catalogue = (await new Client().req('/api/addons')).json.data;
    seasons = (await new Client().req('/api/tariffs')).json.data.seasonalDateRanges;
    const routes = catalogue.transferRoutes.filter((r: any) => r.isActive !== false);
    drop = routes.find((r: any) => rideDateRule(r) === 'departure_day');
    sightseeing = routes.find((r: any) => rideDateRule(r) === 'during_stay');
    expect(drop, 'a drop route (to the station / airport) in the catalogue').toBeTruthy();
    expect(sightseeing, 'a route within the stay in the catalogue').toBeTruthy();
    offersBefore = (await sql`select value from pms.settings where key = 'guest_app_offers'`)[0]?.value ?? null;
    // Long lead times make the checks independent of the time of day the test runs
    const offers = {
      celebrations: { 'celebration-cake': { published: true, sortOrder: 0, timeSlots: ['19:00', '20:00'], leadHours: 6, maxQuantity: 3, images: [], description: '', terms: '', originalPrice: 1200 } },
      rides: { sedan: { published: true, sortOrder: 0, label: '', timeSlots: ['05:00', '13:00'], leadHours: 48, images: [], description: '', terms: '' } },
      routes: {},
    };
    await sql`insert into pms.settings (key, value, updated_by) values ('guest_app_offers', ${sql.json(offers as never)}, 'test')
              on conflict (key) do update set value = excluded.value`;
  });

  afterAll(async () => {
    if (offersBefore === null) await sql`delete from pms.settings where key = 'guest_app_offers'`;
    else await sql`update pms.settings set value = ${sql.json(offersBefore as never)} where key = 'guest_app_offers'`;
    await clearRooms(sql, [ROOM.id]);
    await removeTestRoom(admin, ROOM.id);
    await sql.end();
  });

  it('a ride with a route and a date inside the stay is accepted at the route’s price, pending on the folio', async () => {
    const checkOut = addCalendarDays(today, 5);
    const { id, guest } = await guestFor('checked_in', addCalendarDays(today, -1), checkOut);
    const r = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'ride', tier: 'sedan', routeId: drop.id, date: checkOut, time: '13:00', note: 'Two bags', price: 1 } });
    expect(r.status, r.json?.error).toBe(201);
    const expected = transferRate(drop, `${checkOut}T13:00`, 'sedan', seasons).rate;
    expect(r.json.request.quotedPrice).toBe(expected);
    const lines = (await folioLines(id)).filter((c: any) => c.sourceReferenceId === r.json.request.id);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ amount: expected, chargeStatus: 'pending', category: 'transport_transfer' });
    const [dispatch] = await sql<{ data: any }[]>`select data from pms.records where collection = 'dispatchRequests' and id = ${r.json.request.id}`;
    expect(dispatch.data).toMatchObject({ bookingId: id, pickupDatetime: `${checkOut}T13:00`, dispatchStatus: 'pending_confirmation', vehicleTier: 'sedan' });
  });

  it('a date outside the stay, or inside the lead time, is refused', async () => {
    const checkOut = addCalendarDays(today, 5);
    const { id, guest } = await guestFor('checked_in', addCalendarDays(today, -1), checkOut);
    const outside = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'ride', tier: 'sedan', routeId: drop.id, date: addCalendarDays(checkOut, 1), time: '13:00' } });
    expect(outside.status).toBe(409);
    expect(outside.json.code).toBe('DATE_OUTSIDE_STAY');
    const notDeparture = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'ride', tier: 'sedan', routeId: drop.id, date: addCalendarDays(today, 2), time: '13:00' } });
    expect(notDeparture.json.code).toBe('DATE_OUTSIDE_STAY'); // a drop is on the departure day
    const tooSoon = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'ride', tier: 'sedan', routeId: sightseeing.id, date: addCalendarDays(today, 1), time: '05:00' } });
    expect(tooSoon.status).toBe(409);
    expect(tooSoon.json.code).toBe('TOO_SOON');
    const notSlot = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'ride', tier: 'sedan', routeId: drop.id, date: checkOut, time: '13:30' } });
    expect(notSlot.json.code).toBe('NOT_A_SLOT');
    expect(await folioLines(id)).toHaveLength(0);
  });

  it('a celebration is priced from the catalogue (quantity allowed by settings), pending on the folio', async () => {
    const { id, guest } = await guestFor('checked_in', addCalendarDays(today, -1), addCalendarDays(today, 3));
    const r = await guest.req('/api/stay/addons', {
      method: 'POST',
      body: { kind: 'celebration', offerId: 'cel_celebration-cake', date: addCalendarDays(today, 1), time: '19:00', quantity: 2, price: 5, totalAmount: 5 },
    });
    expect(r.status, r.json?.error).toBe(201);
    expect(r.json.order.totalAmount).toBe(2000);
    const lines = (await folioLines(id)).filter((c: any) => c.sourceReferenceId === r.json.order.id);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ amount: 2000, chargeStatus: 'pending' });
    // Celebrations are for the nights of the stay
    const lastDay = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'celebration', offerId: 'cel_celebration-cake', date: addCalendarDays(today, 3), time: '19:00' } });
    expect(lastDay.json.code).toBe('DATE_OUTSIDE_STAY');
  });

  it('before arrival: celebrations through the advance path; drops and quotes wait for check-in', async () => {
    const checkIn = addCalendarDays(today, 4);
    const { id, guest } = await guestFor('confirmed', checkIn, addCalendarDays(checkIn, 2));
    const cel = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'celebration', offerId: 'cel_celebration-cake', date: checkIn, time: '20:00' } });
    expect(cel.status, cel.json?.error).toBe(201);
    expect((await folioLines(id)).some((c: any) => c.sourceReferenceId === cel.json.order.id && c.chargeStatus === 'pending')).toBe(true);
    const dropRide = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'ride', tier: 'sedan', routeId: drop.id, date: addCalendarDays(checkIn, 2), time: '13:00' } });
    expect(dropRide.status).toBe(403);
    const quote = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'ride_quote', tier: 'sedan', date: checkIn, time: '13:00', destination: 'Tiger Hill' } });
    expect(quote.status).toBe(403);
  });

  it('a sightseeing quote is a free request for staff, not a charge', async () => {
    const { id, guest } = await guestFor('checked_in', addCalendarDays(today, -1), addCalendarDays(today, 5));
    const r = await guest.req('/api/stay/addons', { method: 'POST', body: { kind: 'ride_quote', tier: 'sedan', date: addCalendarDays(today, 3), time: '05:00', destination: 'Tiger Hill' } });
    expect(r.status, r.json?.error).toBe(201);
    const [row] = await sql<{ label: string; status: string }[]>`select label, status from pms.service_requests where id = ${r.json.request.id}`;
    expect(row).toMatchObject({ label: 'Cab quote: Tiger Hill', status: 'received' });
    expect(await folioLines(id)).toHaveLength(0);
  });
});
