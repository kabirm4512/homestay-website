'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BedDouble, Info, RefreshCw, Table2, LineChart, Wallet } from 'lucide-react';
import { addCalendarDays, todayInIST } from '@/lib/tariff-calculator';
import type { MoneySummary, Stream } from '@/lib/reports-core';
import { STREAM_LABELS } from '@/lib/reports-core';
import { EXPENSE_CATEGORY_LABELS } from '@/lib/expense-client';
import type { ExpenseMasterCategory, PaymentMethod } from '@/types/crm';

/**
 * Ledger dashboard: profit and loss at a glance. Every figure comes from the server's one summary
 * (GET /api/reports/summary), the same numbers day close uses; each figure says which
 * definition it shows.
 *
 * Series colours (validated for colour-blind separation, all pairs): revenue = forest green,
 * collections = gold, expenses = rust. Gold is below 3:1 on white, so every line is also
 * labelled at its end, named in the legend, and the daily table view is one tap away.
 */

const SERIES = {
  revenue: { label: 'Revenue', color: '#1f7a4d' },
  collections: { label: 'Collected', color: '#c9a227' },
  expenses: { label: 'Expenses', color: '#c2410c' },
} as const;
type SeriesKey = keyof typeof SERIES;
const KEYS: SeriesKey[] = ['revenue', 'collections', 'expenses'];
const INK = { primary: '#142820', secondary: '#5b6b63', grid: '#ece7da', axis: '#cfc7b4', up: '#0f6b2f', down: '#b42318' };

const inr = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;
const inrShort = (n: number) => {
  const a = Math.abs(n);
  const s = n < 0 ? '−' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return `${s}₹${Math.round(a)}`;
};
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const METHOD: Record<PaymentMethod, string> = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank', card: 'Card' };
type Preset = 'today' | '7d' | 'mtd' | 'last_month' | 'custom';

function rangeFor(p: Preset, today: string): [string, string] {
  if (p === 'today') return [today, today];
  if (p === '7d') return [addCalendarDays(today, -6), today];
  if (p === 'mtd') return [`${today.slice(0, 8)}01`, today];
  const firstThis = `${today.slice(0, 8)}01`;
  const lastPrev = addCalendarDays(firstThis, -1);
  return [`${lastPrev.slice(0, 8)}01`, lastPrev];
}

