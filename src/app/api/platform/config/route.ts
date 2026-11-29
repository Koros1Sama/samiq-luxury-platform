import { NextResponse } from 'next/server';
import {
  getDb,
  saveDb,
  hydrateDbFromSupabase,
  flushDbToSupabase,
  SamiqProjectRecord,
  DEFAULT_PRICING_CONFIG,
} from '@/core/db/store';
import { ThemeId, isValidThemeId, FeatureFlags, PlatformMeta } from '@/themes/contract';
import { buildFeatureFlagsFromList } from '@/core/features/registry';
import { MOCK_PLATFORM_META } from '@/core/store/mockData';
import {
  verifyAdminAuth,
  maskSensitiveTenantSecrets,
  maskSensitiveProjectSecrets,
  checkRateLimit,
  getClientIp,
  sanitizeText,
  sanitizeNumber,
  sanitizeObjectDeep,
} from '@/core/security/guard';

const ALLOWED_FEATURE_KEYS: ReadonlySet<keyof FeatureFlags> = new Set([
  'aiAdvisor',
  'authenticityChecker',
  'bookingSystem',
  'cartDrawer',
  'coupons',
  'currencySwitcher',
  'blogSystem',
  'loyaltyPoints',
  'multiBranch',
  'whatsappCheckout',
  'customerAccounts',
  'advancedAnalytics',
  'customDomain',
  'erpInventory',
  'tier_1_static',
  'tier_2_editable',
  'tier_3_catalog',
  'cart_whatsapp',
  'coupons_discounts',
  'inventory_erp',
  'auth_batch_checker',
  'ai_advisor_basic',
  'ai_advisor_gemini',
  'booking_calendar',
  'blog_cms',
  'loyalty_crm',
  'multi_branch',
  'telegram_alerts',
  'android_auto_reply',
  'whatsapp_cloud_api',
  'pdf_invoices',
] as Array<keyof FeatureFlags>);

