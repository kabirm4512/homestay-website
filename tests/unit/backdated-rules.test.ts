import { describe, expect, it } from 'vitest';
import { backdatedStatus, changesPast, checkedOutUntil, isBackdatedStay } from '@/lib/backdated-rules';

const today = '2026-10-18';
const stay = (checkInDate: string, checkOutDate: string, roomId = 'room-101') => ({ checkInDate, checkOutDate, roomId });

describe('back-dated booking rules', () => {
  it('a stay is back-dated when it started before today', () => {
    expect(isBackdatedStay('2026-10-17', today)).toBe(true);
    expect(isBackdatedStay(today, today)).toBe(false);
    expect(isBackdatedStay('2026-10-19', today)).toBe(false);
  });

  it('new bookings: only a check-in before today writes history', () => {
    expect(changesPast(null, stay('2026-09-18', '2026-09-20'), today)).toBe(true);
    expect(changesPast(null, stay('2026-10-17', '2026-10-20'), today)).toBe(true);
    expect(changesPast(null, stay(today, '2026-10-19'), today)).toBe(false);
  });

  it('status-only changes on a past stay (check-in, check-out, cancel) do not count', () => {
    const past = stay('2026-10-10', '2026-10-12');
    expect(changesPast(past, { ...past }, today)).toBe(false);
  });

  it('moving dates from or into the past counts; future-only moves do not', () => {
    expect(changesPast(stay('2026-10-10', '2026-10-12'), stay('2026-10-11', '2026-10-12'), today)).toBe(true);
    expect(changesPast(stay('2026-10-25', '2026-10-27'), stay('2026-10-15', '2026-10-17'), today)).toBe(true);
    expect(changesPast(stay('2026-10-25', '2026-10-27'), stay('2026-10-26', '2026-10-28'), today)).toBe(false);
  });

  it('extending an in-house stay (arrived earlier, due out later) is not a past change', () => {
    expect(changesPast(stay('2026-10-16', '2026-10-19'), stay('2026-10-16', '2026-10-21'), today)).toBe(false);
  });

  it('an overdue guest’s check-out moved, or a past stay moved room, counts', () => {
    expect(changesPast(stay('2026-10-14', '2026-10-16'), stay('2026-10-14', '2026-10-19'), today)).toBe(true);
    expect(changesPast(stay('2026-10-16', '2026-10-19', 'room-101'), stay('2026-10-16', '2026-10-19', 'room-102'), today)).toBe(true);
    expect(changesPast(stay('2026-10-20', '2026-10-22', 'room-101'), stay('2026-10-20', '2026-10-22', 'room-102'), today)).toBe(false);
  });

  it('a checked-out stay frees its room on the day the guest left, if earlier than booked', () => {
    expect(checkedOutUntil({ checkOutDate: '2026-10-12' })).toBe('2026-10-12');
    // Left on the morning of 11 Oct (IST) instead of 12 Oct
    expect(checkedOutUntil({ checkOutDate: '2026-10-12', checkedOutAt: '2026-10-11T04:00:00.000Z' })).toBe('2026-10-11');
    // Left late: the booking's own check-out date still applies
    expect(checkedOutUntil({ checkOutDate: '2026-10-12', checkedOutAt: '2026-10-13T06:00:00.000Z' })).toBe('2026-10-12');
    expect(checkedOutUntil({ checkOutDate: '2026-10-12', checkedOutAt: 'not a date' })).toBe('2026-10-12');
  });

  it('a past stay is entered as checked out when over, checked in when the guest is still here', () => {
    expect(backdatedStatus('2026-10-17', today)).toBe('checked_out');
    expect(backdatedStatus(today, today)).toBe('checked_out');
    expect(backdatedStatus('2026-10-19', today)).toBe('checked_in');
  });
});
