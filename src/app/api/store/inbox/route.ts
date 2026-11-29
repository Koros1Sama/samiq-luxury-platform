import { NextResponse } from 'next/server';
import {
  addMessageToConversation,
  flushDbToSupabase,
  getAllConversations,
  getConversationById,
  getDb,
  hydrateDbFromSupabase,
  toggleBotStatus,
} from '@/core/db/store';
import {
  checkRateLimit,
  getClientIp,
  sanitizeObjectDeep,
  sanitizeText,
  verifyAdminAuth,
  verifyCustomerSession,
} from '@/core/security/guard';

export async function GET(req: Request) {
  try {
    await hydrateDbFromSupabase();
    const auth = verifyAdminAuth(req);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, conversations: [], isAdmin: false, error: 'غير مصرح لك بعرض صندوق المحادثات' },
        { status: 401 }
      );
    }
    const conversations = getAllConversations();
    return NextResponse.json({
      success: true,
      conversations,
      isAdmin: true,
    });
  } catch {
    return NextResponse.json({ success: false, error: 'فشل استرجاع المحادثات' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await hydrateDbFromSupabase();
    const raw = await req.json();
    const body = sanitizeObjectDeep(raw);
    const { action, conversationId, text, isBotActive, senderName } = body;

    const convId = sanitizeText(conversationId, 50);
    if (!convId) {
      return NextResponse.json({ success: false, error: 'معرف المحادثة مطلوب' }, { status: 400 });
    }

    // 1. Toggle bot status requires admin
    if (action === 'toggle_bot') {
      const auth = verifyAdminAuth(req);
      if (!auth.authorized) {
        return NextResponse.json({ success: false, error: 'غير مصرح لك بتغيير حالة المستشار الآلي' }, { status: 401 });
      }

      const updated = toggleBotStatus(convId, Boolean(isBotActive));
      await flushDbToSupabase();
      return NextResponse.json({ success: true, conversation: updated });
    }

    // 2. Admin agent reply requires admin
    if (action === 'reply' || action === 'send_reply') {
      const auth = verifyAdminAuth(req);
      if (!auth.authorized) {
        return NextResponse.json({ success: false, error: 'غير مصرح لك بإرسال رد الموظف' }, { status: 401 });
      }

      const cleanText = sanitizeText(text, 1000);
      if (!cleanText) {
        return NextResponse.json({ success: false, error: 'نص الرسالة مطلوب' }, { status: 400 });
      }

      const updated = addMessageToConversation(convId, {
        sender: 'agent',
        senderName: sanitizeText(senderName || 'فريق خدمة العملاء', 50),
        text: cleanText,
      });
      await flushDbToSupabase();
      return NextResponse.json({ success: true, conversation: updated });
    }

    // 3. Customer message (requires admin or authenticated customer owning the conversation)
    if (action === 'customer_msg') {
      const ip = getClientIp(req);
      if (!checkRateLimit(`inbox_msg:${ip}`, 20, 60_000)) {
        return NextResponse.json({ success: false, error: 'تجاوزت عدد الرسائل المسموح بها' }, { status: 429 });
      }

      const adminAuth = verifyAdminAuth(req);
      const customerSession = verifyCustomerSession(req);
      const existingConv = getConversationById(convId);

      if (!adminAuth.authorized) {
        if (!customerSession.authenticated || !customerSession.customerId || !existingConv) {
          return NextResponse.json(
            { success: false, error: 'يرجى تسجيل الدخول لإرسال رسالة في هذه المحادثة' },
            { status: 401 }
          );
        }
        const cust = getDb().customers.find((c) => c.id === customerSession.customerId);
        const custDigits = (cust?.phone || '').replace(/\D/g, '');
        const convDigits = (existingConv.customerIdentifier || '').replace(/\D/g, '');
        const ownsConv =
          existingConv.customerIdentifier === cust?.id ||
          existingConv.customerIdentifier === cust?.email ||
          (custDigits.length >= 7 && convDigits.endsWith(custDigits.slice(-7)));
        if (!ownsConv) {
          return NextResponse.json(
            { success: false, error: 'غير مصرح بالوصول إلى هذه المحادثة' },
            { status: 403 }
          );
        }
      }

      const cleanText = sanitizeText(text, 1000);
      if (!cleanText) {
        return NextResponse.json({ success: false, error: 'نص الرسالة مطلوب' }, { status: 400 });
      }

      const updated = addMessageToConversation(convId, {
        sender: 'customer',
        senderName: sanitizeText(senderName || 'العميل', 50),
        text: cleanText,
      });
      await flushDbToSupabase();

      // Never return full historical transcript/PII to non-admin callers
      if (!adminAuth.authorized) {
        const lastMsg = updated?.messages?.[updated.messages.length - 1];
        return NextResponse.json({
          success: true,
          messageId: lastMsg?.id || null,
        });
      }

      return NextResponse.json({ success: true, conversation: updated });
    }

    return NextResponse.json({ success: false, error: 'الإجراء غير صالح' }, { status: 400 });
  } catch {
    return NextResponse.json({ success: false, error: 'فشل معالجة الطلب' }, { status: 500 });
  }
}
