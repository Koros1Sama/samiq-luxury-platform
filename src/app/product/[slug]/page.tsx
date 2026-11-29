import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  getAuthenticityGuide,
  getDb,
  getProductReviews,
  getPublishedProducts,
  hydrateDbFromSupabase,
} from '@/core/db/store';
import { toPublicProduct } from '@/core/store/productApiHandlers';
import { formatCurrency } from '@/core/currency/formatter';
import { ProductCardData } from '@/themes/contract';
import ProductDetailClient from './ProductDetailClient';

export const revalidate = 0;

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

function safeDecode(rawSlug: string): string {
  try {
    return decodeURIComponent(rawSlug);
  } catch {
    return rawSlug;
  }
}

function findPublishedProductBySlug(rawSlug: string): ProductCardData | null {
  const products = getPublishedProducts();
  const normalized = safeDecode(rawSlug).toLowerCase().trim();

  const exact = products.find(
    (p) =>
      p.id === rawSlug ||
      p.id.toLowerCase() === normalized ||
      (p.slug && p.slug.toLowerCase() === normalized) ||
      (normalized.includes('vitamin-c') && p.id === 'prod-1') ||
      (normalized.includes('cleanser') && p.id === 'prod-2') ||
      (normalized.includes('niacinamide') && p.id === 'prod-3')
  );
  return exact || null;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  await hydrateDbFromSupabase();
  const { slug } = await params;
  const product = findPublishedProductBySlug(slug);
  if (!product) {
    return {
      title: 'المنتج غير موجود',
      robots: { index: false, follow: false },
    };
  }

  const db = getDb();
  const currency = db.tenant?.currency || 'YER';
  const priceLabel = formatCurrency(product.prices?.[currency] ?? product.prices?.YER ?? 0, currency);
  const storeName = db.tenant?.name || 'مفتاح الجمال';
  const description =
    product.description ||
    product.subtitle ||
    `${product.title} الأصلي الموثق لدى ${storeName} بسعر ${priceLabel}.`;

  const ogImage = product.image && !product.image.startsWith('data:') ? product.image : '/media/hero/hero-noir.jpg';

  return {
    title: `${product.title} — ${priceLabel}`,
    description,
    openGraph: {
      type: 'website',
      title: `${product.title} | ${priceLabel}`,
      description,
      images: [{ url: ogImage, alt: product.title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${product.title} | ${priceLabel}`,
      description,
      images: [ogImage],
    },
  };
}

export default async function ProductDetailPage({ params }: ProductPageProps) {
  await hydrateDbFromSupabase();
  const { slug } = await params;
  const product = findPublishedProductBySlug(slug);

  if (!product) {
    notFound();
  }

  const db = getDb();
  const publicProduct = toPublicProduct(product) as ProductCardData;
  const reviews = getProductReviews(product.id);
  const guide = getAuthenticityGuide(product.id) || null;
  const currency = db.tenant?.currency || 'YER';
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://samiq-luxury-platform.vercel.app';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: publicProduct.title,
    brand: { '@type': 'Brand', name: publicProduct.brand },
    description: publicProduct.description || publicProduct.subtitle || publicProduct.title,
    sku: publicProduct.sku || publicProduct.id,
    image: publicProduct.image?.startsWith('http')
      ? publicProduct.image
      : `${siteUrl}${publicProduct.image}`,
    offers: {
      '@type': 'Offer',
      priceCurrency: currency,
      price: publicProduct.prices?.[currency] ?? publicProduct.prices?.YER ?? 0,
      availability:
        publicProduct.inStock !== false
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <ProductDetailClient
        initialProduct={publicProduct}
        initialReviews={reviews}
        initialGuide={guide}
      />
    </>
  );
}
