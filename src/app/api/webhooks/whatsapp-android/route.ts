import { NextResponse } from 'next/server';
import {
  flushDbToSupabase,
  getDb,
  getPublishedProducts,
  hydrateDbFromSupabase,
  upsertOmnichannelMessage,
} from '@/core/db/store';
import {
  checkRateLimit,
  getClientIp,
  sanitizeText,
  timingSafeMatch,
} from '@/core/security/guard';

/**
 * AutoResponder for WA Integration
 * Receives: {"query": {"sender": "...", "message": "..."}}
 * Responds: {"replies": [{"message": "..."}]}
 */
export async function POST(req: Request) {
  const ip = getClientIp(req);
  if (!checkRateLimit(`webhook_wa_android:${ip}`, 60, 60_000)) {
    return NextResponse.json({ replies: [] }, { status: 429 });
  }

  const expectedSecret = process.env.WHATSAPP_ANDROID_WEBHOOK_SECRET;
  const requireSecret =
    Boolean(expectedSecret) ||
    (process.env.VERCEL === '1' && process.env.ALLOW_UNSIGNED_WEBHOOKS !== '1');

  if (requireSecret) {
    const provided =
      req.headers.get('x-webhook-secret') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!expectedSecret || !provided || !timingSafeMatch(provided, expectedSecret)) {
      return NextResponse.json({ replies: [], error: 'Unauthorized webhook' }, { status: 401 });
    }
  }

  await hydrateDbFromSupabase();
  const db = getDb();
  const storeName = db.tenant?.name || 'مفتاح الجمال';
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://samiq-luxury-platform.vercel.app';

  try {
    const payload = await req.json();
    const rawMessage = sanitizeText(payload?.query?.message || '', 500);
    const message = rawMessage.toLowerCase();
    const sender = sanitizeText(payload?.query?.sender || 'العميل', 80);

    if (rawMessage && sender) {
      upsertOmnichannelMessage({
        channel: 'whatsapp',
        customerIdentifier: sender,
        customerName: sender,
        sender: 'customer',
        senderName: sender,
        text: rawMessage,
      });
      await flushDbToSupabase();
    }

    let reply = `أهلاً بك في متجر ${storeName} (لكشف المقلد). يمكنك كتابة "الاسعار" لمعرفة قائمة المنتجات، أو "الاصلي" لمعرفة علامات المنتج الأصلي ومطابقته لمعايير الهيئة العليا للأدوية، أو "طلب" لإتمام الشراء فوراً.`;

    if (message.includes('اسعار') || message.includes('منتجات') || message.includes('كتالوج')) {
      const products = getPublishedProducts();
      reply = `قائمة المنتجات الأكثر طلباً في ${storeName}:\n`;
      products.slice(0, 4).forEach((p, idx) => {
        reply += `${idx + 1}. ${p.title} (${p.brand}) - السعر: ${p.prices.YER} ر.ي\n`;
      });
      reply += `\nلتصفح المتجر بالكامل وفحص الأصالة وكشف المقلد:\n${siteUrl}`;
    } else if (message.includes('اصلي') || message.includes('فحص') || message.includes('باتش') || message.includes('54u700')) {
      reply =
        'خدمة التحقق من الأصالة وكشف المقلد:\n' +
        '- مستحضراتنا مصرحة ومطابقة لمعايير الهيئة العليا للأدوية والمستلزمات الطبية.\n' +
        '- سيروم فيتامين سي الأصلي: قوامه نقي كهرماني خالٍ من الرغوة مع سدادة قطارة محكمة.\n' +
        '- يمكنك كتابة اسم المستحضر مباشرة لمعرفة علامات الأصالة وكشف المقلد.';
    } else if (message.includes('توصيل') || message.includes('صنعاء')) {
      reply =
        'نوفر توصيلاً فورياً خلال ساعات قليلة داخل كافة أحياء صنعاء، وشحناً لكافة المحافظات مع خيار المعاينة وفحص الباركود قبل الاستلام والسداد.';
    } else if (message.includes('طلب')) {
      reply =
        'يسعدنا استلام طلبك. يرجى إرسال:\n' +
        '1. اسم المنتج المطلوب\n' +
        '2. الاسم الكريم\n' +
        '3. عنوانك بالتفصيل في صنعاء أو المحافظة\n' +
        'وسيتواصل معك فريق التجهيز فوراً.';
    }

    return NextResponse.json({
      replies: [{ message: reply }],
    });
  } catch {
    return NextResponse.json({
      replies: [
        {
          message: `مرحباً بك في ${storeName}. لطلب المنتجات المضمونة يرجى التواصل معنا أو زيارة متجرنا: ${siteUrl}`,
        },
      ],
    });
  }
}
