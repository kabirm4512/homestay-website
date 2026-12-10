import ExploreView, { ExplorePlace } from '@/components/stay/ExploreView';
import ClosedTab from '@/components/stay/ClosedTab';
import { getStayContextForPage } from '@/lib/server/stay/context';
import { getPlaces, getPropertyInfo } from '@/lib/server/stay/settings-repo';
import { loadOfferCatalog } from '@/lib/server/stay/offers';
import { dictionaryFor, requestLang } from '@/lib/stay/i18n/dictionaries';
import { translate } from '@/lib/stay/i18n/t';

export const dynamic = 'force-dynamic';

/** Explore: the owner's published places, by category. */
export default async function ExplorePage() {
  const ctx = await getStayContextForPage();
  if (!ctx) return null;
  if (!ctx.caps.explore) return <ClosedTab tab="explore" />;
  const [lang, places, property, catalog] = await Promise.all([
    requestLang(),
    getPlaces(),
    getPropertyInfo(),
    ctx.caps.allRides ? loadOfferCatalog(ctx) : Promise.resolve(null),
  ]);
  const t = (k: string, v?: Record<string, string | number>) => translate(dictionaryFor(lang), k, v);
  const published: ExplorePlace[] = places
    .filter((p) => p.published)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map(({ id, name, category, photos, description, lat, lng, distanceNote, bestTime }) => ({ id, name, category, photos, description, lat, lng, distanceNote, bestTime }));
  // A cab to a place goes through the ride offer's quote option (destination filled in).
  const ride = catalog?.rides.find((r) => r.quoteDates.length > 0) || null;

  return (
    <div className="space-y-4 px-4 pt-4 pb-[88px]">
      <div>
        <h1 className="font-serif text-2xl font-bold text-forest-950">{t('explore.title')}</h1>
        <p className="mt-1 text-sm text-forest-700">{t('explore.intro', { property: property.name })}</p>
      </div>
      <ExploreView places={published} propertyName={property.name} mapsEmbedKey={process.env.GOOGLE_MAPS_EMBED_KEY || ''} cabHref={ride ? `/stay/offers/${ride.id}` : null} />
    </div>
  );
}
