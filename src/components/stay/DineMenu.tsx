'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ListTree, Minus, Plus, Search, ShoppingBag } from 'lucide-react';
import Sheet from './Sheet';
import DietBadge from './DietBadge';
import { useLang, useT } from './I18n';
import { useCart } from '@/lib/stay/cart';
import { formatClock, inr } from '@/lib/stay/format';
import type { StayMenuCategory } from '@/lib/server/stay/menu';

export interface KitchenStrip {
  enabled: boolean;
  todayKey: string;
  openNow: boolean;
  days: { key: string; label: string; closed: boolean; open: string; close: string }[];
}

const DIETS = ['veg', 'non_veg', 'egg', 'vegan'] as const;

/**
 * Dine: kitchen hours by weekday, search and diet filters, categories that fold away, an Add
 * button that becomes a stepper, a floating "Menu" button to jump to a category and the cart
 * bar. The space for the cart bar is always kept, so nothing jumps when it appears.
 */
export default function DineMenu({
  categories,
  kitchen,
  canOrder,
  cartKey,
}: {
  categories: StayMenuCategory[];
  kitchen: KitchenStrip;
  canOrder: boolean;
  cartKey: string;
}) {
  const t = useT();
  const lang = useLang();
  const { items: cart, setQty } = useCart(cartKey);
  const [day, setDay] = useState(kitchen.todayKey);
  const [query, setQuery] = useState('');
  const [diet, setDiet] = useState<(typeof DIETS)[number] | null>(null);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [jumpOpen, setJumpOpen] = useState(false);

  const tagged = useMemo(() => new Set(categories.flatMap((c) => c.items.map((i) => i.diet).filter(Boolean))), [categories]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories
      .map((c) => ({
        ...c,
        items: c.items.filter((i) => (!diet || i.diet === diet) && (!q || i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q))),
      }))
      .filter((c) => c.items.length > 0);
  }, [categories, query, diet]);

  const priceOf = useMemo(() => new Map(categories.flatMap((c) => c.items.map((i) => [i.id, i.price] as const))), [categories]);
  const count = Object.entries(cart).reduce((s, [id, q]) => s + (priceOf.has(id) ? q : 0), 0);
  const total = Object.entries(cart).reduce((s, [id, q]) => s + (priceOf.get(id) || 0) * q, 0);
  const selected = kitchen.days.find((d) => d.key === day) || kitchen.days[0];
  const hours = (from: string, to: string) => t('dine.hours', { from: formatClock(from, lang), to: formatClock(to, lang) });

  return (
    <div className="space-y-4 px-4 pt-4 pb-[88px]">
      <h1 className="font-serif text-2xl font-bold text-forest-950">{t('dine.title')}</h1>
      {!canOrder && <p className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-sm font-semibold text-amber-900">{t('dine.orderingOff')}</p>}

      {kitchen.enabled && selected && (
        <section aria-label={t('dine.kitchenHours')} className="rounded-2xl border border-sand-200 bg-white p-3 space-y-2">
          <div className="stay-scroll-x -mx-1 flex gap-1 overflow-x-auto px-1">
            {kitchen.days.map((d) => (
              <button
                key={d.key}
                type="button"
                aria-pressed={d.key === selected.key}
                onClick={() => setDay(d.key)}
                className={`min-h-[44px] min-w-[44px] shrink-0 rounded-xl px-2.5 text-sm font-semibold ${d.key === selected.key ? 'bg-forest-900 text-white' : 'text-forest-800'}`}
              >
                {d.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-forest-900">{selected.closed ? t('dine.closedAllDay') : hours(selected.open, selected.close)}</span>
            {selected.key === kitchen.todayKey && (
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${kitchen.openNow ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'}`}>
                {kitchen.openNow ? t('dine.open') : t('dine.closed')}
              </span>
            )}
          </div>
        </section>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-forest-500" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('dine.search')}
          aria-label={t('dine.search')}
          className="w-full min-h-[48px] rounded-2xl border border-sand-300 bg-white pl-9 pr-3 text-[15px]"
        />
      </div>
      {tagged.size > 0 && (
        <div className="stay-scroll-x -mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label={t('dine.filters')}>
          {DIETS.filter((d) => tagged.has(d)).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={diet === d}
              onClick={() => setDiet(diet === d ? null : d)}
              className={`min-h-[44px] shrink-0 rounded-full border px-3.5 text-sm font-semibold flex items-center gap-1.5 ${
                diet === d ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 bg-white text-forest-900'
              }`}
            >
              <DietBadge diet={d} label={t(`dine.diet.${d}`)} /> {t(`dine.diet.${d}`)}
            </button>
          ))}
        </div>
      )}

      {categories.length === 0 && <p className="text-sm text-forest-700">{t('dine.empty')}</p>}
      {categories.length > 0 && visible.length === 0 && <p className="text-sm text-forest-700">{t('dine.noMatches')}</p>}

      {visible.map((c) => {
        const isFolded = folded.has(c.id);
        return (
          <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-16 rounded-3xl border border-sand-200 bg-white">
            <button
              type="button"
              aria-expanded={!isFolded}
              onClick={() => setFolded((prev) => {
                const next = new Set(prev);
                if (next.has(c.id)) next.delete(c.id);
                else next.add(c.id);
                return next;
              })}
              className="flex w-full min-h-[56px] items-center justify-between gap-2 px-4 text-left"
            >
              <span>
                <span className="block font-serif text-lg font-bold text-forest-950">{c.name}</span>
                <span className="block text-xs text-forest-600">{c.window ? t('dine.servedBetween', { from: formatClock(c.window.from, lang), to: formatClock(c.window.to, lang) }) : t('dine.allDay')}</span>
              </span>
              <ChevronDown className={`h-5 w-5 text-forest-700 transition-transform ${isFolded ? '-rotate-90' : ''}`} aria-hidden />
            </button>
            {!isFolded && (
              <ul className="divide-y divide-sand-100 border-t border-sand-100">
                {c.items.map((i) => {
                  const qty = cart[i.id] || 0;
                  const unavailable = !i.availability.available;
                  const why = !i.availability.available
                    ? i.availability.window
                      ? t('dine.servedBetween', { from: formatClock(i.availability.window.from, lang), to: formatClock(i.availability.window.to, lang) })
                      : t('dine.kitchenClosedNow')
                    : '';
                  return (
                    <li key={i.id} className="flex items-start gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-start gap-1.5 font-semibold text-forest-950">
                          {i.diet && <span className="mt-1"><DietBadge diet={i.diet} label={t(`dine.diet.${i.diet}`)} /></span>}
                          <span>{i.name}</span>
                        </p>
                        {i.description && <p className="mt-0.5 line-clamp-2 text-[13px] text-forest-700">{i.description}</p>}
                        <p className="mt-1 text-sm font-bold text-forest-900">{inr(i.price)}</p>
                        {unavailable && <p className="mt-0.5 text-xs font-semibold text-amber-800">{why}</p>}
                      </div>
                      {canOrder && qty > 0 && !unavailable ? (
                        <div className="flex shrink-0 items-center rounded-xl border border-forest-900 bg-forest-50">
                          <button type="button" aria-label={`− ${i.name}`} onClick={() => setQty(i.id, qty - 1)} className="flex h-11 w-11 items-center justify-center">
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="w-5 text-center font-bold" aria-live="polite">
                            {qty}
                          </span>
                          <button type="button" aria-label={`+ ${i.name}`} onClick={() => setQty(i.id, qty + 1)} className="flex h-11 w-11 items-center justify-center">
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!canOrder || unavailable}
                          onClick={() => setQty(i.id, 1)}
                          className="min-h-[44px] shrink-0 rounded-xl border border-forest-900 px-4 text-sm font-bold text-forest-900 disabled:border-sand-300 disabled:text-gray-400"
                        >
                          {t('dine.add')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}

      {categories.length > 1 && (
        <button
          type="button"
          onClick={() => setJumpOpen(true)}
          className={`fixed right-[max(16px,calc(50vw-204px))] z-40 flex min-h-[48px] items-center gap-1.5 rounded-full bg-forest-900 px-4 text-sm font-bold text-white shadow-lg ${
            canOrder && count > 0 ? 'bottom-[calc(140px+env(safe-area-inset-bottom))]' : 'bottom-[calc(76px+env(safe-area-inset-bottom))]'
          }`}
        >
          <ListTree className="h-4 w-4" aria-hidden /> {t('dine.menu')}
        </button>
      )}
      <Sheet open={jumpOpen} onClose={() => setJumpOpen(false)} title={t('dine.jumpTo')} closeLabel={t('common.close')}>
        <ul className="divide-y divide-sand-100">
          {categories.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => {
                  setJumpOpen(false);
                  setQuery('');
                  setDiet(null);
                  setFolded((prev) => {
                    const next = new Set(prev);
                    next.delete(c.id);
                    return next;
                  });
                  setTimeout(() => document.getElementById(`cat-${c.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
                }}
                className="flex w-full min-h-[48px] items-center justify-between text-left font-semibold text-forest-900"
              >
                {c.name} <span className="text-xs text-forest-600">{c.items.length}</span>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>

      {canOrder && count > 0 && (
        <Link
          href="/stay/dine/cart"
          className="fixed bottom-[calc(68px+env(safe-area-inset-bottom))] left-1/2 z-40 flex min-h-[56px] w-[calc(100%-24px)] max-w-[416px] -translate-x-1/2 items-center justify-center gap-2 rounded-2xl bg-[#C85A32] px-4 text-[15px] font-bold text-white shadow-xl"
        >
          <ShoppingBag className="h-5 w-5" aria-hidden />
          {count === 1 ? t('dine.cartBarOne', { total: inr(total) }) : t('dine.cartBar', { count, total: inr(total) })}
        </Link>
      )}
    </div>
  );
}
