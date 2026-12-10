import type { TransferRoute } from '@/types/crm';
import { listRecords } from '../repos/records';
import { getGstConfig, getTariffData } from '../repos/settings';
import { getOffersSettings } from './settings-repo';
import type { StayContext } from './context';
import { CELEBRATION_OPTIONS } from '@/lib/celebrations';
import { transferRate } from '@/lib/transport-pricing';
import { rateForChargeCategory } from '@/lib/gst';
import { celebrationPresentation, OffersSettings, RideDateRule } from '@/lib/stay/settings';
import { bookableDates, DateChoice, rideDateRule, VEHICLE_TIERS, StayVehicleTier, windowDays } from '@/lib/stay/offers';

/**
 * The add-ons the guest app offers: celebrations (catalogue prices from the existing
 * celebration list) and cabs by vehicle class (the existing transfer routes and tier prices).
 * The owner sets how each looks (photos, text, time slots, lead time, published, order); the
 * server always prices a request again when it is placed.
 */

export interface CelebrationOffer {
  id: string;
  celebrationId: string;
  title: string;
  price: number;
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
  const [settings, routes, tariff, gstConfig] = await Promise.all([getOffersSettings(), listRecords<TransferRoute>('transferRoutes'), getTariffData(), getGstConfig()]);
  const b = ctx.booking;
  const base = { checkIn: b.checkInDate, checkOut: b.checkOutDate, today: ctx.today, now };

  const celebrations: CelebrationOffer[] = ctx.caps.celebrations
    ? CELEBRATION_OPTIONS.map((c, i) => ({ c, p: celebrationPresentation(settings, c.id, i) }))
        .filter(({ p }) => p.published)
        .sort((a, b2) => a.p.sortOrder - b2.p.sortOrder)
        .map(({ c, p }) => ({
          id: celebrationOfferId(c.id),
          celebrationId: c.id,
          title: c.title,
          price: c.price,
          originalPrice: p.originalPrice && p.originalPrice > c.price ? p.originalPrice : null,
          images: p.images,
          description: p.description,
          terms: p.terms,
          timeSlots: p.timeSlots,
          leadHours: p.leadHours,
          maxQuantity: p.maxQuantity,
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
