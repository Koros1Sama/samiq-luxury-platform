import { NextResponse } from 'next/server';
import {
  addReview,
  getDb,
  getProductReviews,
  hydrateDbFromSupabase,
  flushDbToSupabase,
} from '@/core/db/store';
import {
  checkRateLimit,
  getClientIp,
  sanitizeNumber,
  sanitizeObjectDeep,
  sanitizeText,
} from '@/core/security/guard';

export async function GET(req: Request) {
  await hydrateDbFromSupabase();
  const { searchParams } = new URL(req.url);
  const productId = sanitizeText(searchParams.get('productId') || 'prod-1', 100);
  const reviews = getProductReviews(productId);
  return NextResponse.json({ success: true, reviews });
}

export async function POST(req: Request) {
  try {
    await hydrateDbFromSupabase();
    const ip = getClientIp(req);
    if (!checkRateLimit(`reviews_post:${ip}`, 10, 300_000)) {
      return NextResponse.json(
        { success: false, message: 'تجاوزت الحد المسموح من التقييمات، يرجى الانتظار قليلاً' },
        { status: 429 }
      );
    }

    const raw = await req.json();
    const body = sanitizeObjectDeep(raw);

    const productId = sanitizeText(body.productId, 100);
    const customerName = sanitizeText(body.customerName, 100);
    const comment = sanitizeText(body.comment, 1000);
    const batchCodeVerified = sanitizeText(body.batchCodeVerified, 50);

    if (!productId || !customerName || !comment) {
      return NextResponse.json({ success: false, message: 'بيانات التقييم غير مكتملة' }, { status: 400 });
    }

    const rating = sanitizeNumber(body.rating, 5, 1, 5);

    // Grant verified badge ONLY on exact non-cancelled orderNumber OR exact registered product/guide batch code
    let isVerifiedPurchase = false;
    if (batchCodeVerified) {
      const db = getDb();
      const normalized = batchCodeVerified.trim().toUpperCase();
      const matchesOrder = db.orders.some(
        (o) => o.orderNumber.toUpperCase() === normalized && o.status !== 'cancelled'
      );
      const matchesProductBatch = db.products.some(
        (p) =>
          (p.id === productId || !productId) &&
          typeof p.batchCode === 'string' &&
          p.batchCode.trim().length > 0 &&
          p.batchCode.trim().toUpperCase() === normalized
      );
      const matchesGuideBatch = Object.entries(db.authenticityGuides || {}).some(
        ([key, guide]) =>
          key.trim().toUpperCase() === normalized ||
          (guide.original?.batchCode &&
            guide.original.batchCode.trim().toUpperCase() === normalized)
      );
      isVerifiedPurchase = matchesOrder || matchesProductBatch || matchesGuideBatch;
    }

    const review = addReview({
      tenantId: '11111111-1111-1111-1111-111111111111',
      productId,
      customerName,
      rating,
      comment,
      isVerifiedPurchase,
      batchCodeVerified: isVerifiedPurchase ? batchCodeVerified : undefined,
    });
    await flushDbToSupabase();

    return NextResponse.json({ success: true, review });
  } catch {
    return NextResponse.json({ success: false, message: 'فشل حفظ التقييم' }, { status: 500 });
  }
}
