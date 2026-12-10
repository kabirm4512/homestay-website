import { handler, ok } from '@/lib/server/http';
import { requireStaff, ROLES } from '@/lib/server/auth/staff-session';
import { getPropertyInfo } from '@/lib/server/stay/settings-repo';

export const dynamic = 'force-dynamic';

/** Staff: the property's name, address and front-desk number (for printed bills). */
export const GET = handler('stay_admin.property', async (request: Request) => {
  await requireStaff(request, ROLES.MANAGERS);
  const p = await getPropertyInfo();
  return ok({ property: { name: p.name, address: p.address, phone: p.phone } });
});
