'use client';

import React, { useState, useMemo } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  User,
  Phone,
  Mail,
  ShieldCheck,
  Coffee,
  HeartHandshake,
  CheckCircle2,
  LogIn,
  LogOut,
  X,
  FileText,
  Clock,
  Sparkles,
  Share2,
  Copy,
  Check,
  MessageCircle,
  ExternalLink,
  Plus,
  MapPin,
  Upload,
  Eye,
  Tag,
  AlertCircle,
  CalendarCheck,
  PauseCircle,
  Users,
} from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import { CRMBooking, PhysicalRoom, RoomTapeStatus, MealPlan } from '@/types/crm';
import GuestCheckoutModal from './GuestCheckoutModal';
import DeskBookingModal, { DeskBookingMode, DeskBookingPrefill } from './tape/DeskBookingModal';
import HoldModal from './tape/HoldModal';
import CheckInModal from './tape/CheckInModal';
import AddChargeModal from './AddChargeModal';
import { canAddDeskCharges, deskChargeProblem } from '@/lib/desk-charges';
import { blockIsActive, bookingTakesRoom, cellActions, describeHoldExpiry, holdLabel, roomViewLabel, roomViewShort } from '@/lib/tape-rules';
import type { RoomBlock } from '@/types/crm';
import { INDIAN_STATES } from '@/lib/booking-id';
import { todayInIST } from '@/lib/tariff-calculator';
import { readDocumentFile } from '@/lib/image-upload';

