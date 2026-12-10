import type { SiteInfo } from '@/types';
import { getSetting, putSetting, SETTINGS } from '../repos/settings';
import {
  GUEST_APP_KEYS,
  GuestAppSettings,
  OffersSettings,
  Place,
  sanitizeGuestApp,
  sanitizeOffers,
  sanitizePlaces,
  sanitizeWifi,
  WifiNetwork,
} from '@/lib/stay/settings';
import { CONTACT_DEFAULTS, formatPhone, toE164Digits } from '@/lib/contact-format';

/** Guest app settings, always sanitised (missing keys fall back to the defaults). */
export async function getGuestAppSettings(): Promise<GuestAppSettings> {
  return sanitizeGuestApp(await getSetting(GUEST_APP_KEYS.MAIN));
}

export async function putGuestAppSettings(value: unknown, actor: string): Promise<GuestAppSettings> {
  const clean = sanitizeGuestApp(value);
  await putSetting(GUEST_APP_KEYS.MAIN, clean, actor);
  return clean;
}

/** Wi-Fi networks: admins edit them; guests get them only in the phases that allow Wi-Fi. */
export async function getWifiNetworks(): Promise<WifiNetwork[]> {
  return sanitizeWifi(await getSetting(GUEST_APP_KEYS.WIFI));
}

export async function putWifiNetworks(networks: unknown, actor: string): Promise<WifiNetwork[]> {
  const clean = sanitizeWifi({ networks });
  await putSetting(GUEST_APP_KEYS.WIFI, { networks: clean }, actor);
  return clean;
}

export async function getPlaces(): Promise<Place[]> {
  return sanitizePlaces(await getSetting(GUEST_APP_KEYS.PLACES));
}

export async function putPlaces(places: unknown, actor: string): Promise<Place[]> {
  const clean = sanitizePlaces({ places });
  await putSetting(GUEST_APP_KEYS.PLACES, { places: clean }, actor);
  return clean;
}

export async function getOffersSettings(): Promise<OffersSettings> {
  return sanitizeOffers(await getSetting(GUEST_APP_KEYS.OFFERS));
}

export async function putOffersSettings(value: unknown, actor: string): Promise<OffersSettings> {
  const clean = sanitizeOffers(value);
  await putSetting(GUEST_APP_KEYS.OFFERS, clean, actor);
  return clean;
}

/** Property facts the guest app shows, from the site settings (Contact numbers, CMS). */
export interface PropertyInfo {
  name: string;
  address: string;
  /** Front desk numbers for guests (fall back to the website numbers). */
  phone: string;
  phoneSecondary: string;
  whatsapp: string;
  checkInTime: string;
  checkOutTime: string;
  mapUrl: string;
  googleBusinessUrl: string;
}

export async function getPropertyInfo(): Promise<PropertyInfo> {
  const site = await getSetting<SiteInfo>(SETTINGS.CMS_SITE);
  return {
    name: site?.name || 'Savera Homestay',
    address: site?.address || '',
    phone: formatPhone(site?.front_desk_phone || site?.phone || CONTACT_DEFAULTS.phone),
    phoneSecondary: site?.phone_secondary ? formatPhone(site.phone_secondary) : '',
    whatsapp: toE164Digits(site?.front_desk_whatsapp || site?.whatsapp || '') || CONTACT_DEFAULTS.whatsapp,
    checkInTime: site?.check_in_time || '',
    checkOutTime: site?.check_out_time || '',
    mapUrl: site?.map_url || '',
    googleBusinessUrl: site?.google_business_url || '',
  };
}
