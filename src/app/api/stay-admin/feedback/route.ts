import { handler, ok } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { recentFeedback } from '@/lib/server/stay/feedback';

export const dynamic = 'force-dynamic';

/** Admin: recent guest feedback from the guest app, newest first. */
export const GET = handler('stay_admin.feedback', async (request: Request) => {
  await requireStaff(request, ROLES.MANAGERS);
  return ok({ feedback: await recentFeedback(100) });
});
