import { describe, expect, it } from 'vitest';
import {
  backdatedStampProblem,
  backdatedStatus,
  changesPast,
  checkedOutUntil,
  isBackdatedStamp,
  isBackdatedStay,
  isFutureStamp,
  istLocalToIso,
  isoToIstLocal,
} from '@/lib/backdated-rules';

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

describe('back-dated check-in / check-out times', () => {
  const stay = { checkInDate: '2026-10-20', checkOutDate: '2026-10-23' };
  const now = new Date('2026-10-31T12:00:00+05:30');
  const ist = (s: string) => new Date(`${s}+05:30`).toISOString();

  it('a time within ten minutes of now is not back-dated; a later one is in the future', () => {
    expect(isBackdatedStamp(new Date(now.getTime() - 5 * 60_000).toISOString(), now)).toBe(false);
    expect(isBackdatedStamp(new Date(now.getTime() - 11 * 60_000).toISOString(), now)).toBe(true);
    expect(isFutureStamp(new Date(now.getTime() + 5 * 60_000).toISOString(), now)).toBe(false);
    expect(isFutureStamp(new Date(now.getTime() + 11 * 60_000).toISOString(), now)).toBe(true);
    expect(isBackdatedStamp(undefined, now)).toBe(false);
  });

  it('check-in must fall on or after the arrival day and before the departure day (India time)', () => {
    expect(backdatedStampProblem('check_in', ist('2026-10-20T00:30:00'), stay, now)).toBeNull();
    expect(backdatedStampProblem('check_in', ist('2026-10-22T23:59:00'), stay, now)).toBeNull();
    // 23:30 IST on the 19th is 18:00 UTC on the 19th: still the day before arrival
    expect(backdatedStampProblem('check_in', ist('2026-10-19T23:30:00'), stay, now)).toMatch(/starts on 2026-10-20/);
    expect(backdatedStampProblem('check_in', ist('2026-10-23T09:00:00'), stay, now)).toMatch(/before the departure day/);
    expect(backdatedStampProblem('check_in', 'not a date', stay, now)).toMatch(/valid/);
    expect(backdatedStampProblem('check_in', ist('2026-10-31T15:00:00'), stay, now)).toMatch(/future/);
  });

  it('check-out must be after the check-in time and not before the arrival day; a late departure is allowed', () => {
    const inHouse = { ...stay, checkedInAt: ist('2026-10-20T14:00:00') };
    expect(backdatedStampProblem('check_out', ist('2026-10-23T10:00:00'), inHouse, now)).toBeNull();
    expect(backdatedStampProblem('check_out', ist('2026-10-25T10:00:00'), inHouse, now)).toBeNull();
    expect(backdatedStampProblem('check_out', ist('2026-10-20T13:00:00'), inHouse, now)).toMatch(/must be after/);
    expect(backdatedStampProblem('check_out', ist('2026-10-19T10:00:00'), stay, now)).toMatch(/arrival day/);
  });

  it('India-time date-time inputs round-trip', () => {
    expect(istLocalToIso('2026-10-28T14:05')).toBe('2026-10-28T08:35:00.000Z');
    expect(isoToIstLocal('2026-10-28T08:35:00.000Z')).toBe('2026-10-28T14:05');
    expect(istLocalToIso('28/10/2026')).toBeNull();
  });
});
