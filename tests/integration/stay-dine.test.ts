/**
 * Guest app Dine: an order from a checked-in guest's cart goes through the existing food
 * order path, priced on the server, as exactly one pending line on that booking's folio.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/stay-dine.test.ts
 *
 * Never point this at the live site or database: it creates a test room (961), bookings and
 * orders, and changes the kitchen hours while it runs.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, clearRooms, deskBooking, ensureTestRoom, insertBooking, removeTestRoom, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;
const ROOM = { id: 'room-it-961', roomNumber: 961 };

run('Guest app: Dine (integration)', () => {
  const admin = new Client();
  const sql = canRun ? testDb() : (null as never);
  const today = todayInIST();
  let mainBefore: unknown = null;
  let dishes: any[] = [];

  const folioLines = async (bookingId: string) => {
    const rows = await sql<{ data: any }[]>`select data from pms.records where collection = 'folios' and data->>'bookingId' = ${bookingId}`;
    return rows.flatMap((r) => r.data.charges || []);
  };
  const guestIn = async (state: 'pre_arrival' | 'arrival_day' | 'in_house' | 'departed' | 'cancelled') => {
    const id = `bk-it-dine-${state}-${uid()}`;
    const dates = {
      pre_arrival: [addCalendarDays(today, 3), addCalendarDays(today, 5), 'confirmed'],
      arrival_day: [today, addCalendarDays(today, 2), 'confirmed'],
      in_house: [addCalendarDays(today, -1), addCalendarDays(today, 2), 'checked_in'],
      departed: [addCalendarDays(today, -3), addCalendarDays(today, -1), 'checked_out'],
      cancelled: [addCalendarDays(today, 3), addCalendarDays(today, 4), 'confirmed'],
    }[state];
    await clearRooms(sql, [ROOM.id]);
    const record = deskBooking({ id, roomId: ROOM.id, roomNumber: ROOM.roomNumber, checkInDate: dates[0], checkOutDate: dates[1] });
    await insertBooking(sql, record, dates[2] as any);
    const link = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
    expect(link.status, link.json?.error).toBe(201);
    if (state === 'cancelled') await insertBooking(sql, record, 'cancelled');
    const guest = new Client();
    await guest.raw(link.json.path);
    return { id, guest };
  };
  const setKitchen = async (kitchen: unknown) => {
    const current = ((await sql`select value from pms.settings where key = 'guest_app'`)[0]?.value as any) || {};
    await sql`insert into pms.settings (key, value, updated_by) values ('guest_app', ${sql.json({ ...current, kitchen } as never)}, 'test')
              on conflict (key) do update set value = excluded.value`;
  };

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    await ensureTestRoom(admin, ROOM.id, ROOM.roomNumber, 'Dine Test Room');
    dishes = (await new Client().req('/api/addons')).json.data.menuItems.filter((m: any) => m.isAvailable && m.price > 0);
    expect(dishes.length).toBeGreaterThan(1);
    mainBefore = (await sql`select value from pms.settings where key = 'guest_app'`)[0]?.value ?? null;
    await setKitchen({ enabled: false });
  });

  afterAll(async () => {
    if (mainBefore === null) await sql`delete from pms.settings where key = 'guest_app'`;
    else await sql`update pms.settings set value = ${sql.json(mainBefore as never)} where key = 'guest_app'`;
    await clearRooms(sql, [ROOM.id]);
    await removeTestRoom(admin, ROOM.id);
    await sql.end();
  });

  it('a checked-in guest’s cart order makes exactly one pending folio line, priced by the server', async () => {
    const { id, guest } = await guestIn('in_house');
    const [a, b] = dishes;
    const before = await folioLines(id);
    const r = await guest.req('/api/stay/orders', {
      method: 'POST',
      body: {
        items: [
          { menuItemId: a.id, quantity: 2, unitPrice: 1, price: 1 },
          { menuItemId: b.id, quantity: 1, unitPrice: 1 },
        ],
        deliverTo: 'room',
        instructions: 'Less spicy',
        totalAmount: 3,
        subtotal: 3,
      },
    });
    expect(r.status, r.json?.error).toBe(201);
    const expected = a.price * 2 + b.price;
    expect(r.json.order.totalAmount).toBe(expected);
    expect(r.json.order.status).toBe('pending_manager_approval');
    const after = await folioLines(id);
    const added = after.filter((c: any) => !before.some((x: any) => x.id === c.id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ amount: expected, chargeStatus: 'pending', category: 'food_beverage', sourceReferenceId: r.json.order.id });
    const [order] = await sql<{ data: any }[]>`select data from pms.records where collection = 'foodOrders' and id = ${r.json.order.id}`;
    expect(order.data.bookingId).toBe(id);
    expect(order.data.specialInstructions).toContain(`Room ${ROOM.roomNumber}`);
  });

  it('dishes outside their serving time are refused', async () => {
    const { guest } = await guestIn('in_house');
    const dish = dishes[0];
    // A breakfast-style window that is never "now": it starts two hours from now
    const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
    const at = (h: number) => `${String((istNow.getUTCHours() + h) % 24).padStart(2, '0')}:00`;
    await setKitchen({ enabled: true, days: {}, categories: { [dish.categoryId]: { from: at(2), to: at(3) } } });
    const r = await guest.req('/api/stay/orders', { method: 'POST', body: { items: [{ menuItemId: dish.id, quantity: 1 }] } });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('NOT_SERVED_NOW');
    await setKitchen({ enabled: false });
  });

  for (const state of ['pre_arrival', 'arrival_day', 'departed', 'cancelled'] as const) {
    it(`${state}: food orders are refused and nothing reaches the folio`, async () => {
      const { id, guest } = await guestIn(state);
      const r = await guest.req('/api/stay/orders', { method: 'POST', body: { items: [{ menuItemId: dishes[0].id, quantity: 1 }] } });
      expect(r.status).toBe(403);
      expect(await folioLines(id)).toHaveLength(0);
    });
  }
});
