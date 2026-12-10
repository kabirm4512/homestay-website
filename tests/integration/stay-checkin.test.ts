/**
 * Guest app online check-in: a booking with 3 adults goes from 0/3 to 3/3; documents are in
 * private storage; passport and visa numbers are masked in every guest and staff response
 * except the staff reveal (audited); registering never changes the booking's status.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/stay-checkin.test.ts
 *
 * Never point this at the live site or database: it creates a test room (991), bookings,
 * registrations and stored files.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, clearRooms, deskBooking, ensureTestRoom, insertBooking, removeTestRoom, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;
const ROOM = { id: 'room-it-991', roomNumber: 991 };
// A real 1×1 PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PASSPORT = 'Z1234567';
const VISA = 'VX9988776';

run('Guest app: online check-in (integration)', () => {
  const admin = new Client();
  const guest = new Client();
  const stranger = new Client();
  const sql = canRun ? testDb() : (null as never);
  const today = todayInIST();
  let bookingId = '';

  const bookingRow = async () => (await sql<{ status: string; data: any }[]>`select status, data from pms.bookings where id = ${bookingId}`)[0];
  const upload = (slot: number, side: 'front' | 'back' | 'visa') => guest.req('/api/stay/registrations/document', { method: 'POST', body: { slot, side, dataUrl: PNG } });

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    await ensureTestRoom(admin, ROOM.id, ROOM.roomNumber, 'Check-in Test Room');
    await clearRooms(sql, [ROOM.id]);
    bookingId = `bk-it-ci-${uid()}`;
    const record = deskBooking({ id: bookingId, roomId: ROOM.id, roomNumber: ROOM.roomNumber, checkInDate: addCalendarDays(today, 2), checkOutDate: addCalendarDays(today, 4), adultsCount: 3, childrenCount: 1 });
    record.guest = { ...record.guest, idNumber: '', idDocumentUrl: undefined, documentStatus: 'pending' } as any;
    await insertBooking(sql, record, 'confirmed');
    const link = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId } });
    expect(link.status, link.json?.error).toBe(201);
    await guest.raw(link.json.path);

    // Another stay's guest, to check document privacy.
    const otherId = `bk-it-ci-other-${uid()}`;
    await insertBooking(sql, deskBooking({ id: otherId, roomId: 'room-it-992', roomNumber: 992, checkInDate: addCalendarDays(today, 20), checkOutDate: addCalendarDays(today, 21) }), 'confirmed');
    const other = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: otherId } });
    await stranger.raw(other.json.path);
  });

  afterAll(async () => {
    await sql`delete from pms.files where owner_kind = 'booking' and owner_id = ${bookingId}`;
    await sql`delete from pms.guest_registrations where booking_id = ${bookingId}`;
    await clearRooms(sql, [ROOM.id, 'room-it-992']);
    await removeTestRoom(admin, ROOM.id);
    await sql.end();
  });

  it('starts at 0 of 3 with a card per adult and an optional child card', async () => {
    const r = await guest.req('/api/stay/registrations');
    expect(r.status).toBe(200);
    expect(r.json.progress).toEqual({ registered: 0, required: 3 });
    expect(r.json.cards.map((c: any) => [c.slot, c.isChild, c.status])).toEqual([
      [1, false, 'not_started'],
      [2, false, 'not_started'],
      [3, false, 'not_started'],
      [4, true, 'not_started'],
    ]);
  });

  it('refuses an incomplete card, then registers the lead guest (Indian, Aadhaar)', async () => {
    const draft = await guest.req('/api/stay/registrations', { method: 'PUT', body: { slot: 1, data: { foreign: false, docType: 'aadhaar', fullName: 'Lead Guest' } } });
    expect(draft.status, draft.json?.error).toBe(200);
    expect(draft.json.card.status).toBe('draft');
    expect(draft.json.card.missing).toEqual(expect.arrayContaining(['front', 'back', 'phone', 'address', 'city']));
    const early = await guest.req('/api/stay/registrations', { method: 'POST', body: { slot: 1, consent: true } });
    expect(early.status).toBe(400);
    expect(early.json.code).toBe('INCOMPLETE');

    expect((await upload(1, 'front')).status).toBe(200);
    expect((await upload(1, 'back')).status).toBe(200);
    await guest.req('/api/stay/registrations', { method: 'PUT', body: { slot: 1, data: { phone: '98300 12345', address: '12 Park Street', city: 'Kolkata' } } });
    // Consent is required.
    expect((await guest.req('/api/stay/registrations', { method: 'POST', body: { slot: 1, consent: false } })).status).toBe(400);
    const done = await guest.req('/api/stay/registrations', { method: 'POST', body: { slot: 1, consent: true } });
    expect(done.status, done.json?.error).toBe(200);
    expect(done.json.card.status).toBe('submitted');
    expect(done.json.progress).toEqual({ registered: 1, required: 3 });

    // Submitted cards are locked for the guest.
    const edit = await guest.req('/api/stay/registrations', { method: 'PUT', body: { slot: 1, data: { city: 'Siliguri' } } });
    expect(edit.status).toBe(409);
    expect(edit.json.code).toBe('ALREADY_SUBMITTED');

    // The lead guest is copied to the booking for the desk; the status does not change.
    const b = await bookingRow();
    expect(b.status).toBe('confirmed');
    expect(b.data.bookingStatus).toBe('confirmed');
    expect(b.data.guest.fullName).toBe('Lead Guest');
    expect(b.data.guest.idType).toBe('Aadhaar Card');
    expect(b.data.guest.idDocumentUrl).toMatch(/^\/api\/files\/[0-9a-f-]{36}$/);
  });

  it('registers a foreign national with the Form C details, numbers masked everywhere', async () => {
    const save = await guest.req('/api/stay/registrations', {
      method: 'PUT',
      body: {
        slot: 2,
        data: {
          foreign: true,
          country: 'Germany',
          docNumber: PASSPORT,
          fullName: 'Anna Schmidt',
          phone: '+49 1512 3456789',
          address: 'Hauptstr. 1',
          city: 'Berlin',
          visaNumber: VISA,
          visaType: 'e_tourist',
          visaExpiry: addCalendarDays(today, 60),
          arrivalDate: addCalendarDays(today, -5),
          arrivedFrom: 'Kathmandu, Nepal',
          nextDestination: 'Gangtok',
        },
      },
    });
    expect(save.status, save.json?.error).toBe(200);
    expect(save.json.card.data.docType).toBe('passport');
    expect(save.json.card.missing).toEqual(['front', 'visa']);
    expect(save.text).not.toContain(PASSPORT);
    expect(save.text).not.toContain(VISA);
    expect(save.json.card.data.docNumber).toMatch(/•+4567$/);

    // Sending the masked value back keeps the stored number.
    await guest.req('/api/stay/registrations', { method: 'PUT', body: { slot: 2, data: { docNumber: save.json.card.data.docNumber } } });
    await upload(2, 'front');
    await upload(2, 'visa');
    const done = await guest.req('/api/stay/registrations', { method: 'POST', body: { slot: 2, consent: true } });
    expect(done.status, done.json?.error).toBe(200);
    expect(done.json.progress.registered).toBe(2);

    const list = await guest.req('/api/stay/registrations');
    expect(list.text).not.toContain(PASSPORT);
    expect(list.text).not.toContain(VISA);

    const staff = await admin.req(`/api/stay-admin/registrations?bookingId=${bookingId}`);
    expect(staff.status).toBe(200);
    expect(staff.text).not.toContain(PASSPORT);
    expect(staff.text).not.toContain(VISA);
    const reg = staff.json.registrations.find((r: any) => r.slot === 2);
    expect(reg.data.arrivedFrom).toBe('Kathmandu, Nepal');
    expect(reg.files.visa).toMatch(/^\/api\/files\//);

    // The authorised document view shows the full numbers, and is audited.
    const reveal = await admin.req('/api/stay-admin/registrations', { method: 'POST', body: { id: reg.id, action: 'reveal' } });
    expect(reveal.status).toBe(200);
    expect(reveal.json).toMatchObject({ docNumber: PASSPORT, visaNumber: VISA });
    const audits = await sql`select before, after from pms.audit_log where entity = 'guest_registration' and entity_id = ${reg.id}`;
    expect(audits.some((a: any) => a.after && JSON.stringify(a.after).includes('slot'))).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(PASSPORT);
    expect(JSON.stringify(audits)).not.toContain(VISA);
    const revealed = await sql`select 1 from pms.audit_log where action = 'reveal_id_numbers' and entity_id = ${reg.id}`;
    expect(revealed.length).toBe(1);

    // Guests cannot use the staff view.
    expect((await guest.req(`/api/stay-admin/registrations?bookingId=${bookingId}`)).status).toBe(401);
  });

  it('documents are private: staff can open them, another stay and signed-out visitors cannot', async () => {
    const staff = await admin.req(`/api/stay-admin/registrations?bookingId=${bookingId}`);
    const url = staff.json.registrations.find((r: any) => r.slot === 1).files.front as string;
    const id = url.split('/').pop() as string;
    const row = (await sql`select visibility, bucket from pms.files where id = ${id}`)[0];
    expect(row.visibility).toBe('private');
    expect(row.bucket).toBe('guest-documents');
    expect((await admin.raw(url)).status).toBe(200);
    expect((await stranger.raw(url)).status).toBe(403);
    expect((await new Client().raw(url)).status).toBe(403);
  });

  it('reaches 3 of 3; children are optional; the booking status never changes; staff can verify and reopen', async () => {
    await upload(3, 'front');
    await upload(3, 'back');
    await guest.req('/api/stay/registrations', { method: 'PUT', body: { slot: 3, data: { foreign: false, docType: 'voter_id', fullName: 'Third Adult', phone: '9830098300', address: 'Lake Road', city: 'Kolkata' } } });
    const done = await guest.req('/api/stay/registrations', { method: 'POST', body: { slot: 3, consent: true } });
    expect(done.status, done.json?.error).toBe(200);
    expect(done.json.progress).toEqual({ registered: 3, required: 3 });

    // The child's card needs only a name.
    await guest.req('/api/stay/registrations', { method: 'PUT', body: { slot: 4, data: { fullName: 'Little One' } } });
    expect((await guest.req('/api/stay/registrations', { method: 'POST', body: { slot: 4, consent: true } })).status).toBe(200);
    expect((await guest.req('/api/stay/registrations')).json.progress).toEqual({ registered: 3, required: 3 });

    expect((await guest.req('/api/stay/registrations', { method: 'PUT', body: { slot: 9, data: { fullName: 'x' } } })).status).toBe(400);

    const b = await bookingRow();
    expect(b.status).toBe('confirmed');

    const staff = await admin.req(`/api/stay-admin/registrations?bookingId=${bookingId}`);
    expect(staff.json.progress).toEqual({ registered: 3, required: 3 });
    const third = staff.json.registrations.find((r: any) => r.slot === 3);
    const v = await admin.req('/api/stay-admin/registrations', { method: 'POST', body: { id: third.id, action: 'verify' } });
    expect(v.status).toBe(200);
    expect(v.json.registration.status).toBe('verified');
    const re = await admin.req('/api/stay-admin/registrations', { method: 'POST', body: { id: third.id, action: 'reopen' } });
    expect(re.json.registration.status).toBe('draft');
    expect((await guest.req('/api/stay/registrations', { method: 'PUT', body: { slot: 3, data: { city: 'Howrah' } } })).status).toBe(200);
    expect((await guest.req('/api/stay/registrations')).json.progress.registered).toBe(2);
    expect((await bookingRow()).status).toBe('confirmed');
  });
});
