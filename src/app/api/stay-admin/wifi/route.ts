import { handler, ok } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { getWifiNetworks } from '@/lib/server/stay/settings-repo';

export const dynamic = 'force-dynamic';

/**
 * Staff (admin / manager): the guest Wi-Fi for the printed Wi-Fi QR cards. The front desk
 * hands these to guests anyway; changing them stays admin-only (Website Settings → Guest app
 * → Wi-Fi, or Configure Network in the QR centre).
 */
export const GET = handler('stay_admin.wifi', async (request: Request) => {
  await requireStaff(request, ROLES.MANAGERS);
  const networks = await getWifiNetworks();
  return ok({ networks: networks.map(({ id, name, password, note }) => ({ id, name, password, note })) }, { headers: { 'Cache-Control': 'no-store' } });
});
