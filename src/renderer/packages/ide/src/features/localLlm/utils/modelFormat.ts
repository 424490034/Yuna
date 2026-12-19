/**
 * 模型库展示用的数值与容量格式化纯逻辑。
 */

// 按指定小数位格式化数值并附带单位
function formatScaled(value: number, unit: string, digits: number): string {
  return `${value.toFixed(digits)}${unit}`;
}

// 字节数转为易读容量；未知返回破折号
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  // 依次换算到更大的容量单位
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return formatScaled(value, ` ${units[index]}`, value >= 100 ? 0 : value >= 10 ? 1 : 2);
}

// 参数量转为 B/M/K 简写
export function formatParameters(count: number | null | undefined): string {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 0) {
    return '—';
  }
  // 按量级选择单位
  if (count >= 1_000_000_000) {
    return formatScaled(count / 1_000_000_000, 'B', count / 1_000_000_000 >= 100 ? 0 : 1);
  }
  if (count >= 1_000_000) {
    return formatScaled(count / 1_000_000, 'M', count / 1_000_000 >= 100 ? 0 : 1);
  }
  if (count >= 1_000) {
    return formatScaled(count / 1_000, 'K', 0);
  }
  return String(Math.round(count));
}

// 上下文长度转为 K/M 简写
export function formatContextLength(length: number | null | undefined): string {
  if (length === null || length === undefined || !Number.isFinite(length) || length < 0) {
    return '—';
  }
  // 小于 1024 时直接展示原值
  if (length < 1024) {
    return String(Math.round(length));
  }
  // 大于等于 1M 时使用 M
  if (length >= 1024 * 1024) {
    return `${Number((length / (1024 * 1024)).toFixed(1))}M`;
  }
  return `${Number((length / 1024).toFixed(1))}K`;
}

// 进度百分比截断到 0 至 100；未知返回破折号
export function formatPercent(percent: number | null | undefined): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) {
    return '—';
  }
  return `${Math.round(Math.min(100, Math.max(0, percent)))}%`;
}

// 把任意值收敛为 0 至 100 的进度值
export function clampPercent(percent: number | null | undefined): number {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) {
    return 0;
  }
  return Math.min(100, Math.max(0, percent));
}
