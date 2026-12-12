import type { StayPhase } from './phase';

/**
 * Guest app settings (admin → Website Settings → Guest app, and the guest-app section of
 * Dine-in Menu & Add-ons). Stored in pms.settings under the keys below. Pure: shared by the
 * server (which sanitises every write) and the admin screens.
 *
 * Property facts (contact numbers, address, check-in times, photos) are read from the
 * existing site settings; nothing about the property is hard-coded here.
 */

export const GUEST_APP_KEYS = {
  MAIN: 'guest_app',
  WIFI: 'guest_app_wifi',
  PLACES: 'guest_app_places',
  OFFERS: 'guest_app_offers',
} as const;

export const PHASES_FOR_ACTIONS: StayPhase[] = ['pre_arrival', 'arrival_day', 'in_house', 'departed'];

// ------------------------------------------------------------------ quick actions
export const QUICK_ACTION_ICONS = ['bell', 'book', 'wifi', 'phone', 'message', 'map', 'star', 'instagram', 'facebook', 'globe', 'car', 'gift', 'utensils', 'info', 'link'] as const;
export type QuickActionIcon = (typeof QUICK_ACTION_ICONS)[number];
export type QuickActionType = 'sheet' | 'link' | 'tel' | 'whatsapp';
/** Built-in actions have a translated label and a target filled in from settings when left empty. */
export const BUILTIN_ACTIONS = ['requests', 'rules', 'wifi', 'call', 'whatsapp', 'directions', 'review', 'instagram', 'facebook', 'website'] as const;
export type BuiltinAction = (typeof BUILTIN_ACTIONS)[number];
/** Bottom sheets a 'sheet' action can open. */
export const ACTION_SHEETS = ['wifi', 'weather', 'contact'] as const;

export interface QuickAction {
  id: string;
  builtin?: BuiltinAction;
  /** Empty for a built-in action = its translated label. Custom labels show as entered. */
  label: string;
  icon: QuickActionIcon;
  type: QuickActionType;
  /** URL or path (link), phone (tel/whatsapp) or sheet name. Empty for a built-in = from settings. */
  target: string;
  phases: StayPhase[];
  active: boolean;
}

// ------------------------------------------------------------------ service requests
export const REQUEST_GROUPS = ['housekeeping', 'maintenance', 'front_desk'] as const;
export type RequestGroup = (typeof REQUEST_GROUPS)[number];
export const REQUEST_ICONS = ['sparkles', 'bath', 'bed', 'blanket', 'pillow', 'heater', 'droplet', 'zap', 'wifi', 'tv', 'phone', 'luggage', 'clock', 'wrench', 'bell'] as const;
export type RequestIcon = (typeof REQUEST_ICONS)[number];

export interface ServiceRequestType {
  id: string;
  /** Built-in types have a translated label (used while `label` is empty). */
  builtin?: string;
  label: string;
  icon: RequestIcon;
  group: RequestGroup;
  active: boolean;
}

// ------------------------------------------------------------------ house rules, kitchen
export interface HouseRuleSection {
  id: string;
  title: string;
  /** Short text: paragraphs, "- " bullet lines and **bold**. */
  body: string;
}

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export interface KitchenDay {
  closed: boolean;
  open: string; // HH:MM
  close: string; // HH:MM
}
export interface KitchenSettings {
  /** Off until the owner sets the hours: then ordering is not limited by time. */
  enabled: boolean;
  days: Record<Weekday, KitchenDay>;
  /** Serving times per menu category id (e.g. breakfast 07:30–10:30). Missing = whenever the kitchen is open. */
  categories: Record<string, { from: string; to: string }>;
}

export interface GuestAppSettings {
  heroImage: string;
  quickActions: QuickAction[];
  houseRules: HouseRuleSection[];
  idConsentText: string;
  weather: { lat: number | null; lng: number | null };
  links: { googleReviewUrl: string; instagram: string; facebook: string; website: string; tripadvisor: string };
  requestTypes: ServiceRequestType[];
  kitchen: KitchenSettings;
}

export interface WifiNetwork {
  id: string;
  name: string;
  password: string;
  note: string;
}

// ------------------------------------------------------------------ explore
export const PLACE_CATEGORIES = ['sightseeing', 'food', 'shopping', 'essentials'] as const;
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];
export interface Place {
  id: string;
  name: string;
  category: PlaceCategory;
  photos: string[];
  description: string;
  lat: number | null;
  lng: number | null;
  distanceNote: string;
  bestTime: string;
  published: boolean;
  sortOrder: number;
}

