'use client';

import React from 'react';

interface AdminLoginGateProps {
  passcode: string;
  onPasscodeChange: (value: string) => void;
  authError: string;
  onSubmit: (e: React.FormEvent) => void;
  showDevQuickLogin?: boolean;
  onQuickDevLogin?: () => void;
}

export function AdminLoginGate({
  passcode,
  onPasscodeChange,
  authError,
  onSubmit,
  showDevQuickLogin = false,
  onQuickDevLogin,
}: AdminLoginGateProps) {
  return (
    <div className="min-h-screen bg-[#070709] text-ivory flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-md p-8 rounded-3xl bg-[#0E0E12] border border-[#C9A84C]/20 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-serif font-bold text-champagne">
            بوابة التاجر وإدارة المتجر الملكي
          </h1>
          <p className="text-xs text-muted-lux font-sans">
            سَامِق — نظام إدارة الموارد والكتالوج والمخزن الموحد
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs text-gold font-bold block">
              رمز دخول الإدارة (Passcode):
            </label>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="أدخل رمز المرور الإداري..."
              value={passcode}
              onChange={(e) => onPasscodeChange(e.target.value)}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-ivory text-sm focus:border-gold outline-none"
            />
          </div>

          {authError && <p className="text-xs text-rose-400">{authError}</p>}

          <button
            type="submit"
            className="w-full min-h-[44px] py-3 rounded-xl bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-obsidian-dark font-sans font-bold text-sm shadow-[0_4px_20px_rgba(201,168,76,0.25)] hover:brightness-110 transition"
          >
            تسجيل الدخول للنظام
          </button>
        </form>

        {showDevQuickLogin && onQuickDevLogin && (
          <div className="pt-2 border-t border-white/10 text-center">
            <button
              type="button"
              onClick={onQuickDevLogin}
              className="min-h-[44px] text-xs text-champagne hover:underline inline-flex items-center"
            >
              دخول سريع لبيئة التطوير المحلية
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
