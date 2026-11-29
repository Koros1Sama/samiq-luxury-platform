'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SubpageThemeWrapper, useSubpageTheme } from '@/core/storefront/SubpageThemeWrapper';

function TrackLookupContent() {
  const router = useRouter();
  const { palette, isEn } = useSubpageTheme();
  const [orderInput, setOrderInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = orderInput.trim();
    if (!cleaned) return;
    router.push(`/track/${encodeURIComponent(cleaned)}`);
  };

  return (
    <main className="max-w-xl mx-auto px-4 py-14 space-y-6">
      <div className="text-center space-y-2">
        <h1 className="text-2xl sm:text-3xl font-serif font-bold" style={{ color: palette.text }}>
          {isEn ? 'Track Your Order' : 'تتبع حالة طلبك مباشرة'}
        </h1>
        <p className="text-xs sm:text-sm font-sans" style={{ color: palette.muted }}>
          {isEn
            ? 'Enter your order number (e.g. MIFTAH-7842) to view live preparation and delivery status.'
            : 'أدخل رقم الطلب المرسل إليك عبر واتساب (مثل MIFTAH-7842) لمعرفة مرحلة التجهيز والتوصيل.'}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-6 rounded-2xl border space-y-4 shadow-lg"
        style={{ backgroundColor: palette.surface, borderColor: palette.border }}
      >
        <input
          type="text"
          dir="ltr"
          required
          placeholder="MIFTAH-7842"
          value={orderInput}
          onChange={(e) => setOrderInput(e.target.value)}
          className="w-full min-h-[44px] px-4 py-3 rounded-xl border text-sm font-mono text-center outline-none"
          style={{
            backgroundColor: palette.background,
            borderColor: palette.border,
            color: palette.text,
          }}
        />
        <button
          type="submit"
          className="w-full min-h-[44px] py-3 rounded-xl font-bold text-sm transition hover:brightness-110"
          style={{
            backgroundColor: palette.accent,
            color: palette.isLight ? '#FFFFFF' : '#070709',
          }}
        >
          {isEn ? 'Check Order Status' : 'عرض حالة الطلب'}
        </button>
      </form>
    </main>
  );
}

export default function TrackIndexPage() {
  return (
    <SubpageThemeWrapper showNavHeader={true} showFooter={true} showSimulator={false}>
      <TrackLookupContent />
    </SubpageThemeWrapper>
  );
}
