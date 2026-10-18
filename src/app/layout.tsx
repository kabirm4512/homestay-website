import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import Script from 'next/script';
import './globals.css';
import { CRMProvider } from '@/context/CRMContext';
import PWARegister from '@/components/pwa/PWARegister';
import ToastHost from '@/components/ToastHost';
import { SITE_URL } from '@/lib/site-url';
import { OG_IMAGE } from '@/lib/seo/og';

// Self-hosted variable fonts (OFL-1.1, see src/app/fonts): no build-time or runtime call to Google.
const playfair = localFont({
  src: './fonts/playfair-display-latin-wght.woff2',
  weight: '400 900',
  variable: '--font-playfair',
  display: 'swap',
});

const outfit = localFont({
  src: './fonts/outfit-latin-wght.woff2',
  weight: '100 900',
  variable: '--font-outfit',
  display: 'swap',
});

const inter = localFont({
  src: './fonts/inter-latin-wght.woff2',
  weight: '100 900',
  variable: '--font-inter',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#142820',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'Savera Homestay Darjeeling | Kanchenjunga View Rooms',
  description:
    'Savera Homestay on Hill Cart Road, West Point, Darjeeling: 7 rooms with private balconies, Kanchenjunga-view rooms, home-cooked meals and breakfast plans, 2.2 km from Mall Road.',
  applicationName: 'Savera Homestay',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Savera Homestay',
  },
  openGraph: {
    siteName: 'Savera Homestay',
    locale: 'en_IN',
    type: 'website',
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-IN" className={`scroll-smooth ${playfair.variable} ${outfit.variable} ${inter.variable}`}>
      <head>
        <Script
          strategy="afterInteractive"
          src="https://www.googletagmanager.com/gtag/js?id=AW-18463419248"
        />
        <Script
          id="gtag-init"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', 'AW-18463419248');
            `,
          }}
        />
      </head>
      <body className="min-h-screen bg-[#FAF8F5] text-[#1A1D1A] font-sans antialiased selection:bg-[#C85A32]/20 selection:text-[#C85A32]">
        <CRMProvider>
          <PWARegister />
          {children}
          <ToastHost />
        </CRMProvider>
      </body>
    </html>
  );
}
