'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Eye, EyeOff, MapPin, Plus, Trash2 } from 'lucide-react';
import { Field, ImageListField, inputCls, NullableNumber, SaveBar, textareaCls, useGuestAppSection } from './shared';
import { PLACE_CATEGORIES, type Place, type PlaceCategory } from '@/lib/stay/settings';

const CATEGORY_LABEL: Record<PlaceCategory, string> = { sightseeing: 'Sightseeing', food: 'Food & cafés', shopping: 'Shopping', essentials: 'Essentials (ATM, pharmacy, hospital)' };

const blank = (sortOrder: number): Place => ({
  id: `place-${crypto.randomUUID().slice(0, 8)}`,
  name: '',
  category: 'sightseeing',
  photos: [],
  description: '',
  lat: null,
  lng: null,
  distanceNote: '',
  bestTime: '',
  published: false,
  sortOrder,
});

/** "27.0414, 88.2627" pasted from Google Maps → both coordinates. */
function parsePair(text: string): [number, number] | null {
  const m = text.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/**
 * Admin → Guest app → Explore places. Guests see only published places, by sort order.
 * Starter drafts (name and category only) are there for the owner to complete.
 */
export default function AdminPlaces() {
  const { draft, setDraft, error, saving, dirty, save, reset } = useGuestAppSection<{ places: Place[] }>('places');
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  if (error) return <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>;
  if (!draft) return <div className="h-40 animate-pulse rounded-3xl bg-sand-100" aria-hidden />;

  const places = [...draft.places].sort((a, b) => a.sortOrder - b.sortOrder);
  const set = (id: string, patch: Partial<Place>) => setDraft({ places: draft.places.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const move = (index: number, dir: -1 | 1) => {
    const order = places.map((p) => p.id);
    const j = index + dir;
    if (j < 0 || j >= order.length) return;
    [order[index], order[j]] = [order[j], order[index]];
    setDraft({ places: draft.places.map((p) => ({ ...p, sortOrder: order.indexOf(p.id) })) });
  };
  const add = () => {
    const p = blank(places.length);
    setDraft({ places: [...draft.places, p] });
    setOpenId(p.id);
  };
  const remove = (id: string) => {
    setDraft({ places: draft.places.filter((p) => p.id !== id) });
    setConfirmDelete(null);
  };
  const incomplete = (p: Place) => !p.description || p.lat === null || p.lng === null || !p.distanceNote;

  return (
    <section className="space-y-4" aria-labelledby="ga-places">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 id="ga-places" className="font-serif text-lg font-bold text-forest-950">
            Explore places
          </h3>
          <p className="text-xs text-forest-600">Guests see published places in the Explore tab. Use your own photos only.</p>
        </div>
        <button type="button" onClick={add} className="flex min-h-[40px] items-center gap-1 rounded-xl bg-forest-900 px-3 text-xs font-bold text-white">
          <Plus className="h-4 w-4" /> Add place
        </button>
      </div>

      <ul className="space-y-2">
        {places.map((p, i) => {
          const open = openId === p.id;
          return (
            <li key={p.id} className="rounded-2xl border border-sand-200 bg-white">
              <div className="flex flex-wrap items-center gap-2 p-3">
                <button type="button" onClick={() => setOpenId(open ? null : p.id)} className="flex min-h-[40px] flex-1 items-center gap-2 text-left" aria-expanded={open}>
                  {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                  <MapPin className="h-4 w-4 shrink-0 text-[#C5A059]" />
                  <span className="text-sm font-bold text-forest-950">{p.name || 'Untitled place'}</span>
                  <span className="text-[11px] text-forest-600">{CATEGORY_LABEL[p.category].split(' (')[0]}</span>
                  {incomplete(p) && <span className="rounded-full bg-amber-100 px-2 text-[10px] font-bold text-amber-900">needs details</span>}
                </button>
                <button
                  type="button"
                  onClick={() => set(p.id, { published: !p.published })}
                  className={`flex min-h-[36px] items-center gap-1 rounded-lg border px-2 text-[11px] font-bold ${p.published ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-sand-300 text-forest-700'}`}
                  aria-pressed={p.published}
                >
                  {p.published ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />} {p.published ? 'Published' : 'Draft'}
                </button>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${p.name} up`} className="flex h-9 w-9 items-center justify-center rounded-lg border border-sand-300 disabled:opacity-30">
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === places.length - 1} aria-label={`Move ${p.name} down`} className="flex h-9 w-9 items-center justify-center rounded-lg border border-sand-300 disabled:opacity-30">
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
              {open && (
                <div className="grid gap-3 border-t border-sand-100 p-3 sm:grid-cols-2">
                  <Field label="Name" htmlFor={`pl-name-${p.id}`}>
                    <input id={`pl-name-${p.id}`} className={inputCls} maxLength={80} value={p.name} onChange={(e) => set(p.id, { name: e.target.value })} />
                  </Field>
                  <Field label="Category" htmlFor={`pl-cat-${p.id}`}>
                    <select id={`pl-cat-${p.id}`} className={inputCls} value={p.category} onChange={(e) => set(p.id, { category: e.target.value as PlaceCategory })}>
                      {PLACE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABEL[c]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="sm:col-span-2">
                    <ImageListField label="Photos" hint="Your own photos. The first one is the card photo." value={p.photos} onChange={(photos) => set(p.id, { photos })} />
                  </div>
                  <div className="sm:col-span-2">
                    <Field label="Description" htmlFor={`pl-desc-${p.id}`} hint="Short paragraphs. **bold** and - bullet lines work.">
                      <textarea id={`pl-desc-${p.id}`} rows={4} maxLength={1500} className={textareaCls} value={p.description} onChange={(e) => set(p.id, { description: e.target.value })} />
                    </Field>
                  </div>
                  <Field label="Latitude" htmlFor={`pl-lat-${p.id}`} hint="Tip: paste “27.0414, 88.2627” from Google Maps into either box.">
                    <NullableNumber
                      id={`pl-lat-${p.id}`}
                      value={p.lat}
                      placeholder="27.0414"
                      onChange={(lat) => set(p.id, { lat })}
                    />
                  </Field>
                  <Field label="Longitude" htmlFor={`pl-lng-${p.id}`}>
                    <NullableNumber id={`pl-lng-${p.id}`} value={p.lng} placeholder="88.2627" onChange={(lng) => set(p.id, { lng })} />
                  </Field>
                  <div className="sm:col-span-2 -mt-1">
                    <input
                      aria-label="Paste coordinates"
                      placeholder="Or paste coordinates here: 27.0414, 88.2627"
                      className={inputCls}
                      onChange={(e) => {
                        const pair = parsePair(e.target.value);
                        if (pair) {
                          set(p.id, { lat: pair[0], lng: pair[1] });
                          e.target.value = '';
                        }
                      }}
                    />
                  </div>
                  <Field label="Distance note (from the property)" htmlFor={`pl-dist-${p.id}`} hint="e.g. 4 km · about 15 minutes by car">
                    <input id={`pl-dist-${p.id}`} className={inputCls} maxLength={120} value={p.distanceNote} onChange={(e) => set(p.id, { distanceNote: e.target.value })} />
                  </Field>
                  <Field label="Best time to visit" htmlFor={`pl-best-${p.id}`} hint="e.g. Sunrise, clear mornings Oct–Mar">
                    <input id={`pl-best-${p.id}`} className={inputCls} maxLength={120} value={p.bestTime} onChange={(e) => set(p.id, { bestTime: e.target.value })} />
                  </Field>
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    <label className="flex min-h-[40px] items-center gap-2 text-sm font-semibold text-forest-900">
                      <input type="checkbox" checked={p.published} onChange={(e) => set(p.id, { published: e.target.checked })} className="h-4 w-4" />
                      Published (guests can see it)
                    </label>
                    <span className="ml-auto" />
                    {confirmDelete === p.id ? (
                      <>
                        <span className="text-xs text-rose-800">Delete this place?</span>
                        <button type="button" onClick={() => remove(p.id)} className="min-h-[40px] rounded-xl bg-rose-600 px-3 text-xs font-bold text-white">
                          Delete
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="min-h-[40px] rounded-xl border border-sand-300 px-3 text-xs font-bold">
                          Keep
                        </button>
                      </>
                    ) : (
                      <button type="button" onClick={() => setConfirmDelete(p.id)} className="flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-200 px-3 text-xs font-bold text-rose-700">
                        <Trash2 className="h-4 w-4" /> Delete
                      </button>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {places.length === 0 && <p className="text-sm text-forest-600">No places yet. Add one to start your local guide.</p>}
      <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} onReset={reset} />
    </section>
  );
}
