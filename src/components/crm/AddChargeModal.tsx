'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, UtensilsCrossed, Car, Bike, Sparkles, Plus, Minus, ShieldCheck } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import type { CRMBooking } from '@/types/crm';
import { ADDON_KIND_LABEL, ADDON_UNIT_LABEL, addonLineTitle, CatalogAddon } from '@/lib/addon-catalog';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import { canAddDeskCharges, deskChargeProblem, DeskItemInput, DeskItemKind } from '@/lib/desk-charges';

interface AddChargeModalProps {
  booking: CRMBooking;
  onClose: () => void;
  /**
   * Checkout food bill: dine-in menu only, for food the guest has already had. The lines
   * are billed as served (the kitchen is not asked to cook them).
   */
  foodBill?: boolean;
}

const TABS: { kind: DeskItemKind; label: string; icon: React.ElementType }[] = [
  { kind: 'food', label: 'Food', icon: UtensilsCrossed },
  { kind: 'transfer', label: 'Transfer', icon: Car },
  { kind: 'rental', label: 'Rental', icon: Bike },
  { kind: 'celebration', label: 'Add-on', icon: Sparkles },
];

const TIERS: { id: 'wagonr' | 'sedan' | 'suv'; label: string }[] = [
  { id: 'wagonr', label: 'WagonR' },
  { id: 'sedan', label: 'Sedan' },
  { id: 'suv', label: 'SUV' },
];

const inputCls = 'w-full px-3 py-2 rounded-lg border border-sand-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#142820]';
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/**
 * Desk flow: a manager adds food, a transfer, a rental or a catalogue add-on (celebrations,
 * room heater…) to a guest's bill.
 * Prices shown here are estimates from the live catalogue; the server prices the item
 * again and posts the charge under the manager's name. It is a charge, not a payment.
 */
