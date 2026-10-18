import type { Room, SiteInfo } from '@/types';
import type { PublicSiteData } from '@/lib/server/public-site';
import { toE164Digits } from '@/lib/contact-format';
import { SITE_URL, absoluteUrl } from '@/lib/site-url';
import { GEO, GOOGLE_MAPS_CID_URL } from './location-facts';
import { roomRateFacts, siteRateRange, inr } from './rate-facts';
import type { FaqItem } from './faq';

/**
 * schema.org JSON-LD for the public pages, built from the same PublicSiteData the pages
 * render, so the structured data and the visible text cannot disagree.
 *
 * Type choice: BedAndBreakfast (schema.org: LodgingBusiness › BedAndBreakfast). schema.org
 * has no "Homestay" type; a small host-run house of 7 rooms whose default plan includes
 * breakfast is closest to a B&B, and Google asks for the most specific LocalBusiness
 * subtype. It is also an Organization (via LocalBusiness), so it serves as the site's
 * Organization entity: WebSite.publisher points at it rather than at a duplicate.
 *
 * No AggregateRating or Review markup: the site has no first-party review data.
 */

export const BUSINESS_ID = `${SITE_URL}/#lodging`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

export function roomPath(room: Pick<Room, 'slug'>): string {
  return `/rooms/${room.slug}`;
}

const roomId = (room: Pick<Room, 'slug'>) => `${absoluteUrl(roomPath(room))}#room`;

/** "35a, Hill Cart Rd, West Point, Cart Road, Darjeeling, West Bengal 734101" → PostalAddress. */
export function postalAddress(address: string) {
  const parts = address.split(',').map((p) => p.trim()).filter(Boolean);
  const last = parts[parts.length - 1] || '';
  const m = /^(.*?)\s*(\d{6})$/.exec(last);
  if (parts.length >= 3 && m) {
    return {
      '@type': 'PostalAddress',
      streetAddress: parts.slice(0, -2).join(', '),
      addressLocality: parts[parts.length - 2],
      addressRegion: m[1],
      postalCode: m[2],
      addressCountry: 'IN',
    };
  }
  return { '@type': 'PostalAddress', streetAddress: address, addressCountry: 'IN' };
}

/** "1:00 PM" → "13:00"; unparseable → undefined (left out). */
export function to24h(time: string | undefined): string | undefined {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*$/i.exec(time || '');
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = m[2] || '00';
  const ap = m[3]?.toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  if (h > 23 || Number(min) > 59) return undefined;
  return `${String(h).padStart(2, '0')}:${min}`;
}

export function e164(phone: string): string | undefined {
  const d = toE164Digits(phone);
  return d ? `+${d}` : undefined;
}

const feature = (name: string) => ({ '@type': 'LocationFeatureSpecification', name, value: true });

function unique<T>(xs: T[]): T[] {
  return Array.from(new Set(xs));
}

export function hotelRoomNode(room: Room) {
  const guests = room.capacity_adults + (room.capacity_children || 0);
  return {
    '@type': 'HotelRoom',
    '@id': roomId(room),
    name: room.name,
    description: room.description,
    url: absoluteUrl(roomPath(room)),
    image: unique(room.images || []).map(absoluteUrl),
    ...(room.bed_type ? { bed: { '@type': 'BedDetails', typeOfBed: room.bed_type } } : {}),
    occupancy: {
      '@type': 'QuantitativeValue',
      maxValue: guests,
      unitCode: 'IE',
      description: `Up to ${room.capacity_adults} adults${room.capacity_children ? ` and ${room.capacity_children} children` : ''}`,
    },
    ...(room.room_size_sqft ? { floorSize: { '@type': 'QuantitativeValue', value: room.room_size_sqft, unitCode: 'FTK' } } : {}),
    amenityFeature: (room.amenities || []).map(feature),
    containedInPlace: { '@id': BUSINESS_ID },
  };
}

export function roomOfferNode(room: Room, data: Pick<PublicSiteData, 'tariffs'>) {
  const f = roomRateFacts(room, data.tariffs);
  if (!f) return null;
  return {
    '@type': 'Offer',
    url: absoluteUrl(roomPath(room)),
    itemOffered: { '@id': roomId(room) },
    offeredBy: { '@id': BUSINESS_ID },
    businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut',
    priceCurrency: 'INR',
    priceSpecification: {
      '@type': 'UnitPriceSpecification',
      priceCurrency: 'INR',
      minPrice: f.from,
      maxPrice: f.to,
      unitCode: 'DAY',
      description: `Per room per night for ${f.baseAdults} adults, ${inr(f.from)} (room only) to ${inr(f.to)} (all meals), by season and meal plan`,
    },
  };
}

export function lodgingBusinessNode(data: PublicSiteData) {
  const site: SiteInfo = data.siteInfo;
  const range = siteRateRange(data.rooms, data.tariffs);
  const rooms = data.rooms.filter((r) => r.slug);
  const offers = rooms.map((r) => roomOfferNode(r, data)).filter(Boolean);
  const images = unique([...data.heroSlides.map((s) => s.image), ...rooms.flatMap((r) => r.images || [])]).filter((src) =>
    src.startsWith('/images/')
  );
  const sameAs = [
    GOOGLE_MAPS_CID_URL,
    // TODO(Rahul): add the Instagram / Facebook page URLs and the GoTravelista listing URL for Savera
  ];
  return {
    '@type': 'BedAndBreakfast',
    '@id': BUSINESS_ID,
    name: site.name,
    description: data.aboutData.story,
    url: `${SITE_URL}/`,
    logo: absoluteUrl('/images/logo/logo-icon.png'),
    image: images.map(absoluteUrl),
    telephone: e164(site.phone),
    email: site.email || undefined,
    address: postalAddress(site.address),
    geo: { '@type': 'GeoCoordinates', latitude: GEO.latitude, longitude: GEO.longitude },
    hasMap: site.map_url || GOOGLE_MAPS_CID_URL,
    checkinTime: to24h(site.check_in_time),
    checkoutTime: to24h(site.check_out_time),
    ...(range ? { priceRange: `${inr(range.from)}–${inr(range.to)} per night` } : {}),
    currenciesAccepted: 'INR',
    numberOfRooms: rooms.reduce((n, r) => n + (r.total_inventory || 0), 0) || undefined,
    amenityFeature: (site.amenitiesList || []).map(feature),
    containsPlace: rooms.map(hotelRoomNode),
    ...(offers.length ? { makesOffer: offers } : {}),
    sameAs,
  };
}

export function websiteNode(site: SiteInfo) {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: `${SITE_URL}/`,
    name: site.name,
    inLanguage: 'en-IN',
    publisher: { '@id': BUSINESS_ID },
  };
}

export function faqPageNode(faqs: FaqItem[], path: string) {
  return {
    '@type': 'FAQPage',
    '@id': `${absoluteUrl(path)}#faq`,
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.detail ? `${f.answer} ${f.detail}` : f.answer },
    })),
  };
}

export function breadcrumbNode(items: { name: string; path: string }[]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: absoluteUrl(it.path),
    })),
  };
}

/** One JSON-LD document with an @graph; undefined values are dropped by JSON.stringify. */
export function graph(...nodes: object[]) {
  return { '@context': 'https://schema.org', '@graph': nodes };
}
