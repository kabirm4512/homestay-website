import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, BedDouble, Check, Maximize2, MessageCircle, Phone, Users } from 'lucide-react';
import Footer from '@/components/Footer';
import Photo from '@/components/Photo';
import JsonLd from '@/components/seo/JsonLd';
import { getPublicSiteData } from '@/lib/server/public-site';
import { describePhoto } from '@/lib/photos';
import { telHref, waHref } from '@/lib/contact-format';
import { OG_IMAGE } from '@/lib/seo/og';
import { roomViewSentence } from '@/lib/seo/faq';
import { gstSuffix, inr, roomRateFacts } from '@/lib/seo/rate-facts';
import { breadcrumbNode, graph, hotelRoomNode, roomOfferNode, roomPath, websiteNode } from '@/lib/seo/jsonld';
import type { Room } from '@/types';

// One page per room type, rendered on the server from the backend (same data as the home page).
export const revalidate = 300;
// Room types added later in admin get a page on first visit
export const dynamicParams = true;

export async function generateStaticParams() {
  const { rooms } = await getPublicSiteData();
  return rooms.filter((r) => r.slug).map((r) => ({ slug: r.slug }));
}

async function load(slug: string) {
  const data = await getPublicSiteData();
  const room = data.rooms.find((r) => r.slug === slug);
  return { data, room };
}

function sleeps(room: Room): string {
  return `up to ${room.capacity_adults} adults${room.capacity_children ? ` and ${room.capacity_children} children` : ''}`;
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const { data, room } = await load(params.slug);
  if (!room) return {};
  const rates = roomRateFacts(room, data.tariffs);
  const title = `${room.name} | ${data.siteInfo.name} Darjeeling`;
  const description = [
    `${room.name} at ${data.siteInfo.name}, Hill Cart Road, West Point, Darjeeling.`,
    roomViewSentence(room),
    [room.bed_type, room.room_size_sqft ? `${room.room_size_sqft} sq ft` : null, `sleeps ${sleeps(room)}`].filter(Boolean).join(', ') + '.',
    rates ? `From ${inr(rates.from)} a night${gstSuffix(data.gstConfig)}.` : null,
  ]
    .filter(Boolean)
    .join(' ');
  const firstBundled = (room.images || []).find((src) => src.startsWith('/images/'));
  return {
    title,
    description,
    alternates: { canonical: roomPath(room) },
    openGraph: {
      title,
      description,
      url: roomPath(room),
      siteName: data.siteInfo.name,
      locale: 'en_IN',
      type: 'website',
      images: firstBundled ? [{ url: firstBundled, alt: describePhoto(firstBundled) || room.name }] : [OG_IMAGE],
    },
  };
}

