'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, MessageCircle, RefreshCw, ShieldOff, Smartphone, UserCheck } from 'lucide-react';
import { toE164Digits } from '@/lib/contact-format';

interface PanelInfo {
  propertyName: string;
  link: { id: string; createdAt: string; createdByName: string; expiresAt: string; lastUsedAt: string | null } | null;
  canCreate: boolean;
  problem: string | null;
  guest: { name: string; phone: string };
  checkIn: { registered: number; required: number };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/**
 * Booking drawer → "Guest app link". Staff copy the private stay link or open WhatsApp with
 * a message ready (staff press send; nothing is sent automatically). Only a fingerprint of
 * each link is stored, so a link can be copied when it is made; "New link" replaces it.
 * Also shows the guest's online check-in progress.
 */
export default function GuestAppLinkPanel({
  bookingId,
  checkInDate,
  checkOutDate,
  showToast,
}: {
  bookingId: string;
  checkInDate: string;
  checkOutDate: string;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [info, setInfo] = useState<PanelInfo | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/stay-admin/links?bookingId=${encodeURIComponent(bookingId)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error);
      setInfo(json as PanelInfo);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [bookingId]);

  useEffect(() => {
    setUrl('');
    setInfo(null);
    void load();
  }, [load]);

  const act = async (action: 'create' | 'revoke') => {
    if (action === 'revoke' && !window.confirm('Turn off the guest app link? The guest will not be able to open it any more.')) return;
    setBusy(true);
    try {
      const res = await fetch('/api/stay-admin/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, action }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Could not update the guest app link.', 'error');
        return;
      }
      if (action === 'create') {
        setUrl(`${window.location.origin}${json.path}`);
        showToast(json.regenerated ? 'New guest app link made. The old link no longer works.' : 'Guest app link ready to share.');
      } else {
        setUrl('');
        showToast('Guest app link turned off.');
      }
      await load();
    } catch {
      showToast('You appear to be offline. Nothing was changed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      showToast('Copy is not available here. Long-press the link to copy it.', 'info');
    }
  };

  const phone = toE164Digits(info?.guest.phone || '');
  const firstName = (info?.guest.name || '').trim().split(/\s+/)[0] || '';
  const message = info
    ? `Namaste ${firstName}! 🌿\n\nYour ${info.propertyName} stay app (${checkInDate} → ${checkOutDate}):\n${url}\n\nComplete online check-in, get the Wi-Fi, order food to your room, book cabs and ask for anything you need. Please keep this link to yourself.`
    : '';
  const progress = info?.checkIn;

  return (
    <div className="bg-gradient-to-br from-forest-900 via-forest-950 to-forest-900 text-white p-5 rounded-2xl border border-forest-800 shadow-md space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-amber-300" />
          <h4 className="font-serif font-bold text-sm">Guest app link</h4>
        </div>
        {progress && (
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
              progress.registered >= progress.required ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
            }`}
          >
            <UserCheck className="w-3 h-3" /> Online check-in {progress.registered}/{progress.required}
          </span>
        )}
      </div>

      {loadFailed && (
        <p className="text-xs text-rose-200">
          Could not load the link status.{' '}
          <button type="button" onClick={() => void load()} className="underline font-bold">
            Retry
          </button>
        </p>
      )}
      {!info && !loadFailed && <div className="h-10 rounded-xl bg-white/10 animate-pulse" aria-hidden />}

      {info && url && (
        <>
          <div className="bg-white/10 p-2.5 rounded-xl border border-white/15 flex items-center gap-2">
            <div className="font-mono text-[11px] text-amber-200 truncate select-all flex-1">{url}</div>
            <button type="button" onClick={() => void copy()} className="min-h-[40px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-forest-950 font-bold text-xs flex items-center gap-1 shrink-0">
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3.5 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold text-xs flex items-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" /> Share on WhatsApp
            </a>
            <a href={url} target="_blank" rel="noopener noreferrer" className="min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 font-bold text-xs flex items-center gap-1.5 text-sand-200">
              <ExternalLink className="w-3.5 h-3.5" /> Open
            </a>
          </div>
          <p className="text-[11px] text-sand-300">Copy or share it now: for security only a fingerprint of the link is kept, so it cannot be shown again later.</p>
        </>
      )}

      {info && !url && info.link && (
        <div className="text-xs text-sand-200 space-y-1">
          <p className="flex items-center gap-1.5 text-white font-semibold">
            <Link2 className="w-3.5 h-3.5 text-amber-300" /> Link active · made {when(info.link.createdAt)}
            {info.link.createdByName ? ` by ${info.link.createdByName}` : ''}
          </p>
          <p>{info.link.lastUsedAt ? `Last opened ${when(info.link.lastUsedAt)}` : 'Not opened yet'} · works until {day(info.link.expiresAt)}</p>
          <p className="text-sand-300">To send it again, make a new link: the old one stops working.</p>
        </div>
      )}
      {info && !url && !info.link && <p className="text-xs text-sand-300">No link yet. Make one and send it to {info.guest.name || 'the guest'}.</p>}
      {info?.problem && <p className="text-xs text-amber-200">{info.problem}</p>}

      {info && (
        <div className="flex flex-wrap gap-2 pt-1">
          {info.canCreate && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act('create')}
              className="min-h-[44px] px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-forest-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {info.link || url ? 'New link (replaces the old one)' : 'Make guest app link'}
            </button>
          )}
          {info.link && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act('revoke')}
              className="min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 font-bold text-xs flex items-center gap-1.5 disabled:opacity-60"
            >
              <ShieldOff className="w-3.5 h-3.5" /> Turn off link
            </button>
          )}
        </div>
      )}
    </div>
  );
}
