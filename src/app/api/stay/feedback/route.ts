import { z } from 'zod';
import { handler, ok, readJson, clientIp } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { requireCap, requireStay, stayActor } from '@/lib/server/stay/context';
import { getFeedback, saveFeedback, FeedbackRow } from '@/lib/server/stay/feedback';
import { getGuestAppSettings } from '@/lib/server/stay/settings-repo';

export const dynamic = 'force-dynamic';

const view = (f: FeedbackRow | null) => (f ? { rating: f.rating, comment: f.comment || '', updatedAt: new Date(f.updated_at).toISOString() } : null);

export const GET = handler('stay.feedback.get', async (request: Request) => {
  await rateLimit(request, 'stay_read', 240, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'feedback');
  return ok({ feedback: view(await getFeedback(ctx.relatedIds)) });
});

const Body = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() });

/**
 * Save (or edit) the stay's feedback. The response is the same for every rating, including the
 * Google review link: guests are never routed by their rating.
 */
export const PUT = handler('stay.feedback.save', async (request: Request) => {
  await rateLimit(request, 'stay_write', 30, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'feedback');
  const body = await readJson(request, Body);
  const [row, settings] = await Promise.all([saveFeedback(ctx, body.rating, body.comment || '', stayActor(ctx), clientIp(request)), getGuestAppSettings()]);
  return ok({ feedback: view(row), googleReviewUrl: settings.links.googleReviewUrl || '' });
});
