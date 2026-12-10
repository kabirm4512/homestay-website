/**
 * Guest app Explore and the admin guest-app settings: starter places are unpublished drafts,
 * guests see only published places, images are limited to the property's own storage, Wi-Fi
 * passwords are admin-only and never written to the audit log.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/stay-explore-settings.test.ts
 *
 * Never point this at the live site or database: it changes the guest app settings while it
 * runs (and restores them), and creates a test room (981), a booking and a manager account.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, clearRooms, deskBooking, ensureTestRoom, insertBooking, removeTestRoom, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;
const ROOM = { id: 'room-it-981', roomNumber: 981 };
const KEYS = ['guest_app_places', 'guest_app_wifi', 'guest_app', 'guest_app_offers'];

run('Guest app: Explore and settings (integration)', () => {
  const admin = new Client();
  const manager = new Client();
  const guest = new Client();
  const sql = canRun ? testDb() : (null as never);
  const today = todayInIST();
  const saved = new Map<string, unknown>();
  let managerId = '';

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    for (const k of KEYS) {
      const row = (await sql`select value from pms.settings where key = ${k}`)[0];
      saved.set(k, row ? row.value : null);
    }
    await sql`delete from pms.settings where key = any(${KEYS})`;
    await ensureTestRoom(admin, ROOM.id, ROOM.roomNumber, 'Explore Test Room');
    await clearRooms(sql, [ROOM.id]);
    const id = `bk-it-explore-${uid()}`;
    await insertBooking(sql, deskBooking({ id, roomId: ROOM.id, roomNumber: ROOM.roomNumber, checkInDate: addCalendarDays(today, 4), checkOutDate: addCalendarDays(today, 6) }), 'confirmed');
    const link = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
    expect(link.status, link.json?.error).toBe(201);
    await guest.raw(link.json.path);

    const email = `it-ga-mgr-${Date.now()}@example.com`;
    const c = await admin.req('/api/staff', { method: 'POST', body: { fullName: 'GA Manager', email, role: 'manager', password: 'TempPass123' } });
    expect(c.status, c.json?.error).toBe(201);
    managerId = c.json.staff.id;
    await manager.signIn(email, 'TempPass123', 'ManagerPass456!');
  });

  afterAll(async () => {
    for (const k of KEYS) {
      const v = saved.get(k);
      if (v === null) await sql`delete from pms.settings where key = ${k}`;
      else await sql`insert into pms.settings (key, value, updated_by) values (${k}, ${sql.json(v as never)}, 'test') on conflict (key) do update set value = excluded.value`;
    }
    if (managerId) await admin.req(`/api/staff/${managerId}`, { method: 'DELETE' });
    await clearRooms(sql, [ROOM.id]);
    await removeTestRoom(admin, ROOM.id);
    await sql.end();
  });

  it('starts with the starter places as unpublished drafts (name and category only); guests see none', async () => {
    const r = await admin.req('/api/stay-admin/settings?section=places');
    expect(r.status).toBe(200);
    const places = r.json.value.places;
    expect(places.map((p: any) => p.name)).toEqual(expect.arrayContaining(['Batasia Loop', 'Tiger Hill', 'Ghoom Monastery', 'Rock Garden']));
    expect(places.length).toBe(10);
    for (const p of places) {
      expect(p.published).toBe(false);
      expect(p.description).toBe('');
      expect(p.distanceNote).toBe('');
      expect(p.lat).toBeNull();
      expect(p.lng).toBeNull();
      expect(p.photos).toEqual([]);
    }
    const page = await guest.req('/stay/explore');
    expect(page.status).toBe(200);
    expect(page.text.includes('Happy Valley Tea Estate')).toBe(false);
  });

  it('managers save places; only published ones reach guests, and web images are dropped', async () => {
    const r0 = await manager.req('/api/stay-admin/settings?section=places');
    const places = r0.json.value.places.map((p: any) =>
      p.name === 'Tiger Hill'
        ? {
            ...p,
            published: true,
            description: 'Sunrise over Kanchenjunga.',
            lat: 26.9996,
            lng: 88.2775,
            distanceNote: '11 km · about 35 minutes',
            bestTime: 'Before sunrise',
            photos: ['https://example.com/hotlinked.jpg', '/images/tiger-hill.jpg'],
          }
        : p
    );
    const put = await manager.req('/api/stay-admin/settings?section=places', { method: 'PUT', body: { value: { places } } });
    expect(put.status, put.json?.error).toBe(200);
    const tiger = put.json.value.places.find((p: any) => p.name === 'Tiger Hill');
    expect(tiger.photos).toEqual(['/images/tiger-hill.jpg']);
    expect(tiger.published).toBe(true);

    const page = await guest.req('/stay/explore');
    expect(page.text.includes('11 km · about 35 minutes')).toBe(true);
    expect(page.text.includes('Happy Valley Tea Estate')).toBe(false);

    const audits = await sql`select 1 from pms.audit_log where entity = 'setting' and entity_id = 'guest_app_places'`;
    expect(audits.length).toBeGreaterThan(0);
  });

  it('Wi-Fi is admin-only, and passwords never reach the audit log', async () => {
    expect((await manager.req('/api/stay-admin/settings?section=wifi')).status).toBe(403);
    expect((await manager.req('/api/stay-admin/settings?section=wifi', { method: 'PUT', body: { value: { networks: [] } } })).status).toBe(403);
    const put = await admin.req('/api/stay-admin/settings?section=wifi', { method: 'PUT', body: { value: { networks: [{ name: 'Savera-Guest', password: 'it-secret-pass-981' }] } } });
    expect(put.status, put.json?.error).toBe(200);
    expect(put.json.value.networks[0].password).toBe('it-secret-pass-981');
    const leaked = await sql`select 1 from pms.audit_log where entity_id = 'guest_app_wifi' and (before::text like '%it-secret-pass-981%' or after::text like '%it-secret-pass-981%')`;
    expect(leaked.length).toBe(0);
  });

  it('main settings are sanitised and reach guests: house rules, links, unsafe values dropped', async () => {
    const r0 = await manager.req('/api/stay-admin/settings?section=main');
    expect(r0.status).toBe(200);
    expect(r0.json.value.quickActions.length).toBeGreaterThan(5);
    const value = {
      ...r0.json.value,
      heroImage: 'https://example.com/hotlinked.jpg',
      houseRules: [{ id: 'rule-quiet', title: 'Quiet hours', body: 'Please keep it down after **10 pm**.' }],
      idConsentText: 'We keep IDs for one year.',
      links: { ...r0.json.value.links, googleReviewUrl: 'javascript:alert(1)', instagram: 'https://instagram.com/it-test' },
      quickActions: [...r0.json.value.quickActions, { id: 'qa-x', label: 'Evil', icon: 'link', type: 'link', target: 'javascript:alert(1)', phases: ['in_house'], active: true }],
      kitchen: { enabled: true, days: r0.json.value.kitchen.days, categories: { breakfast: { from: '07:30', to: '10:30' }, bad: { from: 'x', to: '10:00' } } },
    };
    const put = await manager.req('/api/stay-admin/settings?section=main', { method: 'PUT', body: { value } });
    expect(put.status, put.json?.error).toBe(200);
    const v = put.json.value;
    expect(v.heroImage).toBe('');
    expect(v.links.googleReviewUrl).toBe('');
    expect(v.links.instagram).toBe('https://instagram.com/it-test');
    expect(v.quickActions.find((a: any) => a.id === 'qa-x').target).toBe('');
    expect(v.kitchen.categories).toEqual({ breakfast: { from: '07:30', to: '10:30' } });
    expect(v.idConsentText).toBe('We keep IDs for one year.');

    const rules = await guest.req('/stay/rules');
    expect(rules.status).toBe(200);
    expect(rules.text).toContain('Quiet hours');
  });

  it('celebration and cab presentation saves the catalogue fields without touching prices', async () => {
    const put = await manager.req('/api/stay-admin/settings?section=offers', {
      method: 'PUT',
      body: {
        value: {
          celebrations: { 'celebration-cake': { published: true, sortOrder: 2, images: ['/images/cake.jpg', 'https://x.test/y.jpg'], description: 'd', terms: 't', originalPrice: 1500, timeSlots: ['19:00', '25:00'], leadHours: 12, maxQuantity: 9 } },
          rides: { sedan: { published: false, sortOrder: 1, label: 'Dzire', timeSlots: ['06:00'], leadHours: 4 } },
          routes: { 'route-x': { dateRule: 'during_stay' }, 'route-y': { dateRule: 'someday' } },
          extra: 'ignored',
        },
      },
    });
    expect(put.status, put.json?.error).toBe(200);
    const v = put.json.value;
    expect(v.celebrations['celebration-cake']).toMatchObject({ images: ['/images/cake.jpg'], originalPrice: 1500, timeSlots: ['19:00'], leadHours: 12, maxQuantity: 5 });
    expect(v.rides.sedan).toMatchObject({ published: false, label: 'Dzire', leadHours: 4 });
    expect(v.routes).toEqual({ 'route-x': { dateRule: 'during_stay' } });
    expect(v.extra).toBeUndefined();
  });

  it('guests and signed-out visitors cannot read or change settings', async () => {
    expect((await guest.req('/api/stay-admin/settings?section=places')).status).toBe(401);
    expect((await new Client().req('/api/stay-admin/settings?section=main', { method: 'PUT', body: { value: {} } })).status).toBe(401);
    expect((await admin.req('/api/stay-admin/settings?section=nope')).status).toBe(400);
  });
});
