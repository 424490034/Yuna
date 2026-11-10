/**
 * longTaskGovernorCore — 长任务进度熔断纯核心。
 *
 * 目标：在自动续跑链上识别“连续多轮没有新增工具结果/正文进展、连续空停、连续 stall”，
 * 命中后先尝试一次配置的备用模型，仍无进展则停止自动续跑并给出可操作原因。
 *
 * 职责边界：
 * - 只维护跨续跑轮的轻量进度状态，不读取设置、不派发轮次、不调用模型；
 * - 模型选择、事件推送与线程隔离由 chatRpc 注入；
 * - 与 continuationCore 的“本轮是否未完成”判定互补，不替代其空停/预算/意外停原因。
 */

import type { TurnCompletionKind } from './continuationCore';

/** 连续无进展轮数上限：达到后停止或切模型。 */
export const LONG_TASK_NO_PROGRESS_LIMIT = 2;

/** 连续空停轮数上限：达到后停止或切模型。 */
export const LONG_TASK_EMPTY_STOP_LIMIT = 3;

/** 连续流 stall 次数上限：与轮末循环护栏保持一致。 */
export const LONG_TASK_STALL_LIMIT = 2;

/** 正文增长达到该字符数才视为有进展，避免只追加标点被判成进展。 */
export const LONG_TASK_TEXT_GROWTH_MIN_CHARS = 16;

/** 单次长任务允许切换模型的次数上限。 */
export const LONG_TASK_FALLBACK_MAX_ATTEMPTS = 1;

/** 自适应续跑硬上限：有真实进展时最多允许的自动续跑轮数。 */
export const LONG_TASK_ADAPTIVE_HARD_LIMIT = 12;

/** 熔断原因。 */
export type LongTaskStopReason = 'empty-stop-limit' | 'no-progress' | 'stall-limit';

/** 单轮完成观测。 */
export interface LongTaskRoundObservation {
  /** 本轮结束形态。 */
  completion: TurnCompletionKind;
  /** 本轮是否发生工具调用（按 toolCalls 数量判定，不按 finishReason）。 */
  hadToolCalls: boolean;
  /** 本轮工具调用数量。 */
  toolCallCount: number;
  /** 本轮工具调用签名（名称 + 参数），用于识别重复调用。 */
  toolCallSignature?: string;
  /** 本轮阻塞型协调等待次数（wait/wait_agent）：等待真实后台工作不算无进展。 */
  blockingWaitCount?: number;
  /** 本轮 assistant 扁平正文。 */
  assistantText: string;
  /** 本轮末步 finishReason。 */
  finishReason?: string;
  /** 本轮流 stall 次数。 */
  stallCount: number;
  /** 本轮是否为 provider pause_turn 非终止停止（不计入空停/无进展）。 */
  isPausedTurn?: boolean;
}

/** 跨续跑轮进度状态。 */
export interface LongTaskProgressState {
  /** 已观测的续跑轮数。 */
  rounds: number;
  /** 连续无进展轮数。 */
  noProgressRounds: number;
  /** 连续空停轮数。 */
  emptyStopRounds: number;
  /** 有真实进展的累计轮数（用于自适应续跑预算）。 */
  progressRounds: number;
  /** 上一轮工具调用签名。 */
  lastToolSignature: string;
  /** 上一轮正文长度。 */
  lastTextLength: number;
  /** 已尝试过的模型 id，用于避免重复切换同一模型。 */
  attemptedModelIds: string[];
}

/** 熔断决策。 */
export type LongTaskDecision =
  | { action: 'continue' }
  | { action: 'fallback'; reason: LongTaskStopReason; modelId: string; message: string }
  | { action: 'stop'; reason: LongTaskStopReason; message: string };

/** 创建空进度状态。 */
export function createLongTaskProgressState(): LongTaskProgressState {
  return {
    rounds: 0,
    noProgressRounds: 0,
    emptyStopRounds: 0,
    progressRounds: 0,
    lastToolSignature: '',
    lastTextLength: 0,
    attemptedModelIds: [],
  };
}

/** 重置进度状态（用户新消息、线程关闭时调用）。 */
export function resetLongTaskProgressState(state: LongTaskProgressState): void {
  state.rounds = 0;
  state.noProgressRounds = 0;
  state.emptyStopRounds = 0;
  state.progressRounds = 0;
  state.lastToolSignature = '';
  state.lastTextLength = 0;
  state.attemptedModelIds.length = 0;
}

/** 自适应续跑预算入参。 */
export interface AdaptiveContinuationBudgetInput {
  /** 用户设置的基础续跑上限。 */
  baseMaxRounds: number;
  /** 已累计的有进展轮数。 */
  progressRounds: number;
  /** 硬上限（缺省 LONG_TASK_ADAPTIVE_HARD_LIMIT）。 */
  hardLimit?: number;
}

/**
 * 计算自适应续跑上限：基础额度 + 每个有真实进展的轮次奖励 1 轮，最高不超过硬上限。
 * 连续无进展仍由 observeLongTaskRound 的熔断负责，不依赖固定轮数提前截断。
 */
