'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Eye, FileImage, Globe2, Loader2, RotateCcw, UserCheck } from 'lucide-react';
import { adminRequestJson } from '@/lib/admin-api';
import { DOC_TYPE_DESK_LABEL, RegistrationData, VISA_TYPE_LABEL } from '@/lib/stay/registration';

export interface StaffRegistration {
  id: string;
  slot: number;
  isChild: boolean;
  status: 'draft' | 'submitted' | 'verified';
  data: RegistrationData;
  files: { front: string | null; back: string | null; visa: string | null };
  submittedAt: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
}

export interface RegistrationsSummary {
  adults: number;
  children: number;
  progress: { registered: number; required: number };
  registrations: StaffRegistration[];
}

const STATUS: Record<StaffRegistration['status'], { label: string; cls: string }> = {
  draft: { label: 'In progress', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  submitted: { label: 'Registered', cls: 'bg-blue-100 text-blue-900 border-blue-300' },
  verified: { label: 'Verified', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
};

/** Loads a booking's online check-in cards for staff (ID numbers masked). */
export function useRegistrations(bookingId: string | null) {
  const [summary, setSummary] = useState<RegistrationsSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    if (!bookingId) return;
    try {
      const res = await fetch(`/api/stay-admin/registrations?bookingId=${encodeURIComponent(bookingId)}`, { cache: 'no-store', credentials: 'same-origin' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error();
      setSummary(json);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [bookingId]);
  useEffect(() => {
    setSummary(null);
    void load();
  }, [load]);
  return { summary, failed, reload: load };
}

/**
 * The desk's view of a booking's online check-in: each guest's registration and documents so
 * staff can verify them. Passport and visa numbers stay masked until a manager presses
 * "Show numbers" (recorded in the audit log). Verifying a card never checks the guest in.
 */
export default function GuestRegistrationsPanel({
  bookingId,
  showToast,
  compact = false,
  onLoaded,
}: {
  bookingId: string;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  compact?: boolean;
  onLoaded?: (s: RegistrationsSummary) => void;
}) {
  const { summary, failed, reload } = useRegistrations(bookingId);
  const [busy, setBusy] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, { docNumber: string; visaNumber: string }>>({});

  useEffect(() => {
    if (summary) onLoaded?.(summary);
  }, [summary, onLoaded]);

  const act = async (id: string, action: 'reveal' | 'verify' | 'reopen') => {
    setBusy(`${id}:${action}`);
    const r = await adminRequestJson<{ docNumber: string; visaNumber: string }>('/api/stay-admin/registrations', { method: 'POST', body: { id, action } });
    setBusy(null);
    if (!r.ok || !r.data) {
      showToast(r.error || 'Could not update the registration.', 'error');
      return;
    }
    if (action === 'reveal') setRevealed((m) => ({ ...m, [id]: { docNumber: r.data!.docNumber, visaNumber: r.data!.visaNumber } }));
    else {
      showToast(action === 'verify' ? 'Registration verified.' : 'Reopened: the guest can edit this card again.');
      await reload();
    }
  };

  if (failed) return <p className="text-xs text-rose-700">Could not load the online check-in details.</p>;
  if (!summary) return <div className="h-14 rounded-2xl bg-sand-100 animate-pulse" aria-hidden />;
  const { progress, registrations } = summary;
  // In the check-in screen, say nothing when the guest app was not used.
  if (compact && registrations.length === 0) return null;
  const label = (r: StaffRegistration) => (r.isChild ? 'Child' : r.slot === 1 ? 'Guest 1 (lead)' : `Guest ${r.slot}`);

  return (
    <section className="rounded-2xl border border-sand-200 bg-white p-3 space-y-2 text-xs text-forest-950" aria-label="Online check-in">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold flex items-center gap-1.5">
          <UserCheck className="w-4 h-4 text-[#C5A059]" /> Online check-in
        </p>
        <span className={`rounded-full border px-2 py-0.5 font-mono font-bold ${progress.registered >= progress.required ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-sand-50 border-sand-300'}`}>
          {progress.registered}/{progress.required} adults registered
        </span>
      </div>
      {registrations.length === 0 && <p className="text-forest-600">No guest has started online check-in yet.</p>}
      <ul className="space-y-2">
        {registrations.map((r) => {
          const d = r.data;
          const shown = revealed[r.id];
          return (
            <li key={r.id} className="rounded-xl border border-sand-200 p-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="font-bold">
                  {label(r)} · {d.fullName || <span className="font-normal text-forest-500">no name yet</span>}
                </p>
                <span className={`rounded-full border px-2 py-0.5 font-bold ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
              </div>
              <p className="text-forest-700">
                {d.foreign ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-blue-900">
                    <Globe2 className="w-3.5 h-3.5" /> {d.country || 'Foreign national'} · Passport
                  </span>
                ) : (
                  <>Indian{d.docType ? ` · ${DOC_TYPE_DESK_LABEL[d.docType]}` : ''}</>
                )}
                {!compact && (d.phone || d.city) ? ` · ${[d.phone, d.city].filter(Boolean).join(' · ')}` : ''}
              </p>
              {!compact && d.address && <p className="text-forest-600">{d.address}</p>}
              {d.foreign && (
                <div className="rounded-lg bg-blue-50/60 p-2 grid grid-cols-2 gap-x-3 gap-y-0.5">
                  <span>Passport: <strong className="font-mono">{shown ? shown.docNumber : d.docNumber || '—'}</strong></span>
                  <span>Visa: <strong className="font-mono">{shown ? shown.visaNumber : d.visaNumber || '—'}</strong></span>
                  <span>Visa type: {d.visaType ? VISA_TYPE_LABEL[d.visaType] : '—'}</span>
                  <span>Valid until: {d.visaExpiry || '—'}</span>
                  <span>Arrived in India: {d.arrivalDate || '—'}</span>
                  <span>From: {d.arrivedFrom || '—'}</span>
                  <span className="col-span-2">Next destination: {d.nextDestination || '—'}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                {(['front', 'back', 'visa'] as const)
                  .filter((s) => r.files[s])
                  .map((s) => (
                    <a
                      key={s}
                      href={r.files[s]!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-sand-300 px-2 font-semibold hover:bg-sand-50"
                    >
                      <FileImage className="w-3.5 h-3.5" /> {s === 'front' ? (d.foreign ? 'Passport' : 'Front') : s === 'back' ? 'Back' : 'Visa page'}
                    </a>
                  ))}
                {d.foreign && !shown && (
                  <button type="button" disabled={busy === `${r.id}:reveal`} onClick={() => void act(r.id, 'reveal')} className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-blue-300 px-2 font-bold text-blue-900">
                    <Eye className="w-3.5 h-3.5" /> Show numbers
                  </button>
                )}
                <span className="ml-auto" />
                {r.status === 'submitted' && (
                  <button type="button" disabled={Boolean(busy)} onClick={() => void act(r.id, 'verify')} className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 font-bold text-white disabled:opacity-50">
                    {busy === `${r.id}:verify` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Verify
                  </button>
                )}
                {r.status !== 'draft' && (
                  <button type="button" disabled={Boolean(busy)} onClick={() => void act(r.id, 'reopen')} className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-sand-300 px-2 font-bold disabled:opacity-50" title="Let the guest edit this card again">
                    <RotateCcw className="w-3.5 h-3.5" /> Reopen
                  </button>
                )}
              </div>
              {r.verifiedBy && r.status === 'verified' && <p className="text-forest-500">Verified by {r.verifiedBy}</p>}
            </li>
          );
        })}
      </ul>
      {!compact && <p className="text-[11px] text-forest-500">Verifying a registration does not check the guest in. Form C for foreign nationals is still filed by the desk.</p>}
    </section>
  );
}
