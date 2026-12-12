import crypto from 'crypto';
import type {
  CRMBooking,
  FoodOrder,
  FoodOrderItem,
  FolioCharge,
  GuestFolio,
  ManagerActivityLog,
  MenuItem,
  RentalVehicle,
  TransferRoute,
  TransportRequest,
  Guest,
} from '@/types/crm';
import { HttpError } from './http';
import { getSql } from './db';
import { nextCounter } from './counters';
import { audit } from './audit';
import { raiseStaffAlert } from './alerts';
import { listRecords, upsertRecord, getRecord } from './repos/records';
import { upsertCrmBooking, getCrmBooking } from './repos/bookings';
import { getGstConfig, getTariffData } from './repos/settings';
import { ensureFolioTx, findFolioByBookingId, postChargeLocked, withFolioLock } from './folio-store';
import { rentalRate, transferRate, VehicleTier } from '@/lib/transport-pricing';
import { roundMoney } from '@/lib/gst';
import { nightsBetween, todayInIST } from '@/lib/tariff-calculator';
import { canAddDeskCharges, deskChargeProblem } from '@/lib/desk-charges';
import { addonLineTitle, addonOrderPrefix } from '@/lib/addon-catalog';
import { findAddon } from './catalog';
import type { StaffContext } from './auth/staff-session';

/**
 * Guest-initiated actions (in-room QR concierge and guest portal). Every price is
 * looked up on the server; nothing the browser sends about money is trusted.
 *
 * A manager can place the same items for a guest from the CRM (`staff` is passed). Then
 * the line goes on the bill as posted (the manager is the approver), is signed with their
 * name, and an activity-log entry is written under their account. It is a charge only:
 * nothing here records a collection.
 */

/** The manager or admin adding an item for the guest from the desk. */
export type DeskStaff = Pick<StaffContext, 'id' | 'fullName' | 'role'>;

async function findFolioForBooking(booking: CRMBooking): Promise<GuestFolio | null> {
  return findFolioByBookingId(booking.id);
}

/** Posts a charge to the booking's bill under the bill's lock (created if missing). */
async function postCharge(booking: CRMBooking, charge: Omit<FolioCharge, 'id' | 'folioId' | 'postedAt'>, actor: string): Promise<GuestFolio> {
  return postChargeLocked(booking, charge, actor);
}

/** The bill id for a new order/request (the bill is created under the lock if needed). */
async function folioIdFor(booking: CRMBooking, actor: string): Promise<string> {
  return withFolioLock(booking.id, async (tx, current) => (await ensureFolioTx(tx, current, booking, actor)).id);
}

function requireInHouse(booking: CRMBooking, allowConfirmed = false) {
  const ok = booking.bookingStatus === 'checked_in' || (allowConfirmed && booking.bookingStatus === 'confirmed');
  if (!ok) {
    throw new HttpError(403, allowConfirmed ? 'This booking is not active.' : 'In-room services open once you are checked in.', 'NOT_CHECKED_IN');
  }
}

/** Guests: the in-room rules above. Desk: managers/admins only, for in-house or upcoming stays. */
function requireCanOrder(booking: CRMBooking, staff: DeskStaff | undefined, allowConfirmed = false) {
  if (!staff) return requireInHouse(booking, allowConfirmed);
  if (!canAddDeskCharges(staff.role)) throw new HttpError(403, 'Only a manager can add items to a guest bill.', 'FORBIDDEN');
  const problem = deskChargeProblem(booking, todayInIST());
  if (problem) throw new HttpError(409, problem, 'BOOKING_NOT_OPEN');
}

/** How the bill line is stamped: guest items wait for approval; desk items post, signed by the manager. */
function lineStamp(staff: DeskStaff | undefined): Pick<FolioCharge, 'chargeStatus' | 'postedById' | 'postedByName'> {
  return staff ? { chargeStatus: 'posted', postedById: staff.id, postedByName: staff.fullName } : { chargeStatus: 'pending' };
}

