/**
 * Managers adding food, transfers, rentals and celebrations to a guest's bill from the CRM,
 * against a running server and a TEST database.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... npx vitest run tests/integration/desk-charges.test.ts
 *
 * Skipped unless TEST_BASE_URL is set. Never point this at the live site: it creates a test
 * room (903), a manager and a kitchen account, and bookings. Start the server with DISABLE_RATE_LIMIT=1.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { rentalRate, transferRate } from '@/lib/transport-pricing';

const BASE = process.env.TEST_BASE_URL || '';
const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD || '';
const run = BASE ? describe : describe.skip;

class Client {
  private cookies = new Map<string, string>();
  async req(path: string, init: { method?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = {};
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookies.size) headers.Cookie = Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + path, { method: init.method || 'GET', headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined, redirect: 'manual' });
    for (const c of (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() || []) {
      const [pair, ...attrs] = c.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (attrs.some((a) => /max-age=0/i.test(a)) || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  async signIn(email: string, password: string, newPassword?: string) {
    let r = await this.req('/api/auth/login', { method: 'POST', body: { email, password } });
    // Another test file may already have changed the first admin's password.
    if (r.status !== 200 && newPassword) {
      r = await this.req('/api/auth/login', { method: 'POST', body: { email, password: newPassword } });
      if (r.status === 200) return r.json.user;
    }
    if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status} ${r.json?.error}`);
    if (r.json.user?.mustChangePassword && newPassword) {
      const c = await this.req('/api/auth/password', { method: 'POST', body: { currentPassword: password, newPassword } });
      if (c.status !== 200) throw new Error(`password change failed: ${c.status} ${c.json?.error}`);
    }
    return r.json.user;
  }
}

const today = todayInIST();
const ROOM_ID = 'room-it-903';
const MANAGER_NAME = 'IT Desk Manager';

run('Manager adds items to a guest bill (integration)', () => {
  const admin = new Client();
  const manager = new Client();
  const kitchen = new Client();
  const staffIds: string[] = [];
  const bookingIds: string[] = [];
  let inHouse: any;
  let upcoming: any;
  let catalogue: any;
  let seasons: any[] = [];

  const makeBooking = async (id: string, checkInDate: string, checkOutDate: string, status: 'checked_in' | 'confirmed', name: string) => {
    const nights = 2;
    const record = {
      id,
      bookingReference: '',
      roomId: ROOM_ID,
      roomNumber: 903,
      roomName: 'Desk Charges Test Room',
      guestId: `guest-${id}`,
      guest: {
        id: `guest-${id}`, fullName: name, phone: '9000000203', idType: 'Passport', idNumber: 'P7654321',
        nationality: 'Indian', documentStatus: 'submitted', totalLifetimeStays: 1,
      },
      checkInDate,
      checkOutDate,
      tapeStatus: status,
      bookingStatus: status,
      mealPlan: 'CP',
      adultsCount: 2,
      childrenCount: 0,
      roomRatePerNight: 4000,
      totalNights: nights,
      totalRoomAmount: 8000,
      documentStatus: 'submitted',
    };
    const r = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'crmBookings', op: 'upsert', id, record }] } });
    expect(r.json.results[0].ok, r.json.results[0].error).toBe(true);
    bookingIds.push(id);
    return r.json.results[0].record;
  };
  const folioOf = async (bookingId: string) => (await manager.req(`/api/orders?folio=true&booking=${bookingId}`)).json?.folio;
  const newStaff = async (client: Client, role: 'manager' | 'kitchen_staff', fullName: string) => {
    const email = `it-desk-${role}-${Date.now()}@example.com`;
    const c = await admin.req('/api/staff', { method: 'POST', body: { fullName, email, role, password: 'TempPass123' } });
    expect(c.status, c.json?.error).toBe(201);
    staffIds.push(c.json.staff.id);
    await client.signIn(email, 'TempPass123', 'DeskPass456!');
    return c.json.staff;
  };

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    const state = await admin.req('/api/crm/state');
    const room = { ...state.json.state.physicalRooms[0], id: ROOM_ID, roomNumber: 903, name: 'Desk Charges Test Room', currentStatus: 'checked_in' };
    const r = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'physicalRooms', op: 'upsert', id: ROOM_ID, record: room }] } });
    expect(r.json.results[0].ok, r.json.results[0].error).toBe(true);

    await newStaff(manager, 'manager', MANAGER_NAME);
    await newStaff(kitchen, 'kitchen_staff', 'IT Kitchen');

    const stamp = Date.now();
    inHouse = await makeBooking(`bk-it-desk-in-${stamp}`, today, addCalendarDays(today, 2), 'checked_in', 'Desk Inhouse Guest');
    upcoming = await makeBooking(`bk-it-desk-up-${stamp}`, addCalendarDays(today, 10), addCalendarDays(today, 12), 'confirmed', 'Desk Upcoming Guest');

    catalogue = (await new Client().req('/api/addons')).json.data;
    seasons = (await new Client().req('/api/tariffs')).json.data.seasonalDateRanges;
  });

  afterAll(async () => {
    await admin.req('/api/crm/mutate', {
      method: 'POST',
      body: { ops: [...bookingIds.map((id) => ({ collection: 'crmBookings', op: 'delete', id })), { collection: 'physicalRooms', op: 'delete', id: ROOM_ID }] },
    });
    for (const id of staffIds) await admin.req(`/api/staff/${id}`, { method: 'DELETE' });
  });

  it('food for an in-house guest: priced from the menu, straight to the kitchen, posted under the manager, no payment', async () => {
    const before = await folioOf(inHouse.id);
    const item = catalogue.menuItems.find((m: any) => m.isAvailable);
    const r = await manager.req('/api/orders', {
      method: 'POST',
      body: { type: 'food_order', bookingId: inHouse.id, items: [{ menuItemId: item.id, quantity: 3, unitPrice: 1 }], totalAmount: 1 },
    });
    expect(r.status, r.json?.error).toBe(201);
    const { order, folio, activity } = r.json;
    expect(order.totalAmount).toBe(item.price * 3);
    expect(order.status).toBe('accepted_kitchen');
    expect(order.placedByStaffName).toBe(MANAGER_NAME);
    expect(order.approvedByManagerName).toBe(MANAGER_NAME);

    const line = folio.charges.find((c: any) => c.sourceReferenceId === order.id);
    expect(line).toMatchObject({ category: 'food_beverage', chargeStatus: 'posted', amount: item.price * 3, postedByName: MANAGER_NAME });
    expect(line.taxAmount || 0).toBe(0); // GST is off
    expect(folio.netPayable).toBe((before?.netPayable || 0) + item.price * 3);
    expect(folio.totalPaid).toBe(before?.totalPaid || 0);
    expect(folio.payments.length).toBe(before?.payments.length || 0);
    expect(activity).toMatchObject({ action: 'charge_added', managerName: MANAGER_NAME, bookingId: inHouse.id, amount: item.price * 3 });

    // The kitchen sees it as a live order; the manager's activity log has the entry
    const k = await kitchen.req('/api/crm/state');
    expect(k.json.state.foodOrders.find((o: any) => o.id === order.id)?.status).toBe('accepted_kitchen');
    const m = await manager.req('/api/crm/state');
    expect(m.json.state.activityLogs.some((a: any) => a.id === activity.id && a.managerName === MANAGER_NAME)).toBe(true);
  });

  it('food and a celebration for an upcoming (confirmed) booking', async () => {
    const item = catalogue.menuItems.find((m: any) => m.isAvailable);
    const before = (await folioOf(upcoming.id))?.netPayable || 0;
    const food = await manager.req('/api/orders', { method: 'POST', body: { type: 'food_order', bookingId: upcoming.id, items: [{ menuItemId: item.id, quantity: 1 }] } });
    expect(food.status, food.json?.error).toBe(201);
    const cel = await manager.req('/api/orders', { method: 'POST', body: { type: 'special_request', bookingId: upcoming.id, celebrationId: 'celebration-cake', notes: 'Anniversary', price: 1 } });
    expect(cel.status, cel.json?.error).toBe(201);
    expect(cel.json.order.totalAmount).toBe(1000);
    const line = cel.json.folio.charges.find((c: any) => c.sourceReferenceId === cel.json.order.id);
    expect(line).toMatchObject({ chargeStatus: 'posted', amount: 1000, postedByName: MANAGER_NAME });
    expect(cel.json.folio.netPayable).toBe(before + item.price + 1000);
  });

  it('a transfer: priced on the server from the route, tier, season and add-on stops', async () => {
    const route = catalogue.transferRoutes.find((x: any) => (x.modifiers || []).length > 0) || catalogue.transferRoutes[0];
    const pickup = `${addCalendarDays(today, 10)}T09:30`;
    const mods = (route.modifiers || []).slice(0, 1).map((m: any) => m.name);
    const expected = transferRate(route, pickup, 'suv', seasons).rate + (route.modifiers || []).slice(0, 1).reduce((s: number, m: any) => s + m.extraCharge, 0);
    const r = await manager.req('/api/guest/transport', {
      method: 'POST',
      body: { serviceType: 'point_to_point', bookingId: upcoming.id, routeId: route.id, vehicleTier: 'suv', modifiers: mods, pickupDatetime: pickup, quotedPrice: 1 },
    });
    expect(r.status, r.json?.error).toBe(201);
    expect(r.json.request.quotedPrice).toBe(expected);
    expect(r.json.request.placedByStaffName).toBe(MANAGER_NAME);
    const line = r.json.folio.charges.find((c: any) => c.sourceReferenceId === r.json.request.id);
    expect(line).toMatchObject({ category: 'transport_transfer', chargeStatus: 'posted', amount: expected, postedByName: MANAGER_NAME });
    expect(r.json.activity).toMatchObject({ action: 'charge_added', managerName: MANAGER_NAME, amount: expected });
  });

  it('a rental: priced per day on the server', async () => {
    const vehicle = catalogue.rentalVehicles.find((v: any) => v.isAvailable);
    const from = `${today}T10:00`;
    const to = `${addCalendarDays(today, 2)}T10:00`;
    const expected = rentalRate(vehicle, from, to, seasons).totalRate;
    const r = await manager.req('/api/guest/transport', {
      method: 'POST',
      body: { serviceType: 'vehicle_rental', bookingId: inHouse.id, rentalVehicleId: vehicle.id, pickupDatetime: from, returnDatetime: to },
    });
    expect(r.status, r.json?.error).toBe(201);
    expect(r.json.request.quotedPrice).toBe(expected);
    const line = r.json.folio.charges.find((c: any) => c.sourceReferenceId === r.json.request.id);
    expect(line).toMatchObject({ category: 'vehicle_rental', chargeStatus: 'posted', amount: expected, postedByName: MANAGER_NAME });
  });

  it('kitchen accounts are refused on the server, for every kind and for reading the bill', async () => {
    const item = catalogue.menuItems.find((m: any) => m.isAvailable);
    const attempts = [
      kitchen.req('/api/orders', { method: 'POST', body: { type: 'food_order', bookingId: inHouse.id, items: [{ menuItemId: item.id, quantity: 1 }] } }),
      kitchen.req('/api/orders', { method: 'POST', body: { type: 'special_request', bookingId: inHouse.id, celebrationId: 'celebration-cake' } }),
      kitchen.req('/api/guest/transport', {
        method: 'POST',
        body: { serviceType: 'point_to_point', bookingId: inHouse.id, routeId: catalogue.transferRoutes[0].id, vehicleTier: 'sedan', pickupDatetime: `${today}T18:00` },
      }),
      kitchen.req('/api/guest/transport', {
        method: 'POST',
        body: { serviceType: 'vehicle_rental', bookingId: inHouse.id, rentalVehicleId: catalogue.rentalVehicles[0].id, pickupDatetime: `${today}T10:00`, returnDatetime: `${addCalendarDays(today, 1)}T10:00` },
      }),
      kitchen.req(`/api/orders?folio=true&booking=${inHouse.id}`),
    ];
    for (const r of await Promise.all(attempts)) expect(r.status).toBe(403);
    // Nor through the CRM sync
    const sync = await kitchen.req('/api/crm/mutate', {
      method: 'POST',
      body: { ops: [{ collection: 'foodOrders', op: 'upsert', id: 'ord-kitchen-x', record: { id: 'ord-kitchen-x', bookingId: inHouse.id, totalAmount: 1 } }] },
    });
    expect(sync.json.results[0].ok).toBe(false);
  });

  it('anonymous callers are refused', async () => {
    const anon = new Client();
    const food = await anon.req('/api/orders', { method: 'POST', body: { type: 'food_order', bookingId: inHouse.id, items: [{ menuItemId: 'x', quantity: 1 }] } });
    expect(food.status).toBe(401);
    const cab = await anon.req('/api/guest/transport', {
      method: 'POST',
      body: { serviceType: 'point_to_point', bookingId: inHouse.id, routeId: catalogue.transferRoutes[0].id, pickupDatetime: `${today}T18:00` },
    });
    expect(cab.status).toBe(401);
  });

  it('cancelled bookings take no new items', async () => {
    const gone = await makeBooking(`bk-it-desk-cx-${Date.now()}`, addCalendarDays(today, 20), addCalendarDays(today, 22), 'confirmed', 'Desk Cancelled Guest');
    const cx = await admin.req('/api/bookings/cancel', { method: 'POST', body: { bookingId: gone.id, reason: 'Integration test cancel' } });
    expect(cx.status, cx.json?.error).toBe(200);
    const r = await manager.req('/api/orders', { method: 'POST', body: { type: 'special_request', bookingId: gone.id, celebrationId: 'celebration-cake' } });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('BOOKING_NOT_OPEN');
  });

  it('the bill adds up: every desk item is a posted charge and nothing was collected', async () => {
    for (const b of [inHouse, upcoming]) {
      const folio = await folioOf(b.id);
      const posted = folio.charges.filter((c: any) => c.chargeStatus === 'posted').reduce((s: number, c: any) => s + c.amount, 0);
      expect(folio.netPayable).toBe(posted - (folio.discountAmount || 0));
      expect(folio.totalPaid).toBe(0);
      expect(folio.balanceDue).toBe(folio.netPayable);
    }
  });
});
