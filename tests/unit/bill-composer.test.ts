import { describe, expect, it } from 'vitest';
import { apportion, BILL_SECTIONS, composeBill, renderBillHtml, stayBillSections } from '@/lib/bill-composer';
import { receiptLineTitle } from '@/lib/bill-render';
import { splitGuestBills } from '@/lib/guest-bills';
import { recalculateFolioTotals } from '@/lib/folio';
import { DEFAULT_GST_CONFIG, GstConfig } from '@/lib/gst';
import type { CRMBooking, FolioCharge, FolioPayment, GuestFolio } from '@/types/crm';

const GST_ON: GstConfig = { ...DEFAULT_GST_CONFIG, enabled: true };
const booking = (id = 'bk-1', roomNumber = 101): CRMBooking =>
  ({
    id,
    bookingReference: 'SAV-1001',
    roomId: `r-${roomNumber}`,
    roomNumber,
    roomName: 'Kanchenjunga View',
    checkInDate: '2026-12-10',
    checkOutDate: '2026-12-13',
    totalNights: 3,
    mealPlan: 'CP',
    totalRoomAmount: 9000,
    gstAmount: 0,
    advancePaid: 2000,
    guest: { id: 'g', fullName: 'Riya Banerjee' },
  }) as unknown as CRMBooking;

let n = 0;
const charge = (category: FolioCharge['category'], amount: number, title: string, pending = false, extra: Partial<FolioCharge> = {}): FolioCharge => ({
  id: `c${++n}`,
  folioId: 'f',
  category,
  chargeStatus: pending ? 'pending' : 'posted',
  title,
  amount,
  postedAt: `2026-12-1${n % 3}T10:00:00.000Z`,
  ...extra,
});
const pay = (amount: number, kind: 'payment' | 'refund' = 'payment'): FolioPayment => ({ id: `p${++n}`, folioId: 'f', kind, amount, paymentMethod: 'cash', collectedAt: '2026-12-10T10:00:00Z' }) as FolioPayment;

function folio(charges: FolioCharge[], payments: FolioPayment[], discount: number, cfg: GstConfig): GuestFolio {
  const base = { id: 'f', bookingId: 'bk-1', guestId: 'g', guestName: 'Riya', roomNumber: 101, roomName: 'K', folioNumber: 'FOL-1', status: 'open', discountAmount: discount, charges: [], payments: [] } as unknown as GuestFolio;
  return recalculateFolioTotals(base, charges, payments, cfg);
}

const charges = () => [
  charge('room_tariff', 3000, 'Night 1'),
  charge('room_tariff', 3000, 'Night 2'),
  charge('room_tariff', 3333.33, 'Night 3'),
  charge('food_beverage', 455, 'Dinner'),
  charge('food_beverage', 170, 'Tea & pakora', true),
  charge('transport_transfer', 2100, 'NJP drop'),
  charge('vehicle_rental', 1800, 'Sightseeing car'),
  charge('miscellaneous', 1499, 'Celebration Add-on: Cake', false, { sourceReferenceId: 'ord-cel-1' }),
  charge('laundry', 120, 'Laundry'),
  charge('food_beverage', 99, 'Void line', false, { chargeStatus: 'void' }),
];

