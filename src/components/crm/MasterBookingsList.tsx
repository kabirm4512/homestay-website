'use client';

import React, { useState, useMemo } from 'react';
import {
  CalendarDays,
  Search,
  Filter,
  User,
  BedDouble,
  Receipt,
  UtensilsCrossed,
  Sparkles,
  Truck,
  Car,
  AlertTriangle,
  CheckCircle2,
  LogIn,
  LogOut,
  Eye,
  FileText,
  Clock,
  ExternalLink,
  ShieldCheck,
  UserCheck,
  ArrowUpDown,
  Plus,
  History,
} from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import { CRMBooking, GuestFolio } from '@/types/crm';
import GuestCheckoutModal from './GuestCheckoutModal';
import BackdatedBookingForm from './BackdatedBookingForm';
import AddChargeModal from './AddChargeModal';
import CheckInModal from './tape/CheckInModal';
import { canAddDeskCharges, deskChargeProblem } from '@/lib/desk-charges';
import { todayInIST } from '@/lib/tariff-calculator';
import { dispatchesForBooking, folioForBooking, ordersForBooking } from '@/lib/folio-links';
import { advanceFromBill } from '@/lib/booking-advance';

interface MasterBookingsListProps {
  onOpenManualBooking?: () => void;
}

export default function MasterBookingsList({ onOpenManualBooking }: MasterBookingsListProps) {
  const {
    bookings,
    folios,
    foodOrders,
    dispatchRequests,
    checkInRoom,
    cancelBooking,
    amendBooking,
    deleteBookingAdmin,
    rooms,
    currentUser,
    showToast,
  } = useCRM();
  const isAdmin = currentUser?.role === 'admin';
  const [editing, setEditing] = useState<{
    id: string;
    checkInDate: string;
    checkOutDate: string;
    roomId: string;
    mealPlan: CRMBooking['mealPlan'];
    adultsCount: number;
    childrenCount: number;
    roomRatePerNight: number;
    guestName: string;
    guestPhone: string;
    reason: string;
    saving?: boolean;
  } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; reason: string; saving?: boolean } | null>(null);
  const [addingPast, setAddingPast] = useState(false);
  const startEdit = (b: CRMBooking) => {
    setCancelling(null);
    setDeleting(null);
    setEditing({
      id: b.id,
      checkInDate: b.checkInDate,
      checkOutDate: b.checkOutDate,
      roomId: b.roomId,
      mealPlan: b.mealPlan,
      adultsCount: b.adultsCount,
      childrenCount: b.childrenCount,
      roomRatePerNight: b.roomRatePerNight,
      guestName: b.guest.fullName,
      guestPhone: b.guest.phone,
      reason: '',
    });
  };
  const [cancelling, setCancelling] = useState<{ id: string; noShow: boolean } | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_house' | 'arriving' | 'dues' | 'checked_out'>('all');
  const [selectedBookingForCheckout, setSelectedBookingForCheckout] = useState<CRMBooking | null>(null);
  const [inspectBooking, setInspectBooking] = useState<CRMBooking | null>(null);
  const [addingTo, setAddingTo] = useState<CRMBooking | null>(null);
  /** Admins check in through the full check-in form (ID, and an earlier arrival time if needed). */
  const [checkInFor, setCheckInFor] = useState<CRMBooking | null>(null);
  const canAddItems = canAddDeskCharges(currentUser?.role);

  // "Today" follows the clock (a tab left open overnight moves to the new day)
  const [todayStr, setTodayStr] = useState(() => todayInIST());
  React.useEffect(() => {
    const t = setInterval(() => setTodayStr(todayInIST()), 60_000);
    return () => clearInterval(t);
  }, []);

  // One rule per view, used for both the count and the list
  const inView = useMemo(() => {
    const dueOf = (b: CRMBooking) => folioForBooking(folios, b)?.balanceDue || 0;
    return {
      in_house: (b: CRMBooking) => b.bookingStatus === 'checked_in',
      arriving: (b: CRMBooking) => b.checkInDate === todayStr && (b.bookingStatus === 'confirmed' || b.bookingStatus === 'hold'),
      checked_out: (b: CRMBooking) => b.bookingStatus === 'checked_out',
      // Receivables: unpaid balances of stays that have started (in-house or departed)
      dues: (b: CRMBooking) => (b.bookingStatus === 'checked_in' || b.bookingStatus === 'checked_out') && dueOf(b) > 0,
      due: dueOf,
    };
  }, [folios, todayStr]);

  const stats = useMemo(() => {
    const dues = bookings.filter(inView.dues);
    return {
      inHouse: bookings.filter(inView.in_house).length,
      arriving: bookings.filter(inView.arriving).length,
      checkedOut: bookings.filter(inView.checked_out).length,
      withDues: dues.length,
      totalDuesAmount: dues.reduce((s, b) => s + inView.due(b), 0),
    };
  }, [bookings, inView]);

  // Filtered and searched list
  const filteredBookings = useMemo(() => {
    return bookings
      .filter((b) => {
        // Status filter
        if (statusFilter !== 'all' && !inView[statusFilter](b)) return false;

        // Search query (phone: digits only, so "98320 44556" and "+91-98320-44556" both match)
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        const qDigits = q.replace(/\D/g, '');
        return (
          b.guest.fullName.toLowerCase().includes(q) ||
          (qDigits.length >= 4 && (b.guest.phone || '').replace(/\D/g, '').includes(qDigits)) ||
          b.bookingReference.toLowerCase().includes(q) ||
          String(b.roomNumber).includes(q) ||
          b.roomName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // In-house first, then by check-in date
        if (a.tapeStatus === 'checked_in' && b.tapeStatus !== 'checked_in') return -1;
        if (b.tapeStatus === 'checked_in' && a.tapeStatus !== 'checked_in') return 1;
        return new Date(b.checkInDate).getTime() - new Date(a.checkInDate).getTime();
      });
  }, [bookings, statusFilter, searchQuery, inView]);

  // Helper for itemized breakdown
  const getBookingBreakdown = (booking: CRMBooking) => {
    const fol = folioForBooking(folios, booking);
    const relatedFood = ordersForBooking(foodOrders, booking).filter((o) => o.status !== 'cancelled');
    const relatedDispatches = dispatchesForBooking(dispatchRequests, booking).filter((d) => d.dispatchStatus !== 'cancelled');

    // Always the bill's own figures (no guessing from quotes when a bill is missing)
    const roomCharges = fol?.totalRoomCharges || 0;
    const fbCharges = fol?.totalFbCharges || 0;
    const addonCharges = fol?.totalAddonCharges || 0;
    const netTotal = fol?.netPayable || 0;
    const totalPaid = fol?.totalPaid || 0;
    const balanceDue = fol?.balanceDue || 0;

    return {
      folio: fol,
      roomCharges,
      fbCharges,
      addonCharges,
      netTotal,
      totalPaid,
      balanceDue,
      relatedFoodCount: relatedFood.length,
      relatedDispatchesCount: relatedDispatches.length,
    };
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & KPI Stat Summary */}
      <div className="bg-gradient-to-r from-[#142820] via-[#1E3A2F] to-[#142820] text-white rounded-3xl p-6 shadow-md border border-[#1E3A2F]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#1E3A2F] border border-[#C5A059]/40 text-[#C5A059] flex items-center justify-center font-bold shadow-xs shrink-0">
              <CalendarDays className="w-7 h-7" />
            </div>
            <div>
              <h2 className="font-serif font-bold text-xl text-white">
                Master Bookings &amp; Stays Roster
              </h2>
              <p className="text-xs text-[#A3B899]">
                Detailed audit list with check-in/out dates, advance paid, due balance, food bills, transfers &amp; celebrations.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 self-start md:self-auto">
            {isAdmin && (
              <button
                onClick={() => setAddingPast((v) => !v)}
                className="px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/25 text-white font-bold text-xs rounded-xl transition-all flex items-center space-x-1.5 cursor-pointer"
              >
                <History className="w-4 h-4" />
                <span>Add past booking</span>
              </button>
            )}
            {onOpenManualBooking && (
              <button
                onClick={onOpenManualBooking}
                className="px-4 py-2 bg-[#C85A32] hover:bg-[#B34D28] text-white font-bold text-xs rounded-xl shadow-[0_2px_8px_rgba(200,90,50,0.3)] transition-all flex items-center space-x-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ Manual Booking</span>
              </button>
            )}
          </div>
        </div>

        {/* 4 Summary Pill Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
          <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/15">
            <span className="text-[10px] uppercase font-bold text-[#A3B899] block">Total Stays</span>
            <span className="text-2xl font-serif font-bold text-white block mt-0.5">{bookings.length}</span>
            <span className="text-[11px] text-emerald-300 font-medium">All Reservations</span>
          </div>

          <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/15">
            <span className="text-[10px] uppercase font-bold text-[#A3B899] block">Currently In-House</span>
            <span className="text-2xl font-serif font-bold text-[#C5A059] block mt-0.5">{stats.inHouse}</span>
            <span className="text-[11px] text-sand-300 font-medium">Active Room Keys</span>
          </div>

          <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/15">
            <span className="text-[10px] uppercase font-bold text-[#A3B899] block">Arriving Today</span>
            <span className="text-2xl font-serif font-bold text-amber-300 block mt-0.5">{stats.arriving}</span>
            <span className="text-[11px] text-sand-300 font-medium">Expected Check-Ins</span>
          </div>

          <div className="bg-white/10 backdrop-blur-xs p-3.5 rounded-2xl border border-white/15">
            <span className="text-[10px] uppercase font-bold text-[#A3B899] block">Outstanding Dues</span>
            <span className="text-2xl font-serif font-bold text-rose-300 block mt-0.5">
              ₹{stats.totalDuesAmount.toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] text-rose-200 font-medium">Across {stats.withDues} stays</span>
          </div>
        </div>
      </div>

      {isAdmin && addingPast && <BackdatedBookingForm onClose={() => setAddingPast(false)} />}

      {/* Search & Filter Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-[#E5DEC9] shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Search Input */}
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8C9B90] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by guest name, phone, room # or booking reference..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-xs border border-[#E5DEC9] rounded-xl focus:ring-2 focus:ring-[#142820] focus:outline-none bg-[#FAF8F5]"
          />
        </div>

        {/* Filter Pills */}
        <div className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar py-0.5">
          <button
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'all'
                ? 'bg-[#142820] text-white shadow-xs'
                : 'bg-[#FAF8F5] text-[#5C6D66] border border-[#E5DEC9] hover:bg-[#EBE5DA]'
            }`}
          >
            All Bookings ({bookings.length})
          </button>

          <button
            onClick={() => setStatusFilter('in_house')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'in_house'
                ? 'bg-[#1E3A2F] text-[#C5A059] border border-[#C5A059]/40 shadow-xs'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
            }`}
          >
            In-House ({stats.inHouse})
          </button>

          <button
            onClick={() => setStatusFilter('arriving')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'arriving'
                ? 'bg-amber-500 text-forest-950 shadow-xs'
                : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
            }`}
          >
            Arriving Today ({stats.arriving})
          </button>

          <button
            onClick={() => setStatusFilter('dues')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'dues'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
            }`}
          >
            Pending Dues ({stats.withDues})
          </button>

          <button
            onClick={() => setStatusFilter('checked_out')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'checked_out'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-sand-100 text-[#5C6D66] border border-[#E5DEC9] hover:bg-[#EBE5DA]'
            }`}
          >
            Checked-Out ({stats.checkedOut})
          </button>
        </div>
      </div>

      {/* Master Bookings Cards / Table List */}
      {filteredBookings.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 border border-sand-200 text-center shadow-xs">
          <CalendarDays className="w-12 h-12 text-forest-300 mx-auto mb-3" />
          <h4 className="font-serif font-bold text-base text-forest-950">No reservations match this filter</h4>
          <p className="text-xs text-forest-600 mt-1">Try resetting the search query or selecting a different status filter.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredBookings.map((b) => {
            const breakdown = getBookingBreakdown(b);
            const isInHouse = b.tapeStatus === 'checked_in';
            const isCheckedOut = b.bookingStatus === 'checked_out';

            return (
              <div
                key={b.id}
                className={`bg-white rounded-3xl p-5 border transition-all shadow-xs flex flex-col justify-between ${
                  isInHouse
                    ? 'border-blue-400 ring-2 ring-blue-300/30 bg-gradient-to-r from-blue-50/20 via-white to-white'
                    : isCheckedOut
                    ? 'border-sand-200 opacity-85'
                    : 'border-sand-300 hover:border-sand-400'
                }`}
              >
                {/* Row 1: Header (Room, Booking Ref, Status, Dates) */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-sand-200">
                  <div className="flex items-center space-x-3">
                    <span className="w-10 h-10 rounded-2xl bg-[#0B1733] text-amber-300 font-serif font-bold text-sm flex items-center justify-center shrink-0">
                      R{b.roomNumber}
                    </span>
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="font-bold text-sm text-forest-950">{b.roomName}</span>
                        <span className="font-mono text-xs font-bold text-primary-700 bg-primary-50 px-2 py-0.5 rounded border border-primary-200">
                          #{b.bookingReference}
                        </span>
                        <span className="text-[10px] font-mono font-bold bg-sand-200 text-forest-800 px-1.5 py-0.2 rounded">
                          {b.mealPlan}
                        </span>
                        {b.backdated && (
                          <span
                            title={`Entered or corrected after the stay began${b.backdatedByName ? ` by ${b.backdatedByName}` : ''}${b.backdatedReason ? `: ${b.backdatedReason}` : ''}`}
                            className="text-[10px] font-bold uppercase bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.5 rounded"
                          >
                            Back-dated
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-forest-600">
                        {b.totalNights} Nights • {b.checkInDate} to {b.checkOutDate} • {b.adultsCount} Adults
                        {(b.childrenCount || 0) > 0 ? `, ${b.childrenCount} Ch` : ''}
                      </span>
                    </div>
                  </div>

                  {/* Status & Manager Attribution */}
                  <div className="flex items-center space-x-2 self-start lg:self-auto">
                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded-full uppercase ${
                        isInHouse
                          ? 'bg-blue-100 text-blue-900 border border-blue-300'
                          : isCheckedOut
                          ? 'bg-sand-200 text-forest-700'
                          : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                      }`}
                    >
                      {isInHouse ? '● In-House' : isCheckedOut ? 'Checked Out' : 'Confirmed'}
                    </span>

                    {/* Manager who checked in/out */}
                    {(b.checkedInByManagerName || b.checkedOutByManagerName) && (
                      <span className="text-[10px] text-forest-600 font-medium bg-sand-100 px-2 py-1 rounded-lg border border-sand-200 flex items-center space-x-1">
                        <UserCheck className="w-3 h-3 text-forest-500" />
                        <span>
                          {b.checkedOutByManagerName
                            ? `Out: ${b.checkedOutByManagerName}`
                            : `In: ${b.checkedInByManagerName}`}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Row 2: Guest Details & Document Status */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-3 text-xs border-b border-sand-100">
                  <div>
                    <span className="text-[10px] text-forest-500 uppercase font-bold block">Guest Profile</span>
                    <span className="font-bold text-forest-950 text-sm block">{b.guest.fullName}</span>
                    <span className="text-forest-600 font-mono">{b.guest.phone}</span>
                    {b.guest.email && <span className="text-forest-500 block truncate">{b.guest.email}</span>}
                  </div>

                  <div>
                    <span className="text-[10px] text-forest-500 uppercase font-bold block">Address &amp; ID Proof</span>
                    <span className="text-forest-800 font-medium block">
                      {b.guest.address ? `${b.guest.address}, ${b.guest.city || ''}` : 'Address pending digital check-in'}
                    </span>
                    <div className="flex items-center space-x-2 mt-1">
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                          b.guest.documentStatus === 'verified'
                            ? 'bg-emerald-100 text-emerald-800'
                            : b.guest.documentStatus === 'submitted'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        ID: {b.guest.documentStatus || 'Pending'}
                      </span>
                      {b.guest.idDocumentUrl && (
                        <a
                          href={b.guest.idDocumentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-[#25479E] font-bold hover:underline flex items-center space-x-0.5"
                        >
                          <FileText className="w-3 h-3" />
                          <span>View ID</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] text-forest-500 uppercase font-bold block">Preferences &amp; Requests</span>
                    <span className="text-forest-800 block">
                      {b.guest.dietaryPreferences ? `Diet: ${b.guest.dietaryPreferences}` : 'Standard Menu'}
                    </span>
                    {b.specialRequests && (
                      <span className="text-amber-800 font-semibold block text-[11px] truncate">
                        Note: {b.specialRequests}
                      </span>
                    )}
                  </div>
                </div>

                {/* Row 3: Itemized Financial Breakdown Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 py-3">
                  {/* Room Tariff */}
                  <div className="bg-sand-50 p-2.5 rounded-xl border border-sand-200">
                    <span className="text-[10px] font-bold text-forest-600 block uppercase">Room Stay</span>
                    <span className="font-mono font-bold text-xs text-forest-950 block">
                      ₹{breakdown.roomCharges.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[9px] text-forest-500">₹{b.roomRatePerNight}/night</span>
                  </div>

                  {/* Food & Dine-in QR */}
                  <div className="bg-sand-50 p-2.5 rounded-xl border border-sand-200">
                    <span className="text-[10px] font-bold text-forest-600 block uppercase flex items-center space-x-1">
                      <UtensilsCrossed className="w-3 h-3 text-amber-600" />
                      <span>Food &amp; Dining</span>
                    </span>
                    <span className="font-mono font-bold text-xs text-forest-950 block">
                      ₹{breakdown.fbCharges.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[9px] text-forest-500">{breakdown.relatedFoodCount} orders logged</span>
                  </div>

                  {/* Celebrations & Transfers */}
                  <div className="bg-sand-50 p-2.5 rounded-xl border border-sand-200">
                    <span className="text-[10px] font-bold text-forest-600 block uppercase flex items-center space-x-1">
                      <Sparkles className="w-3 h-3 text-[#FE6E00]" />
                      <span>Add-ons &amp; Cab</span>
                    </span>
                    <span className="font-mono font-bold text-xs text-forest-950 block">
                      ₹{breakdown.addonCharges.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[9px] text-forest-500">{breakdown.relatedDispatchesCount} services</span>
                  </div>

                  {/* Advance & Paid */}
                  <div className="bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-200">
                    <span className="text-[10px] font-bold text-emerald-800 block uppercase">Total Paid</span>
                    <span className="font-mono font-bold text-xs text-emerald-950 block">
                      ₹{breakdown.totalPaid.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[9px] text-emerald-700">
                      {(() => {
                        const adv = advanceFromBill(folioForBooking(folios, b), b);
                        return adv > 0 ? `Adv: ₹${adv.toLocaleString('en-IN')}` : 'No advance';
                      })()}
                    </span>
                  </div>

                  {/* Balance Due */}
                  <div
                    className={`p-2.5 rounded-xl border ${
                      breakdown.balanceDue > 0
                        ? 'bg-rose-50 border-rose-300 text-rose-950'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    }`}
                  >
                    <span className="text-[10px] font-bold uppercase block">Balance Due</span>
                    <span className="font-mono font-bold text-sm block">
                      ₹{breakdown.balanceDue.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[9px] font-semibold">
                      {breakdown.balanceDue > 0 ? 'Pending Collection' : 'Fully Cleared ✓'}
                    </span>
                  </div>
                </div>

                {/* Row 4: Action Controls */}
                <div className="pt-3 border-t border-sand-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-forest-600 font-mono">
                    Net Bill: <strong className="text-forest-950 font-bold">₹{breakdown.netTotal.toLocaleString('en-IN')}</strong>
                  </div>

                  <div className="flex items-center space-x-2">
                    {/* Check In Action if confirmed */}
                    {(b.bookingStatus === 'confirmed' || b.bookingStatus === 'hold') && b.checkInDate <= todayStr && (
                      <button
                        onClick={() => {
                          if (isAdmin) {
                            setCheckInFor(b);
                            return;
                          }
                          checkInRoom(b.id, {
                            id: currentUser?.id || 'staff-1',
                            name: currentUser?.fullName || 'Duty Manager',
                          });
                        }}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#25479E] hover:bg-[#1A3478] text-white shadow-2xs transition-colors flex items-center space-x-1 cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>Check-In Guest</span>
                      </button>
                    )}

                    {(b.bookingStatus === 'confirmed' || b.bookingStatus === 'hold') && (
                      <button
                        onClick={() => {
                          setCancelling({ id: b.id, noShow: b.checkInDate < todayStr });
                          setCancelReason('');
                        }}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200"
                      >
                        {b.checkInDate < todayStr ? 'No-show' : 'Cancel'}
                      </button>
                    )}

                    {isAdmin && ['hold', 'confirmed', 'checked_in', 'checked_out'].includes(b.bookingStatus) && (
                      <button
                        onClick={() => startEdit(b)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[#25479E] bg-blue-50 hover:bg-blue-100 border border-blue-200"
                      >
                        Edit
                      </button>
                    )}
                    {isAdmin && b.bookingStatus !== 'checked_in' && (
                      <button
                        onClick={() => {
                          setCancelling(null);
                          setEditing(null);
                          setDeleting({ id: b.id, reason: '' });
                        }}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-800 bg-white hover:bg-rose-50 border border-rose-300"
                      >
                        Delete
                      </button>
                    )}

                    {canAddItems && !deskChargeProblem(b, todayStr) && (
                      <button
                        onClick={() => setAddingTo(b)}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold text-[#142820] bg-amber-50 hover:bg-amber-100 border border-amber-300 transition-colors flex items-center space-x-1 cursor-pointer"
                        title="Add food, a transfer, a rental or an add-on (celebration, room heater…) to this bill"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add to bill</span>
                      </button>
                    )}

                    {/* Review Folio & Checkout Action */}
                    {isInHouse && (
                      <button
                        onClick={() => setSelectedBookingForCheckout(b)}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white shadow-2xs transition-colors flex items-center space-x-1 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Review Bills &amp; Checkout</span>
                      </button>
                    )}

                    {/* Settle/Inspect Button for checked out or non-inhouse */}
                    <button
                      onClick={() => setSelectedBookingForCheckout(b)}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold text-forest-700 bg-sand-100 hover:bg-sand-200 border border-sand-300 transition-colors flex items-center space-x-1 cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>{isCheckedOut ? (breakdown.balanceDue > 0 ? `Collect due ₹${breakdown.balanceDue.toLocaleString('en-IN')}` : 'View bill') : 'Bill & payments'}</span>
                    </button>
                  </div>
                </div>
                {editing?.id === b.id && (
                  <div className="mt-3 p-3 rounded-2xl bg-blue-50 border border-blue-200 text-xs space-y-2">
                    <p className="font-bold text-forest-950">Amend booking {b.bookingReference} (admin)</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <label className="flex flex-col gap-1 font-semibold text-forest-700">Check-in
                        <input type="date" value={editing.checkInDate} disabled={b.bookingStatus === 'checked_in'} onChange={(e) => setEditing({ ...editing, checkInDate: e.target.value })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white disabled:bg-sand-100" />
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700">Check-out
                        <input type="date" value={editing.checkOutDate} min={editing.checkInDate} onChange={(e) => setEditing({ ...editing, checkOutDate: e.target.value })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white" />
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700">Room
                        <select value={editing.roomId} onChange={(e) => setEditing({ ...editing, roomId: e.target.value })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white">
                          {[...rooms].sort((x, y) => x.roomNumber - y.roomNumber).map((r) => (
                            <option key={r.id} value={r.id}>{r.roomNumber} · {r.name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700">Meal plan
                        <select value={editing.mealPlan} onChange={(e) => setEditing({ ...editing, mealPlan: e.target.value as CRMBooking['mealPlan'] })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white">
                          <option value="EP">EP (room only)</option>
                          <option value="CP">CP (breakfast)</option>
                          <option value="MAP">MAP (breakfast + dinner)</option>
                          <option value="AP">AP (all meals)</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700">Adults
                        <input type="number" min={1} max={20} value={editing.adultsCount} onChange={(e) => setEditing({ ...editing, adultsCount: Math.max(1, Number(e.target.value) || 1) })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white" />
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700">Children
                        <input type="number" min={0} max={20} value={editing.childrenCount} onChange={(e) => setEditing({ ...editing, childrenCount: Math.max(0, Number(e.target.value) || 0) })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white" />
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700">Rate / night (₹)
                        <input type="number" min={0} value={editing.roomRatePerNight} onChange={(e) => setEditing({ ...editing, roomRatePerNight: Math.max(0, Number(e.target.value) || 0) })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white" />
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700">Guest phone
                        <input value={editing.guestPhone} onChange={(e) => setEditing({ ...editing, guestPhone: e.target.value })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white" />
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700 col-span-2">Guest name
                        <input value={editing.guestName} onChange={(e) => setEditing({ ...editing, guestName: e.target.value })} className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white" />
                      </label>
                      <label className="flex flex-col gap-1 font-semibold text-forest-700 col-span-2">Reason (required)
                        <input value={editing.reason} onChange={(e) => setEditing({ ...editing, reason: e.target.value })} placeholder="e.g. guest extended by one night" className="px-2 py-1.5 rounded-lg border border-sand-300 bg-white" />
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        disabled={editing.saving}
                        onClick={async () => {
                          if (editing.reason.trim().length < 3) {
                            showToast('Please give a reason for the change.', 'error');
                            return;
                          }
                          if (editing.checkOutDate <= editing.checkInDate) {
                            showToast('Check-out must be after check-in.', 'error');
                            return;
                          }
                          setEditing({ ...editing, saving: true });
                          const { id, saving, ...changes } = editing;
                          const done = await amendBooking(id, { ...changes, reason: changes.reason.trim() });
                          if (done) setEditing(null);
                          else setEditing((e) => (e ? { ...e, saving: false } : e));
                        }}
                        className="px-3 py-2 rounded-lg bg-[#25479E] text-white font-bold disabled:opacity-60"
                      >
                        {editing.saving ? 'Saving…' : 'Save changes'}
                      </button>
                      <button onClick={() => setEditing(null)} className="px-3 py-2 rounded-lg border border-sand-300 font-bold bg-white">Close</button>
                    </div>
                    <p className="text-[11px] text-forest-700">Room and date availability is re-checked (past nights too, against guests who stayed in the room). If the price changes, the old room lines on the bill are voided with your reason and new ones are posted, and the balance due follows. Collections are not touched. Nothing is sent to the guest.</p>
                  </div>
                )}
                {deleting?.id === b.id && (
                  <div className="mt-3 p-3 rounded-2xl bg-rose-50 border border-rose-300 text-xs space-y-2">
                    <p className="font-bold text-rose-900">Delete booking {b.bookingReference}?</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input autoFocus value={deleting.reason} onChange={(e) => setDeleting({ ...deleting, reason: e.target.value })} placeholder="Reason (required), e.g. duplicate entry" className="flex-1 px-3 py-2 rounded-lg border border-rose-300 bg-white" />
                      <button
                        disabled={deleting.saving}
                        onClick={async () => {
                          if (deleting.reason.trim().length < 3) {
                            showToast('Please give a reason.', 'error');
                            return;
                          }
                          setDeleting({ ...deleting, saving: true });
                          if (await deleteBookingAdmin(b.id, deleting.reason.trim())) setDeleting(null);
                          else setDeleting((d) => (d ? { ...d, saving: false } : d));
                        }}
                        className="px-3 py-2 rounded-lg bg-rose-700 text-white font-bold disabled:opacity-60"
                      >
                        {deleting.saving ? 'Deleting…' : 'Delete booking'}
                      </button>
                      <button onClick={() => setDeleting(null)} className="px-3 py-2 rounded-lg border border-sand-300 font-bold bg-white">Keep</button>
                    </div>
                    <p className="text-[11px] text-rose-800">For mistakes only (duplicates, test entries, a stay that never happened). Not possible while a collection is recorded on the bill: have it voided first. The booking stops counting for rooms and reports, its bill is voided, and the record with your reason is kept in the audit log.</p>
                  </div>
                )}
                {cancelling?.id === b.id && (
                  <div className="mt-3 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs space-y-2">
                    <label className="flex items-center gap-2 font-semibold text-rose-900">
                      <input type="checkbox" checked={cancelling.noShow} onChange={(e) => setCancelling({ id: b.id, noShow: e.target.checked })} />
                      Guest did not arrive (no-show)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input autoFocus value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Reason (required), e.g. guest called to cancel" className="flex-1 px-3 py-2 rounded-lg border border-rose-300 bg-white" />
                      <button
                        onClick={async () => {
                          if (cancelReason.trim().length < 3) {
                            showToast('Please give a reason.', 'error');
                            return;
                          }
                          if (await cancelBooking(b.id, cancelReason.trim(), cancelling.noShow)) setCancelling(null);
                        }}
                        className="px-3 py-2 rounded-lg bg-rose-600 text-white font-bold"
                      >
                        {cancelling.noShow ? 'Mark no-show' : 'Cancel booking'}
                      </button>
                      <button onClick={() => setCancelling(null)} className="px-3 py-2 rounded-lg border border-sand-300 font-bold bg-white">Keep</button>
                    </div>
                    <p className="text-[11px] text-rose-800">Room charges are voided. Any advance stays on the bill as a credit for the owner to refund or keep.</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {addingTo && <AddChargeModal booking={addingTo} onClose={() => setAddingTo(null)} />}
      <CheckInModal booking={checkInFor} onClose={() => setCheckInFor(null)} />

      {/* Guest Checkout Modal Instance */}
      {selectedBookingForCheckout && (
        <GuestCheckoutModal
          isOpen={Boolean(selectedBookingForCheckout)}
          booking={selectedBookingForCheckout}
          onClose={() => setSelectedBookingForCheckout(null)}
        />
      )}
    </div>
  );
}
