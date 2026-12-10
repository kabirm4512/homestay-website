import crypto from 'crypto';
import { getSql, withTx, Tx } from '../db';
import { HttpError } from '../http';
import { audit } from '../audit';
import { raiseStaffAlert } from '../alerts';
import { decodeDataUrl, storeFile } from '../repos/files';
import { getCrmBooking } from '../repos/bookings';
import { submitGuestCheckin } from '../guest-services';
import {
  DOC_TYPE_DESK_LABEL,
  DOC_TYPES,
  DocSide,
  EMPTY_REGISTRATION,
  isMasked,
  maskRegistration,
  MissingField,
  missingFields,
  RegistrationData,
  RegistrationStatus,
  slotPlan,
  VISA_TYPES,
} from '@/lib/stay/registration';
import type { StayContext } from './context';

/**
 * Online check-in storage. One row per guest slot of a stay (adults first, then children).
 * Documents go through the existing private ID-document storage (owner = the booking), ID
 * numbers are masked in every response except the staff "reveal" (audited), and registering
 * never changes the booking's status: staff still check the guest in at the desk.
 */

export interface RegistrationRow {
  id: string;
  booking_id: string;
  slot: number;
  is_child: boolean;
  status: RegistrationStatus;
  data: Partial<RegistrationData>;
  front_file_id: string | null;
  back_file_id: string | null;
  visa_file_id: string | null;
  created_at: Date;
  updated_at: Date;
  submitted_at: Date | null;
  verified_at: Date | null;
  verified_by: string | null;
}

export interface RegistrationCard {
  slot: number;
  isChild: boolean;
  /** 1-based number among adults or among children. */
  index: number;
  status: RegistrationStatus | 'not_started';
  data: RegistrationData;
  files: { front: boolean; back: boolean; visa: boolean };
  missing: MissingField[];
  submittedAt: string | null;
}

const STATUS_RANK: Record<RegistrationStatus, number> = { verified: 3, submitted: 2, draft: 1 };
const fullData = (d: Partial<RegistrationData> | null | undefined): RegistrationData => ({ ...EMPTY_REGISTRATION, ...(d || {}) });
const filesOf = (r: RegistrationRow | undefined) => ({ front: Boolean(r?.front_file_id), back: Boolean(r?.back_file_id), visa: Boolean(r?.visa_file_id) });

/** Rows for a stay; if a slot has rows under both the website request and its desk booking, the furthest along wins. */
export async function rowsForStay(bookingIds: string[]): Promise<Map<number, RegistrationRow>> {
  const sql = getSql();
  const rows = await sql<RegistrationRow[]>`select * from pms.guest_registrations where booking_id = any(${bookingIds}) order by slot, updated_at desc`;
  const bySlot = new Map<number, RegistrationRow>();
  for (const r of rows) {
    const cur = bySlot.get(r.slot);
    if (!cur || STATUS_RANK[r.status] > STATUS_RANK[cur.status]) bySlot.set(r.slot, r);
  }
  return bySlot;
}

/** The guest's cards: every slot of the booking (and any extra rows), numbers masked. */
export async function guestCards(ctx: Pick<StayContext, 'booking' | 'relatedIds'>): Promise<RegistrationCard[]> {
  const rows = await rowsForStay(ctx.relatedIds);
  const plan = slotPlan(ctx.booking.adultsCount, ctx.booking.childrenCount);
  const cards: RegistrationCard[] = plan.map(({ slot, isChild, index }) => {
    const r = rows.get(slot);
    const data = fullData(r?.data);
    const files = filesOf(r);
    return {
      slot,
      isChild: r ? r.is_child : isChild,
      index,
      status: r ? r.status : 'not_started',
      data: maskRegistration(data),
      files,
      missing: missingFields(data, files, r ? r.is_child : isChild),
      submittedAt: r?.submitted_at ? new Date(r.submitted_at).toISOString() : null,
    };
  });
  return cards;
}

function assertSlot(ctx: Pick<StayContext, 'booking'>, slot: number): { isChild: boolean } {
  const entry = slotPlan(ctx.booking.adultsCount, ctx.booking.childrenCount).find((p) => p.slot === slot);
  if (!entry) throw new HttpError(400, 'Unknown guest.', 'UNKNOWN_GUEST');
  return { isChild: entry.isChild };
}

/**
 * Loads (and locks) a slot's row inside a transaction, creating a draft if there is none and
 * moving a row made under the website request onto the booking the app now shows.
 */
