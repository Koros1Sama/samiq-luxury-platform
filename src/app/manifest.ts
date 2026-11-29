import type { MetadataRoute } from 'next';
import { getDb, hydrateDbFromSupabase } from '@/core/db/store';

export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  await hydrateDbFromSupabase();
  const db = getDb();
  const tenantName = db.tenant?.name || 'مفتاح الجمال';
  const tenantLegal = db.tenant?.legalName || `${tenantName} — لكشف المقلد`;
  const description =
    db.tenant?.tagline ||
    'المتجر الرائد لمستحضرات التجميل والعناية بالبشرة الموثوقة مع فحص الأصالة وكشف المقلد';

  return {
    name: tenantLegal,
    short_name: tenantName,
    description,
    start_url: '/',
    display: 'standalone',
    background_color: '#070709',
    theme_color: '#070709',
    dir: 'rtl',
    lang: 'ar',
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
