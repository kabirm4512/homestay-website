/**
 * The public site's canonical origin. saverahomestay.in redirects here (Vercel domain
 * settings), so every canonical URL, sitemap entry and schema @id uses the www host.
 */
export const SITE_URL = 'https://www.saverahomestay.in';

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${SITE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}
