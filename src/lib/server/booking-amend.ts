import crypto from 'crypto';
import type { CRMBooking, FolioCharge, GuestFolio, MealPlan } from '@/types/crm';
import { HttpError } from './http';
import type { StaffContext } from './auth/staff-session';
import { getBookingRow, crmFromRow, setActorRole, softDeleteBooking, upsertCrmBooking, voidReleasedHoldLines } from './repos/bookings';
import { findPhysicalRoom, upsertPhysicalRoom } from './repos/physical-rooms';
import { upsertRecord } from './repos/records';
import { getGstConfig } from './repos/settings';
import { auditStrict } from './audit';
import { ensureFolioTx, findFolioByBookingId } from './folio-store';
import { Tx, lockFolio, lockInventory, withTx } from './db';
import { accommodationGstForTotal, apportionTax, recalculateFolioTotals } from '@/lib/folio';
import { GstConfig, roundMoney } from '@/lib/gst';
import { nightsBetween, todayInIST } from '@/lib/tariff-calculator';
import { backdatedStatus, isBackdatedStay } from '@/lib/backdated-rules';

/**
 * Admin booking corrections: amend, delete, and enter a stay after the fact (back-dated).
 *
 * - Admin only (route, these functions, and the database guard on pms.bookings).
 * - A reason is required; the booking, its bill and the audit row (who, when, action, reason,
 *   before/after) are written in ONE transaction, so a change without its audit row cannot happen.
 * - Bookings only: collections are never created, changed or removed here (managers record
 *   collections; admins void them on the bill). Room lines are voided and re-posted when the
 *   price changes, so the balance due always follows the booking.
 * - Nothing is sent to the guest (no voucher, WhatsApp, email or SMS).
 */

export interface BookingAmendment {
  reason: string;
  checkInDate?: string;
  checkOutDate?: string;
  roomId?: string;
  mealPlan?: MealPlan;
  adultsCount?: number;
  childrenCount?: number;
  roomRatePerNight?: number;
  guestName?: string;
  guestPhone?: string;
  specialRequests?: string;
}

export interface BackdatedBookingInput {
  reason: string;
  roomId: string;
  checkInDate: string;
  checkOutDate: string;
  mealPlan: MealPlan;
  adultsCount: number;
  childrenCount: number;
  roomRatePerNight: number;
  extraAdultsCount?: number;
  extraAdultChargePerNight?: number;
  extraChildrenCount?: number;
  extraChildChargePerNight?: number;
  guestName: string;
  guestPhone: string;
  guestEmail?: string;
  idType?: string;
  idNumber?: string;
  specialRequests?: string;
}

export interface CorrectionResult {
  booking: CRMBooking;
  folio: GuestFolio | null;
  /** Closed days (day-close snapshots) whose nights this change touches: the snapshots stay as closed. */
  closedDays: string[];
}

const AMENDABLE = ['hold', 'confirmed', 'checked_in', 'checked_out'];

function assertAdmin(staff: StaffContext, what: string) {
  if (staff.role !== 'admin') throw new HttpError(403, `Only admins can ${what}.`, 'FORBIDDEN');
}

function assertReason(input: { reason?: string }, message = 'Please give a reason for the change.'): string {
  const reason = (input.reason || '').trim();
  if (reason.length < 3) throw new HttpError(400, message);
  return reason.slice(0, 300);
}

