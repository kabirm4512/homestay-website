'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Field, ImageListField, inputCls, NullableNumber, textareaCls } from './shared';
import en from '@/lib/stay/i18n/en.json';
import {
  ACTION_SHEETS,
  DEFAULT_QUICK_ACTIONS,
  DEFAULT_REQUEST_TYPES,
  GuestAppSettings,
  HouseRuleSection,
  PHASES_FOR_ACTIONS,
  QUICK_ACTION_ICONS,
  QuickAction,
  QuickActionType,
  REQUEST_GROUPS,
  REQUEST_ICONS,
  ServiceRequestType,
  WEEKDAYS,
} from '@/lib/stay/settings';
import type { MenuItem } from '@/types/crm';

type Props = { value: GuestAppSettings; onChange: (next: GuestAppSettings) => void };
const dict = en as Record<string, string>;
const PHASE_LABEL: Record<string, string> = { pre_arrival: 'Before arrival', arrival_day: 'Arrival day', in_house: 'Checked in', departed: 'After departure' };
const GROUP_LABEL: Record<string, string> = { housekeeping: 'Housekeeping', maintenance: 'Maintenance', front_desk: 'Front desk' };
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const move = <T,>(list: T[], i: number, dir: -1 | 1): T[] => {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};
const Card = ({ title, hint, children, action }: { title: string; hint?: string; children: React.ReactNode; action?: React.ReactNode }) => (
  <section className="space-y-3 rounded-3xl border border-[#E5DEC9] bg-white p-4 shadow-xs">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="font-serif text-lg font-bold text-forest-950">{title}</h3>
        {hint && <p className="text-xs text-forest-600">{hint}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);
const smallBtn = 'flex h-9 w-9 items-center justify-center rounded-lg border border-sand-300 disabled:opacity-30';

// ------------------------------------------------------------------ Look & Home
export function LookTab({ value, onChange }: Props) {
  const set = (quickActions: QuickAction[]) => onChange({ ...value, quickActions });
  const qa = value.quickActions;
  const patch = (i: number, p: Partial<QuickAction>) => set(qa.map((a, j) => (j === i ? { ...a, ...p } : a)));
  const targetHint = (a: QuickAction) =>
    a.type === 'sheet' ? 'Sheet' : a.type === 'link' ? 'Link (https://… or /page)' : a.type === 'tel' ? 'Phone number' : 'WhatsApp number';
  return (
    <div className="space-y-4">
      <Card title="Hero photo" hint="The large photo at the top of the guest app's Home. Use your own photo; without one, a plain colour band is shown.">
        <ImageListField label="Photo" value={value.heroImage ? [value.heroImage] : []} max={1} onChange={(v) => onChange({ ...value, heroImage: v[0] || '' })} />
      </Card>
      <Card
        title="Quick actions"
        hint="The row of buttons on Home that scrolls sideways. Built-in actions fill in their link from your settings when the target is left empty."
        action={
          <div className="flex gap-2">
            <button type="button" onClick={() => set(DEFAULT_QUICK_ACTIONS)} className="flex min-h-[40px] items-center gap-1 rounded-xl border border-sand-300 px-3 text-xs font-bold">
              <RotateCcw className="h-4 w-4" /> Defaults
            </button>
            <button
              type="button"
              onClick={() => set([...qa, { id: newId('qa'), label: 'New action', icon: 'link', type: 'link', target: '', phases: [...PHASES_FOR_ACTIONS], active: true }])}
              className="flex min-h-[40px] items-center gap-1 rounded-xl bg-forest-900 px-3 text-xs font-bold text-white"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
          </div>
        }
      >
        <ul className="space-y-2">
          {qa.map((a, i) => (
            <li key={a.id} className={`space-y-2 rounded-2xl border p-3 ${a.active ? 'border-sand-200' : 'border-sand-100 bg-sand-50 opacity-80'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-[36px] items-center gap-1.5 text-xs font-bold">
                  <input type="checkbox" checked={a.active} onChange={(e) => patch(i, { active: e.target.checked })} /> Show
                </label>
                <input
                  aria-label="Label"
                  className={`${inputCls} max-w-[220px]`}
                  value={a.label}
                  maxLength={40}
                  placeholder={a.builtin ? dict[`qa.${a.builtin}`] || a.builtin : 'Label'}
                  onChange={(e) => patch(i, { label: e.target.value })}
                />
                {a.builtin && <span className="text-[10px] font-bold uppercase text-forest-500">built-in</span>}
                <span className="ml-auto" />
                <button type="button" className={smallBtn} disabled={i === 0} onClick={() => set(move(qa, i, -1))} aria-label="Move up">
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" className={smallBtn} disabled={i === qa.length - 1} onClick={() => set(move(qa, i, 1))} aria-label="Move down">
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button type="button" className={`${smallBtn} text-rose-700`} onClick={() => set(qa.filter((_, j) => j !== i))} aria-label="Remove">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <select aria-label="Icon" className={inputCls} value={a.icon} onChange={(e) => patch(i, { icon: e.target.value as QuickAction['icon'] })}>
                  {QUICK_ACTION_ICONS.map((ic) => (
                    <option key={ic} value={ic}>
                      Icon: {ic}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Type"
                  className={inputCls}
                  value={a.type}
                  onChange={(e) => {
                    const type = e.target.value as QuickActionType;
                    patch(i, { type, target: type === 'sheet' ? 'contact' : '' });
                  }}
                >
                  <option value="link">Opens a link</option>
                  <option value="sheet">Opens a sheet</option>
                  <option value="tel">Calls a number</option>
                  <option value="whatsapp">Opens WhatsApp</option>
                </select>
                {a.type === 'sheet' ? (
                  <select aria-label="Sheet" className={inputCls} value={a.target} onChange={(e) => patch(i, { target: e.target.value })}>
                    {ACTION_SHEETS.map((s) => (
                      <option key={s} value={s}>
                        Sheet: {s}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input aria-label={targetHint(a)} className={inputCls} value={a.target} maxLength={500} placeholder={a.builtin ? 'From settings' : targetHint(a)} onChange={(e) => patch(i, { target: e.target.value })} />
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                <span className="font-semibold text-forest-700">Shown:</span>
                {PHASES_FOR_ACTIONS.map((p) => (
                  <label key={p} className="flex min-h-[28px] items-center gap-1">
                    <input type="checkbox" checked={a.phases.includes(p)} onChange={(e) => patch(i, { phases: e.target.checked ? [...a.phases, p] : a.phases.filter((x) => x !== p) })} />
                    {PHASE_LABEL[p]}
                  </label>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ House rules & online check-in
export function RulesTab({ value, onChange }: Props) {
  const rules = value.houseRules;
  const set = (houseRules: HouseRuleSection[]) => onChange({ ...value, houseRules });
  return (
    <div className="space-y-4">
      <Card
        title="House rules"
        hint="Short sections. The Rules button is hidden while there are none. In the text: blank line = new paragraph, “- ” = bullet, **bold**."
        action={
          <button type="button" onClick={() => set([...rules, { id: newId('rule'), title: '', body: '' }])} className="flex min-h-[40px] items-center gap-1 rounded-xl bg-forest-900 px-3 text-xs font-bold text-white">
            <Plus className="h-4 w-4" /> Add section
          </button>
        }
      >
        {rules.length === 0 && <p className="text-sm text-forest-600">No house rules yet.</p>}
        <ul className="space-y-2">
          {rules.map((r, i) => (
            <li key={r.id} className="space-y-2 rounded-2xl border border-sand-200 p-3">
              <div className="flex gap-2">
                <input aria-label="Section title" className={inputCls} value={r.title} maxLength={80} placeholder="e.g. Quiet hours" onChange={(e) => set(rules.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                <button type="button" className={smallBtn} disabled={i === 0} onClick={() => set(move(rules, i, -1))} aria-label="Move up">
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" className={smallBtn} disabled={i === rules.length - 1} onClick={() => set(move(rules, i, 1))} aria-label="Move down">
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button type="button" className={`${smallBtn} text-rose-700`} onClick={() => set(rules.filter((_, j) => j !== i))} aria-label="Remove">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <textarea aria-label="Section text" rows={4} maxLength={2000} className={textareaCls} value={r.body} onChange={(e) => set(rules.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Online check-in: about the ID" hint="Shown before guests agree and submit: why you collect the ID, who can see it, and how long you keep it. Leave empty to use the app's general wording.">
        <textarea aria-label="ID consent text" rows={7} maxLength={3000} className={textareaCls} value={value.idConsentText} onChange={(e) => onChange({ ...value, idConsentText: e.target.value })} />
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Weather & links
export function LinksTab({ value, onChange }: Props) {
  const links = value.links;
  const setLink = (k: keyof GuestAppSettings['links'], v: string) => onChange({ ...value, links: { ...links, [k]: v } });
  return (
    <div className="space-y-4">
      <Card title="Weather" hint="The property's location for the weather chip on Home (Open-Meteo). Leave empty to hide the chip.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Latitude" htmlFor="ga-lat">
            <NullableNumber id="ga-lat" value={value.weather.lat} placeholder="27.0410" onChange={(lat) => onChange({ ...value, weather: { ...value.weather, lat } })} />
          </Field>
          <Field label="Longitude" htmlFor="ga-lng">
            <NullableNumber id="ga-lng" value={value.weather.lng} placeholder="88.2663" onChange={(lng) => onChange({ ...value, weather: { ...value.weather, lng } })} />
          </Field>
        </div>
      </Card>
      <Card title="Links" hint="Used by the Google review button (shown to every guest after feedback, whatever their rating) and the quick actions.">
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ['googleReviewUrl', 'Google review link', 'https://g.page/r/…/review'],
              ['instagram', 'Instagram', 'https://instagram.com/…'],
              ['facebook', 'Facebook', 'https://facebook.com/…'],
              ['tripadvisor', 'Tripadvisor', 'https://tripadvisor.com/…'],
              ['website', 'Website', '/'],
            ] as const
          ).map(([k, label, ph]) => (
            <Field key={k} label={label} htmlFor={`ga-${k}`}>
              <input id={`ga-${k}`} className={inputCls} value={links[k]} maxLength={500} placeholder={ph} onChange={(e) => setLink(k, e.target.value)} />
            </Field>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Requests
export function RequestsTab({ value, onChange }: Props) {
  const list = value.requestTypes;
  const set = (requestTypes: ServiceRequestType[]) => onChange({ ...value, requestTypes });
  const patch = (i: number, p: Partial<ServiceRequestType>) => set(list.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <Card
      title="Service requests"
      hint="What checked-in guests can ask for (free; staff handle them in Operations). Built-in items are translated; a custom label is shown as you type it."
      action={
        <div className="flex gap-2">
          <button type="button" onClick={() => set(DEFAULT_REQUEST_TYPES)} className="flex min-h-[40px] items-center gap-1 rounded-xl border border-sand-300 px-3 text-xs font-bold">
            <RotateCcw className="h-4 w-4" /> Defaults
          </button>
          <button type="button" onClick={() => set([...list, { id: newId('rq'), label: 'New request', icon: 'bell', group: 'front_desk', active: true }])} className="flex min-h-[40px] items-center gap-1 rounded-xl bg-forest-900 px-3 text-xs font-bold text-white">
            <Plus className="h-4 w-4" /> Add
          </button>
        </div>
      }
    >
      <ul className="space-y-2">
        {list.map((r, i) => (
          <li key={r.id} className={`flex flex-wrap items-center gap-2 rounded-2xl border p-2.5 ${r.active ? 'border-sand-200' : 'border-sand-100 bg-sand-50 opacity-80'}`}>
            <label className="flex min-h-[36px] items-center gap-1.5 text-xs font-bold">
              <input type="checkbox" checked={r.active} onChange={(e) => patch(i, { active: e.target.checked })} /> Show
            </label>
            <input aria-label="Label" className={`${inputCls} max-w-[220px]`} value={r.label} maxLength={50} placeholder={r.builtin ? dict[`rq.${r.builtin}`] || r.builtin : 'Label'} onChange={(e) => patch(i, { label: e.target.value })} />
            <select aria-label="Group" className={`${inputCls} max-w-[160px]`} value={r.group} onChange={(e) => patch(i, { group: e.target.value as ServiceRequestType['group'] })}>
              {REQUEST_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {GROUP_LABEL[g]}
                </option>
              ))}
            </select>
            <select aria-label="Icon" className={`${inputCls} max-w-[150px]`} value={r.icon} onChange={(e) => patch(i, { icon: e.target.value as ServiceRequestType['icon'] })}>
              {REQUEST_ICONS.map((ic) => (
                <option key={ic} value={ic}>
                  Icon: {ic}
                </option>
              ))}
            </select>
            <span className="ml-auto" />
            <button type="button" className={smallBtn} disabled={i === 0} onClick={() => set(move(list, i, -1))} aria-label="Move up">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" className={smallBtn} disabled={i === list.length - 1} onClick={() => set(move(list, i, 1))} aria-label="Move down">
              <ArrowDown className="h-4 w-4" />
            </button>
            {!r.builtin && (
              <button type="button" className={`${smallBtn} text-rose-700`} onClick={() => set(list.filter((_, j) => j !== i))} aria-label="Remove">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ------------------------------------------------------------------ Kitchen
const DAY_LABEL: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

export function KitchenTab({ value, onChange }: Props) {
  const k = value.kitchen;
  const setK = (kitchen: GuestAppSettings['kitchen']) => onChange({ ...value, kitchen });
  const [menu, setMenu] = useState<MenuItem[] | null>(null);
  useEffect(() => {
    fetch('/api/addons', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setMenu(j?.data?.menuItems || []))
      .catch(() => setMenu([]));
  }, []);
  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of menu || []) if (m.categoryId && !seen.has(m.categoryId)) seen.set(m.categoryId, m.categoryName || m.categoryId);
    return Array.from(seen.entries());
  }, [menu]);
  const timeCls = `${inputCls} max-w-[130px]`;
  return (
    <div className="space-y-4">
      <Card title="Kitchen hours" hint="India time. While this is off, guests can order at any time.">
        <label className="flex min-h-[40px] items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={k.enabled} onChange={(e) => setK({ ...k, enabled: e.target.checked })} className="h-4 w-4" />
          Limit ordering to these hours
        </label>
        <ul className={`space-y-1.5 ${k.enabled ? '' : 'opacity-50'}`}>
          {WEEKDAYS.map((w) => {
            const d = k.days[w];
            const setD = (p: Partial<typeof d>) => setK({ ...k, days: { ...k.days, [w]: { ...d, ...p } } });
            return (
              <li key={w} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-24 font-semibold">{DAY_LABEL[w]}</span>
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={d.closed} onChange={(e) => setD({ closed: e.target.checked })} /> Closed
                </label>
                {!d.closed && (
                  <>
                    <input type="time" aria-label={`${DAY_LABEL[w]} opens`} className={timeCls} value={d.open} onChange={(e) => setD({ open: e.target.value })} />
                    <span>to</span>
                    <input type="time" aria-label={`${DAY_LABEL[w]} closes`} className={timeCls} value={d.close} onChange={(e) => setD({ close: e.target.value })} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={() => setK({ ...k, days: Object.fromEntries(WEEKDAYS.map((w) => [w, { ...k.days.mon }])) as typeof k.days })}
          className="min-h-[36px] text-xs font-bold underline"
        >
          Copy Monday to every day
        </button>
      </Card>
      <Card title="Serving times by menu category" hint="e.g. Breakfast 07:30–10:30. Leave both empty for “whenever the kitchen is open”. Items outside their time show “Available 7:30–10:30”.">
        {categories.length === 0 && <p className="text-sm text-forest-600">{menu === null ? 'Loading the menu categories…' : 'No menu categories yet.'}</p>}
        <ul className="space-y-1.5">
          {categories.map(([id, name]) => {
            const win = k.categories[id] || { from: '', to: '' };
            const setWin = (p: Partial<typeof win>) => {
              const next = { ...win, ...p };
              const cats = { ...k.categories };
              if (next.from || next.to) cats[id] = next;
              else delete cats[id];
              setK({ ...k, categories: cats });
            };
            return (
              <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-40 font-semibold">{name}</span>
                <input type="time" aria-label={`${name} from`} className={timeCls} value={win.from} onChange={(e) => setWin({ from: e.target.value })} />
                <span>to</span>
                <input type="time" aria-label={`${name} to`} className={timeCls} value={win.to} onChange={(e) => setWin({ to: e.target.value })} />
                {(win.from || win.to) && (
                  <button type="button" onClick={() => setWin({ from: '', to: '' })} className="text-xs font-bold underline">
                    Clear
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
