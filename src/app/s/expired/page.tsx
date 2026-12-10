import type { Metadata } from 'next';
import MessageScreen from '@/components/stay/MessageScreen';
import { getPropertyInfo } from '@/lib/server/stay/settings-repo';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Stay link', robots: { index: false, follow: false }, referrer: 'no-referrer' };

/** Where an unknown, expired or revoked stay link lands (the token is already out of the address bar). */
export default async function StayLinkExpiredPage() {
  const [property, lang] = await Promise.all([getPropertyInfo(), requestLang()]);
  const t = dictionaryFor(lang);
  return (
    <MessageScreen
      propertyName={property.name}
      title={t['link.invalid.title']}
      body={t['link.invalid.body']}
      phone={property.phone}
      phoneSecondary={property.phoneSecondary}
      whatsapp={property.whatsapp}
      callLabel={t['contact.call']}
      whatsappLabel={t['contact.whatsapp']}
    />
  );
}
