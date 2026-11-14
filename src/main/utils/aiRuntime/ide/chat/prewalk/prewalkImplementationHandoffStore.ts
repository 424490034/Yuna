/**
 * prewalkImplementationHandoffStore — 实现交接待办（线程级）
 *
 * 语义：本轮判定为「实现」后登记待办，下一轮模型解析时切换到实现档并消费待办。
 * 与计划模式迁移一致，切换发生在轮次边界（流式中不打断当前轮）。
 */

/** 待办记录 */
interface HandoffEntry {
  /** 登记时间 */
  at: number;
  /** 触发原因（日志） */
  reason?: string;
}

/** 线程 id → 待办 */
const handoffs = new Map<string, HandoffEntry>();

/** 登记实现交接待办（重复登记覆盖时间） */
export function markPrewalkImplementationHandoff(threadId: string, reason?: string): void {
  const id = threadId.trim();
  if (!id) {
    return;
  }
  handoffs.set(id, { at: Date.now(), ...(reason ? { reason } : {}) });
}

/** 读取但不消费（观测/测试） */
export function peekPrewalkImplementationHandoff(threadId: string): boolean {
  return handoffs.has(threadId.trim());
}

/** 消费待办（返回是否命中） */
export function consumePrewalkImplementationHandoff(threadId: string): { consumed: boolean; reason?: string } {
  const id = threadId.trim();
  const entry = handoffs.get(id);
  if (!entry) {
    return { consumed: false };
  }
  handoffs.delete(id);
  return { consumed: true, ...(entry.reason ? { reason: entry.reason } : {}) };
}

/** 清空（线程删除/测试） */
export function clearPrewalkImplementationHandoffs(): void {
  handoffs.clear();
}
