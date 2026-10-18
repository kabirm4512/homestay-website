import { getPublicSiteData } from '@/lib/server/public-site';
import { absoluteUrl } from '@/lib/site-url';
import { buildFaqs, roomViewSentence, sleepsText } from '@/lib/seo/faq';
import { ALTITUDE_FT, knownDistances, distanceText } from '@/lib/seo/location-facts';
import { gstSuffix, inr, roomRateFacts } from '@/lib/seo/rate-facts';
import { roomPath } from '@/lib/seo/jsonld';

/**
 * /llms.txt — a plain-Markdown summary for AI assistants (https://llmstxt.org), built from
 * the same data as the pages so it never contradicts them.
 */
export const revalidate = 300;

export async function GET() {
  const data = await getPublicSiteData();
  const { siteInfo: site, rooms } = data;
  const faqs = buildFaqs(data);
  const total = rooms.reduce((n, r) => n + (r.total_inventory || 0), 0);

  const lines = [
    `# ${site.name}`,
    '',
    `> ${site.name} is a homestay with ${total} rooms, each with a private balcony, on Hill Cart Road in West Point, Darjeeling, West Bengal, India, at about ${ALTITUDE_FT.toLocaleString('en-IN')} ft. Rooms 101 and 102 face Kanchenjunga. Home-cooked meals; breakfast, half-board and full-board plans. Operated alongside GoTravelista (https://gotravelista.in).`,
    '',
    '## Contact and booking',
    '',
    `- Address: ${site.address}`,
    `- Phone: ${site.phone}${site.phone_secondary ? ` (also ${site.phone_secondary})` : ''}`,
    `- WhatsApp: +${site.whatsapp.replace(/\D/g, '')}`,
    ...(site.email ? [`- Email: ${site.email}`] : []),
    `- Check-in from ${site.check_in_time}; check-out by ${site.check_out_time}`,
    `- Book: ${absoluteUrl('/')} (booking request, no booking fee; the host confirms and shares UPI payment details), or call / WhatsApp`,
    ...(site.map_url ? [`- Google Maps: ${site.map_url}`] : []),
    '',
    '## Location',
    '',
    ...knownDistances().map((d) => `- ${d.place}: ${distanceText(d)}`),
    '',
    '## Rooms',
    '',
    ...rooms
      .filter((r) => r.slug)
      .map((r) => {
        const f = roomRateFacts(r, data.tariffs);
        const facts = [
          roomViewSentence(r)?.replace(/\.$/, ''),
          r.bed_type,
          r.room_size_sqft ? `${r.room_size_sqft} sq ft` : null,
          `sleeps ${sleepsText(r)}`,
          `${r.total_inventory} room${r.total_inventory === 1 ? '' : 's'}`,
          f ? `${inr(f.from)}–${inr(f.to)} a night for ${f.baseAdults} adults${gstSuffix(data.gstConfig)}` : null,
        ].filter(Boolean);
        return `- [${r.name}](${absoluteUrl(roomPath(r))}): ${facts.join('; ')}`;
      }),
    '',
    '## Frequently asked questions',
    '',
    ...faqs.flatMap((f) => [`### ${f.question}`, '', f.detail ? `${f.answer} ${f.detail}` : f.answer, '']),
    '## Pages',
    '',
    `- [Home: rooms, rates, location, FAQ](${absoluteUrl('/')})`,
    `- [বাংলা (Bengali): rooms, location, FAQ](${absoluteUrl('/bn')})`,
    ...rooms.filter((r) => r.slug).map((r) => `- [${r.name}](${absoluteUrl(roomPath(r))})`),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
}
