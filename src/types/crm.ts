export type StaffRole = 'admin' | 'manager' | 'kitchen_staff';

export type RoomCategoryCode =
  | 'deluxe_mountain'
  | 'deluxe_forest'
  | 'deluxe_valley'
  | 'premium_suite'
  | 'luxury_suite'
  | 'cottage'
  | 'deluxe_pine';

export type RoomTapeStatus = 'hold' | 'confirmed' | 'checked_in' | 'maintenance' | 'available';

export type HousekeepingStatus = 'clean' | 'light_refresh' | 'deep_clean_turnover' | 'maintenance_inspection';

export type MealPlan = 'EP' | 'CP' | 'MAP' | 'AP';

export type BookingStatus = 'hold' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled';

export type FoodOrderStatus =
  | 'pending_manager_approval'
  | 'pending'
  | 'accepted_kitchen'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type DispatchStatus =
  | 'pending_confirmation'
  | 'confirmed_dispatched'
  | 'in_transit'
  | 'completed'
  | 'cancelled';

export type FolioStatus = 'open' | 'settled' | 'void';

export type ChargeCategory =
  | 'room_tariff'
  | 'food_beverage'
  | 'transport_transfer'
  | 'vehicle_rental'
  | 'laundry'
  | 'miscellaneous';

export type ChargeStatus = 'pending' | 'posted' | 'void';

export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'card';

export type ExpenseMasterCategory =
  | 'groceries'
  | 'utilities'
  | 'housekeeping'
  | 'maintenance'
  | 'staff_payroll'
  | 'marketing'
  | 'transport_vendor'
  | 'miscellaneous';

export interface RoomCategory {
  id: string;
  code: RoomCategoryCode;
  name: string;
  description: string;
  basePriceWeekday: number;
  basePriceWeekend: number;
  baseAdults?: number;
  maxAdults: number;
  maxChildren: number;
  extraAdultCharge?: number;
  extraChildCharge?: number;
  amenities: string[];
}

export interface PhysicalRoom {
  id: string;
  roomNumber: number; // 1 to 7
  name: string;
  categoryId: string;
  categoryCode: RoomCategoryCode;
  categoryName: string;
  floorLevel: number;
  currentStatus: RoomTapeStatus;
  housekeeping: HousekeepingStatus;
  qrSecretToken: string;
  notes?: string;
}

export interface Guest {
  id: string;
  fullName: string;
  phone: string;
  email?: string;
  idType?: string; // Passport, Aadhaar, Driver License, Voter ID, Inner Line Permit
  idDocumentUrl?: string;
  idDocumentBackUrl?: string;
  idNumber?: string;
  address?: string;
  city?: string;
  state?: string;
  nationality?: string;
  documentStatus?: 'pending' | 'submitted' | 'verified';
  dietaryPreferences?: string; // Vegetarian, Jain, Nut Allergy, Lactose Intolerant, etc.
  hospitalityPreferences?: string; // Extra duvet, warm water flask, morning tea at 7am
  whatsappNumber?: string;
  totalLifetimeStays: number;
}