function addedBy(staff: DeskStaff | undefined): string {
  return staff ? ` (added by ${staff.fullName})` : '';
}

/** Activity-log entry for an item a manager added (none for the guest's own orders). */
async function logDeskCharge(
  staff: DeskStaff | undefined,
  booking: CRMBooking,
  amount: number,
  notes: string,
  actor: string
): Promise<ManagerActivityLog | undefined> {
  if (!staff) return undefined;
  const entry: ManagerActivityLog = {
    id: `log-${crypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
    managerId: staff.id,
    managerName: staff.fullName,
    action: 'charge_added',
    bookingId: booking.id,
    bookingReference: booking.bookingReference,
    roomNumber: booking.roomNumber,
    guestName: booking.guest?.fullName || 'Guest',
    amount,
    notes: notes.slice(0, 500),
  };
  await upsertRecord('activityLogs', entry, actor);
  return entry;
}

// ------------------------------------------------------------------ food orders
export async function placeFoodOrder(input: {
  booking: CRMBooking;
  items: { menuItemId: string; quantity: number; itemNotes?: string }[];
  specialInstructions?: string;
  actor: string;
  ip?: string;
  staff?: DeskStaff;
  /**
   * Desk only: a food bill written at checkout for food the guest has already had (dine-in
   * menu prices). It goes on the bill as served: the kitchen is not asked to cook it.
   */
  manualBill?: boolean;
}): Promise<{ order: FoodOrder; folio: GuestFolio; activity?: ManagerActivityLog }> {
  const { staff } = input;
  if (input.manualBill && !staff) throw new HttpError(403, 'Only a manager or admin can add a food bill.', 'FORBIDDEN');
  const manualBill = Boolean(input.manualBill && staff);
  requireCanOrder(input.booking, staff);
  if (manualBill && input.booking.bookingStatus !== 'checked_in') {
    throw new HttpError(409, 'A food bill can be added at checkout only while the guest is checked in.', 'BOOKING_NOT_OPEN');
  }
  const menu = await listRecords<MenuItem>('menuItems');
  const byId = new Map(menu.map((m) => [m.id, m]));
  const items: FoodOrderItem[] = [];
  for (const it of input.items) {
    const m = byId.get(it.menuItemId);
    if (!m) throw new HttpError(400, 'One of the dishes is no longer on the menu. Please refresh.');
    // A food bill records what was already served, so a dish marked unavailable today still counts.
    if (!m.isAvailable && !manualBill) throw new HttpError(409, `${m.name} is not available right now.`, 'UNAVAILABLE');
    const quantity = Math.max(1, Math.min(20, Math.floor(it.quantity)));
    items.push({
      id: `oi-${crypto.randomUUID()}`,
      menuItemId: m.id,
      itemName: m.name,
      unitPrice: m.price,
      quantity,
      lineTotal: m.price * quantity,
      itemNotes: it.itemNotes?.slice(0, 300),
    });
  }
  if (items.length === 0) throw new HttpError(400, 'Your order is empty.');
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const folioId = await folioIdFor(input.booking, input.actor);
  const n = await nextCounter(getSql(), 'order', 1001);
  const now = new Date().toISOString();
  const order: FoodOrder = {
    id: `ord-${crypto.randomUUID()}`,
    orderNumber: `ORD-${n}`,
    roomId: input.booking.roomId,
    roomNumber: input.booking.roomNumber,
    roomName: input.booking.roomName,
    bookingId: input.booking.id,
    folioId,
    guestName: input.booking.guest?.fullName || 'Guest',
    // A manager placing it is the approval: it goes straight to the kitchen. A food bill
    // written at checkout is for food already served, so it is recorded as delivered.
    status: manualBill ? 'delivered' : staff ? 'accepted_kitchen' : 'pending_manager_approval',
    specialInstructions: input.specialInstructions?.slice(0, 500),
    subtotal,
    deliveryCharge: 0,
    totalAmount: subtotal,
    chargePostedToFolio: true,
    whatsappNotificationSent: false,
    items,
    createdAt: now,
    ...(staff
      ? { approvedByManagerId: staff.id, approvedByManagerName: staff.fullName, approvedAt: now, placedByStaffId: staff.id, placedByStaffName: staff.fullName }
      : {}),
    ...(manualBill ? { manualBill: true } : {}),
  };
  await upsertRecord('foodOrders', order, input.actor);
  const itemList = items.map((i) => `${i.quantity}x ${i.itemName}`).join(', ');
  const updatedFolio = await postCharge(
    input.booking,
    {
      category: 'food_beverage',
      ...lineStamp(staff),
      title: manualBill ? `Food bill #${order.orderNumber} (${itemList})` : `Food Order #${order.orderNumber} (${itemList})`,
      amount: subtotal,
      sourceReferenceType: 'food_order',
      sourceReferenceId: order.id,
    },
    input.actor
  );
  if (!manualBill) {
    // Food to cook: the kitchen and front desk are alerted. A food bill needs no cooking.
    await raiseStaffAlert({
      type: 'order',
      roomNumber: order.roomNumber,
      guestName: order.guestName,
      orderDetails: `${itemList}${order.specialInstructions ? ` (${order.specialInstructions})` : ''}${addedBy(staff)}`,
      totalAmount: subtotal,
      chargePosted: Boolean(staff),
    });
  }
  await audit({ actor: input.actor, action: 'create', entity: 'foodOrders', entityId: order.id, after: order, ip: input.ip });
  const activity = await logDeskCharge(
    staff,
    input.booking,
    subtotal,
    manualBill ? `Added food bill #${order.orderNumber} at checkout (${itemList}).` : `Added food order #${order.orderNumber} to the bill.`,
    input.actor
  );
  return { order, folio: updatedFolio, activity };
}

