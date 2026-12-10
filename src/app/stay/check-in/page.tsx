import CheckInFlow from '@/components/stay/CheckInFlow';
import ClosedTab from '@/components/stay/ClosedTab';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getGuestAppSettings, getPropertyInfo } from '@/lib/server/stay/settings-repo';
import { guestCards } from '@/lib/server/stay/registrations';
import { registrationProgress } from '@/lib/server/stay/registrations-progress';

export const dynamic = 'force-dynamic';

/** Online check-in: one card per guest; registering never changes the booking's status. */
export default async function CheckInPage() {
  const ctx = await getStayContextForPage();
  if (!ctx) return null;
  if (!ctx.caps.onlineCheckIn) return <ClosedTab tab="home" />;
  const [cards, progress, settings, property] = await Promise.all([
    guestCards(ctx),
    registrationProgress(ctx.relatedIds, ctx.booking.adultsCount),
    getGuestAppSettings(),
    getPropertyInfo(),
  ]);
  const g = ctx.booking.guest;
  return (
    <div className="px-4 pt-4 pb-[88px]">
      <CheckInFlow
        initialCards={cards}
        initialProgress={progress}
        consentText={settings.idConsentText}
        propertyName={property.name}
        prefill={{ fullName: g?.fullName || '', phone: g?.phone || g?.whatsappNumber || '', email: g?.email || '' }}
      />
    </div>
  );
}
