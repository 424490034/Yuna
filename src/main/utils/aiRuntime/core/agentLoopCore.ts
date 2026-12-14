/**
 * agentLoopCore — 轮次工具循环内核纯核心
 *
 * 口径（轮次循环四要素）：
 * - 无步数上限续跑：末轮带工具调用且未被截断即继续下一轮，无步数计数上限；
 *   唯一硬门为 deadline 门与外部中止门（中止由传输层 abortSignal 承担）；
 * - 防御边界：连续重采样/泄漏纠正/软工具升级三项次数上限由 providerStopRecoveryCore
 *   承载（本核心只提供 deadline 判定，见该文件三件套）；
 * - 截断残留标记：非可续跑停止（length 截断等）或 deadline 已过时，末轮遗留的
 *   工具调用一律合成占位结果（length/aborted/skipped），永不重放执行；
 *   仅 length 截断且未被 deadline 拦截时以占位结果重采样继续；
 * - 轮末续跑意图外发：轮末 hook 携带 willContinue 供消费方感知续跑意图。
 *
 * 零运行时依赖（不感知 SDK 类型），供 ideChatService 与单测共享。
 */

/** 可续跑停止原因集合：工具调用收尾与正常收尾均可续跑（截断除外） */
export const RUNNABLE_TURN_STOP_REASONS = ['tool-calls', 'stop'] as const;

/** 可续跑停止原因类型 */
export type RunnableTurnStopReason = (typeof RUNNABLE_TURN_STOP_REASONS)[number];

/** 残留工具调用占位标记类型 */
export type ResidualToolCallSkipReason = 'length' | 'aborted' | 'skipped';

/** 残留工具调用输入（末轮遗留的未回结果调用） */
export interface ResidualToolCall {
  /** 调用 id */
  toolCallId: string;
  /** 工具名 */
  toolName: string;
}

/** 残留工具调用占位结果 */
export interface ResidualToolCallPlaceholder {
  /** 调用 id */
  toolCallId: string;
  /** 工具名 */
  toolName: string;
  /** 占位标记（length 截断 / aborted 中止 / skipped 放弃） */
  skipReason: ResidualToolCallSkipReason;
  /** 占位结果文本（模型可见，说明调用未执行） */
  resultText: string;
}

/**
 * 判定 deadline 时机门是否已超
 *
 * @param params deadlineAt 目标时刻（undefined 表示未设置机门）；now 当前时刻（缺省取系统时间）
 * @returns 是否已超
 */
export function isAgentLoopDeadlineExceeded(params: { deadlineAt?: number; now?: number }): boolean {
  if (params.deadlineAt === undefined) {
    return false;
  }
  const now = params.now ?? Date.now();
  return now >= params.deadlineAt;
}

/**
 * 判定停止原因是否可续跑
 *
 * @param finishReason 末轮停止原因
 * @returns 是否可续跑
 */
export function isRunnableTurnStop(finishReason?: string): boolean {
  if (finishReason === undefined) {
    return false;
  }
  return (RUNNABLE_TURN_STOP_REASONS as readonly string[]).includes(finishReason);
}

/**
 * 分类残留工具调用的占位标记：deadline 已过优先 aborted；length 截断标记 length；其余 skipped
 *
 * @param params deadlinePassed 机门是否已过；finishReason 末轮停止原因
 * @returns 占位标记
 */
export function classifyResidualToolCallSkip(params: {
  deadlinePassed: boolean;
  finishReason?: string;
}): ResidualToolCallSkipReason {
  if (params.deadlinePassed) {
    return 'aborted';
  }
  if (params.finishReason === 'length') {
    return 'length';
  }
  return 'skipped';
}

/**
 * 构建残留工具调用占位结果列表（每个残留调用一条，永不携带执行输出）
 *
 * @param params calls 残留调用列表；skipReason 基础占位标记；deadlinePassed 机门已过时升级为 aborted
 * @returns 占位结果列表
 */
export function buildResidualToolCallPlaceholders(params: {
  calls: readonly ResidualToolCall[];
  skipReason: ResidualToolCallSkipReason;
  deadlinePassed?: boolean;
}): ResidualToolCallPlaceholder[] {
  const skipReason: ResidualToolCallSkipReason = params.deadlinePassed ? 'aborted' : params.skipReason;
  const resultText =
    skipReason === 'aborted'
      ? '[tool call not executed: deadline exceeded before dispatch]'
      : skipReason === 'length'
        ? '[tool call not executed: output truncated before completion; re-issue the call if still needed]'
        : '[tool call not executed: skipped]';
  return params.calls.map((call) => ({
    toolCallId: call.toolCallId,
    toolName: call.toolName,
    skipReason,
    resultText,
  }));
}

