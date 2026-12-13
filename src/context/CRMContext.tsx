'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  StaffRole,
  PhysicalRoom,
  CRMBooking,
  GuestFolio,
  MenuItem,
  FoodOrder,
  TransportRequest,
  HousekeepingTask,
  Expense,
  TransferRoute,
  RentalVehicle,
  RoomTapeStatus,
  FoodOrderStatus,
  DispatchStatus,
  FolioPayment,
  FolioCharge,
  PaymentMethod,
  StaffAccount,
  MealPlan,
  SeasonalDateRange,
  RoomSeasonalTariffs,
  Guest,
  ManagerActivityLog,
  RoomBlock,
} from '@/types/crm';
import { generateUniversalBookingId } from '@/lib/booking-id';
import {
  calculateDynamicTariff as calculateCanonicalTariff,
  DynamicTariffResult,
  resolveRoomTariffs,
  resolveSeasonForNight,
  nightsBetween,
} from '@/lib/tariff-calculator';
import { fetchLiveTariffs, parseTariffResponse, publishLiveTariffs, subscribeLiveTariffs } from '@/lib/live-tariffs';
import { adminPostJson } from '@/lib/admin-api';
import { NewExpenseInput, newId, postExpense } from '@/lib/expense-client';
import { onExpenseSaved } from '@/lib/expense-outbox';
import { folioForBooking } from '@/lib/folio-links';
import { recalculateFolioTotals, apportionTax, accommodationGstForTotal } from '@/lib/folio';
import { DEFAULT_GST_CONFIG, GstConfig } from '@/lib/gst';
import { rentalRate, transferRate } from '@/lib/transport-pricing';
import { DeskItemInput, deskItemRequest } from '@/lib/desk-charges';
import { formatIST } from '@/lib/backdated-rules';

type SyncCollectionName =
  | 'physicalRooms'
  | 'crmBookings'
  | 'folios'
  | 'foodOrders'
  | 'dispatchRequests'
  | 'housekeepingTasks'
  | 'expenses'
  | 'menuItems'
  | 'transferRoutes'
  | 'rentalVehicles'
  | 'activityLogs'
  | 'roomBlocks';

interface ClientSyncOp {
  collection: SyncCollectionName;
  op: 'upsert' | 'delete';
  id: string;
  record?: Record<string, unknown>;
}

interface ToastState {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

export interface BookingAmendmentInput {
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
  idType?: string;
  idNumber?: string;
  specialRequests?: string;
}

/** Closed days a correction touched (their day-close snapshots stay as they were closed). */
function closedDaysNote(json: any): string {
  const days: string[] = Array.isArray(json?.closedDays) ? json.closedDays : [];
  return days.length ? ` Note: ${days.join(', ')} ${days.length > 1 ? 'were' : 'was'} already closed; those day-close snapshots are unchanged.` : '';
}

interface CRMContextType {
  role: StaffRole;
  setRole: (role: StaffRole) => void;
  rooms: PhysicalRoom[];
  bookings: CRMBooking[];
  folios: GuestFolio[];
  menuItems: MenuItem[];
  foodOrders: FoodOrder[];
  dispatchRequests: TransportRequest[];
  housekeepingTasks: HousekeepingTask[];
  expenses: Expense[];
  transferRoutes: TransferRoute[];
  rentalVehicles: RentalVehicle[];
  seasonalDateRanges: SeasonalDateRange[];
  roomTariffs: Record<string, RoomSeasonalTariffs>;
  /** 'ready' once live tariffs have loaded from the server; prices must not be shown/saved before. */
  tariffsStatus: 'loading' | 'ready' | 'error';
  /** GST rules from /api/tariffs (configurable on the server). */
  gstConfig: GstConfig;
  toast: ToastState | null;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;

  // Actions
  updateRoomStatus: (roomId: string, status: RoomTapeStatus) => void;
  updateGuestPreferences: (
    guestId: string,
    updates: { dietaryPreferences?: string; hospitalityPreferences?: string; idDocumentUrl?: string; phone?: string; fullName?: string }
  ) => void;
  toggleHousekeepingCheck: (
    taskId: string,
    checkItem: 'linens_changed' | 'toiletries_restocked' | 'fireplace_prepped' | 'balcony_cleaned'
  ) => void;
  updateHousekeepingStatus: (taskId: string, status: 'pending' | 'in_progress' | 'inspected' | 'completed') => void;
  /** Placed and priced on the server; resolves null if it could not be placed. */
  createFoodOrder: (order: Omit<FoodOrder, 'id' | 'orderNumber' | 'createdAt'>) => Promise<FoodOrder | null>;
  updateFoodOrderStatus: (orderId: string, status: FoodOrderStatus) => void;
  toggleMenuItemAvailability: (itemId: string) => void;
  createTransportRequest: (request: Omit<TransportRequest, 'id' | 'requestNumber' | 'createdAt' | 'homestayCommission'>) => Promise<TransportRequest | null>;
  confirmDispatchRequest: (
    requestId: string,
    details: { assignedDriverName: string; assignedDriverPhone: string; vehiclePlateNumber: string; vendorCost?: number }
  ) => void;
  cancelDispatchRequest: (requestId: string) => void;
  /** Managers only: logs a signed expense (server stamps date, signer and time). */
  addExpense: (expense: NewExpenseInput) => Promise<Expense | null>;
  /** Admins only: review a manager's expense. */
  approveExpense: (expenseId: string) => Promise<boolean>;
  voidExpense: (expenseId: string, reason: string) => Promise<boolean>;
  /** Admins only: void a recorded collection with a reason (kept for the audit trail). */
  voidFolioPayment: (folioId: string, paymentId: string, reason: string) => void;
  addFolioCharge: (folioId: string, charge: Omit<FolioCharge, 'id' | 'postedAt'>) => void;
  addFolioPayment: (folioId: string, payment: Omit<FolioPayment, 'id' | 'collectedAt'>) => void;
  settleFolio: (folioId: string, paymentMethod: PaymentMethod, notes?: string) => void;
  managerActivityLogs: ManagerActivityLog[];
  logManagerActivity: (activity: Omit<ManagerActivityLog, 'id' | 'timestamp'>) => ManagerActivityLog;
  approveFoodOrder: (orderId: string, managerInfo: { id: string; name: string }) => void;
  rejectFoodOrder: (orderId: string, reason: string, managerInfo: { id: string; name: string }) => void;
  completeCheckoutWithSettlement: (
    bookingId: string,
    checkoutData: {
      paymentMethod: PaymentMethod;
      amountCollected: number;
      transactionReference?: string;
      notes?: string;
      managerId: string;
      managerName: string;
      /** The manager ticked the sign-off for the amount collected. */
      signOffConfirmed?: boolean;
      /** Admin only: when the guest actually left, if earlier than now (ISO). The server checks it. */
      checkedOutAt?: string;
      /** Required with an earlier check-out time. */
      backdateReason?: string;
    }
  ) => void;
  checkInRoom: (bookingId: string, managerInfo?: { id: string; name: string }) => void;
  checkOutRoom: (bookingId: string) => void;

  // Manual Room Assignment & Guest Document Management
  createManualBooking: (bookingData: {
    roomId: string;
    checkInDate: string;
    checkOutDate: string;
    roomRatePerNight: number;
    totalRoomAmount?: number;
    mealPlan: MealPlan;
    adultsCount: number;
    childrenCount: number;
    infantsCount?: number;
    extraAdultChargePerNight?: number;
    extraChildChargePerNight?: number;
    status: RoomTapeStatus;
    specialRequests?: string;
    notes?: string;
    isManualRate?: boolean;
    advancePaid?: number;
    advancePaymentMethod?: PaymentMethod;
    advanceSignOffConfirmed?: boolean;
    gstAmount?: number;
    sourceBookingId?: string;
    childAges?: number[];
    pricedExtras?: { extraAdultsCount: number; extraAdultsCharge: number; extraChildrenCount: number; extraChildrenCharge: number };
    deskFlow?: 'walk_in' | 'pre_booking';
    groupId?: string;
    groupSize?: number;
    guestId?: string;
    fromHoldBlockId?: string;
    silent?: boolean;
    guest: {
      fullName: string;
      phone: string;
      email?: string;
      idType?: string;
      idNumber?: string;
      idDocumentUrl?: string;
      idDocumentBackUrl?: string;
      address?: string;
      city?: string;
      state?: string;
      nationality?: string;
      dietaryPreferences?: string;
      hospitalityPreferences?: string;
    };
  }) => CRMBooking;
  /** Void one bill line (a reason is required; managers: own lines within 30 min, admins: any). */
  voidFolioCharge: (folioId: string, chargeId: string, reason: string) => void;
  /** Set the bill discount (reason required; managers up to 10% or ₹1,000). */
  setFolioDiscount: (folioId: string, amount: number, reason: string) => void;
  /** Manager: pay back a credit owed to the guest (signed, server-stamped). */
  recordFolioRefund: (folioId: string, refund: { amount: number; paymentMethod: PaymentMethod; notes?: string; signOffConfirmed: boolean }) => void;
  /** Cancel a booking or mark a no-show (server: voids room charges, keeps advances as credit). */
  cancelBooking: (bookingId: string, reason: string, noShow?: boolean) => Promise<boolean>;
  /** Admin: amend a booking's dates, room, meal plan, guests or rate (server re-checks rooms and updates the bill). */
  amendBooking: (bookingId: string, changes: BookingAmendmentInput) => Promise<boolean>;
  /** Admin: delete a booking made by mistake (refused once payments are recorded or the guest is in-house). */
  deleteBookingAdmin: (bookingId: string, reason: string) => Promise<boolean>;
  /** Admin: enter a stay that started before today (reason required; audited; nothing is sent to the guest). */
  createBackdatedBooking: (input: BackdatedBookingInput) => Promise<CRMBooking | null>;
  /** Website requests: record a signed advance before a room is assigned. */
  recordWebAdvance: (webBookingId: string, payment: { amount: number; paymentMethod: PaymentMethod; transactionReference?: string; signOffConfirmed: boolean }) => Promise<boolean>;
  /** Manager: record a signed advance (or part payment) on an existing desk booking's bill. Server op. */
  recordBookingAdvance: (
    bookingId: string,
    payment: { amount: number; paymentMethod: PaymentMethod; transactionReference?: string; note?: string; signOffConfirmed: boolean }
  ) => Promise<boolean>;
  /** Room holds (rooms kept off sale for some nights; stored as roomBlocks). */
  roomBlocks: RoomBlock[];
  /** Hold one or more rooms (all or nothing). releaseAfterHours null = until released. */
  addRoomHold: (hold: { roomIds: string[]; fromDate: string; toDate: string; reason?: string; guestName?: string; guestPhone?: string; releaseAfterHours: number | null }) => Promise<RoomBlock[] | null>;
  extendRoomHold: (holdId: string, change: { hours?: number; untilReleased?: boolean; group?: boolean }) => Promise<boolean>;
  releaseRoomHold: (holdId: string, group?: boolean) => Promise<boolean>;
  /** Check-in through the server's check-in rules (date, room, in-house guest, ID). */
  checkInBooking: (
    bookingId: string,
    details?: {
      idType?: string;
      idNumber?: string;
      idDocumentUrl?: string;
      idDocumentBackUrl?: string;
      adultsCount?: number;
      childrenCount?: number;
      /** Admin only: when the guest actually arrived, if earlier than now (ISO). */
      checkedInAt?: string;
      backdateReason?: string;
    }
  ) => Promise<boolean>;
  /** Can all these rooms be booked for these dates? Returns one message per problem (empty = fine). */
  checkGroupRooms: (input: { roomIds: string[]; checkInDate: string; checkOutDate: string; fromHoldIds?: string[]; checkInNow?: boolean }) => Promise<{ roomId: string; message: string }[] | null | 'unavailable'>;
  /** The shareable booking-voucher link (absolute URL) for a booking and its group. */
  /**
   * The booking voucher link. For a group it waits (up to ~90 s) until the server holds every
   * room, reporting progress, so a voucher never goes out with rooms missing.
   */
  getVoucherLink: (bookingId: string, opts?: { onProgress?: (saved: number, expected: number) => void }) => Promise<string | null>;
  /**
   * Managers: adds food, a transfer, a rental or a celebration to a guest's bill. Placed
   * through the guest ordering path and priced on the server; resolves the charged amount,
   * or null if nothing was added.
   */
  addDeskItem: (input: DeskItemInput) => Promise<number | null>;
  updateBookingGuestDetails: (
    bookingId: string,
    guestUpdates: Partial<Guest>,
    bookingUpdates?: Partial<CRMBooking>
  ) => void;
  updateBookingDocumentStatus: (
    bookingId: string,
    status: 'pending' | 'submitted' | 'verified'
  ) => void;

