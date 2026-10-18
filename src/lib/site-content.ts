import type { Room, HeroSlide, AboutSectionData, SiteInfo, Review } from '@/types';
import {
  INITIAL_ROOMS,
  INITIAL_HERO_SLIDES,
  INITIAL_ABOUT_DATA,
  INITIAL_SITE_INFO,
  INITIAL_REVIEWS,
} from '@/lib/mock-data';

/**
 * The public website's content, resolved from the backend (rooms + CMS) with the bundled
 * defaults filling any gap. Used by the server render and by the browser's live refresh,
 * so both always pick the same values.
 */
export interface SiteContent {
  rooms: Room[];
  heroSlides: HeroSlide[];
  aboutData: AboutSectionData;
  siteInfo: SiteInfo;
  reviews: Review[];
}

export const DEFAULT_SITE_CONTENT: SiteContent = {
  rooms: INITIAL_ROOMS,
  heroSlides: INITIAL_HERO_SLIDES,
  aboutData: INITIAL_ABOUT_DATA,
  siteInfo: INITIAL_SITE_INFO,
  reviews: INITIAL_REVIEWS,
};

export function resolveSiteContent(
  rooms: Room[] | null | undefined,
  cms: Partial<{ heroSlides: HeroSlide[]; aboutData: AboutSectionData; siteInfo: SiteInfo; reviews: Review[] }> | null | undefined
): SiteContent {
  return {
    rooms: Array.isArray(rooms) && rooms.length > 0 ? rooms : DEFAULT_SITE_CONTENT.rooms,
    heroSlides: cms?.heroSlides?.length ? cms.heroSlides : DEFAULT_SITE_CONTENT.heroSlides,
    aboutData: cms?.aboutData?.headline ? cms.aboutData : DEFAULT_SITE_CONTENT.aboutData,
    siteInfo: cms?.siteInfo?.name ? cms.siteInfo : DEFAULT_SITE_CONTENT.siteInfo,
    reviews: cms?.reviews?.length ? cms.reviews : DEFAULT_SITE_CONTENT.reviews,
  };
}
