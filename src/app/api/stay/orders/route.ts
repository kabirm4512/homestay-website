import { z } from 'zod';
import type { MenuItem } from '@/types/crm';
import { handler, ok, readJson, HttpError, clientIp } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { requireCap, requireStay, stayActor } from '@/lib/server/stay/context';
import { getGuestAppSettings } from '@/lib/server/stay/settings-repo';
import { listRecords } from '@/lib/server/repos/records';
import { placeFoodOrder } from '@/lib/server/guest-services';
import { dishAvailability } from '@/lib/stay/kitchen';

export const dynamic = 'force-dynamic';

const Body = z.object({
  items: z.array(z.object({ menuItemId: z.string().min(1).max(100), quantity: z.number().int().min(1).max(20) })).min(1).max(40),
  deliverTo: z.enum(['room', 'dining', 'garden']).default('room'),
  instructions: z.string().trim().max(400).optional(),
});

const PLACES = { dining: 'Dining area', garden: 'Garden / terrace' } as const;

/**
 * Guest: order food to the room (checked-in guests only). Goes through the existing food
 * order path: prices come from the live menu (anything the browser sends about money is
 * ignored), the order waits for manager approval and its line on the folio is pending.
 * Dishes outside their serving time or while the kitchen is closed are refused.
 */
export const POST = handler('stay.orders', async (request: Request) => {
  await rateLimit(request, 'stay_write', 60, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'foodOrdering');
  const body = await readJson(request, Body);
  const [settings, menu] = await Promise.all([getGuestAppSettings(), listRecords<MenuItem>('menuItems')]);
  const byId = new Map(menu.map((m) => [m.id, m]));
  const now = Date.now();
  for (const it of body.items) {
    const m = byId.get(it.menuItemId);
    if (!m) continue; // placeFoodOrder refuses unknown dishes
    const a = dishAvailability(settings.kitchen, m.categoryId, now);
    if (!a.available) {
      throw new HttpError(409, a.reason === 'kitchen_closed' ? 'The kitchen is closed right now.' : `${m.name} is not served at this time.`, a.reason === 'kitchen_closed' ? 'KITCHEN_CLOSED' : 'NOT_SERVED_NOW');
    }
  }
  // Merge repeated dishes into one line each
  const merged = new Map<string, number>();
  for (const it of body.items) merged.set(it.menuItemId, Math.min(20, (merged.get(it.menuItemId) || 0) + it.quantity));
  const b = ctx.booking;
  const place = body.deliverTo ?? 'room';
  const deliverTo = place === 'room' ? `Room ${b.roomNumber}` : PLACES[place];
  const { order } = await placeFoodOrder({
    booking: b,
    items: Array.from(merged.entries()).map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
    specialInstructions: `Deliver to: ${deliverTo}${body.instructions ? `. ${body.instructions}` : ''}`,
    actor: stayActor(ctx),
    ip: clientIp(request),
  });
  return ok(
    { order: { id: order.id, orderNumber: order.orderNumber, totalAmount: order.totalAmount, status: order.status, items: order.items.map((i) => ({ name: i.itemName, quantity: i.quantity, lineTotal: i.lineTotal })) } },
    { status: 201 }
  );
});
