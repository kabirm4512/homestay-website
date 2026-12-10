import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/server/rate-limit';
import { ensureHealthyPool, markPoolHealthy } from '@/lib/server/db';
import { issueGuestSession } from '@/lib/server/auth/guest-session';
import { getBookingRow } from '@/lib/server/repos/bookings';
import { findUsableStayLink, STAY_LINK_DAYS_AFTER_CHECKOUT, touchStayLink } from '@/lib/server/stay/links';
import { log } from '@/lib/server/logger';

export const dynamic = 'force-dynamic';

const HEADERS = { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store, max-age=0' };

function redirect(request: Request, path: string): NextResponse {
  const res = NextResponse.redirect(new URL(path, request.url), 303);
  for (const [k, v] of Object.entries(HEADERS)) res.headers.set(k, v);
  return res;
}

/**
 * Opens a private stay link: checks the token, starts the guest session for its booking and
 * redirects to /stay, so the token leaves the address bar and history. Opening it again
 * renews the session. Unknown, expired or revoked tokens go to a friendly page. The token is
 * never logged (errors are logged without the URL).
 */
export async function GET(request: Request, ctx: { params: { token: string } }): Promise<Response> {
  try {
    await ensureHealthyPool();
    await rateLimit(request, 'stay_link', 30, 10 * 60);
    const link = await findUsableStayLink(String(ctx.params.token || ''));
    if (!link) return redirect(request, '/s/expired');
    const row = await getBookingRow(link.booking_id);
    if (!row) return redirect(request, '/s/expired');
    const checkOut = typeof row.check_out === 'string' ? row.check_out.slice(0, 10) : row.check_out.toISOString().slice(0, 10);
    await touchStayLink(link.id, checkOut);
    markPoolHealthy();
    const res = redirect(request, '/stay');
    issueGuestSession(res, link.booking_id, checkOut, { daysAfterCheckOut: STAY_LINK_DAYS_AFTER_CHECKOUT, linkId: link.id });
    return res;
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e?.code !== 'RATE_LIMITED') log.error('stay_link.open_failed', String(e?.message || 'error').slice(0, 200));
    return redirect(request, '/s/expired');
  }
}
