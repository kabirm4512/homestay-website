'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Minus, Plus, Trash2 } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import { useErrorText, useT } from './I18n';
import { useCart } from '@/lib/stay/cart';
import { stayApi } from '@/lib/stay/api';
import { inr } from '@/lib/stay/format';

type Place = 'room' | 'dining' | 'garden';

/**
 * The cart: lines with a stepper and remove, deliver-to (the guest's room filled in), special
 * instructions and totals ("+ GST" only when GST is on). The order goes through the existing
 * food-order path; the server sets every price.
 */
export default function CartView({
  menu,
  roomNumber,
  cartKey,
  gstRate,
}: {
  menu: Record<string, { name: string; price: number; available: boolean }>;
  roomNumber: number;
  cartKey: string;
  gstRate: number;
}) {
  const t = useT();
  const errorText = useErrorText();
  const router = useRouter();
  const { showToast } = useCRM();
  const { items, loaded, setQty, clear } = useCart(cartKey);
  const [place, setPlace] = useState<Place>('room');
  const [instructions, setInstructions] = useState('');
  const [busy, setBusy] = useState(false);

  const lines = Object.entries(items).map(([id, qty]) => ({ id, qty, item: menu[id] }));
  const orderable = lines.filter((l) => l.item && l.item.available);
  const subtotal = orderable.reduce((s, l) => s + l.item!.price * l.qty, 0);
  const gst = gstRate > 0 ? Math.round(subtotal * gstRate) / 100 : 0;

  const place_order = async () => {
    if (busy || orderable.length === 0) return;
    setBusy(true);
    const r = await stayApi('/api/stay/orders', {
      method: 'POST',
      body: { items: orderable.map((l) => ({ menuItemId: l.id, quantity: l.qty })), deliverTo: place, instructions: instructions.trim() || undefined },
    });
    setBusy(false);
    if (!r.ok) {
      showToast(errorText(r.json?.code, r.status), 'error');
      return;
    }
    clear();
    showToast(t('cart.placed'));
    router.push('/stay/me');
    router.refresh();
  };

  const chip = (active: boolean) =>
    `min-h-[44px] rounded-xl border px-3 text-sm font-semibold text-left ${active ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 bg-white text-forest-900'}`;

  return (
    <div className="space-y-4 p-4">
      <Link href="/stay/dine" className="-ml-2 inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-forest-700">
        <ChevronLeft className="h-4 w-4" aria-hidden /> {t('cart.backToMenu')}
      </Link>
      <h1 className="font-serif text-2xl font-bold text-forest-950">{t('cart.title')}</h1>
      {!loaded ? (
        <div className="h-40 rounded-3xl bg-sand-200 animate-pulse" aria-busy="true" />
      ) : lines.length === 0 ? (
        <p className="rounded-2xl border border-sand-200 bg-white p-4 text-forest-700">{t('cart.empty')}</p>
      ) : (
        <>
          <ul className="divide-y divide-sand-100 rounded-3xl border border-sand-200 bg-white">
            {lines.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className={`font-semibold ${l.item?.available ? 'text-forest-950' : 'text-gray-400 line-through'}`}>{l.item?.name || '—'}</p>
                  {l.item?.available ? (
                    <p className="text-sm text-forest-700">{inr(l.item.price * l.qty)}</p>
                  ) : (
                    <p className="text-xs font-semibold text-amber-800">{t('cart.unavailable')}</p>
                  )}
                </div>
                {l.item?.available && (
                  <div className="flex items-center rounded-xl border border-sand-300">
                    <button type="button" aria-label={`− ${l.item.name}`} onClick={() => setQty(l.id, l.qty - 1)} className="flex h-11 w-11 items-center justify-center">
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-5 text-center font-bold">{l.qty}</span>
                    <button type="button" aria-label={`+ ${l.item.name}`} onClick={() => setQty(l.id, l.qty + 1)} className="flex h-11 w-11 items-center justify-center">
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <button type="button" aria-label={t('cart.remove')} onClick={() => setQty(l.id, 0)} className="flex h-11 w-11 items-center justify-center text-forest-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={clear} className="min-h-[44px] text-sm font-semibold text-rose-700 underline">
            {t('cart.clear')}
          </button>

          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-forest-900">{t('cart.deliverTo')}</legend>
            <div className="grid gap-2">
              {(['room', 'dining', 'garden'] as Place[]).map((p) => (
                <button key={p} type="button" aria-pressed={place === p} onClick={() => setPlace(p)} className={chip(place === p)}>
                  {p === 'room' ? t('cart.room', { room: roomNumber }) : t(`cart.${p}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="space-y-2">
            <label htmlFor="cart-notes" className="block text-sm font-bold text-forest-900">
              {t('cart.instructions')}
            </label>
            <textarea
              id="cart-notes"
              rows={2}
              maxLength={400}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={t('cart.instructionsPlaceholder')}
              className="w-full rounded-xl border border-sand-300 bg-white px-3 py-2 text-[15px]"
            />
          </div>

          <div className="rounded-2xl border border-sand-200 bg-white p-4 text-sm space-y-1.5">
            <div className="flex justify-between text-forest-700">
              <span>{t('cart.subtotal')}</span>
              <span>{inr(subtotal)}</span>
            </div>
            {gstRate > 0 && (
              <div className="flex justify-between text-forest-700">
                <span>{t('cart.gst', { rate: gstRate })}</span>
                <span>{inr(gst)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-sand-100 pt-1.5 text-base font-bold text-forest-950">
              <span>{t('cart.total')}</span>
              <span>{inr(subtotal + gst)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={busy || orderable.length === 0}
            onClick={() => void place_order()}
            className="w-full min-h-[52px] rounded-2xl bg-[#C85A32] px-4 text-[15px] font-bold text-white disabled:opacity-50"
          >
            {busy ? t('cart.placing') : t('cart.place')}
          </button>
          <p className="text-center text-xs text-forest-600">{t('cart.approval')}</p>
        </>
      )}
    </div>
  );
}