/** Days already closed (immutable snapshots) among the nights [from, to). */
async function closedDaysBetween(tx: Tx, from: string, to: string): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    select id from pms.records where collection = 'dayCloses' and id >= ${from} and id < ${to} order by id`;
  return rows.map((r) => r.id);
}

function stayLines(
  folioId: string,
  bookingId: string,
  b: Pick<CRMBooking, 'roomName' | 'totalNights' | 'roomRatePerNight' | 'totalExtraCharges' | 'gstAmount'>,
  tag: string,
  staff: StaffContext,
  gst: GstConfig
): FolioCharge[] {
  const now = new Date().toISOString();
  const stamp = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const nights = b.totalNights;
  const lines: FolioCharge[] = [
    {
      id: `chg-${stamp}-room-${tag}`,
      folioId,
      category: 'room_tariff',
      chargeStatus: 'posted',
      title: `Stay Tariff: ${b.roomName} (${nights} night${nights > 1 ? 's' : ''} @ ₹${b.roomRatePerNight.toLocaleString('en-IN')}/nt) [${tag === 'amend' ? 'Amended' : 'Entered after the stay'}]`,
      amount: roundMoney(b.roomRatePerNight * nights),
      sourceReferenceType: 'booking',
      sourceReferenceId: bookingId,
      postedAt: now,
      postedByName: staff.fullName,
      postedById: staff.id,
    },
  ];
  if ((b.totalExtraCharges || 0) > 0) {
    lines.push({
      id: `chg-${stamp}-extra-${tag}`,
      folioId,
      category: 'room_tariff',
      chargeStatus: 'posted',
      title: `Extra guest charges (${nights} nt) [${tag === 'amend' ? 'Amended' : 'Entered after the stay'}]`,
      amount: b.totalExtraCharges || 0,
      sourceReferenceType: 'booking',
      sourceReferenceId: bookingId,
      postedAt: now,
      postedByName: staff.fullName,
      postedById: staff.id,
    });
  }
  return apportionTax(lines, b.gstAmount || 0, gst);
}

/** A short money summary of a bill for the audit row (the full bill is in its own audit row). */
function billSummary(f: GuestFolio | null) {
  return f ? { folioId: f.id, folioNumber: f.folioNumber, status: f.status, netPayable: f.netPayable, totalPaid: f.totalPaid, balanceDue: f.balanceDue } : null;
}

/**
 * Admin: amend a front-desk booking (dates, room, meal plan, guests, rate, guest name/phone),
 * including a past stay that has checked out. The same room/date rules as a new booking apply
 * (upsertCrmBooking; past nights are also checked against guests who have since left). When the
 * stay's price changes, the old room lines are voided with the reason and new ones posted.
 */
export async function amendBooking(bookingId: string, input: BookingAmendment, staff: StaffContext, ip?: string): Promise<CorrectionResult> {
  assertAdmin(staff, 'amend bookings');
  const reason = assertReason(input);
  const today = todayInIST();
  const row = await getBookingRow(bookingId);
  if (!row || row.kind !== 'crm' || row.deleted_at) throw new HttpError(404, 'Booking not found.');
  const before = crmFromRow(row);
  if (!AMENDABLE.includes(before.bookingStatus)) {
    throw new HttpError(409, `A ${before.bookingStatus.replace('_', ' ')} booking cannot be amended.`, 'NOT_AMENDABLE');
  }

  const checkInDate = input.checkInDate ?? before.checkInDate;
  const checkOutDate = input.checkOutDate ?? before.checkOutDate;
  if (before.bookingStatus === 'checked_in' && checkInDate !== before.checkInDate) {
    throw new HttpError(409, 'The guest is already in-house: the arrival date cannot be changed.', 'IN_HOUSE');
  }
  if (before.bookingStatus === 'checked_in' && checkOutDate < today) {
    throw new HttpError(409, 'Check-out cannot be before today for an in-house guest.', 'IN_HOUSE');
  }
  if (before.bookingStatus === 'checked_out' && checkOutDate > today) {
    throw new HttpError(409, 'This guest has checked out: the check-out date cannot be after today.', 'STAY_OVER');
  }
  if (['hold', 'confirmed'].includes(before.bookingStatus) && checkOutDate <= today && checkOutDate !== before.checkOutDate) {
    throw new HttpError(409, 'A stay that has not been checked in cannot end today or earlier. Check the guest in and out, or cancel / mark a no-show.', 'STAY_OVER');
  }
  const nights = nightsBetween(checkInDate, checkOutDate);
  if (nights === null || nights < 1) throw new HttpError(400, 'Check-out must be after check-in.');

  let room = { roomId: before.roomId, roomNumber: before.roomNumber, roomName: before.roomName };
  if (input.roomId && input.roomId !== before.roomId) {
    const r = await findPhysicalRoom({ id: input.roomId });
    if (!r) throw new HttpError(404, 'Room not found.');
    room = { roomId: r.id, roomNumber: r.roomNumber, roomName: r.name };
  }

  const rate = input.roomRatePerNight ?? before.roomRatePerNight;
  if (!(rate >= 0) || rate > 500000) throw new HttpError(400, 'Enter a valid nightly rate.');
  const adults = input.adultsCount ?? before.adultsCount;
  const children = input.childrenCount ?? before.childrenCount;
  if (!(adults >= 1)) throw new HttpError(400, 'At least one adult is required.');

  const extraAdultPerNight = (before.extraAdultsCount || 0) * (before.extraAdultChargePerNight || 0);
  const extraChildPerNight = (before.extraChildrenCount || 0) * (before.extraChildChargePerNight || 0);
  const totalExtraCharges = roundMoney((extraAdultPerNight + extraChildPerNight) * nights);
  const totalRoomAmount = roundMoney(rate * nights + totalExtraCharges);

  const guest = {
    ...before.guest,
    ...(input.guestName?.trim() ? { fullName: input.guestName.trim() } : {}),
    ...(input.guestPhone?.trim() ? { phone: input.guestPhone.trim() } : {}),
  };

  const priceChanged =
    nights !== before.totalNights || rate !== before.roomRatePerNight || totalRoomAmount !== before.totalRoomAmount || room.roomId !== before.roomId;
  const backdated = isBackdatedStay(before.checkInDate, today) || isBackdatedStay(checkInDate, today);

  const gst = await getGstConfig();
  const now = new Date().toISOString();
  const draft: CRMBooking = {
    ...before,
    ...room,
    guest,
    checkInDate,
    checkOutDate,
    mealPlan: input.mealPlan ?? before.mealPlan,
    adultsCount: adults,
    childrenCount: children,
    roomRatePerNight: rate,
    isManualRate: rate !== before.roomRatePerNight ? true : before.isManualRate,
    totalNights: nights,
    totalExtraCharges,
    totalRoomAmount,
    gstAmount: accommodationGstForTotal(totalRoomAmount, nights, gst),
    specialRequests: input.specialRequests ?? before.specialRequests,
    ...(backdated ? { backdated: true, backdatedAt: now, backdatedByName: staff.fullName, backdatedReason: reason } : {}),
  };

  const actor = `staff:${staff.id}`;
  const why = `Amended by admin: ${reason.slice(0, 200)}`;
  const result = await withTx(async (tx) => {
    const write = await upsertCrmBooking(draft, actor, { role: staff.role, actorName: staff.fullName, backdated: true, tx });
    const after = write.after;
    await lockFolio(tx, bookingId);
    const current = await findFolioByBookingId(bookingId, tx);
    let folio = current;
    const needsUpdate = priceChanged || (current && (current.guestName !== guest.fullName || current.roomNumber !== room.roomNumber));
    if (needsUpdate) {
      const base = await ensureFolioTx(tx, current, after, actor);
      let charges: FolioCharge[] = base.charges;
      if (priceChanged) {
        charges = charges.map((c) =>
          c.category === 'room_tariff' && c.chargeStatus !== 'void' && c.sourceReferenceType === 'booking' && c.sourceReferenceId === bookingId
            ? { ...c, chargeStatus: 'void' as const, voidReason: why.slice(0, 300), voidedAt: now, voidedByName: staff.fullName }
            : c
        );
        charges = [...charges, ...stayLines(base.id, bookingId, after, 'amend', staff, gst)];
      }
      folio = recalculateFolioTotals(
        { ...base, guestName: guest.fullName, roomNumber: room.roomNumber, roomName: room.roomName, status: base.status === 'void' ? 'open' : base.status },
        charges,
        base.payments, // collections are never touched here
        gst
      );
      await upsertRecord('folios', folio, actor, tx);
      await auditStrict({ actor, action: backdated ? 'backdated_amend' : 'amend', entity: 'folios', entityId: folio.id, before: current, after: folio, ip, reason }, tx);
    }
    const from = [before.checkInDate, checkInDate].sort()[0];
    const to = [before.checkOutDate, checkOutDate].sort()[1];
    const closedDays = await closedDaysBetween(tx, from, to);
    await auditStrict(
      {
        actor,
        action: backdated ? 'backdated_amend' : 'amend',
        entity: 'booking',
        entityId: bookingId,
        before: { ...before, bill: billSummary(current) },
        after: { ...after, bill: billSummary(folio), closedDays },
        ip,
        reason,
      },
      tx
    );
    return { write, booking: after, folio, closedDays };
  });
  await voidReleasedHoldLines(result.write, actor, staff.fullName);
  return { booking: result.booking, folio: result.folio, closedDays: result.closedDays };
}

/**
 * Admin: delete a booking entered by mistake (duplicate, test, wrong guest), past or future.
 * The row is kept (cancelled and stamped deleted) so it takes no room and drops out of lists
 * and reports. Refused while the guest is in-house, and while any collection on its bill is
 * not voided: those are a manager's records, so they are voided first (never orphaned or
 * removed here). The bill's lines are voided and the bill becomes void.
 */
export async function deleteBookingByAdmin(
  bookingId: string,
  input: { reason: string },
  staff: StaffContext,
  ip?: string
): Promise<{ deleted: true; booking: CRMBooking; folio: GuestFolio | null; closedDays: string[] }> {
  assertAdmin(staff, 'delete bookings');
  const reason = assertReason(input, 'Please give a reason.');
  const actor = `staff:${staff.id}`;
  const why = `Booking deleted by admin: ${reason.slice(0, 200)}`;
  const gst = await getGstConfig();

  return withTx(async (tx) => {
    await lockInventory(tx);
    await setActorRole(tx, staff.role);
    const row = await getBookingRow(bookingId, tx);
    if (!row || row.kind !== 'crm' || row.deleted_at) throw new HttpError(404, 'Booking not found.');
    const before = crmFromRow(row);
    if (before.bookingStatus === 'checked_in') {
      throw new HttpError(409, 'The guest is in-house: check them out (or amend the booking) instead.', 'IN_HOUSE');
    }
    await lockFolio(tx, bookingId);
    const current = await findFolioByBookingId(bookingId, tx);
    const live = (current?.payments || []).filter((p) => !p.voidedAt);
    if (live.length > 0) {
      const total = roundMoney(live.reduce((s, p) => s + p.amount, 0));
      throw new HttpError(
        409,
        `This booking has ${live.length} collection${live.length > 1 ? 's' : ''} recorded (₹${total.toLocaleString('en-IN')}). Void ${live.length > 1 ? 'them' : 'it'} on the bill first (with a reason), then delete the booking.`,
        'HAS_COLLECTIONS'
      );
    }
    const now = new Date().toISOString();
    let folio: GuestFolio | null = null;
    if (current) {
      const charges = current.charges.map((c) =>
        c.chargeStatus !== 'void' ? { ...c, chargeStatus: 'void' as const, voidReason: why.slice(0, 300), voidedAt: now, voidedByName: staff.fullName } : c
      );
      folio = recalculateFolioTotals({ ...current, status: 'void' }, charges, current.payments, gst);
      await upsertRecord('folios', folio, actor, tx);
    }
    const after = await softDeleteBooking(tx, before, { at: now, byId: staff.id, byName: staff.fullName, reason });
    const backdated = isBackdatedStay(before.checkInDate);
    const closedDays = await closedDaysBetween(tx, before.checkInDate, before.checkOutDate);
    if (current) {
      await auditStrict({ actor, action: backdated ? 'backdated_delete' : 'delete_booking', entity: 'folios', entityId: current.id, before: current, after: folio, ip, reason }, tx);
    }
    await auditStrict(
      {
        actor,
        action: backdated ? 'backdated_delete' : 'delete',
        entity: 'booking',
        entityId: bookingId,
        before: { ...before, bill: billSummary(current) },
        after: { ...after, bill: billSummary(folio), closedDays },
        ip,
        reason,
      },
      tx
    );
    return { deleted: true as const, booking: after, folio, closedDays };
  });
}

/**
 * Admin: enter a stay that started before today (a walk-in or phone guest recorded late).
 * Saved as checked out when the stay is over, or checked in when the guest is still here (then
 * the in-house rules apply: guest ID, and no other guest checked in to the room). The bill gets
 * the room lines only; collections are recorded by a manager as usual.
 */
export async function createBackdatedBooking(input: BackdatedBookingInput, staff: StaffContext, ip?: string): Promise<CorrectionResult> {
  assertAdmin(staff, 'enter past bookings');
  const reason = assertReason(input);
  const today = todayInIST();
  const checkIn = input.checkInDate;
  const checkOut = input.checkOutDate;
  if (!isBackdatedStay(checkIn, today)) {
    throw new HttpError(400, 'This form is for stays that started before today. Use the tape chart for today and later.', 'NOT_BACKDATED');
  }
  const nights = nightsBetween(checkIn, checkOut);
  if (nights === null || nights < 1) throw new HttpError(400, 'Check-out must be after check-in.');
  if (nights > 60) throw new HttpError(400, 'A stay can be at most 60 nights.');
  const room = await findPhysicalRoom({ id: input.roomId });
  if (!room) throw new HttpError(404, 'Room not found.');
  const name = input.guestName.trim();
  const phone = input.guestPhone.trim();
  if (name.length < 2) throw new HttpError(400, 'Enter the guest’s name.');
  if (phone.replace(/\D/g, '').length < 10) throw new HttpError(400, 'Enter the guest’s mobile number.');
  const rate = input.roomRatePerNight;
  if (!(rate >= 0) || rate > 500000) throw new HttpError(400, 'Enter a valid nightly rate.');

  const status = backdatedStatus(checkOut, today);
  const gst = await getGstConfig();
  const extraAdultsCount = Math.max(0, input.extraAdultsCount || 0);
  const extraChildrenCount = Math.max(0, input.extraChildrenCount || 0);
  const extraAdultRate = Math.max(0, input.extraAdultChargePerNight || 0);
  const extraChildRate = Math.max(0, input.extraChildChargePerNight || 0);
  const totalExtraCharges = roundMoney((extraAdultsCount * extraAdultRate + extraChildrenCount * extraChildRate) * nights);
  const totalRoomAmount = roundMoney(rate * nights + totalExtraCharges);
  const now = new Date().toISOString();
  const id = `bk-${crypto.randomUUID()}`;
  const guestId = `guest-${crypto.randomUUID()}`;
  const hasId = Boolean(input.idNumber && input.idNumber.trim());
  // Times are nominal (14:00 in / 11:00 out, IST); the record says it was entered after the stay.
  const checkedInAt = `${checkIn}T08:30:00.000Z`;
  const checkedOutAt = `${checkOut}T05:30:00.000Z`;

  const draft: CRMBooking = {
    id,
    bookingReference: '',
    roomId: room.id,
    roomNumber: room.roomNumber,
    roomName: room.name,
    guestId,
    guest: {
      id: guestId,
      fullName: name.slice(0, 120),
      phone: phone.slice(0, 20),
      email: input.guestEmail?.trim() || undefined,
      idType: input.idType || 'Aadhaar Card',
      idNumber: hasId ? input.idNumber!.trim().slice(0, 40) : undefined,
      nationality: 'Indian',
      documentStatus: hasId ? 'submitted' : 'pending',
      whatsappNumber: phone.replace(/[^0-9]/g, '') || undefined,
      totalLifetimeStays: 1,
    },
    checkInDate: checkIn,
    checkOutDate: checkOut,
    tapeStatus: status === 'checked_in' ? 'checked_in' : 'available',
    bookingStatus: status,
    mealPlan: input.mealPlan,
    adultsCount: input.adultsCount,
    childrenCount: input.childrenCount,
    extraAdultsCount,
    extraChildrenCount,
    extraAdultChargePerNight: extraAdultRate,
    extraChildChargePerNight: extraChildRate,
    totalExtraCharges,
    roomRatePerNight: rate,
    totalNights: nights,
    totalRoomAmount,
    gstAmount: accommodationGstForTotal(totalRoomAmount, nights, gst),
    specialRequests: input.specialRequests?.slice(0, 1000),
    isManualRate: true,
    documentStatus: hasId ? 'submitted' : 'pending',
    advancePaid: 0,
    deskFlow: 'walk_in',
    checkedInAt,
    checkedInByManagerId: staff.id,
    checkedInByManagerName: staff.fullName,
    ...(status === 'checked_out' ? { checkedOutAt, checkedOutByManagerId: staff.id, checkedOutByManagerName: staff.fullName } : {}),
    backdated: true,
    backdatedAt: now,
    backdatedByName: staff.fullName,
    backdatedReason: reason,
  };

  const actor = `staff:${staff.id}`;
  const result = await withTx(async (tx) => {
    const write = await upsertCrmBooking(draft, actor, { role: staff.role, actorName: staff.fullName, backdated: true, tx });
    const after = write.after;
    await lockFolio(tx, id);
    const empty = await ensureFolioTx(tx, await findFolioByBookingId(id, tx), after, actor);
    const folio = recalculateFolioTotals(empty, stayLines(empty.id, id, after, 'backdated', staff, gst), [], gst);
    await upsertRecord('folios', folio, actor, tx);
    const closedDays = await closedDaysBetween(tx, checkIn, checkOut);
    await auditStrict({ actor, action: 'backdated_create', entity: 'folios', entityId: folio.id, before: null, after: folio, ip, reason }, tx);
    await auditStrict(
      { actor, action: 'backdated_create', entity: 'booking', entityId: id, before: null, after: { ...after, bill: billSummary(folio), closedDays }, ip, reason },
      tx
    );
    return { write, booking: after, folio, closedDays };
  });
  await voidReleasedHoldLines(result.write, actor, staff.fullName);

  // A guest still in the room: the room shows as occupied (same as a desk check-in).
  if (status === 'checked_in' && room.currentStatus !== 'checked_in') {
    await upsertPhysicalRoom({ ...room, currentStatus: 'checked_in' });
  }
  return { booking: result.booking, folio: result.folio, closedDays: result.closedDays };
}

