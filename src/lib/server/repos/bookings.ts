import crypto from 'crypto';
import { getSql, SqlOrTx, Tx, withTx, lockInventory } from '../db';
import { HttpError } from '../http';
import { nextCounter } from '../counters';
import type { Booking } from '@/types';
import type { CRMBooking, Guest, RoomBlock, StaffRole } from '@/types/crm';
import { addCalendarDays, nightsBetween, normalizeCategoryId, todayInIST } from '@/lib/tariff-calculator';
import { formatYearCode } from '@/lib/booking-id';
import { normalizePhone, normalizeReference } from '@/lib/phone';
import { listPhysicalRooms } from './physical-rooms';
import { listRoomCategories } from './rooms';
import { persistDataUrl } from './files';
import { clampHoldExpiry, hasGuestId, holdLabel } from '@/lib/tape-rules';
import {
  BACKDATE_REASON_MIN,
  backdatedStampProblem,
  changesPast,
  checkedOutUntil,
  formatIST,
  isBackdatedStamp,
  isFutureStamp,
} from '@/lib/backdated-rules';

/**
 * Bookings: website requests (kind 'web', type Booking) and front-desk bookings
 * (kind 'crm', type CRMBooking) share one table so inventory is counted once.
 */

export const HOLD_HOURS = Number(process.env.BOOKING_HOLD_HOURS || 24);

interface BookingRow {
  id: string;
  kind: 'web' | 'crm';
  reference: string;
  status: string;
  check_in: string | Date;
  check_out: string | Date;
  category_ids: string[];
  physical_room_id: string | null;
  linked_booking_id: string | null;
  guest_phone: string | null;
  hold_expires_at: Date | null;
  data: Booking | CRMBooking;
  created_at: Date;
  /** Set when an admin deleted the booking (the row is kept, with status 'cancelled'). */
  deleted_at?: Date | null;
}

function asDateStr(v: string | Date): string {
  return typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10);
}

function webFromRow(r: BookingRow): Booking {
  const b = r.data as Booking;
  return {
    ...b,
    id: r.id,
    booking_reference: r.reference,
    status: r.status as Booking['status'],
    check_in: asDateStr(r.check_in),
    check_out: asDateStr(r.check_out),
    hold_expires_at: r.hold_expires_at ? new Date(r.hold_expires_at).toISOString() : undefined,
    created_at: b.created_at || new Date(r.created_at).toISOString(),
  };
}

function crmFromRow(r: BookingRow): CRMBooking {
  const b = r.data as CRMBooking;
  return { ...b, id: r.id, bookingReference: r.reference, bookingStatus: r.status as CRMBooking['bookingStatus'] };
}

// ------------------------------------------------------------------ reads
export async function listWebBookings(db?: SqlOrTx): Promise<Booking[]> {
  const sql = db || getSql();
  const rows = await sql<BookingRow[]>`select * from pms.bookings where kind = 'web' and deleted_at is null order by created_at desc`;
  return rows.map(webFromRow);
}

export async function listCrmBookings(db?: SqlOrTx): Promise<CRMBooking[]> {
  const sql = db || getSql();
  const rows = await sql<BookingRow[]>`select * from pms.bookings where kind = 'crm' and deleted_at is null order by check_in desc, created_at desc`;
  return rows.map(crmFromRow);
}

export async function getBookingRow(id: string, db?: SqlOrTx): Promise<BookingRow | null> {
  const sql = db || getSql();
  const rows = await sql<BookingRow[]>`select * from pms.bookings where id = ${id}`;
  return rows[0] || null;
}

export async function getCrmBooking(id: string, db?: SqlOrTx): Promise<CRMBooking | null> {
  const row = await getBookingRow(id, db);
  return row && row.kind === 'crm' ? crmFromRow(row) : null;
}

// ------------------------------------------------------------------ availability
export interface CategoryAvailability {
  inventory: number;
  booked: number;
  available: number;
}

const WEB_ACTIVE = ['confirmed', 'completed'];
const CRM_INACTIVE = ['cancelled', 'checked_out'];

/** A desk hold past its expiry no longer takes its room (holds without an expiry never lapse). */
function crmHoldExpired(r: Pick<BookingRow, 'status' | 'hold_expires_at'>, now: Date): boolean {
  return r.status === 'hold' && Boolean(r.hold_expires_at) && new Date(r.hold_expires_at as Date).getTime() <= now.getTime();
}

function webBlocksInventory(r: BookingRow, now: Date): boolean {
  if (WEB_ACTIVE.includes(r.status)) return true;
  if (r.status === 'pending') return !r.hold_expires_at || new Date(r.hold_expires_at) > now;
  return false;
}

/**
 * Rooms available per category for the stay [checkIn, checkOut), counting website
 * requests (confirmed, or pending within their hold) and front-desk bookings.
 * Uses the busiest night in the range.
 */