async function lockSlot(tx: Tx, ctx: Pick<StayContext, 'booking' | 'relatedIds'>, slot: number, isChild: boolean): Promise<RegistrationRow> {
  await tx`select pg_advisory_xact_lock(hashtext(${`guest_registrations:${ctx.relatedIds.slice().sort().join(',')}`}))`;
  const rows = await tx<RegistrationRow[]>`
    select * from pms.guest_registrations where booking_id = any(${ctx.relatedIds}) and slot = ${slot}
    order by case status when 'verified' then 3 when 'submitted' then 2 else 1 end desc, updated_at desc
    for update`;
  if (rows[0]) {
    if (rows[0].booking_id !== ctx.booking.id) {
      // Adopt: the website request became a desk booking; keep one row per slot on the desk booking.
      await tx`delete from pms.guest_registrations where booking_id = ${ctx.booking.id} and slot = ${slot} and id <> ${rows[0].id}`;
      const moved = await tx<RegistrationRow[]>`update pms.guest_registrations set booking_id = ${ctx.booking.id} where id = ${rows[0].id} returning *`;
      return moved[0];
    }
    return rows[0];
  }
  const created = await tx<RegistrationRow[]>`
    insert into pms.guest_registrations (id, booking_id, slot, is_child, status, data)
    values (${`reg-${crypto.randomUUID()}`}, ${ctx.booking.id}, ${slot}, ${isChild}, 'draft', ${tx.json(EMPTY_REGISTRATION as never)})
    returning *`;
  return created[0];
}

const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const dateOrEmpty = (v: unknown) => {
  const s = clip(v, 10);
  return s === undefined ? undefined : /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
};

/** Applies a guest's edits: unknown fields are dropped, masked numbers sent back unchanged keep the stored ones. */
export function mergeRegistration(current: RegistrationData, patch: Partial<Record<keyof RegistrationData, unknown>>): RegistrationData {
  const next = { ...current };
  if (typeof patch.foreign === 'boolean') next.foreign = patch.foreign;
  const country = clip(patch.country, 60);
  if (country !== undefined) next.country = country;
  if (typeof patch.docType === 'string') next.docType = (DOC_TYPES as readonly string[]).includes(patch.docType) ? (patch.docType as RegistrationData['docType']) : '';
  for (const k of ['docNumber', 'visaNumber'] as const) {
    const v = clip(patch[k], 30);
    if (v !== undefined && !isMasked(v)) next[k] = v.toUpperCase().replace(/\s+/g, '');
  }
  const text: [keyof RegistrationData, number][] = [
    ['fullName', 80],
    ['phone', 20],
    ['email', 120],
    ['address', 300],
    ['city', 80],
    ['arrivedFrom', 80],
    ['nextDestination', 80],
  ];
  for (const [k, max] of text) {
    const v = clip(patch[k], max);
    if (v !== undefined) (next as unknown as Record<string, unknown>)[k] = v;
  }
  if (typeof patch.visaType === 'string') next.visaType = (VISA_TYPES as readonly string[]).includes(patch.visaType) ? (patch.visaType as RegistrationData['visaType']) : '';
  for (const k of ['visaExpiry', 'arrivalDate'] as const) {
    const v = dateOrEmpty(patch[k]);
    if (v !== undefined) next[k] = v;
  }
  if (next.foreign) {
    next.docType = 'passport';
    if (/^india$/i.test(next.country)) next.country = '';
  } else {
    next.country = 'India';
    next.docNumber = '';
    next.visaNumber = '';
    next.visaType = '';
    next.visaExpiry = '';
    next.arrivalDate = '';
    next.arrivedFrom = '';
    next.nextDestination = '';
  }
  return next;
}

function assertEditable(row: RegistrationRow) {
  if (row.status !== 'draft') throw new HttpError(409, 'This guest is already registered. Please ask the front desk to change anything.', 'ALREADY_SUBMITTED');
}

/** Masked snapshot for the audit log (no ID numbers, no document images). */
const auditView = (r: RegistrationRow) => ({ ...r, data: maskRegistration(fullData(r.data)) });

export async function saveDraft(ctx: Pick<StayContext, 'booking' | 'relatedIds'>, slot: number, patch: Partial<Record<keyof RegistrationData, unknown>>, actor: string, ip?: string) {
  const { isChild } = assertSlot(ctx, slot);
  const after = await withTx(async (tx) => {
    const row = await lockSlot(tx, ctx, slot, isChild);
    assertEditable(row);
    const data = mergeRegistration(fullData(row.data), patch);
    // A switch between Indian and foreign national changes which documents apply.
    const dropVisa = !data.foreign && row.visa_file_id;
    const updated = await tx<RegistrationRow[]>`
      update pms.guest_registrations set data = ${tx.json(data as never)}, updated_at = now()${dropVisa ? tx`, visa_file_id = null` : tx``}
      where id = ${row.id} returning *`;
    return updated[0];
  });
  await audit({ actor, action: 'save_draft', entity: 'guest_registration', entityId: after.id, after: auditView(after), ip });
  return after;
}

export const DOC_SIDE_COLUMN: Record<DocSide, 'front_file_id' | 'back_file_id' | 'visa_file_id'> = { front: 'front_file_id', back: 'back_file_id', visa: 'visa_file_id' };