// ------------------------------------------------------------------ offers (celebrations & cabs)
export type RideDateRule = 'arrival_day' | 'departure_day' | 'during_stay';
export interface OfferPresentation {
  published: boolean;
  sortOrder: number;
  images: string[];
  description: string;
  terms: string;
  /** Shown crossed out next to the price. Display only: the server always charges the catalogue price. */
  originalPrice: number | null;
  timeSlots: string[];
  leadHours: number;
  maxQuantity: number;
}
export interface RidePresentation extends Omit<OfferPresentation, 'originalPrice' | 'maxQuantity'> {
  /** Empty = the translated class name (Hatchback / Sedan / SUV). */
  label: string;
}
export interface OffersSettings {
  celebrations: Record<string, OfferPresentation>;
  rides: Record<'wagonr' | 'sedan' | 'suv', RidePresentation>;
  /** Which day a route can be booked for. Missing = worked out from the route (see rideDateRule). */
  routes: Record<string, { dateRule: RideDateRule }>;
}

// ------------------------------------------------------------------ defaults
const ALL_STAY: StayPhase[] = ['pre_arrival', 'arrival_day', 'in_house', 'departed'];
const BEFORE_AND_DURING: StayPhase[] = ['pre_arrival', 'arrival_day', 'in_house'];

export const DEFAULT_QUICK_ACTIONS: QuickAction[] = [
  { id: 'qa-requests', builtin: 'requests', label: '', icon: 'bell', type: 'link', target: '/stay/requests', phases: ['in_house'], active: true },
  { id: 'qa-rules', builtin: 'rules', label: '', icon: 'book', type: 'link', target: '/stay/rules', phases: ALL_STAY, active: true },
  { id: 'qa-wifi', builtin: 'wifi', label: '', icon: 'wifi', type: 'sheet', target: 'wifi', phases: ['arrival_day', 'in_house'], active: true },
  { id: 'qa-call', builtin: 'call', label: '', icon: 'phone', type: 'tel', target: '', phases: ALL_STAY, active: true },
  { id: 'qa-whatsapp', builtin: 'whatsapp', label: '', icon: 'message', type: 'whatsapp', target: '', phases: ALL_STAY, active: true },
  { id: 'qa-directions', builtin: 'directions', label: '', icon: 'map', type: 'link', target: '', phases: BEFORE_AND_DURING, active: true },
  { id: 'qa-review', builtin: 'review', label: '', icon: 'star', type: 'link', target: '', phases: ['in_house', 'departed'], active: true },
  { id: 'qa-instagram', builtin: 'instagram', label: '', icon: 'instagram', type: 'link', target: '', phases: ALL_STAY, active: true },
  { id: 'qa-website', builtin: 'website', label: '', icon: 'globe', type: 'link', target: '/', phases: ALL_STAY, active: true },
];

export const DEFAULT_REQUEST_TYPES: ServiceRequestType[] = [
  { id: 'rq-room-cleaning', builtin: 'room_cleaning', label: '', icon: 'sparkles', group: 'housekeeping', active: true },
  { id: 'rq-washroom-cleaning', builtin: 'washroom_cleaning', label: '', icon: 'bath', group: 'housekeeping', active: true },
  { id: 'rq-linen-change', builtin: 'linen_change', label: '', icon: 'bed', group: 'housekeeping', active: true },
  { id: 'rq-extra-blanket', builtin: 'extra_blanket', label: '', icon: 'blanket', group: 'housekeeping', active: true },
  { id: 'rq-extra-pillow', builtin: 'extra_pillow', label: '', icon: 'pillow', group: 'housekeeping', active: true },
  { id: 'rq-hot-water', builtin: 'hot_water', label: '', icon: 'droplet', group: 'maintenance', active: true },
  { id: 'rq-electricity', builtin: 'electricity', label: '', icon: 'zap', group: 'maintenance', active: true },
  { id: 'rq-wifi', builtin: 'wifi', label: '', icon: 'wifi', group: 'maintenance', active: true },
  { id: 'rq-tv', builtin: 'tv', label: '', icon: 'tv', group: 'maintenance', active: true },
  { id: 'rq-call-me', builtin: 'call_me', label: '', icon: 'phone', group: 'front_desk', active: true },
  { id: 'rq-luggage', builtin: 'luggage', label: '', icon: 'luggage', group: 'front_desk', active: true },
  { id: 'rq-late-checkout', builtin: 'late_checkout', label: '', icon: 'clock', group: 'front_desk', active: true },
];

