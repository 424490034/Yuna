/**
 * 渲染进程遥测系统
 * 纯本地 UI 事件计数器，不上报外部服务
 */

/* 事件历史 */
const entries: Array<{ event: string; payload: Record<string, unknown> }> = [];

/* 事件计数器（按 event 分组） */
const counters = new Map<string, number>();

/* 记录 UI 事件 */
export function trackUiEvent(event: string, payload: Record<string, unknown> = {}): void {
  const count = (counters.get(event) ?? 0) + 1;
  counters.set(event, count);
  entries.push({ event, payload });
  console.info(`[遥测] ${event}`, payload);
}

/* 记录耗时事件 */
function trackUiTiming(event: string, durationMs: number, payload: Record<string, unknown> = {}): void {
  trackUiEvent(event, { ...payload, durationMs });
}

/* 开始计时，返回停止函数 */
export function startUiTiming(event: string, payload: Record<string, unknown> = {}): () => void {
  const start = performance.now();
  return () => {
    const durationMs = Math.round(performance.now() - start);
    trackUiTiming(event, durationMs, payload);
  };
}
