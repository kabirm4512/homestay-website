import type { Room } from '@/types';
import type { RoomSeasonalTariffs } from '@/types/crm';
import { BASE_OCCUPANCY_ADULTS, resolveRoomTariffs } from '@/lib/tariff-calculator';
import { GstConfig, gstPriceNote } from '@/lib/gst';

/**
 * Published nightly rates for the base occupancy (2 adults), read from the saved tariffs
 * (Tariffs & Meal Plans). Lowest = room only (EP) in the cheapest season; highest = all
 * meals (AP) in the dearest season, including the weekend surcharge, which the pricing
 * engine applies on regular-season weekends only.
 */
export interface RoomRateFacts {
  from: number;
  to: number;
  baseAdults: number;
  extraAdultRate: number | null;
  extraChildRate: number | null;
  weekendSurchargePercent: number | null;
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

export function roomRateFacts(room: Pick<Room, 'id'>, tariffs: Record<string, RoomSeasonalTariffs>): RoomRateFacts | null {
  const t = resolveRoomTariffs(room.id, tariffs);
  if (!t) return null;
  const surcharge = positive(t.weekendSurchargePercent) ? t.weekendSurchargePercent : 0;
  const plans = ['EP', 'CP', 'MAP', 'AP'] as const;
  const lows = [t.regular, t.season, t.offSeason].flatMap((r) => plans.map((p) => r[p])).filter(positive);
  const highs = [
    ...[t.season, t.offSeason].flatMap((r) => plans.map((p) => r[p])),
    ...plans.map((p) => Math.round(t.regular[p] * (1 + surcharge / 100))),
  ].filter(positive);
  if (!lows.length || !highs.length) return null;
  return {
    from: Math.min(...lows),
    to: Math.max(...highs),
    baseAdults: positive(t.baseAdults) ? t.baseAdults : BASE_OCCUPANCY_ADULTS,
    extraAdultRate: positive(t.extraAdultRate) ? t.extraAdultRate : null,
    extraChildRate: positive(t.extraChildRate) ? t.extraChildRate : null,
    weekendSurchargePercent: surcharge || null,
  };
}

export function siteRateRange(rooms: Room[], tariffs: Record<string, RoomSeasonalTariffs>): { from: number; to: number } | null {
  const facts = rooms.map((r) => roomRateFacts(r, tariffs)).filter((f): f is RoomRateFacts => f !== null);
  if (!facts.length) return null;
  return { from: Math.min(...facts.map((f) => f.from)), to: Math.max(...facts.map((f) => f.to)) };
}

export function inr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

/** " (+ GST)" / " (incl. GST)" / "" — appended after prices. */
export function gstSuffix(cfg: GstConfig): string {
  const note = gstPriceNote(cfg);
  return note ? ` (${note})` : '';
}
