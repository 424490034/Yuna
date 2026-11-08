/** 子代理等待工具默认超时：5 分钟，避免长任务频繁重入模型 */
export const WAIT_AGENT_DEFAULT_TIMEOUT_MS = 300_000;

/** 子代理等待工具最大超时：30 分钟，覆盖长任务等待窗口 */
export const WAIT_AGENT_MAX_TIMEOUT_MS = 1_800_000;

/**
 * 归一化 wait_agent 超时：
 * - 缺省取 5 分钟；
 * - 小数向下取整，最小 1ms；
 * - 超过 30 分钟钳制到最大值。
 */
export function resolveWaitAgentTimeoutMs(raw?: number): number {
  const value =
    typeof raw === 'number' && Number.isFinite(raw)
      ? Math.floor(raw)
      : WAIT_AGENT_DEFAULT_TIMEOUT_MS;
  return Math.max(1, Math.min(WAIT_AGENT_MAX_TIMEOUT_MS, value));
}
