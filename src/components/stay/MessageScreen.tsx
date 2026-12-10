import { MessageCircle, Phone } from 'lucide-react';
import { telHref, waHref } from '@/lib/contact-format';

/**
 * A single full-screen message with the contact buttons: link expired, no session,
 * booking cancelled. Server-rendered; no browser JavaScript of its own.
 */
export default function MessageScreen({
  propertyName,
  title,
  body,
  phone,
  phoneSecondary,
  whatsapp,
  callLabel,
  whatsappLabel,
  extra,
}: {
  propertyName: string;
  title: string;
  body: string;
  phone: string;
  phoneSecondary?: string;
  whatsapp: string;
  callLabel: string;
  whatsappLabel: string;
  extra?: React.ReactNode;
}) {
  return (
    <main className="min-h-[100dvh] bg-sand-50 flex items-center justify-center px-5 py-10 font-sans text-forest-950">
      <div className="w-full max-w-[400px] rounded-3xl bg-white border border-sand-200 shadow-sm p-6 text-center space-y-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#C5A059]">{propertyName}</p>
        <h1 className="font-serif text-2xl font-bold leading-snug">{title}</h1>
        <p className="text-[15px] leading-relaxed text-forest-700">{body}</p>
        <div className="grid gap-2 pt-2">
          <a href={telHref(phone)} className="min-h-[48px] rounded-2xl bg-forest-900 text-white font-bold flex items-center justify-center gap-2">
            <Phone className="w-4 h-4" aria-hidden /> {callLabel} · {phone}
          </a>
          {phoneSecondary ? (
            <a href={telHref(phoneSecondary)} className="min-h-[48px] rounded-2xl border border-sand-300 font-bold flex items-center justify-center gap-2">
              <Phone className="w-4 h-4" aria-hidden /> {phoneSecondary}
            </a>
          ) : null}
          <a href={waHref(whatsapp)} target="_blank" rel="noopener noreferrer" className="min-h-[48px] rounded-2xl bg-[#25D366] text-white font-bold flex items-center justify-center gap-2">
            <MessageCircle className="w-4 h-4" aria-hidden /> {whatsappLabel}
          </a>
          {extra}
        </div>
      </div>
    </main>
  );
}
