import { after, NextResponse } from 'next/server';
import {
  appendAuditLog,
  createOrder,
  deductOrderStock,
  deleteOrder,
  flushDbToSupabase,
  getAllOrders,
  getDb,
  getLowStockProducts,
  getOrderByNumber,
  hydrateDbFromSupabase,
  OrderRecord,
  restoreOrderStock,
  togglePaymentVerified,
  updateOrderStatus,
  validateCoupon,
} from '@/core/db/store';
import { convertCurrency } from '@/core/currency/formatter';
import { ThemeCurrencyCode } from '@/themes/contract';
import {
  checkRateLimit,
  getClientIp,
  sanitizeObjectDeep,
  sanitizeText,
  verifyAdminAuth,
  verifyCustomerSession,
} from '@/core/security/guard';

async function sendTelegramNotification(text: string): Promise<void> {
  const db = getDb();
  const botToken = db.tenant?.notificationConfig?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN;
  const chatId = db.tenant?.notificationConfig?.telegramChatId || process.env.TELEGRAM_OWNER_CHAT_ID;
  if (!botToken || !chatId) return;

  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(4000),
    });
  } catch (err) {
    console.error('Telegram notification error:', err);
  }
}

export async function GET(req: Request) {
  await hydrateDbFromSupabase();
  const { searchParams } = new URL(req.url);

  // 1. Privacy-safe public order tracking by exact order number (zero PII exposed)
  const trackCode = sanitizeText(searchParams.get('track') || '', 60);
  if (trackCode) {
    const ip = getClientIp(req);
    if (!checkRateLimit(`order_track:${ip}`, 30, 60_000)) {
      return NextResponse.json({ success: false, message: 'تجاوزت الحد المسموح للاستعلام' }, { status: 429 });
    }
    const order = getOrderByNumber(trackCode);
    if (!order) {
      return NextResponse.json({ success: false, message: 'لم يتم العثور على طلب بهذا الرقم' }, { status: 404 });
    }
    return NextResponse.json({
      success: true,
      tracking: {
        orderNumber: order.orderNumber,
        status: order.status,
        city: order.city,
        itemCount: order.items.reduce((sum, i) => sum + (i.quantity || 1), 0),
        itemsSummary: order.items.map((i) => ({ title: i.title, quantity: i.quantity })),
        totalYer: order.totalYer,
        currency: order.currency || 'YER',
        paymentMethod: order.paymentMethod,
        paymentVerified: Boolean(order.paymentVerified),
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      },
    });
  }

  const allOrders = getAllOrders();
  const auth = verifyAdminAuth(req);
  const phone = sanitizeText(searchParams.get('phone') || '', 50);

  // 2. Customer order history (requires matching authenticated customer session OR admin)
  if (phone) {
    const customerSession = verifyCustomerSession(req);
    const db = getDb();
    let allowedDigits = '';

    if (auth.authorized) {
      allowedDigits = phone.replace(/\D/g, '');
    } else if (customerSession.authenticated && customerSession.customerId) {
      const cust = db.customers.find((c) => c.id === customerSession.customerId);
      allowedDigits = (cust?.phone || '').replace(/\D/g, '');
    } else {
      return NextResponse.json(
        { success: false, count: 0, orders: [], message: 'يرجى تسجيل الدخول لعرض سجل طلباتك' },
        { status: 401 }
      );
    }

    if (allowedDigits.length < 7) {
      return NextResponse.json({ success: true, count: 0, orders: [] });
    }

    const customerOrders = allOrders.filter((o) => {
      const orderDigits = (o.customerPhone || '').replace(/\D/g, '');
      return orderDigits && orderDigits.endsWith(allowedDigits.slice(-7));
    });
    return NextResponse.json({ success: true, count: customerOrders.length, orders: customerOrders });
  }

  // 3. Full orders list requires admin auth
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, count: 0, orders: [], isAdmin: false, message: 'غير مصرح لك بعرض سجل الطلبات الكامل' },
      { status: 401 }
    );
  }
  return NextResponse.json({
    success: true,
    count: allOrders.length,
    orders: allOrders,
    isAdmin: true,
  });
}

