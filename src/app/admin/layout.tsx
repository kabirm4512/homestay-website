import type { Metadata } from 'next';

// Staff and in-house guest screens: kept out of search results (also disallowed in robots.txt).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function NoIndexLayout({ children }: { children: React.ReactNode }) {
  return children;
}
