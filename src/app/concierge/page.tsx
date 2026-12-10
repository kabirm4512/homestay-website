'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, BedDouble, MessageCircle, PhoneCall, QrCode } from 'lucide-react';
import { useSiteContact, telHref, waHref } from '@/lib/contact';

/**
 * The printed in-room QR standees open /concierge?room=<n>&t=<secret>. The sign-in step is
 * unchanged (the server checks the room's secret, or the mobile number on the booking, and
 * signs the device in to the stay); the stay itself is the guest app at /stay. The QR works
 * only for a guest who is checked in, or for today's arrival.
 */
function goToStay() {
  window.location.replace('/stay');
}

type View = 'checking' | 'verify' | 'no_stay' | 'no_room' | 'error';

function ConciergeContent() {
  const contact = useSiteContact();
  const searchParams = useSearchParams();
  const roomParam = searchParams.get('room') || '';
  // Secret token printed in the room's QR code: proves the device is in that room.
  const qrToken = searchParams.get('t') || '';
  const [room, setRoom] = useState<string>('');
  const [view, setView] = useState<View>('checking');
  const [verifyPhone, setVerifyPhone] = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [busy, setBusy] = useState(false);

  /** Asks the server about the room; it signs this device in when the QR or the mobile number matches. */
  const check = async (roomNum: string, phone?: string): Promise<'stay' | 'verify' | 'no_stay' | 'error' | 'rate_limited'> => {
    try {
      const params = new URLSearchParams({ room: roomNum });
      if (qrToken) params.set('t', qrToken);
      if (phone) params.set('phone', phone);
      const res = await fetch(`/api/checkin?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.status === 429) return 'rate_limited';
      if (!res.ok || !data?.success) return 'error';
      if (data.booking) return 'stay';
      return data.requiresVerification ? 'verify' : 'no_stay';
    } catch {
      return 'error';
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let roomNum = /^\d{1,4}$/.test(roomParam) ? roomParam : '';
      try {
        if (roomNum) sessionStorage.setItem('savera_guest_room', roomNum);
        else roomNum = sessionStorage.getItem('savera_guest_room') || '';
      } catch {}
      if (!roomNum) {
        // Already signed in on this device? Go straight to the stay.
        const s = await fetch('/api/guest/session', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
        if (s?.success && s.booking) return goToStay();
        if (!cancelled) setView('no_room');
        return;
      }
      if (!cancelled) setRoom(roomNum);
      const result = await check(roomNum);
      if (cancelled) return;
      if (result === 'stay') return goToStay();
      setView(result === 'verify' ? 'verify' : result === 'no_stay' ? 'no_stay' : 'error');
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomParam, qrToken]);

  const handleVerifyPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError('');
    const digits = verifyPhone.replace(/[^0-9]/g, '');
    if (digits.length < 10) {
      setVerifyError('Please enter the 10-digit mobile number used for your booking.');
      return;
    }
    setBusy(true);
    const result = await check(room, digits);
    setBusy(false);
    if (result === 'stay') return goToStay();
    setVerifyError(
      result === 'rate_limited'
        ? 'Too many attempts. Please wait a few minutes or call reception.'
        : result === 'error'
        ? 'Could not reach reception. Please check your connection and try again.'
        : 'That number does not match the guest staying in this room.'
    );
  };

  const card = 'w-full max-w-sm rounded-3xl bg-white border border-sand-200 shadow-sm p-6 space-y-4 text-center';
  const contacts = (
    <div className="grid gap-2">
      <a href={telHref(contact.frontDeskPhone)} className="min-h-[48px] rounded-2xl bg-forest-900 text-white font-bold flex items-center justify-center gap-2">
        <PhoneCall className="w-4 h-4" /> Call reception · {contact.frontDeskPhone}
      </a>
      <a href={waHref(contact.frontDeskWhatsapp)} target="_blank" rel="noopener noreferrer" className="min-h-[48px] rounded-2xl bg-[#25D366] text-white font-bold flex items-center justify-center gap-2">
        <MessageCircle className="w-4 h-4" /> WhatsApp reception
      </a>
    </div>
  );

  return (
    <main className="min-h-[100dvh] bg-sand-50 flex items-center justify-center px-5 py-10 font-sans text-forest-950">
      {view === 'checking' && (
        <div className="w-full max-w-sm space-y-3" aria-busy="true">
          <div className="h-8 w-1/2 mx-auto rounded-xl bg-sand-200 animate-pulse" />
          <div className="h-48 rounded-3xl bg-sand-200 animate-pulse" />
        </div>
      )}

      {view === 'verify' && (
        <form onSubmit={handleVerifyPhone} className={card}>
          <BedDouble className="w-8 h-8 mx-auto text-[#C5A059]" />
          <h1 className="font-serif text-xl font-bold">Room {room}</h1>
          <p className="text-sm text-forest-700">Enter the mobile number used for your booking to open your stay.</p>
          <input
            type="tel"
            inputMode="tel"
            value={verifyPhone}
            onChange={(e) => setVerifyPhone(e.target.value)}
            placeholder="98765 43210"
            aria-label="Mobile number"
            className="w-full min-h-[48px] rounded-xl border border-sand-300 px-3 text-center font-mono text-lg"
          />
          {verifyError && (
            <p className="text-sm text-rose-700 flex items-start gap-1.5 text-left" role="alert">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> {verifyError}
            </p>
          )}
          <button type="submit" disabled={busy} className="w-full min-h-[48px] rounded-2xl bg-forest-900 text-white font-bold disabled:opacity-60">
            {busy ? 'Checking…' : 'Open my stay'}
          </button>
        </form>
      )}

      {(view === 'no_stay' || view === 'error') && (
        <div className={card}>
          <BedDouble className="w-8 h-8 mx-auto text-[#C5A059]" />
          <h1 className="font-serif text-xl font-bold">{view === 'no_stay' ? `No stay is open for Room ${room} right now` : 'We could not open your stay'}</h1>
          <p className="text-sm text-forest-700">
            {view === 'no_stay'
              ? 'The room QR opens your stay once you are checked in, or on your arrival day. You can also sign in with your Booking ID.'
              : 'Please check your connection and scan the QR code again, or sign in with your Booking ID.'}
          </p>
          <a href="/guest-portal" className="block min-h-[48px] rounded-2xl border border-sand-300 font-bold leading-[48px]">
            Sign in with Booking ID
          </a>
          {contacts}
        </div>
      )}

      {view === 'no_room' && (
        <div className={card}>
          <QrCode className="w-8 h-8 mx-auto text-[#C5A059]" />
          <h1 className="font-serif text-xl font-bold">Scan the QR code in your room</h1>
          <p className="text-sm text-forest-700">The QR standee in your room opens your stay. You can also sign in with your Booking ID.</p>
          <a href="/guest-portal" className="block min-h-[48px] rounded-2xl border border-sand-300 font-bold leading-[48px]">
            Sign in with Booking ID
          </a>
          {contacts}
        </div>
      )}
    </main>
  );
}

export default function ConciergePage() {
  return (
    <Suspense fallback={<main className="min-h-[100dvh] bg-sand-50" />}>
      <ConciergeContent />
    </Suspense>
  );
}
