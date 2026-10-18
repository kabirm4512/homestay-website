import type { Room } from '@/types';
import type { PublicSiteData } from '@/lib/server/public-site';
import { GstConfig } from '@/lib/gst';
import { DISTANCES, ALTITUDE_FT, ROOM_VIEWS, knownDistances, PlaceDistance } from './location-facts';
import { roomRateFacts, siteRateRange, inr } from './rate-facts';
import { policy, roomForNumber, type FaqItem } from './faq';

/**
 * Bengali version of the FAQ for /bn, built from the same data and facts as the English
 * one (lib/seo/faq.ts) and with the same rules: a question whose facts are missing is
 * left out. Numbers stay in Western digits, as on the rest of the site and in phone numbers.
 *
 * TODO(Rahul): have a native Bengali speaker review every string in this file.
 */

/** Bengali for the policy texts as currently saved in Website Settings. If an admin changes
 *  a policy, the new (English) text is shown until a translation is added here. */
const POLICY_BN: Record<string, string> = {
  'Full refund if cancelled 7+ days prior to check-in. 50% refund within 3-7 days. Non-refundable within 72 hours of arrival.':
    'চেক-ইনের 7 দিন বা তার বেশি আগে বাতিল করলে পুরো টাকা ফেরত। 3–7 দিন আগে বাতিল করলে 50% ফেরত। পৌঁছানোর 72 ঘণ্টার মধ্যে বাতিল করলে টাকা ফেরত হয় না।',
  'Valid government photo ID (Aadhaar / Passport / Voter ID) required for all adult guests upon arrival.':
    'পৌঁছানোর সময় সব প্রাপ্তবয়স্ক অতিথিকে বৈধ সরকারি ফটো পরিচয়পত্র (আধার / পাসপোর্ট / ভোটার কার্ড) দেখাতে হবে।',
  'Smoking is strictly prohibited inside bedrooms. Designated open outdoor balcony zones are available.':
    'শোবার ঘরের ভেতরে ধূমপান সম্পূর্ণ নিষেধ। খোলা ব্যালকনিতে ধূমপানের নির্দিষ্ট জায়গা আছে।',
  'To preserve serenity and mountain peace, quiet hours commence from 10:00 PM to 7:00 AM.':
    'রাত 10:00 থেকে সকাল 7:00 পর্যন্ত শান্ত থাকার সময়।',
};

export function policyBn(text: string | null | undefined): string | null {
  const t = text?.trim();
  if (!t) return null;
  return POLICY_BN[t] || t;
}

export function sleepsTextBn(room: Pick<Room, 'capacity_adults' | 'capacity_children'>): string {
  const c = room.capacity_children || 0;
  return `সর্বোচ্চ ${room.capacity_adults} জন প্রাপ্তবয়স্ক${c ? ` ও ${c} জন শিশু` : ''}`;
}

export function distanceTextBn(d: PlaceDistance): string {
  return [d.km !== null ? `${d.km} কিমি` : null, d.driveTimeBn].filter(Boolean).join(', ');
}

function roomListBn(numbers: string[]): string {
  return numbers.length === 1 ? `${numbers[0]} নম্বর ঘর` : `${numbers.slice(0, -1).join(', ')} ও ${numbers[numbers.length - 1]} নম্বর ঘর`;
}

/** Bengali for the GST note shown after prices ('' while GST is off). */
export function gstSuffixBn(cfg: GstConfig): string {
  if (!cfg.enabled) return '';
  return cfg.tariffsIncludeGst ? ' (GST সহ)' : ' (+ GST)';
}

