import { z } from 'zod';
import { handler, ok, readJson, HttpError, clientIp } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { audit } from '@/lib/server/audit';
import {
  getGuestAppSettings,
  getOffersSettings,
  getPlaces,
  getWifiNetworks,
  putGuestAppSettings,
  putOffersSettings,
  putPlaces,
  putWifiNetworks,
} from '@/lib/server/stay/settings-repo';
import { GUEST_APP_KEYS } from '@/lib/stay/settings';

export const dynamic = 'force-dynamic';

const SECTIONS = ['main', 'wifi', 'places', 'offers'] as const;
type Section = (typeof SECTIONS)[number];
const KEYS: Record<Section, string> = { main: GUEST_APP_KEYS.MAIN, wifi: GUEST_APP_KEYS.WIFI, places: GUEST_APP_KEYS.PLACES, offers: GUEST_APP_KEYS.OFFERS };

/** Wi-Fi passwords are only for admins; everything else in the guest app is for managers too. */
const rolesFor = (section: Section) => (section === 'wifi' ? ROLES.ADMIN : ROLES.MANAGERS);
const sectionOf = (request: Request): Section => {
  const s = new URL(request.url).searchParams.get('section') || '';
  if (!(SECTIONS as readonly string[]).includes(s)) throw new HttpError(400, 'Unknown settings section.');
  return s as Section;
};

async function read(section: Section): Promise<unknown> {
  switch (section) {
    case 'main':
      return getGuestAppSettings();
    case 'wifi':
      return { networks: await getWifiNetworks() };
    case 'places':
      return { places: await getPlaces() };
    case 'offers':
      return getOffersSettings();
  }
}

/** Admin → Guest app settings: one section at a time. */
export const GET = handler('stay_settings.get', async (request: Request) => {
  const section = sectionOf(request);
  await requireStaff(request, rolesFor(section));
  return ok({ section, value: await read(section) });
});

const Body = z.object({ value: z.unknown() });

/**
 * Save one section. Values are sanitised (unknown fields dropped, lengths capped, images
 * limited to the property's own storage) before they are stored; the change is audited
 * (Wi-Fi passwords are never written to the audit log).
 */
export const PUT = handler('stay_settings.put', async (request: Request) => {
  const section = sectionOf(request);
  const staff = await requireStaff(request, rolesFor(section));
  const { value } = await readJson(request, Body);
  const actor = staff.email;
  const before = await read(section);
  let after: unknown;
  switch (section) {
    case 'main':
      after = await putGuestAppSettings(value, actor);
      break;
    case 'wifi': {
      const v = (value ?? {}) as { networks?: unknown };
      after = { networks: await putWifiNetworks(v.networks, actor) };
      break;
    }
    case 'places': {
      const v = (value ?? {}) as { places?: unknown };
      after = { places: await putPlaces(v.places ?? [], actor) };
      break;
    }
    case 'offers':
      after = await putOffersSettings(value, actor);
      break;
  }
  const redact = (v: unknown) =>
    section === 'wifi' ? { networks: ((v as { networks: { name: string }[] }).networks || []).map((n) => ({ name: n.name, password: '[redacted]' })) } : v;
  await audit({ actor: staff.email, action: 'update', entity: 'setting', entityId: KEYS[section], before: redact(before), after: redact(after), ip: clientIp(request) });
  return ok({ section, value: after });
});
