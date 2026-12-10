'use client';

import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';

interface Item {
  bookingId: string;
  reference: string;
  guestName: string;
  roomNumber: number | null;
  rating: number;
  comment: string;
  updatedAt: string;
}

/** Recent feedback from the guest app (ratings of 3 or less also raise an alert). */
export default function AdminFeedback() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch('/api/stay-admin/feedback', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => (j?.success ? setItems(j.feedback) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);
  const avg = items && items.length ? items.reduce((s, i) => s + i.rating, 0) / items.length : 0;
  return (
    <section className="space-y-3 rounded-3xl border border-[#E5DEC9] bg-white p-4 shadow-xs">
      <div>
        <h3 className="font-serif text-lg font-bold text-forest-950">Recent feedback</h3>
        <p className="text-xs text-forest-600">
          Every guest sees the same Google review button after leaving feedback, whatever their rating.
          {items && items.length > 0 ? ` Average of the last ${items.length}: ${avg.toFixed(1)} ★` : ''}
        </p>
      </div>
      {failed && <p className="text-sm text-rose-700">Could not load feedback.</p>}
      {!items && !failed && <div className="h-24 animate-pulse rounded-2xl bg-sand-100" aria-hidden />}
      {items && items.length === 0 && <p className="text-sm text-forest-600">No feedback yet.</p>}
      <ul className="divide-y divide-sand-100">
        {items?.map((f) => (
          <li key={f.bookingId} className="flex flex-wrap items-start gap-3 py-2.5 text-sm">
            <span className="flex shrink-0" aria-label={`${f.rating} stars`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} className={`h-4 w-4 ${n <= f.rating ? 'fill-[#C5A059] text-[#C5A059]' : 'text-sand-300'}`} aria-hidden />
              ))}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-forest-950">
                {f.guestName}
                {f.roomNumber ? ` · Room ${f.roomNumber}` : ''} <span className="font-mono text-xs font-normal text-forest-600">{f.reference}</span>
              </p>
              {f.comment && <p className="text-forest-800">“{f.comment}”</p>}
            </div>
            <span className="text-xs text-forest-500">{new Date(f.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
