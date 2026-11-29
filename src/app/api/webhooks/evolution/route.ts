import { NextResponse } from 'next/server';
import {
  flushDbToSupabase,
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
 * Evolution API & Meta Cloud API Coexistence Webhook
 * Verifies webhook secret/token (fail-closed on Vercel unless ALLOW_UNSIGNED_WEBHOOKS=1),
 * enforces IP rate limiting, and syncs inbound messages into Admin Omnichannel Inbox.
 */
export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`webhook_evolution:${ip}`, 60, 60_000)) {
      return NextResponse.json({ status: 'error', message: 'Rate limit exceeded' }, { status: 429 });
    }

    const expectedSecret = process.env.EVOLUTION_WEBHOOK_SECRET;
    const requireSecret =
      Boolean(expectedSecret) ||
      (process.env.VERCEL === '1' && process.env.ALLOW_UNSIGNED_WEBHOOKS !== '1');

    if (requireSecret) {
      const provided =
        req.headers.get('x-evolution-apikey') ||
        req.headers.get('x-webhook-secret') ||
        '';
      if (!expectedSecret || !provided || !timingSafeMatch(provided, expectedSecret)) {
        return NextResponse.json({ status: 'error', message: 'Unauthorized webhook' }, { status: 401 });
      }
    }

    await hydrateDbFromSupabase();
    const body = await req.json();
    const event = sanitizeText(body?.event || 'messages.upsert', 60);

    const evoMsg = body?.data?.message;
    const evoText =
      evoMsg?.conversation ||
      evoMsg?.extendedTextMessage?.text ||
      '';
    const evoJid = body?.data?.key?.remoteJid || '';
    const evoPushName = body?.data?.pushName || '';

    const metaChange = body?.entry?.[0]?.changes?.[0]?.value;
    const metaMsg = metaChange?.messages?.[0];
    const metaText = metaMsg?.text?.body || '';
    const metaFrom = metaMsg?.from || '';
    const metaName = metaChange?.contacts?.[0]?.profile?.name || '';

    const inboundText = sanitizeText(evoText || metaText, 1000);
    const senderIdentifier = sanitizeText(
      (evoJid ? evoJid.split('@')[0] : '') || metaFrom,
      50
    );
    const senderName = sanitizeText(
      evoPushName || metaName || (senderIdentifier ? `عميل واتساب ${senderIdentifier.slice(-4)}` : ''),
      80
    );

    if (inboundText && senderIdentifier) {
      upsertOmnichannelMessage({
        channel: 'whatsapp',
        customerIdentifier: senderIdentifier,
        customerName: senderName,
        sender: 'customer',
        senderName,
        text: inboundText,
      });
      await flushDbToSupabase();
    }

    return NextResponse.json({
      status: 'success',
      receivedEvent: event,
      syncedToInbox: Boolean(inboundText && senderIdentifier),
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({ status: 'error', message: 'Webhook processing failed' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const expectedToken =
    process.env.META_VERIFY_TOKEN ||
    (process.env.NODE_ENV !== 'production' ? 'samiq_dev_verify_token' : '');

  if (mode === 'subscribe') {
    if (expectedToken && token && timingSafeMatch(token, expectedToken) && challenge) {
      return new Response(challenge, { status: 200 });
    }
    return NextResponse.json({ status: 'forbidden' }, { status: 403 });
  }

  return NextResponse.json({ status: 'active', platform: 'SAMIQ WhatsApp Evolution Gateway' });
}
