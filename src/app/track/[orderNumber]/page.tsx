'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { SubpageThemeWrapper, useSubpageTheme } from '@/core/storefront/SubpageThemeWrapper';
import { formatCurrency } from '@/core/currency/formatter';
import { ThemeCurrencyCode } from '@/themes/contract';

interface TrackingPayload {
  orderNumber: string;
  status: 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
  city: string;
  itemCount: number;
  itemsSummary: Array<{ title: string; quantity: number }>;
  totalYer: number;
  currency: ThemeCurrencyCode;
  paymentMethod: string;
  paymentVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

const STEPS: Array<{ key: TrackingPayload['status']; labelAr: string; labelEn: string }> = [
  { key: 'pending', labelAr: 'تم استلام الطلب', labelEn: 'Order Received' },
  { key: 'confirmed', labelAr: 'تم التأكيد', labelEn: 'Confirmed' },
  { key: 'processing', labelAr: 'قيد التجهيز والفحص', labelEn: 'Preparing' },
  { key: 'shipped', labelAr: 'خرج للتوصيل', labelEn: 'Out for Delivery' },
  { key: 'delivered', labelAr: 'تم التسليم', labelEn: 'Delivered' },
];

function safeDecodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function OrderTrackDetailContent() {
  const params = useParams();
  const router = useRouter();
  const { palette, isEn } = useSubpageTheme();
  const orderNumber = safeDecodeParam((params?.orderNumber as string) || '');

  const [tracking, setTracking] = useState<TrackingPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [lookupInput, setLookupInput] = useState(orderNumber);

  useEffect(() => {
    setLookupInput(orderNumber);
  }, [orderNumber]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMsg('');
    fetch(`/api/store/orders?track=${encodeURIComponent(orderNumber)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.success && data.tracking) {
          setTracking(data.tracking);
        } else {
          setTracking(null);
          setErrorMsg(data?.message || 'لم يتم العثور على هذا الطلب');
        }
      })
      .catch(() => {
        if (active) setErrorMsg('تعذر الاستعلام عن حالة الطلب حالياً');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderNumber]);

  const currentStepIdx = tracking ? STEPS.findIndex((s) => s.key === tracking.status) : -1;

  return (
    <main className="max-w-3xl mx-auto px-4 py-10 sm:py-14 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold" style={{ color: palette.text }}>
            {isEn ? 'Live Order Tracking' : 'تتبع حالة الطلب'}
          </h1>
          <p className="text-xs font-mono mt-1" style={{ color: palette.accent }}>
            {orderNumber}
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (lookupInput.trim()) router.push(`/track/${encodeURIComponent(lookupInput.trim())}`);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            dir="ltr"
            value={lookupInput}
            onChange={(e) => setLookupInput(e.target.value)}
            placeholder="MIFTAH-7842"
            className="min-h-[44px] px-3 py-2 rounded-xl border text-xs font-mono outline-none w-40"
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.border,
              color: palette.text,
            }}
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold"
            style={{
              backgroundColor: palette.accent,
              color: palette.isLight ? '#FFFFFF' : '#070709',
            }}
          >
            {isEn ? 'Track' : 'بحث'}
          </button>
        </form>
      </div>

      {isLoading && (
        <div
          className="p-8 rounded-2xl border text-center text-sm"
          style={{ backgroundColor: palette.surface, borderColor: palette.border, color: palette.muted }}
        >
          {isEn ? 'Checking order status...' : 'جارٍ الاستعلام عن حالة الطلب...'}
        </div>
      )}

      {!isLoading && errorMsg && (
        <div
          className="p-8 rounded-2xl border text-center space-y-4"
          style={{ backgroundColor: palette.surface, borderColor: palette.border }}
        >
          <p className="text-sm font-bold text-rose-500">{errorMsg}</p>
          <Link
            href="/"
            className="inline-flex items-center min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold"
            style={{
              backgroundColor: palette.accent,
              color: palette.isLight ? '#FFFFFF' : '#070709',
            }}
          >
            {isEn ? 'Return to Store' : 'العودة إلى المتجر'}
          </Link>
        </div>
      )}

      {!isLoading && tracking && (
        <div
          className="p-6 sm:p-8 rounded-3xl border space-y-8 shadow-xl"
          style={{ backgroundColor: palette.surface, borderColor: palette.border }}
        >
          {tracking.status === 'cancelled' ? (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-sm font-bold text-center">
              {isEn ? 'This order has been cancelled.' : 'تم إلغاء هذا الطلب.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              {STEPS.map((step, idx) => {
                const isDone = idx <= currentStepIdx;
                return (
                  <div
                    key={step.key}
                    className="p-3 rounded-xl border text-center space-y-1 transition"
                    style={{
                      borderColor: isDone ? palette.accent : palette.border,
                      backgroundColor: isDone ? `${palette.accent}18` : 'transparent',
                    }}
                  >
                    <span
                      className="inline-flex w-6 h-6 rounded-full items-center justify-center text-xs font-mono font-bold"
                      style={{
                        backgroundColor: isDone ? palette.accent : palette.border,
                        color: isDone ? (palette.isLight ? '#FFFFFF' : '#070709') : palette.muted,
                      }}
                    >
                      {idx + 1}
                    </span>
                    <p
                      className="text-xs font-bold"
                      style={{ color: isDone ? palette.text : palette.muted }}
                    >
                      {isEn ? step.labelEn : step.labelAr}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t text-xs"
            style={{ borderColor: palette.border }}
          >
            <div>
              <span className="block" style={{ color: palette.muted }}>
                {isEn ? 'Destination' : 'المدينة'}
              </span>
              <strong style={{ color: palette.text }}>{tracking.city}</strong>
            </div>
            <div>
              <span className="block" style={{ color: palette.muted }}>
                {isEn ? 'Total' : 'الإجمالي'}
              </span>
              <strong className="font-mono" style={{ color: palette.accent }}>
                {formatCurrency(tracking.totalYer, tracking.currency)}
              </strong>
            </div>
            <div>
              <span className="block" style={{ color: palette.muted }}>
                {isEn ? 'Items' : 'عدد القطع'}
              </span>
              <strong style={{ color: palette.text }}>{tracking.itemCount}</strong>
            </div>
            <div>
              <span className="block" style={{ color: palette.muted }}>
                {isEn ? 'Payment Status' : 'حالة السداد'}
              </span>
              <strong style={{ color: palette.text }}>
                {tracking.paymentVerified
                  ? isEn
                    ? 'Verified'
                    : 'تم التأكيد'
                  : isEn
                    ? 'On Delivery / Pending'
                    : 'عند الاستلام / قيد المراجعة'}
              </strong>
            </div>
          </div>

          <div className="space-y-2 pt-4 border-t" style={{ borderColor: palette.border }}>
            <h2 className="text-xs font-bold" style={{ color: palette.accent }}>
              {isEn ? 'Ordered Items' : 'ملخص المنتجات'}
            </h2>
            <ul className="space-y-1.5 text-xs">
              {tracking.itemsSummary.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-center justify-between py-1.5 border-b last:border-b-0"
                  style={{ borderColor: palette.border, color: palette.text }}
                >
                  <span>{item.title}</span>
                  <span className="font-mono font-bold" style={{ color: palette.accent }}>
                    ×{item.quantity}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </main>
  );
}

export default function OrderTrackPage() {
  return (
    <SubpageThemeWrapper showNavHeader={true} showFooter={true} showSimulator={false}>
      <OrderTrackDetailContent />
    </SubpageThemeWrapper>
  );
}
