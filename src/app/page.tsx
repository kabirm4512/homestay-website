import HomePage from '@/components/HomePage';
import { getPublicSiteData } from '@/lib/server/public-site';

// Rendered on the server from the backend and regenerated at most every 5 minutes, so
// crawlers get the live rooms, prices and site details in the HTML (not after a fetch).
export const revalidate = 300;

export default async function Page() {
  const data = await getPublicSiteData();
  const { rooms, heroSlides, aboutData, siteInfo, reviews } = data;
  return <HomePage initialContent={{ rooms, heroSlides, aboutData, siteInfo, reviews }} />;
}
