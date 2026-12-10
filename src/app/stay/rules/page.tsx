import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import RichText from '@/components/stay/RichText';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getGuestAppSettings, getPropertyInfo } from '@/lib/server/stay/settings-repo';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { translate } from '@/lib/stay/i18n/t';

export const dynamic = 'force-dynamic';

/** House rules: sections of short text from Guest app settings (shown as entered). */
export default async function StayRules() {
  const ctx = await getStayContextForPage();
  if (!ctx) return null;
  const [lang, settings, property] = await Promise.all([requestLang(), getGuestAppSettings(), getPropertyInfo()]);
  const t = (k: string, v?: Record<string, string>) => translate(dictionaryFor(lang), k, v);
  return (
    <div className="space-y-4 p-4">
      <Link href="/stay" className="-ml-2 inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-forest-700">
        <ChevronLeft className="w-4 h-4" aria-hidden /> {t('common.back')}
      </Link>
      <h1 className="font-serif text-2xl font-bold text-forest-950">{t('rules.title')}</h1>
      {property.checkInTime && property.checkOutTime && (
        <p className="rounded-2xl bg-white border border-sand-200 p-3 text-sm font-semibold text-forest-900">
          {t('rules.times', { in: property.checkInTime, out: property.checkOutTime })}
        </p>
      )}
      {settings.houseRules.length === 0 ? (
        <p className="text-sm text-forest-700">{t('rules.empty')}</p>
      ) : (
        settings.houseRules.map((r) => (
          <section key={r.id} className="rounded-3xl border border-sand-200 bg-white p-4">
            {r.title && <h2 className="mb-2 font-serif text-lg font-bold text-forest-950">{r.title}</h2>}
            <RichText text={r.body} className="text-[15px] leading-relaxed text-forest-800" />
          </section>
        ))
      )}
    </div>
  );
}
