import type { MenuItem } from '@/types/crm';
import { listRecords } from '../repos/records';
import { dishAvailability, ItemAvailability } from '@/lib/stay/kitchen';
import type { KitchenSettings } from '@/lib/stay/settings';

/** The dine-in menu as the guest app shows it: dishes in stock, grouped by category in menu order. */
export interface StayMenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  diet: MenuItem['dietType'] | null;
  availability: ItemAvailability;
}
export interface StayMenuCategory {
  id: string;
  name: string;
  window: { from: string; to: string } | null;
  items: StayMenuItem[];
}

export async function loadStayMenu(kitchen: KitchenSettings, now = Date.now()): Promise<StayMenuCategory[]> {
  const menu = (await listRecords<MenuItem>('menuItems')).filter((m) => m.isAvailable !== false && m.price > 0);
  const byCategory = new Map<string, StayMenuCategory>();
  for (const m of menu) {
    const catId = m.categoryId || 'other';
    let cat = byCategory.get(catId);
    if (!cat) {
      cat = { id: catId, name: m.categoryName || 'Menu', window: kitchen.enabled ? kitchen.categories[catId] || null : null, items: [] };
      byCategory.set(catId, cat);
    }
    cat.items.push({
      id: m.id,
      name: m.name,
      description: m.description || '',
      price: m.price,
      diet: m.dietType || null,
      availability: dishAvailability(kitchen, catId, now),
    });
  }
  return Array.from(byCategory.values());
}