/** Rounded, readable axis ticks covering 0..max. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(Math.round(v));
  if (out[out.length - 1] < max) out.push(Math.round(out[out.length - 1] + step));
  return out;
}

function Delta({ now, before, goodWhenUp = true }: { now: number; before?: number; goodWhenUp?: boolean }) {
  if (before === undefined || before === 0) return <span className="text-[11px] text-forest-500">no earlier figure</span>;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  if (pct === 0) return <span className="text-[11px] font-semibold text-forest-600">same as before</span>;
  const up = pct > 0;
  const good = up === goodWhenUp;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-bold" style={{ color: good ? INK.up : INK.down }}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {up ? '+' : ''}
      {pct}% <span className="font-medium text-forest-600">vs previous</span>
    </span>
  );
}

/** A 2px line with no axes: the shape of the period, for a stat tile. */
function Sparkline({ values, color, label }: { values: number[]; color: string; label: string }) {
  if (values.length < 2) return null;
  const w = 120;
  const h = 32;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 2 - (Math.max(0, v) / max) * (h - 4)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-full" preserveAspectRatio="none" role="img" aria-label={`${label}, day by day`}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** One series per chart, ranked, in one colour; value and share as text. */
function RankedBars({ rows, color, empty }: { rows: { label: string; value: number }[]; color: string; empty: string }) {
  const live = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const total = live.reduce((s, r) => s + r.value, 0);
  const max = Math.max(1, ...live.map((r) => r.value));
  if (live.length === 0) return <p className="py-6 text-center text-xs text-forest-500">{empty}</p>;
  return (
    <ul className="space-y-3">
      {live.map((r) => (
        <li key={r.label} className="group" title={`${r.label}: ${inr(r.value)} (${Math.round((r.value / total) * 100)}%)`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-forest-900">{r.label}</span>
            <span className="whitespace-nowrap tabular-nums text-forest-950">
              {inr(r.value)} <span className="text-forest-500">· {Math.round((r.value / total) * 100)}%</span>
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#f3efe4]">
            <div className="h-2 rounded-r-[4px] rounded-l-[2px] transition-[width] duration-500" style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Revenue, collections and expenses over the period on one axis, daily or as running totals.
 * Hover (or tap) for the day's figures; lines are labelled at their ends.
 */
function TrendChart({ daily, mode }: { daily: MoneySummary['daily']; mode: 'daily' | 'running' }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const keys = KEYS;
  const series = useMemo(() => {
    const out = {} as Record<SeriesKey, number[]>;
    for (const k of KEYS) {
      let run = 0;
      out[k] = daily.map((d) => {
        const v = Math.max(0, d[k]);
        run += v;
        return mode === 'running' ? run : v;
      });
    }
    return out;
  }, [daily, mode]);

  const h = 260;
  const pad = { top: 16, right: 92, bottom: 28, left: 56 };
  const iw = width - pad.left - pad.right;
  const ih = h - pad.top - pad.bottom;
  const ticks = niceTicks(Math.max(1, ...keys.flatMap((k) => series[k])));
  const top = ticks[ticks.length - 1] || 1;
  const x = (i: number) => pad.left + (daily.length === 1 ? iw / 2 : (i / (daily.length - 1)) * iw);
  const y = (v: number) => pad.top + ih - (v / top) * ih;
  const every = Math.max(1, Math.ceil(daily.length / Math.max(2, Math.floor(iw / 64))));

  // End labels, nudged apart so they never overlap.
  const ends = keys
    .map((k) => ({ k, y: y(series[k][series[k].length - 1] || 0), v: series[k][series[k].length - 1] || 0 }))
    .sort((a, b) => a.y - b.y);
  const GAP = 30;
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < GAP) ends[i].y = ends[i - 1].y + GAP;
  const floor = pad.top + ih - 14;
  const over = ends.length ? ends[ends.length - 1].y - floor : 0;
  if (over > 0) for (const e of ends) e.y -= over;
  for (let i = ends.length - 2; i >= 0; i--) if (ends[i + 1].y - ends[i].y < GAP) ends[i].y = ends[i + 1].y - GAP;

  const onMove = (clientX: number) => {
    const el = wrap.current;
    if (!el) return;
    const left = el.getBoundingClientRect().left;
    const rel = (clientX - left - pad.left) / Math.max(1, iw);
    setHover(Math.max(0, Math.min(daily.length - 1, Math.round(rel * (daily.length - 1)))));
  };
  const hv = hover !== null ? daily[hover] : null;
  const tipLeft = hover !== null ? Math.min(Math.max(x(hover) - 90, 4), width - 184) : 0;

  return (
    <div ref={wrap} className="relative select-none" onMouseLeave={() => setHover(null)}>
      <svg
        width={width}
        height={h}
        viewBox={`0 0 ${width} ${h}`}
        role="img"
        aria-label={`${mode === 'running' ? 'Running totals' : 'Daily'} revenue, collections and expenses, ${daily[0]?.date} to ${daily[daily.length - 1]?.date}`}
        onMouseMove={(e) => onMove(e.clientX)}
        onTouchStart={(e) => onMove(e.touches[0].clientX)}
        onTouchMove={(e) => onMove(e.touches[0].clientX)}
        className="block touch-pan-y"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={pad.left + iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? INK.axis : INK.grid} strokeWidth={1} />
            <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={INK.secondary} style={{ fontVariantNumeric: 'tabular-nums' }}>
              {inrShort(t)}
            </text>
          </g>
        ))}
        {daily.map((d, i) =>
          i % every === 0 || i === daily.length - 1 ? (
            <text key={d.date} x={x(i)} y={h - 8} textAnchor={i === daily.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'} fontSize={11} fill={INK.secondary}>
              {dayLabel(d.date)}
            </text>
          ) : null
        )}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + ih} stroke={INK.axis} strokeWidth={1} />}
        {keys.map((k) => (
          <polyline
            key={k}
            points={series[k].map((v, i) => `${x(i)},${y(v)}`).join(' ')}
            fill="none"
            stroke={SERIES[k].color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {hover !== null &&
          keys.map((k) => <circle key={k} cx={x(hover)} cy={y(series[k][hover])} r={4.5} fill={SERIES[k].color} stroke="#fff" strokeWidth={2} />)}
        {ends.map((e) => (
          <g key={e.k}>
            <circle cx={x(daily.length - 1)} cy={y(e.v)} r={3} fill={SERIES[e.k].color} />
            <text x={pad.left + iw + 10} y={e.y} dy="-0.15em" fontSize={11} fontWeight={700} fill={INK.primary}>
              {SERIES[e.k].label}
            </text>
            <text x={pad.left + iw + 10} y={e.y} dy="1.05em" fontSize={11} fill={INK.secondary} style={{ fontVariantNumeric: 'tabular-nums' }}>
              {inrShort(e.v)}
            </text>
          </g>
        ))}
      </svg>
      {hv && hover !== null && (
        <div
          role="status"
          className="pointer-events-none absolute top-1 w-[180px] rounded-xl border border-sand-200 bg-white/95 p-2.5 text-xs shadow-lg backdrop-blur"
          style={{ left: tipLeft }}
        >
          <div className="mb-1 font-bold text-forest-950">
            {dayLabel(hv.date)}
            {mode === 'running' ? ' · to date' : ''}
          </div>
          {keys.map((k) => (
            <div key={k} className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-forest-700">
                <span className="h-2 w-2 rounded-full" style={{ background: SERIES[k].color }} aria-hidden />
                {SERIES[k].label}
              </span>
              <span className="tabular-nums font-semibold text-forest-950">{inr(series[k][hover])}</span>
            </div>
          ))}
          <div className="mt-1 flex justify-between border-t border-sand-100 pt-1">
            <span className="text-forest-700">Revenue − expenses</span>
            <span className="tabular-nums font-bold" style={{ color: series.revenue[hover] - series.expenses[hover] >= 0 ? INK.up : INK.down }}>
              {inr(series.revenue[hover] - series.expenses[hover])}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function Card({ title, info, children, className = '', action }: { title: string; info?: string; children: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <section className={`rounded-3xl border border-sand-200 bg-white p-4 sm:p-5 ${className}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h4 className="font-serif text-base font-bold text-forest-950">{title}</h4>
          {info && <p className="text-[11px] text-forest-600">{info}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function MoneyDashboard() {
  const today = todayInIST();
  const [preset, setPreset] = useState<Preset>('mtd');
  const [[from, to], setRange] = useState<[string, string]>(() => rangeFor('mtd', today));
  const [data, setData] = useState<{ current: MoneySummary; previous?: MoneySummary } | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [trendMode, setTrendMode] = useState<'daily' | 'running'>('running');
  const [showTable, setShowTable] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/reports/summary?from=${from}&to=${to}&compare=1`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error();
      setData({ current: json.current, previous: json.previous });
      setStatus('ready');
    } catch {
      setStatus((s) => (s === 'ready' ? 'ready' : 'error'));
    }
  }, [from, to]);

  useEffect(() => {
    setStatus((s) => (s === 'ready' ? 'ready' : 'loading'));
    void load();
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const choose = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') setRange(rangeFor(p, today));
  };

  const c = data?.current;
  const prev = data?.previous;
  const margin = c && c.revenue.total > 0 ? Math.round((c.profit / c.revenue.total) * 100) : null;
  const bridgeMax = c ? Math.max(1, c.revenue.total, c.expenses.total) : 1;

  return (
    <div className="space-y-4">
      {/* Period */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-sand-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-1 rounded-2xl bg-[#f6f2e8] p-1" role="group" aria-label="Period">
          {(
            [
              ['today', 'Today'],
              ['7d', '7 days'],
              ['mtd', 'This month'],
              ['last_month', 'Last month'],
              ['custom', 'Custom'],
            ] as [Preset, string][]
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => choose(k)}
              aria-pressed={preset === k}
              className={`min-h-[36px] rounded-xl px-3 text-xs font-bold transition ${preset === k ? 'bg-forest-900 text-white shadow-sm' : 'text-forest-800 hover:bg-white'}`}
            >
              {l}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <span className="flex items-center gap-1.5 text-xs">
            <input type="date" aria-label="From" value={from} max={to} onChange={(e) => setRange([e.target.value, to])} className="rounded-lg border border-sand-300 px-2 py-1.5" />
            <span>to</span>
            <input type="date" aria-label="To" value={to} min={from} onChange={(e) => setRange([from, e.target.value])} className="rounded-lg border border-sand-300 px-2 py-1.5" />
          </span>
        )}
        <div className="flex items-center gap-2 text-[11px] text-forest-600">
          <span className="tabular-nums">
            {dayLabel(from)} – {dayLabel(to)} · compared with the {(prev && prev.daily.length) || ''} days before
          </span>
          <button onClick={() => void load()} className="flex h-9 w-9 items-center justify-center rounded-xl border border-sand-300" aria-label="Refresh">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {status === 'loading' && (
        <div className="grid gap-3 lg:grid-cols-3" aria-busy="true" aria-label="Loading the numbers">
          <div className="h-52 animate-pulse rounded-3xl bg-[#e9e3d3] lg:col-span-1" />
          <div className="h-52 animate-pulse rounded-3xl bg-sand-100 lg:col-span-2" />
        </div>
      )}
      {status === 'error' && (
        <div className="flex items-center justify-between gap-3 rounded-3xl border border-rose-200 bg-rose-50 p-5 text-xs text-rose-900">
          <span>Could not load the dashboard. Check the connection and try again.</span>
          <button onClick={() => void load()} className="min-h-[36px] rounded-xl bg-rose-700 px-3 font-bold text-white">
            Try again
          </button>
        </div>
      )}

      {c && status !== 'loading' && (
        <>
          {/* Profit hero + the three money flows */}
          <div className="grid gap-3 lg:grid-cols-3">
            <section className="relative overflow-hidden rounded-3xl bg-[#142820] p-5 text-white lg:row-span-1" aria-labelledby="profit-title">
              <div className="flex items-center justify-between">
                <h3 id="profit-title" className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#d8c38f]">
                  Net operating profit
                </h3>
                <span title="Revenue − expenses, for this period.">
                  <Info className="h-4 w-4 text-white/50" aria-label="Revenue − expenses, for this period." />
                </span>
              </div>
              <p className={`mt-2 text-4xl font-bold tracking-tight ${c.profit < 0 ? 'text-[#ffb4a2]' : 'text-white'}`}>{inr(c.profit)}</p>
              <p className="mt-1 text-xs text-white/70">
                {margin !== null ? `${margin}% of revenue kept` : 'No revenue in this period'}
                {prev && prev.profit !== 0 && ' · '}
                {prev && prev.profit !== 0 && (
                  <span className="font-bold text-white">
                    {c.profit >= prev.profit ? '▲' : '▼'} {Math.abs(Math.round(((c.profit - prev.profit) / Math.abs(prev.profit)) * 100))}% vs previous
                  </span>
                )}
              </p>
              {/* Revenue − expenses = profit, as proportional bars */}
              <dl className="mt-5 space-y-2.5 text-xs">
                {[
                  { label: 'Revenue', value: c.revenue.total, color: '#5fbf8a' },
                  { label: 'Expenses', value: c.expenses.total, color: '#f08a5d' },
                ].map((r) => (
                  <div key={r.label}>
                    <div className="mb-1 flex justify-between">
                      <dt className="text-white/75">{r.label}</dt>
                      <dd className="tabular-nums font-semibold">{inr(r.value)}</dd>
                    </div>
                    <div className="h-2 rounded-full bg-white/10">
                      {r.value > 0 && <div className="h-2 rounded-r-[4px] rounded-l-[2px]" style={{ width: `${Math.max(1, (r.value / bridgeMax) * 100)}%`, background: r.color }} />}
                    </div>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-[11px] text-white/55">GST is not counted: {inr(c.gst)} collected for the government.</p>
            </section>

            <div className="grid gap-3 sm:grid-cols-3 lg:col-span-2">
              {(
                [
                  { key: 'revenue', value: c.revenue.total, before: prev?.revenue.total, info: 'Billed services by the night/day they were given, net of discount, excluding GST. Pending orders are not counted.', goodWhenUp: true },
                  { key: 'collections', value: c.collections.net, before: prev?.collections.net, info: 'Money received (cash basis) on the day it was recorded, net of refunds. Includes advances.', goodWhenUp: true },
                  { key: 'expenses', value: c.expenses.total, before: prev?.expenses.total, info: 'Signed expenses dated in this period, voids excluded.', goodWhenUp: false },
                ] as { key: SeriesKey; value: number; before?: number; info: string; goodWhenUp: boolean }[]
              ).map((t) => (
                <div key={t.key} className="flex flex-col rounded-3xl border border-sand-200 bg-white p-4" title={t.info}>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-forest-600">
                      <span className="h-2 w-2 rounded-full" style={{ background: SERIES[t.key].color }} aria-hidden />
                      {t.key === 'collections' ? 'Collections' : SERIES[t.key].label}
                    </span>
                    <Info className="h-3.5 w-3.5 text-forest-400" aria-label={t.info} />
                  </div>
                  <p className="mt-1.5 text-2xl font-bold tracking-tight text-forest-950">{inr(t.value)}</p>
                  <Delta now={t.value} before={t.before} goodWhenUp={t.goodWhenUp} />
                  <div className="mt-auto pt-3">
                    <Sparkline values={c.daily.map((d) => d[t.key])} color={SERIES[t.key].color} label={SERIES[t.key].label} />
                  </div>
                  <p className="mt-1 text-[10px] leading-snug text-forest-500 sm:hidden">{t.info}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Trend */}
          <Card
            title="Money over the period"
            info={trendMode === 'running' ? 'Running totals from the first day of the period.' : 'Each day on its own.'}
            action={
              <div className="flex items-center gap-1.5">
                <div className="flex rounded-xl bg-[#f6f2e8] p-0.5" role="group" aria-label="Show">
                  {(
                    [
                      ['running', 'Running total'],
                      ['daily', 'Daily'],
                    ] as const
                  ).map(([k, l]) => (
                    <button
                      key={k}
                      onClick={() => setTrendMode(k)}
                      aria-pressed={trendMode === k}
                      className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-bold ${trendMode === k ? 'bg-white text-forest-950 shadow-sm' : 'text-forest-700'}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setShowTable((v) => !v)}
                  aria-pressed={showTable}
                  className="flex min-h-[32px] items-center gap-1 rounded-lg border border-sand-300 px-2.5 text-[11px] font-bold text-forest-800"
                >
                  {showTable ? <LineChart className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
                  {showTable ? 'Chart' : 'Table'}
                </button>
              </div>
            }
          >
            <div className="mb-3 flex flex-wrap gap-4 text-[11px] text-forest-700">
              {(Object.keys(SERIES) as SeriesKey[]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span className="h-[3px] w-4 rounded-full" style={{ background: SERIES[k].color }} aria-hidden />
                  {SERIES[k].label}
                </span>
              ))}
            </div>
            {showTable ? (
              <div className="max-h-[320px] overflow-auto rounded-2xl border border-sand-200">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-[#f6f2e8] text-[10px] uppercase tracking-wider text-forest-600">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left">Day</th>
                      <th scope="col" className="px-3 py-2 text-right">Revenue</th>
                      <th scope="col" className="px-3 py-2 text-right">Collected</th>
                      <th scope="col" className="px-3 py-2 text-right">Expenses</th>
                      <th scope="col" className="px-3 py-2 text-right">Revenue − expenses</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand-100 tabular-nums">
                    {c.daily.map((d) => (
                      <tr key={d.date}>
                        <td className="px-3 py-1.5 text-forest-800">{dayLabel(d.date)}</td>
                        <td className="px-3 py-1.5 text-right">{inr(d.revenue)}</td>
                        <td className="px-3 py-1.5 text-right">{inr(d.collections)}</td>
                        <td className="px-3 py-1.5 text-right">{inr(d.expenses)}</td>
                        <td className="px-3 py-1.5 text-right font-semibold" style={{ color: d.revenue - d.expenses >= 0 ? INK.up : INK.down }}>
                          {inr(d.revenue - d.expenses)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : c.daily.length > 1 ? (
              <TrendChart daily={c.daily} mode={trendMode} />
            ) : (
              <p className="py-8 text-center text-xs text-forest-500">Choose a longer period to see the trend.</p>
            )}
          </Card>

          {/* Where it came from, where it went */}
          <div className="grid gap-3 lg:grid-cols-3">
            <Card title="Revenue by stream" info="Where the money was earned.">
              <RankedBars rows={(Object.keys(c.revenue.byStream) as Stream[]).map((k) => ({ label: STREAM_LABELS[k], value: c.revenue.byStream[k] }))} color={SERIES.revenue.color} empty="No revenue in this period." />
            </Card>
            <Card title="Expenses by category" info={`${c.expenses.count} signed expense${c.expenses.count === 1 ? '' : 's'}.`}>
              <RankedBars
                rows={(Object.keys(c.expenses.byCategory) as ExpenseMasterCategory[]).map((k) => ({ label: EXPENSE_CATEGORY_LABELS[k] || k, value: c.expenses.byCategory[k] || 0 }))}
                color={SERIES.expenses.color}
                empty="No expenses in this period."
              />
            </Card>
            <Card title="Collections by method" info={`${c.collections.count} payment${c.collections.count === 1 ? '' : 's'}${c.collections.refunds > 0 ? ` · ${inr(c.collections.refunds)} refunded` : ''}.`}>
              <RankedBars rows={(Object.keys(c.collections.byMethod) as PaymentMethod[]).map((k) => ({ label: METHOD[k], value: c.collections.byMethod[k] }))} color={SERIES.collections.color} empty="No payments in this period." />
            </Card>
          </div>

          {/* Rooms + money owed */}
          <div className="grid gap-3 lg:grid-cols-3">
            <Card title="Rooms" info="Blocked rooms are left out." className="lg:col-span-1">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-forest-600">
                <BedDouble className="h-4 w-4" aria-hidden /> Occupancy
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-forest-950">{c.occupancy}%</span>
                {prev && <Delta now={c.occupancy} before={prev.occupancy} />}
              </div>
              <div
                className="mt-2 h-2.5 rounded-full bg-[#f3efe4]"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={c.occupancy}
                aria-label="Occupancy"
              >
                <div className="h-2.5 rounded-r-[4px] rounded-l-[2px] bg-[#1f7a4d]" style={{ width: `${Math.min(100, c.occupancy)}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-forest-600">
                {c.roomNightsSold} of {c.roomNightsAvailable} room-nights sold
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-sand-100 pt-3 text-xs">
                <div title="Room revenue ÷ room-nights booked.">
                  <dt className="text-forest-600">Average rate (ADR)</dt>
                  <dd className="text-lg font-bold text-forest-950">{inr(c.adr)}</dd>
                </div>
                <div title="Room revenue ÷ room-nights available.">
                  <dt className="text-forest-600">Per available room (RevPAR)</dt>
                  <dd className="text-lg font-bold text-forest-950">{inr(c.revpar)}</dd>
                </div>
              </dl>
            </Card>

            <Card title="Money owed" info="Right now, across all bills." className="lg:col-span-2">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-rose-50 p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-800">Owed to us</div>
                  <div className="text-xl font-bold text-rose-800">{inr(c.receivables)}</div>
                  <div className="text-[10px] text-rose-800/80">stays already started</div>
                </div>
                <div className="rounded-2xl bg-[#f6f2e8] p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-forest-700">Advances held</div>
                  <div className="text-xl font-bold text-forest-950">{inr(c.advancesHeld)}</div>
                  <div className="text-[10px] text-forest-600">for future stays</div>
                </div>
                <div className="rounded-2xl bg-sky-50 p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sky-900">Credit owed to guests</div>
                  <div className="text-xl font-bold text-sky-900">{inr(c.creditOwed)}</div>
                  <div className="text-[10px] text-sky-900/80">overpaid bills</div>
                </div>
              </div>
              <h5 className="mb-2 mt-4 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-forest-600">
                <Wallet className="h-3.5 w-3.5" aria-hidden /> Biggest balances
              </h5>
              {c.topOutstanding.length === 0 ? (
                <p className="text-xs text-forest-500">Nobody owes anything.</p>
              ) : (
                <ul className="divide-y divide-sand-100 text-xs">
                  {c.topOutstanding.map((o) => {
                    const max = Math.max(1, ...c.topOutstanding.map((x) => x.balance));
                    return (
                      <li key={o.folioId} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,16rem)_1fr_auto]">
                        <span className="truncate">
                          <span className="font-semibold text-forest-950">{o.guestName}</span>
                          <span className="text-forest-600">
                            {' '}
                            · Room {o.roomNumber} · {o.status.replace('_', ' ')} · from {dayLabel(o.stayStarted)}
                          </span>
                        </span>
                        <span className="hidden h-1.5 rounded-full bg-[#f3efe4] sm:block" aria-hidden>
                          <span className="block h-1.5 rounded-r-[4px] rounded-l-[2px] bg-rose-400" style={{ width: `${(o.balance / max) * 100}%` }} />
                        </span>
                        <span className="text-right font-bold tabular-nums text-rose-700">{inr(o.balance)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
