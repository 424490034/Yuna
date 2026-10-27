/**
 * subAgentWakeSalvageCore — 子代理 wake salvage 门控纯核心
 * 失败重试的 salvage 仅在「已见过 assistant 消息产出」时启用：
 * 首响应即失败的请求没有可打捞的产出，salvage 重试属无意义动作。
 */

/** salvage 门控入参 */
export interface SubagentWakeSalvageGate {
  /** 是否中止类失败（用户中断/超时中止不走 salvage，由中断语义路径负责） */
  abortLike: boolean;
  /** 本次运行是否已见过 assistant 消息产出（文本/思考/工具调用任一） */
  sawAssistantMessage: boolean;
  /** 已用重试次数 */
  retriesUsed: number;
  /** 重试上限 */
  maxRetries: number;
}

/**
 * 判定失败后是否启用 salvage 重试（沿用已见产出续跑）
 * @param gate 门控入参
 */
export function shouldSalvageRetrySubagent(gate: SubagentWakeSalvageGate): boolean {
  return (
    !gate.abortLike &&
    gate.sawAssistantMessage &&
    gate.retriesUsed < gate.maxRetries
  );
}
