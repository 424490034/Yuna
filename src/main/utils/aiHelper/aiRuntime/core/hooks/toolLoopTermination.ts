// info 工具循环终止条件追踪
// info 区分停止原因：steer-yield（让步）/ tool-call-limit（命中上限）/ terminal-failure（终端失败）
// info AI SDK 使用 Promise.all 评估所有 stop 条件，故需通过 WeakMap 关联条件与触发原因
// info 同一步上同时触发 steer-yield 与 tool-call-limit 时，steer-yield 优先（干净的边界胜出）

import { stepCountIs, type StepResult, type StopCondition, type ToolSet } from 'ai';

import {
  getTrustedLocalToolTerminalFailure,
  type TerminalToolFailure,
} from './localToolTerminalOutcome';

// info 重新导出 TerminalToolFailure 类型
export type { TerminalToolFailure } from './localToolTerminalOutcome';

// info stopWhen 输入类型（单个条件或条件数组）
type ToolLoopStopWhen =
  | StopCondition<ToolSet>
  | Array<StopCondition<ToolSet>>
  | undefined;

// info 工具循环终止输入
type ToolLoopTerminationInput = {
  // info 已执行的步列表
  steps: Array<StepResult<ToolSet>>;
  // info 注册的停止条件
  stopWhen: ToolLoopStopWhen;
};

// info 追踪的停止原因
type TrackedStopReason = 'steer-yield' | 'tool-call-limit';

// info 追踪的停止状态（关联到具体条件与触发步）
type TrackedStopState = {
  // info 停止原因
  reason: TrackedStopReason;
  // info 条件返回 true 的具体 SDK 步（undefined 表示未触发）
  step: StepResult<ToolSet> | undefined;
};

// info WeakMap 关联追踪条件与状态（条件 → 状态）
const trackedStopConditions = new WeakMap<
  StopCondition<ToolSet>,
  TrackedStopState
>();

// info 工具调用上限提示文案
const TOOL_CALL_LIMIT_MESSAGE =
  'The assistant reached the tool-call limit before producing a final answer. Try again or reduce the task scope.';

// info 包装一个停止条件，附加原因与触发步追踪
function trackStopCondition(
  reason: TrackedStopReason,
  condition: StopCondition<ToolSet>,
): StopCondition<ToolSet> {
  const state: TrackedStopState = { reason, step: undefined };
  const tracked: StopCondition<ToolSet> = async ({ steps }) => {
    const shouldStop = await condition({ steps });
    state.step = shouldStop ? steps.at(-1) : undefined;

    return shouldStop;
  };
  trackedStopConditions.set(tracked, state);

  return tracked;
}

// info 创建工具调用上限停止条件
// info 上限由本条件直接报告，不依赖后续结果形状推断
export function createToolCallLimitStopCondition(
  toolCallLimit: number,
): StopCondition<ToolSet> {
  return trackStopCondition('tool-call-limit', stepCountIs(toolCallLimit));
}

// info 跟踪 steer yield 停止条件
// info 记录干净的 steer 让步，便于在同一步同时触发上限时优先胜出
export function trackSteerYieldStopCondition(
  condition: StopCondition<ToolSet>,
): StopCondition<ToolSet> {
  return trackStopCondition('steer-yield', condition);
}

// info 判定指定停止原因是否在最后一步触发
function wasStopReasonTriggered(
  stopWhen: ToolLoopStopWhen,
  reason: TrackedStopReason,
  steps: Array<StepResult<ToolSet>>,
): boolean {
  const finalStep = steps.at(-1);
  if (!finalStep || !stopWhen) return false;

  const conditions = Array.isArray(stopWhen) ? stopWhen : [stopWhen];
  return conditions.some((condition) => {
    const state = trackedStopConditions.get(condition);

    return state?.reason === reason && state.step === finalStep;
  });
}

