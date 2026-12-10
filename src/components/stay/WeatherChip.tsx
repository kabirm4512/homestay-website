'use client';

import { useState } from 'react';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Sun } from 'lucide-react';
import Sheet from './Sheet';
import { useLang, useT } from './I18n';
import { formatDay } from '@/lib/stay/format';
import type { StayWeather, WeatherKind } from '@/lib/server/stay/weather';

const ICONS: Record<WeatherKind, typeof Sun> = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

/** Current temperature; tapping shows today's high and low and the next three days. */
export default function WeatherChip({ weather }: { weather: StayWeather }) {
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const Now = ICONS[weather.now.kind];
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-[44px] shrink-0 rounded-full border border-sand-300 bg-white px-3 flex items-center gap-1.5 text-sm font-bold text-forest-900"
        aria-label={`${t('weather.title')}: ${weather.now.temp}°C`}
      >
        <Now className="w-4 h-4 text-[#C5A059]" aria-hidden /> {weather.now.temp}°C
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('weather.title')} closeLabel={t('common.close')}>
        <div className="flex items-center gap-4 rounded-2xl bg-sand-50 p-4">
          <Now className="w-10 h-10 text-[#C5A059]" aria-hidden />
          <div>
            <p className="text-3xl font-bold text-forest-950">{weather.now.temp}°C</p>
            <p className="text-sm text-forest-700">{t(`weather.${weather.now.kind}`)}</p>
            <p className="text-sm font-semibold text-forest-800">{t('weather.highLow', { high: weather.today.high, low: weather.today.low })}</p>
          </div>
        </div>
        {weather.next.length > 0 && (
          <>
            <h3 className="mt-4 mb-2 text-xs font-bold uppercase tracking-wider text-forest-600">{t('weather.next')}</h3>
            <ul className="grid grid-cols-3 gap-2">
              {weather.next.map((d) => {
                const Icon = ICONS[d.kind];
                return (
                  <li key={d.date} className="rounded-2xl border border-sand-200 p-3 text-center">
                    <p className="text-xs font-bold text-forest-700">{formatDay(d.date, lang, { weekday: 'short', day: 'numeric' })}</p>
                    <Icon className="mx-auto my-1.5 w-6 h-6 text-[#C5A059]" aria-label={t(`weather.${d.kind}`)} />
                    <p className="text-sm font-bold text-forest-950">
                      {d.high}° <span className="font-normal text-forest-600">{d.low}°</span>
                    </p>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Sheet>
    </>
  );
}
