/**
 * ptcBudgetCore — 单次编程式工具程序的总尝试额度计算与错误文本。
 *
 * 额度按运行时解析后的超时时间折算，是程序级总预算而非滚动速率窗口。
 */

/** 默认每分钟超时对应的工具调用尝试额度 */
export const PTC_DEFAULT_MAX_SUB_CALLS_PER_MINUTE = 1024;

/** 运行时未提供有效超时时的默认超时（毫秒） */
export const PTC_DEFAULT_TIMEOUT_MS = 120_000;

/**
 * 归一每分钟调用额度：非正数、非有限值回退默认值。
 * @param value 调用方配置的每分钟额度
 * @returns 可用的正数额度
 */
export function normalizePtcCallsPerMinute(value?: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : PTC_DEFAULT_MAX_SUB_CALLS_PER_MINUTE;
}

/**
 * 计算一次程序可尝试的工具调用总数。
 * @param timeoutMs 运行时解析后的超时毫秒数；null 表示无截止时间
 * @param perMinute 每分钟额度
 * @returns 程序总尝试次数上限；无截止时间时为 Infinity
 */
export function resolvePtcCallAllowance(
  timeoutMs: number | null | undefined,
  perMinute: number = PTC_DEFAULT_MAX_SUB_CALLS_PER_MINUTE,
): number {
  if (timeoutMs === null) return Number.POSITIVE_INFINITY;
  const effectivePerMinute = normalizePtcCallsPerMinute(perMinute);
  const effectiveTimeout =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : PTC_DEFAULT_TIMEOUT_MS;
  return Math.max(1, Math.floor(effectiveTimeout / 60_000 * effectivePerMinute));
}

/**
 * 构造预算耗尽时返回给模型与运行时的统一错误文本。
 * @param params 上限、当前尝试序号、每分钟额度、超时与工具名
 * @returns 明确的错误说明（含循环提示）
 */
export function formatPtcCallLimitMessage(params: {
  /** 程序总尝试额度 */
  limit: number;
  /** 触发超限的尝试序号 */
  attempt: number;
  /** 每分钟调用额度 */
  perMinute: number;
  /** 运行时解析后的超时；null 表示无截止时间 */
  timeoutMs: number | null | undefined;
  /** 被拒绝的工具名 */
  toolName: string;
}): string {
  const { limit, attempt, perMinute, timeoutMs, toolName } = params;
  const timeoutNote =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs)
      ? `; ${Math.round(timeoutMs / 1000)}s limit`
      : '';
  return (
    `Error: run_code exceeded its limit of ${limit} tool calls ` +
    `(${perMinute} per minute of its timeout${timeoutNote}); ` +
    `call ${attempt} (${toolName}) was not dispatched. ` +
    'The program may contain an infinite loop; check its termination or continue in a new run_code call.'
  );
}