export function buildFaqsBn(data: Pick<PublicSiteData, 'rooms' | 'siteInfo' | 'tariffs' | 'gstConfig'>): FaqItem[] {
  const { rooms, siteInfo: site, tariffs, gstConfig } = data;
  const name = site.name;
  const faqs: FaqItem[] = [];
  const mall = DISTANCES.find((d) => d.id === 'mall');
  const bagdogra = DISTANCES.find((d) => d.id === 'bagdogra');

  faqs.push({
    id: 'where',
    question: `${name} ঠিক কোথায়?`,
    answer: `${name} দার্জিলিংয়ের ওয়েস্ট পয়েন্টে, হিল কার্ট রোডের ওপর${
      mall?.km ? `, ম্যাল রোড (চৌরাস্তা) থেকে ${mall.km} কিমি দূরে` : ''
    }। ঠিকানা: ${site.address}।`,
    detail: `উচ্চতা প্রায় ${ALTITUDE_FT.toLocaleString('en-IN')} ফুট। দূরত্ব: ${knownDistances()
      .map((d) => `${d.placeBn} ${distanceTextBn(d)}`)
      .join('; ')}।`,
  });

  const [kv, ...otherViews] = ROOM_VIEWS;
  const kanchenjunga = roomForNumber(rooms, kv.rooms[0]);
  if (kanchenjunga) {
    const others = otherViews
      .map((v) => ({ v, room: roomForNumber(rooms, v.rooms[0]) }))
      .filter((x) => x.room)
      .map(({ v, room }) => `${roomListBn(v.rooms)} (${room!.name}) ${v.facesBn} মুখ করা`);
    faqs.push({
      id: 'kanchenjunga-view',
      question: `${name}-এর কোন ঘর থেকে কাঞ্চনজঙ্ঘা দেখা যায়?`,
      answer: `${roomListBn(kv.rooms)} (${kanchenjunga.name}) ${kv.facesBn} মুখ করা, প্রতিটি ঘরে নিজস্ব ব্যালকনি আছে।`,
      detail: others.length ? `${others.join('; ')}। সব ঘরেই নিজস্ব ব্যালকনি আছে।` : 'সব ঘরেই নিজস্ব ব্যালকনি আছে।',
    });
  }

  const range = siteRateRange(rooms, tariffs);
  if (range) {
    const perRoom = rooms
      .map((r) => ({ r, f: roomRateFacts(r, tariffs) }))
      .filter((x) => x.f)
      .map(({ r, f }) => `${r.name}: ${inr(f!.from)} থেকে`);
    faqs.push({
      id: 'price',
      question: `${name}-এ এক রাতের ভাড়া কত?`,
      answer: `দুজন প্রাপ্তবয়স্কের জন্য প্রতি রাতে ${inr(range.from)} থেকে ${inr(range.to)}${gstSuffixBn(gstConfig)}, ঘর, মরসুম ও খাবারের প্ল্যান অনুযায়ী।`,
      detail: `${perRoom.join('; ')} (শুধু ঘর, দুজন প্রাপ্তবয়স্ক)। অতিরিক্ত অতিথি এবং সাধারণ মরসুমে শুক্র ও শনিবার রাতের ভাড়া বেশি; বুকিং ফর্মে আপনার তারিখের সঠিক দাম দেখা যাবে।`,
    });
  }

  faqs.push({
    id: 'food',
    question: 'ব্রেকফাস্ট কি ভাড়ার মধ্যে ধরা আছে?',
    answer:
      'হ্যাঁ। CP প্ল্যানে ব্রেকফাস্ট ধরা থাকে, বুক করার সময় এটিই ডিফল্ট; চাইলে শুধু ঘর (EP), ব্রেকফাস্ট ও ডিনার (MAP) বা সব বেলার খাবার (AP) বেছে নিতে পারেন।',
    detail: 'খাবার ঘরোয়া রান্না: পাহাড়ি পদ, মোমো আর স্থানীয় উপকরণে তৈরি থালি। থাকার সময় ঘরে বসেও খাবার অর্ডার করা যায়।',
  });

  if (site.check_in_time && site.check_out_time) {
    faqs.push({
      id: 'check-in',
      question: 'চেক-ইন ও চেক-আউটের সময় কখন?',
      answer: `চেক-ইন ${site.check_in_time} থেকে, চেক-আউট ${site.check_out_time}-এর মধ্যে।`,
    });
  }

  faqs.push({
    id: 'getting-here',
    question: 'NJP বা বাগডোগরা বিমানবন্দর থেকে কীভাবে আসব?',
    answer: `${
      bagdogra?.km ? `বাগডোগরা বিমানবন্দর (IXB) এখান থেকে ${bagdogra.km} কিমি। ` : ''
    }বাগডোগরা বিমানবন্দর বা নিউ জলপাইগুড়ি (NJP) স্টেশন থেকে আপনাকে আনতে আমরা স্থানীয় পাহাড়ি চালকসহ গাড়ির ব্যবস্থা করে দিতে পারি।`,
    detail: `বুক করার সময় আপনার ফ্লাইট বা ট্রেনের তথ্য জানান, অথবা ${site.phone} নম্বরে WhatsApp করুন।`,
  });

  const biggest = [...rooms].sort((a, b) => b.capacity_adults - a.capacity_adults)[0];
  if (biggest && biggest.capacity_adults >= 3) {
    const specs = [biggest.bed_type, biggest.room_size_sqft ? `${biggest.room_size_sqft} বর্গফুট` : null].filter(Boolean).join(', ');
    faqs.push({
      id: 'families',
      question: 'পরিবার নিয়ে থাকার জন্য কি ভালো?',
      answer: `হ্যাঁ। আমাদের প্রতিটি ${biggest.name} ঘরে ${sleepsTextBn(biggest)} থাকতে পারেন${specs ? ` (${specs})` : ''}।`,
      detail: `${rooms
        .filter((r) => r.id !== biggest.id)
        .map((r) => `${r.name}: ${sleepsTextBn(r)}`)
        .join('; ')}। একসঙ্গে একাধিক ঘর বুক করা যায়।`,
    });
  }

  faqs.push({
    id: 'wifi',
    question: 'Wi-Fi আছে কি?',
    answer: 'হ্যাঁ, হাই-স্পিড Starlink Wi-Fi আছে, ওয়ার্কেশনে আসা অতিথিদের জন্য কাজের জায়গাও আছে।',
  });

  faqs.push({
    id: 'book',
    question: 'কীভাবে বুক করব?',
    answer: `আমাদের ওয়েবসাইটে সরাসরি বুক করুন, অথবা ${site.phone} নম্বরে ফোন বা WhatsApp করুন।`,
    detail:
      'ওয়েবসাইটে তারিখ, ঘর ও খাবারের প্ল্যান বেছে বুকিং রিকোয়েস্ট পাঠান; কোনো বুকিং ফি নেই। হোস্ট আপনার সঙ্গে কথা বলে বুকিং কনফার্ম করবেন এবং UPI-তে পেমেন্টের বিবরণ পাঠাবেন।',
  });

  faqs.push({
    id: 'sightseeing',
    question: 'সাইটসিয়িং ও গাড়ির ব্যবস্থা করে দেন?',
    answer: 'হ্যাঁ। আমাদের হোস্টরা লোকাল গাড়ি, সাইটসিয়িং ও নিজের মতো ঘোরার পরিকল্পনা সাজিয়ে দেন; রয়্যাল এনফিল্ড বাইক ও স্কুটারও ভাড়া পাওয়া যায়।',
  });

  const cancel = policyBn(policy(site, /cancel/i));
  if (cancel) faqs.push({ id: 'cancellation', question: 'বুকিং বাতিল করার নিয়ম কী?', answer: cancel });
  const id = policyBn(policy(site, /identity|\bid\b/i));
  if (id) faqs.push({ id: 'id-proof', question: 'চেক-ইনের সময় কী পরিচয়পত্র লাগবে?', answer: id });
  const smoking = policyBn(policy(site, /smok/i));
  if (smoking) faqs.push({ id: 'smoking', question: 'ধূমপান করা যায় কি?', answer: smoking });

  return faqs;
}
