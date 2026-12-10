import { describe, expect, it } from 'vitest';
import { capabilitiesFor, stayPhase } from '@/lib/stay/phase';
import { hashStayToken, looksLikeStayToken, newStayToken, stayLinkExpiry } from '@/lib/server/stay/links';

const today = '2026-12-10';

describe('stay phase', () => {
  it('follows the booking status and the India date', () => {
    expect(stayPhase({ status: 'confirmed', checkIn: '2026-12-12', checkOut: '2026-12-14', today }).phase).toBe('pre_arrival');
    expect(stayPhase({ status: 'hold', checkIn: '2026-12-12', checkOut: '2026-12-14', today }).phase).toBe('pre_arrival');
    expect(stayPhase({ status: 'confirmed', checkIn: today, checkOut: '2026-12-14', today }).phase).toBe('arrival_day');
    // A late arrival the desk has not checked in yet is still expected
    expect(stayPhase({ status: 'confirmed', checkIn: '2026-12-09', checkOut: '2026-12-14', today }).phase).toBe('arrival_day');
    expect(stayPhase({ status: 'checked_in', checkIn: '2026-12-01', checkOut: '2026-12-05', today }).phase).toBe('in_house');
    expect(stayPhase({ status: 'checked_out', checkIn: '2026-12-01', checkOut: '2026-12-05', today }).phase).toBe('departed');
    expect(stayPhase({ status: 'cancelled', checkIn: '2026-12-12', checkOut: '2026-12-14', today })).toEqual({ phase: 'cancelled', closedReason: 'cancelled' });
    // Dates over without a check-in
    expect(stayPhase({ status: 'confirmed', checkIn: '2026-12-01', checkOut: '2026-12-05', today })).toEqual({ phase: 'cancelled', closedReason: 'lapsed' });
  });

  it('gives each phase what the table allows', () => {
    const pre = capabilitiesFor({ phase: 'pre_arrival' }, 'confirmed');
    expect(pre).toMatchObject({ wifi: false, foodOrdering: false, menuBrowse: true, celebrations: true, pickupRides: true, allRides: false, serviceRequests: false, onlineCheckIn: true });
    expect(pre.tabs).toEqual({ home: true, explore: true, dine: true, requests: false, me: true });
    expect(capabilitiesFor({ phase: 'arrival_day' }, 'confirmed').wifi).toBe(true);
    const inHouse = capabilitiesFor({ phase: 'in_house' }, 'checked_in');
    expect(inHouse).toMatchObject({ wifi: true, foodOrdering: true, serviceRequests: true, allRides: true, feedback: true, readOnly: false });
    const departed = capabilitiesFor({ phase: 'departed' }, 'checked_out');
    expect(departed).toMatchObject({ readOnly: true, bills: true, orderHistory: true, feedback: true, googleReview: true, bookNextStay: true, wifi: false, foodOrdering: false });
    expect(departed.tabs).toEqual({ home: true, explore: false, dine: false, requests: false, me: true });
    const cancelled = capabilitiesFor({ phase: 'cancelled', closedReason: 'cancelled' }, 'cancelled');
    expect(Object.values(cancelled.tabs).every((v) => v === false)).toBe(true);
  });

  it('a hold gets no add-ons before arrival (guest-services needs a confirmed booking)', () => {
    const hold = capabilitiesFor({ phase: 'pre_arrival' }, 'hold');
    expect(hold.celebrations).toBe(false);
    expect(hold.pickupRides).toBe(false);
    expect(hold.onlineCheckIn).toBe(true);
  });
});

describe('stay link tokens', () => {
  it('are 32 random bytes in base64url, stored as a SHA-256 hash', () => {
    const a = newStayToken();
    const b = newStayToken();
    expect(a).not.toBe(b);
    expect(Buffer.from(a, 'base64url')).toHaveLength(32);
    expect(looksLikeStayToken(a)).toBe(true);
    expect(looksLikeStayToken('abc')).toBe(false);
    expect(hashStayToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashStayToken(a)).toBe(hashStayToken(a));
  });

  it('expire at the end of the 14th day after check-out (India time)', () => {
    expect(stayLinkExpiry('2026-12-14').toISOString()).toBe('2026-12-28T18:29:59.000Z');
  });
});
