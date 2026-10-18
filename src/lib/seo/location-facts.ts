/**
 * Where Savera is and how far things are. One list feeds the Location section, the FAQ,
 * the JSON-LD and llms.txt, so every place states the same numbers.
 *
 * Only facts already published on the site (or supplied by the owner) are filled in.
 * Anything unknown is `null` with a TODO(Rahul) note and is left out of every page until
 * it is filled in.
 */

/** Map pin of the Google Business Profile listing (GBP place 0x39e42f004acbe307:0x58d92e5827639c). */
export const GEO = { latitude: 27.0267359, longitude: 88.2551166 } as const;

/** Google Maps listing by its customer ID (stable form of the GBP share link). */
export const GOOGLE_MAPS_CID_URL = 'https://www.google.com/maps?cid=25008591021237148';

export const ALTITUDE_FT = 6700;

export interface PlaceDistance {
  id: string;
  /** Destination as travellers name it. */
  place: string;
  /** Distance in km as published on the site, or null when not yet confirmed. */
  km: number | null;
  /** Typical travel time by car, e.g. "about 10 minutes", or null when not yet confirmed. */
  driveTime: string | null;
}

export const DISTANCES: PlaceDistance[] = [
  { id: 'mall', place: 'Mall Road (Chowrasta)', km: 2.2, driveTime: null }, // TODO(Rahul): typical drive time to Chowrasta
  { id: 'station', place: 'Darjeeling railway station (toy train)', km: 1.8, driveTime: null }, // TODO(Rahul): drive time to Darjeeling station
  { id: 'ghum', place: 'Ghum', km: 4.5, driveTime: null }, // TODO(Rahul): drive time to Ghum
  { id: 'batasia', place: 'Batasia Loop', km: null, driveTime: null }, // TODO(Rahul): road distance and drive time to Batasia Loop
  { id: 'tiger-hill', place: 'Tiger Hill', km: null, driveTime: null }, // TODO(Rahul): road distance and drive time to Tiger Hill (sunrise point)
  { id: 'njp', place: 'New Jalpaiguri (NJP) railway station', km: null, driveTime: null }, // TODO(Rahul): road distance and drive time from NJP
  { id: 'bagdogra', place: 'Bagdogra Airport (IXB)', km: 68, driveTime: null }, // TODO(Rahul): drive time from Bagdogra Airport
];

export function knownDistances(): PlaceDistance[] {
  return DISTANCES.filter((d) => d.km !== null);
}

export function distanceText(d: PlaceDistance): string {
  const parts = [d.km !== null ? `${d.km} km` : null, d.driveTime].filter(Boolean);
  return parts.join(', ');
}

/**
 * Which way each room faces (owner's facts). Room numbers map to website room types via
 * PHYSICAL_TO_CATEGORY_MAP. TODO(Rahul): the Premium suites 201–203 — which view?
 */
export const ROOM_VIEWS: { rooms: string[]; faces: string }[] = [
  { rooms: ['101', '102'], faces: 'Kanchenjunga' },
  { rooms: ['103'], faces: 'the valley' },
  { rooms: ['104'], faces: 'the forest' },
];
