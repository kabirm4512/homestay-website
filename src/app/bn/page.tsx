import type { Metadata } from 'next';
import Link from 'next/link';
import { MapPin, MessageCircle, Phone } from 'lucide-react';
import Footer from '@/components/Footer';
import FaqSection from '@/components/FaqSection';
import JsonLd from '@/components/seo/JsonLd';
import { getPublicSiteData } from '@/lib/server/public-site';
import { telHref, waHref } from '@/lib/contact-format';
import { absoluteUrl } from '@/lib/site-url';
import { OG_IMAGE } from '@/lib/seo/og';
import { HOME_LANGUAGES } from '@/lib/seo/languages';
import { ALTITUDE_FT, DISTANCES, ROOM_VIEWS, knownDistances } from '@/lib/seo/location-facts';
import { roomRateFacts, inr } from '@/lib/seo/rate-facts';
import { buildFaqsBn, distanceTextBn, gstSuffixBn, sleepsTextBn, policyBn } from '@/lib/seo/faq-bn';
import { roomForNumber } from '@/lib/seo/faq';
import { faqPageNode, graph, lodgingBusinessNode, roomPath, websiteNode, WEBSITE_ID, BUSINESS_ID } from '@/lib/seo/jsonld';

/**
 * Bengali landing page for travellers from Kolkata and the rest of Bengal. Same server data
 * as the English home page (names, address and phone stay exactly as on Google). Booking
 * itself happens on the English page.
 *
 * TODO(Rahul): have a native Bengali speaker review the text on this page and in lib/seo/faq-bn.ts.
 */
export const revalidate = 300;

const TITLE = 'Savera Homestay দার্জিলিং | কাঞ্চনজঙ্ঘা ভিউ হোমস্টে';
const DESCRIPTION =
  'দার্জিলিংয়ের ওয়েস্ট পয়েন্টে হিল কার্ট রোডে Savera Homestay: নিজস্ব ব্যালকনিসহ ঘর, কাঞ্চনজঙ্ঘা ভিউ ঘর, ঘরোয়া রান্না ও ব্রেকফাস্ট প্ল্যান, ম্যাল রোড থেকে 2.2 কিমি।';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/bn', languages: HOME_LANGUAGES },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/bn',
    siteName: 'Savera Homestay',
    locale: 'bn_IN',
    alternateLocale: ['en_IN'],
    type: 'website',
    images: [OG_IMAGE],
  },
};

