/**
 * 运行时轮次摘要存储
 *
 * 口径：
 * - 只保留每个会话最近一轮的耗时/用量与最近一次错误摘要；
 * - 错误摘要已经过截断，落盘或外发前仍需统一脱敏；
 * - 纯内存状态，进程重启即失效。
 */

/** 最近一轮摘要 */
export interface RuntimeTurnSummary {
  /** 记录时间（毫秒） */
  at: number;
  /** 本轮耗时（毫秒） */
  durationMs: number;
  /** 输入 token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 本轮金额 */
  cost: number;
}

/** 轮次结束事件载荷 */
export interface RuntimeTurnEndPayload {
  /** 会话 id */
  threadId?: string;
  /** 本轮耗时（毫秒） */
  durationMs?: number;
  /** 输入 token */
  inputTokens?: number;
  /** 输出 token */
  outputTokens?: number;
  /** 本轮金额 */
  cost?: number;
}

/** 每会话最近一轮摘要 */
const lastTurnByThread = new Map<string, RuntimeTurnSummary>();

/** 每会话最近一次轮次错误摘要 */
const lastErrorByThread = new Map<string, string>();

/**
 * 记录轮次结束摘要
 *
 * @param payload 轮次结束事件载荷
 */
export function rememberTurnEnd(payload: RuntimeTurnEndPayload): void {
  const threadId = payload.threadId;
  if (!threadId) {
    return;
  }
  lastTurnByThread.set(threadId, {
    at: Date.now(),
    durationMs: payload.durationMs ?? 0,
    inputTokens: payload.inputTokens ?? 0,
    outputTokens: payload.outputTokens ?? 0,
    cost: payload.cost ?? 0,
  });
}

/**
 * 读取会话最近一轮摘要
 *
 * @param threadId 会话 id
 * @returns 摘要或 undefined
 */
export function readLastTurnSummary(threadId: string): RuntimeTurnSummary | undefined {
  return lastTurnByThread.get(threadId);
}

/**
 * 记录会话最近一次错误摘要
 *
 * @param threadId 会话 id
 * @param message 已截断的错误消息
 */
export function rememberTurnError(threadId: string, message: string): void {
  lastErrorByThread.set(threadId, message);
}

/**
 * 清空会话陈旧错误摘要
 *
 * @param threadId 会话 id
 */
export function clearTurnError(threadId: string): void {
  lastErrorByThread.delete(threadId);
}

/**
 * 读取会话最近一次错误摘要
 *
 * @param threadId 会话 id
 * @returns 错误消息或 undefined
 */
export function readLastTurnError(threadId: string): string | undefined {
  return lastErrorByThread.get(threadId);
}
