import { getSetting, putSetting } from './repos/settings';
import { getOffersSettings } from './stay/settings-repo';
import { CatalogAddon, DEFAULT_CATALOG, sanitizeCatalog } from '@/lib/addon-catalog';

/** Setting key for the add-ons catalogue (see src/lib/addon-catalog.ts). */
export const CATALOG_KEY = 'addon_catalog';

/**
 * The live catalogue. Until the owner saves one, the defaults (the three celebrations that
 * used to be fixed in code, plus the room heater), with any guest-app presentation the owner
 * had already set for the celebrations (photos, text, slots) carried over.
 */
export async function getCatalog(): Promise<CatalogAddon[]> {
  const saved = sanitizeCatalog(await getSetting(CATALOG_KEY));
  if (saved) return saved;
  const offers = await getOffersSettings();
  return DEFAULT_CATALOG.map((item) => {
    const p = offers.celebrations[item.id];
    if (!p) return item;
    return {
      ...item,
      images: p.images,
      description: p.description || item.description,
      terms: p.terms || item.terms,
      originalPrice: p.originalPrice && p.originalPrice > item.price ? p.originalPrice : null,
      timeSlots: item.unit === 'per_night' ? [] : p.timeSlots,
      leadHours: p.leadHours,
      maxQuantity: p.maxQuantity,
      published: p.published,
      sortOrder: p.sortOrder,
    };
  });
}

export async function putCatalog(items: unknown, actor: string): Promise<CatalogAddon[]> {
  const clean = sanitizeCatalog(Array.isArray(items) ? items : []) ?? [];
  await putSetting(CATALOG_KEY, { items: clean }, actor);
  return clean;
}

export async function findAddon(id: string): Promise<CatalogAddon | undefined> {
  return (await getCatalog()).find((a) => a.id === id);
}