export async function getAvailability(checkIn: string, checkOut: string, opts: { excludeBookingId?: string; excludeBlockIds?: string[] } = {}, db?: SqlOrTx): Promise<Record<string, CategoryAvailability>> {
  const sql = db || getSql();
  const nights = nightsBetween(checkIn, checkOut);
  if (nights === null || nights < 1) throw new HttpError(400, 'Check-out must be after check-in.');
  if (nights > 60) throw new HttpError(400, 'Stays longer than 60 nights need a direct enquiry.');

  const [categories, physicalRooms, rows, blockRows] = await Promise.all([
    listRoomCategories({ includeInactive: true }, sql),
    listPhysicalRooms(sql),
    sql<BookingRow[]>`select * from pms.bookings where check_in < ${checkOut} and check_out > ${checkIn}`,
    sql<{ data: RoomBlock }[]>`
      select data from pms.records
      where collection = 'roomBlocks' and data->>'fromDate' < ${checkOut} and data->>'toDate' > ${checkIn}
        and (data->>'expiresAt' is null or (data->>'expiresAt')::timestamptz > now())`,
  ]);

  // Inventory = every physical room. Rooms out of service are subtracted per NIGHT below:
  // dated blocks for their nights, and the "maintenance" room flag only for tonight.
  const inventory: Record<string, number> = {};
  for (const pr of physicalRooms) {
    const cat = normalizeCategoryId(pr.categoryId);
    inventory[cat] = (inventory[cat] || 0) + 1;
  }
  for (const c of categories) {
    if (inventory[c.id] === undefined) inventory[c.id] = c.is_active === false ? 0 : Number(c.total_inventory) || 0;
  }

  const now = new Date();
  // Desk bookings that fulfil (part of) a website request: only those rooms stop being held by
  // the request. A 3-room request with 1 room assigned still holds the other 2.
  const assignedByWeb = new Map<string, string[]>();
  const physicalCategory = new Map(physicalRooms.map((p) => [p.id, normalizeCategoryId(p.categoryId)]));
  for (const r of rows) {
    if (r.kind !== 'crm' || !r.linked_booking_id || CRM_INACTIVE.includes(r.status) || crmHoldExpired(r, new Date())) continue;
    const cat = (r.physical_room_id && physicalCategory.get(r.physical_room_id)) || normalizeCategoryId(r.category_ids[0] || '');
    assignedByWeb.set(r.linked_booking_id, [...(assignedByWeb.get(r.linked_booking_id) || []), cat]);
  }
  const today = todayInIST();

  const occupied: Record<string, number[]> = {};
  const add = (cat: string, from: string, to: string) => {
    occupied[cat] = occupied[cat] || new Array(nights).fill(0);
    for (let i = 0; i < nights; i++) {
      const night = addCalendarDays(checkIn, i);
      if (night >= from && night < to) occupied[cat][i] += 1;
    }
  };

  for (const r of rows) {
    if (r.id === opts.excludeBookingId) continue;
    const from = asDateStr(r.check_in);
    const to = asDateStr(r.check_out);
    if (r.kind === 'web') {
      if (!webBlocksInventory(r, now)) continue;
      const assigned = [...(assignedByWeb.get(r.id) || [])];
      for (const raw of r.category_ids) {
        const cat = normalizeCategoryId(raw);
        const i = assigned.indexOf(cat);
        if (i >= 0) {
          assigned.splice(i, 1); // this room of the request is already a desk booking (counted there)
          continue;
        }
        add(cat, from, to);
      }
    } else {
      if (CRM_INACTIVE.includes(r.status) || crmHoldExpired(r, now)) continue;
      const cat = (r.physical_room_id && physicalCategory.get(r.physical_room_id)) || normalizeCategoryId(r.category_ids[0] || '');
      if (cat) add(cat, from, to);
    }
  }

  for (const b of blockRows.map((x) => x.data).filter((x) => !(opts.excludeBlockIds || []).includes(x.id))) {
    const cat = physicalCategory.get(b.roomId);
    if (cat) add(cat, b.fromDate, b.toDate);
  }
  for (const pr of physicalRooms) {
    // Under maintenance right now: out of service tonight only (use a dated block for longer)
    if (pr.currentStatus === 'maintenance') add(normalizeCategoryId(pr.categoryId), today, addCalendarDays(today, 1));
  }

  const result: Record<string, CategoryAvailability> = {};
  for (const cat of Object.keys(inventory)) {
    const booked = Math.max(0, ...(occupied[cat] || [0]));
    result[cat] = { inventory: inventory[cat], booked, available: Math.max(0, inventory[cat] - booked) };
  }
  return result;
}

// ------------------------------------------------------------------ references
async function nextBookingReference(tx: Tx, checkIn: string): Promise<string> {
  const year = Number(checkIn.slice(0, 4));
  const month = checkIn.slice(5, 7);
  const prefix = `SH-${formatYearCode(year)}${month}`;
  const [{ max }] = await tx<{ max: number | null }[]>`
    select max((substring(reference from ${prefix.length + 1}::int))::int) as max
    from pms.bookings where reference ~ ${'^' + prefix + '[0-9]+$'}`;
  const floor = (max || 0) + 1;
  const counterName = `ref:${prefix}`;
  const rows = await tx<{ value: string }[]>`
    insert into pms.counters as c (name, value) values (${counterName}, ${floor})
    on conflict (name) do update set value = greatest(c.value + 1, ${floor})
    returning value::text as value`;
  return `${prefix}${String(Number(rows[0].value)).padStart(3, '0')}`;
}

