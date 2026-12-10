/**
 * Guest app: private stay links and the stage of the stay.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/stay-links-phases.test.ts
 *
 * Never point this at the live site or database: it creates a test room (931), bookings and
 * stay links, and sets a test Wi-Fi network. Start the server with DISABLE_RATE_LIMIT=1.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, clearRooms, deskBooking, ensureTestRoom, insertBooking, removeTestRoom, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;
const ROOM = { id: 'room-it-931', roomNumber: 931 };
const ROOM_B = { id: 'room-it-932', roomNumber: 932 };

run('Guest app: stay links and phases (integration)', () => {
  const admin = new Client();
  const sql = canRun ? testDb() : (null as never);
  const today = todayInIST();
  let wifiBefore: unknown = null;

  /** A booking in the given state with a fresh stay link, and a guest whose session came from it. */
  const stayWith = async (state: 'pre_arrival' | 'arrival_day' | 'in_house' | 'departed' | 'cancelled', room = ROOM) => {
    const id = `bk-it-stay-${state}-${uid()}`;
    const dates: Record<string, [string, string, string]> = {
      pre_arrival: [addCalendarDays(today, 5), addCalendarDays(today, 7), 'confirmed'],
      arrival_day: [today, addCalendarDays(today, 2), 'confirmed'],
      in_house: [addCalendarDays(today, -1), addCalendarDays(today, 1), 'checked_in'],
      departed: [addCalendarDays(today, -3), addCalendarDays(today, -1), 'checked_out'],
      cancelled: [addCalendarDays(today, 3), addCalendarDays(today, 4), 'confirmed'],
    };
    const [checkInDate, checkOutDate, status] = dates[state];
    await clearRooms(sql, [room.id]);
    const record = deskBooking({ id, roomId: room.id, roomNumber: room.roomNumber, checkInDate, checkOutDate, adultsCount: 3 });
    await insertBooking(sql, record, status as any);
    const made = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
    expect(made.status, made.json?.error).toBe(201);
    if (state === 'cancelled') await insertBooking(sql, record, 'cancelled');
    const guest = new Client();
    const opened = await guest.raw(made.json.path);
    expect(opened.status).toBe(303);
    return { id, guest, path: made.json.path as string };
  };

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    await ensureTestRoom(admin, ROOM.id, ROOM.roomNumber, 'Stay Link Test Room');
    await ensureTestRoom(admin, ROOM_B.id, ROOM_B.roomNumber, 'Stay Link Test Room B');
    wifiBefore = (await sql`select value from pms.settings where key = 'guest_app_wifi'`)[0]?.value ?? null;
    await sql`
      insert into pms.settings (key, value, updated_by) values ('guest_app_wifi', ${sql.json({ networks: [{ id: 'wifi-1', name: 'IT-Test-WiFi', password: 'it-secret-123', note: '' }] } as never)}, 'test')
      on conflict (key) do update set value = excluded.value`;
  });

  afterAll(async () => {
    if (wifiBefore === null) await sql`delete from pms.settings where key = 'guest_app_wifi'`;
    else await sql`update pms.settings set value = ${sql.json(wifiBefore as never)} where key = 'guest_app_wifi'`;
    await clearRooms(sql, [ROOM.id, ROOM_B.id]);
    await removeTestRoom(admin, ROOM.id);
    await removeTestRoom(admin, ROOM_B.id);
    await sql.end();
  });

  describe('stay links', () => {
    it('a valid link starts the guest session and lands on /stay with no token in the address', async () => {
      const id = `bk-it-link-${uid()}`;
      await clearRooms(sql, [ROOM.id]);
      await insertBooking(sql, deskBooking({ id, roomId: ROOM.id, roomNumber: ROOM.roomNumber, checkInDate: addCalendarDays(today, -1), checkOutDate: addCalendarDays(today, 1) }), 'checked_in');
      const made = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
      expect(made.status, made.json?.error).toBe(201);
      const token = made.json.path.replace('/s/', '');
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 random bytes, base64url

      const guest = new Client();
      const res = await guest.raw(made.json.path);
      expect(res.status).toBe(303);
      const location = res.headers.get('location') || '';
      expect(new URL(location, 'http://x').pathname).toBe('/stay');
      expect(location).not.toContain(token);
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(guest.cookies.has('savera_guest')).toBe(true);

      const caps = await guest.req('/api/stay/capabilities');
      expect(caps.status).toBe(200);
      expect(caps.json.phase).toBe('in_house');

      // Opening it again renews the session
      const again = await new Client().raw(made.json.path);
      expect(again.status).toBe(303);
      expect(new URL(again.headers.get('location') || '', 'http://x').pathname).toBe('/stay');

      // Only a hash is stored; the token is in no audit row
      const stored = await sql<{ token_hash: string }[]>`select token_hash from pms.stay_links where booking_id = ${id}`;
      expect(stored).toHaveLength(1);
      expect(stored[0].token_hash).not.toContain(token);
      expect(stored[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
      const audits = await sql<{ after: unknown }[]>`select after from pms.audit_log where entity_id = ${id}`;
      expect(JSON.stringify(audits)).not.toContain(token);
    });

    it('unknown, malformed, expired and revoked tokens are refused with the friendly page', async () => {
      const unknown = await new Client().raw(`/s/${'A'.repeat(43)}`);
      expect(new URL(unknown.headers.get('location') || '', 'http://x').pathname).toBe('/s/expired');
      const malformed = await new Client().raw('/s/short-token');
      expect(new URL(malformed.headers.get('location') || '', 'http://x').pathname).toBe('/s/expired');

      const { id, path } = await stayWith('in_house');
      await sql`update pms.stay_links set expires_at = now() - interval '1 minute' where booking_id = ${id}`;
      const expired = await new Client().raw(path);
      expect(new URL(expired.headers.get('location') || '', 'http://x').pathname).toBe('/s/expired');

      const page = await new Client().req('/s/expired');
      expect(page.status).toBe(200);
      expect(page.text).toMatch(/tel:\+?\d+/);
      expect(page.text).toContain('wa.me/');
    });

    it('Regenerate revokes the old token and ends sessions opened from it', async () => {
      const { id, guest, path: oldPath } = await stayWith('in_house');
      expect((await guest.req('/api/stay/capabilities')).status).toBe(200);

      const again = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
      expect(again.status).toBe(201);
      expect(again.json.regenerated).toBe(true);
      expect(again.json.path).not.toBe(oldPath);

      const old = await new Client().raw(oldPath);
      expect(new URL(old.headers.get('location') || '', 'http://x').pathname).toBe('/s/expired');
      expect((await guest.req('/api/stay/capabilities')).status).toBe(401);
      // ...on the older guest endpoints too
      expect((await guest.req('/api/guest/session')).json?.booking).toBeFalsy();

      const fresh = new Client();
      await fresh.raw(again.json.path);
      expect((await fresh.req('/api/stay/capabilities')).status).toBe(200);

      const panel = await admin.req(`/api/stay-admin/links?bookingId=${id}`);
      expect(panel.json.link).toBeTruthy();
      expect(panel.json.checkIn).toEqual({ registered: 0, required: 3 });
      const revoke = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id, action: 'revoke' } });
      expect(revoke.status).toBe(200);
      expect((await fresh.req('/api/stay/capabilities')).status).toBe(401);
    });

    it('links are for staff only, and never for a cancelled booking', async () => {
      const anon = await new Client().req('/api/stay-admin/links', { method: 'POST', body: { bookingId: 'x' } });
      expect(anon.status).toBe(401);
      const id = `bk-it-cancel-${uid()}`;
      await clearRooms(sql, [ROOM_B.id]);
      await insertBooking(sql, deskBooking({ id, roomId: ROOM_B.id, roomNumber: ROOM_B.roomNumber, checkInDate: addCalendarDays(today, 9), checkOutDate: addCalendarDays(today, 10) }), 'cancelled');
      const r = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
      expect(r.status).toBe(409);
    });
  });

  describe('old ways in lead to the same /stay app', () => {
    it('Booking ID + mobile sign-in, and the room QR code, open /stay', async () => {
      const id = `bk-it-old-${uid()}`;
      await clearRooms(sql, [ROOM.id]);
      const record = deskBooking({
        id,
        roomId: ROOM.id,
        roomNumber: ROOM.roomNumber,
        checkInDate: addCalendarDays(today, -1),
        checkOutDate: addCalendarDays(today, 1),
        guest: { id: `g-${id}`, fullName: 'Oldway Guest', phone: '9000000931', documentStatus: 'pending', totalLifetimeStays: 1 },
      });
      await insertBooking(sql, record, 'checked_in');

      const bySignIn = new Client();
      const signIn = await bySignIn.req('/api/guest/session', { method: 'POST', body: { reference: record.bookingReference, phone: '9000000931' } });
      expect(signIn.status, signIn.json?.error).toBe(200);
      const page = await bySignIn.req('/stay');
      expect(page.status).toBe(200);
      expect(page.text).toContain('Oldway');
      expect((await bySignIn.req('/api/stay/capabilities')).json.phase).toBe('in_house');

      const [room] = await sql<{ qr_token: string }[]>`select qr_token from pms.physical_rooms where id = ${ROOM.id}`;
      const byQr = new Client();
      const qr = await byQr.req(`/api/checkin?room=${ROOM.roomNumber}&t=${encodeURIComponent(room.qr_token)}`);
      expect(qr.status).toBe(200);
      expect(qr.json.booking).toBeTruthy();
      const qrPage = await byQr.req('/stay');
      expect(qrPage.text).toContain('Oldway');

      // The old pages still exist (their sign-in step, then a redirect into /stay)
      expect((await new Client().req('/guest-portal')).status).toBe(200);
      expect((await new Client().req(`/concierge?room=${ROOM.roomNumber}&t=x`)).status).toBe(200);
      // Without a session /stay asks the guest to open their link
      const none = await new Client().req('/stay');
      expect(none.status).toBe(200);
      expect(none.text).not.toContain('Oldway');
      expect(none.text).toContain('/guest-portal');
    });
  });

  describe('phases', () => {
    const expected = {
      pre_arrival: { wifi: false, foodOrdering: false, serviceRequests: false, onlineCheckIn: true, celebrations: true, pickupRides: true, allRides: false, feedback: false, explore: true, readOnly: false },
      arrival_day: { wifi: true, foodOrdering: false, serviceRequests: false, onlineCheckIn: true, celebrations: true, pickupRides: true, allRides: false, feedback: false, explore: true, readOnly: false },
      in_house: { wifi: true, foodOrdering: true, serviceRequests: true, onlineCheckIn: true, celebrations: true, pickupRides: true, allRides: true, feedback: true, explore: true, readOnly: false },
      departed: { wifi: false, foodOrdering: false, serviceRequests: false, onlineCheckIn: false, celebrations: false, pickupRides: false, allRides: false, feedback: true, explore: false, readOnly: true },
      cancelled: { wifi: false, foodOrdering: false, serviceRequests: false, onlineCheckIn: false, celebrations: false, pickupRides: false, allRides: false, feedback: false, explore: false, readOnly: true },
    } as const;

    for (const phase of Object.keys(expected) as (keyof typeof expected)[]) {
      it(`${phase}: capabilities match the table, and Wi-Fi only where allowed`, async () => {
        const { guest } = await stayWith(phase);
        const caps = await guest.req('/api/stay/capabilities');
        expect(caps.status).toBe(200);
        expect(caps.json.phase).toBe(phase);
        for (const [key, value] of Object.entries(expected[phase])) expect([key, caps.json.capabilities[key]]).toEqual([key, value]);
        expect(caps.json.capabilities.bills).toBe(phase !== 'cancelled');

        const wifi = await guest.req('/api/stay/wifi');
        if (expected[phase].wifi) {
          expect(wifi.status).toBe(200);
          expect(wifi.json.networks[0]).toMatchObject({ name: 'IT-Test-WiFi', password: 'it-secret-123' });
        } else {
          expect(wifi.status).toBe(403);
          expect(wifi.text).not.toContain('it-secret-123');
        }
      });
    }

    it('without a session nothing is returned', async () => {
      const anon = new Client();
      expect((await anon.req('/api/stay/capabilities')).status).toBe(401);
      const wifi = await anon.req('/api/stay/wifi');
      expect(wifi.status).toBe(401);
      expect(wifi.text).not.toContain('it-secret-123');
    });
  });
});
