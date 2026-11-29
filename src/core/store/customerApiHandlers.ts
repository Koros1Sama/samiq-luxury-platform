import { NextResponse } from 'next/server';
import {
  CustomerRecord,
  flushDbToSupabase,
  getCustomerByEmailOrPhone,
  getDb,
  hydrateDbFromSupabase,
  saveCustomer,
  saveDb,
  toggleWishlist,
} from '@/core/db/store';
import {
  checkRateLimit,
  clearCustomerSessionCookie,
  getClientIp,
  hashPassword,
  sanitizeCustomerResponse,
  sanitizeObjectDeep,
  sanitizeText,
  setAdminSessionCookie,
  setCustomerSessionCookie,
  verifyAdminAuth,
  verifyAdminPasscode,
  verifyCustomerSession,
  verifyPassword,
} from '@/core/security/guard';

function isDemoCustomerIdentifier(identifier: string): boolean {
  return (
    identifier === '967775001122' ||
    identifier.includes('775001122') ||
    identifier.includes('ريم')
  );
}

/**
 * Returns the currently authenticated customer from the signed HttpOnly cookie,
 * or allows an authenticated admin to look up a customer by `identifier`.
 */
export async function handleCustomerGet(req: Request): Promise<NextResponse> {
  await hydrateDbFromSupabase();
  const { searchParams } = new URL(req.url);
  const identifier = sanitizeText(searchParams.get('identifier') || '', 100);

  const session = verifyCustomerSession(req);
  const db = getDb();

  if (session.authenticated && session.customerId) {
    const selfCustomer = db.customers.find((c) => c.id === session.customerId);
    if (selfCustomer) {
      return NextResponse.json({
        success: true,
        authenticated: true,
        customer: sanitizeCustomerResponse(selfCustomer),
      });
    }
  }

  // Only an authenticated admin may query an arbitrary customer by phone/email
  const adminAuth = verifyAdminAuth(req);
  if (identifier) {
    if (!adminAuth.authorized) {
      return NextResponse.json(
        { success: false, authenticated: false, message: 'غير مصرح بالاستعلام عن حسابات أخرى' },
        { status: 401 }
      );
    }
    const customer = getCustomerByEmailOrPhone(identifier);
    if (!customer) {
      return NextResponse.json({ success: false, message: 'الحساب غير موجود' }, { status: 404 });
    }
    return NextResponse.json({
      success: true,
      customer: sanitizeCustomerResponse(customer),
    });
  }

  // Session check without identifier returns 200 guest state (avoids 401 browser console noise)
  return NextResponse.json({
    success: true,
    authenticated: false,
    customer: null,
  });
}

function handleAdminLogin(body: Record<string, unknown>): NextResponse {
  const passcode = sanitizeText(body.passcode || '', 50);
  const check = verifyAdminPasscode(passcode);
  if (check.valid && check.role) {
    const response = NextResponse.json({
      success: true,
      role: check.role,
      message: 'تم التحقق من صلاحيات الإدارة بنجاح',
    });
    setAdminSessionCookie(response, check.role);
    return response;
  }
  return NextResponse.json(
    { success: false, message: 'رمز الدخول الإداري غير صحيح' },
    { status: 401 }
  );
}

function handleCustomerLogin(body: Record<string, unknown>): NextResponse {
  const identifier = sanitizeText(body.phone || body.emailOrPhone || '', 100);
  const password = sanitizeText(body.password || '', 100);
  if (!identifier) {
    return NextResponse.json({ success: false, message: 'رقم الهاتف مطلوب' }, { status: 400 });
  }

  const db = getDb();
  let customer = getCustomerByEmailOrPhone(identifier);
  if (!customer && isDemoCustomerIdentifier(identifier)) {
    customer = db.customers[0];
  }

  if (!customer) {
    return NextResponse.json(
      { success: false, message: 'رقم الهاتف غير مسجل. يرجى إنشاء حساب جديد.' },
      { status: 404 }
    );
  }

  const allowQuickDemo =
    process.env.NODE_ENV !== 'production' && isDemoCustomerIdentifier(identifier) && !password;

  if (!allowQuickDemo) {
    if (!customer.passwordHash || !password) {
      return NextResponse.json(
        { success: false, message: 'كلمة المرور مطلوبة لتسجيل الدخول الآمن' },
        { status: 401 }
      );
    }
    const check = verifyPassword(password, customer.passwordHash);
    if (!check.valid) {
      return NextResponse.json(
        { success: false, message: 'كلمة المرور غير صحيحة' },
        { status: 401 }
      );
    }
    // Transparently upgrade legacy plaintext password to scrypt hash
    if (check.needsRehash) {
      const idx = db.customers.findIndex((c) => c.id === customer!.id);
      if (idx >= 0) {
        db.customers[idx].passwordHash = hashPassword(password);
        saveDb(db);
      }
    }
  }

  const response = NextResponse.json({
    success: true,
    customer: sanitizeCustomerResponse(customer),
    message: `مرحباً بعودتك يا ${customer.fullName}`,
  });
  setCustomerSessionCookie(response, customer.id);
  return response;
}

