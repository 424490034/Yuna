/**
 * 中止对账判定核心（纯逻辑，供单测覆盖）。
 *
 * 背景：用户中止一轮后延迟对账，检查「被中止的那一轮」是否按预期收敛；
 * 未收敛（如工具 execute 不响应 abortSignal 悬挂）则强制摘除，防线程永久 in-flight。
 *
 * 关键不变量：对账必须绑定轮次身份而非仅线程 id。终止并发送场景下，
 * 旧轮收尾会立刻续发队首新轮，而对账窗口跨越整个新轮首包耗时（LLM 常超 3s）；
 * 若只按 threadId 认领，新轮会被当成残留轮强杀 —— 表现为
 * 「模型被终止、新消息不触发回复、须手动重发」。
 */

/** 对账判定入参（仅需身份可比性，泛型化避免与运行轮类型耦合） */
export type AbortReconcileProbe<TEntry> = {
  /** 当前挂在该线程上的轮次条目；null/undefined 表示已无运行轮 */
  current: TEntry | null | undefined;
  /** 排程时刻被中止的轮次条目；null 表示中止时该线程本就没有运行轮 */
  expected: TEntry | null;
};

/**
 * 是否需要强制收敛（摘除 runningTurns 并补齐清理）：
 * - 无运行轮：已按预期收敛，不动
 * - 排程时无运行轮（expected 为 null）：不做强制处理，避免摘除其后新登记的轮
 * - 当前轮与被中止轮同一身份：确属悬挂残留，强制收敛
 * - 当前轮是中止后新登记的：豁免，交由新轮自身生命周期收敛
 */
export function shouldForceAbortReconcile<TEntry>(probe: AbortReconcileProbe<TEntry>): boolean {
  if (!probe.current) {
    return false;
  }
  if (probe.expected === null) {
    return false;
  }
  return probe.current === probe.expected;
}
