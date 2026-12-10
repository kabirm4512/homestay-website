import { describe, expect, it } from 'vitest';
import { dishAvailability, istClock, kitchenOpenAt, weekdayOf, withinWindow } from '@/lib/stay/kitchen';
import { DEFAULT_KITCHEN, sanitizeGuestApp } from '@/lib/stay/settings';

const at = (iso: string) => new Date(iso).getTime();

describe('kitchen hours (India time)', () => {
  it('reads weekdays and clock times in India time', () => {
    expect(weekdayOf('2026-12-07')).toBe('mon');
    expect(weekdayOf('2026-12-13')).toBe('sun');
    expect(istClock(at('2026-12-10T02:00:00Z'))).toEqual({ date: '2026-12-10', time: '07:30' });
    expect(withinWindow('23:30', '22:00', '01:00')).toBe(true); // past midnight
    expect(withinWindow('12:00', '22:00', '01:00')).toBe(false);
  });

  it('does not limit ordering until the owner sets the hours', () => {
    expect(dishAvailability(DEFAULT_KITCHEN, 'bf-veg', at('2026-12-10T20:00:00Z'))).toEqual({ available: true });
  });

  it('closes dishes outside their serving time and when the kitchen is closed', () => {
    const k = sanitizeGuestApp({
      kitchen: { enabled: true, days: { thu: { closed: false, open: '07:00', close: '22:00' }, sun: { closed: true, open: '07:00', close: '22:00' } }, categories: { 'bf-veg': { from: '07:30', to: '10:30' } } },
    }).kitchen;
    // Thursday 10 Dec 2026, 09:00 IST
    expect(dishAvailability(k, 'bf-veg', at('2026-12-10T03:30:00Z')).available).toBe(true);
    // 11:00 IST: breakfast is over
    expect(dishAvailability(k, 'bf-veg', at('2026-12-10T05:30:00Z'))).toEqual({ available: false, reason: 'not_served_now', window: { from: '07:30', to: '10:30' } });
    expect(dishAvailability(k, 'main-veg', at('2026-12-10T05:30:00Z')).available).toBe(true);
    // 23:00 IST: kitchen closed
    expect(kitchenOpenAt(k, at('2026-12-10T17:30:00Z'))).toBe(false);
    // Sunday: closed all day
    expect(kitchenOpenAt(k, at('2026-12-13T06:30:00Z'))).toBe(false);
  });
});
