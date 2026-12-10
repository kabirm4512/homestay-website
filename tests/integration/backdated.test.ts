/**
 * Back-dated bookings (admin only), against a running server and a TEST database.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/backdated.test.ts
 *
 * TEST_DATABASE_URL is the same database the server uses; it is read to check audit rows and the
 * database guard. Never point this at the live site or database: it creates a test room (902),
 * a manager account and bookings. Start the server with DISABLE_RATE_LIMIT=1.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
const ROOM_ID = 'room-it-902';
const LAST_MONTH_IN = addCalendarDays(today, -30);
const LAST_MONTH_OUT = addCalendarDays(today, -28);

run('Back-dated bookings (integration)', () => {
  const admin = new Client();
  const manager = new Client();
  const sql = postgres(DB_URL, { max: 2, prepare: false, onnotice: () => {} });
  let managerId = '';
  let pastId = '';

  const pastBody = (over: Record<string, unknown> = {}) => ({
    reason: 'Walk-in recorded late (integration test)',
    roomId: ROOM_ID,
    checkInDate: LAST_MONTH_IN,
    checkOutDate: LAST_MONTH_OUT,
    mealPlan: 'CP',
    adultsCount: 2,
    childrenCount: 0,
    roomRatePerNight: 4000,
    guestName: 'Past Guest',
    guestPhone: '9000000101',
    ...over,
  });
  const auditRows = (entityId: string) =>
    sql<{ action: string; actor: string; reason: string | null; before: any; after: any; at: Date }[]>`
      select action, actor, reason, before, after, at from pms.audit_log where entity = 'booking' and entity_id = ${entityId} order by id`;
  const countNotifications = async () => {
    const [r] = await sql<{ n: number }[]>`select count(*)::int as n from pms.records where collection in ('staffAlerts', 'activityLogs')`;
    return r.n;
  };

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    const state = await admin.req('/api/crm/state');
    const room = { ...state.json.state.physicalRooms[0], id: ROOM_ID, roomNumber: 902, name: 'Back-dated Test Room', currentStatus: 'available' };
    const r = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'physicalRooms', op: 'upsert', id: ROOM_ID, record: room }] } });
    expect(r.json.results[0].ok, r.json.results[0].error).toBe(true);

    const email = `it-bd-mgr-${Date.now()}@example.com`;
    const c = await admin.req('/api/staff', { method: 'POST', body: { fullName: 'BD Manager', email, role: 'manager', password: 'TempPass123' } });
    expect(c.status).toBe(201);
    managerId = c.json.staff.id;
    await manager.signIn(email, 'TempPass123', 'ManagerPass456');
  });

  afterAll(async () => {
    if (managerId) await admin.req(`/api/staff/${managerId}`, { method: 'DELETE' });
    await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'physicalRooms', op: 'delete', id: ROOM_ID }] } });
    await sql.end();
  });

  it('admin creates a booking for last month: checked out, room lines only, audited, nothing sent', async () => {
    const notificationsBefore = await countNotifications();
    const r = await admin.req('/api/bookings/backdated', { method: 'POST', body: pastBody() });
    expect(r.status, r.json?.error).toBe(201);
    const b = r.json.booking;
    pastId = b.id;
    expect(b.bookingStatus).toBe('checked_out');
    expect(b.backdated).toBe(true);
    expect(b.checkInDate).toBe(LAST_MONTH_IN);
    expect(b.totalRoomAmount).toBe(8000);
    expect(b.gstAmount).toBe(0); // GST off
    expect(r.json.folio.netPayable).toBe(8000);
    expect(r.json.folio.totalPaid).toBe(0);
    expect(r.json.folio.payments).toHaveLength(0);
    expect(r.json.folio.balanceDue).toBe(8000);
    expect(JSON.stringify(r.json)).not.toMatch(/wa\.me|voucher/i);
    expect(await countNotifications()).toBe(notificationsBefore);

    const rows = await auditRows(pastId);
    const created = rows.find((x) => x.action === 'backdated_create');
    expect(created).toBeTruthy();
    expect(created!.actor).toMatch(/^staff:/);
    expect(created!.reason).toBe('Walk-in recorded late (integration test)');
    expect(created!.before).toBeNull();
    expect(created!.after.checkInDate).toBe(LAST_MONTH_IN);

    const list = await admin.req('/api/crm/state');
    expect(list.json.state.crmBookings.find((x: any) => x.id === pastId)?.backdated).toBe(true);
  });

  it('a manager cannot create, amend or delete a past booking (direct API calls)', async () => {
    expect((await manager.req('/api/bookings/backdated', { method: 'POST', body: pastBody({ checkInDate: addCalendarDays(today, -20), checkOutDate: addCalendarDays(today, -19) }) })).status).toBe(403);
    expect((await manager.req(`/api/bookings/${pastId}`, { method: 'PATCH', body: { reason: 'try', roomRatePerNight: 1 } })).status).toBe(403);
    expect((await manager.req(`/api/bookings/${pastId}`, { method: 'DELETE', body: { reason: 'try' } })).status).toBe(403);
    expect((await new Client().req('/api/bookings/backdated', { method: 'POST', body: pastBody() })).status).toBe(401);

    // The generic sync path refuses a manager's back-dated booking too
    const id = `bk-it-mgr-past-${Date.now()}`;
    const record = {
      id, bookingReference: '', roomId: ROOM_ID, roomNumber: 902, roomName: 'Back-dated Test Room', guestId: `g-${id}`,
      guest: { id: `g-${id}`, fullName: 'Sneaky', phone: '9000000102', documentStatus: 'pending', totalLifetimeStays: 1 },
      checkInDate: addCalendarDays(today, -10), checkOutDate: addCalendarDays(today, -9), tapeStatus: 'confirmed', bookingStatus: 'confirmed',
      mealPlan: 'CP', adultsCount: 2, childrenCount: 0, roomRatePerNight: 1000, totalNights: 1, totalRoomAmount: 1000,
    };
    const s = await manager.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'crmBookings', op: 'upsert', id, record }] } });
    expect(s.json.results[0].ok).toBe(false);
    expect(s.json.results[0].error).toMatch(/only an admin/i);
    // ...and moving a past stay's dates through sync
    const state = await manager.req('/api/crm/state');
    const past = state.json.state.crmBookings.find((x: any) => x.id === pastId);
    const moved = await manager.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'crmBookings', op: 'upsert', id: pastId, record: { ...past, checkOutDate: addCalendarDays(LAST_MONTH_OUT, 1) } }] } });
    expect(moved.json.results[0].ok).toBe(false);
    const [row] = await sql<{ id: string }[]>`select id from pms.bookings where id = ${id}`;
    expect(row).toBeUndefined();
  });

  it('an overlapping back-dated booking is refused; check-out day is free for the next guest', async () => {
    const clash = await admin.req('/api/bookings/backdated', { method: 'POST', body: pastBody({ checkInDate: addCalendarDays(LAST_MONTH_IN, 1), checkOutDate: addCalendarDays(LAST_MONTH_OUT, 1), guestName: 'Clash Guest' }) });
    expect(clash.status).toBe(409);
    expect(clash.json.code).toBe('ROOM_CONFLICT');

    const next = await admin.req('/api/bookings/backdated', { method: 'POST', body: pastBody({ checkInDate: LAST_MONTH_OUT, checkOutDate: addCalendarDays(LAST_MONTH_OUT, 1), guestName: 'Next Guest', reason: 'Next guest, same room' }) });
    expect(next.status, next.json?.error).toBe(201);
    // Moving it back onto the first stay's nights is refused as well
    const move = await admin.req(`/api/bookings/${next.json.booking.id}`, { method: 'PATCH', body: { reason: 'wrong dates', checkInDate: LAST_MONTH_IN } });
    expect(move.status).toBe(409);
    // A stay that is still going (check-out in the future) is entered as in-house and needs the ID
    const noId = await admin.req('/api/bookings/backdated', { method: 'POST', body: pastBody({ checkInDate: addCalendarDays(today, -1), checkOutDate: addCalendarDays(today, 1), guestName: 'Still Here' }) });
    expect(noId.status).toBe(400);
    expect(noId.json.code).toBe('ID_REQUIRED');
    // Cleanup for this test
    expect((await admin.req(`/api/bookings/${next.json.booking.id}`, { method: 'DELETE', body: { reason: 'test cleanup' } })).status).toBe(200);
  });

  it('amending the rate of a past stay recomputes the bill; the audit row has before/after and the reason', async () => {
    const r = await admin.req(`/api/bookings/${pastId}`, { method: 'PATCH', body: { reason: 'Agreed rate was 3500', roomRatePerNight: 3500, adultsCount: 3 } });
    expect(r.status, r.json?.error).toBe(200);
    expect(r.json.booking.totalRoomAmount).toBe(7000);
    expect(r.json.booking.adultsCount).toBe(3);
    expect(r.json.folio.netPayable).toBe(7000);
    expect(r.json.folio.balanceDue).toBe(7000);
    const voided = r.json.folio.charges.filter((c: any) => c.chargeStatus === 'void');
    expect(voided.length).toBeGreaterThan(0);
    const rows = await auditRows(pastId);
    const amend = rows.find((x) => x.action === 'backdated_amend');
    expect(amend?.reason).toBe('Agreed rate was 3500');
    expect(amend?.before.roomRatePerNight).toBe(4000);
    expect(amend?.after.roomRatePerNight).toBe(3500);
    expect(amend?.before.bill.netPayable).toBe(8000);
    expect(amend?.after.bill.netPayable).toBe(7000);
  });

  it('delete is blocked while a collection exists; after it is voided the booking is soft-deleted and audited', async () => {
    // A manager records a collection on the past stay's bill
    const state = await manager.req('/api/crm/state');
    const folio = state.json.state.folios.find((f: any) => f.bookingId === pastId);
    expect(folio).toBeTruthy();
    const payment = { id: `pay-it-${Date.now()}`, folioId: folio.id, amount: 2000, paymentMethod: 'cash', signOffConfirmed: true, collectedAt: new Date().toISOString() };
    const pay = await manager.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'folios', op: 'upsert', id: folio.id, record: { ...folio, payments: [payment, ...folio.payments] } }] } });
    expect(pay.json.results[0].ok, pay.json.results[0].error).toBe(true);

    const blocked = await admin.req(`/api/bookings/${pastId}`, { method: 'DELETE', body: { reason: 'duplicate' } });
    expect(blocked.status).toBe(409);
    expect(blocked.json.code).toBe('HAS_COLLECTIONS');
    expect(blocked.json.error).toMatch(/void/i);

    // The admin voids the collection (with a reason), then deletes
    const withPay = pay.json.results[0].record;
    const voided = { ...withPay, payments: withPay.payments.map((p: any) => (p.id === payment.id ? { ...p, voidReason: 'Entered on the wrong stay' } : p)) };
    const v = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'folios', op: 'upsert', id: folio.id, record: voided }] } });
    expect(v.json.results[0].ok, v.json.results[0].error).toBe(true);

    const del = await admin.req(`/api/bookings/${pastId}`, { method: 'DELETE', body: { reason: 'Stay never happened' } });
    expect(del.status, del.json?.error).toBe(200);
    expect(del.json.folio.status).toBe('void');

    // Hidden from the CRM and reports, but the row is kept
    const after = await admin.req('/api/crm/state');
    expect(after.json.state.crmBookings.find((x: any) => x.id === pastId)).toBeUndefined();
    const [row] = await sql<{ status: string; deleted_at: Date | null }[]>`select status, deleted_at from pms.bookings where id = ${pastId}`;
    expect(row.status).toBe('cancelled');
    expect(row.deleted_at).toBeTruthy();
    // The voided collection is still on the (void) bill: nothing orphaned or removed
    const [bill] = await sql<{ data: any }[]>`select data from pms.records where collection = 'folios' and id = ${folio.id}`;
    expect(bill.data.payments.find((p: any) => p.id === payment.id)?.voidedAt).toBeTruthy();

    const rows = await auditRows(pastId);
    const d = rows.find((x) => x.action === 'backdated_delete');
    expect(d?.reason).toBe('Stay never happened');
    expect(d?.before.bookingStatus).toBe('checked_out');
    expect(d?.after.deletedAt).toBeTruthy();

    // A device with an old copy cannot bring it back
    const stale = { ...state.json.state.crmBookings.find((x: any) => x.id === pastId) };
    const back = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'crmBookings', op: 'upsert', id: pastId, record: stale }] } });
    expect(back.json.results[0].ok).toBe(false);
    // ...and sync cannot hard-delete bookings any more
    const hard = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'crmBookings', op: 'delete', id: pastId }] } });
    expect(hard.json.results[0].ok).toBe(false);
  });

  it('the database guard refuses non-admin back-dated writes even if the app check were bypassed', async () => {
    const id = `bk-it-guard-${Date.now()}`;
    const insert = sql.begin(async (tx) => {
      await tx`select set_config('pms.actor_role', 'manager', true)`;
      await tx`insert into pms.bookings (id, kind, reference, status, check_in, check_out, data)
               values (${id}, 'crm', ${'IT-' + id}, 'confirmed', ${addCalendarDays(today, -5)}, ${addCalendarDays(today, -4)}, '{}'::jsonb)`;
    });
    await expect(insert).rejects.toMatchObject({ code: '42501' });

    // The same insert as an admin works (then removed: test row only)
    await sql.begin(async (tx) => {
      await tx`select set_config('pms.actor_role', 'admin', true)`;
      await tx`insert into pms.bookings (id, kind, reference, status, check_in, check_out, data)
               values (${id}, 'crm', ${'IT-' + id}, 'checked_out', ${addCalendarDays(today, -5)}, ${addCalendarDays(today, -4)}, '{}'::jsonb)`;
    });
    const move = sql.begin(async (tx) => {
      await tx`select set_config('pms.actor_role', 'manager', true)`;
      await tx`update pms.bookings set check_out = ${addCalendarDays(today, -3)} where id = ${id}`;
    });
    await expect(move).rejects.toMatchObject({ code: '42501' });
    // Status-only updates by a manager still work (e.g. check-out of a stay that began earlier)
    await sql.begin(async (tx) => {
      await tx`select set_config('pms.actor_role', 'manager', true)`;
      await tx`update pms.bookings set updated_at = now() where id = ${id}`;
    });
    // ...including through the app's upsert (INSERT ... ON CONFLICT DO UPDATE), which runs the
    // BEFORE INSERT trigger even though the row exists
    await sql.begin(async (tx) => {
      await tx`select set_config('pms.actor_role', 'manager', true)`;
      await tx`insert into pms.bookings (id, kind, reference, status, check_in, check_out, data)
               values (${id}, 'crm', ${'IT-' + id}, 'checked_out', ${addCalendarDays(today, -5)}, ${addCalendarDays(today, -4)}, '{"note":"upsert"}'::jsonb)
               on conflict (id) do update set status = excluded.status, data = excluded.data, updated_at = now()`;
    });
    await sql`delete from pms.bookings where id = ${id}`;
  });
});