export async function GET(req: Request) {
  try {
    await hydrateDbFromSupabase();
    const auth = verifyAdminAuth(req);
    const db = getDb();

    return NextResponse.json({
      success: true,
      tenant: maskSensitiveTenantSecrets(db.tenant, auth.authorized),
      features: db.features,
      projects: maskSensitiveProjectSecrets(db.projects || [], auth.authorized),
      platformMeta: db.platformMeta || MOCK_PLATFORM_META,
      pricingConfig: db.pricingConfig || DEFAULT_PRICING_CONFIG,
      themeId: db.tenant.themeId || 'luxury-noir',
      productsCount: db.products ? db.products.length : 0,
      ordersCount: db.orders ? db.orders.length : 0,
      bookingsCount: db.bookings ? db.bookings.length : 0,
      customersCount: db.customers ? db.customers.length : 0,
      isAdmin: auth.authorized,
    });
  } catch {
    return NextResponse.json({ success: false, message: 'فشل استرجاع تكوين المنصة' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await hydrateDbFromSupabase();
    const ip = getClientIp(req);
    if (!checkRateLimit(`platform_config:${ip}`, 45, 60_000)) {
      return NextResponse.json(
        { success: false, message: 'تجاوزت الحد المسموح من الطلبات، يرجى الانتظار' },
        { status: 429 }
      );
    }

    const auth = verifyAdminAuth(req, { requiredRole: 'owner' });
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, message: 'غير مصرح لك بتعديل تكوين المنصة أو أسطول المشاريع (يتطلب صلاحية المالك)' },
        { status: 401 }
      );
    }

    const raw = await req.json();
    const body = sanitizeObjectDeep(raw);
    const db = getDb();

    // 0. Handle Create Project Action
    if (body.action === 'create_project') {
      const slug = sanitizeText(body.slug || `store-${Date.now()}`, 50).toLowerCase().replace(/\s+/g, '-');
      const themeId = (isValidThemeId(body.themeId) ? body.themeId : 'luxury-noir') as ThemeId;
      const domainType = body.domainType || 'subdomain_free';
      const annualDomainUsd =
        typeof body.annualDomainUsd === 'number'
          ? sanitizeNumber(body.annualDomainUsd, 0, 0, 10_000)
          : domainType === 'custom_com'
          ? 20
          : domainType === 'custom_ye'
          ? 35
          : 0;

      const newProject: SamiqProjectRecord = {
        id: sanitizeText(body.id, 50) || `proj-${Date.now()}`,
        slug,
        name: sanitizeText(body.name || 'متجر جديد', 100),
        legalName: sanitizeText(body.legalName || body.name || 'متجر تجاري جديد', 150),
        industryAr: sanitizeText(body.industryAr || 'العناية بالبشرة والمكياج', 100),
        domain: sanitizeText(body.domain || `${slug}.samiq.app`, 100),
        domainType,
        annualDomainUsd,
        annualHostingMaintenanceUsd: sanitizeNumber(body.annualHostingMaintenanceUsd, 45, 0, 10_000),
        aiPlanType: body.aiPlanType || 'none',
        themeId: themeId as 'luxury-noir' | 'ivory-journal' | 'clinic-lab',
        whatsapp: sanitizeText(body.whatsapp || '967770000000', 30),
        city: sanitizeText(body.city || 'صنعاء', 50),
        adminPasscode: sanitizeText(body.adminPasscode || 'samiq2026', 50),
        status: body.status || 'staging',
        setupPriceUsd: sanitizeNumber(body.setupPriceUsd, 450, 0, 100_000),
        enabledFeatures: Array.isArray(body.enabledFeatures) && body.enabledFeatures.length > 0
          ? body.enabledFeatures
          : ['tier_1_static', 'tier_2_editable', 'tier_3_catalog', 'cart_whatsapp'],
        productsCount: sanitizeNumber(body.productsCount, 6, 0, 100_000),
        ordersCount: sanitizeNumber(body.ordersCount, 0, 0, 100_000),
        previewUrl: `/?demo=1&tenant=${slug}&theme=${themeId}`,
        adminUrl: `/admin?tenant=${slug}`,
      };

      if (!db.projects) db.projects = [];
      db.projects.push(newProject);
      saveDb(db);
      await flushDbToSupabase();

      return NextResponse.json({
        success: true,
        message: 'تم تدشين المشروع الجديد بنجاح في أسطول مشاريع سَامِق',
        projects: maskSensitiveProjectSecrets(db.projects, true),
        project: newProject,
      });
    }

    // 0.1 Handle Delete Project Action
    if (body.action === 'delete_project') {
      const projId = sanitizeText(body.projectId, 50);
      if (projId && projId !== 'proj-miftah') {
        db.projects = (db.projects || []).filter((p) => p.id !== projId);
        saveDb(db);
        await flushDbToSupabase();
        return NextResponse.json({
          success: true,
          message: 'تم حذف المشروع من الأسطول بنجاح',
          projects: maskSensitiveProjectSecrets(db.projects, true),
        });
      } else {
        return NextResponse.json(
          { success: false, message: 'لا يمكن حذف المشروع الأساسي' },
          { status: 400 }
        );
      }
    }

    // 1. Update Project in Fleet if projectId is provided
    if (body.projectId && db.projects) {
      const projId = sanitizeText(body.projectId, 50);
      const projIdx = db.projects.findIndex((p) => p.id === projId);
      if (projIdx >= 0) {
        const curProj = db.projects[projIdx];
        const nextTheme = (body.themeId && isValidThemeId(body.themeId) ? body.themeId : curProj.themeId) as 'luxury-noir' | 'ivory-journal' | 'clinic-lab';

        let nextFeatures = curProj.enabledFeatures;
        if (body.features && Array.isArray(body.features)) {
          nextFeatures = body.features.filter((f: unknown): f is string => typeof f === 'string').map((f: string) => sanitizeText(f, 60));
        }

        db.projects[projIdx] = {
          ...curProj,
          name: body.name ? sanitizeText(body.name, 100) : curProj.name,
          legalName: body.legalName ? sanitizeText(body.legalName, 150) : curProj.legalName,
          industryAr: body.industryAr ? sanitizeText(body.industryAr, 100) : curProj.industryAr,
          domain: body.domain ? sanitizeText(body.domain, 100) : curProj.domain,
          domainType: body.domainType ?? curProj.domainType,
          annualDomainUsd: typeof body.annualDomainUsd === 'number' ? sanitizeNumber(body.annualDomainUsd, 20, 0, 10_000) : curProj.annualDomainUsd,
          annualHostingMaintenanceUsd: typeof body.annualHostingMaintenanceUsd === 'number' ? sanitizeNumber(body.annualHostingMaintenanceUsd, 45, 0, 10_000) : curProj.annualHostingMaintenanceUsd,
          aiPlanType: body.aiPlanType ?? curProj.aiPlanType,
          status: body.status ?? curProj.status,
          themeId: nextTheme,
          enabledFeatures: nextFeatures,
          setupPriceUsd: typeof body.setupPriceUsd === 'number' ? sanitizeNumber(body.setupPriceUsd, curProj.setupPriceUsd, 0, 100_000) : curProj.setupPriceUsd,
          whatsapp: body.whatsapp ? sanitizeText(body.whatsapp, 30) : curProj.whatsapp,
          city: body.city ? sanitizeText(body.city, 50) : curProj.city,
          previewUrl: curProj.slug === 'miftah' ? `/?demo=1&theme=${nextTheme}` : `/?demo=1&tenant=${curProj.slug}&theme=${nextTheme}`,
        };

        // Synchronize live store theme with the project template being saved
        if (nextTheme) {
          db.tenant.themeId = nextTheme;
        }

        if (projId === 'proj-miftah') {
          db.features = buildFeatureFlagsFromList(nextFeatures, db.features);
        }
      }
    }

    // 2. Update active theme directly if provided
    if (body.themeId && typeof body.themeId === 'string' && isValidThemeId(body.themeId)) {
      db.tenant.themeId = body.themeId as ThemeId;
      if (db.projects) {
        const miftah = db.projects.find((p) => p.id === 'proj-miftah');
        if (miftah) {
          miftah.themeId = body.themeId as 'luxury-noir' | 'ivory-journal' | 'clinic-lab';
          miftah.previewUrl = `/?demo=1&theme=${body.themeId}`;
        }
      }
    }

    // 3. Update feature flags directly if provided (allowlisted boolean keys only)
    if (body.features) {
      if (Array.isArray(body.features)) {
        db.features = buildFeatureFlagsFromList(
          body.features.filter((item: unknown): item is string => typeof item === 'string'),
          db.features
        );
      } else if (typeof body.features === 'object') {
        const nextFlags: Record<string, unknown> = { ...db.features };
        for (const [k, v] of Object.entries(body.features as Record<string, unknown>)) {
          if (ALLOWED_FEATURE_KEYS.has(k as keyof FeatureFlags) && typeof v === 'boolean') {
            nextFlags[k] = v;
          }
        }
        db.features = nextFlags as unknown as FeatureFlags;
      }
    }

    // 4. Update tenant metadata (explicit allowlist only)
    if (body.tenant && typeof body.tenant === 'object') {
      const t = body.tenant as Record<string, unknown>;
      if (typeof t.name === 'string' && t.name.trim()) db.tenant.name = sanitizeText(t.name, 100);
      if (typeof t.tagline === 'string') db.tenant.tagline = sanitizeText(t.tagline, 200);
      if (typeof t.heroTitle === 'string') db.tenant.heroTitle = sanitizeText(t.heroTitle, 200);
      if (typeof t.heroSubtitle === 'string') db.tenant.heroSubtitle = sanitizeText(t.heroSubtitle, 400);
      if (typeof t.whatsapp === 'string' && t.whatsapp.trim()) {
        const safeWa = sanitizeText(t.whatsapp, 30);
        db.tenant.whatsapp = safeWa;
        if (db.tenant.contact) db.tenant.contact.whatsapp = safeWa;
      }
      if (typeof t.phone === 'string') {
        const safePhone = sanitizeText(t.phone, 30);
        db.tenant.phone = safePhone;
        if (db.tenant.contact) db.tenant.contact.phone = safePhone;
      }
      if (typeof t.city === 'string') db.tenant.city = sanitizeText(t.city, 50);
      if (typeof t.currency === 'string' && ['YER', 'SAR', 'USD'].includes(t.currency)) {
        db.tenant.currency = t.currency as 'YER' | 'SAR' | 'USD';
      }
      if (typeof t.themeId === 'string' && isValidThemeId(t.themeId)) {
        db.tenant.themeId = t.themeId as ThemeId;
      }
      if (typeof t.noindex === 'boolean') db.tenant.noindex = t.noindex;
    }

    // 5. Update platform & developer metadata (explicit allowlist only)
    if (body.platformMeta && typeof body.platformMeta === 'object') {
      const curMeta: PlatformMeta = db.platformMeta || MOCK_PLATFORM_META;
      const pm = body.platformMeta as Record<string, unknown>;
      db.platformMeta = {
        ...curMeta,
        platformNameAr: typeof pm.platformNameAr === 'string' ? sanitizeText(pm.platformNameAr, 100) : curMeta.platformNameAr,
        platformNameEn: typeof pm.platformNameEn === 'string' ? sanitizeText(pm.platformNameEn, 100) : curMeta.platformNameEn,
        taglineAr: typeof pm.taglineAr === 'string' ? sanitizeText(pm.taglineAr, 240) : curMeta.taglineAr,
        developerTelegramHandle:
          typeof pm.developerTelegramHandle === 'string'
            ? sanitizeText(pm.developerTelegramHandle, 80)
            : curMeta.developerTelegramHandle,
        developerTelegramUrl:
          typeof pm.developerTelegramUrl === 'string' && /^https?:\/\//i.test(pm.developerTelegramUrl.trim())
            ? sanitizeText(pm.developerTelegramUrl.trim(), 200)
            : curMeta.developerTelegramUrl,
        showcasePath:
          typeof pm.showcasePath === 'string' && pm.showcasePath.trim().startsWith('/')
            ? sanitizeText(pm.showcasePath.trim(), 120)
            : curMeta.showcasePath,
      };
    }

    // 6. Update platform pricing config if provided (sanitized allowlist)
    if (body.pricingConfig && typeof body.pricingConfig === 'object') {
      const curPricing = { ...DEFAULT_PRICING_CONFIG, ...(db.pricingConfig || {}) };
      const pc = body.pricingConfig as Record<string, unknown>;
      const rawOverrides =
        pc.priceOverrides && typeof pc.priceOverrides === 'object'
          ? Object.fromEntries(
              Object.entries(pc.priceOverrides as Record<string, unknown>).map(([k, v]) => [
                sanitizeText(k, 60),
                sanitizeNumber(v, 0, 0, 100_000),
              ])
            )
          : curPricing.priceOverrides;
      const rawDomainPrices =
        pc.domainTierPrices && typeof pc.domainTierPrices === 'object'
          ? (pc.domainTierPrices as Record<string, unknown>)
          : null;
      db.pricingConfig = {
        ...curPricing,
        priceMultiplier:
          pc.priceMultiplier !== undefined
            ? sanitizeNumber(pc.priceMultiplier, curPricing.priceMultiplier, 0.1, 20)
            : curPricing.priceMultiplier,
        isDiscountEnabled:
          typeof pc.isDiscountEnabled === 'boolean'
            ? pc.isDiscountEnabled
            : curPricing.isDiscountEnabled,
        discountPercent:
          pc.discountPercent !== undefined
            ? sanitizeNumber(pc.discountPercent, curPricing.discountPercent, 0, 95)
            : curPricing.discountPercent,
        customDiscountUsd:
          pc.customDiscountUsd !== undefined
            ? sanitizeNumber(pc.customDiscountUsd, curPricing.customDiscountUsd, 0, 100_000)
            : curPricing.customDiscountUsd,
        matchOriginalPrice:
          typeof pc.matchOriginalPrice === 'boolean'
            ? pc.matchOriginalPrice
            : curPricing.matchOriginalPrice,
        priceOverrides: rawOverrides,
        domainTierPrices: rawDomainPrices
          ? {
              subdomain_free: sanitizeNumber(
                rawDomainPrices.subdomain_free,
                curPricing.domainTierPrices.subdomain_free,
                0,
                10_000
              ),
              custom_com: sanitizeNumber(
                rawDomainPrices.custom_com,
                curPricing.domainTierPrices.custom_com,
                0,
                10_000
              ),
              custom_ye: sanitizeNumber(
                rawDomainPrices.custom_ye,
                curPricing.domainTierPrices.custom_ye,
                0,
                10_000
              ),
            }
          : curPricing.domainTierPrices,
        firstYearHostingUsd:
          pc.firstYearHostingUsd !== undefined
            ? sanitizeNumber(pc.firstYearHostingUsd, curPricing.firstYearHostingUsd, 0, 10_000)
            : curPricing.firstYearHostingUsd,
        annualHostingUsd:
          pc.annualHostingUsd !== undefined
            ? sanitizeNumber(pc.annualHostingUsd, curPricing.annualHostingUsd, 0, 10_000)
            : curPricing.annualHostingUsd,
        annualAiUsd:
          pc.annualAiUsd !== undefined
            ? sanitizeNumber(pc.annualAiUsd, curPricing.annualAiUsd, 0, 10_000)
            : curPricing.annualAiUsd,
      };
    }

    saveDb(db);
    await flushDbToSupabase();

    return NextResponse.json({
      success: true,
      message: 'تم حفظ تكوين المنصة والقالب وقاعدة البيانات بنجاح',
      tenant: maskSensitiveTenantSecrets(db.tenant, true),
      features: db.features,
      projects: maskSensitiveProjectSecrets(db.projects || [], true),
      themeId: db.tenant.themeId,
      platformMeta: db.platformMeta || MOCK_PLATFORM_META,
      pricingConfig: db.pricingConfig || DEFAULT_PRICING_CONFIG,
    });
  } catch {
    return NextResponse.json({ success: false, message: 'حدث خطأ أثناء حفظ تكوين المنصة' }, { status: 500 });
  }
}
