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

// ----------------------------------------------------------------------------------------
// Placeholder content that must never be shown as fact. The first website build shipped
// sample reviews and a sample "4.9 ★ Google Rating / 150+ guests" stat row; copies of them
// still sit in the CMS. They are recognised here and hidden until replaced with real ones.
// ----------------------------------------------------------------------------------------
const PLACEHOLDER_REVIEW_OPENINGS = [
  'Savera Homestay is an absolute gem in Darjeeling! The private mountain view balcony offered mesmerizing',
  'We spent a week working remotely from the Orchard Cottage.',
  'The cleanest and most peaceful homestay experience in the valley.',
  'Booked for our 5th anniversary and it exceeded every expectation.',
];

export function isPlaceholderReview(review: Pick<Review, 'review_text'>): boolean {
  const text = (review.review_text || '').trim();
  return PLACEHOLDER_REVIEW_OPENINGS.some((opening) => text.startsWith(opening));
}

/** Reviews that can be shown: real ones only. */
export function displayableReviews(reviews: Review[]): Review[] {
  return reviews.filter((r) => !isPlaceholderReview(r));
}

const PLACEHOLDER_STATS = [
  { value: '4.9 ★', label: 'Google Rating' },
  { value: '150+', label: 'Delighted Guests' },
];

/** The About stats row without the unverified sample figures. */
export function displayableStats(stats: AboutSectionData['stats'] | undefined): AboutSectionData['stats'] {
  return (stats || []).filter(
    (s) => !PLACEHOLDER_STATS.some((p) => p.value === s.value?.trim() && p.label === s.label?.trim())
  );
}
