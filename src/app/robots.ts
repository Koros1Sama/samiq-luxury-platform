import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://samiq-luxury-platform.vercel.app';
  const allowIndexing = process.env.ALLOW_INDEXING === 'true';

  if (allowIndexing) {
    return {
      rules: {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin', '/platform', '/api/', '/account'],
      },
      sitemap: `${baseUrl}/sitemap.xml`,
    };
  }

  return {
    rules: {
      userAgent: '*',
      disallow: '/',
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
