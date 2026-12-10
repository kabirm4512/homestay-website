import { log } from '../logger';

/**
 * Weather from Open-Meteo for the latitude/longitude in Guest app settings, cached for about
 * 30 minutes. Any failure returns null and the Home screen simply hides the chip.
 *
 * Open-Meteo's free endpoint is for non-commercial use. If the owner takes their paid plan,
 * set OPEN_METEO_API_KEY and the customer endpoint is used instead (no code change).
 */

export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';

export interface StayWeather {
  now: { temp: number; kind: WeatherKind };
  today: { high: number; low: number; kind: WeatherKind };
  next: { date: string; high: number; low: number; kind: WeatherKind }[];
}

/** WMO weather codes → a few kinds the app can name and draw. */
export function weatherKind(code: number): WeatherKind {
  if (code === 0) return 'clear';
  if (code === 1 || code === 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloudy';
}

const memo = new Map<string, { at: number; value: StayWeather }>();
const TTL_MS = 30 * 60 * 1000;

export async function getStayWeather(lat: number | null, lng: number | null): Promise<StayWeather | null> {
  if (lat === null || lng === null) return null;
  const key = `${lat},${lng}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const apiKey = process.env.OPEN_METEO_API_KEY || '';
  const host = apiKey ? 'https://customer-api.open-meteo.com' : 'https://api.open-meteo.com';
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    current: 'temperature_2m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    timezone: 'Asia/Kolkata',
    forecast_days: '4',
    ...(apiKey ? { apikey: apiKey } : {}),
  });
  try {
    const res = await fetch(`${host}/v1/forecast?${params}`, { next: { revalidate: 1800 }, signal: AbortSignal.timeout(2500) });
    if (!res.ok) return null;
    const j = await res.json();
    const d = j?.daily;
    if (typeof j?.current?.temperature_2m !== 'number' || !Array.isArray(d?.time) || d.time.length < 1) return null;
    const round = (v: unknown) => Math.round(Number(v));
    const value: StayWeather = {
      now: { temp: round(j.current.temperature_2m), kind: weatherKind(Number(j.current.weather_code)) },
      today: { high: round(d.temperature_2m_max[0]), low: round(d.temperature_2m_min[0]), kind: weatherKind(Number(d.weather_code[0])) },
      next: d.time.slice(1, 4).map((date: string, i: number) => ({
        date,
        high: round(d.temperature_2m_max[i + 1]),
        low: round(d.temperature_2m_min[i + 1]),
        kind: weatherKind(Number(d.weather_code[i + 1])),
      })),
    };
    if ([value.now.temp, value.today.high, value.today.low].some((n) => !Number.isFinite(n))) return null;
    memo.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    log.warn('stay.weather_unavailable', { error: (err as Error)?.name || 'error' });
    return null;
  }
}
