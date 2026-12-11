import type { CRMBooking, GuestFolio } from '@/types/crm';
import { DEFAULT_GST_CONFIG, GstConfig, roundMoney } from './gst';
import { BillLine, GuestBill, MEAL_PLAN_NAMES, SERVICE_GROUP_NAMES, ServiceGroup, splitGuestBills } from './guest-bills';

/**
 * Bill printing (desk "Print bill" and the guest app's print / PDF). It only reads the folio
 * figures; it never changes money, GST or folio maths.
 *
 * A stay's folio is split into sections: the room bill exactly as splitGuestBills makes it, and
 * the services bill split further by group (food, transfers, rentals, celebrations and
 * add-ons, other). Discount and GST are shared out the same way splitGuestBills shares them
 * between the two bills, and payments are applied room first, then services in group order.
 * So any selection of sections is consistent, and all sections together are exactly the folio.
 */

export type BillSection = 'room' | ServiceGroup;
export const BILL_SECTIONS: BillSection[] = ['room', 'food', 'transfers', 'rentals', 'special', 'other'];
export const SERVICE_SECTIONS: ServiceGroup[] = ['food', 'transfers', 'rentals', 'special', 'other'];
export const SECTION_NAMES: Record<BillSection, string> = { room: 'Room', ...SERVICE_GROUP_NAMES, special: 'Celebrations & add-ons' };

export interface SectionFigures {
  section: BillSection;
  /** Billed (posted) lines. */
  lines: BillLine[];
  /** Lines awaiting confirmation: listed, never billed. */
  pendingLines: BillLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paid: number;
  balance: number;
}

const paise = (v: number) => Math.round(v * 100);
const rupees = (p: number) => roundMoney(p / 100);

/** Shares `amount` out by `weights` (largest remainder, in paise) so the parts add up exactly. */
export function apportion(amount: number, weights: number[]): number[] {
  const total = paise(amount);
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (total === 0 || sum <= 0) {
    // Nothing to weigh by: put it all on the first part (callers pass a sensible order).
    return weights.map((_, i) => (i === 0 ? rupees(total) : 0));
  }
  const raw = weights.map((w) => (total * Math.max(0, w)) / sum);
  const floor = raw.map((r) => Math.floor(r));
  let left = total - floor.reduce((s, f) => s + f, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floor[i] += 1;
    left -= 1;
  }
  return floor.map(rupees);
}

function fromBill(section: BillSection, bill: GuestBill, lines: BillLine[]): SectionFigures {
  return {
    section,
    lines: lines.filter((l) => !l.pending),
    pendingLines: lines.filter((l) => l.pending),
    subtotal: bill.subtotal,
    discount: bill.discount,
    tax: bill.tax,
    total: bill.total,
    paid: bill.paid,
    balance: bill.balance,
  };
}

/** Every section of one stay's folio. Room = splitGuestBills' room bill; the service sections add up to its services bill. */
export function stayBillSections(folio: GuestFolio | null, booking: CRMBooking, cfg: GstConfig = DEFAULT_GST_CONFIG): Record<BillSection, SectionFigures> {
  const { room, services } = splitGuestBills(folio, booking, cfg);
  const out = { room: fromBill('room', room, room.lines) } as Record<BillSection, SectionFigures>;
  const groupLines = SERVICE_SECTIONS.map((g) => services.lines.filter((l) => (l.group || 'other') === g));
  const subs = groupLines.map((ls) => roundMoney(ls.filter((l) => !l.pending).reduce((s, l) => s + l.amount, 0)));
  const rawTax = groupLines.map((ls) => ls.filter((l) => !l.pending).reduce((s, l) => s + l.tax, 0));
  const discounts = apportion(services.discount, subs);
  const taxes = apportion(services.tax, rawTax.some((x) => x > 0) ? rawTax : subs);
  const totals = SERVICE_SECTIONS.map((_, i) => roundMoney(subs[i] - discounts[i] + taxes[i]));
  // Any rounding left between the services bill and its parts goes on the last section with charges.
  const residual = roundMoney(services.total - totals.reduce((s, x) => s + x, 0));
  if (residual !== 0) {
    let last = -1;
    subs.forEach((s, i) => {
      if (s !== 0 || taxes[i] !== 0) last = i;
    });
    totals[last >= 0 ? last : SERVICE_SECTIONS.length - 1] = roundMoney(totals[last >= 0 ? last : SERVICE_SECTIONS.length - 1] + residual);
  }
  let paidLeft = services.paid;
  SERVICE_SECTIONS.forEach((g, i) => {
    const paid = roundMoney(Math.max(0, Math.min(totals[i], paidLeft)));
    paidLeft = roundMoney(paidLeft - paid);
    out[g] = {
      section: g,
      lines: groupLines[i].filter((l) => !l.pending),
      pendingLines: groupLines[i].filter((l) => l.pending),
      subtotal: subs[i],
      discount: discounts[i],
      tax: taxes[i],
      total: totals[i],
      paid,
      balance: roundMoney(totals[i] - paid),
    };
  });
  return out;
}