/** Request type used for "Sightseeing / other destination" cab quotes (not in the editable list). */
export const CAB_QUOTE_REQUEST = { id: 'rq-cab-quote', builtin: 'cab_quote', group: 'front_desk' as RequestGroup };

const DAY: KitchenDay = { closed: false, open: '07:30', close: '22:00' };
export const DEFAULT_KITCHEN: KitchenSettings = {
  enabled: false,
  days: { mon: { ...DAY }, tue: { ...DAY }, wed: { ...DAY }, thu: { ...DAY }, fri: { ...DAY }, sat: { ...DAY }, sun: { ...DAY } },
  categories: {},
};

export const DEFAULT_GUEST_APP: GuestAppSettings = {
  heroImage: '',
  quickActions: DEFAULT_QUICK_ACTIONS,
  houseRules: [],
  idConsentText: '',
  weather: { lat: null, lng: null },
  links: { googleReviewUrl: '', instagram: '', facebook: '', website: '/', tripadvisor: '' },
  requestTypes: DEFAULT_REQUEST_TYPES,
  kitchen: DEFAULT_KITCHEN,
};

/** Starter places: unpublished drafts with a name and category only, for the owner to complete. */
const STARTER_PLACES: [string, PlaceCategory][] = [
  ['Batasia Loop', 'sightseeing'],
  ['Tiger Hill', 'sightseeing'],
  ['Chowrasta & Mall Road', 'shopping'],
  ['Padmaja Naidu Zoo & HMI', 'sightseeing'],
  ['Japanese Peace Pagoda', 'sightseeing'],
  ['Happy Valley Tea Estate', 'sightseeing'],
  ['Tibetan Refugee Self-Help Centre', 'shopping'],
  ['Darjeeling Ropeway', 'sightseeing'],
  ['Ghoom Monastery', 'sightseeing'],
  ['Rock Garden', 'sightseeing'],
];
export const STARTER_PLACES_LIST: Place[] = STARTER_PLACES.map(([name, category], i) => ({
  id: `place-${name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`,
  name,
  category,
  photos: [],
  description: '',
  lat: null,
  lng: null,
  distanceNote: '',
  bestTime: '',
  published: false,
  sortOrder: i,
}));

export const DEFAULT_CELEBRATION_PRESENTATION: OfferPresentation = {
  published: true,
  sortOrder: 0,
  images: [],
  description: '',
  terms: '',
  originalPrice: null,
  timeSlots: ['18:00', '19:00', '19:30', '20:00', '20:30', '21:00'],
  leadHours: 6,
  maxQuantity: 1,
};
export const DEFAULT_RIDE_PRESENTATION: RidePresentation = {
  published: true,
  sortOrder: 0,
  label: '',
  images: [],
  description: '',
  terms: '',
  timeSlots: ['05:00', '06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'],
  leadHours: 3,
};
export const DEFAULT_OFFERS: OffersSettings = {
  celebrations: {},
  rides: {
    wagonr: { ...DEFAULT_RIDE_PRESENTATION, sortOrder: 0 },
    sedan: { ...DEFAULT_RIDE_PRESENTATION, sortOrder: 1 },
    suv: { ...DEFAULT_RIDE_PRESENTATION, sortOrder: 2 },
  },
  routes: {},
};

// ------------------------------------------------------------------ sanitisers
const str = (v: unknown, max: number, fallback = ''): string => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const id = (v: unknown, prefix: string, i: number) => {
  const s = str(v, 80);
  return /^[A-Za-z0-9_-]+$/.test(s) ? s : `${prefix}-${i + 1}`;
};

export function isClock(v: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}
const clock = (v: unknown, fallback: string) => (typeof v === 'string' && isClock(v.trim()) ? v.trim() : fallback);

