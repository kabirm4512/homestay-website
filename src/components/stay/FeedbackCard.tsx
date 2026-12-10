'use client';

import { useState } from 'react';
import { ExternalLink, Star } from 'lucide-react';
import { useErrorText, useT } from './I18n';
import { useCRM } from '@/context/CRMContext';
import { stayApi } from '@/lib/stay/api';

type Feedback = { rating: number; comment: string } | null;

/**
 * Feedback: 1–5 stars and an optional comment, one per booking and editable. After it is
 * saved every guest sees the same "Share your experience on Google" button, whatever the
 * rating: the button never depends on the stars (Google forbids review gating).
 */
export default function FeedbackCard({ initial, googleReviewUrl, departed }: { initial: Feedback; googleReviewUrl: string; departed: boolean }) {
  const t = useT();
  const errorText = useErrorText();
  const { showToast } = useCRM();
  const [saved, setSaved] = useState<Feedback>(initial);
  const [editing, setEditing] = useState(!initial);
  const [rating, setRating] = useState(initial?.rating || 0);
  const [comment, setComment] = useState(initial?.comment || '');
  const [busy, setBusy] = useState(false);
  const [reviewUrl, setReviewUrl] = useState(googleReviewUrl);

  const send = async () => {
    setBusy(true);
    const r = await stayApi<{ feedback: Feedback; googleReviewUrl: string }>('/api/stay/feedback', { method: 'PUT', body: { rating, comment: comment.trim() || undefined } });
    setBusy(false);
    if (!r.ok || !r.json.feedback) {
      showToast(errorText(r.json?.code, r.status), 'error');
      return;
    }
    setSaved(r.json.feedback);
    setReviewUrl(r.json.googleReviewUrl);
    setEditing(false);
    showToast(t('feedback.thanks'));
  };

  const stars = (value: number, interactive: boolean) => (
    <div className="flex gap-1" role={interactive ? 'radiogroup' : undefined} aria-label={t('feedback.rate')}>
      {[1, 2, 3, 4, 5].map((n) =>
        interactive ? (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={n === 1 ? t('feedback.star.one') : t('feedback.star.other', { n })}
            onClick={() => setRating(n)}
            className="flex h-11 w-11 items-center justify-center rounded-xl"
          >
            <Star className={`h-8 w-8 ${n <= value ? 'fill-[#C5A059] text-[#C5A059]' : 'text-sand-300'}`} aria-hidden />
          </button>
        ) : (
          <Star key={n} className={`h-5 w-5 ${n <= value ? 'fill-[#C5A059] text-[#C5A059]' : 'text-sand-300'}`} aria-hidden />
        )
      )}
    </div>
  );

  return (
    <section className="space-y-3 rounded-3xl border border-sand-200 bg-white p-4 shadow-sm" aria-labelledby="fb-title">
      <h2 id="fb-title" className="font-serif text-xl font-bold text-forest-950">
        {departed ? t('feedback.titleAfter') : t('feedback.titleNow')}
      </h2>
      {editing ? (
        <>
          {stars(rating, true)}
          <div className="space-y-1">
            <label htmlFor="fb-comment" className="block text-sm font-bold text-forest-900">
              {t('feedback.comment')}
            </label>
            <textarea id="fb-comment" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} className="w-full rounded-xl border border-sand-300 px-3 py-2 text-[16px]" />
          </div>
          <button type="button" disabled={busy || rating < 1} onClick={() => void send()} className="w-full min-h-[52px] rounded-2xl bg-forest-900 text-[15px] font-bold text-white disabled:opacity-50">
            {busy ? t('feedback.sending') : saved ? t('feedback.update') : t('feedback.send')}
          </button>
        </>
      ) : (
        saved && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="sr-only">{t('feedback.yours')}: {saved.rating === 1 ? t('feedback.star.one') : t('feedback.star.other', { n: saved.rating })}</span>
              {stars(saved.rating, false)}
              <button type="button" onClick={() => setEditing(true)} className="min-h-[44px] px-2 text-sm font-bold text-forest-700 underline">
                {t('feedback.edit')}
              </button>
            </div>
            {saved.comment && <p className="text-sm text-forest-800">“{saved.comment}”</p>}
            <p className="text-sm font-semibold text-emerald-800">{t('feedback.thanks')}</p>
          </div>
        )
      )}
      {saved && reviewUrl && (
        <a
          href={reviewUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-forest-900 text-[15px] font-bold text-forest-900"
        >
          <ExternalLink className="h-4 w-4" aria-hidden /> {t('feedback.google')}
        </a>
      )}
    </section>
  );
}