// ------------------------------------------------------------------ website bookings
export interface NewWebBooking {
  guest_name: string;
  email?: string;
  phone: string;
  room_name: string;
  check_in: string;
  check_out: string;
  rooms: { roomId: string; adults: number; children: number; childAges?: number[] }[];
  meal_plan: string;
  special_requests?: string;
  addons?: { code: 'airport_transfer' | 'bike_rental'; title: string; amount: number }[];
  totals: {
    roomSubtotal: number;
    gstAmount: number;
    addonsTotal: number;
    extraChargesTotal: number;
    totalPrice: number;
    extraAdults: number;
    extraChildren: number;
  };
  idempotencyKey?: string;
}

export async function createWebBooking(input: NewWebBooking): Promise<{ booking: Booking; created: boolean }> {
  if (input.idempotencyKey) {
    const sql = getSql();
    const existing = await sql<BookingRow[]>`select * from pms.bookings where idempotency_key = ${input.idempotencyKey}`;
    if (existing[0]) return { booking: webFromRow(existing[0]), created: false };
  }

  return withTx(async (tx) => {
    await lockInventory(tx);
    const need: Record<string, number> = {};
    for (const r of input.rooms) {
      const cat = normalizeCategoryId(r.roomId);
      need[cat] = (need[cat] || 0) + 1;
    }
    const avail = await getAvailability(input.check_in, input.check_out, {}, tx);
    for (const [cat, count] of Object.entries(need)) {
      if (!avail[cat] || avail[cat].available < count) {
        throw new HttpError(409, 'Sorry, those rooms are no longer available for your dates. Please choose other dates or rooms.', 'SOLD_OUT');
      }
    }

    const id = `bk-${crypto.randomUUID()}`;
    const reference = await nextBookingReference(tx, input.check_in);
    const holdExpires = new Date(Date.now() + HOLD_HOURS * 3600 * 1000);
    const nights = nightsBetween(input.check_in, input.check_out) || 1;
    const booking: Booking = {
      id,
      booking_reference: reference,
      guest_name: input.guest_name,
      email: input.email || '',
      phone: input.phone,
      room_id: input.rooms.map((r) => normalizeCategoryId(r.roomId)).join(', '),
      room_name: input.room_name,
      check_in: input.check_in,
      check_out: input.check_out,
      nights,
      rooms_count: input.rooms.length,
      adults_count: input.rooms.reduce((s, r) => s + r.adults, 0),
      children_count: input.rooms.reduce((s, r) => s + r.children, 0),
      extra_adults_count: input.totals.extraAdults,
      extra_children_count: input.totals.extraChildren,
      extra_charges_total: input.totals.extraChargesTotal,
      total_price: input.totals.totalPrice,
      room_subtotal: input.totals.roomSubtotal,
      gst_amount: input.totals.gstAmount,
      addons_total: input.totals.addonsTotal,
      addons: input.addons && input.addons.length ? input.addons : undefined,
      meal_plan: input.meal_plan,
      rooms_config: input.rooms.map((r) => ({ room_id: normalizeCategoryId(r.roomId), adults: r.adults, children: r.children, child_ages: r.childAges })),
      status: 'pending',
      payment_status: 'unpaid',
      special_requests: input.special_requests || '',
      created_at: new Date().toISOString(),
    };
    const inserted = await tx<BookingRow[]>`
      insert into pms.bookings (id, kind, reference, status, check_in, check_out, category_ids, guest_phone,
                                hold_expires_at, idempotency_key, data)
      values (${id}, 'web', ${reference}, 'pending', ${input.check_in}, ${input.check_out},
              ${input.rooms.map((r) => normalizeCategoryId(r.roomId))}, ${normalizePhone(input.phone)},
              ${holdExpires}, ${input.idempotencyKey || null}, ${tx.json(booking as never)})
      returning *`;
    return { booking: webFromRow(inserted[0]), created: true };
  });
}

const WEB_TRANSITIONS: Record<string, string[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled', 'pending'],
  cancelled: ['pending', 'confirmed'],
  completed: ['confirmed'],
};

export async function updateWebBookingStatus(
  id: string,
  status: Booking['status'],
  paymentStatus?: Booking['payment_status']
): Promise<{ before: Booking; after: Booking }> {
  return withTx(async (tx) => {
    await lockInventory(tx);
    const row = await getBookingRow(id, tx);
    if (!row || row.kind !== 'web') throw new HttpError(404, 'Booking not found.');
    const before = webFromRow(row);
    if (status !== row.status && !(WEB_TRANSITIONS[row.status] || []).includes(status)) {
      throw new HttpError(409, `A ${row.status} booking cannot be changed to ${status}.`, 'INVALID_TRANSITION');
    }
    // Re-opening a booking must not overbook.
    const reactivating = !webBlocksInventory(row, new Date()) && (status === 'confirmed' || status === 'pending');
    if (reactivating) {
      const avail = await getAvailability(before.check_in, before.check_out, { excludeBookingId: id }, tx);
      const need: Record<string, number> = {};
      for (const c of row.category_ids) need[normalizeCategoryId(c)] = (need[normalizeCategoryId(c)] || 0) + 1;
      for (const [cat, n] of Object.entries(need)) {
        if (!avail[cat] || avail[cat].available < n) {
          throw new HttpError(409, 'The rooms for this booking have since been taken; it cannot be re-opened.', 'SOLD_OUT');
        }
      }
    }
    const after: Booking = { ...before, status, payment_status: paymentStatus || before.payment_status };
    const holdExpires = status === 'pending' ? new Date(Date.now() + HOLD_HOURS * 3600 * 1000) : null;
    await tx`
      update pms.bookings set status = ${status}, data = ${tx.json(after as never)}, updated_at = now(),
        hold_expires_at = ${holdExpires}
      where id = ${id}`;
    return { before, after };
  });
}