/**
 * A catalogue add-on (celebration, room heater, experience…) for a guest, from the guest app or
 * the desk. Priced from the catalogue on the server; quantity is units (per-night items: nights).
 * Guests' requests wait for a manager's approval; the desk's are approved as they are added.
 */
export async function placeAddon(input: {
  booking: CRMBooking;
  addonId: string;
  notes?: string;
  /** Units: items, people, days, hours, or nights for a per-night add-on. 1 when omitted. */
  quantity?: number;
  actor: string;
  ip?: string;
  staff?: DeskStaff;
}): Promise<{ order: FoodOrder; folio: GuestFolio; activity?: ManagerActivityLog }> {
  const { staff } = input;
  requireCanOrder(input.booking, staff, true);
  const item = await findAddon(input.addonId);
  if (!item || !item.published) throw new HttpError(400, 'This add-on is not offered right now.', 'OFFER_UNAVAILABLE');
  if (!staff && !item.guestBookable) throw new HttpError(400, 'This add-on is not offered right now.', 'OFFER_UNAVAILABLE');
  const stayNights = nightsBetween(input.booking.checkInDate, input.booking.checkOutDate) || input.booking.totalNights || 1;
  const max = item.unit === 'per_night' ? Math.max(1, stayNights) : item.maxQuantity;
  const quantity = Math.max(1, Math.min(max, Math.floor(input.quantity || 1)));
  const amount = item.price * quantity;
  const titled = addonLineTitle(item, quantity);
  const isCelebration = item.kind === 'celebration';
  const folioId = await folioIdFor(input.booking, input.actor);
  const n = await nextCounter(getSql(), isCelebration ? 'celebration' : 'addon', 1001);
  const now = new Date().toISOString();
  const icon = isCelebration ? '🎉' : '✨';
  const order: FoodOrder = {
    id: `${addonOrderPrefix(item.kind)}${crypto.randomUUID()}`,
    orderNumber: `${isCelebration ? 'CEL' : 'ADD'}-${n}`,
    roomId: input.booking.roomId,
    roomNumber: input.booking.roomNumber,
    roomName: input.booking.roomName,
    bookingId: input.booking.id,
    folioId,
    guestName: input.booking.guest?.fullName || 'Guest',
    status: staff ? 'accepted_kitchen' : 'pending_manager_approval',
    specialInstructions: `${icon} ${isCelebration ? 'Special Celebration' : 'Add-on'}: ${titled}${input.notes ? ` — ${input.notes.slice(0, 300)}` : ''}`,
    subtotal: amount,
    deliveryCharge: 0,
    totalAmount: amount,
    chargePostedToFolio: true,
    whatsappNotificationSent: false,
    items: [{ id: `oi-${crypto.randomUUID()}`, menuItemId: item.id, itemName: `${icon} ${item.title}`, unitPrice: item.price, quantity, lineTotal: amount }],
    createdAt: now,
    ...(staff
      ? { approvedByManagerId: staff.id, approvedByManagerName: staff.fullName, approvedAt: now, placedByStaffId: staff.id, placedByStaffName: staff.fullName }
      : {}),
  };
  await upsertRecord('foodOrders', order, input.actor);
  const updatedFolio = await postCharge(
    input.booking,
    {
      category: 'miscellaneous',
      ...lineStamp(staff),
      title: `${isCelebration ? 'Celebration Add-on' : 'Add-on'}: ${titled}`,
      amount,
      sourceReferenceType: 'food_order',
      sourceReferenceId: order.id,
      notes: input.notes?.slice(0, 300),
    },
    input.actor
  );
  await raiseStaffAlert({
    type: 'special_request',
    roomNumber: order.roomNumber,
    guestName: order.guestName,
    orderDetails: `${icon} ${titled}${input.notes ? ` — ${input.notes.slice(0, 200)}` : ''}${addedBy(staff)}`,
    totalAmount: amount,
    chargePosted: Boolean(staff),
  });
  await audit({ actor: input.actor, action: 'create', entity: 'foodOrders', entityId: order.id, after: order, ip: input.ip });
  const activity = await logDeskCharge(staff, input.booking, amount, `Added ${isCelebration ? 'celebration' : 'add-on'} ${titled} (#${order.orderNumber}) to the bill.`, input.actor);
  return { order, folio: updatedFolio, activity };
}

