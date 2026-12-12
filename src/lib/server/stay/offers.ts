import type { TransferRoute } from '@/types/crm';
import { listRecords } from '../repos/records';
import { getGstConfig, getTariffData } from '../repos/settings';
import { getOffersSettings } from './settings-repo';
import type { StayContext } from './context';
import { getCatalog } from '../catalog';
import { AddonKind, AddonUnit, bookableNights } from '@/lib/addon-catalog';
import { transferRate } from '@/lib/transport-pricing';
import { nightsBetween } from '@/lib/tariff-calculator';
import { rateForChargeCategory } from '@/lib/gst';
import { OffersSettings, RideDateRule } from '@/lib/stay/settings';
import { bookableDates, DateChoice, rideDateRule, VEHICLE_TIERS, StayVehicleTier, windowDays } from '@/lib/stay/offers';

/**
 * The add-ons the guest app offers: the published, guest-bookable items of the add-ons
 * catalogue (celebrations, room extras…) and cabs by vehicle class (the existing transfer routes and tier prices).
 * The owner sets how each looks (photos, text, time slots, lead time, published, order); the
 * server always prices a request again when it is placed.
 */

/** A catalogue add-on the guest can book: a celebration, a room extra (e.g. a heater per night)… */
export interface CelebrationOffer {
  id: string;
  celebrationId: string;
  kind: AddonKind;
  unit: AddonUnit;
  title: string;
  price: number;
  /** Per-night add-ons: the nights still left in the stay that can be chosen. */
  nights: string[];
  originalPrice: number | null;
  images: string[];
  description: string;
  terms: string;
  timeSlots: string[];
  leadHours: number;
  maxQuantity: number;
}

export interface RideRouteOption {
  id: string;
  title: string;
  origin: string;
  destination: string;
  rule: RideDateRule;
  /** Price on each bookable date (season-aware), from the existing transfer tariffs. */
  prices: Record<string, number>;
  dates: DateChoice[];
}

export interface RideOffer {
  id: string;
  tier: StayVehicleTier;
  label: string;
  images: string[];
  description: string;
  terms: string;
  timeSlots: string[];
  leadHours: number;
  routes: RideRouteOption[];
  fromPrice: number | null;
  /** Dates for a "sightseeing / other destination" quote (in-house only). */
  quoteDates: DateChoice[];
}

export interface OfferCatalog {
  celebrations: CelebrationOffer[];
  rides: RideOffer[];
  gst: { celebration: number; ride: number };
  settings: OffersSettings;
}

export function celebrationOfferId(id: string) {
  return `cel_${id}`;
}
export function rideOfferId(tier: StayVehicleTier) {
  return `ride_${tier}`;
}

/** Everything the guest may book now. Celebrations and rides the phase does not allow are left out. */
export async function loadOfferCatalog(ctx: StayContext, now = Date.now()): Promise<OfferCatalog> {
  const [settings, routes, tariff, gstConfig, addons] = await Promise.all([getOffersSettings(), listRecords<TransferRoute>('transferRoutes'), getTariffData(), getGstConfig(), getCatalog()]);
  const b = ctx.booking;
  const base = { checkIn: b.checkInDate, checkOut: b.checkOutDate, today: ctx.today, now };

  const celebrations: CelebrationOffer[] = ctx.caps.celebrations
    ? addons
        .filter((a) => a.published && a.guestBookable && a.price > 0)
        .map((a) => ({
          id: celebrationOfferId(a.id),
          celebrationId: a.id,
          kind: a.kind,
          unit: a.unit,
          title: a.title,
          price: a.price,
          // A night can be chosen until 10 pm IST that night, less the notice the add-on needs.
          nights:
            a.unit === 'per_night'
              ? bookableNights(b.checkInDate, b.checkOutDate, ctx.today).filter((n) => Date.parse(`${n}T22:00:00+05:30`) - now >= a.leadHours * 3_600_000)
              : [],
          originalPrice: a.originalPrice,
          images: a.images,
          description: a.description,
          terms: a.terms,
          timeSlots: a.timeSlots,
          leadHours: a.leadHours,
          maxQuantity: a.unit === 'per_night' ? Math.max(1, nightsBetween(b.checkInDate, b.checkOutDate) || b.totalNights || 1) : a.maxQuantity,
        }))
    : [];

  const rides: RideOffer[] = [];
  if (ctx.caps.pickupRides || ctx.caps.allRides) {
    const active = routes.filter((r) => r.isActive !== false);
    for (const tier of VEHICLE_TIERS) {
      const p = settings.rides[tier];
      if (!p.published) continue;
      const options: RideRouteOption[] = [];
      for (const r of active) {
        const rule = rideDateRule(r, settings.routes[r.id]?.dateRule);
        // Before check-in only pickups on the arrival day can be requested
        if (!ctx.caps.allRides && rule !== 'arrival_day') continue;
        const dates = bookableDates({ ...base, rule, leadHours: p.leadHours, slots: p.timeSlots });
        const priceDays = dates.length ? dates.map((d) => d.date) : windowDays(rule, b.checkInDate, b.checkOutDate, ctx.today).slice(0, 1);
        const prices: Record<string, number> = {};
        for (const day of priceDays.length ? priceDays : [ctx.today]) {
          prices[day] = transferRate(r, day, tier, tariff.seasonalDateRanges).rate;
        }
        options.push({ id: r.id, title: r.title, origin: r.origin, destination: r.destination, rule, prices, dates });
      }
      const quoteDates = ctx.caps.allRides ? bookableDates({ ...base, rule: 'during_stay', leadHours: p.leadHours, slots: p.timeSlots }) : [];
      if (options.length === 0 && quoteDates.length === 0) continue;
      const all = options.flatMap((o) => Object.values(o.prices)).filter((n) => n > 0);
      rides.push({
        id: rideOfferId(tier),
        tier,
        label: p.label,
        images: p.images,
        description: p.description,
        terms: p.terms,
        timeSlots: p.timeSlots,
        leadHours: p.leadHours,
        routes: options,
        fromPrice: all.length ? Math.min(...all) : null,
        quoteDates,
      });
    }
    rides.sort((a, b2) => settings.rides[a.tier].sortOrder - settings.rides[b2.tier].sortOrder);
  }

  return {
    celebrations,
    rides,
    gst: { celebration: rateForChargeCategory('miscellaneous', gstConfig), ride: rateForChargeCategory('transport_transfer', gstConfig) },
    settings,
  };
}