export function resolveAdaptiveContinuationMaxRounds(
  input: AdaptiveContinuationBudgetInput,
): number {
  const base = Math.max(1, Math.trunc(input.baseMaxRounds));
  const hard = Math.max(
    base,
    Math.trunc(input.hardLimit ?? LONG_TASK_ADAPTIVE_HARD_LIMIT),
  );
  const earned = Math.max(0, Math.trunc(input.progressRounds));
  return Math.min(hard, base + earned);
}

/** 熔断候选配置。 */
export interface LongTaskGovernorOptions {
  /** 当前模型 id，用于记录已尝试模型。 */
  currentModelId?: string;
  /** 可切换的备用模型 id；未配置时直接停止。 */
  fallbackModelId?: string;
}

/** 生成停止/切模型文案。 */
function buildLongTaskStopMessage(reason: LongTaskStopReason): string {
  if (reason === 'empty-stop-limit') {
    return `长任务连续 ${LONG_TASK_EMPTY_STOP_LIMIT} 轮空停，已停止自动续跑。请切换模型或补充更具体的指令。`;
  }
  if (reason === 'stall-limit') {
    return `长任务连续出现 ${LONG_TASK_STALL_LIMIT} 次流 stall，已停止自动续跑。请检查模型服务或切换模型。`;
  }
  return `长任务连续 ${LONG_TASK_NO_PROGRESS_LIMIT} 轮没有新增工具结果或正文进展，已停止自动续跑，避免重复请求。`;
}

/** 按原因决定切模型还是停止。 */
function decideLimited(
  state: LongTaskProgressState,
  reason: LongTaskStopReason,
  options: LongTaskGovernorOptions,
): LongTaskDecision {
  const modelId = options.fallbackModelId?.trim();
  const canFallback =
    modelId !== undefined &&
    modelId !== '' &&
    state.attemptedModelIds.length < LONG_TASK_FALLBACK_MAX_ATTEMPTS &&
    !state.attemptedModelIds.includes(modelId);
  if (!canFallback) {
    return { action: 'stop', reason, message: buildLongTaskStopMessage(reason) };
  }
  const current = options.currentModelId?.trim();
  if (current && !state.attemptedModelIds.includes(current)) {
    state.attemptedModelIds.push(current);
  }
  state.attemptedModelIds.push(modelId);
  state.noProgressRounds = 0;
  state.emptyStopRounds = 0;
  return {
    action: 'fallback',
    reason,
    modelId,
    message: buildLongTaskStopMessage(reason),
  };
}

/**
 * 观测一轮并更新进度状态。
 *
 * 进展口径：
 * - 工具调用签名变化，或没有签名但确实有工具调用；
 * - 正文相较上一轮增长达到阈值；
 * - 其他情况都记为无进展。
 *
 * @param state 跨续跑轮状态，原地更新。
 * @param observation 单轮完成观测。
 * @param options 当前模型与备用模型。
 * @returns 是否继续、切模型或停止。
 */
export function observeLongTaskRound(
  state: LongTaskProgressState,
  observation: LongTaskRoundObservation,
  options: LongTaskGovernorOptions = {},
): LongTaskDecision {
  state.rounds += 1;
  const textLength = observation.assistantText.trim().length;
  const signature = observation.toolCallSignature?.trim() ?? '';
  const textGrowth = Math.max(0, textLength - state.lastTextLength);
  const hasNewToolSignature = observation.toolCallCount > 0 && signature !== '' && signature !== state.lastToolSignature;
  const hasUnsignedToolProgress = observation.toolCallCount > 0 && signature === '';
  // info 阻塞等待真实后台工作（job/service/subagent）属于有效推进，不受重复签名影响
  const hasBlockingWaitProgress = (observation.blockingWaitCount ?? 0) > 0;
  const hasProgress =
    hasNewToolSignature ||
    hasUnsignedToolProgress ||
    hasBlockingWaitProgress ||
    textGrowth >= LONG_TASK_TEXT_GROWTH_MIN_CHARS;
  const isEmptyStop = observation.completion === 'empty-stop';
  if (observation.isPausedTurn === true) {
    // info pause_turn 是 provider 非终止停止，不是空转；计数由 provider 级上限负责
    state.emptyStopRounds = 0;
    state.noProgressRounds = 0;
  } else if (isEmptyStop) {
    // info 空停单独走空停预算，避免被“无进展”提前截断成更短的上限
    state.emptyStopRounds += 1;
    state.noProgressRounds = 0;
  } else {
    state.emptyStopRounds = 0;
    if (hasProgress) {
      state.noProgressRounds = 0;
      // info 有真实进展的轮次为自适应续跑预算累积奖励轮次
      state.progressRounds += 1;
    } else {
      state.noProgressRounds += 1;
    }
  }
  state.lastTextLength = textLength;
  if (signature !== '') {
    state.lastToolSignature = signature;
  }
  if (observation.stallCount >= LONG_TASK_STALL_LIMIT) {
    return decideLimited(state, 'stall-limit', options);
  }
  if (state.emptyStopRounds >= LONG_TASK_EMPTY_STOP_LIMIT) {
    return decideLimited(state, 'empty-stop-limit', options);
  }
  if (state.noProgressRounds >= LONG_TASK_NO_PROGRESS_LIMIT) {
    return decideLimited(state, 'no-progress', options);
  }
  return { action: 'continue' };
}
