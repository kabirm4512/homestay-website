'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Gift, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import { adminRequestJson } from '@/lib/admin-api';
import { ADDON_KIND_LABEL, ADDON_KINDS, ADDON_UNIT_LABEL, ADDON_UNITS, AddonKind, AddonUnit, CatalogAddon } from '@/lib/addon-catalog';
import { Field, ImageListField, inputCls, SaveBar, SlotsField, textareaCls } from './guest-app/shared';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const blank = (sortOrder: number): CatalogAddon => ({
  id: '',
  title: '',
  kind: 'room_extra',
  price: 0,
  unit: 'per_item',
  description: '',
  terms: '',
  images: [],
  originalPrice: null,
  timeSlots: [],
  leadHours: 6,
  maxQuantity: 1,
  published: false,
  guestBookable: true,
  sortOrder,
});

/**
 * Dine-in Menu & Add-ons → Add-ons: the catalogue of celebrations, room extras (the room heater
 * per night), experiences and other paid extras. Guests book the published, guest-bookable ones
 * in the guest app (a manager approves); the desk adds any published one to a bill.
 * Admins edit; managers can look.
 */
export default function AddonCatalogEditor() {
  const { showToast, currentUser, role } = useCRM();
  const isAdmin = (currentUser?.role || role) === 'admin';
  const [saved, setSaved] = useState<CatalogAddon[] | null>(null);
  const [draft, setDraft] = useState<CatalogAddon[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/addon-catalog', { cache: 'no-store', credentials: 'same-origin' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not load the add-ons.');
      setSaved(json.items);
      setDraft(json.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the add-ons.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error)
    return (
      <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        {error}{' '}
        <button type="button" className="font-bold underline" onClick={() => void load()}>
          Try again
        </button>
      </p>
    );
  if (!draft) return <div className="h-40 animate-pulse rounded-3xl bg-sand-100" aria-hidden />;

  const set = (i: number, patch: Partial<CatalogAddon>) => setDraft(draft.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= draft.length) return;
    const next = [...draft];
    [next[i], next[j]] = [next[j], next[i]];
    setDraft(next.map((a, k) => ({ ...a, sortOrder: k })));
    setOpen(open === i ? j : open === j ? i : open);
  };
  const problem = draft.find((a) => !a.title.trim()) ? 'Every add-on needs a name.' : '';
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);

  const save = async () => {
    if (problem) {
      showToast(problem, 'error');
      return;
    }
    setSaving(true);
    const r = await adminRequestJson<{ items: CatalogAddon[] }>('/api/addon-catalog', {
      method: 'PUT',
      body: { items: draft.map((a, i) => ({ ...a, sortOrder: i })) },
    });
    setSaving(false);
    if (!r.ok || !r.data) {
      showToast(r.error || 'Could not save the add-ons.', 'error');
      return;
    }
    setSaved(r.data.items);
    setDraft(r.data.items);
    setOpen(null);
    showToast('Add-ons saved. Guests and the desk see them now.');
  };

  return (
    <section className="space-y-4 rounded-3xl border border-sand-200 bg-white p-5 sm:p-6 shadow-sm" aria-labelledby="addon-catalog">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="addon-catalog" className="flex items-center gap-2 font-serif text-lg font-bold text-forest-950">
            <Sparkles className="h-5 w-5 text-[#C5A059]" /> Add-ons catalogue
          </h3>
          <p className="max-w-2xl text-xs text-forest-600">
            Celebrations, room extras (like the room heater per night), experiences and other paid extras. Guests book the published, guest-bookable ones in the guest app and a manager approves them;
            the desk can add any published one to a bill. The price is what is charged (GST is added on the bill by your GST settings). Changing a price does not change bills already raised.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setDraft([...draft, blank(draft.length)]);
              setOpen(draft.length);
            }}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-forest-900 px-4 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" /> New add-on
          </button>
        )}
      </div>
      {!isAdmin && <p className="rounded-xl bg-sand-50 p-3 text-xs text-forest-700">Only an admin can change the add-ons. You can add them to a guest’s bill from the booking.</p>}

      <ul className="space-y-2">
        {draft.map((a, i) => {
          const Icon = a.kind === 'celebration' ? Gift : Sparkles;
          const idBase = `addon-${i}`;
          return (
            <li key={`${a.id || 'new'}-${i}`} className={`rounded-2xl border ${a.published ? 'border-sand-200' : 'border-dashed border-sand-300 bg-sand-50/60'}`}>
              <div className="flex flex-wrap items-center gap-2 p-3">
                <button type="button" onClick={() => setOpen(open === i ? null : i)} className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open === i}>
                  {open === i ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                  <Icon className="h-4 w-4 shrink-0 text-[#C5A059]" />
                  <span className="truncate text-sm font-bold text-forest-950">{a.title || 'New add-on'}</span>
                  <span className="whitespace-nowrap text-xs text-forest-600">
                    {inr(a.price)}
                    {a.unit !== 'per_item' ? ` ${ADDON_UNIT_LABEL[a.unit]}` : ''} · {ADDON_KIND_LABEL[a.kind]}
                  </span>
                  {!a.published && <span className="rounded-full bg-sand-200 px-2 py-0.5 text-[10px] font-bold uppercase text-forest-700">Hidden</span>}
                  {a.published && !a.guestBookable && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-800">Desk only</span>}
                </button>
                {isAdmin && (
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-sand-200 disabled:opacity-30">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button type="button" aria-label="Move down" disabled={i === draft.length - 1} onClick={() => move(i, 1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-sand-200 disabled:opacity-30">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    {confirmRemove === i ? (
                      <span className="flex items-center gap-1 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setDraft(draft.filter((_, j) => j !== i));
                            setConfirmRemove(null);
                            setOpen(null);
                          }}
                          className="min-h-[36px] rounded-lg bg-rose-600 px-2 font-bold text-white"
                        >
                          Remove
                        </button>
                        <button type="button" onClick={() => setConfirmRemove(null)} className="min-h-[36px] rounded-lg border border-sand-300 px-2 font-bold">
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button type="button" aria-label={`Remove ${a.title || 'add-on'}`} onClick={() => setConfirmRemove(i)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-sand-200 text-rose-700">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
              {open === i && (
                <fieldset disabled={!isAdmin} className="grid gap-3 border-t border-sand-100 p-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="sm:col-span-2">
                    <Field label="Name" htmlFor={`${idBase}-title`}>
                      <input id={`${idBase}-title`} className={inputCls} maxLength={80} value={a.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="e.g. Room heater" />
                    </Field>
                  </div>
                  <Field label="Type" htmlFor={`${idBase}-kind`}>
                    <select id={`${idBase}-kind`} className={inputCls} value={a.kind} onChange={(e) => set(i, { kind: e.target.value as AddonKind })}>
                      {ADDON_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {ADDON_KIND_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Charged" htmlFor={`${idBase}-unit`} hint={a.unit === 'per_night' ? 'Guests choose the nights; the desk enters how many.' : undefined}>
                    <select id={`${idBase}-unit`} className={inputCls} value={a.unit} onChange={(e) => set(i, { unit: e.target.value as AddonUnit, ...(e.target.value === 'per_night' ? { timeSlots: [] } : {}) })}>
                      {ADDON_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {ADDON_UNIT_LABEL[u]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Price (₹)" htmlFor={`${idBase}-price`}>
                    <input id={`${idBase}-price`} type="number" min={0} max={200000} className={inputCls} value={a.price} onChange={(e) => set(i, { price: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                  </Field>
                  <Field label="Was (₹, optional)" htmlFor={`${idBase}-orig`} hint="Shown crossed out; must be higher.">
                    <input
                      id={`${idBase}-orig`}
                      type="number"
                      min={0}
                      className={inputCls}
                      value={a.originalPrice ?? ''}
                      onChange={(e) => set(i, { originalPrice: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                    />
                  </Field>
                  {a.unit !== 'per_night' && (
                    <Field label="Most per booking" htmlFor={`${idBase}-max`}>
                      <input id={`${idBase}-max`} type="number" min={1} max={20} className={inputCls} value={a.maxQuantity} onChange={(e) => set(i, { maxQuantity: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} />
                    </Field>
                  )}
                  <Field label="Notice needed (hours)" htmlFor={`${idBase}-lead`}>
                    <input id={`${idBase}-lead`} type="number" min={0} max={240} className={inputCls} value={a.leadHours} onChange={(e) => set(i, { leadHours: Math.max(0, Math.min(240, Number(e.target.value) || 0)) })} />
                  </Field>
                  {a.unit !== 'per_night' && (
                    <div className="sm:col-span-2">
                      <Field label="Times guests can pick" htmlFor={`${idBase}-slots`} hint="24-hour times, e.g. 18:00, 19:00. Empty = no time choice.">
                        <SlotsField id={`${idBase}-slots`} value={a.timeSlots} onChange={(timeSlots) => set(i, { timeSlots })} />
                      </Field>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
                    <label className="flex min-h-[36px] items-center gap-1.5 text-xs font-bold">
                      <input type="checkbox" checked={a.published} onChange={(e) => set(i, { published: e.target.checked })} /> Published (offered at all)
                    </label>
                    <label className="flex min-h-[36px] items-center gap-1.5 text-xs font-bold">
                      <input type="checkbox" checked={a.guestBookable} onChange={(e) => set(i, { guestBookable: e.target.checked })} /> Guests can book it in the guest app
                    </label>
                  </div>
                  <div className="sm:col-span-2">
                    <Field label="Description" htmlFor={`${idBase}-desc`}>
                      <textarea id={`${idBase}-desc`} rows={3} maxLength={1000} className={textareaCls} value={a.description} onChange={(e) => set(i, { description: e.target.value })} />
                    </Field>
                  </div>
                  <div className="sm:col-span-2">
                    <Field label="Terms" htmlFor={`${idBase}-terms`}>
                      <textarea id={`${idBase}-terms`} rows={3} maxLength={1000} className={textareaCls} value={a.terms} onChange={(e) => set(i, { terms: e.target.value })} />
                    </Field>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4">
                    <ImageListField label="Photos" hint="Your own photos; the first is the card picture." value={a.images} onChange={(images) => set(i, { images })} />
                  </div>
                </fieldset>
              )}
            </li>
          );
        })}
        {draft.length === 0 && <li className="rounded-2xl border border-dashed border-sand-300 p-4 text-center text-sm text-forest-600">No add-ons yet.</li>}
      </ul>
      {isAdmin && <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} onReset={() => setDraft(saved)} />}
    </section>
  );
}
