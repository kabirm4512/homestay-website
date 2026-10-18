import type { Room, SiteInfo } from '@/types';
import type { PublicSiteData } from '@/lib/server/public-site';
import { PHYSICAL_TO_CATEGORY_MAP } from '@/lib/tariff-calculator';
import { DISTANCES, ALTITUDE_FT, ROOM_VIEWS, knownDistances, distanceText } from './location-facts';
import { roomRateFacts, siteRateRange, inr, gstSuffix } from './rate-facts';

/**
 * The questions travellers ask before booking, answered from the site's own data.
 * The same list renders the FAQ section and the FAQPage JSON-LD, so the two never differ.
 * Each answer leads with a direct one-to-two sentence reply; `detail` adds the specifics.
 *
 * Questions whose facts are still missing are not published (see PENDING_QUESTIONS).
 */
export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  detail?: string;
}

/**
 * Questions held back until the owner supplies the facts. Nothing here is rendered.
 * TODO(Rahul): parking — is there on-site parking, how many cars, any charge?
 * TODO(Rahul): best season for Kanchenjunga views from the rooms (months), as you would tell a guest.
 * TODO(Rahul): senior-friendliness — stairs to the rooms, lift or not, ground-floor rooms?
 * TODO(Rahul): Tiger Hill and Batasia Loop — road distance and drive time (fill DISTANCES in location-facts.ts).
 * TODO(Rahul): which way the Premium suites (201–203) face — do they see Kanchenjunga?
 * TODO(Rahul): food — vegetarian / non-vegetarian / Bengali dishes on request?
 */
export const PENDING_QUESTIONS = [
  'Is there parking at Savera Homestay?',
  'When is the best time to see Kanchenjunga from Darjeeling?',
  'Is Savera Homestay suitable for senior citizens?',
  'How far is Savera Homestay from Tiger Hill and Batasia Loop?',
] as const;

export function roomForNumber(rooms: Room[], roomNumber: string): Room | undefined {
  const cat = PHYSICAL_TO_CATEGORY_MAP[`room-${roomNumber}`];
  return rooms.find((r) => r.id === cat);
}

function roomList(numbers: string[]): string {
  return numbers.length === 1 ? `Room ${numbers[0]}` : `Rooms ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`;
}

/** "Rooms 101 and 102 face Kanchenjunga" for a room type, or null when its view is not on record. */
export function roomViewSentence(room: Pick<Room, 'id'>): string | null {
  const v = ROOM_VIEWS.find((x) => x.rooms.some((n) => PHYSICAL_TO_CATEGORY_MAP[`room-${n}`] === room.id));
  if (!v) return null;
  return `${roomList(v.rooms)} ${v.rooms.length === 1 ? 'faces' : 'face'} ${v.faces}.`;
}

export function policy(site: SiteInfo, pattern: RegExp): string | null {
  const p = (site.policies || []).find((x) => pattern.test(x.title));
  return p?.desc?.trim() || null;
}

/** "up to 3 adults and 2 children" / "up to 2 adults and 1 child". */
export function sleepsText(room: Pick<Room, 'capacity_adults' | 'capacity_children'>): string {
  const a = room.capacity_adults;
  const c = room.capacity_children || 0;
  return `up to ${a} adult${a === 1 ? '' : 's'}${c ? ` and ${c} ${c === 1 ? 'child' : 'children'}` : ''}`;
}

