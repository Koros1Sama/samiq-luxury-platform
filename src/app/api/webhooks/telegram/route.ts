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
 * Telegram Bot Webhook
 * Verifies webhook secret (fail-closed on Vercel unless ALLOW_UNSIGNED_WEBHOOKS=1),
 * enforces rate limits, logs chats into omnichannel inbox, and replies with a 5s timeout.
 */
export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`webhook_telegram:${ip}`, 60, 60_000)) {
      return NextResponse.json({ ok: false, error: 'Rate limit exceeded' }, { status: 429 });
    }

    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const requireSecret =
      Boolean(expectedSecret) ||
      (process.env.VERCEL === '1' && process.env.ALLOW_UNSIGNED_WEBHOOKS !== '1');

    if (requireSecret) {
      const provided = req.headers.get('x-telegram-bot-api-secret-token') || '';
      if (!expectedSecret || !provided || !timingSafeMatch(provided, expectedSecret)) {
        return NextResponse.json({ ok: false, error: 'Invalid webhook secret' }, { status: 401 });
      }
    }

    await hydrateDbFromSupabase();
    const update = await req.json();
    const message = update?.message;
    if (!message || !message.text) {
      return NextResponse.json({ ok: true });
    }

    const chatId = String(message.chat?.id || '');
    const senderName = sanitizeText(
      message.from?.first_name || message.from?.username || `عميل تيليجرام ${chatId.slice(-4)}`,
      60
    );
    const text = sanitizeText(message.text, 1000);
    if (!chatId || !text) {
      return NextResponse.json({ ok: true });
    }

    const db = getDb();
    const storeName = db.tenant?.name || 'مفتاح الجمال';
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://samiq-luxury-platform.vercel.app';
    const botToken = db.tenant?.notificationConfig?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN;

    const conv = upsertOmnichannelMessage({
      channel: 'telegram',
      customerIdentifier: chatId,
      customerName: senderName,
      sender: 'customer',
      senderName,
      text,
    });

    if (!conv.isBotActive) {
      await flushDbToSupabase();
      return NextResponse.json({ ok: true, mode: 'human_agent' });
    }

    let responseText = `أهلاً بك في بوت متجر ${storeName}. يمكنك كتابة /catalog لعرض المنتجات أو /authenticity لفحص الأصالة وكشف المقلد.`;

    if (text === '/start') {
      responseText = `مرحباً بك في ${storeName}. نوفر لك أرقى المستحضرات الأصلية المضمونة مع فحص الباركود والمطابقة لمعايير الهيئة العليا للأدوية.`;
    } else if (text === '/catalog' || text.includes('منتجات')) {
      const products = getPublishedProducts();
      responseText = `كتالوج ${storeName} الأكثر طلباً:\n\n`;
      products.slice(0, 8).forEach((p, idx) => {
        responseText += `${idx + 1}. ${p.title} - ${p.prices.YER} ر.ي\n`;
      });
      responseText += `\nللتسوق بالكامل وفحص الأصالة وكشف المقلد:\n${siteUrl}`;
    } else if (text === '/authenticity' || text.includes('أصلي')) {
      responseText =
        'دليل فحص الأصالة المعتمد:\n' +
        '- فحص ختم الأصالة وتاريخ الإنتاج المطبوعين بالليزر أسفل العبوة.\n' +
        '- التأكد من نقاء القوام وخلوه من الرغوة البيضاء.\n' +
        '- مطابقة معايير الهيئة العليا للأدوية والمستلزمات الطبية.';
    }

    upsertOmnichannelMessage({
      channel: 'telegram',
      customerIdentifier: chatId,
      customerName: senderName,
      sender: 'bot',
      senderName: `مساعد ${storeName}`,
      text: responseText,
    });
    await flushDbToSupabase();

    if (botToken) {
      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: responseText,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!tgRes.ok) {
        console.warn('Telegram sendMessage failed with status:', tgRes.status);
      }
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: 'Telegram processing error' }, { status: 500 });
  }
}
