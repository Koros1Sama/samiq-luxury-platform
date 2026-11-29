import type { Metadata, Viewport } from 'next';
import { Amiri, IBM_Plex_Sans_Arabic } from 'next/font/google';
import './globals.css';

const amiri = Amiri({
  subsets: ['arabic', 'latin'],
  weight: ['400', '700'],
  variable: '--font-amiri',
  display: 'swap',
});

const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-ibm-plex-arabic',
  display: 'swap',
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://samiq-luxury-platform.vercel.app';
const allowIndexing = process.env.ALLOW_INDEXING === 'true';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'مفتاح الجمال — لكشف المقلد | منصة سَامِق الفاخرة',
    template: '%s | مفتاح الجمال',
  },
  description:
    'المتجر الرائد في اليمن لمستحضرات العناية بالبشرة والمكياج والعطور الأصلية الموثقة مع مختبر بصري لكشف المقلد.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/icon-192.png',
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    type: 'website',
    locale: 'ar_YE',
    siteName: 'مفتاح الجمال',
    title: 'مفتاح الجمال — لكشف المقلد',
    description: 'مستحضرات عناية وتجميل أصلية ومطابقة لمعايير الهيئة العليا للأدوية والمستلزمات الطبية.',
    images: [{ url: '/media/hero/hero-noir.jpg', width: 1200, height: 630 }],
  },
  robots: allowIndexing
    ? { index: true, follow: true }
    : { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#070709',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" className={`${amiri.variable} ${ibmPlexArabic.variable}`} suppressHydrationWarning>
      <body className="bg-obsidian text-ivory font-sans min-h-[100dvh]" suppressHydrationWarning>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var params = new URLSearchParams(window.location.search);
                  var m = document.cookie.match(/(?:^|; )samiq_active_theme=([^;]+)/);
                  var t = params.get('theme') || (m && decodeURIComponent(m[1])) || localStorage.getItem('samiq_active_theme') || '';
                  if (t === 'ivory-journal') {
                    document.documentElement.style.backgroundColor = '#FAF7F2';
                    document.body.style.backgroundColor = '#FAF7F2';
                    document.body.style.color = '#1B1612';
                  } else if (t === 'clinic-lab') {
                    document.documentElement.style.backgroundColor = '#FFFFFF';
                    document.body.style.backgroundColor = '#FFFFFF';
                    document.body.style.color = '#0F4C4A';
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        {children}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').catch(function() {});
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
