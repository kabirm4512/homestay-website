/**
 * A manager records an advance on a booking after it was made (tape chart → Record advance),
 * against a running server and a TEST database.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... npx vitest run tests/integration/booking-advance.test.ts
 *
 * Skipped unless TEST_BASE_URL is set. Never point this at the live site: it creates a test
 * room (904), a manager account and bookings. Start the server with DISABLE_RATE_LIMIT=1.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { Client } from './helpers';

const BASE = process.env.TEST_BASE_URL || '';
const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD || '';
const run = BASE ? describe : describe.skip;

const today = todayInIST();
const ROOM_ID = 'room-it-904';
const MANAGER_NAME = 'IT Advance Manager';

run('Recording an advance after the booking was made (integration)', () => {
  const admin = new Client();
  const manager = new Client();
  const staffIds: string[] = [];
  const bookingIds: string[] = [];
  let managerId = '';
  let booking: any;

  const makeBooking = async (id: string, status: 'confirmed' | 'hold') => {
    const record = {
      id,
      bookingReference: '',
      roomId: ROOM_ID,
      roomNumber: 904,
      roomName: 'Advance Test Room',
      guestId: `guest-${id}`,
      guest: { id: `guest-${id}`, fullName: 'Advance Test Guest', phone: '9000000204', nationality: 'Indian', documentStatus: 'pending', totalLifetimeStays: 0 },
      checkInDate: addCalendarDays(today, status === 'hold' ? 30 : 20),
      checkOutDate: addCalendarDays(today, status === 'hold' ? 32 : 22),
      tapeStatus: status,
      bookingStatus: status,
      mealPlan: 'AP',
      adultsCount: 2,
      childrenCount: 0,
      roomRatePerNight: 4000,
      totalNights: 2,
      totalRoomAmount: 8000,
      documentStatus: 'pending',
    };
    const r = await manager.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'crmBookings', op: 'upsert', id, record }] } });
    expect(r.json.results[0].ok, r.json.results[0].error).toBe(true);
    bookingIds.push(id);
    return r.json.results[0].record;
  };

  const openBill = async (b: any) => {
    const folioId = `fol-it-adv-${Date.now()}`;
    const folio = {
      id: folioId, bookingId: b.id, guestId: b.guestId, guestName: 'Advance Test Guest', roomNumber: 904, roomName: 'Advance Test Room',
      folioNumber: `FOL-IT-${Date.now()}`, status: 'open', totalRoomCharges: 8000, totalFbCharges: 0, totalAddonCharges: 0, totalTax: 0,
      discountAmount: 0, netPayable: 8000, totalPaid: 0, balanceDue: 8000, payments: [],
      charges: [{ id: `chg-it-adv-${Date.now()}`, folioId, category: 'room_tariff', chargeStatus: 'posted', title: 'Room 904, 2 nights', amount: 8000, taxAmount: 0, sourceReferenceType: 'booking', sourceReferenceId: b.id, postedAt: new Date().toISOString() }],
    };
    const r = await manager.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'folios', op: 'upsert', id: folioId, record: folio }] } });
    expect(r.json.results[0].ok, r.json.results[0].error).toBe(true);
  };

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    const state = await admin.req('/api/crm/state');
    const room = { ...state.json.state.physicalRooms[0], id: ROOM_ID, roomNumber: 904, name: 'Advance Test Room', currentStatus: 'available' };
    const r = await admin.req('/api/crm/mutate', { method: 'POST', body: { ops: [{ collection: 'physicalRooms', op: 'upsert', id: ROOM_ID, record: room }] } });
    expect(r.json.results[0].ok, r.json.results[0].error).toBe(true);

    const email = `it-advance-manager-${Date.now()}@example.com`;
    const c = await admin.req('/api/staff', { method: 'POST', body: { fullName: MANAGER_NAME, email, role: 'manager', password: 'TempPass123' } });
    expect(c.status, c.json?.error).toBe(201);
    managerId = c.json.staff.id;
    staffIds.push(managerId);
    await manager.signIn(email, 'TempPass123', 'AdvPass456!');

    booking = await makeBooking(`bk-it-adv-${Date.now()}`, 'confirmed');
  });

  afterAll(async () => {
    await admin.req('/api/crm/mutate', {
      method: 'POST',
      body: { ops: [...bookingIds.map((id) => ({ collection: 'crmBookings', op: 'delete', id })), { collection: 'physicalRooms', op: 'delete', id: ROOM_ID }] },
    });
    for (const id of staffIds) await admin.req(`/api/staff/${id}`, { method: 'DELETE' });
  });

  const body = { amount: 3000, paymentMethod: 'upi', transactionReference: 'UTR-IT-1', note: 'paid on call', signOffConfirmed: true };

  it('waits for a brand-new booking’s bill instead of opening a second one', async () => {
    const r = await manager.req(`/api/bookings/${booking.id}/advance`, { method: 'POST', body });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('BILL_NOT_SAVED');
  });

  it('goes on the bill, signed by the manager, and into their cash book and activity log', async () => {
    await openBill(booking);
    const r = await manager.req(`/api/bookings/${booking.id}/advance`, { method: 'POST', body: { ...body, collectedAt: '2020-01-01T00:00:00Z' } });
    expect(r.status, r.json?.error).toBe(201);
    const { folio, payment, activity } = r.json;
    expect(payment).toMatchObject({ amount: 3000, paymentMethod: 'upi', transactionReference: 'UTR-IT-1', signedOffById: managerId, signedOffByName: MANAGER_NAME });
    expect(payment.receiptNotes).toContain(booking.bookingReference);
    expect(payment.collectedAt.slice(0, 4)).not.toBe('2020');
    expect(folio.totalPaid).toBe(3000);
    expect(folio.balanceDue).toBe(5000);
    expect(activity).toMatchObject({ action: 'advance_received', managerId, amount: 3000, bookingId: booking.id });

    const book = await manager.req(`/api/cashbook?from=${today}&to=${today}`);
    expect(book.status, book.json?.error).toBe(200);
    const mine = book.json.managers.find((m: any) => m.staffId === managerId);
    expect(mine.period.collections).toBe(3000);
    expect(mine.allTime.cashInHand).toBe(3000);
    expect(mine.entries.find((e: any) => e.id === payment.id)).toMatchObject({ kind: 'collection', amount: 3000, method: 'upi', status: 'live' });
  });

  it('a second advance adds to the first', async () => {
    const r = await manager.req(`/api/bookings/${booking.id}/advance`, { method: 'POST', body: { amount: 1500, paymentMethod: 'cash', signOffConfirmed: true } });
    expect(r.status, r.json?.error).toBe(201);
    expect(r.json.folio.totalPaid).toBe(4500);
    expect(r.json.folio.payments.length).toBe(2);
  });

  it('is refused for an admin, without the sign-off, and on a hold', async () => {
    const a = await admin.req(`/api/bookings/${booking.id}/advance`, { method: 'POST', body });
    expect(a.status).toBe(403);
    expect(a.json.code).toBe('MANAGER_ONLY');
    const s = await manager.req(`/api/bookings/${booking.id}/advance`, { method: 'POST', body: { ...body, signOffConfirmed: false } });
    expect(s.status).toBe(400);
    const hold = await makeBooking(`bk-it-adv-hold-${Date.now()}`, 'hold');
    const h = await manager.req(`/api/bookings/${hold.id}/advance`, { method: 'POST', body });
    expect(h.status).toBe(409);
    expect(h.json.code).toBe('ADVANCE_NOT_ALLOWED');
  });
});
