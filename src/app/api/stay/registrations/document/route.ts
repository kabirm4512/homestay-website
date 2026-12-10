import { z } from 'zod';
import { handler, ok, readJson, clientIp } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { requireCap, requireStay, stayActor } from '@/lib/server/stay/context';
import { guestCards, saveDocument } from '@/lib/server/stay/registrations';

export const dynamic = 'force-dynamic';

const Body = z.object({
  slot: z.number().int().min(1).max(30),
  side: z.enum(['front', 'back', 'visa']),
  // Compressed in the browser (photos) or a PDF under 4 MB, as for desk ID uploads.
  dataUrl: z.string().min(32).max(6_000_000).regex(/^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,/i),
});

/** Guest: one ID document photo for a card, stored privately (only staff and this stay can open it). */
export const POST = handler(
  'stay.registrations.document',
  async (request: Request) => {
    await rateLimit(request, 'stay_upload', 40, 10 * 60);
    const ctx = await requireStay(request);
    requireCap(ctx, 'onlineCheckIn');
    const body = await readJson(request, Body);
    await saveDocument(ctx, body.slot, body.side, body.dataUrl, stayActor(ctx), clientIp(request));
    const cards = await guestCards(ctx);
    return ok({ card: cards.find((c) => c.slot === body.slot) });
  },
  { timeoutMs: 60_000 }
);