// ------------------------------------------------------------------ front-desk bookings
/** Moves inline ID-document images out of the booking record into private storage. */
async function persistGuestDocuments(guest: Guest, bookingId: string, actor: string): Promise<Guest> {
  const opts = { visibility: 'private' as const, ownerKind: 'booking', ownerId: bookingId, actor };
  return {
    ...guest,
    idDocumentUrl: await persistDataUrl(guest.idDocumentUrl, opts),
    idDocumentBackUrl: await persistDataUrl(guest.idDocumentBackUrl, opts),
  };
}

/** Allowed status changes for front-desk bookings (admins may also re-open). */
const CRM_TRANSITIONS: Record<string, string[]> = {
  hold: ['confirmed', 'checked_in', 'cancelled'],
  confirmed: ['hold', 'checked_in', 'cancelled'],
  checked_in: ['checked_out'],
  checked_out: [],
  cancelled: [],
};
const ADMIN_REOPEN: Record<string, string[]> = {
  checked_in: ['confirmed'],
  checked_out: ['checked_in'],
  cancelled: ['confirmed', 'hold'],
};

export interface CrmBookingWriteOptions {
  /** The signed-in staff role; when given, status rules and availability are enforced. */
  role?: StaffRole;
  /** Sets a new expiry on a hold (only the hold actions pass this; device copies cannot move it). */
  holdExpiresAt?: Date;
  /** Staff name stamped on expired holds this booking takes over. */
  actorName?: string;
  /**
   * Admin back-dated entry or amendment (booking-amend.ts only): allows writing a past stay,
   * including a new booking that starts as checked out. Every other path is refused when it
   * would write history.
   */
  backdated?: boolean;
  /** Run inside the caller's transaction (so the bill and the audit row commit with the booking). */
  tx?: Tx;
}

export interface CrmBookingWriteResult {
  before: CRMBooking | null;
  after: CRMBooking;
  /** Set when an admin recorded the check-in or check-out at an earlier time (for the audit row). */
  stampReason?: string;
  /** Expired holds on the same room and nights that this booking released (their room lines are voided). */
  releasedHolds: CRMBooking[];
}

