/**
 * The stage of a stay drives the guest app. Pure: the server works out the phase from the
 * booking status and the India date, returns the capabilities to the browser, and checks the
 * same capabilities before every write.
 */

export type StayPhase = 'pre_arrival' | 'arrival_day' | 'in_house' | 'departed' | 'cancelled';
export type StayTab = 'home' | 'explore' | 'dine' | 'requests' | 'me';
export const STAY_TABS: StayTab[] = ['home', 'explore', 'dine', 'requests', 'me'];

/** Booking status as the guest app sees it (front-desk shape; website requests are mapped to hold/confirmed). */
export type StayStatus = 'hold' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled';

export interface StayPhaseResult {
  phase: StayPhase;
  /** Why a closed stay is closed: cancelled by the desk, or the dates passed without a check-in. */
  closedReason?: 'cancelled' | 'lapsed';
}

export function stayPhase(input: { status: StayStatus; checkIn: string; checkOut: string; today: string }): StayPhaseResult {
  const { status, checkIn, checkOut, today } = input;
  if (status === 'cancelled') return { phase: 'cancelled', closedReason: 'cancelled' };
  if (status === 'checked_out') return { phase: 'departed' };
  // An in-house guest stays in-house until the desk checks them out, even past the check-out date.
  if (status === 'checked_in') return { phase: 'in_house' };
  if (today < checkIn) return { phase: 'pre_arrival' };
  // Arrival day, or a late arrival the desk has not checked in yet.
  if (today < checkOut) return { phase: 'arrival_day' };
  return { phase: 'cancelled', closedReason: 'lapsed' };
}

export interface StayCapabilities {
  phase: StayPhase;
  closedReason?: 'cancelled' | 'lapsed';
  tabs: Record<StayTab, boolean>;
  onlineCheckIn: boolean;
  houseRules: boolean;
  directions: boolean;
  explore: boolean;
  weather: boolean;
  myStay: boolean;
  wifi: boolean;
  /** The menu can be read. */
  menuBrowse: boolean;
  /** Food can be ordered to the room. */
  foodOrdering: boolean;
  serviceRequests: boolean;
  celebrations: boolean;
  /** Airport / NJP pickups (rides whose date rule is the arrival day). */
  pickupRides: boolean;
  /** Every ride, including drops, sightseeing and cab quotes. */
  allRides: boolean;
  bills: boolean;
  orderHistory: boolean;
  feedback: boolean;
  googleReview: boolean;
  bookNextStay: boolean;
  /** Nothing can be changed (after departure). */
  readOnly: boolean;
}

const NONE: Omit<StayCapabilities, 'phase' | 'tabs'> = {
  onlineCheckIn: false,
  houseRules: false,
  directions: false,
  explore: false,
  weather: false,
  myStay: false,
  wifi: false,
  menuBrowse: false,
  foodOrdering: false,
  serviceRequests: false,
  celebrations: false,
  pickupRides: false,
  allRides: false,
  bills: false,
  orderHistory: false,
  feedback: false,
  googleReview: false,
  bookNextStay: false,
  readOnly: true,
};

/**
 * What the guest can use in each phase (§2 of the brief). `status` matters for one existing
 * rule: guest add-ons need a confirmed booking (guest-services refuses holds), so a hold
 * gets no celebration or pickup requests even before arrival.
 */
export function capabilitiesFor(result: StayPhaseResult, status: StayStatus): StayCapabilities {
  const { phase } = result;
  let caps: Omit<StayCapabilities, 'phase' | 'tabs'>;
  const confirmed = status === 'confirmed' || status === 'checked_in';
  switch (phase) {
    case 'pre_arrival':
    case 'arrival_day':
      caps = {
        ...NONE,
        readOnly: false,
        onlineCheckIn: true,
        houseRules: true,
        directions: true,
        explore: true,
        weather: true,
        myStay: true,
        bills: true,
        orderHistory: true,
        menuBrowse: true,
        celebrations: confirmed,
        pickupRides: confirmed,
        wifi: phase === 'arrival_day',
      };
      break;
    case 'in_house':
      caps = {
        ...NONE,
        readOnly: false,
        onlineCheckIn: true,
        houseRules: true,
        directions: true,
        explore: true,
        weather: true,
        myStay: true,
        bills: true,
        orderHistory: true,
        menuBrowse: true,
        foodOrdering: true,
        serviceRequests: true,
        celebrations: true,
        pickupRides: true,
        allRides: true,
        wifi: true,
        feedback: true,
        googleReview: true,
      };
      break;
    case 'departed':
      caps = {
        ...NONE,
        houseRules: true,
        myStay: true,
        bills: true,
        orderHistory: true,
        feedback: true,
        googleReview: true,
        bookNextStay: true,
      };
      break;
    default:
      caps = { ...NONE };
  }
  return {
    phase,
    ...(result.closedReason ? { closedReason: result.closedReason } : {}),
    ...caps,
    tabs: {
      home: phase !== 'cancelled',
      explore: caps.explore,
      dine: caps.menuBrowse || caps.foodOrdering,
      requests: caps.serviceRequests,
      me: caps.myStay,
    },
  };
}

/** Dictionary key for the one-line reason a tab is closed in this phase. */
export function closedTabReasonKey(tab: StayTab, phase: StayPhase): string {
  if (phase === 'departed') return 'tabs.closed.departed';
  if (tab === 'requests') return 'tabs.closed.requests';
  return 'tabs.closed.generic';
}
