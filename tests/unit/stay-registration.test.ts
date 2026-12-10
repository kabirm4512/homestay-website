import { describe, expect, it } from 'vitest';
import { EMPTY_REGISTRATION, maskNumber, maskRegistration, missingFields, slotPlan } from '@/lib/stay/registration';
import { mergeRegistration } from '@/lib/server/stay/registrations';

const none = { front: false, back: false, visa: false };
const all = { front: true, back: true, visa: true };

describe('online check-in rules', () => {
  it('plans adult slots first (1 = lead), then optional children', () => {
    expect(slotPlan(2, 1)).toEqual([
      { slot: 1, isChild: false, index: 1 },
      { slot: 2, isChild: false, index: 2 },
      { slot: 3, isChild: true, index: 1 },
    ]);
    expect(slotPlan(0, 0)).toHaveLength(1);
  });

  it('masks ID numbers to the last four characters', () => {
    expect(maskNumber('Z1234567')).toBe('••••4567');
    expect(maskNumber('123')).toBe('••••');
    expect(maskNumber('')).toBe('');
    const m = maskRegistration({ ...EMPTY_REGISTRATION, docNumber: 'P9876543', visaNumber: 'V12345' });
    expect(m.docNumber.endsWith('6543')).toBe(true);
    expect(m.docNumber).not.toContain('987');
    expect(m.visaNumber).toBe('••2345');
  });

  it('an Indian adult needs a document (front and back unless passport) and contact details', () => {
    const d = { ...EMPTY_REGISTRATION, fullName: 'A', docType: 'aadhaar' as const, phone: '9830012345', address: 'x', city: 'y' };
    expect(missingFields(d, { ...none, front: true }, false)).toEqual(['back']);
    expect(missingFields({ ...d, docType: 'passport' }, { ...none, front: true }, false)).toEqual([]);
    expect(missingFields({ ...d, phone: '123' }, all, false)).toEqual(['phone']);
  });

  it('a foreign national needs passport, visa page and the Form C details; a child only a name', () => {
    const d = { ...EMPTY_REGISTRATION, foreign: true, country: 'Germany', docType: 'passport' as const, fullName: 'B', phone: '+49 1512 3456789', address: 'x', city: 'y' };
    expect(missingFields(d, { ...none, front: true }, false)).toEqual(['visa', 'docNumber', 'visaNumber', 'visaType', 'visaExpiry', 'arrivalDate', 'arrivedFrom', 'nextDestination']);
    expect(missingFields({ ...EMPTY_REGISTRATION, fullName: 'Kid' }, none, true)).toEqual([]);
  });

  it('merging keeps stored numbers when the masked value comes back, and forces a passport for foreigners', () => {
    const stored = { ...EMPTY_REGISTRATION, foreign: true, country: 'France', docType: 'passport' as const, docNumber: 'AB123456' };
    expect(mergeRegistration(stored, { docNumber: '••••3456' }).docNumber).toBe('AB123456');
    expect(mergeRegistration(stored, { docNumber: 'cd 99 88' }).docNumber).toBe('CD9988');
    expect(mergeRegistration(stored, { docType: 'aadhaar' }).docType).toBe('passport');
    const indian = mergeRegistration(stored, { foreign: false });
    expect(indian.country).toBe('India');
    expect(indian.docNumber).toBe('');
    expect(mergeRegistration(EMPTY_REGISTRATION, { visaExpiry: 'tomorrow', fullName: '  Ann  ', unknown: 1 } as never)).toMatchObject({ visaExpiry: '', fullName: 'Ann' });
  });
});