  // Menu Management CRUD (In-Room Dining)
  addMenuItem: (item: Omit<MenuItem, 'id'>) => MenuItem;
  updateMenuItem: (id: string, updates: Partial<MenuItem>) => void;
  deleteMenuItem: (id: string) => void;

  // Travel & Add-ons CRUD
  addTransferRoute: (route: Omit<TransferRoute, 'id'>) => TransferRoute;
  updateTransferRoute: (id: string, updates: Partial<TransferRoute>) => void;
  deleteTransferRoute: (id: string) => void;
  addRentalVehicle: (vehicle: Omit<RentalVehicle, 'id'>) => RentalVehicle;
  updateRentalVehicle: (id: string, updates: Partial<RentalVehicle>) => void;
  deleteRentalVehicle: (id: string) => void;

  // Seasonal Pricing & Dynamic Tariffs
  addSeasonalRange: (range: Omit<SeasonalDateRange, 'id'>) => SeasonalDateRange;
  updateSeasonalRange: (id: string, updates: Partial<SeasonalDateRange>) => Promise<boolean>;
  deleteSeasonalRange: (id: string) => Promise<boolean>;
  /** Saves to the server first; resolves true only when the live site will see the change. */
  updateRoomTariffs: (roomId: string, tariffs: RoomSeasonalTariffs) => Promise<boolean>;
  /** Canonical engine (same as website & server). Returns null when the stay cannot be priced. */
  calculateDynamicTariff: (
    roomId: string,
    checkIn: string,
    checkOut: string,
    mealPlan?: MealPlan,
    adultsCount?: number,
    childrenCount?: number,
    childAges?: number[]
  ) => DynamicTariffResult | null;
  getSeasonForDate: (dateStr: string) => {
    seasonType: 'season' | 'off_season' | 'regular';
    seasonName: string;
  };
  calculateDynamicTransferRate: (
    route: TransferRoute,
    dateStr: string,
    tier: 'wagonr' | 'sedan' | 'suv'
  ) => {
    rate: number;
    baseRate: number;
    seasonType: 'season' | 'off_season' | 'regular';
    seasonName: string;
    isSurgeApplied: boolean;
  };
  calculateDynamicRentalRate: (
    vehicle: RentalVehicle,
    startDateStr: string,
    endDateStr?: string
  ) => {
    totalRate: number;
    days: number;
    dailyAvgRate: number;
    breakdown: { date: string; rate: number; seasonType: 'season' | 'off_season' | 'regular'; seasonName: string }[];
  };

  // Staff User Management (Admin Managed)
  staffAccounts: StaffAccount[];
  currentUser: StaffAccount | null;
  setCurrentUser: (user: StaffAccount | null) => void;
  addStaffAccount: (account: Omit<StaffAccount, 'id' | 'createdAt'>) => Promise<StaffAccount>;
  updateStaffAccount: (id: string, updates: Partial<StaffAccount>) => Promise<void>;
  deleteStaffAccount: (id: string) => Promise<{ success: boolean; error?: string }>;
  authenticateStaff: (identifier: string, password: string) => Promise<{ success: boolean; user?: StaffAccount; error?: string }>;
  /** 'checking' until the server has said whether a staff member is signed in. */
  authStatus: 'checking' | 'signed_in' | 'signed_out';
  signOut: () => Promise<void>;
  changeOwnPassword: (currentPassword: string, newPassword: string) => Promise<{ success: boolean; error?: string }>;

  // Fresh Start / Operational Data Reset
  resetAllOperationalData: () => void;
}

// Folio arithmetic (incl. GST) is shared with the server.
export { recalculateFolioTotals };
export type { NewExpenseInput };

const CRMContext = createContext<CRMContextType | undefined>(undefined);

export function CRMProvider({ children }: { children: React.ReactNode }) {
  const [role, setRoleState] = useState<StaffRole>('admin');
  const [rooms, setRooms] = useState<PhysicalRoom[]>([]);
  const [bookings, setBookings] = useState<CRMBooking[]>([]);
  const [folios, setFolios] = useState<GuestFolio[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [foodOrders, setFoodOrders] = useState<FoodOrder[]>([]);
  const [dispatchRequests, setDispatchRequests] = useState<TransportRequest[]>([]);
  const [housekeepingTasks, setHousekeepingTasks] = useState<HousekeepingTask[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [roomBlocks, setRoomBlocks] = useState<RoomBlock[]>([]);
  const [transferRoutes, setTransferRoutes] = useState<TransferRoute[]>([]);
  const [rentalVehicles, setRentalVehicles] = useState<RentalVehicle[]>([]);
  // Live pricing data: always loaded from the server (GET /api/tariffs); never seeded or cached locally.
  const [seasonalDateRanges, setSeasonalDateRanges] = useState<SeasonalDateRange[]>([]);
  const [roomTariffs, setRoomTariffs] = useState<Record<string, RoomSeasonalTariffs>>({});
  const [tariffsStatus, setTariffsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [gstConfig, setGstConfig] = useState<GstConfig>(DEFAULT_GST_CONFIG);
  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>([]);
  const [currentUser, setCurrentUserState] = useState<StaffAccount | null>(null);
  const [authStatus, setAuthStatus] = useState<'checking' | 'signed_in' | 'signed_out'>('checking');
  const [managerActivityLogs, setManagerActivityLogs] = useState<ManagerActivityLog[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);

  // Folio maths always uses the live GST rules (GST may be switched off).
  const gstConfigRef = useRef<GstConfig>(gstConfig);
  gstConfigRef.current = gstConfig;
  const recalcFolio = (folio: GuestFolio, charges: FolioCharge[], payments?: FolioPayment[], cfg?: GstConfig) =>
    recalculateFolioTotals(folio, charges, payments ?? folio.payments, cfg ?? gstConfigRef.current);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToast({ id, message, type });
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 4000);
  }, []);

  // =========================================================================
  // Server sync engine
  // -------------------------------------------------------------------------
  // The server (Postgres) is the only source of truth. Staff devices load the
  // working set from /api/crm/state, and every local change is diffed record by
  // record and sent to /api/crm/mutate (permission-checked and audited there).
  // The server's copy of each saved record is applied back to state, and state is
  // refreshed every few seconds so all devices stay in step. Guests (QR concierge,
  // portal) never write these collections; they use the guest APIs instead.
  // =========================================================================
  const isStaffRef = useRef(false);
  const pendingOpsRef = useRef(0);
  const lastFlushDoneRef = useRef(0);
  const opQueueRef = useRef<ClientSyncOp[]>([]);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryNoticeShownRef = useRef(false);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const settersRef = useRef<Record<SyncCollectionName, React.Dispatch<React.SetStateAction<any[]>>>>({
    physicalRooms: setRooms as React.Dispatch<React.SetStateAction<any[]>>,
    crmBookings: setBookings as React.Dispatch<React.SetStateAction<any[]>>,
    folios: setFolios as React.Dispatch<React.SetStateAction<any[]>>,
    foodOrders: setFoodOrders as React.Dispatch<React.SetStateAction<any[]>>,
    dispatchRequests: setDispatchRequests as React.Dispatch<React.SetStateAction<any[]>>,
    housekeepingTasks: setHousekeepingTasks as React.Dispatch<React.SetStateAction<any[]>>,
    expenses: setExpenses as React.Dispatch<React.SetStateAction<any[]>>,
    menuItems: setMenuItems as React.Dispatch<React.SetStateAction<any[]>>,
    transferRoutes: setTransferRoutes as React.Dispatch<React.SetStateAction<any[]>>,
    rentalVehicles: setRentalVehicles as React.Dispatch<React.SetStateAction<any[]>>,
    activityLogs: setManagerActivityLogs as React.Dispatch<React.SetStateAction<any[]>>,
    roomBlocks: setRoomBlocks as React.Dispatch<React.SetStateAction<any[]>>,
  });

  /** Puts the server's copy of a record into state (no sync back). */
  const applyServerRecord = useCallback((collection: SyncCollectionName, id: string, record: unknown, deleted?: boolean) => {
    const setter = settersRef.current[collection];
    if (!setter) return;
    setter((prev: any[]) => {
      if (deleted) return prev.filter((x) => x.id !== id);
      const exists = prev.some((x) => x.id === id);
      return exists ? prev.map((x) => (x.id === id ? record : x)) : [record, ...prev];
    });
  }, []);

  const applyState = useCallback((state: Record<string, any>) => {
    if (Array.isArray(state.physicalRooms)) setRooms(state.physicalRooms);
    if (Array.isArray(state.crmBookings)) setBookings(state.crmBookings);
    if (Array.isArray(state.folios)) setFolios(state.folios);
    if (Array.isArray(state.foodOrders)) setFoodOrders(state.foodOrders);
    if (Array.isArray(state.dispatchRequests)) setDispatchRequests(state.dispatchRequests);
    if (Array.isArray(state.housekeepingTasks)) setHousekeepingTasks(state.housekeepingTasks);
    if (Array.isArray(state.expenses)) setExpenses(state.expenses);
    if (Array.isArray(state.menuItems)) setMenuItems(state.menuItems);
    if (Array.isArray(state.transferRoutes)) setTransferRoutes(state.transferRoutes);
    if (Array.isArray(state.rentalVehicles)) setRentalVehicles(state.rentalVehicles);
    if (Array.isArray(state.activityLogs)) setManagerActivityLogs(state.activityLogs);
    if (Array.isArray(state.roomBlocks)) setRoomBlocks(state.roomBlocks);
    if (state.tariffs && Array.isArray(state.seasonalDateRanges)) {
      setRoomTariffs(state.tariffs);
      setSeasonalDateRanges(state.seasonalDateRanges);
      setTariffsStatus('ready');
    }
  }, []);

  const handleSignedOut = useCallback(() => {
    isStaffRef.current = false;
    setCurrentUserState(null);
    setAuthStatus('signed_out');
    setBookings([]);
    setFolios([]);
    setFoodOrders([]);
    setDispatchRequests([]);
    setHousekeepingTasks([]);
    setExpenses([]);
    setManagerActivityLogs([]);
    setStaffAccounts([]);
  }, []);

  const refreshState = useCallback(async () => {
    if (!isStaffRef.current) return;
    const startedAt = Date.now();
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      const res = await fetch('/api/crm/state', { cache: 'no-store', signal: ctrl.signal }).finally(() => clearTimeout(timer));
      if (res.status === 401) {
        handleSignedOut();
        return;
      }
      const json = await res.json().catch(() => null);
      // Ignore a snapshot that was requested before our last save finished: it is older than
      // what is on screen and would briefly undo the save (and a next edit could build on it).
      if (res.ok && json?.success && json.state && pendingOpsRef.current === 0 && startedAt >= lastFlushDoneRef.current) applyState(json.state);
    } catch {
      // offline: keep what we have; the next poll retries
    }
  }, [applyState, handleSignedOut]);