export async function upsertCrmBooking(input: CRMBooking, actor: string, opts: CrmBookingWriteOptions = {}): Promise<CrmBookingWriteResult> {
  if (!input?.id) throw new HttpError(400, 'Booking id is required.');
  const checkIn = (input.checkInDate || '').slice(0, 10);
  const checkOut = (input.checkOutDate || '').slice(0, 10);
  const nights = nightsBetween(checkIn, checkOut);
  if (nights === null || nights < 1) throw new HttpError(400, 'Check-out must be after check-in.');
  const guest = input.guest ? await persistGuestDocuments(input.guest, input.id, actor) : input.guest;
  if (opts.backdated && opts.role !== 'admin') throw new HttpError(403, 'Only an admin can enter or change a past stay.', 'BACKDATED_ADMIN_ONLY');

  const write = async (tx: Tx) => {
    await lockInventory(tx);
    // Tells the database guard who is writing (see the back-dated bookings migration).
    if (opts.role) await setActorRole(tx, opts.role);
    const existingRow = await getBookingRow(input.id, tx);
    if (existingRow && existingRow.kind !== 'crm') throw new HttpError(409, 'Booking id conflict.');
    if (existingRow?.deleted_at) throw new HttpError(409, 'This booking was deleted by an admin and cannot be changed.', 'BOOKING_DELETED');
    const before = existingRow ? crmFromRow(existingRow) : null;
    const status = input.bookingStatus || 'confirmed';
    const now = new Date();
    const today = todayInIST(now);

    // Past stays: admins only, and only through the back-dated form (reason, audit, no guest messages).
    if (changesPast(before, { checkInDate: checkIn, checkOutDate: checkOut, roomId: input.roomId }, today) && !opts.backdated) {
      if (opts.role && opts.role !== 'admin') {
        throw new HttpError(403, 'Only an admin can enter a booking that starts before today, or change the dates or room of a past stay.', 'BACKDATED_ADMIN_ONLY');
      }
      if (opts.role === 'admin') {
        throw new HttpError(
          409,
          before ? 'To change the dates or room of a past stay, use Edit on the Bookings list (a reason is required).' : 'To enter a stay that started before today, use “Add past booking” on the Bookings list (a reason is required).',
          'USE_BACKDATED_FORM'
        );
      }
    }
    // A completed past stay entered (or corrected) by an admin: it held its room on those nights.
    const historical = Boolean(opts.backdated) && status === 'checked_out';

    // Check-in / check-out times: server time, unless an admin back-dates one with a reason.
    const stamps = opts.backdated ? { fields: {} } : resolveStamps(before, input, status, { checkIn, checkOut }, opts.role, now);

    // Hold expiry. A new hold gets the requested expiry (clamped) or the default; an existing
    // hold keeps its stored expiry unless a hold action moves it. Any other status has none.
    let holdExpires: Date | null = null;
    if (status === 'hold') {
      if (opts.holdExpiresAt) holdExpires = clampHoldExpiry(opts.holdExpiresAt, now);
      else if (existingRow?.status === 'hold') holdExpires = existingRow.hold_expires_at ? new Date(existingRow.hold_expires_at) : null;
      else if (input.holdExpiresAt) holdExpires = clampHoldExpiry(new Date(input.holdExpiresAt), now);
      else holdExpires = new Date(now.getTime() + HOLD_HOURS * 3600 * 1000);
    }
    const beforeExpired = Boolean(existingRow && existingRow.kind === 'crm' && crmHoldExpired(existingRow, now));
    // An expired hold that is still expired after this save takes no room: nothing to check.
    const staysLapsed = status === 'hold' && holdExpires !== null && holdExpires.getTime() <= now.getTime();
    // An expired hold coming back (confirmed, checked in or extended) must find its room free again.
    const reactivating = beforeExpired && !staysLapsed && !CRM_INACTIVE.includes(status);
    const takesRoom = Boolean(input.roomId) && (!CRM_INACTIVE.includes(status) || historical) && !staysLapsed;
    const releasedHolds: CRMBooking[] = [];

    if (opts.role) {
      // Status rules: no checking out a future stay, no re-opening without an admin, etc.
      if (before && before.bookingStatus !== status) {
        const allowed = [...(CRM_TRANSITIONS[before.bookingStatus] || []), ...(opts.role === 'admin' ? ADMIN_REOPEN[before.bookingStatus] || [] : [])];
        if (!allowed.includes(status)) {
          throw new HttpError(409, `A ${before.bookingStatus.replace('_', ' ')} booking cannot be changed to ${status.replace('_', ' ')}.`, 'INVALID_TRANSITION');
        }
      }
      if (!before && (status === 'cancelled' || (status === 'checked_out' && !(historical && checkOut <= today)))) {
        throw new HttpError(400, 'A new booking cannot start as checked out or cancelled.');
      }
      if (status === 'checked_in' && (!before || before.bookingStatus !== 'checked_in')) {
        if (checkIn > todayInIST()) {
          throw new HttpError(409, `This stay starts on ${checkIn}. Guests can be checked in from their arrival day.`, 'TOO_EARLY');
        }
        if (!hasGuestId(guest)) {
          throw new HttpError(400, 'Add the guest’s ID number or a photo of their ID before checking in.', 'ID_REQUIRED');
        }
        if (input.roomId) {
          const inHouse = await tx<BookingRow[]>`
            select * from pms.bookings
            where kind = 'crm' and physical_room_id = ${input.roomId} and id <> ${input.id} and status = 'checked_in'
            limit 1`;
          if (inHouse[0]) {
            const other = crmFromRow(inHouse[0]);
            throw new HttpError(
              409,
              `Room ${input.roomNumber || ''} still has ${other.guest?.fullName || 'a guest'} in-house (due out ${other.checkOutDate}). Check them out first.`,
              'ROOM_OCCUPIED'
            );
          }
        }
      }
      // Category availability (website requests hold a room type, not a room number)
      const datesOrRoomChanged = !before || before.checkInDate !== checkIn || before.checkOutDate !== checkOut || before.roomId !== input.roomId || CRM_INACTIVE.includes(before.bookingStatus) || reactivating;
      // Room-type count from tonight on: past nights are checked room by room below (website
      // requests for nights already gone hold nothing). A completed stay holds no future nights.
      const countFrom = checkIn < today ? today : checkIn;
      if (takesRoom && datesOrRoomChanged && !historical && countFrom < checkOut) {
        const room = await tx<{ category_id: string }[]>`select category_id from pms.physical_rooms where id = ${input.roomId}`;
        const cat = room[0] ? normalizeCategoryId(room[0].category_id) : null;
        if (cat) {
          const avail = await getAvailability(countFrom, checkOut, { excludeBookingId: input.id, excludeBlockIds: input.fromHoldBlockId ? [input.fromHoldBlockId] : [] }, tx);
          // The website request this booking fulfils is released by this booking itself
          let held = avail[cat]?.available ?? 0;
          if (input.sourceBookingId) {
            const src = await getBookingRow(input.sourceBookingId, tx);
            if (src && src.kind === 'web' && webBlocksInventory(src, new Date()) && src.category_ids.map(normalizeCategoryId).includes(cat)) held += 1;
          }
          if (held < 1) {
            throw new HttpError(
              409,
              'No room of this type is free for these dates: they are held by other bookings or website requests. Assign the waiting website request instead, or choose other dates.',
              'SOLD_OUT'
            );
          }
        }
      }
    }

    // A physical room can only hold one active booking per night, and none on blocked nights.
    if (takesRoom) {
      const roomChanged = !before || before.checkInDate !== checkIn || before.checkOutDate !== checkOut || before.roomId !== input.roomId || CRM_INACTIVE.includes(before.bookingStatus) || reactivating;
      if (roomChanged) {
        const blocked = await tx<{ data: RoomBlock }[]>`
          select data from pms.records
          where collection = 'roomBlocks' and data->>'roomId' = ${input.roomId as string}
            and data->>'fromDate' < ${checkOut} and data->>'toDate' > ${checkIn}
            and (data->>'expiresAt' is null or (data->>'expiresAt')::timestamptz > ${now})`;
        // A pre-booking made FROM a hold takes that hold's place (the hold is removed below).
        // A booking made FROM a hold takes that hold's place (the hold is used up here).
        const fromHold = !before && input.fromHoldBlockId ? blocked.find((x) => x.data.id === input.fromHoldBlockId) : undefined;
        const k = blocked.find((x) => x !== fromHold)?.data;
        if (k) {
          throw new HttpError(
            409,
            `Room ${input.roomNumber || ''} is on hold ${k.fromDate} → ${k.toDate} (${holdLabel(k)}). Choose another room or release the hold first.`,
            'ROOM_BLOCKED'
          );
        }
        if (fromHold) {
          await tx`delete from pms.records where collection = 'roomBlocks' and id = ${fromHold.data.id}`;
        }
        // Expired holds on this room and these nights are cleared away.
        await tx`
          delete from pms.records
          where collection = 'roomBlocks' and data->>'roomId' = ${input.roomId as string}
            and data->>'fromDate' < ${checkOut} and data->>'toDate' > ${checkIn}
            and data->>'expiresAt' is not null and (data->>'expiresAt')::timestamptz <= ${now}`;
      }

      // Expired holds on this room and these nights give way: they are released (cancelled).
      const lapsed = await tx<BookingRow[]>`
        select * from pms.bookings
        where kind = 'crm' and physical_room_id = ${input.roomId as string} and id <> ${input.id}
          and status = 'hold' and hold_expires_at is not null and hold_expires_at <= ${now}
          and check_in < ${checkOut} and check_out > ${checkIn}`;
      for (const row of lapsed) {
        const old = crmFromRow(row);
        const released: CRMBooking = {
          ...old,
          bookingStatus: 'cancelled',
          tapeStatus: 'available',
          cancelledAt: now.toISOString(),
          cancelledByName: opts.actorName || 'System',
          cancelReason: `Hold expired ${new Date(row.hold_expires_at as Date).toISOString()}; room given to another booking.`,
        };
        await tx`update pms.bookings set status = 'cancelled', hold_expires_at = null, data = ${tx.json(released as never)}, updated_at = now() where id = ${old.id}`;
        releasedHolds.push(released);
      }

      const clash = await tx<BookingRow[]>`
        select * from pms.bookings
        where kind = 'crm' and physical_room_id = ${input.roomId as string} and id <> ${input.id}
          and status not in ('cancelled', 'checked_out')
          and not (status = 'hold' and hold_expires_at is not null and hold_expires_at <= ${now})
          and check_in < ${checkOut} and check_out > ${checkIn}
        limit 1`;
      if (clash[0]) {
        const other = crmFromRow(clash[0]);
        throw new HttpError(
          409,
          `Room ${input.roomNumber || ''} is already booked for ${other.guest?.fullName || 'another guest'} (${other.checkInDate} → ${other.checkOutDate}).`,
          'ROOM_CONFLICT'
        );
      }

      // Back-dated: guests who have since checked out held the room on the nights they stayed.
      if (opts.backdated && checkIn < today) {
        const past = await tx<BookingRow[]>`
          select * from pms.bookings
          where kind = 'crm' and physical_room_id = ${input.roomId as string} and id <> ${input.id}
            and status = 'checked_out' and deleted_at is null
            and check_in < ${checkOut} and check_out > ${checkIn}`;
        const stayed = past.map(crmFromRow).find((o) => o.checkInDate < checkOut && checkedOutUntil(o) > checkIn);
        if (stayed) {
          throw new HttpError(
            409,
            `Room ${input.roomNumber || ''} was occupied by ${stayed.guest?.fullName || 'another guest'} (${stayed.checkInDate} → ${checkedOutUntil(stayed)}). Choose another room or correct that stay first.`,
            'ROOM_CONFLICT'
          );
        }
      }
    }

    let reference = (input.bookingReference || '').trim();
    if (!before) {
      const taken = reference
        ? await tx`select 1 from pms.bookings where upper(reference) = ${reference.toUpperCase()}`
        : [];
      if (!reference || taken.length > 0) reference = await nextBookingReference(tx, checkIn);
    } else {
      reference = before.bookingReference; // references never change
    }

    const physical = input.roomId ? await tx<{ category_id: string }[]>`select category_id from pms.physical_rooms where id = ${input.roomId}` : [];
    const categoryId = physical[0]?.category_id || normalizeCategoryId(input.roomId || '');
    const after: CRMBooking = { ...input, ...stamps.fields, guest, bookingReference: reference, bookingStatus: status, checkInDate: checkIn, checkOutDate: checkOut };
    for (const key of Object.keys(stamps.fields) as (keyof CRMBooking)[]) {
      if (after[key] === undefined) delete after[key];
    }
    if (holdExpires) after.holdExpiresAt = holdExpires.toISOString();
    else delete after.holdExpiresAt;

    try {
      await tx`
        insert into pms.bookings (id, kind, reference, status, check_in, check_out, category_ids, physical_room_id,
                                  linked_booking_id, guest_phone, hold_expires_at, data)
        values (${input.id}, 'crm', ${reference}, ${status}, ${checkIn}, ${checkOut}, ${categoryId ? [categoryId] : []},
                ${input.roomId || null}, ${input.sourceBookingId || null}, ${normalizePhone(guest?.phone)}, ${holdExpires}, ${tx.json(after as never)})
        on conflict (id) do update set status = excluded.status, check_in = excluded.check_in, check_out = excluded.check_out,
          category_ids = excluded.category_ids, physical_room_id = excluded.physical_room_id,
          linked_booking_id = excluded.linked_booking_id, guest_phone = excluded.guest_phone,
          hold_expires_at = excluded.hold_expires_at, data = excluded.data, updated_at = now()`;
    } catch (err) {
      throw guardError(err);
    }
    return { before, after, releasedHolds, ...(stamps.reason ? { stampReason: stamps.reason } : {}) };
  };

  // In the caller's transaction, the caller voids released holds' lines after it commits.
  if (opts.tx) return write(opts.tx);
  const result = await withTx(write);
  await voidReleasedHoldLines(result, actor, opts.actorName);
  return result;
}