// ------------------------------------------------------------------ transport
export async function requestTransport(input: {
  booking: CRMBooking;
  serviceType: 'point_to_point' | 'vehicle_rental';
  routeId?: string;
  vehicleTier?: VehicleTier;
  modifiers?: string[];
  rentalVehicleId?: string;
  pickupDatetime: string;
  returnDatetime?: string;
  pickupLocation?: string;
  destinationNotes?: string;
  guestContactPhone?: string;
  actor: string;
  ip?: string;
  staff?: DeskStaff;
}): Promise<{ request: TransportRequest; folio: GuestFolio; activity?: ManagerActivityLog }> {
  const { staff } = input;
  requireCanOrder(input.booking, staff, true);
  const { seasonalDateRanges } = await getTariffData();
  let quotedPrice = 0;
  let title = '';
  let request: Partial<TransportRequest> = {};
  if (input.serviceType === 'point_to_point') {
    const route = input.routeId ? await getRecord<TransferRoute>('transferRoutes', input.routeId) : null;
    if (!route || route.isActive === false) throw new HttpError(400, 'This transfer route is not available.');
    const tier = input.vehicleTier || 'sedan';
    const base = transferRate(route, input.pickupDatetime, tier, seasonalDateRanges).rate;
    const mods = (route.modifiers || []).filter((m) => (input.modifiers || []).includes(m.name));
    quotedPrice = base + mods.reduce((s, m) => s + m.extraCharge, 0);
    title = `Transfer: ${route.title}`;
    request = {
      routeId: route.id,
      routeTitle: route.title,
      vehicleTier: tier,
      selectedModifiers: mods.map((m) => ({ name: m.name, charge: m.extraCharge })),
      vendorCost: Math.round(quotedPrice * 0.75),
    };
  } else {
    const vehicle = input.rentalVehicleId ? await getRecord<RentalVehicle>('rentalVehicles', input.rentalVehicleId) : null;
    if (!vehicle || vehicle.isAvailable === false) throw new HttpError(400, 'This vehicle is not available.');
    const quote = rentalRate(vehicle, input.pickupDatetime, input.returnDatetime, seasonalDateRanges);
    quotedPrice = quote.totalRate;
    title = `Rental: ${vehicle.vehicleName} (${quote.days} day${quote.days > 1 ? 's' : ''})`;
    request = {
      rentalVehicleId: vehicle.id,
      rentalVehicleName: `${vehicle.vehicleName} (${quote.days} Day${quote.days > 1 ? 's' : ''})`,
      selectedModifiers: [],
      returnDatetime: input.returnDatetime,
      vendorCost: Math.round(quotedPrice * 0.65),
    };
  }
  const folioId = await folioIdFor(input.booking, input.actor);
  const n = await nextCounter(getSql(), 'dispatch', 501);
  const full: TransportRequest = {
    id: `dsp-${crypto.randomUUID()}`,
    requestNumber: `DSP-${n}`,
    roomId: input.booking.roomId,
    roomNumber: input.booking.roomNumber,
    roomName: input.booking.roomName,
    bookingId: input.booking.id,
    folioId,
    guestName: input.booking.guest?.fullName || 'Guest',
    guestContactPhone: (input.guestContactPhone || input.booking.guest?.phone || '').slice(0, 20),
    serviceType: input.serviceType,
    selectedModifiers: [],
    pickupDatetime: input.pickupDatetime,
    pickupLocation: (input.pickupLocation || 'Homestay Main Gate').slice(0, 200),
    destinationNotes: input.destinationNotes?.slice(0, 500),
    quotedPrice,
    vendorCost: 0,
    homestayCommission: 0,
    dispatchStatus: 'pending_confirmation',
    chargePostedToFolio: true,
    createdAt: new Date().toISOString(),
    ...(staff ? { placedByStaffId: staff.id, placedByStaffName: staff.fullName } : {}),
    ...request,
  } as TransportRequest;
  full.homestayCommission = full.quotedPrice - full.vendorCost;
  await upsertRecord('dispatchRequests', full, input.actor);
  const updatedFolio = await postCharge(
    input.booking,
    {
      category: input.serviceType === 'point_to_point' ? 'transport_transfer' : 'vehicle_rental',
      ...lineStamp(staff),
      title: `${title} (#${full.requestNumber})`,
      amount: quotedPrice,
      sourceReferenceType: 'transport_request',
      sourceReferenceId: full.id,
    },
    input.actor
  );
  await raiseStaffAlert({
    type: 'special_request',
    roomNumber: full.roomNumber,
    guestName: full.guestName,
    orderDetails: `🚗 ${title} on ${input.pickupDatetime.replace('T', ' ')}${addedBy(staff)}`,
    totalAmount: quotedPrice,
    chargePosted: Boolean(staff),
  });
  await audit({ actor: input.actor, action: 'create', entity: 'dispatchRequests', entityId: full.id, after: full, ip: input.ip });
  const activity = await logDeskCharge(staff, input.booking, quotedPrice, `Added ${title} (#${full.requestNumber}) to the bill.`, input.actor);
  return { request: full, folio: updatedFolio, activity };
}

