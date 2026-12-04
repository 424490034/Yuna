// info 上下文用量展示计算：由 used/total 计算展示态（缺 used 隐藏，缺 total 仅展示已用）
// info 供底栏用量条渲染，ratio 用于填充比例

import { formatTokenCount as formatTokenCountCore } from './tokenFormat';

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

// info 用量数值格式化（兼容旧位置参数）：转交统一 token 格式化实现
export function formatTokenCount(count: number, locale?: string, hideZeroDecimals = false): string {
  return formatTokenCountCore(count, { locale, hideZeroDecimals });
}
