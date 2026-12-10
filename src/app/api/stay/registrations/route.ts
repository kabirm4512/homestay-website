import { z } from 'zod';
import { handler, ok, readJson, clientIp } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { requireCap, requireStay, stayActor } from '@/lib/server/stay/context';
import { guestCards, saveDraft, submitRegistration } from '@/lib/server/stay/registrations';
import { registrationProgress } from '@/lib/server/stay/registrations-progress';
import { DOC_TYPES, VISA_TYPES } from '@/lib/stay/registration';

export const dynamic = 'force-dynamic';

/** Guest: every guest card of the stay (ID numbers masked) and the progress. */
export const GET = handler('stay.registrations.list', async (request: Request) => {
  await rateLimit(request, 'stay_read', 240, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'onlineCheckIn');
  const [cards, progress] = await Promise.all([guestCards(ctx), registrationProgress(ctx.relatedIds, ctx.booking.adultsCount)]);
  return ok({ cards, progress });
});

const str = (max: number) => z.string().max(max).optional();
const Patch = z
  .object({
    foreign: z.boolean().optional(),
    country: str(60),
    docType: z.union([z.enum(DOC_TYPES), z.literal('')]).optional(),
    docNumber: str(30),
    fullName: str(80),
    phone: str(20),
    email: str(120),
    address: str(300),
    city: str(80),
    visaNumber: str(30),
    visaType: z.union([z.enum(VISA_TYPES), z.literal('')]).optional(),
    visaExpiry: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).optional(),
    arrivalDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).optional(),
    arrivedFrom: str(80),
    nextDestination: str(80),
  })
  .strict();

const SaveBody = z.object({ slot: z.number().int().min(1).max(30), data: Patch });

/** Guest: save a card's draft (anyone with the link can fill any guest's card). */
export const PUT = handler('stay.registrations.save', async (request: Request) => {
  await rateLimit(request, 'stay_write', 120, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'onlineCheckIn');
  const body = await readJson(request, SaveBody);
  await saveDraft(ctx, body.slot, body.data, stayActor(ctx), clientIp(request));
  const cards = await guestCards(ctx);
  return ok({ card: cards.find((c) => c.slot === body.slot) });
});

const SubmitBody = z.object({ slot: z.number().int().min(1).max(30), consent: z.literal(true) });

/** Guest: submit a complete card with consent. The booking's status is not changed. */
export const POST = handler('stay.registrations.submit', async (request: Request) => {
  await rateLimit(request, 'stay_write', 60, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'onlineCheckIn');
  const body = await readJson(request, SubmitBody);
  await submitRegistration(ctx, body.slot, stayActor(ctx), clientIp(request));
  const [cards, progress] = await Promise.all([guestCards(ctx), registrationProgress(ctx.relatedIds, ctx.booking.adultsCount)]);
  return ok({ card: cards.find((c) => c.slot === body.slot), progress });
});