export default function AddChargeModal({ booking, onClose, foodBill = false }: AddChargeModalProps) {
  const { menuItems, transferRoutes, rentalVehicles, calculateDynamicTransferRate, calculateDynamicRentalRate, addDeskItem, currentUser } = useCRM();
  const today = todayInIST();
  const firstDay = booking.checkInDate > today ? booking.checkInDate : today;

  const [kind, setKind] = useState<DeskItemKind>('food');
  const [saving, setSaving] = useState(false);
  const [notes, setNotes] = useState('');

  // food
  const [qty, setQty] = useState<Record<string, number>>({});
  const [menuSearch, setMenuSearch] = useState('');
  // transfer
  const activeRoutes = useMemo(() => transferRoutes.filter((r) => r.isActive !== false), [transferRoutes]);
  const [routeId, setRouteId] = useState('');
  const [tier, setTier] = useState<'wagonr' | 'sedan' | 'suv'>('sedan');
  const [mods, setMods] = useState<string[]>([]);
  // transfer + rental
  const [pickup, setPickup] = useState(`${firstDay}T10:00`);
  const [pickupLocation, setPickupLocation] = useState('');
  // rental
  const availableVehicles = useMemo(() => rentalVehicles.filter((v) => v.isAvailable !== false), [rentalVehicles]);
  const [vehicleId, setVehicleId] = useState('');
  const [returnDate, setReturnDate] = useState(addCalendarDays(firstDay, 1));
  // add-on (catalogue: celebrations, room heater…)
  const [celebrationId, setCelebrationId] = useState('');
  const [addonQty, setAddonQty] = useState(1);
  const [catalog, setCatalog] = useState<CatalogAddon[] | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const nightsLeft = Math.max(1, Math.round((Date.parse(`${booking.checkOutDate}T00:00:00Z`) - Date.parse(`${firstDay}T00:00:00Z`)) / 86_400_000));
  useEffect(() => {
    if (kind !== 'celebration' || catalog) return;
    let live = true;
    fetch('/api/addon-catalog', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { items?: CatalogAddon[] }) => live && setCatalog((j.items || []).filter((a) => a.published)))
      .catch(() => live && setCatalogError('Could not load the add-ons. Close this and try again.'));
    return () => {
      live = false;
    };
  }, [kind, catalog]);
  const addon = catalog?.find((a) => a.id === celebrationId);
  const stayNights = Math.max(1, Math.round((Date.parse(`${booking.checkOutDate}T00:00:00Z`) - Date.parse(`${booking.checkInDate}T00:00:00Z`)) / 86_400_000));
  const addonMax = addon ? (addon.unit === 'per_night' ? stayNights : addon.maxQuantity) : 1;
  const pickAddon = (a: CatalogAddon) => {
    setCelebrationId(a.id);
    setAddonQty(a.unit === 'per_night' ? Math.min(nightsLeft, stayNights) : 1);
  };

  const route = activeRoutes.find((r) => r.id === routeId);
  const vehicle = availableVehicles.find((v) => v.id === vehicleId);
  const pickupDate = pickup.slice(0, 10);

  const menuGroups = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    const groups = new Map<string, typeof menuItems>();
    for (const m of menuItems) {
      // A food bill records what was already served, so dishes off the menu today still show.
      if (!m.isAvailable && !foodBill) continue;
      if (q && !m.name.toLowerCase().includes(q)) continue;
      const list = groups.get(m.categoryName) || [];
      list.push(m);
      groups.set(m.categoryName, list);
    }
    return Array.from(groups.entries());
  }, [menuItems, menuSearch, foodBill]);

  const estimate = useMemo(() => {
    if (kind === 'food') return menuItems.reduce((s, m) => s + (qty[m.id] || 0) * m.price, 0);
    if (kind === 'transfer' && route) {
      const base = calculateDynamicTransferRate(route, pickupDate, tier).rate;
      return base + (route.modifiers || []).filter((m) => mods.includes(m.name)).reduce((s, m) => s + m.extraCharge, 0);
    }
    if (kind === 'rental' && vehicle) return calculateDynamicRentalRate(vehicle, pickupDate, returnDate).totalRate;
    if (kind === 'celebration') return addon ? addon.price * Math.min(addonQty, addonMax) : 0;
    return 0;
  }, [kind, menuItems, qty, route, pickupDate, tier, mods, vehicle, returnDate, addon, addonQty, addonMax, calculateDynamicTransferRate, calculateDynamicRentalRate]);

  const problem = !canAddDeskCharges(currentUser?.role)
    ? 'Only a manager or admin can add items to a guest bill.'
    : foodBill && booking.bookingStatus !== 'checked_in'
    ? 'A food bill can be added at checkout only while the guest is checked in.'
    : deskChargeProblem(booking, today);

  const buildInput = (): DeskItemInput | string => {
    const bookingId = booking.id;
    if (kind === 'food') {
      const items = Object.entries(qty).filter(([, q]) => q > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
      if (!items.length) return 'Choose at least one dish.';
      return foodBill ? { kind, bookingId, items, notes: notes.trim(), manualBill: true } : { kind, bookingId, items, notes: notes.trim() };
    }
    if (kind === 'celebration') return addon ? { kind, bookingId, celebrationId: addon.id, quantity: Math.min(addonQty, addonMax), notes: notes.trim() } : 'Choose an add-on.';
    if (!pickup || pickup.length < 16) return 'Enter the pickup date and time.';
    if (kind === 'transfer') {
      if (!routeId) return 'Choose a route.';
      return { kind, bookingId, routeId, vehicleTier: tier, modifiers: mods, pickupDatetime: pickup, pickupLocation: pickupLocation.trim(), destinationNotes: notes.trim() };
    }
    if (!vehicleId) return 'Choose a vehicle.';
    if (returnDate <= pickupDate) return 'Return must be at least a day after pickup.';
    return { kind, bookingId, rentalVehicleId: vehicleId, pickupDatetime: pickup, returnDatetime: `${returnDate}T10:00`, pickupLocation: pickupLocation.trim(), destinationNotes: notes.trim() };
  };
  const built = buildInput();

  const submit = async () => {
    if (typeof built === 'string' || problem || saving) return;
    setSaving(true);
    const charged = await addDeskItem(built);
    setSaving(false);
    if (charged !== null) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-forest-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        className="bg-sand-50 w-full sm:max-w-xl max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-charge-title"
      >
        <div className="sticky top-0 z-10 bg-[#142820] text-white px-5 py-4 flex items-center justify-between">
          <div>
            <h3 id="add-charge-title" className="font-serif font-bold text-base">
              {foodBill ? 'Food bill' : 'Add to bill'} · Room {booking.roomNumber}
            </h3>
            <p className="text-[11px] text-[#A3B899]">
              {booking.guest?.fullName || 'Guest'} · #{booking.bookingReference} · added by {currentUser?.fullName || '—'}
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-white/10" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 text-xs">
          {problem ? (
            <div className="bg-white rounded-2xl border border-sand-200 p-4 text-sm text-forest-800 flex gap-3">
              <ShieldCheck className="w-5 h-5 text-forest-700 shrink-0" />
              <p>{problem}</p>
            </div>
          ) : (
            <>
              {foodBill && (
                <p className="bg-white rounded-xl border border-sand-200 px-3 py-2 text-forest-800">
                  Add the dishes the guest had from the dine-in menu. Prices come from the menu. They go straight on the bill as
                  served; the kitchen is not asked to cook them.
                </p>
              )}
              {!foodBill && (
              <div className="grid grid-cols-4 gap-1.5" role="tablist">
                {TABS.map(({ kind: k, label, icon: Icon }) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={kind === k}
                    onClick={() => setKind(k)}
                    className={`min-h-[44px] rounded-xl font-bold flex flex-col sm:flex-row items-center justify-center gap-1 border ${
                      kind === k ? 'bg-[#142820] text-[#C5A059] border-[#142820]' : 'bg-white text-forest-700 border-sand-300 hover:bg-sand-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              )}

              {kind === 'food' && (
                <div className="space-y-3">
                  <input value={menuSearch} onChange={(e) => setMenuSearch(e.target.value)} placeholder="Search the menu…" className={inputCls} />
                  {menuGroups.length === 0 && <p className="text-forest-600">{foodBill ? 'No dishes match.' : 'No dishes available right now.'}</p>}
                  {menuGroups.map(([category, items]) => (
                    <div key={category} className="space-y-1.5">
                      <p className="text-[10px] uppercase font-bold text-forest-500">{category}</p>
                      {items.map((m) => {
                        const q = qty[m.id] || 0;
                        return (
                          <div key={m.id} className="flex items-center justify-between gap-2 bg-white border border-sand-200 rounded-xl px-3 py-2">
                            <div className="min-w-0">
                              <span className="font-bold text-forest-950 block truncate">
                                {m.name}
                                {!m.isAvailable && <span className="ml-1.5 text-[10px] font-semibold text-amber-700">(off the menu today)</span>}
                              </span>
                              <span className="font-mono text-forest-600">{rupees(m.price)}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                aria-label={`One less ${m.name}`}
                                disabled={q === 0}
                                onClick={() => setQty({ ...qty, [m.id]: Math.max(0, q - 1) })}
                                className="w-8 h-8 rounded-full border border-sand-300 flex items-center justify-center disabled:opacity-40"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-5 text-center font-bold">{q}</span>
                              <button
                                type="button"
                                aria-label={`One more ${m.name}`}
                                disabled={q >= 20}
                                onClick={() => setQty({ ...qty, [m.id]: Math.min(20, q + 1) })}
                                className="w-8 h-8 rounded-full bg-[#142820] text-white flex items-center justify-center disabled:opacity-40"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                  <label className="flex flex-col gap-1 font-semibold text-forest-700">
                    {foodBill ? 'Note (optional)' : 'Kitchen note (optional)'}
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      maxLength={500}
                      placeholder={foodBill ? 'e.g. dinner on 28 Oct, 2 thalis' : 'e.g. less spicy, serve at 8 pm'}
                      className={inputCls}
                    />
                  </label>
                </div>
              )}

              {kind === 'transfer' && (
                <div className="space-y-3">
                  <label className="flex flex-col gap-1 font-semibold text-forest-700">
                    Route
                    <select value={routeId} onChange={(e) => { setRouteId(e.target.value); setMods([]); }} className={inputCls}>
                      <option value="">Choose a route…</option>
                      {activeRoutes.map((r) => (
                        <option key={r.id} value={r.id}>{r.title}</option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {TIERS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTier(t.id)}
                        className={`min-h-[40px] rounded-lg font-bold border ${tier === t.id ? 'bg-[#25479E] text-white border-[#25479E]' : 'bg-white border-sand-300 text-forest-700'}`}
                      >
                        {t.label}
                        {route && <span className="block font-mono font-normal text-[10px]">{rupees(calculateDynamicTransferRate(route, pickupDate, t.id).rate)}</span>}
                      </button>
                    ))}
                  </div>
                  {route && (route.modifiers || []).length > 0 && (
                    <div className="space-y-1">
                      {route.modifiers.map((m) => (
                        <label key={m.id} className="flex items-center gap-2 text-forest-800">
                          <input
                            type="checkbox"
                            checked={mods.includes(m.name)}
                            onChange={(e) => setMods(e.target.checked ? [...mods, m.name] : mods.filter((x) => x !== m.name))}
                          />
                          {m.name} <span className="font-mono text-forest-600">+{rupees(m.extraCharge)}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <PickupFields pickup={pickup} setPickup={setPickup} location={pickupLocation} setLocation={setPickupLocation} />
                  <label className="flex flex-col gap-1 font-semibold text-forest-700">
                    Notes for the driver (optional)
                    <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="e.g. flight number, luggage" className={inputCls} />
                  </label>
                </div>
              )}

              {kind === 'rental' && (
                <div className="space-y-3">
                  <label className="flex flex-col gap-1 font-semibold text-forest-700">
                    Vehicle
                    <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className={inputCls}>
                      <option value="">Choose a vehicle…</option>
                      {availableVehicles.map((v) => (
                        <option key={v.id} value={v.id}>{v.vehicleName} · {rupees(v.ratePerDay)}/day</option>
                      ))}
                    </select>
                  </label>
                  <PickupFields pickup={pickup} setPickup={setPickup} location={pickupLocation} setLocation={setPickupLocation} />
                  <label className="flex flex-col gap-1 font-semibold text-forest-700">
                    Return date
                    <input type="date" value={returnDate} min={addCalendarDays(pickupDate || firstDay, 1)} onChange={(e) => setReturnDate(e.target.value)} className={inputCls} />
                  </label>
                  {vehicle && vehicle.depositRequired > 0 && (
                    <p className="text-[11px] text-amber-800">Security deposit of {rupees(vehicle.depositRequired)} is collected separately; it is not added to the bill.</p>
                  )}
                  <label className="flex flex-col gap-1 font-semibold text-forest-700">
                    Notes (optional)
                    <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className={inputCls} />
                  </label>
                </div>
              )}

              {kind === 'celebration' && (
                <div className="space-y-2">
                  {catalogError && <p className="text-[11px] text-red-700">{catalogError}</p>}
                  {!catalog && !catalogError && <p className="text-[11px] text-forest-600">Loading add-ons…</p>}
                  {catalog && catalog.length === 0 && (
                    <p className="text-[11px] text-forest-600">No add-ons are published. An admin can add them in Dine-in Menu &amp; Add-ons → Add-ons.</p>
                  )}
                  {catalog?.map((a) => (
                    <label
                      key={a.id}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 border cursor-pointer ${
                        celebrationId === a.id ? 'bg-amber-50 border-amber-400' : 'bg-white border-sand-200'
                      }`}
                    >
                      <span className="flex items-center gap-2 font-bold text-forest-950">
                        <input type="radio" name="addon" checked={celebrationId === a.id} onChange={() => pickAddon(a)} />
                        <span>
                          {a.title}
                          <span className="block text-[10px] font-semibold uppercase tracking-wide text-forest-500">{ADDON_KIND_LABEL[a.kind]}</span>
                        </span>
                      </span>
                      <span className="font-mono text-forest-700 whitespace-nowrap">
                        {rupees(a.price)}
                        {a.unit !== 'per_item' ? <span className="text-[10px]"> {ADDON_UNIT_LABEL[a.unit]}</span> : null}
                      </span>
                    </label>
                  ))}
                  {addon && addonMax > 1 && (
                    <div className="flex items-center justify-between rounded-xl bg-white border border-sand-200 px-3 py-2">
                      <span className="font-semibold text-forest-700">{addon.unit === 'per_night' ? 'Nights' : 'Quantity'}</span>
                      <div className="flex items-center gap-1">
                        <button type="button" aria-label="Fewer" onClick={() => setAddonQty((q) => Math.max(1, q - 1))} className="h-9 w-9 rounded-lg border border-sand-300 flex items-center justify-center">
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center font-bold" aria-live="polite">{Math.min(addonQty, addonMax)}</span>
                        <button type="button" aria-label="More" onClick={() => setAddonQty((q) => Math.min(addonMax, q + 1))} className="h-9 w-9 rounded-lg border border-sand-300 flex items-center justify-center">
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                  {addon && <p className="text-[11px] text-forest-600">Bill line: {addonLineTitle(addon, Math.min(addonQty, addonMax))}</p>}
                  <label className="flex flex-col gap-1 font-semibold text-forest-700">
                    Details (optional)
                    <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder={addon?.unit === 'per_night' ? 'e.g. which nights' : 'e.g. anniversary, name on the cake'} className={inputCls} />
                  </label>
                </div>
              )}

              <div className="sticky bottom-0 -mx-4 sm:-mx-5 -mb-4 sm:-mb-5 px-4 sm:px-5 py-3 bg-sand-50 border-t border-sand-200 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-forest-500 block">{foodBill ? 'Food bill' : 'Estimate'}</span>
                    <span className="font-mono font-bold text-base text-forest-950">{rupees(estimate)}</span>
                  </div>
                  <button
                    type="button"
                    disabled={typeof built === 'string' || saving}
                    onClick={() => void submit()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#C85A32] hover:bg-[#B34D28] text-white font-bold disabled:opacity-50"
                  >
                    {saving ? 'Adding…' : foodBill ? 'Add food bill' : 'Add to bill'}
                  </button>
                </div>
                <p className="text-[11px] text-forest-600">
                  {typeof built === 'string' ? built : 'The server prices this from the live catalogue and posts it to the bill under your name.'} This is a
                  charge, not a payment: record what the guest pays from Bill &amp; payments.
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PickupFields(props: { pickup: string; setPickup: (v: string) => void; location: string; setLocation: (v: string) => void }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <label className="flex flex-col gap-1 font-semibold text-forest-700">
        Pickup date &amp; time
        <input type="datetime-local" value={props.pickup} onChange={(e) => props.setPickup(e.target.value)} className={inputCls} />
      </label>
      <label className="flex flex-col gap-1 font-semibold text-forest-700">
        Pickup point (optional)
        <input value={props.location} onChange={(e) => props.setLocation(e.target.value)} maxLength={200} placeholder="Homestay Main Gate" className={inputCls} />
      </label>
    </div>
  );
}