function sentence(s: string): string {
  const t = s.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

export function buildFaqs(data: Pick<PublicSiteData, 'rooms' | 'siteInfo' | 'tariffs' | 'gstConfig'>): FaqItem[] {
  const { rooms, siteInfo: site, tariffs, gstConfig } = data;
  const name = site.name;
  const faqs: (FaqItem | null)[] = [];
  const mall = DISTANCES.find((d) => d.id === 'mall');
  const bagdogra = DISTANCES.find((d) => d.id === 'bagdogra');

  // Where
  faqs.push({
    id: 'where',
    question: `Where exactly is ${name}?`,
    answer: `${name} is on Hill Cart Road in West Point, Darjeeling${
      mall?.km ? `, ${mall.km} km from Mall Road (Chowrasta)` : ''
    }. The address is ${site.address}.`,
    detail: `It sits at about ${ALTITUDE_FT.toLocaleString('en-IN')} ft. Distances: ${knownDistances()
      .map((d) => `${d.place} ${distanceText(d)}`)
      .join('; ')}.`,
  });

  // Views — room numbers and view directions are the owner's facts (ROOM_VIEWS); names come from the rooms.
  const [kv, ...otherViews] = ROOM_VIEWS;
  const kanchenjunga = roomForNumber(rooms, kv.rooms[0]);
  if (kanchenjunga) {
    const others = otherViews
      .map((v) => ({ v, room: roomForNumber(rooms, v.rooms[0]) }))
      .filter((x) => x.room)
      .map(({ v, room }) => `${roomList(v.rooms)} (${room!.name}) ${v.rooms.length === 1 ? 'faces' : 'face'} ${v.faces}`);
    faqs.push({
      id: 'kanchenjunga-view',
      question: `Which rooms at ${name} have a Kanchenjunga view?`,
      answer: `${roomList(kv.rooms)} (${kanchenjunga.name}) face ${kv.faces}, and each has a private balcony.`,
      detail: others.length ? `${others.join('; ')}. Every room has a private balcony.` : 'Every room has a private balcony.',
    });
  }

  // Price
  const range = siteRateRange(rooms, tariffs);
  if (range) {
    const perRoom = rooms
      .map((r) => ({ r, f: roomRateFacts(r, tariffs) }))
      .filter((x) => x.f)
      .map(({ r, f }) => `${r.name} from ${inr(f!.from)}`);
    faqs.push({
      id: 'price',
      question: `How much does a room at ${name} cost per night?`,
      answer: `Rates for two adults run from ${inr(range.from)} to ${inr(range.to)} a night${gstSuffix(gstConfig)}, depending on the room, the season and the meal plan.`,
      detail: `${perRoom.join('; ')} (room only, two adults). Extra guests and Friday and Saturday nights in the regular season cost more; the booking form shows the exact price for your dates.`,
    });
  }

  // Food
  faqs.push({
    id: 'food',
    question: `Is breakfast included at ${name}?`,
    answer: 'Yes. Breakfast is included on the CP plan, the default when you book; you can also choose room only (EP), breakfast and dinner (MAP), or all meals (AP).',
    detail: 'Meals are home-cooked: Pahadi dishes, momos and thalis made with local ingredients. In-house guests can also order from the in-room dining menu.',
  });

  // Timings
  if (site.check_in_time && site.check_out_time) {
    faqs.push({
      id: 'check-in',
      question: `What are the check-in and check-out times at ${name}?`,
      answer: `Check-in is from ${site.check_in_time} and check-out is by ${site.check_out_time}.`,
    });
  }

  // Getting here
  faqs.push({
    id: 'getting-here',
    question: `How do I reach ${name} from NJP or Bagdogra Airport?`,
    answer: `${
      bagdogra?.km ? `Bagdogra Airport (IXB) is ${bagdogra.km} km away. ` : ''
    }We can arrange a car with a local mountain driver to pick you up from Bagdogra Airport or New Jalpaiguri (NJP) railway station.`,
    detail: `Tell us your flight or train when you book, or message us on WhatsApp at ${site.phone}.`,
  });

  // Families
  const biggest = [...rooms].sort((a, b) => b.capacity_adults - a.capacity_adults)[0];
  if (biggest && biggest.capacity_adults >= 3) {
    const specs = [biggest.bed_type, biggest.room_size_sqft ? `${biggest.room_size_sqft} sq ft` : null].filter(Boolean).join(', ');
    faqs.push({
      id: 'families',
      question: `Is ${name} good for families?`,
      answer: `Yes. Each of our ${biggest.name} sleeps ${sleepsText(biggest)}${specs ? ` (${specs})` : ''}.`,
      detail: `${rooms
        .filter((r) => r.id !== biggest.id)
        .map((r) => `${r.name}: ${sleepsText(r)}`)
        .join('; ')}. Groups can book several rooms together.`,
    });
  }

  // Wi-Fi
  faqs.push({
    id: 'wifi',
    question: `Does ${name} have Wi-Fi?`,
    answer: 'Yes, high-speed Starlink Wi-Fi, with work corners for guests on a workation.',
  });

  // Booking
  faqs.push({
    id: 'book',
    question: `How do I book ${name}?`,
    answer: `Book directly on this website, or call or WhatsApp ${site.phone}.`,
    detail:
      'On the website, choose your dates, rooms and meal plan and send a booking request; there is no booking fee. The host confirms the booking with you and shares UPI payment details.',
  });

  // Sightseeing
  faqs.push({
    id: 'sightseeing',
    question: `Can ${name} arrange sightseeing and transport?`,
    answer: 'Yes. Our hosts arrange local cabs, sightseeing and custom itineraries, and we rent out Royal Enfield bikes and scooters.',
  });

  // Policies straight from Website Settings
  const cancel = policy(site, /cancel/i);
  if (cancel) faqs.push({ id: 'cancellation', question: `What is the cancellation policy at ${name}?`, answer: sentence(cancel) });
  const id = policy(site, /identity|\bid\b/i);
  if (id) faqs.push({ id: 'id-proof', question: 'What ID do guests need at check-in?', answer: sentence(id) });
  const smoking = policy(site, /smok/i);
  if (smoking) faqs.push({ id: 'smoking', question: `Is smoking allowed at ${name}?`, answer: sentence(smoking) });

  return faqs.filter((f): f is FaqItem => f !== null);
}
