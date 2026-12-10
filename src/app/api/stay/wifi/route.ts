import { handler, ok } from '@/lib/server/http';
import { rateLimit } from '@/lib/server/rate-limit';
import { requireCap, requireStay } from '@/lib/server/stay/context';
import { getWifiNetworks } from '@/lib/server/stay/settings-repo';

export const dynamic = 'force-dynamic';

/** Guest: Wi-Fi details, only on the arrival day and while checked in. */
export const GET = handler('stay.wifi', async (request: Request) => {
  await rateLimit(request, 'stay_read', 240, 10 * 60);
  const ctx = await requireStay(request);
  requireCap(ctx, 'wifi');
  const networks = await getWifiNetworks();
  return ok({ networks: networks.map((n) => ({ name: n.name, password: n.password, note: n.note })) });
});