// ------------------------------------------------------------------ digital check-in
export async function submitGuestCheckin(input: {
  booking: CRMBooking;
  guest: Partial<Guest>;
  specialRequests?: string;
  /**
   * ID photos already in private storage (/api/files/<id>), from the guest app's online
   * check-in. Only server code passes these; guests' own uploads still arrive as data URLs.
   */
  documentUrls?: { front?: string; back?: string };
  actor: string;
  ip?: string;
}): Promise<CRMBooking> {
  const allowed: (keyof Guest)[] = [
    'fullName', 'email', 'idType', 'idNumber', 'idDocumentUrl', 'idDocumentBackUrl', 'address', 'city', 'state',
    'nationality', 'dietaryPreferences', 'hospitalityPreferences',
  ];
  const updates: Partial<Guest> = {};
  for (const k of allowed) {
    const v = input.guest[k];
    if (typeof v !== 'string') continue;
    if (k === 'idDocumentUrl' || k === 'idDocumentBackUrl') {
      // Only a newly uploaded image (data URL) or the file already on this booking is accepted.
      if (!v.startsWith('data:') && v !== input.booking.guest?.[k]) continue;
      (updates as Record<string, unknown>)[k] = v;
      continue;
    }
    // The guest sees a masked ID number (••••1234); sending it back unchanged keeps the stored one.
    if (k === 'idNumber' && v.includes('•')) continue;
    (updates as Record<string, unknown>)[k] = v.slice(0, 500);
  }
  const stored = (u: string | undefined) => (u && /^\/api\/files\/[0-9a-f-]{36}$/i.test(u) ? u : undefined);
  if (stored(input.documentUrls?.front)) updates.idDocumentUrl = stored(input.documentUrls?.front);
  if (stored(input.documentUrls?.back)) updates.idDocumentBackUrl = stored(input.documentUrls?.back);
  const hasDocs = Boolean(updates.idDocumentUrl || input.booking.guest?.idDocumentUrl || updates.idNumber);
  const next: CRMBooking = {
    ...input.booking,
    specialRequests: input.specialRequests?.slice(0, 1000) || input.booking.specialRequests,
    documentStatus: hasDocs ? 'submitted' : input.booking.documentStatus || 'pending',
    guest: { ...input.booking.guest, ...updates, documentStatus: hasDocs ? 'submitted' : input.booking.guest?.documentStatus || 'pending' },
  };
  // Guests submit details; only staff change the stay status (check-in happens at the desk).
  const { after } = await upsertCrmBooking(next, input.actor);
  await raiseStaffAlert({
    type: 'checkin',
    roomNumber: after.roomNumber,
    guestName: after.guest?.fullName || 'Guest',
    orderDetails: `📋 Digital check-in details submitted for Room ${after.roomNumber} (${after.guest?.fullName || 'Guest'})`,
    totalAmount: 0,
  });
  await audit({ actor: input.actor, action: 'guest_checkin_submitted', entity: 'booking', entityId: after.id, before: input.booking, after, ip: input.ip });
  return after;
}