export interface CRMBooking {
  id: string;
  bookingReference: string;
  roomId: string;
  roomNumber: number;
  roomName: string;
  guestId: string;
  guest: Guest;
  checkInDate: string; // YYYY-MM-DD
  checkOutDate: string; // YYYY-MM-DD
  tapeStatus: RoomTapeStatus;
  bookingStatus: BookingStatus;
  mealPlan: MealPlan;
  adultsCount: number;
  childrenCount: number;
  infantsCount?: number;
  extraAdultsCount?: number;
  extraChildrenCount?: number;
  extraAdultChargePerNight?: number;
  extraChildChargePerNight?: number;
  totalExtraCharges?: number;
  roomRatePerNight: number;
  totalNights: number;
  totalRoomAmount: number;
  specialRequests?: string;
  checkedInAt?: string;
  checkedOutAt?: string;
  isManualRate?: boolean;
  notes?: string;
  documentStatus?: 'pending' | 'submitted' | 'verified';
  advancePaid?: number;
  advancePaymentMethod?: PaymentMethod;
  checkedInByManagerId?: string;
  checkedInByManagerName?: string;
  checkedOutByManagerId?: string;
  checkedOutByManagerName?: string;
  /** Cancelled or no-show: who, when and why. */
  cancelledAt?: string;
  cancelledByName?: string;
  cancelReason?: string;
  noShow?: boolean;
  /** Why the guest left with money still due (required when checking out with a balance). */
  checkoutNote?: string;
  /** Admin recorded the check-in at an earlier time than it was entered: why (server-checked). */
  checkInBackdateReason?: string;
  /** Admin recorded the check-out at an earlier time than it was entered: why (server-checked). */
  checkOutBackdateReason?: string;
  /** Child ages (for "children stay free under age X"). */
  childAges?: number[];
  /** Website request this front-desk booking fulfils (so inventory is not counted twice). */
  sourceBookingId?: string;
  /** GST on the room charges, from the shared GST rules. */
  gstAmount?: number;
  /** Desk hold: when it stops taking the room (ISO time, server-set). Holds made before expiry existed have none. */
  holdExpiresAt?: string;
  /** How the stay was made at the desk: walk-in check-in or pre-booking. */
  deskFlow?: 'walk_in' | 'pre_booking';
  /** The room hold this booking was made from (the hold is used up when the booking is saved). */
  fromHoldBlockId?: string;
  /** Group booking: rooms booked together for one guest share this id. */
  groupId?: string;
  /** Number of rooms in the group when it was booked. */
  groupSize?: number;
  /** Entered or corrected after the stay had started (admin, with a reason; see audit log). */
  backdated?: boolean;
  backdatedAt?: string;
  backdatedByName?: string;
  backdatedReason?: string;
  /** Deleted by an admin (the row is kept as a cancelled booking for the audit trail). */
  deletedAt?: string;
  deletedById?: string;
  deletedByName?: string;
  deleteReason?: string;
}

export interface FolioCharge {
  id: string;
  folioId: string;
  category: ChargeCategory;
  chargeStatus: ChargeStatus;
  title: string;
  amount: number;
  sourceReferenceType?: 'booking' | 'food_order' | 'transport_request' | 'manual_adjustment';
  sourceReferenceId?: string;
  notes?: string;
  postedAt: string;
  /** GST for this line when it differs from the category default (e.g. rooms above ₹7,500/night). */
  taxAmount?: number;
  postedByName?: string;
  postedById?: string;
  /** Required when a line is voided; stamped by the server. */
  voidReason?: string;
  voidedAt?: string;
  voidedByName?: string;
}

export interface FolioPayment {
  id: string;
  folioId: string;
  /** 'refund' = money paid back to the guest (amount is positive; it reduces what was paid). */
  kind?: 'payment' | 'refund';
  amount: number;
  paymentMethod: PaymentMethod;
  transactionReference?: string;
  receiptNotes?: string;
  collectedAt: string;
  collectedByName?: string;
  collectedById?: string;
  /** The manager ticked "I confirm I received this" (required for every new collection). */
  signOffConfirmed?: boolean;
  /** Server-stamped sign-off: who recorded it and when (server clock, not the device's). */
  signedOffById?: string;
  signedOffByName?: string;
  signedOffAt?: string;
  /** Admin void (the payment then stops counting); the record is kept for the audit trail. */
  voidedAt?: string;
  voidedById?: string;
  voidedByName?: string;
  voidReason?: string;
}

export interface GuestFolio {
  id: string;
  bookingId: string;
  guestId: string;
  guestName: string;
  roomNumber: number;
  roomName: string;
  folioNumber: string;
  status: FolioStatus;
  totalRoomCharges: number;
  totalFbCharges: number;
  totalAddonCharges: number;
  totalTax: number;
  discountAmount: number;
  netPayable: number;
  totalPaid: number;
  balanceDue: number;
  /** Paid more than the bill: owed back to the guest (refund or carry forward). */
  creditOwed?: number;
  /** Lines awaiting confirmation (orders not yet approved, transfers not yet dispatched): not billed yet. */
  pendingTotal?: number;
  /** Who set the discount and why (managers have a limit; admins approve larger ones). */
  discountReason?: string;
  discountByName?: string;
  settledAt?: string;
  settledByName?: string;
  charges: FolioCharge[];
  payments: FolioPayment[];
}

