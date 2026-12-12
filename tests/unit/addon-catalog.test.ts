import { describe, expect, it } from 'vitest';
import { addonLineTitle, bookableNights, DEFAULT_CATALOG, isAddonOrderId, sanitizeCatalog } from '@/lib/addon-catalog';
import { wifiQrPayload } from '@/lib/wifi-qr';
import { serviceGroup } from '@/lib/guest-bills';

describe('add-ons catalogue', () => {
  it('has the room heater at ₹400 per night and keeps the old celebration ids', () => {
    const heater = DEFAULT_CATALOG.find((a) => a.id === 'room-heater');
    expect(heater).toMatchObject({ price: 400, unit: 'per_night', kind: 'room_extra', published: true, guestBookable: true });
    expect(DEFAULT_CATALOG.map((a) => a.id)).toEqual(expect.arrayContaining(['celebration-cake', 'candlelight-dinner', 'flower-bed-decoration']));
  });

  it('cleans what is saved', () => {
    const out = sanitizeCatalog({
      items: [
        { title: '  Bonfire ', kind: 'experience', price: '1500', unit: 'per_item', timeSlots: ['19:00', 'bad', '19:00'], images: ['https://evil.example/x.jpg', '/images/rooms/a.jpg'], originalPrice: 1000 },
        { title: '', price: 10 },
        { title: 'Heater', unit: 'per_night', price: -5, timeSlots: ['18:00'], kind: 'nope', maxQuantity: 99 },
        { title: 'Bonfire', price: 1 },
      ],
    })!;
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ id: 'bonfire', title: 'Bonfire', price: 1500, timeSlots: ['19:00'], images: ['/images/rooms/a.jpg'], originalPrice: null });
    expect(out[1]).toMatchObject({ id: 'heater', price: 0, kind: 'other', timeSlots: [], maxQuantity: 20 });
    expect(out[2].id).not.toBe('bonfire');
    expect(sanitizeCatalog(null)).toBeNull();
    expect(sanitizeCatalog({ items: [] })).toEqual([]);
  });

  it('writes clear bill lines', () => {
    expect(addonLineTitle({ title: 'Room heater', unit: 'per_night' }, 3)).toBe('Room heater × 3 nights');
    expect(addonLineTitle({ title: 'Room heater', unit: 'per_night' }, 1)).toBe('Room heater × 1 night');
    expect(addonLineTitle({ title: 'Cake', unit: 'per_item' }, 1)).toBe('Cake');
    expect(addonLineTitle({ title: 'Cake', unit: 'per_item' }, 2)).toBe('Cake × 2');
  });

  it('lists the nights still left in a stay', () => {
    expect(bookableNights('2026-12-12', '2026-12-15', '2026-12-10')).toEqual(['2026-12-12', '2026-12-13', '2026-12-14']);
    expect(bookableNights('2026-12-12', '2026-12-15', '2026-12-13')).toEqual(['2026-12-13', '2026-12-14']);
    expect(bookableNights('2026-12-12', '2026-12-15', '2026-12-15')).toEqual([]);
  });

  it('bills add-on orders under celebrations & add-ons', () => {
    expect(isAddonOrderId('ord-add-1')).toBe(true);
    expect(isAddonOrderId('ord-cel-1')).toBe(true);
    expect(isAddonOrderId('ord-123')).toBe(false);
    const line = { id: 'c1', category: 'miscellaneous', title: 'Add-on: Room heater × 2 nights', amount: 800, sourceReferenceId: 'ord-add-x' };
    expect(serviceGroup(line as never)).toBe('special');
  });
});

describe('Wi-Fi QR', () => {
  it('encodes the network the standard way, escaping special characters', () => {
    expect(wifiQrPayload('Guest Net_2', 'pass@word1')).toBe('WIFI:S:Guest Net_2;T:WPA;P:pass@word1;H:false;;');
    expect(wifiQrPayload('a;b', 'p:w"')).toBe(String.raw`WIFI:S:a\;b;T:WPA;P:p\:w\";H:false;;`);
    expect(wifiQrPayload('Open', '')).toBe('WIFI:S:Open;T:nopass;H:false;;');
  });
});