/** Released holds: void their room lines (any advance stays as a credit), outside the inventory lock. */
type StampField = 'checkedInAt' | 'checkedOutAt' | 'checkInBackdateReason' | 'checkOutBackdateReason';
const STAMPS = [
  { kind: 'check_in', status: 'checked_in', at: 'checkedInAt', why: 'checkInBackdateReason', label: 'Check-in' },
  { kind: 'check_out', status: 'checked_out', at: 'checkedOutAt', why: 'checkOutBackdateReason', label: 'Check-out' },
] as const;

/**
 * The check-in and check-out times a save may write. A device never sets them freely:
 * - when the booking enters checked in / checked out, the time is the server's "now";
 * - an admin may give an earlier time with a reason (the desk forgot to press the button),
 *   checked against the stay's dates (backdatedStampProblem);
 * - otherwise the stored times are kept (an old device copy cannot move them).
 * Saves with no staff role (imports, scripts) and the admin back-dated form keep their own.
 */
function resolveStamps(
  before: CRMBooking | null,
  input: CRMBooking,
  status: string,
  dates: { checkIn: string; checkOut: string },
  role: StaffRole | undefined,
  now: Date
): { fields: Partial<Pick<CRMBooking, StampField>>; reason?: string } {
  if (!role) return { fields: {} };
  const fields: Partial<Pick<CRMBooking, StampField>> = {};
  const reasons: string[] = [];
  for (const s of STAMPS) {
    const entering = status === s.status && before?.bookingStatus !== s.status;
    if (!entering) {
      // Kept as stored. A new booking that is not checking in/out has none yet.
      fields[s.at] = before ? before[s.at] : undefined;
      fields[s.why] = before ? before[s.why] : undefined;
      continue;
    }
    if (s.kind === 'check_in' && before?.bookingStatus === 'checked_out') {
      // Admin re-opening a finished stay: the guest's original check-in time stands.
      fields.checkedInAt = before.checkedInAt;
      fields.checkInBackdateReason = before.checkInBackdateReason;
      continue;
    }
    const claimed = input[s.at];
    const reason = (input[s.why] || '').trim();
    if (role === 'admin' && reason && isFutureStamp(claimed, now)) {
      throw new HttpError(400, `The ${s.label.toLowerCase()} time cannot be in the future.`, 'BACKDATED_TIME');
    }
    if (role === 'admin' && reason && isBackdatedStamp(claimed, now)) {
      if (reason.length < BACKDATE_REASON_MIN) {
        throw new HttpError(400, `Write the reason for the earlier ${s.label.toLowerCase()} time.`, 'REASON_REQUIRED');
      }
      const checkedInAt = s.kind === 'check_out' ? fields.checkedInAt ?? before?.checkedInAt : undefined;
      const problem = backdatedStampProblem(s.kind, claimed, { checkInDate: dates.checkIn, checkOutDate: dates.checkOut, checkedInAt }, now);
      if (problem) throw new HttpError(400, problem, 'BACKDATED_TIME');
      fields[s.at] = new Date(claimed as string).toISOString();
      fields[s.why] = reason.slice(0, 300);
      reasons.push(`${s.label} recorded at ${formatIST(fields[s.at] as string)} (entered ${formatIST(now)}): ${reason.slice(0, 300)}`);
    } else {
      // Managers (and admins giving no earlier time) check in/out at the server's time.
      fields[s.at] = now.toISOString();
      fields[s.why] = undefined;
    }
  }
  return { fields, ...(reasons.length ? { reason: reasons.join(' · ') } : {}) };
}

