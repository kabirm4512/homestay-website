import { cache } from 'react';
import type { RoomSeasonalTariffs } from '@/types/crm';
import { DEFAULT_GST_CONFIG, GstConfig } from '@/lib/gst';
import { DEFAULT_SITE_CONTENT, resolveSiteContent, SiteContent } from '@/lib/site-content';
import { listRoomCategories } from './repos/rooms';
import { getCmsContent, getGstConfig, getTariffData } from './repos/settings';
import { log } from './logger';

/**
 * Everything the public pages render, read on the server so it is in the HTML that
 * crawlers and AI answer engines fetch. Pages, JSON-LD, the sitemap and llms.txt all read
 * this one object, so structured data can never disagree with the visible page.
 */
export interface PublicSiteData extends SiteContent {
  /** Saved room tariffs (for "from" rates); the live booking flow still prices on demand. */
  tariffs: Record<string, RoomSeasonalTariffs>;
  gstConfig: GstConfig;
  /** False when the backend could not be read at build time and the bundled defaults are shown. */
  live: boolean;
}

const READ_TIMEOUT_MS = 8_000;
let warnedDefaults = false;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Public site data timed out after ${ms} ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

async function readLive(): Promise<PublicSiteData> {
  const [rooms, cms, tariffData, gstConfig] = await Promise.all([
    listRoomCategories(),
    getCmsContent(),
    getTariffData(),
    getGstConfig(),
  ]);
  return { ...resolveSiteContent(rooms, cms), tariffs: tariffData.tariffs, gstConfig, live: true };
}

export const getPublicSiteData = cache(async (): Promise<PublicSiteData> => {
  try {
    return await withTimeout(readLive(), READ_TIMEOUT_MS);
  } catch (err) {
    // At build time (e.g. no DATABASE_URL locally) render the bundled defaults; the page is
    // regenerated from the backend on the first revalidation. At runtime, rethrow so the
    // previously generated page keeps being served instead of being replaced by defaults.
    if (process.env.NEXT_PHASE === 'phase-production-build') {
      // No seed prices: without saved tariffs no rate is published ("price on request").
      if (!warnedDefaults) log.warn('public_site.defaults', { error: (err as Error).message });
      warnedDefaults = true;
      return { ...DEFAULT_SITE_CONTENT, tariffs: {}, gstConfig: DEFAULT_GST_CONFIG, live: false };
    }
    throw err;
  }
});
