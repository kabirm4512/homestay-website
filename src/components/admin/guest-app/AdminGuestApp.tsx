'use client';

import { useState } from 'react';
import { MapPin, Smartphone } from 'lucide-react';
import AdminPlaces from './AdminPlaces';

type Tab = 'places';
const TABS: { id: Tab; label: string; icon: typeof MapPin }[] = [{ id: 'places', label: 'Explore places', icon: MapPin }];

/** Website Settings → Guest app: what guests see in the stay app (/stay). */
export default function AdminGuestApp() {
  const [tab, setTab] = useState<Tab>('places');
  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-[#E5DEC9] bg-white p-5 shadow-xs">
        <h2 className="flex items-center gap-2 font-serif text-xl font-bold text-[#142820]">
          <Smartphone className="h-5 w-5 text-[#C5A059]" /> Guest app
        </h2>
        <p className="mt-1 text-xs text-forest-600">Guests open the app from their private stay link. These settings change what they see there.</p>
        <nav className="mt-3 flex flex-wrap gap-2" aria-label="Guest app settings">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${tab === id ? 'border-forest-900 bg-forest-900 text-white' : 'border-sand-300 text-forest-800'}`}
            >
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </nav>
      </div>
      {tab === 'places' && <AdminPlaces />}
    </div>
  );
}
