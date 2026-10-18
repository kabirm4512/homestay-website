import type { MetadataRoute } from 'next';
import { getPublicSiteData } from '@/lib/server/public-site';
import { absoluteUrl } from '@/lib/site-url';
import { roomPath } from '@/lib/seo/jsonld';

// Public pages only: the home page and one page per room type.
export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { rooms } = await getPublicSiteData();
  return [
    { url: absoluteUrl('/'), changeFrequency: 'weekly', priority: 1 },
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
