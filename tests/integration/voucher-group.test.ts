/**
 * Booking vouchers for groups: the link is only handed out once the server holds every room
 * of the group, and a voucher opened while rooms are still being saved says so instead of
 * listing too few rooms.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/voucher-group.test.ts
 *
 * Never point this at the live site or database: it creates test rooms (921–923) and bookings.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, clearRooms, deskBooking, ensureTestRoom, removeTestRoom, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;
const ROOMS = [
  { id: 'room-it-921', roomNumber: 921 },
  { id: 'room-it-922', roomNumber: 922 },
  { id: 'room-it-923', roomNumber: 923 },
];

run('Booking voucher for a group (integration)', () => {
  const admin = new Client();
  const sql = canRun ? testDb() : (null as never);
  const today = todayInIST();
  const checkIn = addCalendarDays(today, 40);
  const checkOut = addCalendarDays(today, 41);

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    for (const r of ROOMS) await ensureTestRoom(admin, r.id, r.roomNumber, `Voucher Test Room ${r.roomNumber}`);
    await clearRooms(sql, ROOMS.map((r) => r.id));
  });

  afterAll(async () => {
    await clearRooms(sql, ROOMS.map((r) => r.id));
    for (const r of ROOMS) await removeTestRoom(admin, r.id);
    await sql.end();
  });

  it('waits for every room of the group, then lists them all', async () => {
    const groupId = `grp-it-${uid()}`;
    const bookings = ROOMS.map((r, i) =>
      deskBooking({ id: `bk-it-vg-${uid()}-${i}`, bookingReference: '', roomId: r.id, roomNumber: r.roomNumber, checkInDate: checkIn, checkOutDate: checkOut, groupId, groupSize: 3 })
    );
    const save = (list: typeof bookings) =>
      admin.req('/api/crm/mutate', { method: 'POST', body: { ops: list.map((b) => ({ collection: 'crmBookings', op: 'upsert', id: b.id, record: b })) } });

    // Two of the three rooms reach the server first
    const first = await save(bookings.slice(0, 2));
    expect(first.json.results.every((r: any) => r.ok), JSON.stringify(first.json.results)).toBe(true);
    const early = await admin.req('/api/vouchers', { method: 'POST', body: { bookingId: bookings[0].id } });
    expect(early.status).toBe(409);
    expect(early.json.code).toBe('GROUP_INCOMPLETE');
    expect(early.json.saved).toBe(2);
    expect(early.json.expected).toBe(3);
    expect(early.json.path).toBeUndefined();

    // The last room arrives: now the link is given, and the voucher shows all three rooms
    const second = await save(bookings.slice(2));
    expect(second.json.results[0].ok, second.json.results[0].error).toBe(true);
    const ready = await admin.req('/api/vouchers', { method: 'POST', body: { bookingId: bookings[0].id } });
    expect(ready.status, ready.json?.error).toBe(200);
    expect(ready.json.rooms).toBe(3);
    const page = await new Client().req(ready.json.path);
    expect(page.status).toBe(200);
    for (const r of ROOMS) expect(page.text).toContain(String(r.roomNumber));
    expect(page.text).not.toContain('being prepared');

    // A voucher opened while a room of its group is missing on the server says so
    await sql`update pms.bookings set data = jsonb_set(data, '{groupSize}', '4') where id = ${bookings[1].id}`;
    const partial = await new Client().req(ready.json.path);
    expect(partial.text).toContain('being prepared');
    expect(partial.text).toContain('3 of 4');
  });

  it('a single room gets its voucher at once', async () => {
    const b = deskBooking({ id: `bk-it-vs-${uid()}`, bookingReference: '', roomId: ROOMS[0].id, roomNumber: ROOMS[0].roomNumber, checkInDate: addCalendarDays(today, 45), checkOutDate: addCalendarDays(today, 46) });
    const saved = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'crmBookings', op: 'upsert', id: b.id, record: b }] } });
    expect(saved.json.results[0].ok, saved.json.results[0].error).toBe(true);
    const r = await admin.req('/api/vouchers', { method: 'POST', body: { bookingId: b.id } });
    expect(r.status).toBe(200);
    expect(r.json.path).toMatch(/^\/voucher\//);
  });
});