export async function voidReleasedHoldLines(result: CrmBookingWriteResult, actor: string, actorName?: string): Promise<void> {
  if (result.releasedHolds.length === 0) return;
  const { voidRoomLinesForCancelled } = await import('../booking-actions');
  for (const h of result.releasedHolds) {
    await voidRoomLinesForCancelled(h.id, h.cancelReason || 'Hold expired', actor, actorName || 'System').catch(() => undefined);
  }
}

/** The database guard's refusal (back-dated bookings migration) as a 403 the desk can show. */
function guardError(err: unknown): unknown {
  const e = err as { code?: string; hint?: string; message?: string };
  if (e?.code === '42501' && (e.hint === 'BACKDATED_ADMIN_ONLY' || e.hint === 'BOOKING_DELETED')) {
    return new HttpError(e.hint === 'BOOKING_DELETED' ? 409 : 403, e.message || 'Not allowed.', e.hint);
  }
  return err;
}

/** Marks the transaction's writer for the database guard (back-dated bookings migration). */
export async function setActorRole(tx: Tx, role: StaffRole): Promise<void> {
  await tx`select set_config('pms.actor_role', ${role}, true)`;
}

/**
 * Admin delete: the row is kept, cancelled and stamped deleted, so it takes no room, drops out
 * of lists and reports, and guests can no longer sign in with it. The bill is voided by the caller.
 */