function resolveAuthorizedCustomerId(req: Request, body: Record<string, unknown>): string | null {
  const session = verifyCustomerSession(req);
  if (session.authenticated && session.customerId) {
    return session.customerId;
  }
  const admin = verifyAdminAuth(req);
  if (admin.authorized) {
    return sanitizeText(body.customerId, 100) || null;
  }
  return null;
}

function handleProfileUpdate(req: Request, body: Record<string, unknown>): NextResponse {
  const customerId = resolveAuthorizedCustomerId(req, body);
  if (!customerId) {
    return NextResponse.json(
      { success: false, message: 'يرجى تسجيل الدخول لتحديث ملف البشرة' },
      { status: 401 }
    );
  }

  const db = getDb();
  const idx = db.customers.findIndex((c) => c.id === customerId);
  if (idx === -1) {
    return NextResponse.json({ success: false, message: 'المستخدم غير موجود' }, { status: 404 });
  }

  const existing = db.customers[idx];
  existing.fullName = sanitizeText(body.fullName, 100) || existing.fullName;
  existing.city = sanitizeText(body.city, 50) || existing.city;
  existing.defaultAddress = sanitizeText(body.defaultAddress, 250) || existing.defaultAddress;
  if (body.skinType) existing.skinType = body.skinType as CustomerRecord['skinType'];
  if (Array.isArray(body.concerns)) {
    existing.concerns = body.concerns.map((c) => sanitizeText(c, 100)).filter(Boolean);
  }

  saveDb(db);
  return NextResponse.json({
    success: true,
    customer: sanitizeCustomerResponse(existing),
    message: 'تم تحديث ملف البشرة بنجاح',
  });
}

