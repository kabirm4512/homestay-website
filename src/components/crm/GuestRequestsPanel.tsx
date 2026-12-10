'use client';

import { useCallback, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Clock, PlayCircle, XCircle } from 'lucide-react';

interface StaffRequest {
  id: string;
  bookingId: string;
  bookingReference: string;
  guestName: string;
  roomNumber: number | null;
  label: string;
  group: string;
  scheduledFor: string;
  note: string;
  status: 'received' | 'in_progress' | 'done' | 'declined';
  declineReason: string;
  createdAt: string;
  updatedAt: string;
  updatedByName: string;
}

const GROUP: Record<string, string> = { housekeeping: 'Housekeeping', maintenance: 'Maintenance', front_desk: 'Front desk' };
const STATUS: Record<StaffRequest['status'], { label: string; cls: string }> = {
  received: { label: 'Received', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  in_progress: { label: 'In progress', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
  done: { label: 'Done', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  declined: { label: 'Declined', cls: 'bg-gray-100 text-gray-700 border-gray-300' },
};
const ago = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : `${Math.floor(mins / 60)} h ${mins % 60} min ago`;
};

/**
 * Operations → guest requests from the stay app (housekeeping, maintenance, front desk, cab
 * quotes). Staff move each from Received to In progress to Done, or decline it with a reason
 * the guest sees. Refreshes every few seconds like the rest of the staff screens.
 */
export default function GuestRequestsPanel({ showToast }: { showToast: (message: string, type?: 'success' | 'error' | 'info') => void }) {
  const [rows, setRows] = useState<StaffRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/stay-admin/requests', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error();
      setRows(json.requests);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => document.visibilityState === 'visible' && void load(), 5000);
    return () => clearInterval(id);
  }, [load]);

  const move = async (id: string, status: StaffRequest['status'], why?: string) => {
    setBusy(id);
    try {
      const res = await fetch('/api/stay-admin/requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status, reason: why }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) showToast(json?.error || 'Could not update the request.', 'error');
      else {
        setDeclining(null);
        setReason('');
        await load();
      }
    } catch {
      showToast('You appear to be offline. Nothing was changed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const open = (rows || []).filter((r) => r.status === 'received' || r.status === 'in_progress');
  const closed = (rows || []).filter((r) => r.status === 'done' || r.status === 'declined');
  const list = showClosed ? closed : open;

  return (
    <section className="bg-white rounded-3xl p-5 border border-[#E5DEC9] shadow-xs space-y-3" aria-labelledby="guest-requests-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="guest-requests-title" className="font-serif font-bold text-lg text-[#142820] flex items-center gap-2">
          <BellRing className="w-5 h-5 text-[#C5A059]" /> Guest requests
          {open.length > 0 && <span className="text-xs font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300 rounded-full px-2 py-0.5">{open.length} open</span>}
        </h3>
        <div className="flex rounded-xl border border-sand-300 overflow-hidden text-xs font-bold">
          <button type="button" onClick={() => setShowClosed(false)} className={`min-h-[40px] px-3 ${!showClosed ? 'bg-forest-900 text-white' : ''}`}>
            Open
          </button>
          <button type="button" onClick={() => setShowClosed(true)} className={`min-h-[40px] px-3 ${showClosed ? 'bg-forest-900 text-white' : ''}`}>
            Closed today
          </button>
        </div>
      </div>
      {failed && <p className="text-xs text-rose-700">Could not load guest requests. Retrying…</p>}
      {!rows && !failed && <div className="h-16 rounded-2xl bg-sand-100 animate-pulse" aria-hidden />}
      {rows && list.length === 0 && <p className="text-xs text-forest-600">{showClosed ? 'Nothing closed in the last day.' : 'No open guest requests.'}</p>}
      <ul className="space-y-2">
        {list.map((r) => (
          <li key={r.id} className="rounded-2xl border border-sand-200 p-3 text-xs space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-forest-950">
                  {r.roomNumber ? `Room ${r.roomNumber}` : r.bookingReference} · {r.label}
                </p>
                <p className="text-forest-600">
                  {GROUP[r.group] || r.group} · {r.guestName} · {ago(r.createdAt)}
                  {r.scheduledFor !== 'now' ? (
                    <span className="ml-1 inline-flex items-center gap-0.5 font-bold text-forest-900">
                      <Clock className="w-3 h-3" /> at {r.scheduledFor}
                    </span>
                  ) : (
                    <span className="ml-1 font-bold text-forest-900">· now</span>
                  )}
                </p>
                {r.note && <p className="mt-1 text-forest-800">“{r.note}”</p>}
                {r.status === 'declined' && r.declineReason && <p className="mt-1 text-rose-800">Declined: {r.declineReason}</p>}
                {r.updatedByName && r.status !== 'received' && <p className="text-forest-500">by {r.updatedByName}</p>}
              </div>
              <span className={`rounded-full border px-2 py-0.5 font-bold ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
            </div>
            {(r.status === 'received' || r.status === 'in_progress') && declining !== r.id && (
              <div className="flex flex-wrap gap-2">
                {r.status === 'received' && (
                  <button type="button" disabled={busy === r.id} onClick={() => void move(r.id, 'in_progress')} className="min-h-[40px] px-3 rounded-xl bg-sky-600 text-white font-bold flex items-center gap-1 disabled:opacity-50">
                    <PlayCircle className="w-4 h-4" /> Start
                  </button>
                )}
                <button type="button" disabled={busy === r.id} onClick={() => void move(r.id, 'done')} className="min-h-[40px] px-3 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1 disabled:opacity-50">
                  <CheckCircle2 className="w-4 h-4" /> Done
                </button>
                <button type="button" disabled={busy === r.id} onClick={() => setDeclining(r.id)} className="min-h-[40px] px-3 rounded-xl border border-sand-300 font-bold flex items-center gap-1 disabled:opacity-50">
                  <XCircle className="w-4 h-4" /> Decline
                </button>
              </div>
            )}
            {declining === r.id && (
              <div className="flex flex-wrap gap-2">
                <input
                  autoFocus
                  value={reason}
                  maxLength={300}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason (the guest sees this)"
                  className="flex-1 min-w-[180px] min-h-[40px] rounded-xl border border-sand-300 px-3"
                />
                <button type="button" disabled={busy === r.id || reason.trim().length < 3} onClick={() => void move(r.id, 'declined', reason.trim())} className="min-h-[40px] px-3 rounded-xl bg-rose-600 text-white font-bold disabled:opacity-50">
                  Decline
                </button>
                <button type="button" onClick={() => setDeclining(null)} className="min-h-[40px] px-3 rounded-xl border border-sand-300 font-bold">
                  Cancel
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
