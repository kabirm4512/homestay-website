import { Lock } from 'lucide-react';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { closedTabReasonKey, StayTab } from '@/lib/stay/phase';

/** Shown when a tab is opened directly at a stage of the stay that does not allow it. */
export default async function ClosedTab({ tab, reasonKey }: { tab: StayTab; reasonKey?: string }) {
  const [ctx, lang] = await Promise.all([getStayContextForPage(), requestLang()]);
  const dict = dictionaryFor(lang) as Record<string, string>;
  const key = reasonKey || closedTabReasonKey(tab, ctx?.caps.phase || 'cancelled');
  return (
    <div className="p-4">
      <p className="flex items-start gap-2 rounded-2xl border border-sand-200 bg-white p-4 text-forest-800">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-forest-500" aria-hidden /> {dict[key] || key}
      </p>
    </div>
  );
}
