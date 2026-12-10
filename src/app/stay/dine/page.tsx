import DineMenu, { KitchenStrip } from '@/components/stay/DineMenu';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getGuestAppSettings } from '@/lib/server/stay/settings-repo';
import { loadStayMenu } from '@/lib/server/stay/menu';
import { requestLang } from '@/lib/stay/i18n/dictionaries';
import { addCalendarDays } from '@/lib/tariff-calculator';
import { kitchenOpenAt, weekdayOf } from '@/lib/stay/kitchen';
import { formatDay } from '@/lib/stay/format';
import { WEEKDAYS } from '@/lib/stay/settings';
import { cartKey } from '@/lib/stay/cart-key';
import ClosedTab from '@/components/stay/ClosedTab';

export const dynamic = 'force-dynamic';

/** Dine: the menu (browse before arrival; order once checked in). */
export default async function DinePage() {
  const ctx = await getStayContextForPage();
  if (!ctx) return null;
  if (!ctx.caps.tabs.dine) return <ClosedTab tab="dine" />;
  const [lang, settings] = await Promise.all([requestLang(), getGuestAppSettings()]);
  const now = Date.now();
  const categories = await loadStayMenu(settings.kitchen, now);
  const todayKey = weekdayOf(ctx.today);
  const monday = addCalendarDays(ctx.today, -WEEKDAYS.indexOf(todayKey));
  const kitchen: KitchenStrip = {
    enabled: settings.kitchen.enabled,
    todayKey,
    openNow: kitchenOpenAt(settings.kitchen, now),
    days: WEEKDAYS.map((key, i) => ({ key, label: formatDay(addCalendarDays(monday, i), lang, { weekday: 'short' }), ...settings.kitchen.days[key] })),
  };
  return <DineMenu categories={categories} kitchen={kitchen} canOrder={ctx.caps.foodOrdering} cartKey={cartKey(ctx.booking.id)} />;
}