describe('bill composer', () => {
  it('apportions exactly, in paise', () => {
    const parts = apportion(100, [1, 1, 1]);
    expect(parts.reduce((s, x) => s + x, 0)).toBeCloseTo(100, 10);
    expect(parts).toEqual([33.34, 33.33, 33.33]);
    expect(apportion(10, [0, 0])).toEqual([10, 0]);
  });

  for (const [label, cfg, discount, payments] of [
    ['GST off, no discount, part paid', DEFAULT_GST_CONFIG, 0, [pay(5000)]],
    ['GST on, discount, part paid', GST_ON, 777.77, [pay(6000), pay(1234.56)]],
    ['GST on, overpaid then refunded', GST_ON, 250, [pay(20000), pay(1000, 'refund')]],
  ] as const) {
    it(`all sections add up to the folio, and room + services match the two bills (${label})`, () => {
      const f = folio(charges(), [...payments], discount, cfg);
      const b = booking();
      const all = composeBill([{ booking: b, folio: f }], BILL_SECTIONS, cfg);
      expect(all.total).toBeCloseTo(f.netPayable, 2);
      expect(all.subtotal).toBeCloseTo(f.totalRoomCharges + f.totalFbCharges + f.totalAddonCharges, 2);
      expect(all.discount).toBeCloseTo(Math.min(discount, all.subtotal), 2);
      expect(all.tax).toBeCloseTo(f.totalTax, 2);

      const split = splitGuestBills(f, b, cfg);
      const s = stayBillSections(f, b, cfg);
      expect(s.room.total).toBe(split.room.total);
      expect(s.room.paid).toBe(split.room.paid);
      const services = composeBill([{ booking: b, folio: f }], ['food', 'transfers', 'rentals', 'special', 'other'], cfg);
      for (const k of ['subtotal', 'discount', 'tax', 'total', 'paid', 'balance'] as const) expect(services[k]).toBeCloseTo(split.services[k], 2);

      // Pending lines are listed, never billed; void lines are left out.
      expect(s.food.pendingLines.map((l) => l.title)).toEqual(['Tea & pakora']);
      expect(s.food.lines.map((l) => l.title)).toEqual(['Dinner']);
      expect(all.pendingTotal).toBe(170);
      expect(JSON.stringify(all)).not.toContain('Void line');
      expect(s.special.lines.map((l) => l.title)).toEqual(['Celebration Add-on: Cake']);
      expect(s.other.lines.map((l) => l.title)).toEqual(['Laundry']);
    });
  }

  it('payments go to the room first, then services in order', () => {
    const f = folio(charges(), [pay(10000)], 0, DEFAULT_GST_CONFIG);
    const s = stayBillSections(f, booking(), DEFAULT_GST_CONFIG);
    expect(s.room.paid).toBe(9333.33);
    expect(s.food.paid).toBe(455);
    expect(s.transfers.paid).toBeCloseTo(211.67, 2);
    expect(s.rentals.paid).toBe(0);
    const food = composeBill([{ booking: booking(), folio: f }], ['food'], DEFAULT_GST_CONFIG);
    expect(food).toMatchObject({ total: 455, paid: 455, balance: 0 });
  });

  it('combines a group’s rooms, each from its own folio', () => {
    const a = folio(charges(), [pay(1000)], 0, DEFAULT_GST_CONFIG);
    const b = folio([charge('room_tariff', 4000, 'Night 1'), charge('food_beverage', 300, 'Lunch')], [], 0, DEFAULT_GST_CONFIG);
    const bill = composeBill(
      [
        { booking: booking('bk-1', 101), folio: a },
        { booking: booking('bk-2', 102), folio: b },
      ],
      BILL_SECTIONS,
      DEFAULT_GST_CONFIG
    );
    expect(bill.total).toBeCloseTo(a.netPayable + b.netPayable, 2);
    expect(bill.paid).toBe(1000);
    expect(bill.stays.map((s) => s.roomNumber)).toEqual([101, 102]);
    const html = renderBillHtml(bill, { format: 'receipt80', header: { name: 'Test Stay', address: 'Somewhere', phone: '+91 00000 00000' }, title: 'Bill' });
    expect(html).toContain('Room 102');
    expect(html).toContain('Test Stay');
  });

  it('without a folio, the room bill comes from the booking', () => {
    const bill = composeBill([{ booking: booking(), folio: null }], BILL_SECTIONS, DEFAULT_GST_CONFIG);
    expect(bill).toMatchObject({ total: 9000, paid: 2000, balance: 7000 });
  });

  it('renders roll receipts at the printable width with readable text, pending items apart and only the chosen charges', () => {
    const f = folio(charges(), [pay(5000)], 0, DEFAULT_GST_CONFIG);
    const bill = composeBill([{ booking: booking(), folio: f }], ['food'], DEFAULT_GST_CONFIG);
    for (const [format, mm, pad] of [
      ['receipt58', 58, 5],
      ['receipt80', 80, 4],
    ] as const) {
      const html = renderBillHtml(bill, { format, header: { name: 'X', address: '', phone: '' }, title: 'Food bill' });
      expect(html).toContain(`data-receipt-mm="${mm}"`);
      expect(html).toContain(`width:${mm}mm;padding:2mm ${pad}mm`);
      expect(html).toContain(';margin:0}'); // no browser header / footer
      const base = Number(/font:500 (\d+)px/.exec(html)?.[1]);
      expect(base).toBeGreaterThanOrEqual(12);
      expect(html).toContain('Awaiting confirmation – not billed');
      expect(html).not.toContain('Whole stay'); // a part bill shows only its own charges
      expect(html).not.toContain('₹10,800');
      expect(html).toContain('₹455');
      expect(html).not.toContain('NJP drop');
    }
  });


  it('keeps desk-only notes off receipts', () => {
    expect(receiptLineTitle('Stay Tariff: Room 102 - Cosmic Mountain Balcony (3 nights @ ₹3,600/n) (Manual Rate Override)')).toBe('Room 102 - Cosmic Mountain Balcony (3 nights @ ₹3,600/n)');
    expect(receiptLineTitle('Dinner: 2× Veg Thali')).toBe('Dinner: 2× Veg Thali');
  });
});
