import type { KitchenSettings, Weekday } from './settings';
import { WEEKDAYS } from './settings';

/**
 * Kitchen hours and serving times (India time). Pure: the Dine screen shows them and the
 * server refuses an order for a dish outside its serving time. While the owner has not set
 * the hours (kitchen.enabled false) ordering is not limited by time.
 */

export function weekdayOf(date: string): Weekday {
  const d = new Date(`${date}T12:00:00+05:30`).getUTCDay(); // 0 = Sunday
  return WEEKDAYS[(d + 6) % 7];
}

/** India date and "HH:MM" for a moment. */
export function istClock(now: number): { date: string; time: string } {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(now))
    .reduce<Record<string, string>>((acc, x) => ((acc[x.type] = x.value), acc), {});
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Is "HH:MM" within [from, to)? A window that ends before it starts runs past midnight. */
export function withinWindow(time: string, from: string, to: string): boolean {
  if (from === to) return true;
  return from < to ? time >= from && time < to : time >= from || time < to;
}

export function kitchenOpenAt(k: KitchenSettings, now: number): boolean {
  if (!k.enabled) return true;
  const { date, time } = istClock(now);
  const day = k.days[weekdayOf(date)];
  if (day.closed) return false;
  return withinWindow(time, day.open, day.close);
}

export type ItemAvailability = { available: true } | { available: false; reason: 'kitchen_closed' | 'not_served_now'; window?: { from: string; to: string } };

/** Whether a dish of this category can be ordered now. */
export function dishAvailability(k: KitchenSettings, categoryId: string, now: number): ItemAvailability {
  if (!k.enabled) return { available: true };
  const window = k.categories[categoryId];
  if (window && !withinWindow(istClock(now).time, window.from, window.to)) return { available: false, reason: 'not_served_now', window };
  if (!kitchenOpenAt(k, now)) return { available: false, reason: 'kitchen_closed', ...(window ? { window } : {}) };
  return { available: true };
}
