/**
 * 语音讨论时长格式化：不足 1 小时 → mm:ss；满 1 小时 → h:mm:ss。
 */

/** 秒数格式化为时长（负数按 0 处理；小时不补零，分秒补零两位） */
export function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const hh = Math.floor(sec / 3600);
  const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return hh > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}