export default async function RoomPage({ params }: { params: { slug: string } }) {
  const { data, room } = await load(params.slug);
  if (!room) notFound();
  const { siteInfo: site } = data;
  const rates = roomRateFacts(room, data.tariffs);
  const view = roomViewSentence(room);
  const images = Array.from(new Set(room.images || []));
  const others = data.rooms.filter((r) => r.id !== room.id && r.slug);
  const rooms = room.total_inventory === 1 ? '1 room' : `${room.total_inventory} rooms`;

  const structuredData = graph(
    websiteNode(site),
    hotelRoomNode(room),
    ...[roomOfferNode(room, data)].filter((o): o is NonNullable<typeof o> => o !== null),
    breadcrumbNode([
      { name: site.name, path: '/' },
      { name: room.name, path: roomPath(room) },
    ])
  );

  return (
    <main className="min-h-screen bg-[#faf8f5] text-forest-950">
      <JsonLd data={structuredData} />

      <header className="bg-[#142820] text-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2 font-serif font-bold text-lg hover:text-[#C5A059]">
            <ArrowLeft className="w-4 h-4" />
            {site.name}
          </Link>
          <a href={telHref(site.phone)} className="inline-flex items-center gap-1.5 text-sm text-[#E8DCC4] hover:text-white">
            <Phone className="w-4 h-4" />
            <span className="hidden sm:inline">{site.phone}</span>
          </a>
        </div>
      </header>

      <article className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <nav aria-label="Breadcrumb" className="text-xs text-[#7B8B84] mb-4">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              <Link href="/" className="hover:text-[#C85A32]">
                {site.name}
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li aria-current="page" className="text-[#142820] font-medium">
              {room.name}
            </li>
          </ol>
        </nav>

        <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[#142820] font-serif tracking-tight leading-tight mb-3">
          {room.name}
        </h1>
        {room.tagline && <p className="text-[#5C6D66] text-base sm:text-lg mb-5">{room.tagline}</p>}

        {/* Direct answer: what this room is, in two sentences */}
        <p className="text-[15px] sm:text-base text-[#2F3D37] leading-relaxed max-w-3xl mb-8">
          {room.name} is a room type at {site.name} on Hill Cart Road, West Point, Darjeeling ({rooms}, each with a private
          balcony). {view ? `${view} ` : ''}
          {[room.bed_type, room.room_size_sqft ? `${room.room_size_sqft} sq ft` : null].filter(Boolean).join(', ')}, sleeps{' '}
          {sleeps(room)}.{rates ? ` From ${inr(rates.from)} a night for ${rates.baseAdults} adults${gstSuffix(data.gstConfig)}.` : ''}
        </p>

        {images.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-10">
            {images.slice(0, 4).map((src, i) => (
              <div key={src} className={`relative overflow-hidden rounded-2xl bg-[#ECE7DC] ${i === 0 ? 'sm:col-span-2 h-64 sm:h-96' : 'h-52'}`}>
                <Photo
                  src={src}
                  alt={`${room.name}: ${describePhoto(src) || `photo ${i + 1} of ${images.length}`}`}
                  className="w-full h-full object-cover"
                  loading={i === 0 ? 'eager' : 'lazy'}
                  {...(i === 0 ? { fetchpriority: 'high' } : {})}
                />
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
          <div className="lg:col-span-2 space-y-10">
            <section>
              <h2 className="font-serif text-2xl font-bold text-[#142820] mb-3">About this room</h2>
              <p className="text-[#4A5752] leading-relaxed">{room.description}</p>
              <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#142820]">
                <li className="inline-flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#C85A32]" /> Sleeps {sleeps(room)}
                </li>
                {room.bed_type && (
                  <li className="inline-flex items-center gap-1.5">
                    <BedDouble className="w-4 h-4 text-[#C85A32]" /> {room.bed_type}
                  </li>
                )}
                {room.room_size_sqft > 0 && (
                  <li className="inline-flex items-center gap-1.5">
                    <Maximize2 className="w-4 h-4 text-[#C85A32]" /> {room.room_size_sqft} sq ft
                  </li>
                )}
              </ul>
            </section>

            {room.amenities?.length > 0 && (
              <section>
                <h2 className="font-serif text-2xl font-bold text-[#142820] mb-3">What&apos;s in the room?</h2>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-[#4A5752]">
                  {room.amenities.map((a) => (
                    <li key={a} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-[#C85A32] mt-0.5 shrink-0" />
                      {a}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {rates && (
              <section>
                <h2 className="font-serif text-2xl font-bold text-[#142820] mb-3">How much does the {room.name} cost?</h2>
                <p className="text-[#2F3D37] leading-relaxed">
                  {inr(rates.from)} to {inr(rates.to)} a night for {rates.baseAdults} adults{gstSuffix(data.gstConfig)}, depending on the
                  season and meal plan: room only (EP), with breakfast (CP), breakfast and dinner (MAP) or all meals (AP).
                </p>
                <p className="text-sm text-[#5C6D66] leading-relaxed mt-2">
                  {[
                    rates.extraAdultRate ? `Extra adult ${inr(rates.extraAdultRate)} a night.` : null,
                    rates.extraChildRate ? `Extra child ${inr(rates.extraChildRate)} a night.` : null,
                    rates.weekendSurchargePercent
                      ? `Friday and Saturday nights in the regular season are ${rates.weekendSurchargePercent}% higher.`
                      : null,
                    'The booking form on the home page shows the exact price for your dates.',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </p>
              </section>
            )}

            {others.length > 0 && (
              <section>
                <h2 className="font-serif text-2xl font-bold text-[#142820] mb-3">Other rooms at {site.name}</h2>
                <ul className="space-y-2">
                  {others.map((r) => {
                    const f = roomRateFacts(r, data.tariffs);
                    return (
                      <li key={r.id}>
                        <Link href={roomPath(r)} className="text-[#C85A32] hover:text-[#B34D28] font-semibold">
                          {r.name}
                        </Link>
                        <span className="text-sm text-[#5C6D66]">
                          {' '}
                          — sleeps {sleeps(r)}
                          {f ? `, from ${inr(f.from)} a night` : ''}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>

          <aside className="lg:col-span-1">
            <div className="bg-white rounded-3xl border border-[#EBE5DA] p-6 shadow-[0_8px_30px_rgba(20,40,32,0.06)] lg:sticky lg:top-6 space-y-4">
              <h2 className="font-serif text-xl font-bold text-[#142820]">How do I book?</h2>
              <p className="text-sm text-[#5C6D66] leading-relaxed">
                Check dates and book on our website, or call or WhatsApp us. Check-in from {site.check_in_time}, check-out by{' '}
                {site.check_out_time}.
              </p>
              <Link
                href="/#rooms"
                className="block text-center bg-[#C85A32] hover:bg-[#B34D28] text-white font-semibold py-3 px-4 rounded-2xl text-sm"
              >
                Check dates &amp; book
              </Link>
              <a
                href={waHref(site.whatsapp, `Hello ${site.name}! I would like to book the ${room.name}.`)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 bg-[#FAF8F5] hover:bg-[#F2ECE0] text-[#142820] font-semibold py-3 px-4 rounded-2xl border border-[#D5CDBD] text-sm"
              >
                <MessageCircle className="w-4 h-4" /> WhatsApp us
              </a>
              <a
                href={telHref(site.phone)}
                className="flex items-center justify-center gap-2 text-[#142820] font-semibold py-2 text-sm hover:text-[#C85A32]"
              >
                <Phone className="w-4 h-4" /> Call {site.phone}
              </a>
            </div>
          </aside>
        </div>
      </article>

      <Footer siteInfo={site} />
    </main>
  );
}
