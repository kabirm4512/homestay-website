'use client';

import { useEffect, useState } from 'react';
import { Car, ChevronDown, ChevronRight, Gift, Smartphone } from 'lucide-react';
import { Field, ImageListField, inputCls, SaveBar, textareaCls, useGuestAppSection } from './shared';
import { CELEBRATION_OPTIONS } from '@/lib/celebrations';
import { rideDateRule } from '@/lib/stay/offers';
import { DEFAULT_CELEBRATION_PRESENTATION, OfferPresentation, OffersSettings, RideDateRule, RidePresentation } from '@/lib/stay/settings';
import type { TransferRoute } from '@/types/crm';

const TIERS = [
  ['wagonr', 'Hatchback (WagonR)'],
  ['sedan', 'Sedan'],
  ['suv', 'SUV'],
] as const;
const RULE_LABEL: Record<RideDateRule, string> = { arrival_day: 'Arrival day (pickup)', departure_day: 'Departure day (drop)', during_stay: 'Any day of the stay' };
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** "18:00, 19:30" ⇄ ['18:00', '19:30'] (kept as typed until it parses). */
function SlotsField({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => setText((t) => (t.split(/[,\s]+/).filter(Boolean).join(',') === value.join(',') ? t : value.join(', '))), [value]);
  return (
    <input
      id={id}
      className={inputCls}
      value={text}
      placeholder="18:00, 19:00, 20:00"
      onChange={(e) => {
        setText(e.target.value);
        const slots = e.target.value
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter((s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s));
        onChange(Array.from(new Set(slots)).sort());
      }}
    />
  );
}

function PresentationFields({
  id,
  p,
  onChange,
  withPrice,
}: {
  id: string;
  p: OfferPresentation | (RidePresentation & { originalPrice?: null; maxQuantity?: number });
  onChange: (patch: Partial<OfferPresentation & RidePresentation>) => void;
  withPrice: boolean;
}) {
  return (
    <div className="grid gap-3 border-t border-sand-100 p-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <ImageListField label="Images" hint="Your own photos; several make a carousel on the detail page." value={p.images} onChange={(images) => onChange({ images })} />
      </div>
      <Field label="Description" htmlFor={`${id}-desc`}>
        <textarea id={`${id}-desc`} rows={3} maxLength={1000} className={textareaCls} value={p.description} onChange={(e) => onChange({ description: e.target.value })} />
      </Field>
      <Field label="Terms" htmlFor={`${id}-terms`}>
        <textarea id={`${id}-terms`} rows={3} maxLength={1000} className={textareaCls} value={p.terms} onChange={(e) => onChange({ terms: e.target.value })} />
      </Field>
      <Field label="Time slots" htmlFor={`${id}-slots`} hint="The times guests can pick, comma separated (24-hour).">
        <SlotsField id={`${id}-slots`} value={p.timeSlots} onChange={(timeSlots) => onChange({ timeSlots })} />
      </Field>
      <Field label="Lead time (hours)" htmlFor={`${id}-lead`} hint="How far ahead it must be booked.">
        <input id={`${id}-lead`} type="number" min={0} max={240} className={inputCls} value={p.leadHours} onChange={(e) => onChange({ leadHours: Math.max(0, Math.min(240, Number(e.target.value) || 0)) })} />
      </Field>
      {withPrice && (
        <>
          <Field label="Original price (shown crossed out)" htmlFor={`${id}-orig`} hint="Display only: guests are always charged the catalogue price.">
            <input
              id={`${id}-orig`}
              type="number"
              min={0}
              className={inputCls}
              value={p.originalPrice ?? ''}
              onChange={(e) => onChange({ originalPrice: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value) || 0)) || null })}
            />
          </Field>
          <Field label="Most per booking" htmlFor={`${id}-qty`}>
            <input id={`${id}-qty`} type="number" min={1} max={5} className={inputCls} value={p.maxQuantity ?? 1} onChange={(e) => onChange({ maxQuantity: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })} />
          </Field>
        </>
      )}
    </div>
  );
}

/**
 * Dine-in Menu & Add-ons → how celebrations and cabs appear in the guest app: images,
 * description, terms, original price, time slots, lead time, published and order. Prices and
 * routes stay where they are (the catalogue); this only changes how they are shown and booked.
 */
