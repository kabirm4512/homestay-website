import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site-url';

// Staff, in-house guest and API routes are never crawled. /api/files/ stays open because it
// serves the room photos uploaded in admin, which the public pages show.
const PRIVATE = ['/admin', '/api/', '/checkin', '/concierge', '/qr', '/portal', '/guest-portal', '/expenses', '/voucher/', '/stay', '/s/'];
const ALLOW = ['/', '/api/files/'];

// Search and AI answer-engine crawlers we want to read and cite the public pages. Each gets
// its own group (a crawler obeys only the most specific group that names it).
const NAMED_CRAWLERS = [
  'Googlebot',
  'Google-Extended',
  'Bingbot',
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'PerplexityBot',
  'ClaudeBot',
  'Claude-SearchBot',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      ...NAMED_CRAWLERS.map((userAgent) => ({ userAgent, allow: ALLOW, disallow: PRIVATE })),
      { userAgent: '*', allow: ALLOW, disallow: PRIVATE },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
