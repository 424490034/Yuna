// info 上下文用量展示计算：由 used/total 计算展示态（缺 used 隐藏，缺 total 仅展示已用）
// info 供底栏用量条渲染，ratio 用于填充比例

// info 原始用量
export interface ContextUsage {
  // info 已用 token
  used?: number;
  // info 上限 token
  total?: number;
}

// info 展示态
export interface UsageDisplay {
  // info 是否展示（缺 used 时隐藏）
  visible: boolean;
  // info 已用
  used?: number;
  // info 上限
  total?: number;
  // info 填充比例（0~1，缺 total 时 undefined）
  ratio?: number;
}

// info 计算用量展示态
export function computeUsageDisplay(usage?: ContextUsage): UsageDisplay {
  const used = usage?.used;
  if (typeof used !== 'number' || !Number.isFinite(used) || used < 0) {
    return { visible: false };
  }
  const total = usage?.total;
  if (typeof total === 'number' && Number.isFinite(total) && total > 0) {
    const ratio = Math.min(1, Math.max(0, used / total));
    return { visible: true, used, total, ratio };
  }
  // info 无上限：仅展示已用数值
  return { visible: true, used };
}

// info 用量数值格式化：千分位 K / 百万分位 M，可选省略 .0
export function formatTokenCount(count: number, locale?: string, hideZeroDecimals = false): string {
  const formatNumber = (value: number, opts: Intl.NumberFormatOptions): string =>
    new Intl.NumberFormat(locale, opts).format(value);
  const withSuffix = (value: number, suffix: string): string => {
    if (hideZeroDecimals && value.toFixed(1).endsWith('.0')) {
      return `${formatNumber(Math.floor(value), { maximumFractionDigits: 0 })}${suffix}`;
    }
    return `${formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}${suffix}`;
  };
  if (count >= 1_000_000) {
    return withSuffix(count / 1_000_000, 'M');
  }
  if (count >= 1_000) {
    return withSuffix(count / 1_000, 'K');
  }
  return formatNumber(count, { maximumFractionDigits: 0 });
}
