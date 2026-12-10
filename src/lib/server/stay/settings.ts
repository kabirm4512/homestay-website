import { getSetting, putSetting } from '../repos/settings';
import { audit } from '../audit';
import {
  GUEST_APP_KEYS,
  GuestAppSettings,
  OffersSettings,
  Place,
  WifiNetwork,
  sanitizeGuestApp,
  sanitizeOffers,
  sanitizePlaces,
  sanitizeWifi,
} from '@/lib/stay/settings';

/** Guest app settings in pms.settings, sanitised on every read and write. */

export async function getGuestAppSettings(): Promise<GuestAppSettings> {
  return sanitizeGuestApp(await getSetting(GUEST_APP_KEYS.MAIN));
}

/** Wi-Fi networks. Only admins (admin screens) and guests in a phase that allows Wi-Fi may read these. */
export async function getWifiNetworks(): Promise<WifiNetwork[]> {
  return sanitizeWifi(await getSetting(GUEST_APP_KEYS.WIFI));
}

export async function getPlaces(): Promise<Place[]> {
  return sanitizePlaces(await getSetting(GUEST_APP_KEYS.PLACES));
}

export async function getOffersSettings(): Promise<OffersSettings> {
  return sanitizeOffers(await getSetting(GUEST_APP_KEYS.OFFERS));
}

type SaveOpts = { actor: string; ip?: string };

export async function saveGuestAppSettings(input: unknown, opts: SaveOpts): Promise<GuestAppSettings> {
  const before = await getGuestAppSettings();
  const after = sanitizeGuestApp(input);
  await putSetting(GUEST_APP_KEYS.MAIN, after, opts.actor);
  await audit({ actor: opts.actor, action: 'update_guest_app_settings', entity: 'settings', entityId: GUEST_APP_KEYS.MAIN, before, after, ip: opts.ip });
  return after;
}

export async function saveWifiNetworks(input: unknown, opts: SaveOpts): Promise<WifiNetwork[]> {
  const before = await getWifiNetworks();
  const after = sanitizeWifi(input);
  await putSetting(GUEST_APP_KEYS.WIFI, { networks: after }, opts.actor);
  // Passwords are not copied into the audit log; network names are.
  await audit({
    actor: opts.actor,
    action: 'update_guest_wifi',
    entity: 'settings',
    entityId: GUEST_APP_KEYS.WIFI,
    before: { networks: before.map((n) => n.name) },
    after: { networks: after.map((n) => n.name) },
    ip: opts.ip,
  });
  return after;
}

export async function savePlaces(input: unknown, opts: SaveOpts): Promise<Place[]> {
  const before = await getPlaces();
  const after = sanitizePlaces(input);
  await putSetting(GUEST_APP_KEYS.PLACES, { places: after }, opts.actor);
  await audit({ actor: opts.actor, action: 'update_guest_places', entity: 'settings', entityId: GUEST_APP_KEYS.PLACES, before, after, ip: opts.ip });
  return after;
}

export async function saveOffersSettings(input: unknown, opts: SaveOpts): Promise<OffersSettings> {
  const before = await getOffersSettings();
  const after = sanitizeOffers(input);
  await putSetting(GUEST_APP_KEYS.OFFERS, after, opts.actor);
  await audit({ actor: opts.actor, action: 'update_guest_offers', entity: 'settings', entityId: GUEST_APP_KEYS.OFFERS, before, after, ip: opts.ip });
  return after;
}
