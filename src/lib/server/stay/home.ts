import type { HeroSlide } from '@/types';
import { getSetting, SETTINGS } from '../repos/settings';
import { isAllowedImageUrl, GuestAppSettings } from '@/lib/stay/settings';
import { translate } from '@/lib/stay/i18n/t';
import type { StayContext } from './context';
import type { PropertyInfo } from './settings-repo';
import type { ResolvedQuickAction } from '@/components/stay/QuickActions';

/** The hero photo: the one chosen for the guest app, else the website's first hero photo. */
export async function heroImage(settings: GuestAppSettings): Promise<string> {
  if (settings.heroImage) return settings.heroImage;
  const hero = await getSetting<{ slides: HeroSlide[] }>(SETTINGS.CMS_HERO);
  const first = (hero?.slides || []).map((s) => s.image).find((u) => typeof u === 'string' && isAllowedImageUrl(u));
  return first || '';
}

/**
 * Quick actions for this stage of the stay, with their targets filled in from settings.
 * An action whose target is missing (e.g. no Instagram link yet) is left out.
 */
export function resolveQuickActions(
  settings: GuestAppSettings,
  ctx: StayContext,
  property: PropertyInfo,
  wifiCount: number,
  dict: Record<string, string>
): ResolvedQuickAction[] {
  const out: ResolvedQuickAction[] = [];
  for (const a of settings.quickActions) {
    if (!a.active || !a.phases.includes(ctx.caps.phase)) continue;
    const label = a.label || (a.builtin ? translate(dict, `qa.${a.builtin}`) : '');
    if (!label) continue;
    const base = { id: a.id, label, icon: a.icon };
    switch (a.builtin) {
      case 'requests':
        if (ctx.caps.serviceRequests) out.push({ ...base, kind: 'link', href: '/stay/requests' });
        continue;
      case 'rules':
        if (settings.houseRules.length > 0) out.push({ ...base, kind: 'link', href: '/stay/rules' });
        continue;
      case 'wifi':
        if (ctx.caps.wifi && wifiCount > 0) out.push({ ...base, kind: 'sheet', sheet: 'wifi' });
        continue;
      case 'call':
        out.push({ ...base, kind: 'tel', href: a.target || property.phone });
        continue;
      case 'whatsapp':
        out.push({ ...base, kind: 'whatsapp', href: a.target || property.whatsapp });
        continue;
    }
    if (a.type === 'sheet') {
      if (a.target === 'wifi' && !(ctx.caps.wifi && wifiCount > 0)) continue;
      if (a.target === 'weather') continue; // the weather chip next to the greeting opens the forecast
      out.push({ ...base, kind: 'sheet', sheet: a.target as 'wifi' | 'contact' });
      continue;
    }
    if (a.type === 'tel' || a.type === 'whatsapp') {
      const number = a.target || (a.type === 'tel' ? property.phone : property.whatsapp);
      if (number) out.push({ ...base, kind: a.type, href: number });
      continue;
    }
    const auto: Record<string, string> = {
      directions: property.mapUrl,
      review: settings.links.googleReviewUrl || property.googleBusinessUrl,
      instagram: settings.links.instagram,
      facebook: settings.links.facebook,
      website: settings.links.website || '/',
    };
    const href = a.target || (a.builtin ? auto[a.builtin] : '');
    if (href) out.push({ ...base, kind: 'link', href });
  }
  return out;
}

/** The status chip on the reservation card. */
export function statusChipKey(ctx: StayContext): string {
  switch (ctx.caps.phase) {
    case 'pre_arrival':
      return ctx.status === 'hold' ? 'status.chip.hold' : 'status.chip.confirmed';
    case 'arrival_day':
      return ctx.status === 'hold' ? 'status.chip.hold' : 'status.chip.arrival';
    case 'in_house':
      return 'status.chip.in_house';
    default:
      return 'status.chip.departed';
  }
}
