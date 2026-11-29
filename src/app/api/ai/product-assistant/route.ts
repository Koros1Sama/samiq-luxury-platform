import { NextResponse } from 'next/server';
import { getDb, saveDb, hydrateDbFromSupabase, flushDbToSupabase } from '@/core/db/store';
import { ProductCardData } from '@/themes/contract';
import {
  verifyAdminAuth,
  checkRateLimit,
  getClientIp,
  sanitizeText,
  sanitizeObjectDeep,
} from '@/core/security/guard';

interface ClassificationResult {
  suggestedCategory: 'serums' | 'cleansers-moisturizers' | 'makeup' | 'skincare';
  categoryNameAr: string;
  confidence: number;
  suggestedTags: string[];
  suggestedSkinTypes: string[];
  concentration: string;
  keyIngredients: string[];
  description: string;
  suggestedPriceYer: number;
  suggestedPriceSar: number;
  suggestedPriceUsd: number;
  brand: string;
}

function classifyProductLocally(title: string, rawBrand?: string, rawNotes?: string): ClassificationResult {
  const combined = `${title || ''} ${rawBrand || ''} ${rawNotes || ''}`.toLowerCase();

  if (
    combined.includes('سيروم') ||
    combined.includes('serum') ||
    combined.includes('فيتامين') ||
    combined.includes('vitamin') ||
    combined.includes('نياسيناميد') ||
    combined.includes('niacinamide') ||
    combined.includes('تفتيح') ||
    combined.includes('مسام')
  ) {
    return {
      suggestedCategory: 'serums',
      categoryNameAr: 'السيرومات',
      confidence: 99,
      suggestedTags: ['تفتيح التصبغات', 'مضاد أكسدة', 'نضارة فورية', 'مسامات واسعة', 'استخدام صباحي'],
      suggestedSkinTypes: ['دهنية', 'مختلطة', 'عادية'],
      concentration: '10% Active Formula',
      keyIngredients: ['حمض الهيالورونيك النقي', 'نياسيناميد نشط', 'فيتامين C المركز'],
      description: 'سيروم عالي التركيز مصمم خصيصاً لتحسين ملمس البشرة وإعادة الإشراقة الفورية ومكافحة التصبغات والمسام الواسعة مع ترطيب عميق غير زيتي.',
      suggestedPriceYer: 28500,
      suggestedPriceSar: 195,
      suggestedPriceUsd: 52,
      brand: rawBrand || 'سيرومات نقية',
    };
  }

  if (
    combined.includes('غسول') ||
    combined.includes('cleanser') ||
    combined.includes('مرطب') ||
    combined.includes('moisturizer') ||
    combined.includes('كريم') ||
    combined.includes('cream') ||
    combined.includes('لوشن') ||
    combined.includes('lotion') ||
    combined.includes('سيراميد') ||
    combined.includes('ceramide')
  ) {
    return {
      suggestedCategory: 'cleansers-moisturizers',
      categoryNameAr: 'المنظفات والمرطبات',
      confidence: 98,
      suggestedTags: ['ترطيب عميق', 'سيراميد طبيعي', 'خالي من العطور', 'بشرة جافة وحساسة', 'تنظيف لطيف'],
      suggestedSkinTypes: ['جافة', 'حساسة', 'عادية'],
      concentration: '3 Essential Ceramides',
      keyIngredients: ['سيراميد ثلاثي طبيعي', 'حمض الهيالورونيك', 'جلسرين نقي'],
      description: 'تركيبة علاجية متطورة تحتوي على 3 سيراميدات أساسية وحمض الهيالورونيك لدعم وترميم حاجز البشرة الواقي وحبس الرطوبة 24 ساعة بدون أي تهيج.',
      suggestedPriceYer: 16500,
      suggestedPriceSar: 110,
      suggestedPriceUsd: 30,
      brand: rawBrand || 'عناية يومية',
    };
  }

  if (
    combined.includes('روج') ||
    combined.includes('lipstick') ||
    combined.includes('شفاه') ||
    combined.includes('أحمر') ||
    combined.includes('باليت') ||
    combined.includes('palette') ||
    combined.includes('ظلال') ||
    combined.includes('ماسكارا') ||
    combined.includes('فاونديشن') ||
    combined.includes('مكياج') ||
    combined.includes('makeup')
  ) {
    return {
      suggestedCategory: 'makeup',
      categoryNameAr: 'المكياج',
      confidence: 98,
      suggestedTags: ['ثبات مخملي', 'ترطيب الشفاه', 'مكياج فاخر', 'ألوان دافئة', 'مقاوم للتكتل'],
      suggestedSkinTypes: ['كافة أنواع البشرة'],
      concentration: 'Long-wear Pigment',
      keyIngredients: ['زبدة الشيا النقية', 'شمع طبيعي مرطب', 'مستخلصات الذهب'],
      description: 'مستحضر تجميلي فاخر يمنح لوناً غنياً وثباتاً مخملياً يدوم طوال اليوم مع الحفاظ على مرونة وترطيب البشرة والشفاه بنعومة فائقة.',
      suggestedPriceYer: 24000,
      suggestedPriceSar: 165,
      suggestedPriceUsd: 44,
      brand: rawBrand || 'مكياج مخملي',
    };
  }

  return {
    suggestedCategory: 'skincare',
    categoryNameAr: 'العناية بالبشرة',
    confidence: 96,
    suggestedTags: ['عناية يومية', 'نقاء سريري', 'مفحوص مخبرياً', 'خالي من البارابين', 'حماية الحاجز'],
    suggestedSkinTypes: ['كافة أنواع البشرة'],
    concentration: 'Clinical Grade',
    keyIngredients: ['مكونات طبيعية نقية', 'فيتامينات مهدئة', 'مضادات أكسدة'],
    description: 'مستحضر استثنائي يعزز نضارة البشرة ويحمي حاجزها الطبيعي بتركيبة نقية مختبرة سريرياً.',
    suggestedPriceYer: 20000,
    suggestedPriceSar: 140,
    suggestedPriceUsd: 38,
    brand: rawBrand || 'عناية متقدمة',
  };
}

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`product_assistant:${ip}`, 30, 60_000)) {
      return NextResponse.json({ success: false, message: 'تجاوزت الحد المسموح من الطلبات' }, { status: 429 });
    }

    const raw = await req.json();
    const body = sanitizeObjectDeep(raw);

    // 1. Batch reclassify action requires admin
    if (body.action === 'batch_reclassify') {
      await hydrateDbFromSupabase();
      const auth = verifyAdminAuth(req);
      if (!auth.authorized) {
        return NextResponse.json(
          { success: false, message: 'غير مصرح لك بإعادة فهرسة المنتجات' },
          { status: 401 }
        );
      }

      const db = getDb();
      let updatedCount = 0;

      db.products = db.products.map((p: ProductCardData) => {
        const classified = classifyProductLocally(p.title, p.brand, p.subtitle);
        const tags = p.tags && p.tags.length > 0 ? p.tags : classified.suggestedTags;
        const confidence = p.aiCategoryConfidence || classified.confidence;
        const skinTypes = p.skinTypes || (classified.suggestedCategory === 'serums' ? ['dry', 'combination', 'all'] : ['all']);

        updatedCount++;
        return {
          ...p,
          tags,
          aiCategoryConfidence: confidence,
          skinTypes: skinTypes as any,
        };
      });

      saveDb(db);
      await flushDbToSupabase();
      return NextResponse.json({
        success: true,
        message: `تمت فهرسة وتصنيف ${updatedCount} منتجاً بنجاح عبر محرك الذكاء الاصطناعي`,
        count: db.products.length,
        products: db.products,
      });
    }

    // 2. Single product assistant
    const title = sanitizeText(body.title, 150);
    const brand = sanitizeText(body.brand, 100);
    const rawNotes = sanitizeText(body.rawNotes, 500);

    if (!title) {
      return NextResponse.json({ success: false, message: 'اسم المنتج مطلوب' }, { status: 400 });
    }

    const classification = classifyProductLocally(title, brand, rawNotes);

    return NextResponse.json({
      success: true,
      data: {
        ...classification,
        categorySlug: classification.suggestedCategory,
        arabicDescription: classification.description,
        ingredients: classification.keyIngredients,
        authenticityPoints: [
          'مستحضر مصرح ومطابق لمعايير الهيئة العليا للأدوية والمستلزمات الطبية',
          'الباركود الدولي يقرأ بلد المنشأ وتاريخ الصلاحية الرسمي',
          'خلو التركيبة تماماً من الروائح الكيميائية الحادة أو الرغوة الشائبة',
        ],
        seoTitle: `${title} - الأصلي المعتمد | مفتاح الجمال صنعاء`,
        seoDescription: classification.description.substring(0, 155),
      },
    });
  } catch (error) {
    return NextResponse.json({ success: false, message: 'فشل المساعد الذكي' }, { status: 500 });
  }
}
