// info 统一的 token 数量展示格式化：K/M 缩写、大数整数化、可选省略 .0
// info acpUsage / contextMeterFormat 等调用点共用此单一实现，避免双份格式化口径

/** info token 数量格式化选项 */
export interface TokenCountFormatOptions {
  /** info 数字分组与小数点区域设置（缺省用运行环境默认） */
  locale?: string;
  /** info 省略整数后的小数零（1.0M → 1M） */
  hideZeroDecimals?: boolean;
}

/**
 * info 格式化缩写后的数值：大数（M≥10 / K≥100）整数化，其余保留 1 位小数；
 * info 关闭分组避免出现 1,000K 之类冗余分组。
 */
function formatScaled(
  value: number,
  suffix: string,
  options: { locale?: string; digits: number; hideZeroDecimals: boolean },
): string {
  const { locale, digits, hideZeroDecimals } = options;
  // info 整数化或省略零时最小小数位为 0，否则保证 1 位小数
  const minimumFractionDigits = hideZeroDecimals || digits === 0 ? 0 : 1;
  // info 缩写值不再做千分位分组，区域设置只影响小数分隔符
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits,
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(value);
  return `${formatted}${suffix}`;
}

/**
 * info 统一 token 数量格式化：
 * info 非有限值或非正数返回 0；小于 1000 原值；K/M 缩写；大数整数化。
 */
export function formatTokenCount(count: number, options: TokenCountFormatOptions = {}): string {
  const { locale, hideZeroDecimals = false } = options;
  // info 非法或非正数按 0 展示，避免 NaN / 负数污染 UI
  if (!Number.isFinite(count) || count <= 0) {
    return '0';
  }
  if (count >= 1_000_000) {
    const scaled = count / 1_000_000;
    return formatScaled(scaled, 'M', { locale, digits: scaled >= 10 ? 0 : 1, hideZeroDecimals });
  }
  if (count >= 1_000) {
    const scaled = count / 1_000;
    return formatScaled(scaled, 'K', { locale, digits: scaled >= 100 ? 0 : 1, hideZeroDecimals });
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: false }).format(count);
}

/** info 紧凑展示：等价于省略整数零，固定 ASCII 小数分隔符以保持历史口径 */
export function formatTokenCountShort(count: number): string {
  return formatTokenCount(count, { locale: 'en-US', hideZeroDecimals: true });
}
