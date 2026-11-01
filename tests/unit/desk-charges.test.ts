import { describe, expect, it } from 'vitest';
import { canAddDeskCharges, deskChargeProblem, deskItemRequest } from '@/lib/desk-charges';
import type { CRMBooking } from '@/types/crm';

const TODAY = '2026-10-18';
const b = (bookingStatus: CRMBooking['bookingStatus'], checkOutDate = '2026-10-20') => ({ bookingStatus, checkOutDate });

describe('who may add items to a guest bill from the CRM', () => {
  it('managers and admins only; kitchen accounts and signed-out users cannot', () => {
    expect(canAddDeskCharges('manager')).toBe(true);
    expect(canAddDeskCharges('admin')).toBe(true);
    expect(canAddDeskCharges('kitchen_staff')).toBe(false);
    expect(canAddDeskCharges(undefined)).toBe(false);
    expect(canAddDeskCharges(null)).toBe(false);
  });
});

describe('which bookings take desk items', () => {
  it('in-house stays and confirmed stays that have not ended', () => {
    expect(deskChargeProblem(b('checked_in'), TODAY)).toBeNull();
    expect(deskChargeProblem(b('checked_in', '2026-10-17'), TODAY)).toBeNull(); // overstaying guest is still in-house
    expect(deskChargeProblem(b('confirmed', '2026-11-02'), TODAY)).toBeNull();
    expect(deskChargeProblem(b('confirmed', TODAY), TODAY)).toBeNull(); // departs today
  });
  it('refuses holds, ended, checked-out and cancelled stays', () => {
    expect(deskChargeProblem(b('hold'), TODAY)).toMatch(/confirm/i);
    expect(deskChargeProblem(b('confirmed', '2026-10-17'), TODAY)).toMatch(/ended/i);
    expect(deskChargeProblem(b('checked_out'), TODAY)).toMatch(/in-house or upcoming/i);
    expect(deskChargeProblem(b('cancelled'), TODAY)).toMatch(/in-house or upcoming/i);
  });
});

describe('desk items go through the guest ordering path, without prices', () => {
  it('food goes to /api/orders with menu ids and quantities only (empty lines dropped)', () => {
    const r = deskItemRequest({
      kind: 'food',
      bookingId: 'bk1',
      items: [
        { menuItemId: 'm1', quantity: 2 },
        { menuItemId: 'm2', quantity: 0 },
      ],
      notes: '',
    });
    expect(r.url).toBe('/api/orders');
    expect(r.body).toEqual({ type: 'food_order', bookingId: 'bk1', items: [{ menuItemId: 'm1', quantity: 2, itemNotes: undefined }], notes: undefined });
  });
  it('a celebration is a special request on /api/orders', () => {
    const r = deskItemRequest({ kind: 'celebration', bookingId: 'bk1', celebrationId: 'celebration-cake', notes: 'Happy anniversary' });
    expect(r).toEqual({ url: '/api/orders', body: { type: 'special_request', bookingId: 'bk1', celebrationId: 'celebration-cake', notes: 'Happy anniversary' } });
  });
  it('transfers and rentals go to /api/guest/transport', () => {
    const t = deskItemRequest({ kind: 'transfer', bookingId: 'bk1', routeId: 'r1', vehicleTier: 'suv', modifiers: ['Night'], pickupDatetime: '2026-10-19T10:00' });
    expect(t.url).toBe('/api/guest/transport');
    expect(t.body).toMatchObject({ serviceType: 'point_to_point', routeId: 'r1', vehicleTier: 'suv', modifiers: ['Night'], pickupDatetime: '2026-10-19T10:00' });
    const r = deskItemRequest({ kind: 'rental', bookingId: 'bk1', rentalVehicleId: 'v1', pickupDatetime: '2026-10-19T10:00', returnDatetime: '2026-10-21T10:00' });
    expect(r.url).toBe('/api/guest/transport');
    expect(r.body).toMatchObject({ serviceType: 'vehicle_rental', rentalVehicleId: 'v1', returnDatetime: '2026-10-21T10:00' });
  });
  it('never sends an amount, price or payment', () => {
    const all = [
      deskItemRequest({ kind: 'food', bookingId: 'b', items: [{ menuItemId: 'm', quantity: 1 }] }),
      deskItemRequest({ kind: 'celebration', bookingId: 'b', celebrationId: 'c' }),
      deskItemRequest({ kind: 'transfer', bookingId: 'b', routeId: 'r', vehicleTier: 'sedan', pickupDatetime: '2026-10-19T10:00' }),
      deskItemRequest({ kind: 'rental', bookingId: 'b', rentalVehicleId: 'v', pickupDatetime: '2026-10-19T10:00', returnDatetime: '2026-10-20T10:00' }),
    ];
    for (const r of all) expect(JSON.stringify(r.body)).not.toMatch(/price|amount|total|payment|paid/i);
  });
});

describe('food bill at checkout', () => {
  it('sends manualBill only for a food bill, with no prices', () => {
    const bill = deskItemRequest({ kind: 'food', bookingId: 'bk1', items: [{ menuItemId: 'm1', quantity: 2 }], manualBill: true });
    expect(bill.url).toBe('/api/orders');
    expect(bill.body.manualBill).toBe(true);
    expect(JSON.stringify(bill.body)).not.toMatch(/price|amount/i);
    const order = deskItemRequest({ kind: 'food', bookingId: 'bk1', items: [{ menuItemId: 'm1', quantity: 2 }] });
    expect('manualBill' in order.body).toBe(false);
  });
});