export async function softDeleteBooking(
  tx: Tx,
  booking: CRMBooking,
  info: { at: string; byId: string; byName: string; reason: string }
): Promise<CRMBooking> {
  const after: CRMBooking = {
    ...booking,
    bookingStatus: 'cancelled',
    tapeStatus: 'available',
    cancelledAt: info.at,
    cancelledByName: info.byName,
    cancelReason: `Deleted: ${info.reason}`.slice(0, 300),
    deletedAt: info.at,
    deletedById: info.byId,
    deletedByName: info.byName,
    deleteReason: info.reason.slice(0, 300),
  };
  delete after.holdExpiresAt;
  try {
    await tx`
      update pms.bookings set status = 'cancelled', hold_expires_at = null, deleted_at = ${info.at},
        data = ${tx.json(after as never)}, updated_at = now()
      where id = ${booking.id} and kind = 'crm' and deleted_at is null`;
  } catch (err) {
    throw guardError(err);
  }
  return after;
}

// ------------------------------------------------------------------ guest access
/**
 * Finds a booking for a guest sign-in. BOTH the booking reference and the phone
 * number on the booking must match exactly (no partial or name matching).
 */
export async function findBookingForGuest(reference: string, phone: string): Promise<BookingRow | null> {
  const ref = normalizeReference(reference);
  const ph = normalizePhone(phone);
  if (ref.length < 4 || ph.length < 10) return null;
  const sql = getSql();
  const rows = await sql<BookingRow[]>`
    select * from pms.bookings
    where regexp_replace(upper(reference), '[^A-Z0-9]', '', 'g') = ${ref}
      and guest_phone = ${ph}
      and status <> 'cancelled'
    order by kind = 'crm' desc, created_at desc
    limit 1`;
  return rows[0] || null;
}

/** The active front-desk booking for a physical room today (for the in-room QR page). */
export async function findActiveBookingForRoom(roomId: string): Promise<CRMBooking | null> {
  const sql = getSql();
  const today = todayInIST();
  const rows = await sql<BookingRow[]>`
    select * from pms.bookings
    where kind = 'crm' and physical_room_id = ${roomId}
      and (
        -- A checked-in guest is in the room until the desk checks them out, even past their
        -- check-out date (late departure, or the date was not updated).
        status = 'checked_in'
        or (status = 'confirmed' and check_in = ${today})
        or (status = 'hold' and check_in = ${today} and (hold_expires_at is null or hold_expires_at > now()))
      )
    order by (status = 'checked_in') desc, check_in desc
    limit 1`;
  return rows[0] ? crmFromRow(rows[0]) : null;
}

/** Converts any booking row to the front-desk shape used by the guest portal. */
export function rowToGuestBooking(row: BookingRow): CRMBooking {
  if (row.kind === 'crm') return crmFromRow(row);
  const b = webFromRow(row);
  return {
    id: b.id,
    bookingReference: b.booking_reference,
    roomId: b.room_id || '',
    roomNumber: 0,
    roomName: b.room_name,
    guestId: `gst-${b.id}`,
    guest: {
      id: `gst-${b.id}`,
      fullName: b.guest_name,
      phone: b.phone,
      email: b.email,
      documentStatus: 'pending',
      totalLifetimeStays: 1,
    },
    checkInDate: b.check_in,
    checkOutDate: b.check_out,
    tapeStatus: b.status === 'confirmed' ? 'confirmed' : 'hold',
    bookingStatus: b.status === 'confirmed' ? 'confirmed' : 'hold',
    mealPlan: (b.meal_plan as CRMBooking['mealPlan']) || 'CP',
    adultsCount: b.adults_count || 2,
    childrenCount: b.children_count || 0,
    roomRatePerNight: b.nights > 0 ? Math.round((b.room_subtotal ?? b.total_price) / b.nights) : b.total_price,
    totalNights: b.nights,
    totalRoomAmount: b.room_subtotal ?? b.total_price,
    specialRequests: b.special_requests,
    documentStatus: 'pending',
    advancePaid: 0,
  };
}

export type { BookingRow };
export { crmFromRow, webFromRow };