export default async function BengaliPage() {
  const data = await getPublicSiteData();
  const { siteInfo: site, rooms } = data;
  const faqs = buildFaqsBn(data);
  const total = rooms.reduce((n, r) => n + (r.total_inventory || 0), 0);
  const mall = DISTANCES.find((d) => d.id === 'mall' && d.km !== null);
  const kv = ROOM_VIEWS[0];
  const kRoom = roomForNumber(rooms, kv.rooms[0]);
  const quiet = policyBn((site.policies || []).find((p) => /quiet/i.test(p.title))?.desc);

  const structuredData = graph(
    websiteNode(site),
    {
      '@type': 'WebPage',
      '@id': `${absoluteUrl('/bn')}#webpage`,
      url: absoluteUrl('/bn'),
      name: TITLE,
      inLanguage: 'bn-IN',
      isPartOf: { '@id': WEBSITE_ID },
      about: { '@id': BUSINESS_ID },
    },
    lodgingBusinessNode(data),
    ...(faqs.length ? [faqPageNode(faqs, '/bn', 'bn-IN')] : [])
  );

  return (
    <main lang="bn" className="min-h-screen bg-[#faf8f5] text-forest-950">
      <JsonLd data={structuredData} />

      <header className="bg-[#142820] text-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <span className="font-serif font-bold text-lg">{site.name}</span>
          <Link href="/" hrefLang="en-IN" lang="en" className="text-sm text-[#E8DCC4] hover:text-white underline underline-offset-4">
            Read in English
          </Link>
        </div>
      </header>

      <article className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-14">
        <section>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[#142820] font-serif tracking-tight leading-tight mb-4">
            {site.name}, দার্জিলিং — কাঞ্চনজঙ্ঘা ভিউ হোমস্টে
          </h1>
          <p className="text-base sm:text-lg text-[#2F3D37] leading-relaxed max-w-3xl">
            {site.name} দার্জিলিংয়ের ওয়েস্ট পয়েন্টে, হিল কার্ট রোডের ওপর একটি হোমস্টে, উচ্চতা প্রায়{' '}
            {ALTITUDE_FT.toLocaleString('en-IN')} ফুট। এখানে নিজস্ব ব্যালকনিসহ {total}টি ঘর আছে
            {kRoom ? `; ${kv.rooms.join(' ও ')} নম্বর ঘর ${kv.facesBn} মুখ করা` : ''}। ঘরোয়া রান্না, ব্রেকফাস্টসহ প্ল্যান
            {mall ? `, আর ম্যাল রোড (চৌরাস্তা) মাত্র ${mall.km} কিমি দূরে` : ''}।
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/#rooms" hrefLang="en-IN" className="bg-[#C85A32] hover:bg-[#B34D28] text-white font-semibold py-3 px-5 rounded-2xl text-sm">
              তারিখ দেখে বুক করুন
            </Link>
            <a
              href={waHref(site.whatsapp, `নমস্কার ${site.name}! আমি থাকার জন্য বুকিং করতে চাই।`)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-white hover:bg-[#F2ECE0] text-[#142820] font-semibold py-3 px-5 rounded-2xl border border-[#D5CDBD] text-sm"
            >
              <MessageCircle className="w-4 h-4" /> WhatsApp করুন
            </a>
            <a
              href={telHref(site.phone)}
              className="inline-flex items-center gap-2 text-[#142820] font-semibold py-3 px-2 text-sm hover:text-[#C85A32]"
            >
              <Phone className="w-4 h-4" /> ফোন করুন: {site.phone}
            </a>
          </div>
        </section>

        <section aria-labelledby="rooms-bn">
          <h2 id="rooms-bn" className="font-serif text-2xl sm:text-3xl font-bold text-[#142820] mb-4">
            কোন ঘরে থাকবেন?
          </h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {rooms
              .filter((r) => r.slug)
              .map((r) => {
                const f = roomRateFacts(r, data.tariffs);
                const view = ROOM_VIEWS.find((v) => roomForNumber(rooms, v.rooms[0])?.id === r.id);
                return (
                  <li key={r.id} className="bg-white rounded-3xl border border-[#EBE5DA] p-5">
                    <h3 className="font-serif text-lg font-bold text-[#142820]">
                      <Link href={roomPath(r)} hrefLang="en-IN" className="hover:text-[#C85A32]">
                        {r.name}
                      </Link>
                    </h3>
                    <p className="text-sm text-[#4A5752] leading-relaxed mt-1">
                      {view ? `${view.rooms.join(' ও ')} নম্বর ঘর, ${view.facesBn} মুখ করা। ` : ''}
                      {[r.bed_type, r.room_size_sqft ? `${r.room_size_sqft} বর্গফুট` : null].filter(Boolean).join(', ')}।{' '}
                      {sleepsTextBn(r)}।{' '}
                      {r.total_inventory === 1 ? '1টি ঘর।' : `${r.total_inventory}টি ঘর।`}
                    </p>
                    {f && (
                      <p className="text-sm font-semibold text-[#142820] mt-2">
                        প্রতি রাতে {inr(f.from)} থেকে{gstSuffixBn(data.gstConfig)} (দুজন প্রাপ্তবয়স্ক)
                      </p>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>

        <section aria-labelledby="where-bn" className="bg-white rounded-3xl border border-[#EBE5DA] p-6 sm:p-8">
          <h2 id="where-bn" className="font-serif text-2xl sm:text-3xl font-bold text-[#142820] mb-4">
            কোথায় আমরা, আর কীভাবে আসবেন?
          </h2>
          <p className="flex items-start gap-2 text-[#2F3D37] mb-4">
            <MapPin className="w-5 h-5 text-[#C85A32] shrink-0 mt-0.5" />
            <span lang="en">{site.address}</span>
          </p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-[#4A5752] mb-4">
            {knownDistances().map((d) => (
              <li key={d.id}>
                {d.placeBn}: {distanceTextBn(d)}
              </li>
            ))}
          </ul>
          <p className="text-sm text-[#4A5752] leading-relaxed">
            চেক-ইন {site.check_in_time} থেকে, চেক-আউট {site.check_out_time}-এর মধ্যে।{quiet ? ` ${quiet}` : ''}
          </p>
          {site.map_url && (
            <a href={site.map_url} target="_blank" rel="noopener noreferrer" className="inline-block mt-4 text-sm font-semibold text-[#C85A32] hover:text-[#B34D28]">
              Google Maps-এ দেখুন
            </a>
          )}
        </section>
      </article>

      <FaqSection faqs={faqs} heading="সাধারণ প্রশ্ন" eyebrow="বুক করার আগে" />

      <Footer siteInfo={site} />
    </main>
  );
}
