/**
 * Guest app Requests: a checked-in guest's request reaches staff (alert + operations list),
 * staff status changes reach the guest, requests are free (no folio line), only checked-in
 * guests can send them, and a booking can hold at most 10 open requests.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/stay-requests.test.ts
 *
 * Never point this at the live site or database: it creates a test room (971) and bookings.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, clearRooms, deskBooking, ensureTestRoom, insertBooking, removeTestRoom, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;
const ROOM = { id: 'room-it-971', roomNumber: 971 };

run('Guest app: requests (integration)', () => {
  const admin = new Client();
  const sql = canRun ? testDb() : (null as never);
  const today = todayInIST();

  const guestIn = async (state: 'pre_arrival' | 'arrival_day' | 'in_house' | 'departed') => {
    const id = `bk-it-rq-${state}-${uid()}`;
    const dates = {
      pre_arrival: [addCalendarDays(today, 3), addCalendarDays(today, 5), 'confirmed'],
      arrival_day: [today, addCalendarDays(today, 2), 'confirmed'],
      in_house: [addCalendarDays(today, -1), addCalendarDays(today, 2), 'checked_in'],
      departed: [addCalendarDays(today, -3), addCalendarDays(today, -1), 'checked_out'],
    }[state];
    await clearRooms(sql, [ROOM.id]);
    const record = deskBooking({ id, roomId: ROOM.id, roomNumber: ROOM.roomNumber, checkInDate: dates[0], checkOutDate: dates[1] });
    await insertBooking(sql, record, dates[2] as any);
    const link = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
    expect(link.status, link.json?.error).toBe(201);
    const guest = new Client();
    await guest.raw(link.json.path);
    return { id, guest };
  };

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    await ensureTestRoom(admin, ROOM.id, ROOM.roomNumber, 'Requests Test Room');
  });

  afterAll(async () => {
    await sql`delete from pms.service_requests where room_number = ${ROOM.roomNumber}`;
    await clearRooms(sql, [ROOM.id]);
    await removeTestRoom(admin, ROOM.id);
    await sql.end();
  });

  it('a request reaches staff, and staff status changes reach the guest', async () => {
    const { id, guest } = await guestIn('in_house');
    const sent = await guest.req('/api/stay/requests', {
      method: 'POST',
      body: { typeIds: ['rq-extra-blanket', 'rq-hot-water'], when: 'now', note: 'Two blankets please' },
    });
    expect(sent.status, sent.json?.error).toBe(201);
    expect(sent.json.requests).toHaveLength(2);

    // Staff alert raised, mentioning the room's requests.
    const alerts = await sql<{ data: any }[]>`
      select data from pms.records where collection = 'staffAlerts' and data->>'type' = 'service_request'
        and (data->>'roomNumber')::int = ${ROOM.roomNumber} order by created_at desc limit 1`;
    expect(alerts[0]?.data.orderDetails).toContain('Extra blanket');

    // Free: nothing reaches the folio.
    const folios = await sql<{ data: any }[]>`select data from pms.records where collection = 'folios' and data->>'bookingId' = ${id}`;
    expect(folios.flatMap((f) => f.data.charges || [])).toHaveLength(0);

    // Staff see both in the operations list.
    const staff = await admin.req('/api/stay-admin/requests');
    expect(staff.status).toBe(200);
    const mine = staff.json.requests.filter((r: any) => r.bookingId === id);
    expect(mine.map((r: any) => r.label).sort()).toEqual(['Extra blanket', 'Hot water / geyser']);
    expect(mine.every((r: any) => r.status === 'received' && r.roomNumber === ROOM.roomNumber)).toBe(true);
    const blanket = mine.find((r: any) => r.label === 'Extra blanket');
    const water = mine.find((r: any) => r.label === 'Hot water / geyser');

    // Received → In progress → Done; decline needs a reason the guest then sees.
    expect((await admin.req('/api/stay-admin/requests', { method: 'PATCH', body: { id: blanket.id, status: 'in_progress' } })).status).toBe(200);
    expect((await admin.req('/api/stay-admin/requests', { method: 'PATCH', body: { id: blanket.id, status: 'done' } })).status).toBe(200);
    const noReason = await admin.req('/api/stay-admin/requests', { method: 'PATCH', body: { id: water.id, status: 'declined' } });
    expect(noReason.status).toBe(400);
    expect((await admin.req('/api/stay-admin/requests', { method: 'PATCH', body: { id: water.id, status: 'declined', reason: 'Geyser repair at 4 pm' } })).status).toBe(200);
    // Done is final.
    expect((await admin.req('/api/stay-admin/requests', { method: 'PATCH', body: { id: blanket.id, status: 'in_progress' } })).status).toBe(409);

    const list = await guest.req('/api/stay/requests');
    expect(list.status).toBe(200);
    const byId = new Map(list.json.requests.map((r: any) => [r.id, r]));
    expect((byId.get(blanket.id) as any).status).toBe('done');
    expect((byId.get(water.id) as any).status).toBe('declined');
    expect((byId.get(water.id) as any).declineReason).toBe('Geyser repair at 4 pm');

    // Every write is audited.
    const audits = await sql`select 1 from pms.audit_log where entity = 'service_request' and entity_id = ${blanket.id}`;
    expect(audits.length).toBeGreaterThanOrEqual(3);

    // Guests cannot use the staff endpoint.
    expect((await guest.req('/api/stay-admin/requests')).status).toBe(401);
  });

  it('"later today" must be a time still ahead; unknown request types are refused', async () => {
    const { guest } = await guestIn('in_house');
    const past = await guest.req('/api/stay/requests', { method: 'POST', body: { typeIds: ['rq-room-cleaning'], when: '00:00' } });
    expect(past.status).toBe(400);
    expect(past.json.code).toBe('LATER_TODAY');
    const unknown = await guest.req('/api/stay/requests', { method: 'POST', body: { typeIds: ['rq-nope'], when: 'now' } });
    expect(unknown.status).toBe(400);
  });

  it('only checked-in guests can send requests', async () => {
    for (const state of ['pre_arrival', 'arrival_day', 'departed'] as const) {
      const { guest } = await guestIn(state);
      const r = await guest.req('/api/stay/requests', { method: 'POST', body: { typeIds: ['rq-room-cleaning'], when: 'now' } });
      expect(r.status, state).toBe(403);
      expect(r.json.code).toBe('NOT_AVAILABLE_NOW');
    }
    expect((await new Client().req('/api/stay/requests', { method: 'POST', body: { typeIds: ['rq-room-cleaning'], when: 'now' } })).status).toBe(401);
  });

  it('a booking can hold at most 10 open requests', async () => {
    const { guest } = await guestIn('in_house');
    const ten = ['rq-room-cleaning', 'rq-washroom-cleaning', 'rq-linen-change', 'rq-extra-blanket', 'rq-extra-pillow', 'rq-room-heater', 'rq-hot-water', 'rq-electricity', 'rq-wifi', 'rq-tv'];
    expect((await guest.req('/api/stay/requests', { method: 'POST', body: { typeIds: ten, when: 'now' } })).status).toBe(201);
    const more = await guest.req('/api/stay/requests', { method: 'POST', body: { typeIds: ['rq-call-me'], when: 'now' } });
    expect(more.status).toBe(429);
    expect(more.json.code).toBe('TOO_MANY_REQUESTS');
  });
});