/** Image URLs the app may show: the property's own uploads or bundled photos. */
export function isAllowedImageUrl(u: string): boolean {
  return /^\/(api\/files\/[0-9a-f-]{36}|images\/[A-Za-z0-9/_.-]+)$/i.test(u) || /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/[A-Za-z0-9/_.-]+$/i.test(u);
}
const images = (v: unknown, max = 6) => arr(v).map((u) => str(u, 500)).filter(isAllowedImageUrl).slice(0, max);
/** http(s) links, site paths, or empty. */
const link = (v: unknown) => {
  const s = str(v, 500);
  return /^https?:\/\/\S+$/i.test(s) || /^\/[^\s]*$/.test(s) ? s : '';
};
const coord = (v: unknown, limit: number): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit ? Math.round(v * 1e6) / 1e6 : null);
const phases = (v: unknown, fallback: StayPhase[]): StayPhase[] => {
  const list = arr(v).filter((p): p is StayPhase => PHASES_FOR_ACTIONS.includes(p as StayPhase));
  return Array.isArray(v) ? Array.from(new Set(list)) : fallback;
};
const slots = (v: unknown, fallback: string[]) => {
  if (!Array.isArray(v)) return fallback;
  return Array.from(new Set(v.map((s) => str(s, 5)).filter(isClock))).sort().slice(0, 24);
};

export function sanitizeGuestApp(input: unknown): GuestAppSettings {
  const src = obj(input);
  const d = DEFAULT_GUEST_APP;
  const quickActions = Array.isArray(src.quickActions)
    ? src.quickActions.slice(0, 16).map((raw, i): QuickAction => {
        const a = obj(raw);
        const builtin = BUILTIN_ACTIONS.includes(a.builtin as BuiltinAction) ? (a.builtin as BuiltinAction) : undefined;
        const type = oneOf<QuickActionType>(a.type, ['sheet', 'link', 'tel', 'whatsapp'], 'link');
        let target = str(a.target, 500);
        if (type === 'link') target = link(target);
        else if (type === 'sheet') target = oneOf(target, ACTION_SHEETS, 'contact');
        else target = target.replace(/[^\d+]/g, '').slice(0, 16);
        return {
          id: id(a.id, 'qa', i),
          ...(builtin ? { builtin } : {}),
          label: str(a.label, 40),
          icon: oneOf(a.icon, QUICK_ACTION_ICONS, 'link'),
          type,
          target,
          phases: phases(a.phases, ALL_STAY),
          active: bool(a.active, true),
        };
      })
    : d.quickActions;
  const houseRules = arr(src.houseRules)
    .slice(0, 20)
    .map((raw, i): HouseRuleSection => {
      const r = obj(raw);
      return { id: id(r.id, 'rule', i), title: str(r.title, 80), body: str(r.body, 2000) };
    })
    .filter((r) => r.title || r.body);
  const weather = obj(src.weather);
  const links = obj(src.links);
  const requestTypes = Array.isArray(src.requestTypes)
    ? src.requestTypes.slice(0, 40).map((raw, i): ServiceRequestType => {
        const r = obj(raw);
        const builtin = typeof r.builtin === 'string' && /^[a-z_]{2,30}$/.test(r.builtin) ? r.builtin : undefined;
        return {
          id: id(r.id, 'rq', i),
          ...(builtin ? { builtin } : {}),
          label: str(r.label, 50),
          icon: oneOf(r.icon, REQUEST_ICONS, 'bell'),
          group: oneOf(r.group, REQUEST_GROUPS, 'housekeeping'),
          active: bool(r.active, true),
        };
      })
        // A room heater is a paid add-on (₹ per night) in the add-ons catalogue, not a free request.
        .filter((r) => (r.builtin || r.label) && r.builtin !== 'room_heater')
    : d.requestTypes;
  const k = obj(src.kitchen);
  const kDays = obj(k.days);
  const days = Object.fromEntries(
    WEEKDAYS.map((w) => {
      const day = obj(kDays[w]);
      return [w, { closed: bool(day.closed, false), open: clock(day.open, DAY.open), close: clock(day.close, DAY.close) }];
    })
  ) as Record<Weekday, KitchenDay>;
  const categories: KitchenSettings['categories'] = {};
  for (const [cat, raw] of Object.entries(obj(k.categories)).slice(0, 60)) {
    const w = obj(raw);
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(cat)) continue;
    const from = clock(w.from, '');
    const to = clock(w.to, '');
    if (from && to) categories[cat] = { from, to };
  }
  return {
    heroImage: (() => {
      const u = str(src.heroImage, 500);
      return isAllowedImageUrl(u) ? u : '';
    })(),
    quickActions,
    houseRules,
    idConsentText: str(src.idConsentText, 3000),
    weather: { lat: coord(weather.lat, 90), lng: coord(weather.lng, 180) },
    links: {
      googleReviewUrl: link(links.googleReviewUrl),
      instagram: link(links.instagram),
      facebook: link(links.facebook),
      website: link(links.website) || '/',
      tripadvisor: link(links.tripadvisor),
    },
    requestTypes,
    kitchen: { enabled: bool(k.enabled, false), days, categories },
  };
}