export interface MenuItem {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  description: string;
  price: number;
  itemType: 'beverage' | 'snack' | 'main' | 'breakfast' | 'thali' | 'sides';
  isAvailable: boolean;
  isLateNightEligible: boolean;
  prepTimeMinutes: number;
  imageUrl?: string;
  /** Diet tag shown to guests (badge and filters). Untagged dishes show no badge. */
  dietType?: 'veg' | 'non_veg' | 'egg' | 'vegan';
}

export interface FoodOrderItem {
  id: string;
  orderId?: string;
  menuItemId: string;
  itemName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  itemNotes?: string;
}

export interface FoodOrder {
  id: string;
  orderNumber: string;
  roomId: string;
  roomNumber: number;
  roomName: string;
  bookingId: string;
  folioId: string;
  guestName: string;
  status: FoodOrderStatus;
  specialInstructions?: string;
  subtotal: number;
  deliveryCharge: number;
  totalAmount: number;
  chargePostedToFolio: boolean;
  whatsappNotificationSent: boolean;
  items: FoodOrderItem[];
  createdAt: string;
  approvedByManagerId?: string;
  approvedByManagerName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  /** Set when a manager added the order from the CRM for the guest (server-stamped). */
  placedByStaffId?: string;
  placedByStaffName?: string;
  /** A food bill written at checkout for food already served (not sent to the kitchen). */
  manualBill?: boolean;
}

export interface RouteModifier {
  id: string;
  routeId: string;
  name: string;
  extraCharge: number;
  extraDurationHours: number;
}

export interface RouteVehicleTariff {
  priceWagonR: number;
  priceSedan: number;
  priceSUV: number;
}

export interface RouteSeasonalTariffs {
  season?: Partial<RouteVehicleTariff>;
  offSeason?: Partial<RouteVehicleTariff>;
}

export interface TransferRoute {
  id: string;
  title: string;
  origin: string;
  destination: string;
  priceWagonR: number;
  priceSedan: number;
  priceSUV: number;
  estimatedDurationHours: number;
  isActive: boolean;
  modifiers: RouteModifier[];
  seasonalTariffs?: RouteSeasonalTariffs;
}

export interface VehicleSeasonalTariffs {
  seasonRatePerDay?: number;
  offSeasonRatePerDay?: number;
}

export interface RentalVehicle {
  id: string;
  vehicleName: string;
  vehicleType: 'scooty' | 'bike' | 'car';
  ratePerDay: number;
  depositRequired: number;
  isAvailable: boolean;
  imageUrl?: string;
  specs?: string;
  seasonalTariffs?: VehicleSeasonalTariffs;
}

export interface TransportRequest {
  id: string;
  requestNumber: string;
  roomId: string;
  roomNumber: number;
  roomName: string;
  bookingId: string;
  folioId: string;
  guestName: string;
  guestContactPhone: string;
  serviceType: 'point_to_point' | 'vehicle_rental';
  routeId?: string;
  routeTitle?: string;
  vehicleTier?: 'wagonr' | 'sedan' | 'suv';
  rentalVehicleId?: string;
  rentalVehicleName?: string;
  selectedModifiers: { name: string; charge: number }[];
  pickupDatetime: string;
  returnDatetime?: string;
  pickupLocation: string;
  destinationNotes?: string;
  quotedPrice: number;
  vendorCost: number;
  homestayCommission: number;
  dispatchStatus: DispatchStatus;
  assignedDriverName?: string;
  assignedDriverPhone?: string;
  vehiclePlateNumber?: string;
  confirmedAt?: string;
  chargePostedToFolio: boolean;
  createdAt: string;
  /** Set when a manager added the request from the CRM for the guest (server-stamped). */
  placedByStaffId?: string;
  placedByStaffName?: string;
}

export interface HousekeepingTask {
  id: string;
  roomId: string;
  roomNumber: number;
  roomName: string;
  scheduleDate: string;
  taskType: HousekeepingStatus;
  status: 'pending' | 'in_progress' | 'inspected' | 'completed';
  assignedToName: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  checklist: {
    linens_changed: boolean;
    toiletries_restocked: boolean;
    fireplace_prepped: boolean;
    balcony_cleaned: boolean;
  };
  notes?: string;
  completedAt?: string;
}

export type ExpenseStatus = 'submitted' | 'approved' | 'void';

