// info 时间格式化工具 — 将毫秒值转换为人类可读的耗时字符串
// info 对齐 cherry-studio TraceTree.tsx 中的 convertTime 实现

/**
 * 将毫秒值转换为人类可读的耗时字符串
 * - >100s 显示秒（无小数）
 * - >10s 显示秒（1 位小数）
 * - >1s 显示秒（2 位小数）
 * - >100ms 显示毫秒（无小数）
 * - >10ms 显示毫秒（1 位小数）
 * - 其余显示毫秒（2 位小数）
 */
export function convertTime(time: number | null): string {
  if (time == null) {
    return '';
  }

  if (time > 100000) {
    return `${(time / 1000).toFixed(0)}s`;
  }

  if (time > 10000) {
    return `${(time / 1000).toFixed(1)}s`;
  }

  if (time > 1000) {
    return `${(time / 1000).toFixed(2)}s`;
  }

  if (time > 100) {
    return `${time.toFixed(0)}ms`;
  }

  if (time > 10) {
    return `${time.toFixed(1)}ms`;
  }

  return time.toFixed(2) + 'ms';
}

/**
 * 格式化时间戳为可读字符串
 * 格式：YYYY-MM-DD HH:mm:ss.SSS
 */
export function formatDate(timestamp: number | null): string {
  if (timestamp == null) return '';
  const date = new Date(timestamp);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${date.getMilliseconds().toString().padStart(3, '0')}`;
}