export function sanitizeWifi(input: unknown): WifiNetwork[] {
  return arr(obj(input).networks)
    .slice(0, 6)
    .map((raw, i) => {
      const n = obj(raw);
      return { id: id(n.id, 'wifi', i), name: str(n.name, 64), password: str(n.password, 64), note: str(n.note, 120) };
    })
    .filter((n) => n.name);
}

export function sanitizePlaces(input: unknown): Place[] {
  const src = obj(input);
  if (!Array.isArray(src.places)) return STARTER_PLACES_LIST;
  return src.places.slice(0, 80).map((raw, i): Place => {
    const p = obj(raw);
    return {
      id: id(p.id, 'place', i),
      name: str(p.name, 80) || 'Untitled place',
      category: oneOf(p.category, PLACE_CATEGORIES, 'sightseeing'),
      photos: images(p.photos),
      description: str(p.description, 1500),
      lat: coord(p.lat, 90),
      lng: coord(p.lng, 180),
      distanceNote: str(p.distanceNote, 120),
      bestTime: str(p.bestTime, 120),
      published: bool(p.published, false),
      sortOrder: num(p.sortOrder, 0, 9999, i),
    };
  });
}

function presentation(raw: unknown, base: OfferPresentation): OfferPresentation {
  const p = obj(raw);
  const original = p.originalPrice;
  return {
    published: bool(p.published, base.published),
    sortOrder: num(p.sortOrder, 0, 9999, base.sortOrder),
    images: images(p.images),
    description: str(p.description, 1000),
    terms: str(p.terms, 1000),
    originalPrice: typeof original === 'number' && Number.isFinite(original) && original > 0 ? Math.round(original) : null,
    timeSlots: slots(p.timeSlots, base.timeSlots),
    leadHours: num(p.leadHours, 0, 240, base.leadHours),
    maxQuantity: Math.round(num(p.maxQuantity, 1, 5, base.maxQuantity)),
  };
}

export function sanitizeOffers(input: unknown): OffersSettings {
  const src = obj(input);
  const celebrations: Record<string, OfferPresentation> = {};
  for (const [key, raw] of Object.entries(obj(src.celebrations)).slice(0, 40)) {
    if (/^[A-Za-z0-9_-]{1,80}$/.test(key)) celebrations[key] = presentation(raw, DEFAULT_CELEBRATION_PRESENTATION);
  }
  const ridesSrc = obj(src.rides);
  const rides = {} as OffersSettings['rides'];
  for (const tier of ['wagonr', 'sedan', 'suv'] as const) {
    const base = DEFAULT_OFFERS.rides[tier];
    const p = presentation(ridesSrc[tier], { ...base, originalPrice: null, maxQuantity: 1 });
    rides[tier] = {
      published: p.published,
      sortOrder: ridesSrc[tier] ? p.sortOrder : base.sortOrder,
      label: str(obj(ridesSrc[tier]).label, 40),
      images: p.images,
      description: p.description,
      terms: p.terms,
      timeSlots: ridesSrc[tier] ? p.timeSlots : base.timeSlots,
      leadHours: ridesSrc[tier] ? p.leadHours : base.leadHours,
    };
  }
  const routes: OffersSettings['routes'] = {};
  for (const [key, raw] of Object.entries(obj(src.routes)).slice(0, 80)) {
    const rule = obj(raw).dateRule;
    if (/^[A-Za-z0-9_-]{1,80}$/.test(key) && ['arrival_day', 'departure_day', 'during_stay'].includes(rule as string)) {
      routes[key] = { dateRule: rule as RideDateRule };
    }
  }
  return { celebrations, rides, routes };
}

/** A celebration's presentation (defaults when the owner has not set one). */
export function celebrationPresentation(offers: OffersSettings, id: string, index: number): OfferPresentation {
  return offers.celebrations[id] || { ...DEFAULT_CELEBRATION_PRESENTATION, sortOrder: index };
}
