/** 非完成态的子代理等待报告状态 */
export type SubagentWaitReportStatus = 'failed' | 'stopped' | 'waiting_input' | 'running';

/**
 * 生成非完成态子代理的等待报告行。
 * 不携带内部 task id：超时与中间报告只描述状态与下一步动作。
 */
export function formatSubagentWaitStatusLine(
  status: SubagentWaitReportStatus,
  result?: string,
): string {
  if (status === 'failed' || status === 'stopped') {
    return `task ${status}: ${result ?? '(no detail)'}`;
  }
  if (status === 'waiting_input') {
    return 'task waiting_input: 等待用户输入；回答后任务会继续运行';
  }
  return 'task running: 可用 TaskOutput 读取中间产出，或 TaskStop 停止';
}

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
