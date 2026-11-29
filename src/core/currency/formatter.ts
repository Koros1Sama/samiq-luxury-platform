/**
 * SAMIQ Currency Engine
 * Resilient multi-currency formatting tailored for Yemen:
 * Supports YER (ريال يمني), SAR (ريال سعودي), and USD (دولار)
 */

export type CurrencyCode = 'YER' | 'SAR' | 'USD';

export interface CurrencyConfig {
  code: CurrencyCode;
  symbolAr: string;
  symbolEn: string;
  decimals: number;
  rateToUsd: number; // 1 USD = X Currency
}

export const CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  YER: {
    code: 'YER',
    symbolAr: 'ر.ي',
    symbolEn: 'YER',
    decimals: 0,
    rateToUsd: 535, // Sanaa peg benchmark
  },
  SAR: {
    code: 'SAR',
    symbolAr: 'ر.س',
    symbolEn: 'SAR',
    decimals: 0,
    rateToUsd: 3.75,
  },
  USD: {
    code: 'USD',
    symbolAr: '$',
    symbolEn: '$',
    decimals: 2,
    rateToUsd: 1,
  },
};

/**
 * Formats a numerical amount with the appropriate currency symbol in Arabic RTL context
 */
export function formatCurrency(
  amount: number,
  currency: CurrencyCode = 'YER',
  options?: { showDecimals?: boolean; tabular?: boolean }
): string {
  const config = CURRENCIES[currency] || CURRENCIES.YER;
  const decimals = options?.showDecimals !== undefined
    ? (options.showDecimals ? config.decimals : 0)
    : config.decimals;

  const formattedNumber = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount);

  return `${formattedNumber} ${config.symbolAr}`;
}

export interface ExchangeRatesOverride {
  usdToYer?: number;
  sarToYer?: number;
  usdToSar?: number;
}

/**
 * Converts price from one currency to another using tenant custom rates when provided,
 * falling back to benchmark parity in `CURRENCIES`.
 */
export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates?: ExchangeRatesOverride
): number {
  if (from === to) return amount;
  const toConfig = CURRENCIES[to] || CURRENCIES.YER;
  const round = (val: number) =>
    toConfig.decimals === 0 ? Math.round(val) : Number(val.toFixed(toConfig.decimals));

  // Honor explicit direct pair rates first (crucial for Yemeni YER/SAR market parity)
  if (rates?.sarToYer && rates.sarToYer > 0) {
    if (from === 'YER' && to === 'SAR') return round(amount / rates.sarToYer);
    if (from === 'SAR' && to === 'YER') return round(amount * rates.sarToYer);
  }
  if (rates?.usdToYer && rates.usdToYer > 0) {
    if (from === 'YER' && to === 'USD') return round(amount / rates.usdToYer);
    if (from === 'USD' && to === 'YER') return round(amount * rates.usdToYer);
  }
  if (rates?.usdToSar && rates.usdToSar > 0) {
    if (from === 'SAR' && to === 'USD') return round(amount / rates.usdToSar);
    if (from === 'USD' && to === 'SAR') return round(amount * rates.usdToSar);
  }

  const usdToYer = rates?.usdToYer && rates.usdToYer > 0 ? rates.usdToYer : CURRENCIES.YER.rateToUsd;
  const usdToSar =
    rates?.sarToYer && rates.sarToYer > 0
      ? usdToYer / rates.sarToYer
      : rates?.usdToSar && rates.usdToSar > 0
        ? rates.usdToSar
        : CURRENCIES.SAR.rateToUsd;

  const rateToUsdByCode: Record<CurrencyCode, number> = {
    YER: usdToYer,
    SAR: usdToSar,
    USD: 1,
  };

  const fromRate = rateToUsdByCode[from] || CURRENCIES.YER.rateToUsd;
  const toRate = rateToUsdByCode[to] || CURRENCIES.YER.rateToUsd;

  const inUsd = amount / fromRate;
  return round(inUsd * toRate);
}
