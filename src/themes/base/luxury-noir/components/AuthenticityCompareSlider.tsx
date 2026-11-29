'use client';

import React, { useState, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { SmartImage } from '@/core/ui/SmartImage';
import { AuthenticityComparisonData } from '@/modules/blocks/types';
import { useStorefront } from '@/core/storefront/StorefrontProvider';
import { useBatchVerifier } from '@/core/storefront/useBatchVerifier';
import { formatWhatsAppDigits, resolveSocialChannel } from '@/core/storefront/contactLinks';
import {
  ShieldCheckIcon,
  VerifiedCheckIcon,
  CrossWarningIcon,
  PlayVideoIcon,
  WhatsAppIcon,
} from './LuxuryIcons';

const VideoVerificationModal = dynamic(
  () => import('./VideoVerificationModal').then((m) => m.VideoVerificationModal),
  { ssr: false }
);

interface AuthenticityCompareSliderProps {
  guideData?: AuthenticityComparisonData;
}

export function AuthenticityCompareSlider(props: AuthenticityCompareSliderProps) {
  const sf = useStorefront();
  const guideData = props.guideData || (sf.blocksData['authenticity-compare'] as AuthenticityComparisonData);
  const palette = sf.palette;
  const isLight = palette?.isLight ?? false;

  const surfaceColor = isLight ? palette?.surfaceHex || '#FFFFFF' : '#0E0E12';
  const surfaceElevated = isLight ? '#F5F2EB' : '#121218';
  const borderColor = isLight ? palette?.borderHex || '#E8E2D8' : 'rgba(255, 255, 255, 0.08)';
  const textColor = isLight ? palette?.textHex || '#1C1917' : '#F4EFE6';
  const mutedColor = isLight ? palette?.mutedHex || '#78716C' : '#9A968E';
  const accentColor = isLight ? palette?.accentHex || '#8C5E3C' : '#C9A84C';

  const [sliderPosition, setSliderPosition] = useState(50); // percentage 0 - 100
  const [isDragging, setIsDragging] = useState(false);
  const [showVideoModal, setShowVideoModal] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Core headless batch verifier hook
  const {
    batchCode,
    setBatchCode,
    verify,
    isVerifying,
    result,
    error,
    reset,
  } = useBatchVerifier();

  const handleMove = useCallback((clientX: number) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    const percentage = Math.max(5, Math.min(95, (x / rect.width) * 100));
    setSliderPosition(percentage);
  }, []);

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length > 0) {
      handleMove(e.touches[0].clientX);
    }
  };

  const handleMouseDown = () => setIsDragging(true);
  const handleMouseUp = () => setIsDragging(false);

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    handleMove(e.clientX);
  };

  const onVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await verify();
  };

  if (!guideData) return null;

  return (
    <section
      id="authenticity-lab"
      className="py-8 sm:py-16 relative transition-colors"
      style={{
        backgroundColor: isLight ? '#FAF7F2' : 'rgba(14, 14, 18, 0.8)',
        borderTop: `1px solid ${borderColor}`,
        borderBottom: `1px solid ${borderColor}`,
      }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* ==================================================================== */}
        {/* 1. Header & Product Authenticity Card                               */}
        {/* ==================================================================== */}
        <div className="text-center max-w-2xl mx-auto space-y-2.5">
          <div
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-sans font-semibold"
            style={{
              backgroundColor: `${accentColor}18`,
              border: `1px solid ${accentColor}40`,
              color: accentColor,
            }}
          >
            <ShieldCheckIcon size={16} color={accentColor} />
            <span>مختبر مفتاح الجمال لكشف المقلد</span>
          </div>
          <h2 className="text-xl sm:text-3xl lg:text-4xl font-serif font-bold" style={{ color: textColor }}>
            البحث باسم المنتج <span style={{ color: accentColor }}>لكشف المقلد ومعرفة علامات الأصلي</span>
          </h2>
          <p className="text-xs sm:text-sm font-sans leading-relaxed" style={{ color: mutedColor }}>
            مستحضرات مصرحة ومطابقة لمعايير الهيئة العليا للأدوية والمستلزمات الطبية. اكتبي اسم المستحضر للتحقق الفوري من علامات الأصلي وكشف المقلد.
          </p>
        </div>

        {/* Verifier Form Card */}
        <div
          className="max-w-2xl mx-auto p-4 sm:p-6 rounded-3xl shadow-2xl space-y-4 border"
          style={{
            backgroundColor: surfaceElevated,
            borderColor: isLight ? borderColor : 'rgba(201, 168, 76, 0.3)',
          }}
        >
          <form onSubmit={onVerifySubmit} className="flex flex-col sm:flex-row gap-2.5 items-stretch">
            <input
              type="text"
              value={batchCode}
              onChange={(e) => setBatchCode(e.target.value)}
              placeholder="مثال: سيروم فيتامين سي، الغسول المرطب، نياسيناميد..."
              className="flex-1 min-h-[44px] px-4 rounded-2xl text-xs sm:text-sm outline-none focus:border-gold transition font-sans border"
              style={{
                backgroundColor: isLight ? '#FFFFFF' : '#070709',
                borderColor: isLight ? borderColor : 'rgba(255, 255, 255, 0.1)',
                color: textColor,
              }}
            />
            <button
              type="submit"
              disabled={isVerifying}
              className="min-h-[44px] min-w-[44px] px-6 rounded-2xl bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-obsidian-dark font-sans font-bold text-xs sm:text-sm shadow-md hover:brightness-110 active:scale-[0.98] transition flex items-center justify-center gap-2"
            >
              <ShieldCheckIcon size={16} color="#070709" />
              <span>{isVerifying ? 'جاري الفحص...' : 'فحص المستحضر'}</span>
            </button>
          </form>

          {/* Quick-Test Presets */}
          <div className="flex items-center gap-1.5 flex-wrap text-xs font-sans text-muted-lux pt-1">
            <span className="text-gold font-semibold">منتجات سريعة:</span>
            <button
              type="button"
              onClick={() => {
                setBatchCode('سيروم فيتامين سي 10%');
                verify('سيروم فيتامين سي 10%');
              }}
              className="min-h-[44px] px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-gold/15 text-champagne border border-white/10 text-xs font-semibold transition active:scale-95"
            >
              سيروم فيتامين سي 10%
            </button>
            <button
              type="button"
              onClick={() => {
                setBatchCode('الغسول المرطب للبشرة');
                verify('الغسول المرطب للبشرة');
              }}
              className="min-h-[44px] px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-gold/15 text-champagne border border-white/10 text-xs font-semibold transition active:scale-95"
            >
              الغسول المرطب
            </button>
            <button
              type="button"
              onClick={() => {
                setBatchCode('سيروم نياسيناميد 10%');
                verify('سيروم نياسيناميد 10%');
              }}
              className="min-h-[44px] px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-gold/15 text-champagne border border-white/10 text-xs font-semibold transition active:scale-95"
            >
              سيروم نياسيناميد
            </button>
            <button
              type="button"
              onClick={() => {
                setBatchCode('منتج غير مصرح ومقلد');
                verify('منتج غير مصرح ومقلد');
              }}
              className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#221216] hover:bg-[#31181F] text-[#F5CCD2] border border-[#993B47]/50 text-xs font-semibold transition active:scale-95"
            >
              منتج مقلد غير مسجل
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/30 text-rose-300 text-xs font-sans">
              {error}
            </div>
          )}

          {/* Verification Result Area */}
          {result && (
            <div className="p-4 rounded-2xl bg-[#070709] border border-white/10 space-y-3 animate-fadeIn">
              {result.success && result.verification?.isVerified ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-emerald-400 font-sans font-bold text-xs sm:text-sm">
                    <VerifiedCheckIcon size={18} color="#34D399" />
                    <span>مستحضر مصرح ومطابق لمعايير الهيئة العليا للأدوية والمستلزمات الطبية</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 text-xs font-sans">
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-muted-lux block">الماركة:</span>
                      <span className="text-ivory font-bold">{result.verification.brand}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-muted-lux block">المستحضر:</span>
                      <span className="text-ivory font-bold">{result.verification.productName}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-muted-lux block">حالة الاعتماد:</span>
                      <span className="text-champagne font-bold">مصرح ومطابق للمعايير</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-muted-lux block">تاريخ الإنتاج:</span>
                      <span className="text-ivory">{result.verification.manufactureDate}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-muted-lux block">مدة الصلاحية:</span>
                      <span className="text-ivory">{result.verification.shelfLife}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5">
                      <span className="text-muted-lux block">الحالة:</span>
                      <span className="text-emerald-400 font-bold">{result.verification.statusNotes}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-rose-400 font-sans font-bold text-xs sm:text-sm">
                    <CrossWarningIcon size={18} color="#FB7185" />
                    <span>تحذير: مستحضر غير مسجل أو يشتبه بكونه مقلداً ومغشوشاً</span>
                  </div>
                  <p className="text-xs text-rose-200/90 font-sans leading-relaxed">
                    {result.verification?.statusNotes || result.message || 'المستحضر المدخل غير مسجل في السجلات المعتمدة. نوصي بتجنب استخدامه والتواصل مع خبيراتنا في فرع حدة أو عبر واتساب.'}
                  </p>
                  <a
                    href={`https://wa.me/${formatWhatsAppDigits(sf.tenant.contact?.whatsapp || sf.tenant.whatsapp)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#25D366]/20 border border-[#25D366]/40 text-[#25D366] font-sans font-bold text-xs inline-flex items-center gap-2"
                  >
                    <WhatsAppIcon size={16} color="#25D366" />
                    <span>إرسال صورة العبوة لخبير المتجر</span>
                  </a>
                </div>
              )}

              <div className="pt-2 border-t border-white/5 flex items-center justify-between">
                <button
                  type="button"
                  onClick={reset}
                  className="min-h-[40px] px-3 text-xs text-muted-lux hover:text-ivory font-sans transition"
                >
                  فحص رقم آخر
                </button>
                <a
                  href="#authenticity-compare"
                  className="min-h-[40px] px-3 text-xs text-champagne hover:text-ivory font-sans font-bold transition flex items-center gap-1"
                >
                  <span>مقارنة العبوة والشكل بالأسفل</span>
                  <span>↓</span>
                </a>
              </div>
            </div>
          )}
        </div>

        {/* ==================================================================== */}
        {/* 2. Interactive Comparison Slider Section                             */}
        {/* ==================================================================== */}
        <div id="authenticity-compare" className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center pt-4">
          {/* Slider Comparator Interactive Frame (7 cols) */}
          <div className="lg:col-span-7">
            <div className="p-2 sm:p-3 rounded-[2rem] bg-white/[0.03] border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.8)]">
              {/* Top Bar Indicators */}
              <div className="flex items-center justify-between px-4 py-2.5 bg-[#070709] rounded-t-2xl border-b border-white/5">
                <div className="flex items-center gap-1.5 text-emerald-400 font-sans font-bold text-xs sm:text-sm">
                  <VerifiedCheckIcon size={16} color="#34D399" />
                  <span>الأصلي المضمون</span>
                </div>
                <span className="text-xs text-muted-lux font-sans truncate max-w-[140px] sm:max-w-none">
                  {guideData.productTitle}
                </span>
                <div className="flex items-center gap-1.5 text-rose-400 font-sans font-bold text-xs sm:text-sm">
                  <span>التقليد المغشوش</span>
                  <CrossWarningIcon size={16} color="#FB7185" />
                </div>
              </div>

              {/* Interactive Image Split View Container (physical LTR geometry with RTL badge text) */}
              <div
                ref={containerRef}
                dir="ltr"
                onMouseMove={handleMouseMove}
                onMouseDown={handleMouseDown}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                onTouchMove={handleTouchMove}
                className="relative h-[320px] sm:h-[400px] w-full overflow-hidden select-none cursor-ew-resize rounded-b-2xl bg-[#09090D]"
              >
                {/* 1. RIGHT SIDE: Fake / Counterfeit Product Studio Photographic Render */}
                <div className="absolute inset-0 w-full h-full bg-[#111016] flex items-center justify-center p-4 sm:p-6">
                  <div className="relative w-full h-full rounded-xl overflow-hidden flex items-center justify-center">
                    <SmartImage
                      src={guideData.counterfeit?.image || '/media/products/serum-vitamin-c.jpg'}
                      alt="التقليد المغشوش"
                      fill
                      priority={false}
                      sizes="(max-width: 1024px) 100vw, 600px"
                      className="object-cover object-center filter blur-[0.5px] contrast-75 brightness-75 mix-blend-luminosity"
                    />
                    <div className="absolute inset-0 bg-[#1B0B0F]/35 mix-blend-multiply" />
                    <div
                      dir="rtl"
                      className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-[#0A0A0E]/92 border border-[#993B47]/55 text-xs text-[#F5CCD2] font-sans font-semibold"
                    >
                      بديل مغشوش: رغوة + بدون ختم اعتماد
                    </div>
                  </div>
                </div>

                {/* 2. LEFT SIDE: Original Genuine Product Photographic Render (Clipped) */}
                <div
                  className="absolute inset-0 w-full h-full bg-[#0A0D0E] flex items-center justify-center p-4 sm:p-6"
                  style={{
                    clipPath: `inset(0 ${100 - sliderPosition}% 0 0)`,
                  }}
                >
                  <div className="relative w-full h-full rounded-xl overflow-hidden flex items-center justify-center">
                    <SmartImage
                      src={guideData.original?.image || '/media/products/serum-vitamin-c.jpg'}
                      alt="الأصلي المضمون"
                      fill
                      priority={false}
                      sizes="(max-width: 1024px) 100vw, 600px"
                      className="object-cover object-center contrast-110 brightness-95"
                    />
                    <div className="absolute inset-0 bg-gold/10 mix-blend-overlay" />
                    <div
                      dir="rtl"
                      className="absolute top-3 left-3 px-3 py-1.5 rounded-lg bg-[#0A0A0E]/92 border border-gold/45 text-xs text-champagne font-sans font-semibold flex items-center gap-1.5"
                    >
                      <VerifiedCheckIcon size={14} color="#C9A84C" />
                      <span>الأصلي المعتمد: مصرح ومطابق للمعايير</span>
                    </div>
                  </div>
                </div>

                {/* 3. CENTER DRAGGABLE HANDLE DIVIDER (Aligned with physical LTR clipPath) */}
                <div
                  className="absolute top-0 bottom-0 w-[2px] bg-gradient-to-b from-[#FCF6BA] via-[#C9A84C] to-[#B38728] shadow-[0_0_12px_#C9A84C] pointer-events-none"
                  style={{ left: `${sliderPosition}%` }}
                >
                  <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-10 h-10 rounded-full bg-gradient-to-r from-[#BF953F] to-[#B38728] border-2 border-white shadow-[0_0_15px_rgba(201,168,76,0.8)] flex items-center justify-center text-obsidian-dark font-bold text-xs select-none">
                    ⟨ ⟩
                  </div>
                </div>
              </div>

              {/* Slider Bottom Helper Note */}
              <div className="px-4 py-2.5 bg-[#070709] rounded-b-2xl border-t border-white/5 flex items-center justify-between text-xs text-muted-lux font-sans">
                <span>اسحبي يميناً ويساراً للمقارنة</span>
                <span className="text-gold font-medium">
                  موضع الفحص: {Math.round(sliderPosition)}%
                </span>
              </div>
            </div>
          </div>

          {/* Checklist of Authenticity Markers (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-sans font-semibold block" style={{ color: accentColor }}>
                معايير الفحص المعتمدة
              </span>
              <h3 className="text-lg sm:text-2xl font-serif font-bold" style={{ color: textColor }}>
                كيف تكتشفين المنتج الأصلي في 10 ثوانٍ؟
              </h3>
            </div>

            <div className="space-y-2.5">
              {guideData.checklist.map((item, index) => (
                <div
                  key={index}
                  className="p-3 sm:p-3.5 rounded-2xl transition-all border"
                  style={{
                    backgroundColor: isLight ? surfaceElevated : '#121218',
                    borderColor: isLight ? borderColor : 'rgba(255, 255, 255, 0.05)',
                  }}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 border"
                      style={{
                        backgroundColor: `${accentColor}18`,
                        borderColor: `${accentColor}40`,
                        color: accentColor,
                      }}
                    >
                      {index + 1}
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-xs sm:text-sm font-semibold" style={{ color: textColor }}>
                        {item.title}
                      </h4>
                      <p className="text-xs text-emerald-400 font-sans flex items-center gap-1.5">
                        <VerifiedCheckIcon size={13} color="#34D399" />
                        <span>الأصلي: {item.originalFeature}</span>
                      </p>
                      <p className="text-xs text-rose-400 font-sans flex items-center gap-1.5">
                        <CrossWarningIcon size={13} color="#FB7185" />
                        <span>المغشوش: {item.fakeRisk}</span>
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Video Verification Trigger Button */}
            <div className="pt-2 space-y-2">
              <button
                type="button"
                onClick={() => setShowVideoModal(true)}
                className="w-full min-h-[44px] py-3 px-4 rounded-2xl border font-sans font-bold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition-all shadow-md group"
                style={{
                  backgroundColor: isLight ? surfaceElevated : '#121218',
                  borderColor: isLight ? borderColor : 'rgba(201, 168, 76, 0.4)',
                  color: textColor,
                }}
              >
                <div
                  className="w-6 h-6 rounded-full flex items-center justify-center group-hover:scale-110 transition shrink-0"
                  style={{ backgroundColor: `${accentColor}25`, color: accentColor }}
                >
                  <PlayVideoIcon size={14} color={accentColor} />
                </div>
                <span>مشاهدة شروحات فحص القوام والعبوة</span>
              </button>

              {(() => {
                const tk = resolveSocialChannel(sf.tenant, 'tiktok');
                const ig = resolveSocialChannel(sf.tenant, 'instagram');
                if (!tk && !ig) return null;
                return (
                  <div className="grid grid-cols-2 gap-2 text-xs font-sans">
                    {tk && (
                      <a
                        href={tk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-champagne flex items-center justify-center font-semibold transition truncate"
                      >
                        مقاطع تيك توك ←
                      </a>
                    )}
                    {ig && (
                      <a
                        href={ig.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-champagne flex items-center justify-center font-semibold transition truncate"
                      >
                        إنستغرام المتجر ←
                      </a>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>

      {/* Video Verification Modal (Dynamic, code-split) */}
      {showVideoModal && (
        <VideoVerificationModal
          isOpen={showVideoModal}
          onClose={() => setShowVideoModal(false)}
        />
      )}
    </section>
  );
}