  const flushOps = useCallback(async () => {
    flushTimerRef.current = null;
    lastFlushDoneRef.current = Date.now() + 60_000; // a save is in flight: ignore any snapshot started before it ends
    const raw = opQueueRef.current.splice(0);
    if (raw.length === 0) return;
    // Last change per record wins (state updaters can run twice in development)
    const latest = new Map<string, ClientSyncOp>();
    for (const op of raw) latest.set(`${op.collection}:${op.id}`, op);
    const ops = Array.from(latest.values());

    pendingOpsRef.current += 1;
    let firstError: string | null = null;
    // Batches that never reached the server (offline, timeout, 5xx) are kept and retried,
    // not dropped. Batches the server refused for a rule are not retried.
    const unsent: ClientSyncOp[] = [];
    // A booking save is heavy on the server (inventory lock, availability check, ID photos), so
    // a request carries at most two: a group of rooms is never cut short by a request time or
    // size limit (which left some rooms of a group unsaved for a while).
    const batches: ClientSyncOp[][] = [];
    let current: ClientSyncOp[] = [];
    let heavy = 0;
    for (const op of ops) {
      const isHeavy = op.collection === 'crmBookings';
      if (current.length >= 50 || (isHeavy && heavy >= 2)) {
        batches.push(current);
        current = [];
        heavy = 0;
      }
      current.push(op);
      if (isHeavy) heavy += 1;
    }
    if (current.length > 0) batches.push(current);
    let i = 0;
    try {
      for (; i < batches.length; i += 1) {
        const batch = batches[i];
        const res = await fetch('/api/crm/mutate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ops: batch }),
        });
        const json = await res.json().catch(() => null);
        if (res.status === 401) {
          firstError = 'Your session has expired. Please sign in again; the last change was not saved.';
          handleSignedOut();
          break;
        }
        if (res.status >= 500 || res.status === 408 || res.status === 429) {
          unsent.push(...batch);
          continue;
        }
        if (!res.ok || !json?.success) {
          firstError = json?.error || (res.status === 413 ? 'That upload is too large to save.' : 'Could not save to the server.');
          continue;
        }
        for (const r of json.results as { collection: SyncCollectionName; id: string; ok: boolean; record?: unknown; deleted?: boolean; error?: string }[]) {
          if (r.ok) applyServerRecord(r.collection, r.id, r.record, r.deleted);
          else if (!firstError) firstError = r.error || 'A change could not be saved.';
        }
      }
    } catch {
      unsent.push(...batches.slice(i).flat()); // network failure: this batch and every later one
    } finally {
      pendingOpsRef.current -= 1;
      lastFlushDoneRef.current = Date.now();
    }
    if (unsent.length > 0) {
      // Put them back ahead of newer changes; a newer change to the same record wins.
      const queuedKeys = new Set(opQueueRef.current.map((op) => `${op.collection}:${op.id}`));
      opQueueRef.current.unshift(...unsent.filter((op) => !queuedKeys.has(`${op.collection}:${op.id}`)));
      lastFlushDoneRef.current = Date.now() + 60_000; // keep polls from overwriting the unsaved change
      if (!retryNoticeShownRef.current) {
        retryNoticeShownRef.current = true;
        showToastRef.current('No connection. Your change is kept on this device and will be saved when the connection returns. Keep this tab open.', 'error');
      }
      if (!flushTimerRef.current) flushTimerRef.current = setTimeout(() => void flushOps(), 15_000);
    } else if (retryNoticeShownRef.current) {
      retryNoticeShownRef.current = false;
      showToastRef.current('Back online. Your changes are saved.');
    }
    if (firstError) {
      showToastRef.current(firstError, 'error');
      await refreshState(); // put the screen back in step with what was actually saved
    }
  }, [applyServerRecord, handleSignedOut, refreshState]);

  // Save anything still queued as soon as the connection returns.
  useEffect(() => {
    const onOnline = () => {
      if (opQueueRef.current.length === 0) return;
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      flushTimerRef.current = setTimeout(() => void flushOps(), 0);
    };
    // Warn before closing the tab while a change has not reached the server yet.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (opQueueRef.current.length === 0 && pendingOpsRef.current === 0) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [flushOps]);

  /** Diffs a collection before/after a local change and queues the record-level writes. */
  const queueSync = useCallback(
    (collection: SyncCollectionName, prev: { id: string }[], next: { id: string }[]) => {
      if (!isStaffRef.current) return;
      const before = new Map(prev.map((r) => [r.id, r]));
      const after = new Map(next.map((r) => [r.id, r]));
      after.forEach((rec, id) => {
        const old = before.get(id);
        if (!old || JSON.stringify(old) !== JSON.stringify(rec)) {
          opQueueRef.current.push({ collection, op: 'upsert', id, record: rec as unknown as Record<string, unknown> });
        }
      });
      before.forEach((_rec, id) => {
        if (!after.has(id)) opQueueRef.current.push({ collection, op: 'delete', id });
      });
      if (opQueueRef.current.length > 0 && !flushTimerRef.current) {
        flushTimerRef.current = setTimeout(() => void flushOps(), 0);
      }
    },
    [flushOps]
  );

  /** Public catalogue for guest devices (menu, transfers, rentals, room list). */
  const loadPublicCatalog = useCallback(async () => {
    try {
      const [addonsRes, roomsRes] = await Promise.all([
        fetch('/api/addons', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
        fetch('/api/physical-rooms', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
      ]);
      if (addonsRes?.success && addonsRes.data) {
        if (Array.isArray(addonsRes.data.menuItems)) setMenuItems(addonsRes.data.menuItems);
        if (Array.isArray(addonsRes.data.transferRoutes)) setTransferRoutes(addonsRes.data.transferRoutes);
        if (Array.isArray(addonsRes.data.rentalVehicles)) setRentalVehicles(addonsRes.data.rentalVehicles);
      }
      if (roomsRes?.success && Array.isArray(roomsRes.data)) setRooms(roomsRes.data);
    } catch {}
  }, []);

  const loadStaffAccounts = useCallback(async () => {
    try {
      const res = await fetch('/api/staff', { cache: 'no-store', signal: AbortSignal.timeout(20000) });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.staff)) setStaffAccounts(json.staff);
    } catch {}
  }, []);

  const startStaffSession = useCallback(
    async (user: StaffAccount) => {
      // Load the staff working set BEFORE showing the staff screens, so they never render
      // with the public (partial) room list a signed-out visitor gets.
      isStaffRef.current = !user.mustChangePassword;
      // Never leave the screen on "Verifying credentials" if the server is slow: show the
      // staff screens after at most 15 s; the 8 s refresh fills in anything still missing.
      if (!user.mustChangePassword) {
        await Promise.race([refreshState(), new Promise<void>((resolve) => setTimeout(resolve, 15000))]);
      }
      setCurrentUserState(user);
      setRoleState(user.role);
      setAuthStatus('signed_in');
      if (!user.mustChangePassword && user.role === 'admin') void loadStaffAccounts();
    },
    [refreshState, loadStaffAccounts]
  );

  // Initial load: who is signed in? Then load the right data.
  useEffect(() => {
    // The guest stay app (/stay, /s/…) renders its own data on the server. None of the CRM's
    // loading or polling runs there: guests are often on patchy hill-station data. (Links out
    // of the stay app are full page loads, so this provider starts afresh on other pages.)
    if (/^\/(stay|s)(\/|$)/.test(window.location.pathname)) {
      setAuthStatus('signed_out');
      return;
    }
    try {
      // Remove the old insecure session keys. Old front-desk DATA is left in place until an
      // admin moves it to the server (see LegacyDataMigration); only the plain-text passwords
      // in the old staff list are stripped now.
      ['wp_crm_current_user', 'wp_crm_role', 'savera_admin_session', 'homestay_admin_token', 'homestay_admin_user'].forEach((k) =>
        localStorage.removeItem(k)
      );
      const oldStaff = localStorage.getItem('wp_crm_staff_accounts');
      if (oldStaff && oldStaff.includes('"password"')) {
        const list = JSON.parse(oldStaff);
        if (Array.isArray(list)) {
          localStorage.setItem(
            'wp_crm_staff_accounts',
            JSON.stringify(list.map(({ password: _pw, ...rest }: { password?: string }) => rest))
          );
        }
      }
    } catch {}

    let cancelled = false;
    fetchLiveTariffs(true)
      .then((live) => {
        if (cancelled) return;
        setRoomTariffs(live.tariffs);
        setSeasonalDateRanges(live.seasonalDateRanges);
        setGstConfig(live.gstConfig);
        setTariffsStatus('ready');
      })
      .catch(() => !cancelled && setTariffsStatus('error'));
    // Expenses sent from the offline queue (Expense Logger / quick logger) appear at once
    const unsubscribeSaved = onExpenseSaved((exp) => applyServerRecord('expenses', exp.id, exp));
    // Follow every live price / GST change (saved on any device) without a reload
    const unsubscribeLive = subscribeLiveTariffs((live) => {
      if (cancelled) return;
      setRoomTariffs(live.tariffs);
      setSeasonalDateRanges(live.seasonalDateRanges);
      setGstConfig(live.gstConfig);
      setTariffsStatus('ready');
    });

    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then(async (json) => {
        if (cancelled) return;
        if (json?.success && json.user) {
          await startStaffSession(json.user as StaffAccount);
        } else {
          setAuthStatus('signed_out');
          await loadPublicCatalog();
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAuthStatus('signed_out');
        void loadPublicCatalog();
      });

    // Keep every staff device in step (and pick up guest orders, check-ins, alerts)
    const poll = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (pendingOpsRef.current === 0) void refreshState();
    }, 8000);
    const onFocus = () => void refreshState();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      unsubscribeLive();
      unsubscribeSaved();
      clearInterval(poll);
      window.removeEventListener('focus', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Admin-only UI preview of another role's screens (server permissions still follow the account). */
  const setRole = useCallback((newRole: StaffRole) => {
    setRoleState(newRole);
    showToast(`Previewing the ${newRole.replace('_', ' ').toUpperCase()} view`, 'info');
  }, [showToast]);

  const updateRoomStatus = (roomId: string, status: RoomTapeStatus) => {
    setRooms((prev) => {
      const updated = prev.map((r) => (r.id === roomId ? { ...r, currentStatus: status } : r));
      try {
        queueSync('physicalRooms', prev, updated);
      } catch {}
      return updated;
    });
    showToast(`Room status updated to ${status}`);
  };

  const updateGuestPreferences = (
    guestId: string,
    updates: { dietaryPreferences?: string; hospitalityPreferences?: string; idDocumentUrl?: string; phone?: string; fullName?: string }
  ) => {
    setBookings((prev) => {
      const updated = prev.map((b) => {
        if (b.guestId === guestId) {
          return {
            ...b,
            guest: {
              ...b.guest,
              ...updates,
            },
          };
        }
        return b;
      });
      try {
        queueSync('crmBookings', prev, updated);
      } catch {}
      return updated;
    });
    showToast('Guest profile and hospitality preferences saved');
  };

  const toggleHousekeepingCheck = (
    taskId: string,
    checkItem: 'linens_changed' | 'toiletries_restocked' | 'fireplace_prepped' | 'balcony_cleaned'
  ) => {
    setHousekeepingTasks((prev) => {
      const updated = prev.map((task) => {
        if (task.id === taskId) {
          const updatedChecklist = {
            ...task.checklist,
            [checkItem]: !task.checklist[checkItem],
          };
          const allChecked = Object.values(updatedChecklist).every(Boolean);
          return {
            ...task,
            checklist: updatedChecklist,
            status: allChecked ? ('completed' as const) : ('in_progress' as const),
            completedAt: allChecked ? new Date().toISOString() : undefined,
          };
        }
        return task;
      });
      try {
        queueSync('housekeepingTasks', prev, updated);
      } catch {}
      return updated;
    });
  };

  const updateHousekeepingStatus = (taskId: string, status: 'pending' | 'in_progress' | 'inspected' | 'completed') => {
    setHousekeepingTasks((prev) => {
      const updated = prev.map((task) => {
        if (task.id === taskId) {
          return {
            ...task,
            status,
            completedAt: status === 'completed' ? new Date().toISOString() : undefined,
          };
        }
        return task;
      });
      try {
        queueSync('housekeepingTasks', prev, updated);
      } catch {}
      return updated;
    });
    showToast(`Housekeeping task marked as ${status}`);
  };

  // Add line charge to a folio and recalculate totals
  const addFolioCharge = (folioId: string, chargeData: Omit<FolioCharge, 'id' | 'postedAt'>) => {
    const newCharge: FolioCharge = {
      ...chargeData,
      id: `chg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      postedAt: new Date().toISOString(),
    };

    setFolios((prev) => {
      const updated = prev.map((folio) => {
        if (folio.id === folioId) {
          return recalcFolio(folio, [newCharge, ...folio.charges]);
        }
        return folio;
      });

      try {
        queueSync('folios', prev, updated);
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const addFolioPayment = (folioId: string, paymentData: Omit<FolioPayment, 'id' | 'collectedAt'>) => {
    // Collections are recorded by managers only, with their sign-off (the server enforces this too).
    if (currentUser?.role !== 'manager') {
      showToast('Only a manager account can record a collection.', 'error');
      return;
    }
    if (paymentData.signOffConfirmed !== true) {
      showToast('Please tick the confirmation to sign this collection.', 'error');
      return;
    }
    const newPayment: FolioPayment = {
      ...paymentData,
      id: `pay-${newId()}`,
      collectedAt: new Date().toISOString(),
      collectedById: currentUser.id,
      collectedByName: currentUser.fullName,
    };

    setFolios((prev) => {
      const updated = prev.map((folio) => {
        if (folio.id === folioId) {
          const payments = [newPayment, ...folio.payments];
          return recalcFolio(folio, folio.charges, payments);
        }
        return folio;
      });

      try {
        queueSync('folios', prev, updated);
      } catch {
        // ignore
      }
      return updated;
    });

    showToast(`Payment of ₹${paymentData.amount.toLocaleString('en-IN')} recorded successfully`);
  };

  const voidFolioPayment = (folioId: string, paymentId: string, reason: string) => {
    if (currentUser?.role !== 'admin') {
      showToast('Only an admin can void a collection.', 'error');
      return;
    }
    if (reason.trim().length < 3) {
      showToast('Please give a reason for voiding this collection.', 'error');
      return;
    }
    setFolios((prev) => {
      const updated = prev.map((f) =>
        f.id === folioId
          ? recalcFolio(
              f,
              f.charges,
              f.payments.map((p) => (p.id === paymentId ? { ...p, voidedAt: new Date().toISOString(), voidReason: reason.trim() } : p))
            )
          : f
      );
      try {
        queueSync('folios', prev, updated);
      } catch {}
      return updated;
    });
    showToast('Collection voided. It no longer counts towards the bill or the manager’s cash.');
  };

  const settleFolio = (folioId: string, paymentMethod: PaymentMethod, notes?: string) => {
    const targetFolio = folios.find((f) => f.id === folioId);
    if (!targetFolio) return;
    if (currentUser?.role !== 'manager') {
      showToast('Only a manager account can record a collection.', 'error');
      return;
    }

    if (targetFolio.balanceDue > 0) {
      addFolioPayment(folioId, {
        folioId,
        amount: targetFolio.balanceDue,
        paymentMethod,
        receiptNotes: notes || 'Folio check-out final settlement',
        signOffConfirmed: true,
      });
    }

    setFolios((prev) => {
      const updated = prev.map((f) => {
        if (f.id !== folioId) return f;
        const next = recalculateFolioTotals(f, f.charges);
        return next.status === 'settled' ? { ...next, settledAt: new Date().toISOString() } : next;
      });
      try {
        queueSync('folios', prev, updated);
      } catch {}
      return updated;
    });
    showToast(`Folio #${targetFolio.folioNumber} settled in full.`);
  };

  const updateFolio = (folioId: string, change: (f: GuestFolio) => GuestFolio) => {
    setFolios((prev) => {
      const updated = prev.map((f) => (f.id === folioId ? change(f) : f));
      try {
        queueSync('folios', prev, updated);
      } catch {}
      return updated;
    });
  };

  const voidFolioCharge = (folioId: string, chargeId: string, reason: string) => {
    if (reason.trim().length < 3) {
      showToast('Please give a reason for voiding this line.', 'error');
      return;
    }
    updateFolio(folioId, (f) =>
      recalcFolio(
        f,
        f.charges.map((c) => (c.id === chargeId ? { ...c, chargeStatus: 'void' as const, voidReason: reason.trim() } : c))
      )
    );
  };

  const setFolioDiscount = (folioId: string, amount: number, reason: string) => {
    if (amount > 0 && reason.trim().length < 3) {
      showToast('Please give a reason for the discount.', 'error');
      return;
    }
    updateFolio(folioId, (f) => recalcFolio({ ...f, discountAmount: Math.max(0, amount), discountReason: reason.trim() || undefined }, f.charges));
  };

  const recordFolioRefund = (folioId: string, refund: { amount: number; paymentMethod: PaymentMethod; notes?: string; signOffConfirmed: boolean }) => {
    if (currentUser?.role !== 'manager') {
      showToast('Only a manager account can record a refund.', 'error');
      return;
    }
    if (!refund.signOffConfirmed) {
      showToast('Tick the confirmation to sign this refund.', 'error');
      return;
    }
    updateFolio(folioId, (f) =>
      recalcFolio(f, f.charges, [
        {
          id: `pay-${newId()}`,
          folioId,
          kind: 'refund',
          amount: refund.amount,
          paymentMethod: refund.paymentMethod,
          receiptNotes: refund.notes || 'Refund of credit to guest',
          collectedAt: new Date().toISOString(),
          signOffConfirmed: true,
        },
        ...f.payments,
      ])
    );
    showToast(`Refund of ₹${refund.amount.toLocaleString('en-IN')} recorded and signed.`);
  };

  const postJson = async (url: string, body: unknown): Promise<{ ok: boolean; json: any }> => {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Could not save. Please try again.', 'error');
        return { ok: false, json };
      }
      return { ok: true, json };
    } catch {
      showToast('You appear to be offline. Nothing was changed.', 'error');
      return { ok: false, json: null };
    }
  };

  const cancelBooking = async (bookingId: string, reason: string, noShow = false): Promise<boolean> => {
    const { ok, json } = await postJson('/api/bookings/cancel', { bookingId, reason, noShow });
    if (!ok) return false;
    if (json.booking) applyServerRecord('crmBookings', json.booking.id, json.booking);
    if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
    showToast(noShow ? 'Marked as no-show. Room charges voided; any advance is shown as a credit.' : 'Booking cancelled. Room charges voided; any advance is shown as a credit.');
    return true;
  };

  const recordWebAdvance = async (
    webBookingId: string,
    payment: { amount: number; paymentMethod: PaymentMethod; transactionReference?: string; signOffConfirmed: boolean }
  ): Promise<boolean> => {
    const { ok, json } = await postJson('/api/bookings/advance', { bookingId: webBookingId, ...payment });
    if (!ok) return false;
    if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
    showToast(`Advance of ₹${payment.amount.toLocaleString('en-IN')} recorded and signed. It moves to the room bill when a room is assigned.`);
    return true;
  };

  const recordBookingAdvance: CRMContextType['recordBookingAdvance'] = async (bookingId, payment) => {
    const { ok, json } = await postJson(`/api/bookings/${encodeURIComponent(bookingId)}/advance`, payment);
    if (!ok) return false;
    if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
    if (json.activity) applyServerRecord('activityLogs', json.activity.id, json.activity);
    showToast(`₹${payment.amount.toLocaleString('en-IN')} recorded on the bill and signed. It is in your cash book.`);
    return true;
  };

  const requestJson = async (method: 'PATCH' | 'DELETE', url: string, body?: unknown): Promise<{ ok: boolean; json: any }> => {
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Could not save. Please try again.', 'error');
        return { ok: false, json };
      }
      return { ok: true, json };
    } catch {
      showToast('You appear to be offline. Nothing was changed.', 'error');
      return { ok: false, json: null };
    }
  };

  const amendBooking: CRMContextType['amendBooking'] = async (bookingId, changes) => {
    const { ok, json } = await requestJson('PATCH', `/api/bookings/${encodeURIComponent(bookingId)}`, changes);
    if (!ok) return false;
    if (json.booking) applyServerRecord('crmBookings', json.booking.id, json.booking);
    if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
    showToast(`Booking amended. The bill has been updated to match.${closedDaysNote(json)}`);
    return true;
  };

  const deleteBookingAdmin: CRMContextType['deleteBookingAdmin'] = async (bookingId, reason) => {
    const { ok, json } = await requestJson('DELETE', `/api/bookings/${encodeURIComponent(bookingId)}`, { reason });
    if (!ok) return false;
    applyServerRecord('crmBookings', bookingId, null, true);
    if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
    showToast(`Booking deleted. Its bill was voided; the record and your reason are kept in the audit log.${closedDaysNote(json)}`);
    return true;
  };

  const createBackdatedBooking: CRMContextType['createBackdatedBooking'] = async (input) => {
    const { ok, json } = await postJson('/api/bookings/backdated', input);
    if (!ok || !json.booking) return null;
    applyServerRecord('crmBookings', json.booking.id, json.booking);
    if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
    if (json.booking.bookingStatus === 'checked_in') {
      setRooms((prev) => prev.map((r) => (r.id === json.booking.roomId ? { ...r, currentStatus: 'checked_in' as const } : r)));
    }
    showToast(`Past stay ${json.booking.bookingReference} entered (Room ${json.booking.roomNumber}). No message was sent to the guest.${closedDaysNote(json)}`);
    return json.booking as CRMBooking;
  };

  const addRoomHold: CRMContextType['addRoomHold'] = async (hold) => {
    const { ok, json } = await postJson('/api/room-holds', hold);
    if (!ok) return null;
    const saved: RoomBlock[] = json.holds || [];
    for (const h of saved) applyServerRecord('roomBlocks', h.id, h);
    showToast(`Room${saved.length > 1 ? 's' : ''} ${saved.map((h) => h.roomNumber).join(', ')} on hold ${hold.fromDate} → ${hold.toDate}.`);
    return saved;
  };

  const extendRoomHold: CRMContextType['extendRoomHold'] = async (holdId, change) => {
    const { ok, json } = await requestJson('PATCH', `/api/room-holds/${encodeURIComponent(holdId)}`, change);
    if (!ok) return false;
    for (const h of (json.holds || []) as RoomBlock[]) applyServerRecord('roomBlocks', h.id, h);
    showToast(change.untilReleased ? 'Hold kept until released.' : `Hold extended by ${change.hours} h.`);
    return true;
  };

  const releaseRoomHold: CRMContextType['releaseRoomHold'] = async (holdId, group = false) => {
    const { ok, json } = await requestJson('DELETE', `/api/room-holds/${encodeURIComponent(holdId)}${group ? '?group=1' : ''}`);
    if (!ok) return false;
    for (const id of (json.released || []) as string[]) applyServerRecord('roomBlocks', id, null, true);
    for (const h of (json.ended || []) as RoomBlock[]) applyServerRecord('roomBlocks', h.id, h);
    showToast('Hold released. The room is back on sale.');
    return true;
  };

  const checkInBooking: CRMContextType['checkInBooking'] = async (bookingId, details = {}) => {
    const { ok, json } = await postJson(`/api/bookings/${encodeURIComponent(bookingId)}/checkin`, details);
    if (!ok) return false;
    if (json.booking) applyServerRecord('crmBookings', json.booking.id, json.booking);
    if (json.room) applyServerRecord('physicalRooms', json.room.id, json.room);
    if (json.activityLog) applyServerRecord('activityLogs', json.activityLog.id, json.activityLog);
    showToast(`Room ${json.booking?.roomNumber ?? ''} (${json.booking?.guest?.fullName || 'guest'}) checked in.`);
    return true;
  };

  /**
   * Group pre-check. A server or network failure returns 'unavailable' (no toast): the caller
   * then saves room by room, and each save is still checked by the server.
   */
  const checkGroupRooms: CRMContextType['checkGroupRooms'] = async (input) => {
    try {
      const res = await fetch('/api/bookings/group-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      const json = await res.json().catch(() => null);
      if (res.status >= 500 || res.status === 408 || res.status === 429) return 'unavailable';
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Could not check the rooms. Please try again.', 'error');
        return null;
      }
      return json.problems || [];
    } catch {
      return 'unavailable';
    }
  };

  const getVoucherLink: CRMContextType['getVoucherLink'] = async (bookingId, opts = {}) => {
    const deadline = Date.now() + 90_000;
    for (;;) {
      let res: Response;
      let json: any = null;
      try {
        res = await fetch('/api/vouchers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId }) });
        json = await res.json().catch(() => null);
      } catch {
        showToast('You appear to be offline. The voucher link could not be prepared.', 'error');
        return null;
      }
      if (res.ok && json?.success && json.path) return `${typeof window !== 'undefined' ? window.location.origin : ''}${json.path}`;
      if (res.status === 409 && json?.code === 'GROUP_INCOMPLETE') {
        const saved = Number(json.saved) || 0;
        const expected = Number(json.expected) || 1;
        opts.onProgress?.(saved, expected);
        if (Date.now() < deadline) {
          // Rooms still waiting on this device are sent now rather than after the retry delay.
          if (opQueueRef.current.length > 0 && pendingOpsRef.current === 0) {
            if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
            void flushOps();
          }
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        showToast(`Rooms are still being saved (${saved} of ${expected}). Keep this tab open and share the voucher again in a minute.`, 'error');
        return null;
      }
      showToast(json?.error || 'Could not prepare the voucher link. Please try again.', 'error');
      return null;
    }
  };

  const addDeskItem: CRMContextType['addDeskItem'] = async (input) => {
    const { url, body } = deskItemRequest(input);
    const { ok, json } = await postJson(url, body);
    if (!ok) return null;
    if (json.order) applyServerRecord('foodOrders', json.order.id, json.order);
    if (json.request) applyServerRecord('dispatchRequests', json.request.id, json.request);
    if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
    if (json.activity) applyServerRecord('activityLogs', json.activity.id, json.activity);
    const amount = Number(json.order?.totalAmount ?? json.request?.quotedPrice ?? 0);
    const ref = json.order?.orderNumber || json.request?.requestNumber || '';
    showToast(`${ref ? `#${ref}: ` : ''}₹${amount.toLocaleString('en-IN')} added to the bill.`);
    return amount;
  };

  // QR Food Order Creation
  /**
   * In-room dining order (QR concierge / staff). Placed on the server, which prices it
   * from the live menu, posts the folio charge and alerts the front desk.
   */
  const createFoodOrder = async (orderData: Omit<FoodOrder, 'id' | 'orderNumber' | 'createdAt'>): Promise<FoodOrder | null> => {
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'food_order',
          bookingId: orderData.bookingId,
          items: orderData.items.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity, itemNotes: i.itemNotes })),
          notes: orderData.specialInstructions,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json.order) {
        showToast(json?.error || 'Could not place the order. Please try again or call reception.', 'error');
        return null;
      }
      const order = json.order as FoodOrder;
      applyServerRecord('foodOrders', order.id, order);
      if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
      showToast(`Food Order ${order.orderNumber} placed & sent to Manager Approval Gate!`);
      return order;
    } catch {
      showToast('You appear to be offline. The order was not placed.', 'error');
      return null;
    }
  };

  const logManagerActivity = (activity: Omit<ManagerActivityLog, 'id' | 'timestamp'>): ManagerActivityLog => {
    const newEntry: ManagerActivityLog = {
      ...activity,
      id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
    };
    setManagerActivityLogs((prev) => {
      const updated = [newEntry, ...prev]; // never trim here: a trimmed entry would be sent as a delete
      try {
        queueSync('activityLogs', prev, updated);
      } catch {}
      return updated;
    });
    return newEntry;
  };

  const approveFoodOrder = (orderId: string, managerInfo: { id: string; name: string }) => {
    setFoodOrders((prev) => {
      const updated = prev.map((ord) => {
        if (ord.id === orderId) {
          return {
            ...ord,
            status: 'accepted_kitchen' as FoodOrderStatus,
            approvedByManagerId: managerInfo.id,
            approvedByManagerName: managerInfo.name,
            approvedAt: new Date().toISOString(),
          };
        }
        return ord;
      });
      try {
        queueSync('foodOrders', prev, updated);
      } catch {}
      return updated;
    });

    const targetOrder = foodOrders.find((o) => o.id === orderId);
    logManagerActivity({
      managerId: managerInfo.id,
      managerName: managerInfo.name,
      action: 'order_approval',
      bookingId: targetOrder?.bookingId,
      roomNumber: targetOrder?.roomNumber,
      guestName: targetOrder?.guestName,
      amount: targetOrder?.totalAmount,
      notes: `Approved order #${targetOrder?.orderNumber} after inventory stock verification. Released to kitchen.`,
    });


    showToast(`Order approved by ${managerInfo.name} & released to live kitchen orders!`);
  };

  const rejectFoodOrder = (orderId: string, reason: string, managerInfo: { id: string; name: string }) => {
    setFoodOrders((prev) => {
      const updated = prev.map((ord) => {
        if (ord.id === orderId) {
          return {
            ...ord,
            status: 'cancelled' as FoodOrderStatus,
            rejectionReason: reason,
          };
        }
        return ord;
      });
      try {
        queueSync('foodOrders', prev, updated);
      } catch {}
      return updated;
    });

    // Void the pending charge on the folio
    setFolios((prev) => {
      const updated = prev.map((fol) => {
        const hasCharge = fol.charges.some((c) => c.sourceReferenceId === orderId);
        if (!hasCharge) return fol;
        const newCharges = fol.charges.map((c) =>
          c.sourceReferenceId === orderId && c.chargeStatus !== 'void' ? { ...c, chargeStatus: 'void' as const, voidReason: 'Order cancelled' } : c
        );
        return recalcFolio(fol, newCharges);
      });
      try {
        queueSync('folios', prev, updated);
      } catch {}
      return updated;
    });

    const targetOrder = foodOrders.find((o) => o.id === orderId);
    logManagerActivity({
      managerId: managerInfo.id,
      managerName: managerInfo.name,
      action: 'order_rejection',
      bookingId: targetOrder?.bookingId,
      roomNumber: targetOrder?.roomNumber,
      guestName: targetOrder?.guestName,
      amount: targetOrder?.totalAmount,
      notes: `Rejected order #${targetOrder?.orderNumber}. Reason: ${reason}`,
    });


    showToast(`Order rejected and folio charge voided.`);
  };

  const updateFoodOrderStatus = (orderId: string, status: FoodOrderStatus) => {
    setFoodOrders((prev) => {
      const updated = prev.map((ord) => {
        if (ord.id === orderId) {
          return { ...ord, status };
        }
        return ord;
      });
      try {
        queueSync('foodOrders', prev, updated);
      } catch {
        // ignore
      }
      return updated;
    });

    // Notify backend server for real-time sync across all staff tablets

    // If order delivered or accepted, confirm the folio charge to posted; if cancelled, void and recalculate!
    // The server also posts/voids the folio charge when an order's status changes;
    // kitchen accounts only change the order itself.
    if (currentUser?.role === 'kitchen_staff') {
      showToast(`Order status updated to ${status.replace('_', ' ')}`);
      return;
    }
    if (['accepted_kitchen', 'preparing', 'delivered'].includes(status)) {
      setFolios((prev) => {
        const updated = prev.map((fol) => ({
          ...fol,
          charges: fol.charges.map((c) =>
            c.sourceReferenceId === orderId ? { ...c, chargeStatus: 'posted' as const } : c
          ),
        }));
        try {
          queueSync('folios', prev, updated);
        } catch {}
        return updated;
      });
    } else if (status === 'cancelled') {
      setFolios((prev) => {
        const updated = prev.map((fol) => {
          const hasCharge = fol.charges.some((c) => c.sourceReferenceId === orderId);
          if (!hasCharge) return fol;
          const newCharges = fol.charges.map((c) =>
            c.sourceReferenceId === orderId && c.chargeStatus !== 'void' ? { ...c, chargeStatus: 'void' as const, voidReason: 'Order cancelled' } : c
          );
          return recalcFolio(fol, newCharges);
        });
        try {
          queueSync('folios', prev, updated);
        } catch {}
        return updated;
      });
    }

    showToast(`Order status updated to ${status.replace('_', ' ')}`);
  };

  const toggleMenuItemAvailability = (itemId: string) => {
    setMenuItems((prev) => {
      let nextStatus = false;
      const updated = prev.map((item) => {
        if (item.id === itemId) {
          nextStatus = !item.isAvailable;
          return { ...item, isAvailable: nextStatus };
        }
        return item;
      });
      try {
        queueSync('menuItems', prev, updated);
      } catch {}
      const targetItem = prev.find((i) => i.id === itemId);
      showToast(`${targetItem?.name || 'Item'} is now ${nextStatus ? 'IN STOCK' : 'OUT OF STOCK'}`);
      return updated;
    });
  };

  // QR Transport / Dispatch creation
  /** Transfer / rental request (QR concierge / staff), priced and recorded on the server. */
  const createTransportRequest = async (
    requestData: Omit<TransportRequest, 'id' | 'requestNumber' | 'createdAt' | 'homestayCommission'>
  ): Promise<TransportRequest | null> => {
    try {
      const res = await fetch('/api/guest/transport', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: requestData.bookingId,
          serviceType: requestData.serviceType,
          routeId: requestData.routeId,
          vehicleTier: requestData.vehicleTier,
          modifiers: (requestData.selectedModifiers || []).map((m) => m.name),
          rentalVehicleId: requestData.rentalVehicleId,
          pickupDatetime: requestData.pickupDatetime,
          returnDatetime: requestData.returnDatetime,
          pickupLocation: requestData.pickupLocation,
          destinationNotes: requestData.destinationNotes,
          guestContactPhone: requestData.guestContactPhone,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json.request) {
        showToast(json?.error || 'Could not submit the transport request.', 'error');
        return null;
      }
      const request = json.request as TransportRequest;
      applyServerRecord('dispatchRequests', request.id, request);
      if (json.folio) applyServerRecord('folios', json.folio.id, json.folio);
      showToast(`Transport Request ${request.requestNumber} submitted! Awaiting Manager dispatch.`);
      return request;
    } catch {
      showToast('You appear to be offline. The request was not sent.', 'error');
      return null;
    }
  };

  const confirmDispatchRequest = (
    requestId: string,
    details: { assignedDriverName: string; assignedDriverPhone: string; vehiclePlateNumber: string; vendorCost?: number }
  ) => {
    setDispatchRequests((prev) => {
      const updated = prev.map((req) => {
        if (req.id === requestId) {
          const vendorCost = details.vendorCost ?? req.vendorCost;
          const commission = req.quotedPrice - vendorCost;
          return {
            ...req,
            ...details,
            vendorCost,
            homestayCommission: commission,
            dispatchStatus: 'confirmed_dispatched' as DispatchStatus,
            confirmedAt: new Date().toISOString(),
          };
        }
        return req;
      });
      try {
        queueSync('dispatchRequests', prev, updated);
      } catch {
        // ignore
      }
      return updated;
    });

    // Also mark the folio charge as 'posted' and persist to localStorage
    setFolios((prev) => {
      const updated = prev.map((fol) => ({
        ...fol,
        charges: fol.charges.map((c) =>
          c.sourceReferenceId === requestId ? { ...c, chargeStatus: 'posted' as const } : c
        ),
      }));
      try {
        queueSync('folios', prev, updated);
      } catch {}
      return updated;
    });

    showToast('Transport dispatch confirmed and driver details assigned.');
  };

  const cancelDispatchRequest = (requestId: string) => {
    setDispatchRequests((prev) => {
      const updated = prev.map((req) => (req.id === requestId ? { ...req, dispatchStatus: 'cancelled' as DispatchStatus } : req));
      try {
        queueSync('dispatchRequests', prev, updated);
      } catch {}
      return updated;
    });

    // Void charge on folio AND recalculate folio totals so guest is not billed!
    setFolios((prev) => {
      const updated = prev.map((fol) => {
        const hasCharge = fol.charges.some((c) => c.sourceReferenceId === requestId);
        if (!hasCharge) return fol;
        const newCharges = fol.charges.map((c) =>
          c.sourceReferenceId === requestId && c.chargeStatus !== 'void' ? { ...c, chargeStatus: 'void' as const, voidReason: 'Transfer / rental cancelled' } : c
        );
        return recalcFolio(fol, newCharges);
      });
      try {
        queueSync('folios', prev, updated);
      } catch {}
      return updated;
    });

    showToast('Transport request cancelled and folio charge voided.');
  };

  // Expenses: logged by managers (signed, server-stamped), reviewed by admins.
  const addExpense = async (input: NewExpenseInput): Promise<Expense | null> => {
    if (currentUser?.role !== 'manager') {
      showToast('Only a manager account can log an expense.', 'error');
      return null;
    }
    const result = await postExpense({ ...input, id: `exp-${newId()}` });
    if (!result.ok) {
      showToast(result.error, 'error');
      return null;
    }
    applyServerRecord('expenses', result.expense.id, result.expense);
    showToast(`Expense of ₹${result.expense.amount.toLocaleString('en-IN')} signed by ${result.expense.loggedByName}`);
    return result.expense;
  };

  const reviewExpenseRequest = async (expenseId: string, body: Record<string, unknown>, done: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/expenses', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: expenseId, ...body }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Could not update the expense.', 'error');
        return false;
      }
      applyServerRecord('expenses', expenseId, json.expense);
      showToast(done);
      return true;
    } catch {
      showToast('You appear to be offline. Nothing was changed.', 'error');
      return false;
    }
  };

  const approveExpense = (expenseId: string) => reviewExpenseRequest(expenseId, { action: 'approve' }, 'Expense approved.');
  const voidExpense = (expenseId: string, reason: string) =>
    reviewExpenseRequest(expenseId, { action: 'void', reason }, 'Expense voided. It no longer counts in totals.');

  // Check-In and Check-Out actions
  /** Check-in from any screen goes through the server's check-in rules (see checkInBooking). */
  const checkInRoom = (bookingId: string, _managerInfo?: { id: string; name: string }) => {
    void checkInBooking(bookingId);
  };

  const completeCheckoutWithSettlement = (
    bookingId: string,
    checkoutData: {
      paymentMethod: PaymentMethod;
      amountCollected: number;
      transactionReference?: string;
      notes?: string;
      managerId: string;
      managerName: string;
      signOffConfirmed?: boolean;
      checkedOutAt?: string;
      backdateReason?: string;
    }
  ) => {
    const bk = bookings.find((b) => b.id === bookingId);
    // Admin back-dated check-out: recorded at the time the guest left (the server re-checks it).
    const leftAt = currentUser?.role === 'admin' && checkoutData.checkedOutAt && checkoutData.backdateReason?.trim()
      ? { at: checkoutData.checkedOutAt, reason: checkoutData.backdateReason.trim().slice(0, 300) }
      : null;
    if (!bk) return;

    const targetFolio = folioForBooking(folios, bk);

    // 1. If payment collected, add the manager's signed collection
    if (targetFolio && checkoutData.amountCollected > 0) {
      if (currentUser?.role !== 'manager' || checkoutData.signOffConfirmed !== true) {
        showToast('Only a manager can record the collection, with the confirmation ticked.', 'error');
        return;
      }
      addFolioPayment(targetFolio.id, {
        folioId: targetFolio.id,
        amount: checkoutData.amountCollected,
        paymentMethod: checkoutData.paymentMethod,
        transactionReference: checkoutData.transactionReference,
        receiptNotes: checkoutData.notes || `Collected on checkout by ${currentUser.fullName}`,
        signOffConfirmed: true,
      });
    }

    // 2. Recompute the bill. It is settled only when nothing is due and no credit is owed;
    //    a part collection leaves it open as a receivable (the server applies the same rule).
    if (targetFolio) {
      setFolios((prev) => {
        const updated = prev.map((f) => {
          if (f.id !== targetFolio.id) return f;
          const next = recalculateFolioTotals(f, f.charges);
          return next.status === 'settled'
            ? { ...next, settledAt: new Date().toISOString(), settledByName: checkoutData.managerName }
            : next;
        });
        try {
          queueSync('folios', prev, updated);
        } catch {}
        return updated;
      });
    }

    // 3. Mark booking as checked out
    const now = new Date().toISOString();
    const checkedOutAt = leftAt ? leftAt.at : now;
    setBookings((prev) => {
      const updated = prev.map((b) =>
        b.id === bookingId
          ? {
              ...b,
              tapeStatus: 'available' as const,
              bookingStatus: 'checked_out' as const,
              checkedOutAt,
              checkedOutByManagerId: checkoutData.managerId,
              checkedOutByManagerName: checkoutData.managerName,
              ...(checkoutData.notes ? { checkoutNote: checkoutData.notes.slice(0, 300) } : {}),
              ...(leftAt ? { checkOutBackdateReason: leftAt.reason } : {}),
            }
          : b
      );
      try {
        queueSync('crmBookings', prev, updated);
      } catch {}
      return updated;
    });

    // 4. Update room status to available, housekeeping to deep_clean_turnover
    setRooms((prev) => {
      const updated = prev.map((r) =>
        r.id === bk.roomId
          ? { ...r, currentStatus: 'available' as const, housekeeping: 'deep_clean_turnover' as const }
          : r
      );
      try {
        queueSync('physicalRooms', prev, updated);
      } catch {}
      return updated;
    });


    // 5. Create housekeeping turnover task
    const newTask: HousekeepingTask = {
      id: `hk-${Date.now()}`,
      roomId: bk.roomId,
      roomNumber: bk.roomNumber,
      roomName: bk.roomName,
      scheduleDate: now.split('T')[0],
      taskType: 'deep_clean_turnover',
      status: 'pending',
      assignedToName: '',
      priority: 'high',
      checklist: {
        linens_changed: false,
        toiletries_restocked: false,
        fireplace_prepped: false,
        balcony_cleaned: false,
      },
      notes: `Checkout turnover completed by Manager ${checkoutData.managerName}`,
    };

    setHousekeepingTasks((prev) => {
      const updated = [newTask, ...prev];
      try {
        queueSync('housekeepingTasks', prev, updated);
      } catch {}
      return updated;
    });

    // 6. Log manager activity
    logManagerActivity({
      managerId: checkoutData.managerId,
      managerName: checkoutData.managerName,
      action: 'check_out',
      bookingId: bk.id,
      bookingReference: bk.bookingReference,
      roomNumber: bk.roomNumber,
      guestName: bk.guest.fullName,
      amount: checkoutData.amountCollected,
      paymentMethod: checkoutData.paymentMethod,
      notes: `Guest checkout completed. Folio settled. Collected ₹${checkoutData.amountCollected} via ${checkoutData.paymentMethod}. ${
        leftAt ? `Check-out time recorded as ${formatIST(leftAt.at)} by an admin: ${leftAt.reason}. ` : ''
      }${checkoutData.notes || ''}`.trim(),
    });

    showToast(`Room ${bk.roomNumber} (${bk.guest.fullName}) successfully checked out by ${checkoutData.managerName}!`);
  };

  const checkOutRoom = (bookingId: string) => {
    const bk = bookings.find((b) => b.id === bookingId);
    if (!bk) return;

    const mgrId = currentUser?.id || 'staff-1';
    const mgrName = currentUser?.fullName || 'Duty Manager';

    completeCheckoutWithSettlement(bookingId, {
      paymentMethod: 'cash',
      amountCollected: 0,
      managerId: mgrId,
      managerName: mgrName,
      notes: 'Direct checkout without extra balance collection',
    });
  };

  // Manual Booking & Room Assignment with Manual Tariff Overrides
  const createManualBooking = (bookingData: {
    roomId: string;
    checkInDate: string;
    checkOutDate: string;
    roomRatePerNight: number;
    totalRoomAmount?: number;
    mealPlan: MealPlan;
    adultsCount: number;
    childrenCount: number;
    infantsCount?: number;
    extraAdultChargePerNight?: number;
    extraChildChargePerNight?: number;
    status: RoomTapeStatus;
    specialRequests?: string;
    notes?: string;
    isManualRate?: boolean;
    advancePaid?: number;
    advancePaymentMethod?: PaymentMethod;
    /** The manager ticked the sign-off for the advance received. */
    advanceSignOffConfirmed?: boolean;
    /** GST on the room charges (from the shared GST rules); computed here if omitted. */
    gstAmount?: number;
    /** Website request this booking fulfils. */
    sourceBookingId?: string;
    /** Ages of the children (free-child rule). */
    childAges?: number[];
    /** Desk flow and group booking details. */
    deskFlow?: 'walk_in' | 'pre_booking';
    groupId?: string;
    groupSize?: number;
    /** Guest record shared by every room of a group. */
    guestId?: string;
    /** The hold this booking is made from (used up on save). */
    fromHoldBlockId?: string;
    /** No toast (group bookings show one summary). */
    silent?: boolean;
    /** Extra-person charges exactly as the pricing engine worked them out (standard rates). */
    pricedExtras?: { extraAdultsCount: number; extraAdultsCharge: number; extraChildrenCount: number; extraChildrenCharge: number };
    guest: {
      fullName: string;
      phone: string;
      email?: string;
      idType?: string;
      idNumber?: string;
      idDocumentUrl?: string;
      idDocumentBackUrl?: string;
      address?: string;
      city?: string;
      state?: string;
      nationality?: string;
      dietaryPreferences?: string;
      hospitalityPreferences?: string;
    };
  }): CRMBooking => {
    // An advance is a collection: managers only, signed off (the server enforces this too).
    if (bookingData.advancePaid && bookingData.advancePaid > 0 && (currentUser?.role !== 'manager' || !bookingData.advanceSignOffConfirmed)) {
      showToast('The advance was not recorded: only a manager can record a collection, with the confirmation ticked.', 'error');
      bookingData = { ...bookingData, advancePaid: 0, advancePaymentMethod: undefined };
    }
    const room = rooms.find((r) => r.id === bookingData.roomId);
    if (!room) {
      showToast('Please choose a room for this booking.', 'error');
      return null as unknown as CRMBooking;
    }
    const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const guestId = bookingData.guestId || `guest-${uid()}`;
    const bookingId = `bk-${uid()}`;
    const existingRefs = bookings.map((b) => b.bookingReference);
    const bookingReference = generateUniversalBookingId(bookingData.checkInDate, existingRefs);

    // Calculate nights (IST calendar dates)
    const totalNights = Math.max(1, nightsBetween(bookingData.checkInDate, bookingData.checkOutDate) ?? 1);

    // Extra person charges calculation
    // Extra persons: as priced by the engine (adults included per room type, free-child age);
    // for a manual rate, from the room type's settings.
    const tariffs = resolveRoomTariffs(room.id, roomTariffs);
    const includedAdults = tariffs?.baseAdults && tariffs.baseAdults > 0 ? tariffs.baseAdults : 2;
    const priced = bookingData.pricedExtras;
    const extraAdultsCount = priced ? priced.extraAdultsCount : Math.max(0, (bookingData.adultsCount || 2) - includedAdults);
    const extraChildrenCount = priced ? priced.extraChildrenCount : Math.max(0, bookingData.childrenCount || 0);
    const extraAdultRate = bookingData.extraAdultChargePerNight ?? tariffs?.extraAdultRate ?? 0;
    const extraChildRate = bookingData.extraChildChargePerNight ?? tariffs?.extraChildRate ?? 0;
    const extraAdultsTotal = priced ? priced.extraAdultsCharge : extraAdultsCount * extraAdultRate * totalNights;
    const extraChildrenTotal = priced ? priced.extraChildrenCharge : extraChildrenCount * extraChildRate * totalNights;
    const totalExtraCharges = extraAdultsTotal + extraChildrenTotal;

    const baseRoomStayAmount = totalNights * bookingData.roomRatePerNight;
    const totalRoomAmount = bookingData.totalRoomAmount ?? (baseRoomStayAmount + totalExtraCharges);

    const docStatus: 'pending' | 'submitted' =
      bookingData.guest.idDocumentUrl || bookingData.guest.idNumber ? 'submitted' : 'pending';

    const newGuest: Guest = {
      id: guestId,
      fullName: bookingData.guest.fullName || 'Guest',
      phone: bookingData.guest.phone || '',
      email: bookingData.guest.email,
      idType: bookingData.guest.idType || 'Aadhaar Card',
      idNumber: bookingData.guest.idNumber,
      idDocumentUrl: bookingData.guest.idDocumentUrl,
      idDocumentBackUrl: bookingData.guest.idDocumentBackUrl,
      address: bookingData.guest.address,
      city: bookingData.guest.city,
      state: bookingData.guest.state,
      nationality: bookingData.guest.nationality || 'Indian',
      documentStatus: docStatus,
      dietaryPreferences: bookingData.guest.dietaryPreferences,
      hospitalityPreferences: bookingData.guest.hospitalityPreferences,
      whatsappNumber: bookingData.guest.phone ? bookingData.guest.phone.replace(/[^0-9]/g, '') : undefined,
      totalLifetimeStays: 1,
    };

    const newBooking: CRMBooking = {
      id: bookingId,
      bookingReference,
      roomId: room.id,
      roomNumber: room.roomNumber,
      roomName: room.name,
      guestId,
      guest: newGuest,
      checkInDate: bookingData.checkInDate,
      checkOutDate: bookingData.checkOutDate,
      tapeStatus: bookingData.status,
      bookingStatus:
        bookingData.status === 'checked_in'
          ? 'checked_in'
          : bookingData.status === 'hold'
          ? 'hold'
          : 'confirmed',
      mealPlan: bookingData.mealPlan,
      adultsCount: bookingData.adultsCount || 2,
      childrenCount: bookingData.childrenCount || 0,
      infantsCount: bookingData.infantsCount || 0,
      extraAdultsCount,
      extraChildrenCount,
      extraAdultChargePerNight: extraAdultRate,
      extraChildChargePerNight: extraChildRate,
      totalExtraCharges,
      roomRatePerNight: bookingData.roomRatePerNight,
      totalNights,
      totalRoomAmount,
      specialRequests: bookingData.specialRequests,
      isManualRate: bookingData.isManualRate !== false,
      notes: bookingData.notes,
      documentStatus: docStatus,
      advancePaid: bookingData.advancePaid || 0,
      advancePaymentMethod: bookingData.advancePaymentMethod,
      childAges: bookingData.childAges,
      checkedInAt: bookingData.status === 'checked_in' ? new Date().toISOString() : undefined,
      checkedInByManagerId: bookingData.status === 'checked_in' ? currentUser?.id : undefined,
      checkedInByManagerName: bookingData.status === 'checked_in' ? currentUser?.fullName : undefined,
      ...(bookingData.deskFlow ? { deskFlow: bookingData.deskFlow } : {}),
      ...(bookingData.groupId ? { groupId: bookingData.groupId, groupSize: bookingData.groupSize } : {}),
      ...(bookingData.fromHoldBlockId ? { fromHoldBlockId: bookingData.fromHoldBlockId } : {}),
    };

    // Auto-create Folio with itemized stay charges
    const folioId = `fol-${uid()}`;
    const folioNumber = `FOL-${new Date().getFullYear()}-${room.roomNumber}-${uid().slice(0, 4).toUpperCase()}`;
    const chargesList: FolioCharge[] = [];

    // Base Room Charge
    const baseRoomTitle = totalExtraCharges > 0
      ? `Base Stay Tariff: ${room.name} (${totalNights} night${totalNights > 1 ? 's' : ''} @ ₹${bookingData.roomRatePerNight.toLocaleString('en-IN')}/nt)`
      : `Stay Tariff: ${room.name} (${totalNights} night${totalNights > 1 ? 's' : ''} @ ₹${bookingData.roomRatePerNight.toLocaleString('en-IN')}/nt ${bookingData.isManualRate !== false ? '[Manual Rate Override]' : ''})`;

    chargesList.push({
      id: `chg-${Date.now()}-room`,
      folioId,
      category: 'room_tariff',
      chargeStatus: 'posted',
      title: baseRoomTitle,
      amount: totalExtraCharges > 0 ? (totalRoomAmount - totalExtraCharges) : totalRoomAmount,
      sourceReferenceType: 'booking',
      sourceReferenceId: bookingId,
      postedAt: new Date().toISOString(),
    });

    // Extra Adult Surcharge itemization
    if (extraAdultsTotal > 0) {
      chargesList.push({
        id: `chg-${Date.now()}-adult`,
        folioId,
        category: 'room_tariff',
        chargeStatus: 'posted',
        title: `Extra Adult Charge (${extraAdultsCount} guest${extraAdultsCount > 1 ? 's' : ''} × ${totalNights} nt @ ₹${extraAdultRate.toLocaleString('en-IN')}/nt)`,
        amount: extraAdultsTotal,
        sourceReferenceType: 'booking',
        sourceReferenceId: bookingId,
        postedAt: new Date().toISOString(),
      });
    }

    // Extra Child Surcharge itemization
    if (extraChildrenTotal > 0) {
      chargesList.push({
        id: `chg-${Date.now()}-child`,
        folioId,
        category: 'room_tariff',
        chargeStatus: 'posted',
        title: `Extra Child Charge (${extraChildrenCount} child${extraChildrenCount > 1 ? 'ren' : ''} × ${totalNights} nt @ ₹${extraChildRate.toLocaleString('en-IN')}/nt)`,
        amount: extraChildrenTotal,
        sourceReferenceType: 'booking',
        sourceReferenceId: bookingId,
        postedAt: new Date().toISOString(),
      });
    }

    const payments: FolioPayment[] = [];
    if (bookingData.advancePaid && bookingData.advancePaid > 0) {
      payments.push({
        id: `pay-${Date.now()}-adv`,
        folioId,
        amount: bookingData.advancePaid,
        paymentMethod: bookingData.advancePaymentMethod || 'upi',
        receiptNotes: 'Advance deposit on manual booking reservation',
        collectedAt: new Date().toISOString(),
        collectedByName: currentUser?.fullName || 'Duty Manager',
        collectedById: currentUser?.id,
        signOffConfirmed: true,
      });
    }

    // GST on accommodation: per-night slab (₹7,500 line) via the shared rules
    const roomGst = bookingData.gstAmount ?? accommodationGstForTotal(totalRoomAmount, totalNights, gstConfig);
    const taxedCharges = apportionTax(chargesList, roomGst, gstConfig);
    newBooking.gstAmount = roomGst;
    if (bookingData.sourceBookingId) newBooking.sourceBookingId = bookingData.sourceBookingId;

    const initialFolio: GuestFolio = recalcFolio(
      {
        id: folioId,
        bookingId,
        guestId,
        guestName: newGuest.fullName,
        roomNumber: room.roomNumber,
        roomName: room.name,
        folioNumber,
        status: 'open',
        totalRoomCharges: totalRoomAmount,
        totalFbCharges: 0,
        totalAddonCharges: 0,
        totalTax: 0,
        discountAmount: 0,
        netPayable: totalRoomAmount,
        totalPaid: bookingData.advancePaid || 0,
        balanceDue: Math.max(0, totalRoomAmount - (bookingData.advancePaid || 0)),
        charges: taxedCharges,
        payments,
      },
      taxedCharges,
      payments,
      gstConfig
    );

    // A booking made from a hold uses the hold up (the server removes it on save)
    if (bookingData.fromHoldBlockId) {
      const holdId = bookingData.fromHoldBlockId;
      setRoomBlocks((prev) => prev.filter((h) => h.id !== holdId));
    }

    // Update state & persistence
    setBookings((prev) => {
      const updated = [newBooking, ...prev];
      try {
        queueSync('crmBookings', prev, updated);
      } catch {}
      return updated;
    });

    // Sync new reservation to server so guest can immediately log in from mobile device

    setFolios((prev) => {
      const updated = [initialFolio, ...prev];
      try {
        queueSync('folios', prev, updated);
      } catch {}
      return updated;
    });

    // Only a guest who is in the room now changes the room's status (occupancy comes from bookings)
    if (bookingData.status === 'checked_in') {
      setRooms((prev) => {
        const updated = prev.map((r) => (r.id === room.id ? { ...r, currentStatus: 'checked_in' as const } : r));
        try {
          queueSync('physicalRooms', prev, updated);
        } catch {}
        return updated;
      });
    }

    if (!bookingData.silent) showToast(`Manual reservation ${bookingReference} created & assigned to Room ${room.roomNumber}!`);
    return newBooking;
  };

  // Update Guest Details & Document Upload (CRM and Guest self-check-in sync)
  const updateBookingGuestDetails = (
    bookingId: string,
    guestUpdates: Partial<Guest>,
    bookingUpdates?: Partial<CRMBooking>
  ) => {
    setBookings((prev) => {
      const updated = prev.map((b) => {
        if (b.id === bookingId) {
          const updatedDocStatus: 'pending' | 'submitted' | 'verified' =
            guestUpdates.documentStatus ||
            b.documentStatus ||
            (guestUpdates.idDocumentUrl || guestUpdates.idNumber ? 'submitted' : 'pending');

          const updatedGuest: Guest = {
            ...b.guest,
            ...guestUpdates,
            documentStatus: updatedDocStatus,
          };

          return {
            ...b,
            ...bookingUpdates,
            guest: updatedGuest,
            documentStatus: updatedDocStatus,
          };
        }
        return b;
      });

      try {
        queueSync('crmBookings', prev, updated);
        const updatedTarget = updated.find((b) => b.id === bookingId);
        if (updatedTarget) {
        }
      } catch {}
      return updated;
    });

    // Also update folio guestName if name changed
    if (guestUpdates.fullName) {
      setFolios((prev) => {
        const updated = prev.map((fol) =>
          fol.bookingId === bookingId ? { ...fol, guestName: guestUpdates.fullName! } : fol
        );
        try {
          queueSync('folios', prev, updated);
        } catch {}
        return updated;
      });
    }

    showToast('Guest details & documents updated successfully');
  };

  const updateBookingDocumentStatus = (
    bookingId: string,
    status: 'pending' | 'submitted' | 'verified'
  ) => {
    setBookings((prev) => {
      const updated = prev.map((b) => {
        if (b.id === bookingId) {
          return {
            ...b,
            documentStatus: status,
            guest: {
              ...b.guest,
              documentStatus: status,
            },
          };
        }
        return b;
      });
      try {
        queueSync('crmBookings', prev, updated);
        const updatedTarget = updated.find((b) => b.id === bookingId);
        if (updatedTarget) {
        }
      } catch {}
      return updated;
    });
    showToast(`Guest document verification marked as ${status.toUpperCase()}`);
  };

  // Staff Account & Authentication Actions (server-side accounts; nothing secret in the browser)
  const signOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    handleSignedOut();
    void loadPublicCatalog();
  }, [handleSignedOut, loadPublicCatalog]);

  const setCurrentUser = useCallback(
    (user: StaffAccount | null) => {
      if (!user) {
        void signOut();
        return;
      }
      setCurrentUserState(user);
      setRoleState(user.role);
    },
    [signOut]
  );

  const addStaffAccount = async (accountData: Omit<StaffAccount, 'id' | 'createdAt'>): Promise<StaffAccount> => {
    const res = await fetch('/api/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: accountData.email,
        fullName: accountData.fullName,
        phone: accountData.phone || undefined,
        role: accountData.role,
        password: accountData.password,
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      const message = json?.error || 'Could not create the staff account.';
      showToast(message, 'error');
      throw new Error(message);
    }
    const created = json.staff as StaffAccount;
    setStaffAccounts((prev) => [...prev, created]);
    showToast(`Login created for "${created.fullName}" (${created.role.replace('_', ' ').toUpperCase()}). They must set a new password at first sign-in.`);
    return created;
  };

  const updateStaffAccount = async (id: string, updates: Partial<StaffAccount>): Promise<void> => {
    const res = await fetch(`/api/staff/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: updates.fullName,
        email: updates.email,
        phone: updates.phone,
        role: updates.role,
        isActive: updates.isActive,
        newPassword: updates.password || undefined,
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      const message = json?.error || 'Could not update the staff account.';
      showToast(message, 'error');
      throw new Error(message);
    }
    const saved = json.staff as StaffAccount;
    setStaffAccounts((prev) => prev.map((acc) => (acc.id === id ? saved : acc)));
    if (currentUser?.id === id) setCurrentUserState(saved);
    showToast(updates.password ? 'Password reset. The user must choose a new one at next sign-in.' : 'Staff profile updated successfully');
  };

  const deleteStaffAccount = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const target = staffAccounts.find((a) => a.id === id);
    const res = await fetch(`/api/staff/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      const error = json?.error || 'Could not delete the staff account.';
      showToast(error, 'error');
      return { success: false, error };
    }
    setStaffAccounts((prev) => prev.filter((acc) => acc.id !== id));
    showToast(`Account for "${target?.fullName || 'staff member'}" removed`);
    return { success: true };
  };

  const authenticateStaff = useCallback(
    async (identifier: string, password: string): Promise<{ success: boolean; user?: StaffAccount; error?: string }> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: identifier.trim(), password }),
          signal: AbortSignal.timeout(30000),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success || !json.user) {
          return { success: false, error: json?.error || 'Invalid email or password. Please check your credentials.' };
        }
        const user = json.user as StaffAccount;
        await startStaffSession(user);
        if (!user.mustChangePassword) showToast(`Signed in as ${user.fullName} (${user.role.replace('_', ' ').toUpperCase()})`);
        return { success: true, user };
      } catch {
        return { success: false, error: 'Could not reach the server, or it took too long. Please try again.' };
      }
    },
    [startStaffSession, showToast]
  );

  const changeOwnPassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<{ success: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword, newPassword }),
          signal: AbortSignal.timeout(30000),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) return { success: false, error: json?.error || 'Could not change the password.' };
        if (json.user) await startStaffSession(json.user as StaffAccount);
        showToast('Password updated.');
        return { success: true };
      } catch {
        return { success: false, error: 'Could not reach the server.' };
      }
    },
    [startStaffSession, showToast]
  );

  // =========================================================================
  // Menu Management CRUD (In-Room Dining)
  // =========================================================================


  const addMenuItem = (item: Omit<MenuItem, 'id'>): MenuItem => {
    const newItem: MenuItem = { ...item, id: `menu-${Date.now()}` };
    setMenuItems((prev) => {
      const updated = [...prev, newItem];
      try {
        queueSync('menuItems', prev, updated);
      } catch {}
      return updated;
    });
    showToast(`Added "${newItem.name}" to dining menu`);
    return newItem;
  };

  const updateMenuItem = (id: string, updates: Partial<MenuItem>) => {
    setMenuItems((prev) => {
      const updated = prev.map((m) => (m.id === id ? { ...m, ...updates } : m));
      try {
        queueSync('menuItems', prev, updated);
      } catch {}
      return updated;
    });
    showToast('Menu item updated');
  };

  const deleteMenuItem = (id: string) => {
    setMenuItems((prev) => {
      const updated = prev.filter((m) => m.id !== id);
      try {
        queueSync('menuItems', prev, updated);
      } catch {}
      return updated;
    });
    showToast('Dish removed from menu');
  };

  // =========================================================================
  // Travel Add-ons & Transfers CRUD
  // =========================================================================
  const addTransferRoute = (route: Omit<TransferRoute, 'id'>): TransferRoute => {
    const newRoute: TransferRoute = { ...route, id: `route-${Date.now()}` };
    setTransferRoutes((prev) => {
      const updated = [...prev, newRoute];
      try {
        queueSync('transferRoutes', prev, updated);
      } catch {}
      return updated;
    });
    showToast(`Added transfer route "${newRoute.title}"`);
    return newRoute;
  };

  const updateTransferRoute = (id: string, updates: Partial<TransferRoute>) => {
    setTransferRoutes((prev) => {
      const updated = prev.map((r) => (r.id === id ? { ...r, ...updates } : r));
      try {
        queueSync('transferRoutes', prev, updated);
      } catch {}
      return updated;
    });
    showToast('Transfer route updated');
  };

  const deleteTransferRoute = (id: string) => {
    setTransferRoutes((prev) => {
      const updated = prev.filter((r) => r.id !== id);
      try {
        queueSync('transferRoutes', prev, updated);
      } catch {}
      return updated;
    });
    showToast('Transfer route removed');
  };

  const addRentalVehicle = (vehicle: Omit<RentalVehicle, 'id'>): RentalVehicle => {
    const newVehicle: RentalVehicle = { ...vehicle, id: `veh-${Date.now()}` };
    setRentalVehicles((prev) => {
      const updated = [...prev, newVehicle];
      try {
        queueSync('rentalVehicles', prev, updated);
      } catch {}
      return updated;
    });
    showToast(`Added vehicle "${newVehicle.vehicleName}"`);
    return newVehicle;
  };

  const updateRentalVehicle = (id: string, updates: Partial<RentalVehicle>) => {
    setRentalVehicles((prev) => {
      const updated = prev.map((v) => (v.id === id ? { ...v, ...updates } : v));
      try {
        queueSync('rentalVehicles', prev, updated);
      } catch {}
      return updated;
    });
    showToast('Rental vehicle updated');
  };

  const deleteRentalVehicle = (id: string) => {
    setRentalVehicles((prev) => {
      const updated = prev.filter((v) => v.id !== id);
      try {
        queueSync('rentalVehicles', prev, updated);
      } catch {}
      return updated;
    });
    showToast('Rental vehicle removed');
  };

  // =========================================================================
  // Seasonal Date Ranges & Dynamic Tariffs
  // =========================================================================
  // Applies a server response ({ tariffs, seasonalDateRanges }) to CRM state and to every
  // other mounted pricing consumer on this page.
  const applyServerTariffs = (json: unknown) => {
    const live = parseTariffResponse(json);
    setRoomTariffs(live.tariffs);
    setSeasonalDateRanges(live.seasonalDateRanges);
    setGstConfig(live.gstConfig);
    setTariffsStatus('ready');
    publishLiveTariffs(live);
  };

  const saveTariffChange = async (payload: Record<string, unknown>, successMessage: string): Promise<boolean> => {
    const result = await adminPostJson('/api/tariffs', payload);
    if (!result.ok) {
      showToast(result.error || 'Could not save to the server. The live site was not changed.', 'error');
      return false;
    }
    try {
      applyServerTariffs(result.data);
    } catch {
      // Saved, but the response was unexpected: reload to be certain we show what the server has.
      try {
        applyServerTariffs({ success: true, data: await fetchLiveTariffs(true) });
      } catch {}
    }
    showToast(successMessage);
    return true;
  };

  const addSeasonalRange = (rangeData: Omit<SeasonalDateRange, 'id'>): SeasonalDateRange => {
    const newRange: SeasonalDateRange = { ...rangeData, id: `season-${Date.now()}` };
    void saveTariffChange(
      { type: 'seasonal_range_upsert', range: newRange },
      `Added seasonal period "${newRange.name}"`
    );
    return newRange;
  };

  const updateSeasonalRange = async (id: string, updates: Partial<SeasonalDateRange>): Promise<boolean> => {
    const existing = seasonalDateRanges.find((r) => r.id === id);
    if (!existing) {
      showToast('That seasonal period no longer exists. Please refresh.', 'error');
      return false;
    }
    return saveTariffChange(
      { type: 'seasonal_range_upsert', range: { ...existing, ...updates, id } },
      'Seasonal period updated'
    );
  };

  const deleteSeasonalRange = async (id: string): Promise<boolean> => {
    return saveTariffChange({ type: 'seasonal_range_delete', id }, 'Seasonal period removed');
  };

  const updateRoomTariffs = async (roomId: string, tariffs: RoomSeasonalTariffs): Promise<boolean> => {
    return saveTariffChange({ roomId, tariffs }, 'Prices saved. The website, booking quotes and room cards use them now.');
  };

  // Canonical engine: identical maths to the public website and the booking API.
  const calculateDynamicTariff = (
    roomId: string,
    checkIn: string,
    checkOut: string,
    mealPlan: MealPlan = 'CP',
    adultsCount: number = 2,
    childrenCount: number = 0,
    childAges?: number[]
  ): DynamicTariffResult | null => {
    if (tariffsStatus !== 'ready') return null;
    return calculateCanonicalTariff({
      roomId,
      checkIn,
      checkOut,
      mealPlan,
      adultsCount,
      childrenCount,
      childAges,
      tariffsMap: roomTariffs,
      seasonalDateRanges,
    });
  };

  const getSeasonForDate = (dateStr: string) => {
    if (!dateStr) return { seasonType: 'regular' as const, seasonName: 'Regular Season' };
    const dateOnly = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
    // Same season resolution as the room pricing engine (peak wins over off-season on overlap)
    const resolved = resolveSeasonForNight(dateOnly, seasonalDateRanges);
    if (resolved.seasonType === 'regular') {
      return { seasonType: 'regular' as const, seasonName: 'Regular Season' };
    }
    return { seasonType: resolved.seasonType, seasonName: resolved.name };
  };

  // Transfer & rental pricing: shared with the server (which re-prices guest requests)
  const calculateDynamicTransferRate = (route: TransferRoute, dateStr: string, tier: 'wagonr' | 'sedan' | 'suv') =>
    transferRate(route, dateStr, tier, seasonalDateRanges);

  const calculateDynamicRentalRate = (vehicle: RentalVehicle, startDateStr: string, endDateStr?: string) =>
    rentalRate(vehicle, startDateStr, endDateStr, seasonalDateRanges);

  /** Admin: deletes all bookings, bills, orders, dispatch, housekeeping and expenses on the server. */
  const resetAllOperationalData = useCallback(() => {
    if (currentUser?.role !== 'admin') {
      showToast('Only an admin can reset operational data.', 'error');
      return;
    }
    queueSync('crmBookings', bookings, []);
    queueSync('folios', folios, []);
    queueSync('expenses', expenses, []);
    queueSync('foodOrders', foodOrders, []);
    queueSync('dispatchRequests', dispatchRequests, []);
    queueSync('housekeepingTasks', housekeepingTasks, []);
    const cleanRooms: PhysicalRoom[] = rooms.map((r) => ({ ...r, currentStatus: 'available' as RoomTapeStatus, housekeeping: 'clean' as const, notes: '' }));
    queueSync('physicalRooms', rooms, cleanRooms);
    setBookings([]);
    setFolios([]);
    setExpenses([]);
    setFoodOrders([]);
    setDispatchRequests([]);
    setHousekeepingTasks([]);
    setRooms(cleanRooms);
    showToast('Operational data is being cleared on the server (bookings, bills, orders, expenses).', 'success');
  }, [currentUser, queueSync, bookings, folios, expenses, foodOrders, dispatchRequests, housekeepingTasks, rooms, showToast]);

  return (
    <CRMContext.Provider
      value={{
        role,
        setRole,
        rooms,
        bookings,
        folios,
        menuItems,
        foodOrders,
        dispatchRequests,
        housekeepingTasks,
        expenses,
        transferRoutes,
        rentalVehicles,
        seasonalDateRanges,
        roomTariffs,
        tariffsStatus,
        gstConfig,
        toast,
        showToast,
        updateRoomStatus,
        updateGuestPreferences,
        toggleHousekeepingCheck,
        updateHousekeepingStatus,
        createFoodOrder,
        updateFoodOrderStatus,
        toggleMenuItemAvailability,
        createTransportRequest,
        confirmDispatchRequest,
        cancelDispatchRequest,
        voidFolioCharge,
        setFolioDiscount,
        recordFolioRefund,
        cancelBooking,
        amendBooking,
        deleteBookingAdmin,
        createBackdatedBooking,
        recordWebAdvance,
        recordBookingAdvance,
        roomBlocks,
        addRoomHold,
        extendRoomHold,
        releaseRoomHold,
        checkInBooking,
        checkGroupRooms,
        getVoucherLink,
        addDeskItem,
        addExpense,
        approveExpense,
        voidExpense,
        voidFolioPayment,
        addFolioCharge,
        addFolioPayment,
        settleFolio,
        managerActivityLogs,
        logManagerActivity,
        approveFoodOrder,
        rejectFoodOrder,
        completeCheckoutWithSettlement,
        checkInRoom,
        checkOutRoom,
        createManualBooking,
        updateBookingGuestDetails,
        updateBookingDocumentStatus,
        addMenuItem,
        updateMenuItem,
        deleteMenuItem,
        addTransferRoute,
        updateTransferRoute,
        deleteTransferRoute,
        addRentalVehicle,
        updateRentalVehicle,
        deleteRentalVehicle,
        addSeasonalRange,
        updateSeasonalRange,
        deleteSeasonalRange,
        updateRoomTariffs,
        calculateDynamicTariff,
        getSeasonForDate,
        calculateDynamicTransferRate,
        calculateDynamicRentalRate,
        staffAccounts,
        currentUser,
        setCurrentUser,
        addStaffAccount,
        updateStaffAccount,
        deleteStaffAccount,
        authenticateStaff,
        authStatus,
        signOut,
        changeOwnPassword,
        resetAllOperationalData,
      }}
    >
      {children}
    </CRMContext.Provider>
  );
}

export function useCRM() {
  const context = useContext(CRMContext);
  if (!context) {
    throw new Error('useCRM must be used within a CRMProvider');
  }
  return context;
}