// ------------------------------------------------------------------ guest views
/** A guest's own booking, without staff-only fields; ID number masked. */
export function bookingForGuest(b: CRMBooking): CRMBooking {
  const g = b.guest || ({} as Guest);
  return {
    ...b,
    notes: undefined,
    isManualRate: undefined,
    checkedInByManagerId: undefined,
    checkedOutByManagerId: undefined,
    guest: {
      ...g,
      idNumber: g.idNumber ? `${'•'.repeat(Math.max(0, g.idNumber.length - 4))}${g.idNumber.slice(-4)}` : g.idNumber,
    },
  };
}

export async function folioForGuest(booking: CRMBooking): Promise<GuestFolio | null> {
  const folio = await findFolioForBooking(booking);
  if (!folio) return null;
  return {
    ...folio,
    payments: folio.payments.map((p) => ({ ...p, collectedById: undefined })),
    totalTax: roundMoney(folio.totalTax),
  };
}

export async function ordersForGuest(booking: CRMBooking): Promise<FoodOrder[]> {
  const orders = await listRecords<FoodOrder>('foodOrders', { limit: 2000 });
  return orders.filter((o) => o.bookingId === booking.id);
}

export async function reloadCrmBooking(id: string): Promise<CRMBooking | null> {
  return getCrmBooking(id);
}