export async function POST(req: Request) {
  try {
    await hydrateDbFromSupabase();
    const ip = getClientIp(req);

    if (!checkRateLimit(`orders_post:${ip}`, 20, 300_000)) {
      return NextResponse.json(
        { success: false, message: 'تم تجاوز الحد المسموح من الطلبات، يرجى الانتظار قليلاً' },
        { status: 429 }
      );
    }

    const auth = verifyAdminAuth(req);
    const customerSession = verifyCustomerSession(req);
    const raw = await req.json();
    const body = sanitizeObjectDeep(raw) as Record<string, any>;

    const customerName = sanitizeText(body.customerName, 100);
    const customerPhone = sanitizeText(body.customerPhone, 30);
    const customerEmail = sanitizeText(body.customerEmail, 100);
    const city = sanitizeText(body.city || 'صنعاء', 50);
    const address = sanitizeText(body.address || 'صنعاء', 250);
    const notes = sanitizeText(body.notes, 500);
    const appliedCoupon = sanitizeText(body.appliedCoupon, 30).toUpperCase();
    const paymentMethod = sanitizeText(body.paymentMethod || 'whatsapp', 50) as OrderRecord['paymentMethod'];
    const paymentReference = sanitizeText(body.paymentReference, 100);

    if (!customerName || !customerPhone || !Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ success: false, message: 'بيانات الطلب غير مكتملة' }, { status: 400 });
    }

    const db = getDb();
    const rates = db.tenant?.exchangeRates;
    const rawCurrency = typeof body.currency === 'string' ? body.currency.toUpperCase() : '';
    const currency: ThemeCurrencyCode =
      rawCurrency === 'YER' || rawCurrency === 'SAR' || rawCurrency === 'USD'
        ? rawCurrency
        : (db.tenant?.currency || 'YER');

    // Server-side authoritative pricing & integer quantity/stock validation
    const validatedItems = [];
    for (const rawItem of body.items) {
      const productId = sanitizeText(rawItem?.productId, 100);
      const rawQty = Number(rawItem?.quantity);
      if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > 100) {
        return NextResponse.json(
          { success: false, message: 'الكمية المطلوبة يجب أن تكون عدداً صحيحاً بين 1 و 100' },
          { status: 400 }
        );
      }
      const quantity = rawQty;
      const catalogProduct = db.products.find((p) => p.id === productId);

      if (!catalogProduct) {
        return NextResponse.json(
          { success: false, message: 'أحد المنتجات المطلوبة غير موجود في الكتالوج' },
          { status: 400 }
        );
      }

      const isHidden =
        catalogProduct.visibilityStatus === 'warehouse_only' ||
        catalogProduct.visibilityStatus === 'archived' ||
        catalogProduct.isPublished === false;
      if (isHidden && !auth.authorized) {
        return NextResponse.json(
          { success: false, message: `المنتج "${catalogProduct.title}" غير متاح للطلب حالياً` },
          { status: 400 }
        );
      }

      if (
        !auth.authorized &&
        typeof catalogProduct.stockQuantity === 'number' &&
        catalogProduct.stockQuantity > 0 &&
        quantity > catalogProduct.stockQuantity
      ) {
        return NextResponse.json(
          {
            success: false,
            message: `الكمية المطلوبة من "${catalogProduct.title}" تتجاوز المخزون المتاح (${catalogProduct.stockQuantity})`,
          },
          { status: 400 }
        );
      }

      validatedItems.push({
        productId: catalogProduct.id,
        title: catalogProduct.title,
        variantTitle: sanitizeText(rawItem?.variantTitle, 100) || undefined,
        quantity,
        unitPrice: {
          YER: catalogProduct.prices?.YER ?? 0,
          SAR: catalogProduct.prices?.SAR ?? convertCurrency(catalogProduct.prices?.YER ?? 0, 'YER', 'SAR', rates),
          USD: catalogProduct.prices?.USD ?? convertCurrency(catalogProduct.prices?.YER ?? 0, 'YER', 'USD', rates),
        },
      });
    }

    const roundForCurrency = (val: number) =>
      currency === 'USD' ? Number(val.toFixed(2)) : Math.round(val);

    const subtotal = roundForCurrency(
      validatedItems.reduce((sum, item) => sum + (item.unitPrice[currency] || 0) * item.quantity, 0)
    );

    // Server-side shipping lookup: block unavailable zones & never allow silent 0 fee on unknown city
    let shippingFee = 0;
    const isAdminPos = auth.authorized && body.status === 'confirmed';
    if (!isAdminPos && db.shippingZones.length > 0) {
      const zoneId = sanitizeText(body.shippingZoneId || body.zoneId || '', 60);
      const explicitZone = zoneId ? db.shippingZones.find((z) => z.id === zoneId) : undefined;
      if (explicitZone && explicitZone.isAvailable === false) {
        return NextResponse.json(
          { success: false, message: 'منطقة التوصيل المختارة غير متاحة حالياً' },
          { status: 400 }
        );
      }
      const availableZones = db.shippingZones.filter((z) => z.isAvailable !== false);
      const matchedZone =
        explicitZone ||
        availableZones.find((z) => z.city === city || z.nameAr.includes(city)) ||
        availableZones[0];

      if (matchedZone) {
        shippingFee =
          currency === 'USD'
            ? matchedZone.feeUsd
            : currency === 'SAR'
              ? matchedZone.feeSar
              : matchedZone.feeYer;
      }
    }

    // Server-side coupon verification (including private loyalty ownership, expiry & usage caps)
    let verifiedCouponCode: string | undefined;
    let discount = 0;
    if (appliedCoupon) {
      const couponCheck = validateCoupon(
        appliedCoupon,
        subtotal,
        currency,
        customerSession.customerId
      );
      if (couponCheck.isValid) {
        verifiedCouponCode = appliedCoupon;
        discount = Math.min(subtotal, couponCheck.discountAmount);
      }
    }

    const total = roundForCurrency(Math.max(0, subtotal + shippingFee - discount));

    const initialStatus: OrderRecord['status'] =
      auth.authorized && body.status === 'confirmed' ? 'confirmed' : 'pending';

    const newOrder = createOrder({
      tenantId: db.tenant?.id || '11111111-1111-1111-1111-111111111111',
      customerName,
      customerPhone,
      customerEmail: customerEmail || undefined,
      city,
      address,
      items: validatedItems,
      subtotalYer: subtotal,
      shippingFeeYer: shippingFee,
      discountYer: discount,
      totalYer: total,
      currency,
      appliedCoupon: verifiedCouponCode,
      paymentMethod,
      paymentReference: paymentReference || undefined,
      status: initialStatus,
      notes: notes || undefined,
    });

    await flushDbToSupabase();

    const storeName = db.tenant?.name || 'مفتاح الجمال';
    const currencyLabels: Record<string, string> = { YER: 'ر.ي', SAR: 'ر.س', USD: '$' };
    const orderAlert =
      `طلب جديد في متجر ${storeName}:\n` +
      `رقم الطلب: ${newOrder.orderNumber}\n` +
      `العميل: ${newOrder.customerName} (${newOrder.customerPhone})\n` +
      `المدينة: ${newOrder.city} - ${newOrder.address}\n` +
      `الإجمالي: ${newOrder.totalYer} ${currencyLabels[currency] || currency}\n` +
      `طريقة الدفع: ${newOrder.paymentMethod}`;

    const lowStock =
      initialStatus === 'confirmed'
        ? getLowStockProducts(validatedItems.map((i) => i.productId))
        : [];

    after(async () => {
      await sendTelegramNotification(orderAlert);
      if (lowStock.length > 0) {
        const lines = lowStock.map((p) => `- ${p.title}: المتبقي ${p.stockQuantity}`).join('\n');
        await sendTelegramNotification(`تنبيه مخزون منخفض في ${storeName}:\n${lines}`);
      }
    });

    return NextResponse.json({ success: true, order: newOrder });
  } catch {
    return NextResponse.json({ success: false, message: 'حدث خطأ أثناء حفظ الطلب' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    await hydrateDbFromSupabase();
    const auth = verifyAdminAuth(req);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, message: 'غير مصرح لك بتحديث حالة الطلب' },
        { status: 401 }
      );
    }

    const body = sanitizeObjectDeep((await req.json()) as Record<string, any>);
    const orderId = sanitizeText(body.id || body.orderId || '', 100);
    const action = sanitizeText(body.action || '', 50);
    const status = body.status as OrderRecord['status'];

    if (!orderId) {
      return NextResponse.json({ success: false, message: 'معرف الطلب مطلوب' }, { status: 400 });
    }

    let updated: OrderRecord | undefined;
    if (action === 'deduct_order_stock') {
      updated = deductOrderStock(orderId);
    } else if (action === 'restore_order_stock') {
      updated = restoreOrderStock(orderId);
    } else if (action === 'toggle_payment_verified') {
      updated = togglePaymentVerified(orderId);
    } else if (status) {
      updated = updateOrderStatus(orderId, status);
    } else {
      return NextResponse.json({ success: false, message: 'الإجراء أو الحالة غير صالحة' }, { status: 400 });
    }

    if (!updated) {
      return NextResponse.json(
        { success: false, message: 'الطلب غير موجود أو تعذر تحديثه' },
        { status: 404 }
      );
    }

    appendAuditLog(
      action || `order_status:${status}`,
      auth.role || 'admin',
      `تحديث الطلب ${updated.orderNumber}`
    );
    await flushDbToSupabase();

    if (status === 'confirmed' || action === 'deduct_order_stock') {
      const lowStock = getLowStockProducts(updated.items.map((i) => i.productId));
      if (lowStock.length > 0) {
        const orderNum = updated.orderNumber;
        const lines = lowStock.map((p) => `- ${p.title}: المتبقي ${p.stockQuantity}`).join('\n');
        after(async () => {
          await sendTelegramNotification(`تنبيه مخزون منخفض بعد تأكيد ${orderNum}:\n${lines}`);
        });
      }
    }

    return NextResponse.json({ success: true, order: updated });
  } catch {
    return NextResponse.json({ success: false, message: 'فشل تحديث حالة الطلب' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    await hydrateDbFromSupabase();
    const auth = verifyAdminAuth(req);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, message: 'غير مصرح لك بحذف الطلب' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const id = sanitizeText(searchParams.get('id') || '', 100);
    if (!id) {
      return NextResponse.json({ success: false, message: 'معرف الطلب مطلوب' }, { status: 400 });
    }

    const deleted = deleteOrder(id);
    if (deleted) {
      appendAuditLog('delete_order', auth.role || 'admin', `حذف الطلب ${id}`);
      await flushDbToSupabase();
    }
    return NextResponse.json({ success: deleted });
  } catch {
    return NextResponse.json({ success: false, message: 'فشل حذف الطلب' }, { status: 500 });
  }
}
