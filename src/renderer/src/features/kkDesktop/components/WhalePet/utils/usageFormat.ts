import { priceCurrencySymbol, type PriceCurrency } from '../../../../../../../shared/ide/petPricing';

/** token 数转人类可读（234567 → 1.2M；不足万显示原值） */
export const formatTokens = (tokens: number): string => {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`;
  }
  if (tokens >= 10_000) {
    return `${(tokens / 1000).toFixed(1)}K`;
  }
  return `${Math.round(tokens)}`;
};

/** 金额转人类可读（全局币种；小于 0.01 显示 <0.01） */
export const formatCost = (amount: number, currency: PriceCurrency): string => {
  if (amount > 0 && amount < 0.01) {
    return '<0.01';
  }
  return `${priceCurrencySymbol(currency)}${amount.toFixed(2)}`;
};

/** 三桶费用行（缓存命中/未命中/输出，值为 0 的桶不显示） */
export const formatCostBuckets = (
  input: number,
  cacheRead: number,
  output: number,
  currency: PriceCurrency,
): string => {
  /** 非空桶文本 */
  const parts: string[] = [];
  if (cacheRead > 0) {
    parts.push(`缓存命中 ${formatCost(cacheRead, currency)}`);
  }
  if (input > 0) {
    parts.push(`缓存未命中 ${formatCost(input, currency)}`);
  }
  if (output > 0) {
    parts.push(`输出 ${formatCost(output, currency)}`);
  }
  return parts.join(' · ');
};

/** 小时键转标签（4 → 04:00） */
export const formatHourLabel = (hour: number): string =>
  `${String(hour).padStart(2, '0')}:00`;

/** 日键转短标签（2026-01-02 → 01-02） */
export const formatDayLabel = (dayKey: string): string =>
  dayKey.length >= 10 ? dayKey.slice(5) : dayKey;
