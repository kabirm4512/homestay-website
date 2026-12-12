import { z } from 'zod';
import { handler, ok, readJson, clientIp } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { rateLimit } from '@/lib/server/rate-limit';
import { audit } from '@/lib/server/audit';
import { CATALOG_KEY, getCatalog, putCatalog } from '@/lib/server/catalog';
import { ADDON_KINDS, ADDON_UNITS } from '@/lib/addon-catalog';

export const dynamic = 'force-dynamic';

/** Admin and managers: the add-ons catalogue (the desk adds these to bills). */
export const GET = handler('addon_catalog.get', async (request: Request) => {
  await requireStaff(request, ROLES.MANAGERS);
  return ok({ items: await getCatalog() }, { headers: { 'Cache-Control': 'no-store' } });
});

const slot = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Item = z.object({
  id: z.string().trim().max(60).optional().default(''),
  title: z.string().trim().min(1).max(80),
  kind: z.enum(ADDON_KINDS),
  price: z.number().int().min(0).max(200000),
  unit: z.enum(ADDON_UNITS),
  description: z.string().max(1000).optional().default(''),
  terms: z.string().max(1000).optional().default(''),
  images: z.array(z.string().max(500)).max(6).optional().default([]),
  originalPrice: z.number().int().min(0).max(400000).nullable().optional().default(null),
  timeSlots: z.array(slot).max(24).optional().default([]),
  leadHours: z.number().int().min(0).max(240).optional().default(6),
  maxQuantity: z.number().int().min(1).max(20).optional().default(1),
  published: z.boolean().optional().default(true),
  guestBookable: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).max(999).optional(),
});
const Body = z.object({ items: z.array(Item).max(60) });

/**
 * Admin: replace the catalogue. Prices here are what guests and the desk are charged (GST is
 * added on the bill by the existing rules). Lines already on bills keep their price.
 */
export const PUT = handler('addon_catalog.put', async (request: Request) => {
  const staff = await requireStaff(request, ROLES.ADMIN);
  await rateLimit(request, 'catalog_write', 60, 10 * 60, staff.id);
  const { items } = await readJson(request, Body);
  const before = await getCatalog();
  const after = await putCatalog(
    items.map((it, i) => ({ ...it, sortOrder: it.sortOrder ?? i })),
    staff.email
  );
  await audit({ actor: staff.email, action: 'update', entity: 'setting', entityId: CATALOG_KEY, before: { items: before }, after: { items: after }, ip: clientIp(request) });
  return ok({ items: after });
});