function handleRedeemPoints(req: Request, body: Record<string, unknown>): NextResponse {
  const customerId = resolveAuthorizedCustomerId(req, body);
  if (!customerId) {
    return NextResponse.json(
      { success: false, message: 'يرجى تسجيل الدخول لاستبدال نقاط الولاء' },
      { status: 401 }
    );
  }

  const pointsToRedeem = Math.max(10, Math.min(1000, Number(body.pointsToRedeem) || 100));
  const db = getDb();
  const customer = db.customers.find((c) => c.id === customerId);
  if (!customer) {
    return NextResponse.json({ success: false, message: 'المستخدم غير موجود' }, { status: 404 });
  }

  if (customer.loyaltyPoints < pointsToRedeem) {
    return NextResponse.json(
      { success: false, message: `رصيد النقاط غير كافٍ. المطلوب: ${pointsToRedeem} نقطة` },
      { status: 400 }
    );
  }

  customer.loyaltyPoints -= pointsToRedeem;
  const couponCode = `LOYAL15-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
  const expiresAt = new Date(Date.now() + 30 * 86400_000).toISOString();
  db.coupons.unshift({
    code: couponCode,
    discountPercentage: 15,
    isActive: true,
    usageCount: 0,
    maxUses: 1,
    ownerCustomerId: customer.id,
    isPrivate: true,
    expiresAt,
  });

  saveDb(db);
  return NextResponse.json({
    success: true,
    couponCode,
    discountPercentage: 15,
    remainingPoints: customer.loyaltyPoints,
    message: `تهانينا! تم استبدال ${pointsToRedeem} نقطة بنجاح بكوبون الخصم ${couponCode}`,
  });
}

function handleCustomerRegister(body: Record<string, unknown>): NextResponse {
  const fullName = sanitizeText(body.fullName, 100);
  const phone = sanitizeText(body.phone, 30);
  const email = sanitizeText(body.email, 100);
  const password = sanitizeText(body.password, 100);
  const city = sanitizeText(body.city, 50);
  const defaultAddress = sanitizeText(body.defaultAddress, 250);

  if (!fullName || !phone) {
    return NextResponse.json({ success: false, message: 'الاسم ورقم الهاتف مطلوبان' }, { status: 400 });
  }

  if (!password || password.length < 6) {
    return NextResponse.json(
      { success: false, message: 'يرجى اختيار كلمة مرور من 6 أحرف على الأقل' },
      { status: 400 }
    );
  }

  const existing =
    getCustomerByEmailOrPhone(phone) || (email ? getCustomerByEmailOrPhone(email) : null);
  if (existing) {
    const check = verifyPassword(password, existing.passwordHash);
    if (!check.valid) {
      return NextResponse.json(
        { success: false, message: 'هذا الرقم مسجل مسبقاً، يرجى تسجيل الدخول بكلمة المرور الخاصة بك' },
        { status: 409 }
      );
    }
    const response = NextResponse.json({
      success: true,
      customer: sanitizeCustomerResponse(existing),
      message: 'الحساب مسجل مسبقاً، مرحباً بعودتك مجدداً',
    });
    setCustomerSessionCookie(response, existing.id);
    return response;
  }

  const newCustomer: CustomerRecord = {
    id: `cust-${Date.now()}`,
    tenantId: '11111111-1111-1111-1111-111111111111',
    fullName,
    phone,
    email: email || `${phone}@miftah-customer.ye`,
    passwordHash: hashPassword(password),
    city: city || 'صنعاء',
    defaultAddress: defaultAddress || `${city || 'صنعاء'} — توصيل منزلي`,
    loyaltyPoints: 150,
    wishlistProductIds: [],
    skinType: (body.skinType as CustomerRecord['skinType']) || 'all',
    concerns: Array.isArray(body.concerns)
      ? body.concerns.map((c) => sanitizeText(c, 100)).filter(Boolean)
      : ['تفتيح التصبغات', 'الترطيب العميق'],
    createdAt: new Date().toISOString(),
  };

  saveCustomer(newCustomer);
  const response = NextResponse.json({
    success: true,
    customer: sanitizeCustomerResponse(newCustomer),
    message: 'تم إنشاء حسابك بنجاح وحصلتِ على 150 نقطة ترحيبية مجانية!',
  });
  setCustomerSessionCookie(response, newCustomer.id);
  return response;
}

/**
 * Shared POST dispatcher for customer account actions.
 */
export async function handleCustomerPost(
  req: Request,
  options: { rateKeyPrefix: string; allowAdminLogin: boolean }
): Promise<NextResponse> {
  try {
    await hydrateDbFromSupabase();
    const ip = getClientIp(req);
    if (!checkRateLimit(`${options.rateKeyPrefix}:${ip}`, 30, 60_000)) {
      return NextResponse.json(
        { success: false, message: 'تجاوزت الحد المسموح من الطلبات، يرجى الانتظار' },
        { status: 429 }
      );
    }

    const body = sanitizeObjectDeep((await req.json()) as Record<string, unknown>);
    const action = typeof body.action === 'string' ? body.action : 'register';

    if (action === 'logout') {
      const response = NextResponse.json({ success: true, message: 'تم تسجيل الخروج بنجاح' });
      clearCustomerSessionCookie(response);
      return response;
    }

    if (options.allowAdminLogin && action === 'admin_login') {
      return handleAdminLogin(body);
    }

    if (action === 'toggle_wishlist') {
      const customerId = resolveAuthorizedCustomerId(req, body);
      if (!customerId) {
        return NextResponse.json(
          { success: false, message: 'يرجى تسجيل الدخول لإدارة المفضلة' },
          { status: 401 }
        );
      }
      const productId = sanitizeText(body.productId, 100);
      if (!productId) {
        return NextResponse.json({ success: false, message: 'بيانات المفضلة غير مكتملة' }, { status: 400 });
      }
      const wishlist = toggleWishlist(customerId, productId);
      await flushDbToSupabase();
      return NextResponse.json({ success: true, wishlist });
    }

    if (action === 'login') {
      const res = handleCustomerLogin(body);
      await flushDbToSupabase();
      return res;
    }
    if (action === 'update_profile') {
      const res = handleProfileUpdate(req, body);
      await flushDbToSupabase();
      return res;
    }
    if (action === 'redeem_points') {
      const res = handleRedeemPoints(req, body);
      await flushDbToSupabase();
      return res;
    }

    const res = handleCustomerRegister(body);
    await flushDbToSupabase();
    return res;
  } catch {
    return NextResponse.json({ success: false, message: 'خطأ في معالجة طلب الحساب' }, { status: 500 });
  }
}
