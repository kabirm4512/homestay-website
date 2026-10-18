import { describe, expect, it } from 'vitest';
import { INITIAL_ROOMS, INITIAL_SITE_INFO, INITIAL_HERO_SLIDES, INITIAL_ABOUT_DATA } from '@/lib/mock-data';
import { INITIAL_ROOM_SEASONAL_TARIFFS } from '@/lib/crm-data';
import { DEFAULT_GST_CONFIG } from '@/lib/gst';
import { postalAddress, to24h, e164, lodgingBusinessNode, faqPageNode } from '@/lib/seo/jsonld';
import { roomRateFacts, siteRateRange } from '@/lib/seo/rate-facts';
import { buildFaqs } from '@/lib/seo/faq';
import { displayableReviews, displayableStats, isPlaceholderReview } from '@/lib/site-content';
import type { PublicSiteData } from '@/lib/server/public-site';

const data: PublicSiteData = {
  rooms: INITIAL_ROOMS,
  heroSlides: INITIAL_HERO_SLIDES,
  aboutData: INITIAL_ABOUT_DATA,
  siteInfo: INITIAL_SITE_INFO,
  reviews: [],
  tariffs: INITIAL_ROOM_SEASONAL_TARIFFS,
  gstConfig: DEFAULT_GST_CONFIG,
  live: true,
};

describe('JSON-LD helpers', () => {
  it('splits the site address into PostalAddress parts without changing any text', () => {
    expect(postalAddress('35a, Hill Cart Rd, West Point, Cart Road, Darjeeling, West Bengal 734101')).toEqual({
      '@type': 'PostalAddress',
      streetAddress: '35a, Hill Cart Rd, West Point, Cart Road',
      addressLocality: 'Darjeeling',
      addressRegion: 'West Bengal',
      postalCode: '734101',
      addressCountry: 'IN',
    });
    expect(postalAddress('Somewhere odd').streetAddress).toBe('Somewhere odd');
  });

  it('converts check-in times to 24-hour form', () => {
    expect(to24h('1:00 PM')).toBe('13:00');
    expect(to24h('11:00 AM')).toBe('11:00');
    expect(to24h('12:30 AM')).toBe('00:30');
    expect(to24h('noon-ish')).toBeUndefined();
  });

  it('formats phones as E.164', () => {
    expect(e164('+91 70046 56698')).toBe('+917004656698');
  });

  it('uses the page data for NAP and never emits ratings', () => {
    const node = lodgingBusinessNode(data);
    expect(node.name).toBe(INITIAL_SITE_INFO.name);
    expect(node.telephone).toBe(e164(INITIAL_SITE_INFO.phone));
    expect(node.checkinTime).toBe('13:00');
    expect(JSON.stringify(node)).not.toMatch(/aggregateRating|"review"/i);
    expect(node.containsPlace).toHaveLength(INITIAL_ROOMS.length);
  });
});

describe('rates', () => {
  it('reports the lowest and highest published nightly rate, weekend surcharge included', () => {
    const f = roomRateFacts({ id: 'room-cat-1' }, INITIAL_ROOM_SEASONAL_TARIFFS)!;
    expect(f.from).toBe(3800); // off-season EP
    expect(f.to).toBe(8900); // season AP beats regular AP 7200 × 1.10 = 7920
    expect(siteRateRange(INITIAL_ROOMS, INITIAL_ROOM_SEASONAL_TARIFFS)).toEqual({ from: 3500, to: 12500 });
  });

  it('publishes no rate without saved tariffs', () => {
    expect(roomRateFacts({ id: 'room-cat-1' }, {})).toBeNull();
    expect(buildFaqs({ ...data, tariffs: {} }).some((f) => f.id === 'price')).toBe(false);
  });
});

describe('FAQ', () => {
  it('answers from the data and mirrors it in FAQPage', () => {
    const faqs = buildFaqs(data);
    const ids = faqs.map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining(['where', 'kanchenjunga-view', 'price', 'check-in', 'book', 'cancellation']));
    expect(faqs.find((f) => f.id === 'check-in')!.answer).toContain('1:00 PM');
    expect(faqs.find((f) => f.id === 'book')!.answer).toContain(INITIAL_SITE_INFO.phone);
    expect(faqs.find((f) => f.id === 'kanchenjunga-view')!.answer).toContain('Rooms 101 and 102');
    const node = faqPageNode(faqs, '/');
    expect(node.mainEntity).toHaveLength(faqs.length);
    expect(JSON.stringify(faqs)).not.toMatch(/TODO/);
  });
});

describe('placeholder content', () => {
  it('hides the sample reviews and the sample rating stats', () => {
    const sample = { id: 'rev-2', author_name: 'x', rating: 5, review_date: '', is_featured: true, review_text: 'We spent a week working remotely from the Orchard Cottage. High speed internet…' };
    const real = { ...sample, id: 'g-1', review_text: 'Lovely stay, great view of the mountains.' };
    expect(isPlaceholderReview(sample)).toBe(true);
    expect(displayableReviews([sample, real])).toEqual([real]);
    expect(displayableStats([{ value: '4.9 ★', label: 'Google Rating' }, { value: '6,700 ft', label: 'Darjeeling Altitude' }])).toEqual([
      { value: '6,700 ft', label: 'Darjeeling Altitude' },
    ]);
  });
});

describe('Bengali FAQ (/bn)', () => {
  it('asks the same questions as the English FAQ, from the same data', async () => {
    const { buildFaqsBn, sleepsTextBn } = await import('@/lib/seo/faq-bn');
    const en = buildFaqs(data).map((f) => f.id);
    const bn = buildFaqsBn(data);
    expect(bn.map((f) => f.id)).toEqual(en);
    expect(bn.find((f) => f.id === 'check-in')!.answer).toContain('1:00 PM');
    expect(bn.find((f) => f.id === 'book')!.answer).toContain(INITIAL_SITE_INFO.phone);
    expect(bn.find((f) => f.id === 'where')!.answer).toContain(INITIAL_SITE_INFO.address);
    expect(bn.find((f) => f.id === 'kanchenjunga-view')!.answer).toContain('কাঞ্চনজঙ্ঘার দিকে মুখ করা');
    expect(JSON.stringify(bn)).not.toMatch(/TODO/);
    expect(sleepsTextBn({ capacity_adults: 2, capacity_children: 1 })).toBe('সর্বোচ্চ 2 জন প্রাপ্তবয়স্ক ও 1 জন শিশু');
  });

  it('translates only the policy text it knows; an edited policy shows as written', async () => {
    const { policyBn } = await import('@/lib/seo/faq-bn');
    const cancel = INITIAL_SITE_INFO.policies!.find((p) => /cancel/i.test(p.title))!.desc;
    expect(policyBn(cancel)).toMatch(/বাতিল/);
    expect(policyBn('Free cancellation up to 10 days before arrival.')).toBe('Free cancellation up to 10 days before arrival.');
    expect(policyBn('')).toBeNull();
  });

  it('publishes no Bengali price without saved tariffs', async () => {
    const { buildFaqsBn } = await import('@/lib/seo/faq-bn');
    expect(buildFaqsBn({ ...data, tariffs: {} }).some((f) => f.id === 'price')).toBe(false);
  });
});
