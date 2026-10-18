import type { Metadata } from 'next';
import HomePage from '@/components/HomePage';
import FaqSection from '@/components/FaqSection';
import JsonLd from '@/components/seo/JsonLd';
import { buildFaqs } from '@/lib/seo/faq';
import { faqPageNode, graph, lodgingBusinessNode, websiteNode } from '@/lib/seo/jsonld';
import { getPublicSiteData } from '@/lib/server/public-site';
import { OG_IMAGE } from '@/lib/seo/og';
import { HOME_LANGUAGES } from '@/lib/seo/languages';

// Rendered on the server from the backend and regenerated at most every 5 minutes, so
// crawlers get the live rooms, prices and site details in the HTML (not after a fetch).
export const revalidate = 300;

const TITLE = 'Savera Homestay Darjeeling | Kanchenjunga View Rooms';
const DESCRIPTION =
  'Savera Homestay on Hill Cart Road, West Point, Darjeeling: 7 rooms with private balconies, Kanchenjunga-view rooms, home-cooked meals and breakfast plans, 2.2 km from Mall Road.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/', languages: HOME_LANGUAGES },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/',
    siteName: 'Savera Homestay',
    locale: 'en_IN',
    type: 'website',
    images: [OG_IMAGE],
  },
};

export default async function Page() {
  const data = await getPublicSiteData();
  const { rooms, heroSlides, aboutData, siteInfo, reviews } = data;
  const faqs = buildFaqs(data);
  const structuredData = graph(
    websiteNode(siteInfo),
    lodgingBusinessNode(data),
    ...(faqs.length ? [faqPageNode(faqs, '/')] : [])
  );
  return (
    <>
      <JsonLd data={structuredData} />
      <HomePage
        initialContent={{ rooms, heroSlides, aboutData, siteInfo, reviews }}
        faqSection={<FaqSection faqs={faqs} />}
      />
    </>
  );
}
