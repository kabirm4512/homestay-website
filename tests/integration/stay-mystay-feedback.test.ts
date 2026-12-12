/**
 * Guest app My Stay and feedback: a food order shows in My Stay (timeline and the bill's
 * "awaiting confirmation" lines); feedback saves for every rating, one per booking and
 * editable; the Google review link comes back the same for 1 star as for 5; ratings of 3 or
 * less alert the owner; feedback is open in house and after departure only.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/stay-mystay-feedback.test.ts
 *
 * Never point this at the live site or database: it creates a test room (996), bookings and
 * orders, and sets the guest app's Google review link while it runs (then restores it).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, clearRooms, deskBooking, ensureTestRoom, insertBooking, removeTestRoom, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;
const ROOM = { id: 'room-it-996', roomNumber: 996 };
const REVIEW_URL = 'https://g.page/r/it-test-review';

run('Guest app: My Stay and feedback (integration)', () => {
  const admin = new Client();
  const sql = canRun ? testDb() : (null as never);
  const today = todayInIST();
  let mainBefore: unknown = null;

  const guestIn = async (state: 'pre_arrival' | 'in_house' | 'departed') => {
    const id = `bk-it-me-${state}-${uid()}`;
    const dates = {
      pre_arrival: [addCalendarDays(today, 3), addCalendarDays(today, 5), 'confirmed'],
      in_house: [addCalendarDays(today, -1), addCalendarDays(today, 2), 'checked_in'],
      departed: [addCalendarDays(today, -3), addCalendarDays(today, -1), 'checked_out'],
    }[state];
    await clearRooms(sql, [ROOM.id]);
    await insertBooking(sql, deskBooking({ id, roomId: ROOM.id, roomNumber: ROOM.roomNumber, checkInDate: dates[0], checkOutDate: dates[1] }), dates[2] as any);
    const link = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
    expect(link.status, link.json?.error).toBe(201);
    const guest = new Client();
    await guest.raw(link.json.path);
    return { id, guest };
  };
  const ownerAlerts = async (bookingRef: string) =>
    sql<{ data: any }[]>`select data from pms.records where collection = 'staffAlerts' and data->>'type' = 'feedback' and data->>'orderDetails' like ${`%${bookingRef}%`}`;

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    await ensureTestRoom(admin, ROOM.id, ROOM.roomNumber, 'My Stay Test Room');
    mainBefore = (await sql`select value from pms.settings where key = 'guest_app'`)[0]?.value ?? null;
    const current = (mainBefore as any) || {};
    await sql`insert into pms.settings (key, value, updated_by) values ('guest_app', ${sql.json({ ...current, links: { ...(current.links || {}), googleReviewUrl: REVIEW_URL }, kitchen: { enabled: false } } as never)}, 'test')
              on conflict (key) do update set value = excluded.value`;
  });

  afterAll(async () => {
    if (mainBefore === null) await sql`delete from pms.settings where key = 'guest_app'`;
    else await sql`update pms.settings set value = ${sql.json(mainBefore as never)} where key = 'guest_app'`;
    await sql`delete from pms.guest_feedback where booking_id like 'bk-it-me-%'`;
    await clearRooms(sql, [ROOM.id]);
    await removeTestRoom(admin, ROOM.id);
    await sql.end();
  });

  it('a food order shows in My Stay: in the timeline and as an unbilled line on the bill', async () => {
    const { guest } = await guestIn('in_house');
    const dish = (await new Client().req('/api/addons')).json.data.menuItems.find((m: any) => m.isAvailable && m.price > 0);
    const r = await guest.req('/api/stay/orders', { method: 'POST', body: { items: [{ menuItemId: dish.id, quantity: 2 }], deliverTo: 'room' } });
    expect(r.status, r.json?.error).toBe(201);
    const page = await guest.req('/stay/me');
    expect(page.status).toBe(200);
    expect(page.text).toContain(`2× ${dish.name}`);
    expect(page.text).toContain('orderStatus.awaiting'); // chip key in the page data
    const bill = await guest.req('/stay/me?view=bill');
    // Receipts are drawn in the browser from the bill data: the unconfirmed order is there as a
    // pending line (printed under "Awaiting confirmation – not billed").
    expect(bill.text).toMatch(/pendingLines[^\]]*\{/);
    expect(bill.text).toContain(dish.name);
  });

  it('feedback saves for every rating; the Google link is the same for 1 star and 5; low ratings alert the owner', async () => {
    const low = await guestIn('in_house');
    const ref = (await sql`select reference from pms.bookings where id = ${low.id}`)[0].reference as string;
    const one = await low.guest.req('/api/stay/feedback', { method: 'PUT', body: { rating: 1, comment: 'Geyser did not work' } });
    expect(one.status, one.json?.error).toBe(200);
    expect(one.json.feedback.rating).toBe(1);
    expect(one.json.googleReviewUrl).toBe(REVIEW_URL);
    const alerts = await ownerAlerts(ref);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].data.audience).toBe('admin');

    // One per booking, editable.
    const edit = await low.guest.req('/api/stay/feedback', { method: 'PUT', body: { rating: 4 } });
    expect(edit.json.feedback.rating).toBe(4);
    expect((await sql`select count(*)::int as n from pms.guest_feedback where booking_id = ${low.id}`)[0].n).toBe(1);
    expect((await ownerAlerts(ref)).length).toBe(1);

    const high = await guestIn('departed');
    const highRef = (await sql`select reference from pms.bookings where id = ${high.id}`)[0].reference as string;
    const five = await high.guest.req('/api/stay/feedback', { method: 'PUT', body: { rating: 5 } });
    expect(five.status).toBe(200);
    expect(five.json.googleReviewUrl).toBe(one.json.googleReviewUrl);
    // Same response shape whatever the rating: nothing to route on.
    expect(Object.keys(five.json).sort()).toEqual(Object.keys(one.json).sort());
    expect((await ownerAlerts(highRef)).length).toBe(0);

    const list = await admin.req('/api/stay-admin/feedback');
    expect(list.status).toBe(200);
    expect(list.json.feedback.some((f: any) => f.bookingId === low.id && f.rating === 4)).toBe(true);
  });

  it('feedback is open in house and after departure, not before arrival', async () => {
    const { guest } = await guestIn('pre_arrival');
    expect((await guest.req('/api/stay/feedback', { method: 'PUT', body: { rating: 5 } })).status).toBe(403);
    expect((await new Client().req('/api/stay/feedback', { method: 'PUT', body: { rating: 5 } })).status).toBe(401);
  });

  it('My Stay is read-only after departure (no ordering) and staff get the property header for bills', async () => {
    const { guest } = await guestIn('departed');
    const page = await guest.req('/stay/me');
    expect(page.status).toBe(200);
    expect(page.text).toContain('Your stay has ended');
    expect((await guest.req('/api/stay/orders', { method: 'POST', body: { items: [{ menuItemId: 'x', quantity: 1 }] } })).status).toBe(403);
    const p = await admin.req('/api/stay-admin/property');
    expect(p.status).toBe(200);
    expect(typeof p.json.property.name).toBe('string');
    expect((await guest.req('/api/stay-admin/property')).status).toBe(401);
  });
});
