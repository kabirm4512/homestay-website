import type { TransferRoute } from '@/types/crm';
import type { RideDateRule } from './settings';
import { addCalendarDays, isCalendarDate } from '../tariff-calculator';

/**
 * Dates and times a guest may pick for an add-on (pure; used by the screen and re-checked by
 * the server on every request). Dates are limited to the stay; each item has a lead time and
 * fixed time slots. An airport / station pickup is on the arrival day, a drop on the
 * departure day.
 */

export const VEHICLE_TIERS = ['wagonr', 'sedan', 'suv'] as const;
export type StayVehicleTier = (typeof VEHICLE_TIERS)[number];

/** The day rule of a route: the owner's choice, else worked out from where it starts and ends. */
export function rideDateRule(route: Pick<TransferRoute, 'id' | 'title' | 'origin' | 'destination'>, explicit?: RideDateRule): RideDateRule {
  if (explicit) return explicit;
  const station = /\b(njp|ixb|bagdogra|airport|railway|station|new jalpaiguri)\b/i;
  if (station.test(route.origin || '')) return 'arrival_day';
  if (station.test(route.destination || '') || station.test(route.title || '')) return 'departure_day';
  return 'during_stay';
}

/** The days an item can be booked for, before lead time: within the stay, never in the past. */
export function windowDays(rule: RideDateRule | 'nights', checkIn: string, checkOut: string, today: string): string[] {
  let days: string[] = [];
  if (rule === 'arrival_day') days = [checkIn];
  else if (rule === 'departure_day') days = [checkOut];
  else {
    const last = rule === 'nights' ? addCalendarDays(checkOut, -1) : checkOut;
    for (let d = checkIn; d <= last && days.length < 60; d = addCalendarDays(d, 1)) days.push(d);
  }
  return days.filter((d) => isCalendarDate(d) && d >= today);
}

/** The moment a slot starts (India time). */
export function slotTime(date: string, hhmm: string): number {
  return new Date(`${date}T${hhmm}:00+05:30`).getTime();
}

export interface DateChoice {
  date: string;
  slots: string[];
}

/** Each day of the window with the slots still bookable after the lead time. Days with none are left out. */
export function bookableDates(input: {
  rule: RideDateRule | 'nights';
  checkIn: string;
  checkOut: string;
  today: string;
  now: number;
  leadHours: number;
  slots: string[];
}): DateChoice[] {
  const earliest = input.now + input.leadHours * 3600 * 1000;
  return windowDays(input.rule, input.checkIn, input.checkOut, input.today)
    .map((date) => ({ date, slots: input.slots.filter((s) => slotTime(date, s) >= earliest) }))
    .filter((d) => d.slots.length > 0);
}

export type SlotProblem = 'DATE_OUTSIDE_STAY' | 'NOT_A_SLOT' | 'TOO_SOON';

/** Why a chosen date and time cannot be booked, or null when it can. */
export function slotProblem(input: {
  rule: RideDateRule | 'nights';
  checkIn: string;
  checkOut: string;
  today: string;
  now: number;
  leadHours: number;
  slots: string[];
  date: string;
  time: string;
}): SlotProblem | null {
  if (!windowDays(input.rule, input.checkIn, input.checkOut, input.today).includes(input.date)) return 'DATE_OUTSIDE_STAY';
  if (!input.slots.includes(input.time)) return 'NOT_A_SLOT';
  if (slotTime(input.date, input.time) < input.now + input.leadHours * 3600 * 1000) return 'TOO_SOON';
  return null;
}