export default function AdminOffersPresentation() {
  const { draft, setDraft, error, saving, dirty, save, reset } = useGuestAppSection<OffersSettings>('offers');
  const [routes, setRoutes] = useState<TransferRoute[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/addons', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setRoutes(j?.data?.transferRoutes || []))
      .catch(() => setRoutes([]));
  }, []);
  if (error) return <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>;
  if (!draft) return <div className="h-32 animate-pulse rounded-3xl bg-sand-100" aria-hidden />;

  const celebration = (id: string, i: number): OfferPresentation => draft.celebrations[id] || { ...DEFAULT_CELEBRATION_PRESENTATION, sortOrder: i };
  const setCelebration = (id: string, i: number, patch: Partial<OfferPresentation>) =>
    setDraft({ ...draft, celebrations: { ...draft.celebrations, [id]: { ...celebration(id, i), ...patch } } });
  const setRide = (tier: (typeof TIERS)[number][0], patch: Partial<RidePresentation>) => setDraft({ ...draft, rides: { ...draft.rides, [tier]: { ...draft.rides[tier], ...patch } } });
  const head = (key: string, Icon: typeof Gift, title: string, sub: string, published: boolean, onPublished: (v: boolean) => void, sortOrder: number, onSort: (v: number) => void) => (
    <div className="flex flex-wrap items-center gap-2 p-3">
      <button type="button" onClick={() => setOpen(open === key ? null : key)} className="flex min-h-[40px] flex-1 items-center gap-2 text-left" aria-expanded={open === key}>
        {open === key ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <Icon className="h-4 w-4 text-[#C5A059]" />
        <span className="text-sm font-bold text-forest-950">{title}</span>
        <span className="text-xs text-forest-600">{sub}</span>
      </button>
      <label className="flex min-h-[36px] items-center gap-1.5 text-xs font-bold">
        <input type="checkbox" checked={published} onChange={(e) => onPublished(e.target.checked)} /> Published
      </label>
      <label className="flex items-center gap-1 text-xs">
        Order
        <input type="number" min={0} max={999} value={sortOrder} onChange={(e) => onSort(Math.max(0, Math.min(999, Number(e.target.value) || 0)))} className="w-16 min-h-[36px] rounded-lg border border-sand-300 px-2" />
      </label>
    </div>
  );

  return (
    <section className="mt-6 space-y-3 rounded-3xl border border-[#E5DEC9] bg-white p-5 shadow-xs" aria-labelledby="ga-offers">
      <div>
        <h3 id="ga-offers" className="flex items-center gap-2 font-serif text-lg font-bold text-[#142820]">
          <Smartphone className="h-5 w-5 text-[#C5A059]" /> Guest app: celebrations and cabs
        </h3>
        <p className="text-xs text-forest-600">How these add-ons appear and can be booked in the guest app. Prices and routes are unchanged: they come from the catalogue.</p>
      </div>

      <h4 className="pt-2 text-xs font-bold uppercase tracking-wider text-forest-600">Celebrations</h4>
      <ul className="space-y-2">
        {CELEBRATION_OPTIONS.map((c, i) => {
          const p = celebration(c.id, i);
          return (
            <li key={c.id} className="rounded-2xl border border-sand-200">
              {head(`cel-${c.id}`, Gift, c.title, inr(c.price), p.published, (published) => setCelebration(c.id, i, { published }), p.sortOrder, (sortOrder) => setCelebration(c.id, i, { sortOrder }))}
              {open === `cel-${c.id}` && <PresentationFields id={`cel-${c.id}`} p={p} withPrice onChange={(patch) => setCelebration(c.id, i, patch)} />}
            </li>
          );
        })}
      </ul>

      <h4 className="pt-2 text-xs font-bold uppercase tracking-wider text-forest-600">Cabs by vehicle</h4>
      <ul className="space-y-2">
        {TIERS.map(([tier, name]) => {
          const p = draft.rides[tier];
          return (
            <li key={tier} className="rounded-2xl border border-sand-200">
              {head(`ride-${tier}`, Car, p.label || name, 'routes and prices from Transfers', p.published, (published) => setRide(tier, { published }), p.sortOrder, (sortOrder) => setRide(tier, { sortOrder }))}
              {open === `ride-${tier}` && (
                <>
                  <div className="px-3 pb-1">
                    <Field label="Name shown to guests (optional)" htmlFor={`ride-${tier}-label`} hint="Empty = Hatchback / Sedan / SUV in the guest's language.">
                      <input id={`ride-${tier}-label`} className={inputCls} maxLength={40} value={p.label} onChange={(e) => setRide(tier, { label: e.target.value })} />
                    </Field>
                  </div>
                  <PresentationFields id={`ride-${tier}`} p={p} withPrice={false} onChange={(patch) => setRide(tier, patch)} />
                </>
              )}
            </li>
          );
        })}
      </ul>

      <h4 className="pt-2 text-xs font-bold uppercase tracking-wider text-forest-600">Which day each route can be booked for</h4>
      <p className="text-xs text-forest-600">Pickups are on the arrival day, drops on the departure day. “Automatic” works it out from the route’s origin and destination.</p>
      <ul className="divide-y divide-sand-100 rounded-2xl border border-sand-200">
        {routes.map((r) => {
          const explicit = draft.routes[r.id]?.dateRule;
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 font-semibold">{r.title}</span>
              <select
                aria-label={`${r.title}: day`}
                className={`${inputCls} max-w-[260px]`}
                value={explicit || ''}
                onChange={(e) => {
                  const routesNext = { ...draft.routes };
                  if (e.target.value) routesNext[r.id] = { dateRule: e.target.value as RideDateRule };
                  else delete routesNext[r.id];
                  setDraft({ ...draft, routes: routesNext });
                }}
              >
                <option value="">Automatic: {RULE_LABEL[rideDateRule(r)]}</option>
                {(Object.keys(RULE_LABEL) as RideDateRule[]).map((k) => (
                  <option key={k} value={k}>
                    {RULE_LABEL[k]}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
        {routes.length === 0 && <li className="px-3 py-2 text-xs text-forest-600">Loading routes…</li>}
      </ul>
      <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} onReset={reset} />
    </section>
  );
}
