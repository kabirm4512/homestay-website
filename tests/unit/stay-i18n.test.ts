import { describe, expect, it } from 'vitest';
import en from '@/lib/stay/i18n/en.json';
import bn from '@/lib/stay/i18n/bn.json';
import hi from '@/lib/stay/i18n/hi.json';
import { translate } from '@/lib/stay/i18n/t';

const placeholders = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join(',');

describe('guest app dictionaries', () => {
  it('en, bn and hi have identical keys', () => {
    const keys = Object.keys(en).sort();
    expect(Object.keys(bn).sort()).toEqual(keys);
    expect(Object.keys(hi).sort()).toEqual(keys);
  });

  it('every translation is filled in and keeps the same {placeholders}', () => {
    for (const [key, value] of Object.entries(en)) {
      for (const [name, dict] of [['bn', bn], ['hi', hi]] as const) {
        const other = (dict as Record<string, string>)[key];
        expect(other.trim().length, `${name}:${key}`).toBeGreaterThan(0);
        expect(placeholders(other), `${name}:${key}`).toBe(placeholders(value));
      }
    }
  });

  it('fills placeholders and falls back to the key', () => {
    expect(translate({ a: 'Hi, {name}' }, 'a', { name: 'Riya' })).toBe('Hi, Riya');
    expect(translate({}, 'missing.key')).toBe('missing.key');
  });
});
