'use client';

import { useSiteContact, telHref } from '@/lib/contact';
import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ShieldCheck, Phone, PhoneCall, Calendar, AlertCircle, ArrowRight, Trees } from 'lucide-react';
import { normalizePhone } from '@/lib/phone';

/**
 * Guest sign-in with Booking ID + mobile number (both must match the reservation). The
 * stay itself is the guest app at /stay: once signed in, the browser goes there. Links the
 * desk sent earlier (?booking=…&phone=…) still sign the guest in automatically.
 */
function goToStay() {
  window.location.replace('/stay');
}

function GuestPortalContent() {
  const contact = useSiteContact();
  const searchParams = useSearchParams();
  const urlBooking = searchParams.get('booking') || searchParams.get('query') || '';
  const urlPhone = searchParams.get('phone') || '';

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [inputBookingId, setInputBookingId] = useState<string>(urlBooking);
  const [inputPhone, setInputPhone] = useState<string>(urlPhone);
  const [loginError, setLoginError] = useState<string>('');
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);

  // Session restore & URL authentication on mount. The signed-in booking lives in an
  // httpOnly cookie set by the server; nothing is kept in the browser.
  useEffect(() => {
    let cancelled = false;
    const initSession = async () => {
      try {
        try {
          localStorage.removeItem('savera_guest_portal_session'); // old insecure copy
        } catch {}
        if (urlBooking && urlPhone) {
          const res = await fetch('/api/guest/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reference: urlBooking, phone: urlPhone }),
          });
          const json = await res.json().catch(() => null);
          if (res.ok && json?.success && json.booking) return goToStay();
        }
        const res = await fetch('/api/guest/session', { cache: 'no-store' });
        const json = await res.json().catch(() => null);
        if (json?.success && json.booking) return goToStay();
      } catch {
        // offline: show the form
      }
      if (!cancelled) setIsLoading(false);
    };
    void initSession();
    return () => {
      cancelled = true;
    };
  }, [urlBooking, urlPhone]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const cleanBk = inputBookingId.trim();
    const cleanPh = normalizePhone(inputPhone);
    if (!cleanBk) {
      setLoginError('Please enter your Booking ID.');
      return;
    }
    if (!cleanPh || cleanPh.length < 10) {
      setLoginError('Please enter your registered 10-digit mobile phone number.');
      return;
    }
    setIsAuthenticating(true);
    try {
      const res = await fetch('/api/guest/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: cleanBk, phone: cleanPh }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json.booking) return goToStay();
      setLoginError(
        res.status === 429
          ? 'Too many attempts. Please wait a few minutes or call the front desk.'
          : json?.error || `No reservation found for Booking ID "${cleanBk}" with that mobile number. Please check both, or call reception.`
      );
    } catch {
      setLoginError('Unable to connect to reception server. Please check your connection or call front desk.');
    }
    setIsAuthenticating(false);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-sand-50 flex items-center justify-center p-4" aria-busy="true">
        <div className="w-full max-w-md space-y-3">
          <div className="h-10 w-2/3 mx-auto rounded-xl bg-sand-200 animate-pulse" />
          <div className="h-64 rounded-3xl bg-sand-200 animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F7FF] flex flex-col font-sans">
      <header className="bg-[#0B1733] text-white border-b border-[#1E2D4A] shadow-md sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-[#25479E] border border-[#3B62C7] flex items-center justify-center shadow-sm">
              <Trees className="w-5 h-5 text-amber-300" />
            </div>
            <span className="font-bold text-lg block leading-tight text-white tracking-tight" style={{ fontFamily: 'var(--font-outfit), sans-serif' }}>
              Savera Homestay
            </span>
          </div>
          <a
            href={telHref(contact.frontDeskPhone)}
            className="inline-flex min-h-[44px] items-center space-x-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#FE6E00] to-[#EA580C] text-white font-bold text-xs shadow-md"
          >
            <PhoneCall className="w-4 h-4 text-white" />
            <span>Call Front Desk</span>
          </a>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-sand-300 overflow-hidden">
          <div className="h-2 bg-gradient-to-r from-[#25479E] via-[#FE6E00] to-[#25479E]" />
          <div className="p-6 sm:p-8 space-y-6 text-center">
            <div>
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#25479E]/10 border border-[#25479E]/20 text-[#25479E] flex items-center justify-center mb-3">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#0B1733] tracking-tight" style={{ fontFamily: 'var(--font-outfit), sans-serif' }}>
                Your stay
              </h1>
              <p className="text-xs text-gray-600 mt-1.5 leading-relaxed">
                Enter your Booking ID and registered mobile number to open your stay: online check-in, food to your room, cabs, requests and your bill.
              </p>
            </div>

            {loginError && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-left text-xs text-rose-800 flex items-start space-x-2.5" role="alert">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <p className="font-semibold flex-1">{loginError}</p>
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="space-y-4 text-left">
              <div>
                <label htmlFor="gp-booking" className="text-xs font-bold text-[#0B1733] block mb-1.5">
                  Booking ID *
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="gp-booking"
                    type="text"
                    required
                    value={inputBookingId}
                    onChange={(e) => setInputBookingId(e.target.value)}
                    placeholder="e.g. SH-2K2609001 or WP-2026-823"
                    className="w-full pl-10 pr-3.5 py-3 rounded-xl border border-gray-300 bg-sand-50/50 text-[#0B1733] font-mono font-bold text-sm focus:bg-white focus:ring-2 focus:ring-[#25479E] focus:outline-none uppercase placeholder:normal-case placeholder:font-sans placeholder:font-normal"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="gp-phone" className="text-xs font-bold text-[#0B1733] block mb-1.5">
                  Phone Number *
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="gp-phone"
                    type="tel"
                    required
                    value={inputPhone}
                    onChange={(e) => setInputPhone(e.target.value)}
                    placeholder="e.g. 98765 43210"
                    className="w-full pl-10 pr-3.5 py-3 rounded-xl border border-gray-300 bg-sand-50/50 text-[#0B1733] font-mono font-bold text-sm focus:bg-white focus:ring-2 focus:ring-[#25479E] focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={isAuthenticating}
                className="w-full min-h-[48px] px-4 bg-gradient-to-r from-[#FE6E00] to-[#EA580C] text-white rounded-xl font-bold text-sm shadow-[0_4px_14px_rgba(254,110,0,0.35)] flex items-center justify-center space-x-2 disabled:opacity-60"
              >
                <span>{isAuthenticating ? 'Verifying reservation…' : 'Open my stay'}</span>
                {!isAuthenticating && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function GuestPortalPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-sand-50" />}>
      <GuestPortalContent />
    </Suspense>
  );
}
