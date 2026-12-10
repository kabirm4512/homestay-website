'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import Sheet from './Sheet';
import { useErrorText, useLang, useT } from './I18n';
import { REQUEST_ICON_COMPONENTS } from './RequestIcons';
import { useCRM } from '@/context/CRMContext';
import { stayApi } from '@/lib/stay/api';
import { formatClock } from '@/lib/stay/format';
import type { RequestIcon } from '@/lib/stay/settings';

export interface PickerType {
  id: string;
  label: string;
  icon: RequestIcon;
  group: string;
}

/**
 * Pick one or more requests, check them on a review sheet (room filled in, now or a time
 * later today, optional note) and send them. Free: requests never go on the bill.
 */
export default function RequestPicker({ groups, roomLabel, laterSlots }: { groups: { key: string; label: string; types: PickerType[] }[]; roomLabel: string; laterSlots: string[] }) {
  const t = useT();
  const lang = useLang();
  const errorText = useErrorText();
  const router = useRouter();
  const { showToast } = useCRM();
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState<'now' | string>('now');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const labels = useMemo(() => new Map(groups.flatMap((g) => g.types.map((ty) => [ty.id, ty.label]))), [groups]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const send = async () => {
    setBusy(true);
    const r = await stayApi('/api/stay/requests', { method: 'POST', body: { typeIds: picked, when, note: note.trim() || undefined } });
    setBusy(false);
    if (!r.ok) {
      showToast(errorText(r.json?.code, r.status), 'error');
      return;
    }
    showToast(t('requests.sent'));
    setOpen(false);
    setPicked([]);
    setNote('');
    setWhen('now');
    router.refresh();
  };

  return (
    <>
      {groups.map((g) => (
        <section key={g.key} className="space-y-2" aria-labelledby={`rq-${g.key}`}>
          <h2 id={`rq-${g.key}`} className="text-sm font-bold text-forest-700">
            {g.label}
          </h2>
          <ul className="grid grid-cols-2 gap-2">
            {g.types.map((ty) => {
              const Icon = REQUEST_ICON_COMPONENTS[ty.icon] || REQUEST_ICON_COMPONENTS.bell;
              const on = picked.includes(ty.id);
              return (
                <li key={ty.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(ty.id)}
                    className={`relative flex w-full min-h-[64px] items-center gap-2.5 rounded-2xl border px-3 py-2 text-left text-sm font-semibold ${
                      on ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-200 bg-white text-forest-900'
                    }`}
                  >
                    <Icon className={`h-5 w-5 shrink-0 ${on ? 'text-amber-300' : 'text-[#C5A059]'}`} aria-hidden />
                    <span className="leading-snug">{ty.label}</span>
                    {on && <Check className="absolute right-2 top-2 h-4 w-4" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {picked.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-[calc(68px+env(safe-area-inset-bottom))] left-1/2 z-40 flex min-h-[56px] w-[calc(100%-24px)] max-w-[416px] -translate-x-1/2 items-center justify-center rounded-2xl bg-forest-900 px-4 text-[15px] font-bold text-white shadow-xl"
        >
          {t('requests.review')} · {picked.length === 1 ? t('requests.selected.one') : t('requests.selected.other', { n: picked.length })}
        </button>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title={t('requests.reviewTitle')} closeLabel={t('common.close')}>
        <div className="space-y-4">
          <ul className="space-y-1">
            {picked.map((id) => (
              <li key={id} className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2 text-sm font-semibold text-forest-900">
                {labels.get(id)}
                <button type="button" onClick={() => toggle(id)} aria-label={`${t('cart.remove')}: ${labels.get(id)}`} className="min-h-[40px] min-w-[40px] px-2 text-xs font-bold text-rose-700">
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className="flex justify-between text-sm">
            <span className="text-forest-700">{t('requests.room')}</span>
            <span className="font-bold text-forest-950">{roomLabel}</span>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-forest-900">{t('requests.when')}</legend>
            {laterSlots.length > 0 && <p className="text-xs text-forest-600">{t('requests.later')}</p>}
            <div className="stay-scroll-x -mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
              <button type="button" aria-pressed={when === 'now'} onClick={() => setWhen('now')} className={`min-h-[44px] shrink-0 rounded-xl border px-4 text-sm font-semibold ${when === 'now' ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300'}`}>
                {t('requests.now')}
              </button>
              {laterSlots.map((s) => (
                <button key={s} type="button" aria-pressed={when === s} onClick={() => setWhen(s)} className={`min-h-[44px] shrink-0 rounded-xl border px-3 text-sm font-semibold ${when === s ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300'}`}>
                  {formatClock(s, lang)}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1">
            <label htmlFor="rq-note" className="block text-sm font-bold text-forest-900">
              {t('requests.note')}
            </label>
            <textarea id="rq-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('requests.notePlaceholder')} className="w-full rounded-xl border border-sand-300 px-3 py-2 text-[15px]" />
          </div>
          <button type="button" disabled={busy || picked.length === 0} onClick={() => void send()} className="w-full min-h-[52px] rounded-2xl bg-forest-900 text-[15px] font-bold text-white disabled:opacity-50">
            {busy ? t('requests.sending') : t('requests.send')}
          </button>
        </div>
      </Sheet>
    </>
  );
}
