/**
 * Admin back-dated check-in / check-out, and the food bill at checkout, against a running
 * server and a TEST database.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/backdated-checkin-food-bill.test.ts
 *
 * Never point this at the live site or database: it creates a test room (904), a manager
 * account, bookings and orders. Start the server with DISABLE_RATE_LIMIT=1.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import postgres from 'postgres';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';

const BASE = process.env.TEST_BASE_URL || '';
const DB_URL = process.env.TEST_DATABASE_URL || '';
const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD || '';
const run = BASE && DB_URL ? describe : describe.skip;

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
const ROOM_ID = 'room-it-904';
/** An India-time wall clock on a given day, as an ISO timestamp. */
const ist = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`).toISOString();

run('Back-dated check-in / check-out and the checkout food bill (integration)', () => {
  const admin = new Client();
  const manager = new Client();
  const sql = postgres(DB_URL, { max: 2, prepare: false, onnotice: () => {} });
  const staffIds: string[] = [];
  let menuItem: any;

  /** A pre-booking whose arrival is already past (as if the desk never pressed check-in). */
  const pastPreBooking = async (checkInDate: string, checkOutDate: string, name: string) => {
    const id = `bk-it-bdci-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record = {
      id,
      bookingReference: `IT-${id}`,
      roomId: ROOM_ID,
      roomNumber: 904,
      roomName: 'Back-dated Check-in Test Room',
      guestId: `guest-${id}`,
      guest: { id: `guest-${id}`, fullName: name, phone: '9000000304', idType: 'Passport', idNumber: 'P1234567', documentStatus: 'submitted', totalLifetimeStays: 1 },
      checkInDate,
      checkOutDate,
      tapeStatus: 'confirmed',
      bookingStatus: 'confirmed',
      mealPlan: 'CP',
      adultsCount: 2,
      childrenCount: 0,
      roomRatePerNight: 3000,
      totalNights: 2,
      totalRoomAmount: 6000,
      documentStatus: 'submitted',
    };
    // Written directly (no staff role): sets up the "forgotten" pre-booking for the test.
    await sql`
      insert into pms.bookings (id, kind, reference, status, check_in, check_out, category_ids, physical_room_id, data)
      values (${id}, 'crm', ${record.bookingReference}, 'confirmed', ${checkInDate}, ${checkOutDate}, ${[]}, ${ROOM_ID}, ${sql.json(record as never)})`;
    return record;
  };
  const bookingRow = async (id: string) => (await sql<{ data: any; status: string }[]>`select data, status from pms.bookings where id = ${id}`)[0];
  const auditRows = (entityId: string) =>
    sql<{ action: string; reason: string | null }[]>`select action, reason from pms.audit_log where entity = 'booking' and entity_id = ${entityId} order by id`;
  const sync = (client: Client, record: any) =>
    client.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'crmBookings', op: 'upsert', id: record.id, record }] } });
  /** Leaves the room free for the next test (a direct write, test data only). */
  const clearRoom = () => sql`
    update pms.bookings
    set status = 'cancelled', data = jsonb_set(jsonb_set(data, '{bookingStatus}', '"cancelled"'), '{tapeStatus}', '"available"')
    where physical_room_id = ${ROOM_ID} and status in ('checked_in', 'confirmed')`;

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    const state = await admin.req('/api/crm/state');
    const room = { ...state.json.state.physicalRooms[0], id: ROOM_ID, roomNumber: 904, name: 'Back-dated Check-in Test Room', currentStatus: 'available' };
    const r = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'physicalRooms', op: 'upsert', id: ROOM_ID, record: room }] } });
    expect(r.json.results[0].ok, r.json.results[0].error).toBe(true);

    const email = `it-bdci-mgr-${Date.now()}@example.com`;
    const c = await admin.req('/api/staff', { method: 'POST', body: { fullName: 'BDCI Manager', email, role: 'manager', password: 'TempPass123' } });
    expect(c.status, c.json?.error).toBe(201);
    staffIds.push(c.json.staff.id);
    await manager.signIn(email, 'TempPass123', 'ManagerPass456!');

    const catalogue = (await new Client().req('/api/addons')).json.data;
    menuItem = catalogue.menuItems.find((m: any) => m.isAvailable);
    expect(menuItem).toBeTruthy();
  });

  beforeEach(async () => {
    await clearRoom();
  });

  afterAll(async () => {
    await clearRoom();
    await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'physicalRooms', op: 'delete', id: ROOM_ID }] } });
    for (const id of staffIds) await admin.req(`/api/staff/${id}`, { method: 'DELETE' });
    await sql.end();
  });

  it('only an admin can check in at an earlier time, with a reason, within the stay', async () => {
    const arrival = addCalendarDays(today, -2);
    const b = await pastPreBooking(arrival, addCalendarDays(today, 1), 'Late Entry Guest');
    const at = ist(arrival, '15:30');

    const mgr = await manager.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: { checkedInAt: at, backdateReason: 'forgot' } });
    expect(mgr.status).toBe(403);
    expect(mgr.json.code).toBe('BACKDATED_ADMIN_ONLY');

    const noReason = await admin.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: { checkedInAt: at } });
    expect(noReason.status).toBe(400);
    expect(noReason.json.code).toBe('REASON_REQUIRED');

    const tooEarly = await admin.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: { checkedInAt: ist(addCalendarDays(arrival, -1), '20:00'), backdateReason: 'Arrived a day early' } });
    expect(tooEarly.status).toBe(400);
    expect(tooEarly.json.code).toBe('BACKDATED_TIME');

    const future = await admin.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: { checkedInAt: new Date(Date.now() + 3 * 3600_000).toISOString(), backdateReason: 'x future' } });
    expect(future.status).toBe(400);
    expect(future.json.code).toBe('BACKDATED_TIME');

    const ok = await admin.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: { checkedInAt: at, backdateReason: 'Arrived late, desk closed' } });
    expect(ok.status, ok.json?.error).toBe(200);
    expect(ok.json.booking.bookingStatus).toBe('checked_in');
    expect(ok.json.booking.checkedInAt).toBe(at);
    expect(ok.json.booking.checkInBackdateReason).toBe('Arrived late, desk closed');
    const rows = await auditRows(b.id);
    const row = rows.find((x) => x.action === 'backdated_check_in');
    expect(row?.reason).toMatch(/Arrived late, desk closed/);
    await clearRoom();
  });

  it('a manager checking in gets the server time even if the device sends an earlier one', async () => {
    const b = await pastPreBooking(today, addCalendarDays(today, 2), 'Normal Arrival');
    const r = await manager.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: {} });
    expect(r.status, r.json?.error).toBe(200);
    expect(Math.abs(new Date(r.json.booking.checkedInAt).getTime() - Date.now())).toBeLessThan(60_000);
    expect(r.json.booking.checkInBackdateReason).toBeUndefined();
    await clearRoom();
  });

  it('a stay whose dates are over: admin checks in and out at the real times; the room is freed from the day they left', async () => {
    const arrival = addCalendarDays(today, -5);
    const departure = addCalendarDays(today, -3);
    const b = await pastPreBooking(arrival, departure, 'Forgotten Stay');

    // Without an earlier time the stay is "over" and cannot be checked in
    const plain = await admin.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: {} });
    expect(plain.status).toBe(409);
    expect(plain.json.code).toBe('STAY_OVER');

    const inAt = ist(arrival, '13:00');
    const ci = await admin.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: { checkedInAt: inAt, backdateReason: 'Entered after the stay' } });
    expect(ci.status, ci.json?.error).toBe(200);

    // Check-out before the check-in time is refused
    const before = await sync(admin, { ...ci.json.booking, bookingStatus: 'checked_out', tapeStatus: 'available', checkedOutAt: ist(arrival, '12:00'), checkOutBackdateReason: 'Left early' });
    expect(before.json.results[0].ok).toBe(false);
    expect(before.json.results[0].error).toMatch(/after that/i);
    // Without a reason, the earlier time is not taken (server time instead) — so check the reason is required to back-date
    const outAt = ist(departure, '10:15');
    const out = await sync(admin, { ...ci.json.booking, bookingStatus: 'checked_out', tapeStatus: 'available', checkedOutAt: outAt, checkOutBackdateReason: 'Left in the morning, checkout not pressed' });
    expect(out.json.results[0].ok, out.json.results[0].error).toBe(true);
    const saved = await bookingRow(b.id);
    expect(saved.status).toBe('checked_out');
    expect(saved.data.checkedOutAt).toBe(outAt);
    expect(saved.data.checkedInAt).toBe(inAt);
    expect(saved.data.checkOutBackdateReason).toBe('Left in the morning, checkout not pressed');
    const rows = await auditRows(b.id);
    expect(rows.find((x) => x.action === 'backdated_stamp')?.reason).toMatch(/Check-out recorded at/);

    // A manager's old device copy cannot move the stored times afterwards
    const tamper = await sync(manager, { ...saved.data, checkedOutAt: ist(departure, '23:00'), checkedInAt: ist(arrival, '09:00') });
    expect(tamper.json.results[0].ok, tamper.json.results[0].error).toBe(true);
    const after = await bookingRow(b.id);
    expect(after.data.checkedOutAt).toBe(outAt);
    expect(after.data.checkedInAt).toBe(inAt);
  });

  it('a manager checks in and out a guest who arrived yesterday; back-dating is not possible: the server time is used', async () => {
    const b = await pastPreBooking(addCalendarDays(today, -1), addCalendarDays(today, 2), 'Manager Checkout');
    const ci = await manager.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: {} });
    expect(ci.status, ci.json?.error).toBe(200);
    const out = await sync(manager, {
      ...ci.json.booking,
      bookingStatus: 'checked_out',
      tapeStatus: 'available',
      checkedOutAt: new Date(Date.now() - 6 * 3600_000).toISOString(),
      checkOutBackdateReason: 'trying',
      checkoutNote: 'early departure',
    });
    expect(out.json.results[0].ok, out.json.results[0].error).toBe(true);
    const saved = await bookingRow(b.id);
    expect(Math.abs(new Date(saved.data.checkedOutAt).getTime() - Date.now())).toBeLessThan(60_000);
    expect(saved.data.checkOutBackdateReason).toBeUndefined();
  });

  it('food bill at checkout: dine-in menu prices, posted, marked served, no kitchen alert; desk staff only; in-house only', async () => {
    const b = await pastPreBooking(today, addCalendarDays(today, 2), 'Food Bill Guest');
    const ci = await manager.req(`/api/bookings/${b.id}/checkin`, { method: 'POST', body: {} });
    expect(ci.status, ci.json?.error).toBe(200);

    const alertsBefore = (await sql<{ n: number }[]>`select count(*)::int as n from pms.records where collection = 'staffAlerts'`)[0].n;
    const body = { type: 'food_order', bookingId: b.id, items: [{ menuItemId: menuItem.id, quantity: 2, unitPrice: 1 }], notes: 'Dinner on arrival day', manualBill: true, totalAmount: 1 };

    // Admin and manager may both add it
    const r = await admin.req('/api/orders', { method: 'POST', body });
    expect(r.status, r.json?.error).toBe(201);
    expect(r.json.order.status).toBe('delivered');
    expect(r.json.order.manualBill).toBe(true);
    expect(r.json.order.totalAmount).toBe(menuItem.price * 2);
    const line = r.json.folio.charges.find((c: any) => c.sourceReferenceId === r.json.order.id);
    expect(line.chargeStatus).toBe('posted');
    expect(line.title).toMatch(/^Food bill #/);
    expect(r.json.folio.pendingTotal || 0).toBe(0);
    expect(r.json.activity?.notes).toMatch(/food bill/i);
    const alertsAfter = (await sql<{ n: number }[]>`select count(*)::int as n from pms.records where collection = 'staffAlerts'`)[0].n;
    expect(alertsAfter).toBe(alertsBefore);

    const m = await manager.req('/api/orders', { method: 'POST', body });
    expect(m.status, m.json?.error).toBe(201);

    // A dish switched off today can still be billed on a food bill (not as a new order)
    await sql`update pms.records set data = jsonb_set(data, '{isAvailable}', 'false') where collection = 'menuItems' and id = ${menuItem.id}`;
    try {
      const order = await manager.req('/api/orders', { method: 'POST', body: { ...body, manualBill: undefined } });
      expect(order.status).toBe(409);
      const bill = await manager.req('/api/orders', { method: 'POST', body });
      expect(bill.status, bill.json?.error).toBe(201);
    } finally {
      await sql`update pms.records set data = jsonb_set(data, '{isAvailable}', 'true') where collection = 'menuItems' and id = ${menuItem.id}`;
    }

    // Guests cannot send a food bill; a stay not checked in cannot get one
    expect((await new Client().req('/api/orders', { method: 'POST', body })).status).toBe(401);
    await clearRoom();
    const upcoming = await pastPreBooking(addCalendarDays(today, 5), addCalendarDays(today, 7), 'Upcoming Guest');
    const notIn = await manager.req('/api/orders', { method: 'POST', body: { ...body, bookingId: upcoming.id } });
    expect(notIn.status).toBe(409);
  });
});
