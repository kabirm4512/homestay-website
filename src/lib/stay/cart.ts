'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * The food cart, kept on this device under the booking id (never another stay's cart).
 * Cleared after an order is placed, and when the stay is no longer in-house.
 */
export type CartItems = Record<string, number>;
const EVENT = 'savera-cart-change';

export { cartKey } from './cart-key';

export function readCart(key: string): CartItems {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '{}');
    const out: CartItems = {};
    for (const [id, q] of Object.entries(raw?.items || {})) {
      const n = Math.floor(Number(q));
      if (typeof id === 'string' && n > 0) out[id] = Math.min(20, n);
    }
    return out;
  } catch {
    return {};
  }
}

function writeCart(key: string, items: CartItems) {
  try {
    if (Object.keys(items).length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ items, savedAt: Date.now() }));
  } catch {}
  window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
}

export function clearCart(key: string) {
  writeCart(key, {});
}

export function useCart(key: string) {
  const [items, setItems] = useState<CartItems>({});
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const load = () => setItems(readCart(key));
    load();
    setLoaded(true);
    const onStorage = (e: StorageEvent) => e.key === key && load();
    const onLocal = (e: Event) => (e as CustomEvent).detail === key && load();
    window.addEventListener('storage', onStorage);
    window.addEventListener(EVENT, onLocal);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(EVENT, onLocal);
    };
  }, [key]);
  const setQty = useCallback(
    (id: string, qty: number) => {
      const next = { ...readCart(key) };
      if (qty <= 0) delete next[id];
      else next[id] = Math.min(20, Math.floor(qty));
      writeCart(key, next);
    },
    [key]
  );
  const clear = useCallback(() => clearCart(key), [key]);
  return { items, loaded, setQty, clear };
}
