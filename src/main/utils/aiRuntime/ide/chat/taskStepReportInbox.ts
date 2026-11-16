/**
 * taskStepReportInbox — 步骤报告的线程级内存收件箱。
 *
 * 主线程在步骤图执行期间收到的进度/失败报告先入队，下一次 prepareStep 原子取出，
 * 作为最新 user 消息注入模型上下文；仅进程内存态，不做持久化。
 */

/** 单线程待注入报告上限（防异常场景无界堆积，保留最新） */
export const TASK_STEP_REPORT_INBOX_LIMIT = 32;

/** 线程维度待注入报告（threadId → 正文列表） */
const reportsByThread = new Map<string, string[]>();

/**
 * 投递一条步骤报告到线程收件箱
 * @param threadId 目标线程
 * @param text 报告正文（空文本忽略）
 */
export function enqueueThreadStepReport(threadId: string, text: string): void {
  /** 归一正文 */
  const body = text.trim();
  if (!threadId || !body) {
    return;
  }
  /** 当前队列 */
  const queue = reportsByThread.get(threadId) ?? [];
  queue.push(body);
  // info 超限裁剪：保留最新报告，避免异常场景下队列无界增长
  if (queue.length > TASK_STEP_REPORT_INBOX_LIMIT) {
    queue.splice(0, queue.length - TASK_STEP_REPORT_INBOX_LIMIT);
  }
  reportsByThread.set(threadId, queue);
}

/**
 * 原子取出线程全部待注入报告
 * @param threadId 目标线程
 * @returns 报告正文列表（无待注入时为空数组）
 */
export function takeThreadStepReports(threadId: string): string[] {
  if (!threadId) {
    return [];
  }
  /** 当前队列 */
  const queue = reportsByThread.get(threadId);
  if (!queue || queue.length === 0) {
    return [];
  }
  reportsByThread.delete(threadId);
  return queue;
}

/**
 * 清空线程待注入报告（中止/线程删除联动）
 * @param threadId 目标线程
 */
export function clearThreadStepReports(threadId: string): void {
  if (!threadId) {
    return;
  }
  reportsByThread.delete(threadId);
}
