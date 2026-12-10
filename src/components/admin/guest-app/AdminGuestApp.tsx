'use client';

import { useState } from 'react';
import { BellRing, BookOpen, ChefHat, Image as ImageIcon, Link2, MapPin, MessageSquareHeart, Smartphone, Wifi } from 'lucide-react';
import { useCRM } from '@/context/CRMContext';
import AdminPlaces from './AdminPlaces';
import AdminWifi from './AdminWifi';
import AdminFeedback from './AdminFeedback';
import { KitchenTab, LinksTab, LookTab, RequestsTab, RulesTab } from './MainTabs';
import { SaveBar, useGuestAppSection } from './shared';
import type { GuestAppSettings } from '@/lib/stay/settings';

type Tab = 'look' | 'rules' | 'links' | 'places' | 'requests' | 'kitchen' | 'wifi' | 'feedback';
const TABS: { id: Tab; label: string; icon: typeof MapPin; adminOnly?: boolean }[] = [
  { id: 'look', label: 'Look & Home', icon: ImageIcon },
  { id: 'rules', label: 'House rules & ID note', icon: BookOpen },
  { id: 'links', label: 'Weather & links', icon: Link2 },
  { id: 'places', label: 'Explore places', icon: MapPin },
  { id: 'requests', label: 'Requests', icon: BellRing },
  { id: 'kitchen', label: 'Kitchen hours', icon: ChefHat },
  { id: 'wifi', label: 'Wi-Fi', icon: Wifi, adminOnly: true },
  { id: 'feedback', label: 'Feedback', icon: MessageSquareHeart },
];
const MAIN_TABS: Tab[] = ['look', 'rules', 'links', 'requests', 'kitchen'];

/** Website Settings → Guest app: what guests see in the stay app (/stay). */
export default function AdminGuestApp() {
  const { currentUser } = useCRM();
  const isAdmin = currentUser?.role === 'admin';
  const [tab, setTab] = useState<Tab>('look');
  // The tabs that edit the main guest-app settings share one draft and one Save bar.
  const main = useGuestAppSection<GuestAppSettings>('main');
  const tabs = TABS.filter((t) => !t.adminOnly || isAdmin);

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-[#E5DEC9] bg-white p-5 shadow-xs">
        <h2 className="flex items-center gap-2 font-serif text-xl font-bold text-[#142820]">
          <Smartphone className="h-5 w-5 text-[#C5A059]" /> Guest app
        </h2>
        <p className="mt-1 text-xs text-forest-600">Guests open the app from their private stay link (booking drawer → Guest app). These settings change what they see there.</p>
        <nav className="mt-3 flex flex-wrap gap-2" aria-label="Guest app settings">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${tab === id ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 text-forest-800'}`}
            >
              <Icon className="h-4 w-4" /> {label}
              {MAIN_TABS.includes(id) && main.dirty && <span className="h-2 w-2 rounded-full bg-amber-500" aria-label="unsaved" />}
            </button>
          ))}
        </nav>
      </div>

      {MAIN_TABS.includes(tab) &&
        (main.error ? (
          <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{main.error}</p>
        ) : !main.draft ? (
          <div className="h-40 animate-pulse rounded-3xl bg-sand-100" aria-hidden />
        ) : (
          <>
            {tab === 'look' && <LookTab value={main.draft} onChange={main.setDraft} />}
            {tab === 'rules' && <RulesTab value={main.draft} onChange={main.setDraft} />}
            {tab === 'links' && <LinksTab value={main.draft} onChange={main.setDraft} />}
            {tab === 'requests' && <RequestsTab value={main.draft} onChange={main.setDraft} />}
            {tab === 'kitchen' && <KitchenTab value={main.draft} onChange={main.setDraft} />}
            <SaveBar dirty={main.dirty} saving={main.saving} onSave={() => void main.save()} onReset={main.reset} />
          </>
        ))}
      {tab === 'places' && <AdminPlaces />}
      {tab === 'wifi' && isAdmin && <AdminWifi />}
      {tab === 'feedback' && <AdminFeedback />}
    </div>
  );
}