export interface Expense {
  id: string;
  expenseDate: string; // YYYY-MM-DD (IST, set by the server)
  amount: number;
  paymentMethod: PaymentMethod;
  masterCategory: ExpenseMasterCategory;
  subTag: string;
  vendorPayee?: string;
  description: string;
  billReceiptUrl?: string;
  loggedByName: string;
  loggedById?: string;
  createdAt: string;
  /** The manager ticked "I confirm I paid this" (required for every new expense). */
  signOffConfirmed?: boolean;
  signedOffAt?: string;
  /** Missing on older records = 'submitted'. Void expenses stop counting. */
  status?: ExpenseStatus;
  approvedById?: string;
  approvedByName?: string;
  approvedAt?: string;
  voidedById?: string;
  voidedByName?: string;
  voidedAt?: string;
  voidReason?: string;
}

export interface StaffAccount {
  id: string;
  email: string;
  /** Only sent when creating an account or resetting a password; never returned by the server. */
  password?: string;
  mustChangePassword?: boolean;
  lastLoginAt?: string;
  fullName: string;
  phone?: string;
  role: StaffRole;
  isActive: boolean;
  createdAt: string;
}

export interface SeasonalDateRange {
  id: string;
  name: string; // e.g. "Summer Peak 2026", "Durga Puja & Diwali Peak", "Monsoon Off-Season"
  seasonType: 'season' | 'off_season';
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  description?: string;
  /** Minimum nights for any stay that includes a night in this range (e.g. 2 over Puja). */
  minNights?: number;
}

export interface MealPlanRates {
  EP: number; // Room Only
  CP: number; // Bed & Breakfast
  MAP: number; // Half Board (Breakfast + Lunch or Dinner)
  AP: number; // Full Board (All Meals)
}

export interface RoomSeasonalTariffs {
  regular: MealPlanRates;
  season: MealPlanRates;
  offSeason: MealPlanRates;
  weekendSurchargePercent?: number;
  extraAdultRate?: number;
  extraChildRate?: number;
  /** Adults included in the room rate (default 2); extra-adult charges start above this. */
  baseAdults?: number;
  /** Children younger than this age stay free (when ages are given). Unset = every child is charged. */
  freeChildUnderAge?: number;
}

export interface ManagerActivityLog {
  id: string;
  managerId: string;
  managerName: string;
  action: 'check_in' | 'check_out' | 'room_held' | 'hold_released' | 'payment_collection' | 'order_approval' | 'order_rejection' | 'advance_received' | 'charge_added';
  bookingId?: string;
  bookingReference?: string;
  roomNumber?: number;
  guestName?: string;
  amount?: number;
  paymentMethod?: PaymentMethod;
  notes?: string;
  timestamp: string;
}



export interface StaffAlert {
  id: string;
  type: 'order' | 'special_request' | 'booking' | 'inquiry' | 'checkin' | 'service_request' | 'feedback';
  /** Only these roles see the alert (e.g. low guest ratings go to the owner). Everyone when unset. */
  audience?: 'admin';
  roomNumber: number;
  guestName: string;
  orderDetails: string;
  totalAmount: number;
  /** True when the charge is already posted to the bill (added by a manager), not awaiting approval. */
  chargePosted?: boolean;
  createdAt: string;
  acknowledged: boolean;
}

/**
 * A room HOLD: the room is kept off sale for some nights, for a guest who has not confirmed
 * yet (name/phone optional) or for repairs and owner use. It can release itself at
 * `expiresAt`; without one it lasts until released. Rooms held together share a groupId.
 * (Stored in the roomBlocks collection.)
 */
export interface RoomBlock {
  id: string;
  roomId: string;
  roomNumber: number;
  /** First blocked night (YYYY-MM-DD). */
  fromDate: string;
  /** Day after the last blocked night (like a check-out date). */
  toDate: string;
  reason: string;
  /** The hold releases itself at this time (ISO). None = until released. */
  expiresAt?: string;
  /** Who the room is kept for (optional). */
  guestName?: string;
  guestPhone?: string;
  /** Rooms held together share this id. */
  groupId?: string;
  createdByName?: string;
  createdById?: string;
  createdByRole?: StaffRole;
  createdAt: string;
  /** Set when a block that had started was ended early (toDate moved to that day). */
  endedEarlyAt?: string;
  endedEarlyByName?: string;
}