export default function TapeChart() {
  const {
    rooms,
    bookings,
    updateRoomStatus,
    updateGuestPreferences,
    updateBookingGuestDetails,
    updateBookingDocumentStatus,
    currentUser,
    showToast,
    roomBlocks,
    releaseRoomHold,
    extendRoomHold,
    getVoucherLink,
  } = useCRM();
  const isAdmin = currentUser?.role === 'admin';

  // The three desk flows: Check in, Pre-book (DeskBookingModal) and Hold (HoldModal)
  const [deskMode, setDeskMode] = useState<DeskBookingMode | null>(null);
  const [deskPrefill, setDeskPrefill] = useState<DeskBookingPrefill | undefined>(undefined);
  const [holdPrefill, setHoldPrefill] = useState<{ roomIds?: string[]; fromDate?: string } | null>(null);
  const [cellMenu, setCellMenu] = useState<{ roomId: string; roomNumber: number; date: string } | null>(null);
  const [selectedHold, setSelectedHold] = useState<RoomBlock | null>(null);
  const [checkInFor, setCheckInFor] = useState<CRMBooking | null>(null);
  const openDesk = (mode: DeskBookingMode, prefill?: DeskBookingPrefill) => {
    setDeskPrefill(prefill);
    setDeskMode(mode);
  };

  const [checkoutBooking, setCheckoutBooking] = useState<CRMBooking | null>(null);
  const [addingTo, setAddingTo] = useState<CRMBooking | null>(null);

  // Date range state: start date for the 10-day viewing window
  const [baseDate, setBaseDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });

  const [selectedBooking, setSelectedBooking] = useState<CRMBooking | null>(null);
  const [isEditingGuest, setIsEditingGuest] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editState, setEditState] = useState('West Bengal');
  const [editCity, setEditCity] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editNationality, setEditNationality] = useState('Indian');
  const [editIdType, setEditIdType] = useState('Aadhaar Card');
  const [editIdNumber, setEditIdNumber] = useState('');
  const [editIdDocumentUrl, setEditIdDocumentUrl] = useState('');
  const [editIdDocumentBackUrl, setEditIdDocumentBackUrl] = useState('');
  const [editDietary, setEditDietary] = useState('');
  const [editHospitality, setEditHospitality] = useState('');
  const [editSpecialRequests, setEditSpecialRequests] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('all');


  // Share link & image modal state
  const [copiedLink, setCopiedLink] = useState(false);
  const [enlargedImage, setEnlargedImage] = useState<string | null>(null);

  // Generate 10 consecutive dates for the X-axis
  const dateColumns = useMemo(() => {
    const dates: Date[] = [];
    for (let i = 0; i < 10; i++) {
      const d = new Date(baseDate);
      d.setDate(baseDate.getDate() + i);
      dates.push(d);
    }
    return dates;
  }, [baseDate]);

  const formatDateKey = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const handlePrevDay = () => {
    const next = new Date(baseDate);
    next.setDate(baseDate.getDate() - 3);
    setBaseDate(next);
  };

  const handleNextDay = () => {
    const next = new Date(baseDate);
    next.setDate(baseDate.getDate() + 3);
    setBaseDate(next);
  };

  const handleToday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    setBaseDate(d);
  };

  // Rooms in number order, filtered by view
  const sortedRooms = useMemo(() => [...rooms].sort((a, b) => a.roomNumber - b.roomNumber), [rooms]);
  const viewGroups = useMemo(() => {
    const groups: { label: string; count: number }[] = [];
    for (const r of sortedRooms) {
      const label = roomViewLabel(r);
      const g = groups.find((x) => x.label === label);
      if (g) g.count += 1;
      else groups.push({ label, count: 1 });
    }
    return groups;
  }, [sortedRooms]);
  const filteredRooms = useMemo(() => {
    if (filterCategory === 'all') return sortedRooms;
    return sortedRooms.filter((r) => roomViewLabel(r) === filterCategory);
  }, [sortedRooms, filterCategory]);

  // Check if a room is occupied/reserved on a specific date
  // Active stays only: cancelled bookings never show; a guest who left early stops on the day they left
  const getBookingForRoomDate = (roomId: string, dateStr: string) => {
    return bookings.find((b) => {
      if (b.roomId !== roomId || b.bookingStatus === 'cancelled') return false;
      if (b.bookingStatus !== 'checked_out' && !bookingTakesRoom(b)) return false; // lapsed legacy hold
      const end = b.bookingStatus === 'checked_out' && b.checkedOutAt ? todayInIST(new Date(b.checkedOutAt)) : b.checkOutDate;
      return dateStr >= b.checkInDate && dateStr < (end < b.checkOutDate ? end : b.checkOutDate);
    });
  };
  // Active holds first; a lapsed hold still shows (faded) until something takes the room
  const getBlockForRoomDate = (roomId: string, dateStr: string) => {
    const on = roomBlocks.filter((k) => k.roomId === roomId && dateStr >= k.fromDate && dateStr < k.toDate);
    return on.find((k) => blockIsActive(k)) || on[0];
  };
  const holdGroup = (h: RoomBlock) => (h.groupId ? roomBlocks.filter((x) => x.groupId === h.groupId) : [h]);

  const openGuestDrawer = (booking: CRMBooking) => {
    setSelectedBooking(booking);
    setEditName(booking.guest.fullName);
    setEditPhone(booking.guest.phone);
    setEditEmail(booking.guest.email || '');
    setEditState(booking.guest.state || 'West Bengal');
    setEditCity(booking.guest.city || '');
    setEditAddress(booking.guest.address || '');
    setEditNationality(booking.guest.nationality || 'Indian');
    setEditIdType(booking.guest.idType || 'Aadhaar Card');
    setEditIdNumber(booking.guest.idNumber || '');
    setEditIdDocumentUrl(booking.guest.idDocumentUrl || '');
    setEditIdDocumentBackUrl(booking.guest.idDocumentBackUrl || '');
    setEditDietary(booking.guest.dietaryPreferences || '');
    setEditHospitality(booking.guest.hospitalityPreferences || '');
    setEditSpecialRequests(booking.specialRequests || '');
    setIsEditingGuest(false);
    setCopiedLink(false);
  };

  const handleSaveGuest = () => {
    if (!selectedBooking) return;

    const docStatus =
      editIdDocumentUrl || editIdNumber
        ? selectedBooking.documentStatus === 'verified'
          ? 'verified'
          : 'submitted'
        : selectedBooking.documentStatus || 'pending';

    const guestUpdates = {
      fullName: editName.trim(),
      phone: editPhone.trim(),
      email: editEmail.trim() || undefined,
      state: editState,
      city: editCity.trim() || undefined,
      address: editAddress.trim() || undefined,
      nationality: editNationality || 'Indian',
      idType: editIdType,
      idNumber: editIdNumber.trim() || undefined,
      idDocumentUrl: editIdDocumentUrl || undefined,
      idDocumentBackUrl: editIdDocumentBackUrl || undefined,
      dietaryPreferences: editDietary.trim() || undefined,
      hospitalityPreferences: editHospitality.trim() || undefined,
      documentStatus: docStatus,
    };

    updateBookingGuestDetails(selectedBooking.id, guestUpdates, {
      specialRequests: editSpecialRequests.trim() || undefined,
    });

    // Update local copy
    setSelectedBooking({
      ...selectedBooking,
      specialRequests: editSpecialRequests.trim() || undefined,
      documentStatus: docStatus,
      guest: {
        ...selectedBooking.guest,
        ...guestUpdates,
      },
    });

    setIsEditingGuest(false);
  };

  const getShareableCheckinUrl = (booking: CRMBooking) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/guest-portal?booking=${encodeURIComponent(booking.bookingReference)}&phone=${encodeURIComponent(booking.guest.phone)}`;
  };

  const handleCopyShareableLink = (booking: CRMBooking) => {
    const url = getShareableCheckinUrl(booking);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showToast('Guest Portal & Digital Check-In link copied to clipboard!');
      setTimeout(() => setCopiedLink(false), 3000);
    }
  };

  const handleShareWhatsApp = (booking: CRMBooking) => {
    const url = getShareableCheckinUrl(booking);
    const cleanPhone = (booking.guest.whatsappNumber || booking.guest.phone).replace(/[^0-9]/g, '');
    const message = encodeURIComponent(
      `Namaste ${booking.guest.fullName}! 🌿\n\nGreetings from Savera Homestay. We look forward to hosting you in ${booking.roomName} (${booking.checkInDate} to ${booking.checkOutDate}).\n\nYour Universal Booking ID: ${booking.bookingReference}\n\nPlease click below to access your Guest Portal, complete digital check-in, and manage in-room dining & special requests:\n${url}\n\nWarm regards,\nSavera Homestay Team`
    );
    window.open(`https://wa.me/${cleanPhone}?text=${message}`, '_blank');
  };

  /** Opens WhatsApp to the guest with the booking voucher link (covers the whole group). */
  const handleShareVoucher = async (booking: CRMBooking) => {
    // Open the window now (a popup opened after an await is blocked by browsers)
    const win = typeof window !== 'undefined' ? window.open('', '_blank') : null;
    const url = await getVoucherLink(booking.id);
    if (!url) {
      win?.close();
      return;
    }
    const group = booking.groupId ? bookings.filter((b) => b.groupId === booking.groupId && b.bookingStatus !== 'cancelled') : [booking];
    const roomsText = group.map((b) => b.roomNumber).sort((a, b) => a - b).join(', ');
    const digits = (booking.guest.whatsappNumber || booking.guest.phone || '').replace(/[^0-9]/g, '');
    const phone = digits.length === 10 ? `91${digits}` : digits;
    const text = `🌿 *Savera Homestay – booking voucher*\n\nDear ${booking.guest.fullName},\n\nYour booking ${booking.bookingReference} (Room${group.length > 1 ? 's' : ''} ${roomsText}, ${booking.checkInDate} → ${booking.checkOutDate}).\n\n📄 View / download your voucher:\n${url}\n\nWarm regards,\nTeam Savera Homestay`;
    const wa = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
    if (win) win.location.href = wa;
    else window.location.href = wa;
  };

  const handleDrawerFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    isFront: boolean
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    readDocumentFile(file)
      .then((dataUrl) => {
        if (isFront) {
          setEditIdDocumentUrl(dataUrl);
        } else {
          setEditIdDocumentBackUrl(dataUrl);
        }
        showToast(`${isFront ? 'Front' : 'Back'} ID document attached`);
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Could not read this file', 'error'));
  };

  // Status badge styling helper
  const getStatusStyle = (status: RoomTapeStatus) => {
    switch (status) {
      case 'hold':
        return {
          bg: 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200',
          badge: 'bg-amber-500 text-forest-950',
          dot: 'bg-amber-500',
          label: 'Hold (Tentative)',
        };
      case 'confirmed':
        return {
          bg: 'bg-emerald-100 text-emerald-900 border-emerald-300 hover:bg-emerald-200',
          badge: 'bg-emerald-600 text-white',
          dot: 'bg-emerald-500',
          label: 'Confirmed / Paid',
        };
      case 'checked_in':
        return {
          bg: 'bg-blue-100 text-blue-900 border-blue-300 hover:bg-blue-200',
          badge: 'bg-blue-600 text-white',
          dot: 'bg-blue-500',
          label: 'Checked-In (In House)',
        };
      case 'maintenance':
        return {
          bg: 'bg-rose-100 text-rose-900 border-rose-300 hover:bg-rose-200',
          badge: 'bg-rose-600 text-white',
          dot: 'bg-rose-500',
          label: 'Under Maintenance',
        };
      default:
        return {
          bg: 'bg-sand-50 text-forest-800 border-sand-200 hover:bg-white',
          badge: 'bg-gray-400 text-white',
          dot: 'bg-gray-400',
          label: 'Available',
        };
    }
  };

  return (
    <div className="space-y-6">
      {/* Tape Chart Header & Filters */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-sand-200">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2.5">
              <div className="w-10 h-10 rounded-2xl bg-forest-900 text-sand-200 flex items-center justify-center shadow-xs">
                <CalendarDays className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-serif font-bold text-xl text-forest-950">
                  Tape Chart
                </h2>
                <p className="text-xs text-forest-700">
                  {sortedRooms.length} rooms · tap a free night to check in, pre-book or hold.
                </p>
              </div>
            </div>
          </div>

          {/* Controls: Range navigation & Legend */}
          <div className="flex flex-wrap items-center gap-3">
            {/* View Filter */}
            <div className="flex flex-wrap items-center gap-1 bg-sand-100/80 p-1 rounded-xl text-xs font-semibold">
              {[{ label: 'all', count: sortedRooms.length }, ...viewGroups].map((g) => (
                <button
                  key={g.label}
                  onClick={() => setFilterCategory(g.label)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg transition-all ${
                    filterCategory === g.label ? 'bg-forest-900 text-white shadow-xs' : 'text-forest-700 hover:text-forest-950'
                  }`}
                >
                  {g.label === 'all' ? 'All' : roomViewShort(g.label)} ({g.count})
                </button>
              ))}
            </div>

            {/* Date Navigator */}
            <div className="flex items-center space-x-1 bg-sand-100/80 p-1 rounded-xl">
              <button
                onClick={handlePrevDay}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1.5 rounded-lg text-forest-800 hover:bg-white transition-colors"
                title="Shift 3 days earlier"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={handleToday}
                className="min-h-[36px] px-3 py-1 text-xs font-bold rounded-lg hover:bg-white text-forest-900 transition-colors cursor-pointer"
                title="Jump to today"
              >
                Today
              </button>
              <button
                onClick={handleNextDay}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1.5 rounded-lg text-forest-800 hover:bg-white transition-colors"
                title="Shift 3 days later"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* The three desk flows */}
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => openDesk('checkin', { checkInDate: todayInIST() })}
                className="min-h-[38px] px-3 py-2 bg-blue-700 hover:bg-blue-600 active:scale-95 text-white font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5"
              >
                <LogIn className="w-4 h-4" /> Check in
              </button>
              <button
                onClick={() => openDesk('prebook', { checkInDate: formatDateKey(baseDate) < todayInIST() ? todayInIST() : formatDateKey(baseDate) })}
                className="min-h-[38px] px-3 py-2 bg-emerald-700 hover:bg-emerald-600 active:scale-95 text-white font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5"
              >
                <CalendarCheck className="w-4 h-4" /> Pre-book
              </button>
              <button
                onClick={() => setHoldPrefill({})}
                className="min-h-[38px] px-3 py-2 bg-amber-500 hover:bg-amber-400 active:scale-95 text-forest-950 font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5"
              >
                <PauseCircle className="w-4 h-4" /> Hold
              </button>
            </div>
          </div>
        </div>

        {/* Color Legend Bar */}
        <div className="mt-4 pt-4 border-t border-[#E5DEC9] flex flex-wrap items-center gap-4 text-xs">
          <span className="text-[11px] uppercase tracking-wider text-[#5C6D66] font-bold">
            Tape Statuses:
          </span>
          {[
            { cls: 'bg-blue-500', label: 'In-house' },
            { cls: 'bg-emerald-600', label: 'Pre-booked' },
            { cls: 'bg-amber-400', label: 'On hold' },
            { cls: 'bg-amber-100 border border-dashed border-amber-400', label: 'Hold lapsed' },
            { cls: 'bg-rose-500', label: 'Out of service tonight' },
            { cls: 'bg-[#FAF6EE] border border-[#E5DEC9]', label: 'Free' },
          ].map((l) => (
            <div key={l.label} className="flex items-center space-x-1.5">
              <span className={`w-3 h-3 rounded-md ${l.cls}`} />
              <span className="font-medium text-[#142820]">{l.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Visual Tape Chart Grid */}
      <div className="bg-white rounded-3xl shadow-sm border border-[#E5DEC9] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left min-w-[950px]">
            {/* Table Header: Dates (X-axis) */}
            <thead>
              <tr className="bg-[#142820] text-white border-b border-[#1E3A2F]">
                <th className="sticky left-0 z-20 bg-[#142820] px-3 py-3.5 w-32 text-xs font-serif font-bold tracking-wide border-r border-[#1E3A2F]">
                  Room
                </th>
                {dateColumns.map((d, i) => {
                  const dateKey = formatDateKey(d);
                  const isToday = dateKey === formatDateKey(new Date());
                  const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                  return (
                    <th
                      key={i}
                      className={`px-2.5 py-3 text-center text-xs font-semibold border-r border-[#1E3A2F]/60 transition-colors ${
                        isToday
                          ? 'bg-[#1E3A2F] text-[#C5A059] font-bold'
                          : isWeekend
                          ? 'bg-[#172D24] text-amber-200'
                          : 'bg-[#142820] text-gray-200'
                      }`}
                    >
                      <div className="text-[10px] uppercase tracking-wider text-[#A3B899] flex items-center justify-center space-x-1">
                        <span>{d.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                        {isWeekend && (
                          <span className="text-[8px] bg-[#C5A059]/25 text-[#E6C687] px-1 rounded font-bold">
                            WE
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-mono mt-0.5">
                        {d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </div>
                      {isToday && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.2 bg-[#C85A32] text-white text-[9px] font-extrabold rounded-full shadow-2xs">
                          TODAY
                        </span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>

            {/* Table Body: 7 Rooms (Y-axis) */}
            <tbody className="divide-y divide-[#E5DEC9]">
              {filteredRooms.map((room) => {
                const roomClean = room.currentStatus === 'available';
                const roomMaintenance = room.currentStatus === 'maintenance';
                const roomInHouse = room.currentStatus === 'checked_in';

                return (
                  <tr key={room.id} className="hover:bg-[#FAF8F5]/80 transition-colors group">
                    {/* Sticky Room Label with Live Housekeeping Dot */}
                    <td className="sticky left-0 z-10 bg-white group-hover:bg-[#FAF8F5] px-3 py-3.5 border-r border-[#E5DEC9] shadow-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center space-x-2.5">
                          <div className="relative shrink-0">
                            <span title={roomViewLabel(room)} className="px-2 h-8 min-w-[44px] rounded-lg bg-[#142820] text-[#C5A059] text-sm font-mono font-bold flex items-center justify-center shadow-xs">
                              {room.roomNumber}
                            </span>
                            {/* Live Housekeeping / Occupancy Dot */}
                            <span
                              className={`absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full border-2 border-white ${
                                roomClean
                                  ? 'bg-emerald-500'
                                  : roomMaintenance
                                  ? 'bg-rose-500 animate-pulse'
                                  : roomInHouse
                                  ? 'bg-blue-600'
                                  : 'bg-amber-400'
                              }`}
                              title={`Housekeeping State: ${(room.currentStatus || 'available').toUpperCase()}`}
                            />
                          </div>

                        </div>

                        {/* Room Status Indicator Dropdown */}
                        {/* Occupancy comes from bookings; staff only mark a room out of service */}
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <select
                            value={room.currentStatus === 'maintenance' ? 'maintenance' : 'in_service'}
                            onChange={(e) => updateRoomStatus(room.id, (e.target.value === 'maintenance' ? 'maintenance' : 'available') as RoomTapeStatus)}
                            aria-label={`Room ${room.roomNumber} service status`}
                            className="text-[10px] font-bold uppercase rounded-lg border border-[#E5DEC9] bg-[#FAF8F5] text-[#142820] py-1 px-1.5 focus:ring-1 focus:ring-[#142820]"
                          >
                            <option value="in_service">🟢 In service</option>
                            <option value="maintenance">🔴 Out tonight</option>
                          </select>
                        </div>
                      </div>
                    </td>

                    {/* Date Cells */}
                    {dateColumns.map((d, dIdx) => {
                      const dateKey = formatDateKey(d);
                      const booking = getBookingForRoomDate(room.id, dateKey);
                      // Holds keep rooms off sale; the maintenance flag means "out of service tonight" only
                      const hold = booking ? undefined : getBlockForRoomDate(room.id, dateKey);
                      const outTonight = !booking && !hold && room.currentStatus === 'maintenance' && dateKey === todayInIST();
                      const isWeekend = d.getDay() === 0 || d.getDay() === 6;

                      if (hold) {
                        const active = blockIsActive(hold);
                        const groupSize = holdGroup(hold).length;
                        return (
                          <td key={dIdx} className="px-1 py-1.5 border-r border-[#E5DEC9]">
                            <button
                              type="button"
                              onClick={() => setSelectedHold(hold)}
                              aria-label={`Room ${room.roomNumber}, ${dateKey}, ${active ? 'on hold' : 'hold lapsed'}: ${holdLabel(hold)}`}
                              className={`w-full h-12 rounded-xl p-1.5 text-left border flex flex-col justify-between overflow-hidden text-[10px] ${
                                active
                                  ? 'bg-[repeating-linear-gradient(135deg,#FDE68A_0,#FDE68A_6px,#FCD34D_6px,#FCD34D_12px)] border-amber-400 text-amber-950'
                                  : 'bg-amber-50 border-dashed border-amber-300 text-amber-800/70'
                              }`}
                            >
                              <span className="font-bold truncate flex items-center gap-1">
                                <PauseCircle className="w-3 h-3 shrink-0" /> {active ? 'Hold' : 'Lapsed'}
                                {groupSize > 1 && <span className="text-[8px] font-mono">×{groupSize}</span>}
                              </span>
                              <span className="text-[9px] truncate">{holdLabel(hold)}</span>
                            </button>
                          </td>
                        );
                      }

                      if (outTonight) {
                        return (
                          <td key={dIdx} className="px-1 py-1.5 border-r border-[#E5DEC9] text-center bg-rose-50/80">
                            <div className="h-12 rounded-xl bg-rose-100/90 border border-rose-300 flex flex-col items-center justify-center p-1 text-[10px] text-rose-800">
                              <span className="font-bold">Out tonight</span>
                              <span className="text-[9px] text-rose-600">Out of service</span>
                            </div>
                          </td>
                        );
                      }

                      if (booking) {
                        const style = getStatusStyle(booking.tapeStatus);
                        const isStart = booking.checkInDate === dateKey;
                        const isEnd = booking.checkOutDate === dateKey;

                        return (
                          <td
                            key={dIdx}
                            className="px-1 py-1.5 border-r border-[#E5DEC9]"
                          >
                            <button
                              onClick={() => openGuestDrawer(booking)}
                              className={`w-full h-12 rounded-xl p-1.5 text-left border shadow-xs transition-all flex flex-col justify-between overflow-hidden cursor-pointer ${style.bg}`}
                              title={`Click to inspect ${booking.guest.fullName}'s stay & folio`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-[11px] truncate leading-tight flex items-center gap-0.5">
                                  {booking.groupId && <Users className="w-3 h-3 shrink-0" aria-label="group booking" />}
                                  {booking.guest.fullName.split(' ')[0]}
                                </span>
                                <span className={`text-[9px] font-mono px-1 py-0.2 rounded font-extrabold ${style.badge}`}>
                                  {booking.mealPlan}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[10px] text-[#142820]">
                                <span className="text-[9px] opacity-80">
                                  {isStart ? '↳ In' : isEnd ? 'Out ↵' : 'Stay'}
                                </span>
                                <span className="text-[9px] font-mono font-medium">
                                  ₹{booking.roomRatePerNight}
                                </span>
                              </div>
                            </button>
                          </td>
                        );
                      }

                      // Empty available cell with weekend tinting
                      return (
                        <td
                          key={dIdx}
                          className={`px-1 py-1.5 border-r border-[#E5DEC9] text-center transition-colors ${
                            isWeekend ? 'bg-[#FAF6EE]/80' : 'bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={cellActions(dateKey, { isAdmin }).past && !isAdmin}
                            onClick={() => setCellMenu({ roomId: room.id, roomNumber: room.roomNumber, date: dateKey })}
                            className={`w-full h-12 rounded-xl border border-dashed text-[11px] transition-all flex flex-col items-center justify-center cursor-pointer group ${
                              isWeekend
                                ? 'border-[#E5DEC9] hover:border-[#C85A32] hover:bg-[#FAF8F5] text-[#8C9B90] hover:text-[#C85A32]'
                                : 'border-[#EBE5DA] hover:border-[#C85A32] hover:bg-[#FAF8F5] text-[#A3B899] hover:text-[#C85A32]'
                            }`}
                            aria-label={`Room ${room.roomNumber}, ${dateKey}, free`}
                            title={`Room ${room.roomNumber} · ${dateKey}: check in, pre-book or hold`}
                          >
                            <Plus className="w-3.5 h-3.5 text-transparent group-hover:text-[#C85A32] transition-colors" />
                            <span className="text-[9px] opacity-80 font-mono group-hover:opacity-100">
                              {dateKey < todayInIST() ? '' : isWeekend ? 'Weekend' : 'Free'}
                            </span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Free night: the three desk flows */}
      {cellMenu && (() => {
        const acts = cellActions(cellMenu.date, { isAdmin });
        const choose = (fn: () => void) => {
          setCellMenu(null);
          fn();
        };
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4" onClick={() => setCellMenu(null)}>
            <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 space-y-3" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`Room ${cellMenu.roomNumber}`}>
              <div>
                <h3 className="font-serif font-bold text-base text-[#142820]">Room {cellMenu.roomNumber}</h3>
                <p className="text-xs text-forest-600">{new Date(`${cellMenu.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} · you can add more rooms in the next step</p>
              </div>
              <div className="grid gap-2">
                <button
                  type="button"
                  disabled={!acts.checkIn}
                  onClick={() => choose(() => openDesk('checkin', { roomIds: [cellMenu.roomId], checkInDate: cellMenu.date }))}
                  className="min-h-[48px] px-4 rounded-2xl bg-blue-700 text-white font-bold text-sm flex items-center gap-2 disabled:bg-sand-200 disabled:text-forest-500"
                >
                  <LogIn className="w-4 h-4" /> Check in{!acts.checkIn && <span className="text-[11px] font-normal">(arrivals today only)</span>}
                </button>
                <button
                  type="button"
                  disabled={!acts.preBook}
                  onClick={() => choose(() => openDesk('prebook', { roomIds: [cellMenu.roomId], checkInDate: cellMenu.date }))}
                  className="min-h-[48px] px-4 rounded-2xl bg-emerald-700 text-white font-bold text-sm flex items-center gap-2 disabled:opacity-50"
                >
                  <CalendarCheck className="w-4 h-4" /> Pre-book
                </button>
                <button
                  type="button"
                  disabled={!acts.hold}
                  onClick={() => choose(() => setHoldPrefill({ roomIds: [cellMenu.roomId], fromDate: cellMenu.date }))}
                  className="min-h-[48px] px-4 rounded-2xl bg-amber-500 text-forest-950 font-bold text-sm flex items-center gap-2 disabled:opacity-50"
                >
                  <PauseCircle className="w-4 h-4" /> Hold
                </button>
              </div>
              <button type="button" onClick={() => setCellMenu(null)} className="w-full py-2 text-xs font-bold text-forest-700">
                Cancel
              </button>
            </div>
          </div>
        );
      })()}

      {/* Hold details: turn into a pre-booking or check-in, extend, or release */}
      {selectedHold && (() => {
        const live = roomBlocks.find((h) => h.id === selectedHold.id) || selectedHold;
        const group = holdGroup(live);
        const active = blockIsActive(live);
        const roomsText = group.map((h) => h.roomNumber).sort((a, b) => a - b).join(', ');
        const prefillFromHold = (): DeskBookingPrefill => ({
          roomIds: group.map((h) => h.roomId),
          checkInDate: live.fromDate,
          checkOutDate: live.toDate,
          guestName: live.guestName,
          guestPhone: live.guestPhone,
          fromHolds: group,
        });
        const close = () => setSelectedHold(null);
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4" onClick={close}>
            <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 text-xs" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Hold">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-serif font-bold text-base text-[#142820] flex items-center gap-2">
                    <PauseCircle className="w-4 h-4 text-amber-600" /> Hold · room{group.length > 1 ? 's' : ''} {roomsText}
                  </h3>
                  <p className="text-forest-600">
                    {live.fromDate} → {live.toDate} · {holdLabel(live)}
                  </p>
                </div>
                <button type="button" onClick={close} aria-label="Close" className="w-8 h-8 rounded-full bg-sand-100 flex items-center justify-center">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className={`rounded-xl p-3 border ${active ? 'bg-amber-50 border-amber-200' : 'bg-sand-50 border-sand-200'}`}>
                <p className="font-bold">{live.expiresAt ? describeHoldExpiry(live.expiresAt) : 'Until released'}</p>
                {live.guestPhone && <p>Guest mobile: {live.guestPhone}</p>}
                <p className="text-forest-600">Set by {live.createdByName || 'staff'}{live.endedEarlyAt ? ` · ended early by ${live.endedEarlyByName}` : ''}</p>
                {!active && <p className="text-amber-800 mt-1">This hold has lapsed: the room{group.length > 1 ? 's are' : ' is'} back on sale. Extend it to keep {group.length > 1 ? 'them' : 'it'}.</p>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={live.fromDate !== todayInIST()}
                  onClick={() => {
                    close();
                    openDesk('checkin', prefillFromHold());
                  }}
                  className="min-h-[44px] rounded-xl bg-blue-700 text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
                  title={live.fromDate !== todayInIST() ? 'Check-in is for arrivals today' : undefined}
                >
                  <LogIn className="w-4 h-4" /> Check in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    openDesk('prebook', prefillFromHold());
                  }}
                  className="min-h-[44px] rounded-xl bg-emerald-700 text-white font-bold flex items-center justify-center gap-1.5"
                >
                  <CalendarCheck className="w-4 h-4" /> Pre-book
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">Keep for the next</span>
                {[2, 6, 24].map((h) => (
                  <button key={h} type="button" onClick={() => extendRoomHold(live.id, { hours: h, group: true })} className="px-3 py-1.5 rounded-lg border border-sand-300 font-bold">
                    {h} h
                  </button>
                ))}
                {live.expiresAt && (
                  <button type="button" onClick={() => extendRoomHold(live.id, { untilReleased: true, group: true })} className="px-3 py-1.5 rounded-lg border border-sand-300 font-bold">
                    until released
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (await releaseRoomHold(live.id, true)) close();
                }}
                className="w-full min-h-[44px] rounded-xl border border-rose-300 text-rose-700 font-bold"
              >
                Release hold{group.length > 1 ? ` on all ${group.length} rooms` : ''}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Guest Drawer / Profile & Preferences Modal */}
      {selectedBooking && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end">
          <div
            className="w-full max-w-xl bg-white h-full shadow-2xl overflow-y-auto flex flex-col animate-in slide-in-from-right duration-200"
          >
            {/* Drawer Header */}
            <div className="sticky top-0 z-10 bg-forest-900 text-white p-5 flex items-center justify-between border-b border-forest-800">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-forest-800 flex items-center justify-center border border-forest-700">
                  <User className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <h3 className="font-serif font-bold text-base text-white">
                    {selectedBooking.guest.fullName}
                  </h3>
                  <span className="text-xs text-sand-300">
                    Booking #{selectedBooking.bookingReference} • Room {selectedBooking.roomNumber}
                  </span>
                  {selectedBooking.groupId && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-amber-300">
                      <Users className="w-3.5 h-3.5" /> Group: rooms{' '}
                      {bookings
                        .filter((b) => b.groupId === selectedBooking.groupId && b.bookingStatus !== 'cancelled')
                        .map((b) => b.roomNumber)
                        .sort((a, b) => a - b)
                        .join(', ')}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                aria-label="Close guest details drawer"
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 text-white flex items-center justify-center transition-all border border-white/20 shrink-0 cursor-pointer shadow-xs"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="p-6 space-y-6 flex-1 text-forest-950">
              {/* Check-In / Check-Out Quick Action Bar */}
              <div className="bg-sand-50 p-4 rounded-2xl border border-sand-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] uppercase font-bold text-forest-600 block">
                    Current Stay State
                  </span>
                  <div className="flex items-center space-x-2 mt-0.5">
                    <span
                      className={`inline-flex items-center space-x-1 text-xs font-extrabold px-2.5 py-1 rounded-full ${
                        selectedBooking.tapeStatus === 'checked_in'
                          ? 'bg-blue-100 text-blue-900 border border-blue-300'
                          : selectedBooking.tapeStatus === 'confirmed'
                          ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-current" />
                      <span>{(selectedBooking.tapeStatus || selectedBooking.bookingStatus || '').toUpperCase()}</span>
                    </span>
                    <span className="text-xs text-forest-700">
                      Meal Plan: <strong>{selectedBooking.mealPlan}</strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedBooking.bookingStatus !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => void handleShareVoucher(selectedBooking)}
                      className="min-h-[44px] px-3 py-2 bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold text-xs rounded-xl flex items-center gap-1.5"
                      title="Send the booking voucher to the guest on WhatsApp"
                    >
                      <FileText className="w-4 h-4" /> Share voucher
                    </button>
                  )}
                  {canAddDeskCharges(currentUser?.role) && !deskChargeProblem(selectedBooking, todayInIST()) && (
                    <button
                      type="button"
                      onClick={() => setAddingTo(selectedBooking)}
                      className="min-h-[44px] px-3 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[#142820] font-bold text-xs rounded-xl flex items-center gap-1.5"
                      title="Add food, a transfer, a rental or a celebration to this bill"
                    >
                      <Plus className="w-4 h-4" /> Add to bill
                    </button>
                  )}
                  {selectedBooking.bookingStatus === 'checked_out' || selectedBooking.bookingStatus === 'cancelled' ? (
                    <span className="text-xs font-bold uppercase text-forest-600">{selectedBooking.bookingStatus.replace('_', ' ')}</span>
                  ) : selectedBooking.bookingStatus !== 'checked_in' ? (
                    selectedBooking.checkInDate > todayInIST() ? (
                      <span className="text-[11px] text-forest-600">Check-in opens on {selectedBooking.checkInDate}</span>
                    ) : (
                    <button
                      onClick={() => setCheckInFor(selectedBooking)}
                      className="min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-bold text-xs rounded-xl shadow transition-all flex items-center space-x-1.5 cursor-pointer"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>{selectedBooking.groupId ? 'Check in group' : 'Check in'}</span>
                    </button>
                    )
                  ) : (
                    <button
                      onClick={() => {
                        setCheckoutBooking(selectedBooking);
                      }}
                      className="min-h-[44px] px-4 py-2 bg-rose-600 hover:bg-rose-500 active:scale-95 text-white font-bold text-xs rounded-xl shadow transition-all flex items-center space-x-1.5 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Review Bills &amp; Checkout</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Stay Dates & Tariff Card */}
              <div className="bg-white p-4 rounded-2xl border border-sand-200 text-xs space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-forest-600 uppercase font-bold block">
                      Check-In Date
                    </span>
                    <span className="font-bold text-forest-900">{selectedBooking.checkInDate}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-forest-600 uppercase font-bold block">
                      Check-Out Date
                    </span>
                    <span className="font-bold text-forest-900">{selectedBooking.checkOutDate}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-forest-600 uppercase font-bold block">
                      Stay &amp; Tariff
                    </span>
                    <span className="font-bold text-forest-900">
                      {selectedBooking.totalNights}N @ ₹{selectedBooking.roomRatePerNight.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-forest-600 uppercase font-bold block">
                      Occupancy
                    </span>
                    <span className="font-bold text-forest-900">
                      {selectedBooking.adultsCount || 2} Adults{(selectedBooking.childrenCount || 0) > 0 ? `, ${selectedBooking.childrenCount} Ch` : ''}
                    </span>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-sand-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-forest-700">
                    Stay Total:{' '}
                    <strong className="font-mono text-forest-950">
                      ₹{selectedBooking.totalRoomAmount.toLocaleString('en-IN')}
                    </strong>
                    {(selectedBooking.totalExtraCharges || 0) > 0 && (
                      <span className="text-[10px] text-emerald-800 ml-1.5 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                        Incl. ₹{selectedBooking.totalExtraCharges?.toLocaleString('en-IN')} extra guest charges
                      </span>
                    )}
                  </div>
                  {selectedBooking.advancePaid ? (
                    <div className="text-emerald-700 font-semibold">
                      Advance Paid:{' '}
                      <span className="font-mono font-bold">
                        ₹{selectedBooking.advancePaid.toLocaleString('en-IN')}
                      </span>
                    </div>
                  ) : (
                    <span className="text-amber-700 text-[11px] font-medium">
                      No Advance Recorded
                    </span>
                  )}
                </div>
              </div>

              {/* Shareable Guest Check-In & Document Upload Link Box */}
              <div className="bg-gradient-to-br from-forest-900 via-forest-950 to-forest-900 text-white p-5 rounded-2xl border border-forest-800 shadow-md space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Share2 className="w-4 h-4 text-amber-300" />
                    <h4 className="font-serif font-bold text-sm text-white">
                      Guest Self Check-In &amp; Document Upload Link
                    </h4>
                  </div>
                  <span
                    className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                      selectedBooking.documentStatus === 'verified'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                        : selectedBooking.documentStatus === 'submitted'
                        ? 'bg-blue-500/20 text-blue-300 border-blue-400/40'
                        : 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                    }`}
                  >
                    {selectedBooking.documentStatus === 'verified'
                      ? 'ID Verified ✓'
                      : selectedBooking.documentStatus === 'submitted'
                      ? 'Documents Submitted'
                      : 'Pending Guest Upload'}
                  </span>
                </div>

                <p className="text-xs text-sand-300 leading-relaxed">
                  Send this link to <strong className="text-white">{selectedBooking.guest.fullName}</strong>. They can verify their reservation, review their stay details, and upload front &amp; back photos of their government ID before arrival.
                </p>

                {/* Link Bar */}
                <div className="bg-white/10 p-2.5 rounded-xl border border-white/15 flex items-center justify-between gap-2">
                  <div className="font-mono text-[11px] text-amber-200 truncate select-all flex-1">
                    {getShareableCheckinUrl(selectedBooking)}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyShareableLink(selectedBooking)}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 active:scale-95 text-forest-950 font-bold text-xs flex items-center space-x-1 shrink-0 transition-all cursor-pointer"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleShareWhatsApp(selectedBooking)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs flex items-center space-x-1.5 transition-all cursor-pointer shadow-xs"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Send via WhatsApp</span>
                  </button>

                  <a
                    href={getShareableCheckinUrl(selectedBooking)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-sand-200 hover:text-white font-bold text-xs flex items-center space-x-1.5 transition-all"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Guest Portal</span>
                  </a>

                  {selectedBooking.documentStatus === 'submitted' && (
                    <button
                      type="button"
                      onClick={() => updateBookingDocumentStatus(selectedBooking.id, 'verified')}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-forest-950 font-bold text-xs flex items-center space-x-1.5 transition-all ml-auto cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approve &amp; Verify ID</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Guest Profile & Government ID Verification Section */}
              <div className="bg-sand-50 p-5 rounded-2xl border border-sand-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <h4 className="font-serif font-bold text-sm text-forest-900">
                      Guest Profile &amp; ID Documents
                    </h4>
                  </div>
                  {!isEditingGuest ? (
                    <button
                      onClick={() => setIsEditingGuest(true)}
                      className="text-xs text-forest-700 hover:text-forest-950 font-bold underline cursor-pointer"
                    >
                      Edit Profile &amp; Documents
                    </button>
                  ) : (
                    <button
                      onClick={handleSaveGuest}
                      className="min-h-[36px] px-3.5 py-1.5 bg-forest-900 hover:bg-forest-800 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                    >
                      Save Changes
                    </button>
                  )}
                </div>

                {isEditingGuest ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          Phone / WhatsApp *
                        </label>
                        <input
                          type="text"
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          Email Address
                        </label>
                        <input
                          type="email"
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          Nationality
                        </label>
                        <input
                          type="text"
                          value={editNationality}
                          onChange={(e) => setEditNationality(e.target.value)}
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          State / UT
                        </label>
                        <select
                          value={editState}
                          onChange={(e) => setEditState(e.target.value)}
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white font-medium text-forest-950"
                        >
                          {INDIAN_STATES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          City / Town
                        </label>
                        <input
                          type="text"
                          value={editCity}
                          onChange={(e) => setEditCity(e.target.value)}
                          placeholder="e.g. Siliguri, Kolkata"
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          Residential Address
                        </label>
                        <input
                          type="text"
                          value={editAddress}
                          onChange={(e) => setEditAddress(e.target.value)}
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          ID Document Type
                        </label>
                        <select
                          value={editIdType}
                          onChange={(e) => setEditIdType(e.target.value)}
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white font-medium text-forest-950"
                        >
                          <option value="Aadhaar Card">Aadhaar Card</option>
                          <option value="Passport & ILP">Passport &amp; Inner Line Permit</option>
                          <option value="Driver License">Driver License</option>
                          <option value="Voter ID Card">Voter ID Card</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-forest-800 block mb-1">
                          ID Document Number
                        </label>
                        <input
                          type="text"
                          value={editIdNumber}
                          onChange={(e) => setEditIdNumber(e.target.value)}
                          placeholder="e.g. 1234-5678-9012"
                          className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white font-mono text-forest-950"
                        />
                      </div>
                    </div>

                    {/* Photo Upload in Edit Mode */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="p-3 bg-white rounded-xl border border-sand-300 text-center">
                        <span className="text-[11px] font-bold text-forest-800 block mb-1.5">
                          Front ID Photo
                        </span>
                        {editIdDocumentUrl ? (
                          <div className="space-y-1.5">
                            <div className="w-full h-24 rounded-lg overflow-hidden bg-sand-100 border border-sand-200">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={editIdDocumentUrl} alt="Front ID" className="w-full h-full object-contain" />
                            </div>
                            <button
                              type="button"
                              onClick={() => setEditIdDocumentUrl('')}
                              className="text-[10px] text-rose-600 font-bold hover:underline"
                            >
                              Remove Photo
                            </button>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center justify-center p-3 cursor-pointer hover:bg-sand-50 rounded-lg">
                            <Upload className="w-5 h-5 text-forest-500 mb-1" />
                            <span className="text-xs font-bold text-forest-900">Upload Front</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => handleDrawerFileUpload(e, true)}
                            />
                          </label>
                        )}
                      </div>

                      <div className="p-3 bg-white rounded-xl border border-sand-300 text-center">
                        <span className="text-[11px] font-bold text-forest-800 block mb-1.5">
                          Back ID Photo (Optional)
                        </span>
                        {editIdDocumentBackUrl ? (
                          <div className="space-y-1.5">
                            <div className="w-full h-24 rounded-lg overflow-hidden bg-sand-100 border border-sand-200">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={editIdDocumentBackUrl} alt="Back ID" className="w-full h-full object-contain" />
                            </div>
                            <button
                              type="button"
                              onClick={() => setEditIdDocumentBackUrl('')}
                              className="text-[10px] text-rose-600 font-bold hover:underline"
                            >
                              Remove Photo
                            </button>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center justify-center p-3 cursor-pointer hover:bg-sand-50 rounded-lg">
                            <Upload className="w-5 h-5 text-forest-500 mb-1" />
                            <span className="text-xs font-bold text-forest-900">Upload Back</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => handleDrawerFileUpload(e, false)}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="flex items-center space-x-2">
                        <Phone className="w-4 h-4 text-forest-600" />
                        <span className="font-medium">{selectedBooking.guest.phone}</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Mail className="w-4 h-4 text-forest-600" />
                        <span className="font-medium">{selectedBooking.guest.email || 'No email provided'}</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <MapPin className="w-4 h-4 text-forest-600" />
                        <span>
                          {selectedBooking.guest.city || selectedBooking.guest.address
                            ? `${selectedBooking.guest.city || ''} ${selectedBooking.guest.address || ''}`
                            : 'No address logged'}
                        </span>
                      </div>
                      <div className="text-forest-700">
                        Nationality: <strong>{selectedBooking.guest.nationality || 'Indian'}</strong>
                      </div>
                      <div className="sm:col-span-2 text-forest-900 bg-white p-2.5 rounded-xl border border-sand-200">
                        <strong>{selectedBooking.guest.idType || 'Government ID'}:</strong>{' '}
                        <span className="font-mono font-bold">
                          {selectedBooking.guest.idNumber || 'Not provided yet'}
                        </span>
                      </div>
                    </div>

                    {/* ID Photos Previews */}
                    <div>
                      <span className="text-[11px] font-bold text-forest-800 uppercase block mb-2">
                        Government ID Document Photos
                      </span>
                      <div className="grid grid-cols-2 gap-3">
                        {/* Front Thumbnail */}
                        <div className="bg-white p-2.5 rounded-xl border border-sand-200">
                          <span className="text-[10px] font-bold text-forest-600 block mb-1">
                            Front Page
                          </span>
                          {selectedBooking.guest.idDocumentUrl ? (
                            <div
                              onClick={() => setEnlargedImage(selectedBooking.guest.idDocumentUrl || null)}
                              className="w-full h-28 rounded-lg overflow-hidden bg-sand-100 border border-sand-200 relative group cursor-pointer"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={selectedBooking.guest.idDocumentUrl}
                                alt="Front ID"
                                className="w-full h-full object-contain"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold">
                                <Eye className="w-4 h-4 mr-1" /> View Full
                              </div>
                            </div>
                          ) : (
                            <div className="w-full h-28 rounded-lg bg-sand-100 border border-dashed border-sand-300 flex flex-col items-center justify-center text-forest-500 text-[10px]">
                              <FileText className="w-5 h-5 mb-1" />
                              <span>No Front Image</span>
                            </div>
                          )}
                        </div>

                        {/* Back Thumbnail */}
                        <div className="bg-white p-2.5 rounded-xl border border-sand-200">
                          <span className="text-[10px] font-bold text-forest-600 block mb-1">
                            Back / Address Page
                          </span>
                          {selectedBooking.guest.idDocumentBackUrl ? (
                            <div
                              onClick={() => setEnlargedImage(selectedBooking.guest.idDocumentBackUrl || null)}
                              className="w-full h-28 rounded-lg overflow-hidden bg-sand-100 border border-sand-200 relative group cursor-pointer"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={selectedBooking.guest.idDocumentBackUrl}
                                alt="Back ID"
                                className="w-full h-full object-contain"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold">
                                <Eye className="w-4 h-4 mr-1" /> View Full
                              </div>
                            </div>
                          ) : (
                            <div className="w-full h-28 rounded-lg bg-sand-100 border border-dashed border-sand-300 flex flex-col items-center justify-center text-forest-500 text-[10px]">
                              <FileText className="w-5 h-5 mb-1" />
                              <span>No Back Image</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Dietary & Hospitality Preferences */}
              <div className="bg-sand-50 p-5 rounded-2xl border border-sand-200 space-y-4">
                <div className="flex items-center space-x-2">
                  <Coffee className="w-4 h-4 text-amber-700" />
                  <h4 className="font-serif font-bold text-sm text-forest-900">
                    Dietary &amp; Hospitality Mandates
                  </h4>
                </div>

                {isEditingGuest ? (
                  <div className="space-y-3">
                    <div>
                      <label className="text-[11px] font-bold text-forest-800 block mb-1">
                        Dietary Preferences &amp; Allergies
                      </label>
                      <textarea
                        rows={2}
                        value={editDietary}
                        onChange={(e) => setEditDietary(e.target.value)}
                        placeholder="e.g., Strict Jain, Peanut Allergy, Vegan"
                        className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-forest-800 block mb-1">
                        Hospitality &amp; Room Preferences
                      </label>
                      <textarea
                        rows={2}
                        value={editHospitality}
                        onChange={(e) => setEditHospitality(e.target.value)}
                        placeholder="e.g., Extra warm duvet, fireplace prepped at 6 PM"
                        className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-forest-800 block mb-1">
                        Special Requests / Staff Notes
                      </label>
                      <textarea
                        rows={2}
                        value={editSpecialRequests}
                        onChange={(e) => setEditSpecialRequests(e.target.value)}
                        placeholder="e.g., Late arrival, manual discount agreed with guest"
                        className="w-full text-xs p-2.5 rounded-xl border border-sand-300 bg-white text-forest-950"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="p-3 bg-white rounded-xl border border-sand-200">
                      <span className="text-[10px] uppercase font-bold text-terracotta-700 block mb-0.5">
                        Dietary Mandate (Sent to Kitchen):
                      </span>
                      <p className="text-forest-900 font-medium">
                        {selectedBooking.guest.dietaryPreferences || 'Standard mountain palate (No known allergies)'}
                      </p>
                    </div>

                    <div className="p-3 bg-white rounded-xl border border-sand-200">
                      <span className="text-[10px] uppercase font-bold text-forest-700 block mb-0.5">
                        Hospitality &amp; Room Setup:
                      </span>
                      <p className="text-forest-900 font-medium">
                        {selectedBooking.guest.hospitalityPreferences || 'Standard room setup requested.'}
                      </p>
                    </div>

                    {selectedBooking.specialRequests && (
                      <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-amber-950">
                        <span className="text-[10px] uppercase font-bold text-amber-800 block mb-0.5">
                          Reservation Notes:
                        </span>
                        <p className="italic">&ldquo;{selectedBooking.specialRequests}&rdquo;</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Drawer Footer */}
            <div className="p-4 bg-sand-100 border-t border-sand-200 flex items-center justify-between">
              <span className="text-xs text-forest-700 font-mono">
                Booking Reference: {selectedBooking.bookingReference}
              </span>
              <button
                onClick={() => setSelectedBooking(null)}
                className="min-h-[44px] px-5 py-2 bg-forest-900 text-white font-bold text-xs rounded-xl hover:bg-forest-800 transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Enlarged Photo Modal */}
      {enlargedImage && (
        <div
          className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
          onClick={() => setEnlargedImage(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] bg-white rounded-3xl p-3 overflow-hidden shadow-2xl cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={enlargedImage}
              alt="Government ID Full Preview"
              className="max-w-full max-h-[82vh] object-contain rounded-2xl mx-auto shadow-inner"
            />
            <button
              onClick={() => setEnlargedImage(null)}
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-forest-950/80 hover:bg-forest-950 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* The three desk flows */}
      <DeskBookingModal mode={deskMode || 'prebook'} isOpen={deskMode !== null} onClose={() => setDeskMode(null)} prefill={deskPrefill} />
      <HoldModal isOpen={holdPrefill !== null} onClose={() => setHoldPrefill(null)} prefill={holdPrefill || undefined} />
      <CheckInModal
        booking={checkInFor}
        onClose={() => setCheckInFor(null)}
        onDone={() => setSelectedBooking(null)}
      />

      {/* Guest Checkout Modal */}
      {checkoutBooking && (
        <GuestCheckoutModal
          isOpen={Boolean(checkoutBooking)}
          booking={checkoutBooking}
          onClose={() => {
            setCheckoutBooking(null);
            setSelectedBooking(null);
          }}
        />
      )}

      {addingTo && <AddChargeModal booking={addingTo} onClose={() => setAddingTo(null)} />}
    </div>
  );
}
