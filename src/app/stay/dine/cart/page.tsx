import CartView from '@/components/stay/CartView';
import ClosedTab from '@/components/stay/ClosedTab';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getGuestAppSettings } from '@/lib/server/stay/settings-repo';
import { loadStayMenu } from '@/lib/server/stay/menu';
import { getGstConfig } from '@/lib/server/repos/settings';
import { rateForChargeCategory } from '@/lib/gst';
import { cartKey } from '@/lib/stay/cart-key';

export const dynamic = 'force-dynamic';

export default async function CartPage() {
  const ctx = await getStayContextForPage();
  if (!ctx) return null;
  if (!ctx.caps.foodOrdering) return <ClosedTab tab="dine" reasonKey={ctx.caps.menuBrowse ? 'dine.orderingOff' : undefined} />;
  const [settings, gstConfig] = await Promise.all([getGuestAppSettings(), getGstConfig()]);
  const categories = await loadStayMenu(settings.kitchen);
  const menu = Object.fromEntries(categories.flatMap((c) => c.items.map((i) => [i.id, { name: i.name, price: i.price, available: i.availability.available }])));
  return <CartView menu={menu} roomNumber={ctx.booking.roomNumber} cartKey={cartKey(ctx.booking.id)} gstRate={rateForChargeCategory('food_beverage', gstConfig)} />;
}
