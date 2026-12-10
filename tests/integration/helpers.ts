/**
 * Shared helpers for the guest-app, POS bill and voucher integration tests (run against a
 * running server and a TEST database; see each test file for the command).
 */
import postgres from 'postgres';

export const BASE = process.env.TEST_BASE_URL || '';
export const DB_URL = process.env.TEST_DATABASE_URL || '';
export const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL || '';
export const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD || '';
export const canRun = Boolean(BASE && DB_URL);

/** Minimal cookie-keeping client (one per actor). Never follows redirects. */
export class Client {
  cookies = new Map<string, string>();
  async raw(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { ...(init.headers || {}) };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookies.size) headers.Cookie = Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + path, {
      method: init.method || 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      redirect: 'manual',
    });
    const setCookies = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() || [];
    for (const c of setCookies) {
      const [pair, ...attrs] = c.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => /max-age=0/i.test(a)) || value === '';
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }
  async req(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const res = await this.raw(path, init);
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, json, text, headers: res.headers };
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

export function testDb() {
  return postgres(DB_URL, { max: 2, prepare: false, onnotice: () => {} });
}

type Sql = ReturnType<typeof testDb>;

/** A test room (admin-only write through the normal CRM sync). */
export async function ensureTestRoom(admin: Client, id: string, roomNumber: number, name: string) {
  const state = await admin.req('/api/crm/state');
  const room = { ...state.json.state.physicalRooms[0], id, roomNumber, name, currentStatus: 'available' };
  const r = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'physicalRooms', op: 'upsert', id, record: room }] } });
  if (!r.json?.results?.[0]?.ok) throw new Error(`could not create test room ${roomNumber}: ${r.json?.results?.[0]?.error || r.status}`);
}

export async function removeTestRoom(admin: Client, id: string) {
  await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'physicalRooms', op: 'delete', id }] } });
}

/** A front-desk booking record in the shape the CRM saves. */
export function deskBooking(over: Record<string, any> & { id: string; roomId: string; roomNumber: number; checkInDate: string; checkOutDate: string }) {
  return {
    bookingReference: `IT-${over.id}`,
    roomName: `Test Room ${over.roomNumber}`,
    guestId: `guest-${over.id}`,
    guest: { id: `guest-${over.id}`, fullName: 'Test Guest', phone: '9000000777', documentStatus: 'pending', totalLifetimeStays: 1 },
    tapeStatus: 'confirmed',
    bookingStatus: 'confirmed',
    mealPlan: 'CP',
    adultsCount: 2,
    childrenCount: 0,
    roomRatePerNight: 3000,
    totalNights: 1,
    totalRoomAmount: 3000,
    documentStatus: 'pending',
    ...over,
  };
}

/** Writes a booking straight into the test database (test set-up only). */
export async function insertBooking(sql: Sql, record: ReturnType<typeof deskBooking>, status = record.bookingStatus) {
  const data = { ...record, bookingStatus: status, tapeStatus: status === 'checked_in' ? 'checked_in' : status === 'confirmed' ? 'confirmed' : 'hold' };
  await sql`
    insert into pms.bookings (id, kind, reference, status, check_in, check_out, category_ids, physical_room_id, guest_phone, data)
    values (${record.id}, 'crm', ${record.bookingReference}, ${status}, ${record.checkInDate}, ${record.checkOutDate}, ${[]},
            ${record.roomId}, ${record.guest.phone}, ${sql.json(data as never)})
    on conflict (id) do update set status = excluded.status, check_in = excluded.check_in, check_out = excluded.check_out, data = excluded.data`;
}

/** Frees test rooms for the next test (direct write, test data only). */
export async function clearRooms(sql: Sql, roomIds: string[]) {
  await sql`
    update pms.bookings
    set status = 'cancelled', data = jsonb_set(jsonb_set(data, '{bookingStatus}', '"cancelled"'), '{tapeStatus}', '"available"')
    where physical_room_id = any(${roomIds}) and status in ('checked_in', 'confirmed', 'hold')`;
}

export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
