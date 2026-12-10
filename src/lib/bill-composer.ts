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

// ------------------------------------------------------------------ printing
export interface BillHeader {
  name: string;
  address: string;
  phone: string;
}

export interface RenderOptions {
  format: 'a4' | 'receipt';
  header: BillHeader;
  /** e.g. "Bill", "Room bill", "Food bill". */
  title: string;
  billTo?: string;
  showPending?: boolean;
  showAccount?: boolean;
  printedAt?: Date;
}

const esc = (s: string) => (s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const money = (n: number) => `₹${roundMoney(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: string) => (d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

/** A self-contained printable page (A4 invoice or 80 mm thermal receipt). */
export function renderBillHtml(bill: ComposedBill, opt: RenderOptions): string {
  const receipt = opt.format === 'receipt';
  const multi = bill.stays.length > 1;
  const first = bill.stays[0];
  const lineRows = (s: ComposedStay) =>
    s.sections
      .filter((f) => f.lines.length > 0 || (f.section === 'room' && f.total !== 0))
      .map((f) => {
        const head = `<tr class="sec"><td colspan="${receipt ? 2 : 3}">${esc(SECTION_NAMES[f.section])}${multi ? ` · Room ${s.roomNumber}` : ''}</td></tr>`;
        const rows = f.lines
          .map((l) =>
            receipt
              ? `<tr><td>${esc(l.title)}<div class="m">${esc(day(l.date))}</div></td><td class="r">${money(l.amount)}</td></tr>`
              : `<tr><td class="d">${esc(day(l.date))}</td><td>${esc(l.title)}</td><td class="r">${money(l.amount)}</td></tr>`
          )
          .join('');
        return head + rows;
      })
      .join('');
  const pending = bill.stays.flatMap((s) => s.sections.flatMap((f) => f.pendingLines.map((l) => ({ l, room: s.roomNumber }))));
  const pendingRows = pending
    .map(({ l, room }) => `<tr><td>${esc(l.title)}${multi ? ` · Room ${room}` : ''}<div class="m">${esc(day(l.date))}</div></td><td class="r">${money(l.amount)}</td></tr>`)
    .join('');
  const stayInfo = bill.stays
    .map(
      (s) =>
        `<div>${multi ? `<strong>Room ${s.roomNumber}</strong> · ` : ''}${esc(s.roomName)}${s.roomNumber && !multi ? ` (Room ${s.roomNumber})` : ''} · ${esc(day(s.checkIn))} → ${esc(day(s.checkOut))} · ${s.nights} night${s.nights === 1 ? '' : 's'}${
          s.mealPlan && bill.sections.includes('room') ? ` · ${esc(s.mealPlan)}` : ''
        }${s.folioNumber ? ` · ${esc(s.folioNumber)}` : ''}</div>`
    )
    .join('');
  const printed = (opt.printedAt || new Date()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const refs = Array.from(new Set(bill.stays.map((s) => s.reference))).join(', ');
  const css = receipt
    ? `@page{size:80mm auto;margin:3mm}body{width:72mm;margin:0 auto;font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#000}
h1{font-size:14px;text-align:center;margin:0}.c{text-align:center}.hd{border-bottom:1px dashed #000;padding-bottom:6px;margin-bottom:6px}
table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}.r{text-align:right;white-space:nowrap;padding-left:6px}
.sec td{font-weight:700;padding-top:6px;border-bottom:1px dashed #000}.m{font-size:10px;color:#333}.tot{border-top:1px dashed #000;margin-top:6px;padding-top:4px}
.big td{font-weight:700;font-size:12px}.box{border:1px dashed #000;padding:4px;margin-top:6px}h2{font-size:11px;margin:8px 0 2px}`
    : `@page{size:A4;margin:14mm}body{font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0B1733;margin:0}
h1{font-size:20px;margin:0}h2{font-size:13px;margin:18px 0 4px;text-transform:uppercase;letter-spacing:.04em;color:#5b6475}
.hd{display:flex;justify-content:space-between;gap:16px;border-bottom:2px solid #0B1733;padding-bottom:10px;margin-bottom:10px}.m{color:#5b6475;font-size:12px}
table{width:100%;border-collapse:collapse}td{padding:6px;border-bottom:1px solid #e5e7eb;vertical-align:top}.d{width:96px;color:#5b6475;white-space:nowrap}
.r{text-align:right;white-space:nowrap}.sec td{font-weight:700;background:#f4f1ea;border-bottom:1px solid #d9d2c2}
.tot{margin-top:8px;margin-left:auto;width:320px}.tot td{border:none;padding:3px 6px}.big td{font-weight:700;font-size:15px;border-top:2px solid #0B1733}
.box{border:1px solid #d9d2c2;border-radius:6px;padding:8px 10px;margin-top:14px;width:320px;margin-left:auto}`;
  const header = receipt
    ? `<div class="hd"><h1>${esc(opt.header.name)}</h1>${opt.header.address ? `<div class="c">${esc(opt.header.address)}</div>` : ''}${opt.header.phone ? `<div class="c">${esc(opt.header.phone)}</div>` : ''}
<div class="c" style="margin-top:4px"><strong>${esc(opt.title)}</strong></div><div class="c">${esc(refs)}</div><div class="c">${esc(printed)}</div></div>
<div>${esc(opt.billTo || first?.guestName || 'Guest')}</div><div class="m">${stayInfo}</div>`
    : `<div class="hd"><div><h1>${esc(opt.header.name)}</h1>${opt.header.address ? `<div class="m">${esc(opt.header.address)}</div>` : ''}${opt.header.phone ? `<div class="m">${esc(opt.header.phone)}</div>` : ''}</div>
<div style="text-align:right"><div style="font-size:16px;font-weight:700">${esc(opt.title)}</div><div>${esc(refs)}</div><div class="m">Printed ${esc(printed)}</div></div></div>
<div><strong>Bill to:</strong> ${esc(opt.billTo || first?.guestName || 'Guest')}</div><div class="m">${stayInfo}</div>`;
  const thead = receipt ? '' : '<tr><td class="d m">Date</td><td class="m">Description</td><td class="r m">Amount</td></tr>';
  const body = bill.stays.map(lineRows).join('') || `<tr><td colspan="3" class="m">No charges</td></tr>`;
  const totals = `<table class="tot">
<tr><td>Subtotal</td><td class="r">${money(bill.subtotal)}</td></tr>
${bill.discount > 0 ? `<tr><td>Discount</td><td class="r">−${money(bill.discount)}</td></tr>` : ''}
${bill.tax > 0 ? `<tr><td>GST</td><td class="r">${money(bill.tax)}</td></tr>` : ''}
<tr class="big"><td>Total</td><td class="r">${money(bill.total)}</td></tr>
<tr><td>Paid</td><td class="r">−${money(bill.paid)}</td></tr>
<tr class="big"><td>${bill.balance > 0 ? 'Balance due' : 'Settled'}</td><td class="r">${money(Math.max(0, bill.balance))}</td></tr>
</table>`;
  const pendingBlock =
    opt.showPending !== false && pending.length
      ? `<h2>Awaiting confirmation (not billed)</h2><table>${pendingRows}</table>`
      : '';
  const partial = bill.sections.length < BILL_SECTIONS.length;
  const accountBlock =
    opt.showAccount && partial
      ? `<div class="box"><strong>Whole stay${multi ? ` (${bill.stays.length} rooms)` : ''}</strong><table>
<tr><td>All charges</td><td class="r">${money(bill.account.total)}</td></tr><tr><td>Paid</td><td class="r">−${money(bill.account.paid)}</td></tr>
<tr class="big"><td>${bill.account.balance > 0 ? 'Balance due' : 'Settled'}</td><td class="r">${money(Math.max(0, bill.account.balance))}</td></tr></table></div>`
      : '';
  const note = `<p class="m" style="margin-top:14px">Payments are applied to the room first, then to services.${pending.length ? ' Items awaiting confirmation are not included in the total.' : ''}</p>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opt.title)} – ${esc(refs)}</title><style>${css}</style></head><body>
${header}<table style="margin-top:8px">${thead}${body}</table>${totals}${pendingBlock}${accountBlock}${note}</body></html>`;
}