export async function saveDocument(ctx: Pick<StayContext, 'booking' | 'relatedIds'>, slot: number, side: DocSide, dataUrl: string, actor: string, ip?: string) {
  const { isChild } = assertSlot(ctx, slot);
  const { bytes, contentType } = decodeDataUrl(dataUrl);
  // Stored before the row is locked (uploads can be slow); only linked if the card is still a draft.
  const stored = await storeFile({ bytes, contentType, visibility: 'private', ownerKind: 'booking', ownerId: ctx.booking.id, actor });
  const col = DOC_SIDE_COLUMN[side];
  const after = await withTx(async (tx) => {
    const row = await lockSlot(tx, ctx, slot, isChild);
    assertEditable(row);
    const updated = await tx<RegistrationRow[]>`
      update pms.guest_registrations set ${tx(col)} = ${stored.id}, updated_at = now() where id = ${row.id} returning *`;
    return updated[0];
  });
  await audit({ actor, action: 'upload_document', entity: 'guest_registration', entityId: after.id, after: { slot, side, fileId: stored.id }, ip });
  return after;
}

/**
 * Submits a complete card with the guest's consent. The lead guest (slot 1) of a desk booking
 * is also copied to the booking's guest record through the existing self check-in path, so the
 * desk has the name, address and ID photos; the booking status is left as it is.
 */
export async function submitRegistration(ctx: Pick<StayContext, 'booking' | 'relatedIds' | 'kind'>, slot: number, actor: string, ip?: string) {
  const { isChild } = assertSlot(ctx, slot);
  const after = await withTx(async (tx) => {
    const row = await lockSlot(tx, ctx, slot, isChild);
    assertEditable(row);
    const data = fullData(row.data);
    const missing = missingFields(data, filesOf(row), row.is_child);
    if (missing.length) throw new HttpError(400, 'Some details are still missing.', 'INCOMPLETE');
    const updated = await tx<RegistrationRow[]>`
      update pms.guest_registrations
      set status = 'submitted', submitted_at = now(), updated_at = now(), data = ${tx.json({ ...data, consentAt: new Date().toISOString() } as never)}
      where id = ${row.id} returning *`;
    return updated[0];
  });
  await audit({ actor, action: 'submit', entity: 'guest_registration', entityId: after.id, after: auditView(after), ip });

  const data = fullData(after.data);
  const b = ctx.booking;
  if (slot === 1 && ctx.kind === 'crm') {
    const current = await getCrmBooking(b.id);
    if (current) {
      const url = (id: string | null) => (id ? `/api/files/${id}` : undefined);
      await submitGuestCheckin({
        booking: current,
        guest: {
          fullName: data.fullName,
          email: data.email || undefined,
          address: data.address,
          city: data.city,
          nationality: data.foreign ? data.country : 'Indian',
          idType: data.docType ? DOC_TYPE_DESK_LABEL[data.docType] : undefined,
        },
        documentUrls: { front: url(after.front_file_id), back: url(after.back_file_id) },
        actor,
        ip,
      });
      return after;
    }
  }
  const label = after.is_child ? 'A child' : `Guest ${slot}`;
  await raiseStaffAlert({
    type: 'checkin',
    roomNumber: b.roomNumber || 0,
    guestName: data.fullName || b.guest?.fullName || 'Guest',
    orderDetails: `📋 Online check-in: ${label} registered (${data.fullName}${data.foreign ? `, ${data.country} — Form C details included` : ''})`,
    totalAmount: 0,
  });
  return after;
}

// ------------------------------------------------------------------ staff
export interface StaffRegistrationView {
  id: string;
  slot: number;
  isChild: boolean;
  status: RegistrationStatus;
  data: RegistrationData;
  files: { front: string | null; back: string | null; visa: string | null };
  submittedAt: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
}

export function staffView(r: RegistrationRow): StaffRegistrationView {
  const url = (id: string | null) => (id ? `/api/files/${id}` : null);
  return {
    id: r.id,
    slot: r.slot,
    isChild: r.is_child,
    status: r.status,
    data: maskRegistration(fullData(r.data)),
    files: { front: url(r.front_file_id), back: url(r.back_file_id), visa: url(r.visa_file_id) },
    submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
    verifiedAt: r.verified_at ? new Date(r.verified_at).toISOString() : null,
    verifiedBy: r.verified_by,
  };
}

export async function getRegistration(id: string): Promise<RegistrationRow | null> {
  const sql = getSql();
  const rows = await sql<RegistrationRow[]>`select * from pms.guest_registrations where id = ${id}`;
  return rows[0] || null;
}

export async function setRegistrationStatus(id: string, status: 'verified' | 'draft', staff: { email: string; fullName: string }, ip?: string) {
  const sql = getSql();
  const before = await getRegistration(id);
  if (!before) throw new HttpError(404, 'Registration not found.');
  if (status === 'verified' && before.status !== 'submitted') throw new HttpError(409, 'Only a submitted registration can be verified.');
  if (status === 'draft' && before.status === 'draft') return before;
  const rows = await sql<RegistrationRow[]>`
    update pms.guest_registrations
    set status = ${status}, updated_at = now(),
        verified_at = ${status === 'verified' ? sql`now()` : null}, verified_by = ${status === 'verified' ? staff.fullName || staff.email : null},
        submitted_at = ${status === 'draft' ? null : before.submitted_at}
    where id = ${id} returning *`;
  await audit({ actor: staff.email, action: status === 'verified' ? 'verify' : 'reopen', entity: 'guest_registration', entityId: id, before: auditView(before), after: auditView(rows[0]), ip });
  return rows[0];
}
