'use client';

import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Field, inputCls, SaveBar, useGuestAppSection } from './shared';
import type { WifiNetwork } from '@/lib/stay/settings';

/** Admin only: Wi-Fi networks guests see from arrival day while their stay is active. */
export default function AdminWifi() {
  const { draft, setDraft, error, saving, dirty, save, reset } = useGuestAppSection<{ networks: WifiNetwork[] }>('wifi');
  const [shown, setShown] = useState<string[]>([]);
  if (error) return <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>;
  if (!draft) return <div className="h-32 animate-pulse rounded-3xl bg-sand-100" aria-hidden />;
  const nets = draft.networks;
  const set = (networks: WifiNetwork[]) => setDraft({ networks });
  return (
    <section className="space-y-3 rounded-3xl border border-[#E5DEC9] bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg font-bold text-forest-950">Wi-Fi</h3>
          <p className="text-xs text-forest-600">Only admins can see or change these. Guests see them from the arrival day while they stay.</p>
        </div>
        <button
          type="button"
          disabled={nets.length >= 6}
          onClick={() => set([...nets, { id: `wifi-${crypto.randomUUID().slice(0, 8)}`, name: '', password: '', note: '' }])}
          className="flex min-h-[40px] items-center gap-1 rounded-xl bg-forest-900 px-3 text-xs font-bold text-white disabled:opacity-40"
        >
          <Plus className="h-4 w-4" /> Add network
        </button>
      </div>
      {nets.length === 0 && <p className="text-sm text-forest-600">No networks yet. Guests are told to ask the front desk.</p>}
      <ul className="space-y-2">
        {nets.map((n, i) => {
          const patch = (p: Partial<WifiNetwork>) => set(nets.map((x, j) => (j === i ? { ...x, ...p } : x)));
          const visible = shown.includes(n.id);
          return (
            <li key={n.id} className="grid gap-2 rounded-2xl border border-sand-200 p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
              <Field label="Network name" htmlFor={`wf-n-${n.id}`}>
                <input id={`wf-n-${n.id}`} className={inputCls} value={n.name} maxLength={64} onChange={(e) => patch({ name: e.target.value })} autoComplete="off" />
              </Field>
              <Field label="Password" htmlFor={`wf-p-${n.id}`}>
                <div className="flex gap-1">
                  <input id={`wf-p-${n.id}`} type={visible ? 'text' : 'password'} className={inputCls} value={n.password} maxLength={64} onChange={(e) => patch({ password: e.target.value })} autoComplete="new-password" />
                  <button type="button" onClick={() => setShown((s) => (visible ? s.filter((x) => x !== n.id) : [...s, n.id]))} className="flex w-10 items-center justify-center rounded-xl border border-sand-300" aria-label={visible ? 'Hide password' : 'Show password'}>
                    {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
              <Field label="Note (optional)" htmlFor={`wf-x-${n.id}`}>
                <input id={`wf-x-${n.id}`} className={inputCls} value={n.note} maxLength={120} placeholder="e.g. best signal on floor 1" onChange={(e) => patch({ note: e.target.value })} />
              </Field>
              <button type="button" onClick={() => set(nets.filter((_, j) => j !== i))} className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 text-rose-700" aria-label="Remove network">
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          );
        })}
      </ul>
      <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} onReset={reset} />
    </section>
  );
}
