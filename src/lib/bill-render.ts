import type { BillSection, ComposedBill, ComposedStay } from './bill-composer';

/**
 * Printable bills, as self-contained HTML pages (desk "Print bill" and the guest app): thermal
 * roll receipts, 58 mm or 80 mm. The bill is laid out at the roll's printable width (48 / 72 mm)
 * with large, black text, and printHtml() sizes the page to the bill's own length, so the
 * printer feeds only as much paper as the bill needs. ("Save as PDF" gives the same receipt.)
 *
 * Pages use zero page margins (spacing is padding inside), which also stops the browser adding
 * its own date / page-address header and footer.
 *
 * Only presentation: the figures come from composeBill() unchanged.
 */

export type BillFormat = 'receipt58' | 'receipt80';
export const BILL_FORMATS: BillFormat[] = ['receipt58', 'receipt80'];
export const DEFAULT_BILL_FORMAT: BillFormat = 'receipt58';
export const isBillFormat = (v: unknown): v is BillFormat => typeof v === 'string' && (BILL_FORMATS as string[]).includes(v);

export interface BillHeader {
  name: string;
  address: string;
  phone: string;
}

export interface RenderOptions {
  format: BillFormat;
  header: BillHeader;
  /** e.g. "Bill", "Room bill", "Food bill". */
  title: string;
  billTo?: string;
  showPending?: boolean;
  showAccount?: boolean;
  printedAt?: Date;
}

/** Paper width, and the part of it a thermal printer actually prints on. */
const ROLL: Record<BillFormat, { paper: number; printable: number }> = {
  receipt58: { paper: 58, printable: 48 },
  receipt80: { paper: 80, printable: 72 },
};

