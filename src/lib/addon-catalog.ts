/**
 * The add-ons catalogue: celebrations, room extras (e.g. a room heater per night), experiences
 * and other paid extras. The owner edits it in Admin → Dine-in Menu & Add-ons → Add-ons
 * (stored as the `addon_catalog` setting). Guests book the published, guest-bookable items in
 * the guest app; the desk adds any published item to a bill. The server always prices from
 * this catalogue; the browser never sends a price.
 *
 * Booking goes through the existing celebration pipeline: an order awaiting manager approval
 * and a folio line in the "Celebrations & add-ons" part of the bill.
 */

import { isAllowedImageUrl } from './stay/settings';

export const ADDON_KINDS = ['celebration', 'room_extra', 'experience', 'other'] as const;
export type AddonKind = (typeof ADDON_KINDS)[number];
export const ADDON_UNITS = ['per_item', 'per_night', 'per_person', 'per_day', 'per_hour'] as const;
export type AddonUnit = (typeof ADDON_UNITS)[number];

export const ADDON_KIND_LABEL: Record<AddonKind, string> = {
  celebration: 'Celebration',
  room_extra: 'Room extra',
  experience: 'Experience',
  other: 'Other',
};
export const ADDON_UNIT_LABEL: Record<AddonUnit, string> = {
  per_item: 'per item',
  per_night: 'per night',
  per_person: 'per person',
  per_day: 'per day',
  per_hour: 'per hour',
};

export interface CatalogAddon {
  id: string;
  title: string;
  kind: AddonKind;
  /** Price per unit, in rupees (GST, if any, is added on the bill by the existing GST rules). */
  price: number;
  unit: AddonUnit;
  description: string;
  terms: string;
  images: string[];
  /** Display only: shown crossed out. Guests always pay `price`. */
  originalPrice: number | null;
  /** Times a guest can pick (not used for per-night items). */
  timeSlots: string[];
  leadHours: number;
  /** Most units per booking (per-night items: most nights is the stay length). */
  maxQuantity: number;
  /** Offered at all (guest app and desk). */
  published: boolean;
  /** Guests can book it themselves in the guest app (otherwise desk only). */
  guestBookable: boolean;
  sortOrder: number;
}

const base = { description: '', terms: '', images: [] as string[], originalPrice: null, leadHours: 6, maxQuantity: 1, published: true, guestBookable: true };

/** Used until the owner saves a catalogue. The celebration ids match orders placed before. */
export const DEFAULT_CATALOG: CatalogAddon[] = [
  { ...base, id: 'celebration-cake', title: 'Himalayan Celebration Cake', kind: 'celebration', price: 1000, unit: 'per_item', timeSlots: ['18:00', '19:00', '20:00', '21:00'], sortOrder: 0 },
  { ...base, id: 'candlelight-dinner', title: 'Candlelight Balcony Dinner & Decor', kind: 'celebration', price: 2000, unit: 'per_item', timeSlots: ['18:00', '19:00', '20:00', '21:00'], sortOrder: 1 },
  { ...base, id: 'flower-bed-decoration', title: 'Romantic Bed Flower Decoration', kind: 'celebration', price: 1000, unit: 'per_item', timeSlots: ['18:00', '19:00', '20:00', '21:00'], sortOrder: 2 },
  {
    ...base,
    id: 'room-heater',
    title: 'Room heater',
    kind: 'room_extra',
    price: 400,
    unit: 'per_night',
    description: 'An electric room heater for the chosen nights, set up in your room by evening.',
    timeSlots: [],
    leadHours: 0,
    sortOrder: 3,
  },
];

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const slug = (v: string) =>
  v
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
const isSlot = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
/** Cleans a saved catalogue; `null` when nothing valid was saved (use the defaults). */
export function sanitizeCatalog(input: unknown): CatalogAddon[] | null {
  const list = Array.isArray(input) ? input : input && typeof input === 'object' && Array.isArray((input as { items?: unknown }).items) ? (input as { items: unknown[] }).items : null;
  if (!list) return null;
  const seen = new Set<string>();
  const out: CatalogAddon[] = [];
  list.slice(0, 60).forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return;
    const r = raw as Record<string, unknown>;
    const title = str(r.title, 80);
    if (!title) return;
    let id = slug(str(r.id, 60)) || slug(title) || `addon-${i}`;
    while (seen.has(id)) id = `${id}-${i}`;
    seen.add(id);
    const unit = (ADDON_UNITS as readonly string[]).includes(r.unit as string) ? (r.unit as AddonUnit) : 'per_item';
    const price = Math.round(num(r.price, 0, 200000, 0));
    const original = r.originalPrice === null || r.originalPrice === '' || r.originalPrice === undefined ? null : Math.round(num(r.originalPrice, 0, 400000, 0)) || null;
    out.push({
      id,
      title,
      kind: (ADDON_KINDS as readonly string[]).includes(r.kind as string) ? (r.kind as AddonKind) : 'other',
      price,
      unit,
      description: str(r.description, 1000),
      terms: str(r.terms, 1000),
      images: Array.isArray(r.images) ? r.images.filter((u): u is string => typeof u === 'string' && isAllowedImageUrl(u)).slice(0, 6) : [],
      originalPrice: original && original > price ? original : null,
      timeSlots: unit === 'per_night' ? [] : Array.from(new Set(Array.isArray(r.timeSlots) ? r.timeSlots.filter(isSlot) : [])).sort().slice(0, 24),
      leadHours: Math.round(num(r.leadHours, 0, 240, 6)),
      maxQuantity: Math.round(num(r.maxQuantity, 1, 20, 1)),
      published: r.published !== false,
      guestBookable: r.guestBookable !== false,
      sortOrder: Math.round(num(r.sortOrder, 0, 999, i)),
    });
  });
  return out.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
}

/** "night" / "nights" etc. for staff-facing text (bills and orders are in English). */
export function unitWord(unit: AddonUnit, qty: number): string {
  const one = { per_item: '', per_night: 'night', per_person: 'person', per_day: 'day', per_hour: 'hour' }[unit];
  if (!one) return '';
  return qty === 1 ? one : `${one}s`;
}

/** The bill / order line: "Room heater × 3 nights", "Celebration Cake × 2", "Candlelight Dinner". */
export function addonLineTitle(item: Pick<CatalogAddon, 'title' | 'unit'>, qty: number): string {
  const w = unitWord(item.unit, qty);
  if (w) return `${item.title} × ${qty} ${w}`;
  return qty > 1 ? `${item.title} × ${qty}` : item.title;
}

/** Order ids: celebrations keep their old prefix; every other add-on uses its own. */
export const addonOrderPrefix = (kind: AddonKind) => (kind === 'celebration' ? 'ord-cel-' : 'ord-add-');
export const isAddonOrderId = (id: string | undefined) => Boolean(id && (id.startsWith('ord-cel-') || id.startsWith('ord-add-')));
export const isRoomExtraOrderId = (id: string | undefined) => Boolean(id && id.startsWith('ord-add-'));

/** The nights a per-night add-on can still cover: from tonight (or check-in) to the night before check-out. */
export function bookableNights(checkIn: string, checkOut: string, today: string): string[] {
  const out: string[] = [];
  const start = checkIn > today ? checkIn : today;
  const d = new Date(`${start}T00:00:00Z`);
  for (let i = 0; i < 60; i++) {
    const day = d.toISOString().slice(0, 10);
    if (day >= checkOut) break;
    out.push(day);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