// info 从最后一步提取首个可信本地工具终端失败
export function getLastTerminalToolFailure(
  steps: Array<StepResult<ToolSet>>,
): TerminalToolFailure | undefined {
  const lastStep = steps.at(-1);
  if (!lastStep) return undefined;

  // info StepResult 的 toolResults 字段可能不存在于所有变体，做防御性读取
  const toolResults = (lastStep as unknown as Record<string, unknown>)
    .toolResults;
  if (!Array.isArray(toolResults)) return undefined;

  for (const result of toolResults as Array<{
    providerExecuted?: boolean;
    output?: unknown;
  }>) {
    // info 跳过 provider 执行的工具结果
    if (result.providerExecuted) continue;
    const failure = getTrustedLocalToolTerminalFailure(result.output);
    if (failure) return failure;
  }

  return undefined;
}

// info 终端工具失败停止条件
// info 一旦可信本地工具报告终端失败，立即在步边界结束循环
export const stopOnTerminalToolFailure: StopCondition<ToolSet> = ({ steps }) =>
  getLastTerminalToolFailure(steps) !== undefined;

// info 工具循环终端错误（应用层错误）
export class ToolLoopTerminalError extends Error {
  // info i18n 键（可选）
  public readonly i18nKey?: string;

  // info 构造函数
  constructor(message: string, i18nKey?: string) {
    super(message);
    this.name = 'ToolLoopTerminalError';
    this.i18nKey = i18nKey;
  }
}

// info 解析工具循环终端错误
// info 优先级：terminal-failure > steer-yield > tool-call-limit
// info 同一步触发 steer-yield 与 tool-call-limit 时，steer-yield 优先（返回 undefined 表示干净让步）
export function resolveToolLoopTerminalError({
  steps,
  stopWhen,
}: ToolLoopTerminationInput): ToolLoopTerminalError | undefined {
  // info 1. 可信本地工具终端失败最优先
  const terminalFailure = getLastTerminalToolFailure(steps);
  if (terminalFailure) {
    return new ToolLoopTerminalError(
      terminalFailure.userMessage ?? terminalFailure.error,
      terminalFailure.i18nKey,
    );
  }

  // info 2. AI SDK 使用 Promise.all 评估所有停止条件
  // info 同一步上 queued steer 是干净的边界，胜过 hard cap
  if (wasStopReasonTriggered(stopWhen, 'steer-yield', steps)) return undefined;

  // info 3. tool-call-limit 转为显式错误
  if (wasStopReasonTriggered(stopWhen, 'tool-call-limit', steps)) {
    return new ToolLoopTerminalError(
      TOOL_CALL_LIMIT_MESSAGE,
      'tool_call_limit_reached',
    );
  }

  return undefined;
}

// info 创建工具循环终止追踪器
// info 集成 stopWhen 包装与终端错误解析，供 HooksRunner / Agent 调用
export function createToolLoopTerminationTracker(): {
  // info 包装工具调用上限条件（带追踪）
  trackToolCallLimit: (limit: number) => StopCondition<ToolSet>;
  // info 包装 steer yield 条件（带追踪）
  trackSteerYield: (condition: StopCondition<ToolSet>) => StopCondition<ToolSet>;
  // info 解析终止错误
  resolveTerminalError: (
    steps: Array<StepResult<ToolSet>>,
    stopWhen: ToolLoopStopWhen,
  ) => ToolLoopTerminalError | undefined;
  // info 获取最后终端失败
  getLastFailure: (
    steps: Array<StepResult<ToolSet>>,
  ) => TerminalToolFailure | undefined;
} {
  return {
    trackToolCallLimit: (limit: number) =>
      createToolCallLimitStopCondition(limit),
    trackSteerYield: (condition: StopCondition<ToolSet>) =>
      trackSteerYieldStopCondition(condition),
    resolveTerminalError: (steps, stopWhen) =>
      resolveToolLoopTerminalError({ steps, stopWhen }),
    getLastFailure: (steps) => getLastTerminalToolFailure(steps),
  };
}