export interface BillStay {
  booking: CRMBooking;
  folio: GuestFolio | null;
}

export interface ComposedStay {
  bookingId: string;
  reference: string;
  roomNumber: number;
  roomName: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  mealPlan: string;
  folioNumber: string;
  sections: SectionFigures[];
}

export interface ComposedBill {
  stays: ComposedStay[];
  sections: BillSection[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paid: number;
  balance: number;
  pendingTotal: number;
  /** The whole stay (every section of every included room), for the "stay account" box. */
  account: { total: number; paid: number; balance: number };
}

/** Selected sections of one or more stays (a group's rooms), added up. */
export function composeBill(stays: BillStay[], sections: BillSection[], cfg: GstConfig = DEFAULT_GST_CONFIG): ComposedBill {
  const chosen = BILL_SECTIONS.filter((s) => sections.includes(s));
  const sum = (xs: number[]) => roundMoney(xs.reduce((s, x) => s + x, 0));
  const composed: ComposedStay[] = [];
  const picked: SectionFigures[] = [];
  const everything: SectionFigures[] = [];
  for (const { booking, folio } of stays) {
    const all = stayBillSections(folio, booking, cfg);
    everything.push(...BILL_SECTIONS.map((s) => all[s]));
    const mine = chosen.map((s) => all[s]);
    picked.push(...mine);
    composed.push({
      bookingId: booking.id,
      reference: booking.bookingReference,
      roomNumber: booking.roomNumber,
      roomName: booking.roomName,
      guestName: booking.guest?.fullName || 'Guest',
      checkIn: booking.checkInDate,
      checkOut: booking.checkOutDate,
      nights: booking.totalNights,
      mealPlan: MEAL_PLAN_NAMES[booking.mealPlan] || booking.mealPlan || '',
      folioNumber: folio?.folioNumber || '',
      sections: mine,
    });
  }
  const total = sum(picked.map((s) => s.total));
  const paid = sum(picked.map((s) => s.paid));
  const accountTotal = sum(everything.map((s) => s.total));
  const accountPaid = sum(everything.map((s) => s.paid));
  return {
    stays: composed,
    sections: chosen,
    subtotal: sum(picked.map((s) => s.subtotal)),
    discount: sum(picked.map((s) => s.discount)),
    tax: sum(picked.map((s) => s.tax)),
    total,
    paid,
    balance: roundMoney(total - paid),
    pendingTotal: sum(picked.flatMap((s) => s.pendingLines.map((l) => l.amount))),
    account: { total: accountTotal, paid: accountPaid, balance: roundMoney(accountTotal - accountPaid) },
  };
}

// Printing lives in ./bill-render (kept free of folio maths so pages can render it).
export { renderBillHtml } from './bill-render';
export type { BillFormat, BillHeader, RenderOptions } from './bill-render';
