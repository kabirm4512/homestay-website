import type { MetadataRoute } from 'next';
import { getPublicSiteData } from '@/lib/server/public-site';
import { absoluteUrl } from '@/lib/site-url';
import { roomPath } from '@/lib/seo/jsonld';
import { HOME_LANGUAGES } from '@/lib/seo/languages';

// Public pages only: the home page (English and Bengali) and one page per room type.
export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { rooms } = await getPublicSiteData();
  const homeLanguages = Object.fromEntries(Object.entries(HOME_LANGUAGES).map(([lang, path]) => [lang, absoluteUrl(path)]));
  return [
    { url: absoluteUrl('/'), changeFrequency: 'weekly', priority: 1, alternates: { languages: homeLanguages } },
    { url: absoluteUrl('/bn'), changeFrequency: 'weekly', priority: 0.9, alternates: { languages: homeLanguages } },
    ...rooms
      .filter((r) => r.slug)
      .map((r) => ({
        url: absoluteUrl(roomPath(r)),
        ...(r.updated_at ? { lastModified: new Date(r.updated_at) } : {}),
        changeFrequency: 'monthly' as const,
        priority: 0.8,
      })),
  ];
}