const NAMES: Record<BillSection, string> = {
  room: 'Room',
  food: 'Food',
  transfers: 'Transfers',
  rentals: 'Vehicle rentals',
  special: 'Celebrations & add-ons',
  other: 'Other services',
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const esc = (s: string) => (s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
/** ₹9,000 or ₹9,000.50 (paise only when there are any). */
const money = (n: number) => `₹${r2(n).toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(r2(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;
const day = (d: string, withYear = true) =>
  d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }) : '';
const printedAt = (d: Date) =>
  d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const nights = (n: number) => `${n} night${n === 1 ? '' : 's'}`;

/** Receipt wording: drops desk-only notes such as "Stay Tariff:" and "(Manual Rate Override)". */
export function receiptLineTitle(title: string): string {
  return (title || '')
    .replace(/^Stay Tariff:\s*/i, '')
    .replace(/\s*\((?:Manual Rate Override|Rate override[^)]*)\)/gi, '')
    .trim();
}

function sectionsWithContent(s: ComposedStay) {
  return s.sections.filter((f) => f.lines.length > 0 || (f.section === 'room' && f.total !== 0));
}

export function renderBillHtml(bill: ComposedBill, opt: RenderOptions): string {
  return renderReceipt(bill, opt, ROLL[opt.format] || ROLL[DEFAULT_BILL_FORMAT]);
}

// ------------------------------------------------------------------ thermal receipt
function renderReceipt(bill: ComposedBill, opt: RenderOptions, roll: { paper: number; printable: number }): string {
  const multi = bill.stays.length > 1;
  const side = (roll.paper - roll.printable) / 2;
  const refs = Array.from(new Set(bill.stays.map((s) => s.reference))).join(', ');
  const guest = opt.billTo || bill.stays[0]?.guestName || 'Guest';
  const showSectionHeads = bill.sections.length > 1 || multi;

  const stayLines = bill.stays
    .map(
      (s) =>
        `<div>${multi || s.roomNumber ? `Room ${s.roomNumber} · ` : ''}${nights(s.nights)}</div><div>${esc(day(s.checkIn, false))} – ${esc(day(s.checkOut))}</div>`
    )
    .join('');

  const items = bill.stays
    .flatMap((s) =>
      sectionsWithContent(s).map((f) => {
        const head = showSectionHeads ? `<div class="sec">${esc(NAMES[f.section])}${multi ? ` · Room ${s.roomNumber}` : ''}</div>` : '';
        const rows = f.lines.map((l) => `<div class="row"><span>${esc(receiptLineTitle(l.title))}</span><b>${money(l.amount)}</b></div>`).join('');
        return head + rows;
      })
    )
    .join('');

  const pending = opt.showPending !== false ? bill.stays.flatMap((s) => s.sections.flatMap((f) => f.pendingLines)) : [];
  const partial = bill.sections.length < 6;
  const balance = Math.max(0, bill.balance);

  const css = `
@page{size:${roll.paper}mm 200mm;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff}
body{width:${roll.paper}mm;padding:2mm ${side}mm 6mm;color:#000;font:500 ${roll.paper === 58 ? 12 : 13}px/1.3 Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.c{text-align:center}
.name{font-size:${roll.paper === 58 ? 16 : 18}px;font-weight:800;line-height:1.15}
.small{font-size:${roll.paper === 58 ? 10.5 : 11.5}px}
.title{font-size:${roll.paper === 58 ? 13.5 : 15}px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;margin-top:1.5mm}
hr{border:0;border-top:1px dashed #000;margin:1.8mm 0}
hr.solid{border-top:1.5px solid #000}
.row{display:flex;justify-content:space-between;align-items:flex-start;gap:2mm;margin:.8mm 0}
.row span{flex:1;min-width:0;overflow-wrap:anywhere}
.row b{white-space:nowrap;font-weight:700}
.sec{font-weight:800;text-transform:uppercase;font-size:${roll.paper === 58 ? 11 : 12}px;margin-top:1.6mm}
.big{font-size:${roll.paper === 58 ? 14.5 : 16}px;font-weight:800}
.box{border:1px dashed #000;padding:1.2mm 1.5mm;margin-top:2mm}
@media screen{html{background:#e9e6df}body{margin:12px auto;box-shadow:0 1px 6px rgba(0,0,0,.25)}}`;

  return `<!doctype html><html data-receipt-mm="${roll.paper}"><head><meta charset="utf-8"><title>${esc(opt.title)} – ${esc(refs)}</title><style>${css}</style></head><body>
<div class="c name">${esc(opt.header.name)}</div>
${opt.header.address ? `<div class="c small">${esc(opt.header.address)}</div>` : ''}
${opt.header.phone ? `<div class="c small">${esc(opt.header.phone)}</div>` : ''}
<div class="c title">${esc(opt.title)}</div>
<div class="c small">${esc(refs)} · ${esc(printedAt(opt.printedAt || new Date()))}</div>
<hr>
<div><b>${esc(guest)}</b></div>
${stayLines}
<hr>
${items || '<div class="small">No charges</div>'}
<hr class="solid">
${bill.discount > 0 || bill.tax > 0 ? `<div class="row"><span>Subtotal</span><b>${money(bill.subtotal)}</b></div>` : ''}
${bill.discount > 0 ? `<div class="row"><span>Discount</span><b>−${money(bill.discount)}</b></div>` : ''}
${bill.tax > 0 ? `<div class="row"><span>GST</span><b>${money(bill.tax)}</b></div>` : ''}
<div class="row big"><span>Total</span><b>${money(bill.total)}</b></div>
${bill.paid > 0 ? `<div class="row"><span>Paid</span><b>−${money(bill.paid)}</b></div>` : ''}
<div class="row big"><span>${balance > 0 ? 'Balance due' : 'Paid in full'}</span><b>${money(balance)}</b></div>
${
  pending.length
    ? `<hr><div class="small"><b>Awaiting confirmation – not billed</b></div>${pending.map((l) => `<div class="row small"><span>${esc(receiptLineTitle(l.title))}</span><b>${money(l.amount)}</b></div>`).join('')}`
    : ''
}
${
  opt.showAccount && partial
    ? `<div class="box small"><div class="row"><span><b>Whole stay${multi ? ` (${bill.stays.length} rooms)` : ''}</b></span><b></b></div><div class="row"><span>All charges</span><b>${money(bill.account.total)}</b></div><div class="row"><span>Paid</span><b>−${money(bill.account.paid)}</b></div><div class="row"><span>${bill.account.balance > 0 ? 'Balance due' : 'Paid in full'}</span><b>${money(Math.max(0, bill.account.balance))}</b></div></div>`
    : ''
}
<hr>
<div class="c small">Thank you for staying with us!</div>
</body></html>`;
}
