/**
 * 语音讨论时长格式化：秒数 → mm:ss（补零两位）。
 */

/** 秒数格式化为 mm:ss（负数按 0 处理） */
export function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
