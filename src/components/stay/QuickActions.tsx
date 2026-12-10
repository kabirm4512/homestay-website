'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  BellRing, BookOpen, Car, Check, Copy, Facebook, Gift, Globe, Info, Instagram, Link2, MapPin, MessageCircle, Phone, Star, UtensilsCrossed, Wifi,
} from 'lucide-react';
import Sheet from './Sheet';
import { useErrorText, useT } from './I18n';
import { stayApi } from '@/lib/stay/api';
import { telHref, waHref } from '@/lib/contact-format';
import type { QuickActionIcon } from '@/lib/stay/settings';

export interface ResolvedQuickAction {
  id: string;
  label: string;
  icon: QuickActionIcon;
  kind: 'link' | 'tel' | 'whatsapp' | 'sheet';
  /** Link: a /stay path (in-app), another site path or an https URL. tel / whatsapp: the number. */
  href?: string;
  sheet?: 'wifi' | 'weather' | 'contact';
}

const ICONS: Record<QuickActionIcon, typeof Wifi> = {
  bell: BellRing,
  book: BookOpen,
  wifi: Wifi,
  phone: Phone,
  message: MessageCircle,
  map: MapPin,
  star: Star,
  instagram: Instagram,
  facebook: Facebook,
  globe: Globe,
  car: Car,
  gift: Gift,
  utensils: UtensilsCrossed,
  info: Info,
  link: Link2,
};

function CopyButton({ value, label, done }: { value: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {}
      }}
      className="min-h-[44px] min-w-[44px] rounded-xl border border-sand-300 px-3 text-xs font-bold flex items-center gap-1"
    >
      {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />} {copied ? done : label}
    </button>
  );
}

/** The sideways row of quick actions (set up in admin) and the sheets some of them open. */
export default function QuickActions({
  actions,
  contact,
}: {
  actions: ResolvedQuickAction[];
  contact: { phone: string; phoneSecondary: string; whatsapp: string; address: string };
}) {
  const t = useT();
  const errorText = useErrorText();
  const [sheet, setSheet] = useState<null | 'wifi' | 'contact'>(null);
  const [wifi, setWifi] = useState<{ name: string; password: string; note: string }[] | null>(null);
  const [wifiError, setWifiError] = useState('');

  const openWifi = async () => {
    setSheet('wifi');
    if (wifi) return;
    setWifiError('');
    const r = await stayApi<{ networks: { name: string; password: string; note: string }[] }>('/api/stay/wifi');
    if (r.ok) setWifi(r.json.networks || []);
    else setWifiError(errorText(r.json?.code, r.status));
  };

  if (actions.length === 0) return null;
  const chip = 'flex w-[84px] shrink-0 flex-col items-center gap-1.5 rounded-2xl px-1 py-2 text-center min-h-[84px]';
  const circle = 'flex h-12 w-12 items-center justify-center rounded-full bg-white border border-sand-200 shadow-sm text-forest-800';
  const text = 'text-[11.5px] font-semibold leading-tight text-forest-800';

  return (
    <section aria-label={t('home.quickActions')}>
      <ul className="stay-scroll-x flex gap-1 overflow-x-auto px-3 pb-1">
        {actions.map((a) => {
          const Icon = ICONS[a.icon] || Link2;
          const body = (
            <>
              <span className={circle}>
                <Icon className="w-5 h-5" aria-hidden />
              </span>
              <span className={text}>{a.label}</span>
            </>
          );
          let el: React.ReactNode;
          if (a.kind === 'sheet') {
            el = (
              <button type="button" className={chip} onClick={() => (a.sheet === 'wifi' ? void openWifi() : setSheet('contact'))}>
                {body}
              </button>
            );
          } else if (a.kind === 'tel') {
            el = (
              <a className={chip} href={telHref(a.href || '')}>
                {body}
              </a>
            );
          } else if (a.kind === 'whatsapp') {
            el = (
              <a className={chip} href={waHref(a.href || '')} target="_blank" rel="noopener noreferrer">
                {body}
              </a>
            );
          } else if ((a.href || '').startsWith('/stay')) {
            el = (
              <Link className={chip} href={a.href!}>
                {body}
              </Link>
            );
          } else {
            // Other pages of the site and outside links load in full (not inside the app)
            const external = /^https?:/i.test(a.href || '');
            el = (
              <a className={chip} href={a.href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                {body}
              </a>
            );
          }
          return <li key={a.id}>{el}</li>;
        })}
      </ul>

      <Sheet open={sheet === 'wifi'} onClose={() => setSheet(null)} title={t('wifi.title')} closeLabel={t('common.close')}>
        {!wifi && !wifiError && <div className="h-24 rounded-2xl bg-sand-100 animate-pulse" aria-label={t('common.loading')} />}
        {wifiError && <p className="text-sm text-rose-700">{wifiError}</p>}
        {wifi && wifi.length === 0 && <p className="text-sm text-forest-700">{t('wifi.none')}</p>}
        {wifi && wifi.length > 0 && (
          <ul className="space-y-3">
            {wifi.map((n) => (
              <li key={n.name} className="rounded-2xl border border-sand-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-forest-600">{t('wifi.network')}</p>
                    <p className="font-mono text-base font-bold text-forest-950 break-all">{n.name}</p>
                  </div>
                  <CopyButton value={n.name} label={t('common.copy')} done={t('common.copied')} />
                </div>
                {n.password && (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-forest-600">{t('wifi.password')}</p>
                      <p className="font-mono text-base font-bold text-forest-950 break-all">{n.password}</p>
                    </div>
                    <CopyButton value={n.password} label={t('common.copy')} done={t('common.copied')} />
                  </div>
                )}
                {n.note && <p className="text-sm text-forest-700">{n.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </Sheet>

      <Sheet open={sheet === 'contact'} onClose={() => setSheet(null)} title={t('contact.title')} closeLabel={t('common.close')}>
        <div className="grid gap-2">
          <a href={telHref(contact.phone)} className="min-h-[48px] rounded-2xl bg-forest-900 text-white font-bold flex items-center justify-center gap-2">
            <Phone className="w-4 h-4" aria-hidden /> {contact.phone}
          </a>
          {contact.phoneSecondary && (
            <a href={telHref(contact.phoneSecondary)} className="min-h-[48px] rounded-2xl border border-sand-300 font-bold flex items-center justify-center gap-2">
              <Phone className="w-4 h-4" aria-hidden /> {contact.phoneSecondary}
            </a>
          )}
          <a href={waHref(contact.whatsapp)} target="_blank" rel="noopener noreferrer" className="min-h-[48px] rounded-2xl bg-[#25D366] text-white font-bold flex items-center justify-center gap-2">
            <MessageCircle className="w-4 h-4" aria-hidden /> {t('contact.whatsapp')}
          </a>
          {contact.address && (
            <p className="pt-2 text-sm text-forest-700">
              <span className="font-bold">{t('contact.address')}: </span>
              {contact.address}
            </p>
          )}
        </div>
      </Sheet>
    </section>
  );
}