/** 轮次续跑判定结果 */
export interface AgentLoopContinuationDecision {
  /** 是否继续下一轮（true = 带工具结果重采样） */
  hasMoreToolCalls: boolean;
  /** 残留调用占位标记（仅非可续跑停止或机门拦截时给出） */
  residualSkipReason?: ResidualToolCallSkipReason;
}

/**
 * 轮次续跑判定（无步数上限口径）：
 * - 可续跑停止（tool-calls/stop）且有工具调用 → 继续；机门已过即收尾（残留打 aborted）；
 * - length 截断：末轮工具调用参数可能不完整，调用不执行（残留打 length 占位），
 *   仅在未被机门拦截时以占位结果重采样继续；
 * - 其余非可续跑停止且无工具调用 → 收尾。
 *
 * @param params lastStepFinishReason 末轮停止原因；lastStepToolCallCount 末轮工具调用数；deadlinePassed 机门是否已过
 * @returns 续跑判定
 */
export function resolveAgentLoopContinuation(params: {
  lastStepFinishReason?: string;
  lastStepToolCallCount: number;
  deadlinePassed: boolean;
}): AgentLoopContinuationDecision {
  const finishReason = params.lastStepFinishReason;
  const hasToolCalls = params.lastStepToolCallCount > 0;

  // 机门已过：一律收尾，残留调用打 aborted 占位
  if (params.deadlinePassed) {
    return hasToolCalls ? { hasMoreToolCalls: false, residualSkipReason: 'aborted' } : { hasMoreToolCalls: false };
  }

  // 可续跑停止且有工具调用：无步数上限继续
  if (isRunnableTurnStop(finishReason) && hasToolCalls) {
    return { hasMoreToolCalls: true };
  }

  // length 截断：残留调用打 length 占位并以占位结果重采样继续
  if (finishReason === 'length' && hasToolCalls) {
    return { hasMoreToolCalls: true, residualSkipReason: 'length' };
  }

  return { hasMoreToolCalls: false };
}

/**
 * 轮末续跑意图外发判定：续跑意图存在且未超机门时外发 true
 *
 * @param params hasMoreToolCalls 是否存在续跑意图；deadlineExceeded 机门是否已超
 * @returns 外发的 willContinue 值
 */
export function resolveTurnEndWillContinue(params: { hasMoreToolCalls: boolean; deadlineExceeded: boolean }): boolean {
  return params.hasMoreToolCalls && !params.deadlineExceeded;
}

/** 多步循环步位最小形状（与 SDK StepResult 解耦） */
export interface AgentLoopStopStepLike {
  /** 步内工具调用集合（形状不限，仅占位） */
  readonly toolCalls?: readonly unknown[];
}

/**
 * 创建多步循环停止条件（SDK stopWhen 形状适配）：
 * - deadline 门：机门已过即停（undefined = 不设机门）；
 * - 兜底步数门：显式有限预算达到步数即停（undefined/Infinity = 无步数上限，工具调用自然收尾）。
 *
 * @param params deadlineAt 机门时刻（可选）；fallbackMaxSteps 兜底步数预算（可选，有限数才生效）；now 时钟（可注入）
 * @returns 停止条件谓词（true = 停止循环）
 */
export function createAgentLoopStopCondition(params: {
  deadlineAt?: number;
  fallbackMaxSteps?: number;
  now?: () => number;
  /** 外部实时停止谓词（true=停止；用于预算类熔断，每步完成后求值） */
  extraStop?: () => boolean;
}): (input: { steps: readonly AgentLoopStopStepLike[] }) => boolean {
  const now = params.now ?? (() => Date.now());
  return (input: { steps: readonly AgentLoopStopStepLike[] }): boolean => {
    if (isAgentLoopDeadlineExceeded({ ...(params.deadlineAt !== undefined ? { deadlineAt: params.deadlineAt } : {}), now: now() })) {
      return true;
    }
    // info 外部熔断谓词优先于步数门：预算类停止不应受步数上限是否配置影响
    if (params.extraStop?.() === true) {
      return true;
    }
    const fallbackMaxSteps = params.fallbackMaxSteps;
    if (fallbackMaxSteps !== undefined && Number.isFinite(fallbackMaxSteps)) {
      return input.steps.length >= fallbackMaxSteps;
    }
    return false;
  };
}
