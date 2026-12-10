import { describe, expect, it } from 'vitest';
import { bookableDates, rideDateRule, slotProblem, windowDays } from '@/lib/stay/offers';

const route = (origin: string, destination: string, title = '') => ({ id: 'r', title, origin, destination });

describe('ride day rules', () => {
  it('pickups are on the arrival day, drops on the departure day, others during the stay', () => {
    expect(rideDateRule(route('NJP Railway Station / Bagdogra Airport (IXB)', 'Savera Homestay'))).toBe('arrival_day');
    expect(rideDateRule(route('Savera Homestay, Darjeeling', 'NJP Railway Station or Bagdogra Airport'))).toBe('departure_day');
    expect(rideDateRule(route('Savera Homestay', 'Tiger Hill, Batasia Loop'))).toBe('during_stay');
    expect(rideDateRule(route('Savera Homestay', 'Tiger Hill'), 'departure_day')).toBe('departure_day'); // the owner's choice wins
  });
});

describe('dates and slots', () => {
  const stay = { checkIn: '2026-12-10', checkOut: '2026-12-13' };
  it('limits dates to the stay and never the past', () => {
    expect(windowDays('nights', stay.checkIn, stay.checkOut, '2026-12-09')).toEqual(['2026-12-10', '2026-12-11', '2026-12-12']);
    expect(windowDays('during_stay', stay.checkIn, stay.checkOut, '2026-12-11')).toEqual(['2026-12-11', '2026-12-12', '2026-12-13']);
    expect(windowDays('arrival_day', stay.checkIn, stay.checkOut, '2026-12-11')).toEqual([]);
    expect(windowDays('departure_day', stay.checkIn, stay.checkOut, '2026-12-11')).toEqual(['2026-12-13']);
  });

  it('drops slots inside the lead time', () => {
    const now = new Date('2026-12-10T15:00:00+05:30').getTime();
    const dates = bookableDates({ rule: 'nights', ...stay, today: '2026-12-10', now, leadHours: 3, slots: ['17:00', '19:00', '21:00'] });
    expect(dates[0]).toEqual({ date: '2026-12-10', slots: ['19:00', '21:00'] });
    expect(dates).toHaveLength(3);
    expect(slotProblem({ rule: 'nights', ...stay, today: '2026-12-10', now, leadHours: 3, slots: ['17:00', '19:00'], date: '2026-12-10', time: '17:00' })).toBe('TOO_SOON');
    expect(slotProblem({ rule: 'nights', ...stay, today: '2026-12-10', now, leadHours: 3, slots: ['17:00', '19:00'], date: '2026-12-13', time: '19:00' })).toBe('DATE_OUTSIDE_STAY');
    expect(slotProblem({ rule: 'nights', ...stay, today: '2026-12-10', now, leadHours: 3, slots: ['17:00', '19:00'], date: '2026-12-11', time: '18:00' })).toBe('NOT_A_SLOT');
    expect(slotProblem({ rule: 'nights', ...stay, today: '2026-12-10', now, leadHours: 3, slots: ['17:00', '19:00'], date: '2026-12-11', time: '17:00' })).toBeNull();
  });
});
