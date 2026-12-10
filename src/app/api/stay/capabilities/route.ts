import { handler, ok } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { requireStay } from '@/lib/server/stay/context';

export const dynamic = 'force-dynamic';

/** Guest: the stage of the stay and what it allows (the screens show only what this allows). */
export const GET = handler('stay.capabilities', async (request: Request) => {
  await rateLimit(request, 'stay_read', 240, 10 * 60);
  const ctx = await requireStay(request);
  return ok({ phase: ctx.caps.phase, capabilities: ctx.caps, status: ctx.status, today: ctx.today });
});
