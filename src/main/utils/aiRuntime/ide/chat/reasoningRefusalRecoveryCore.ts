/**
 * reasoningRefusalRecoveryCore — 推理抽取拒答（`reasoning_extraction`）的有界恢复纯核心。
 *
 * 三段式恢复（依据拒答语义逐级收敛，绝不无限重试）：
 * 1. resample：首次拒答，同模型重采样一次——判定的是某次采样而非请求本身；
 * 2. lower-effort：再拒且配置回退链无法接管时，仅对下一次首请求把思考档降到该模型下限
 *    （不改进程/会话配置，尾上下文未变才生效）；
 * 3. terminal：仍拒则终态，附「本地交接新会话继续」提示，不再重试。
 *
 * 同时提供模型可见转写剔除 reasoning 的纯函数，确保归档/诊断视图不回传其他模型思考。
 */

/** 恢复阶段 */
export type ReasoningRefusalStage = 'resample' | 'lower-effort' | 'terminal';

/** 恢复状态（按重试 saga 维护，跨尝试传递） */
export interface ReasoningRefusalRecoveryState {
  /** 本次 saga 已对哪个模型做过同模型重采样 */
  retriedModel?: string;
  /** 本次 saga 是否已做过一次降 effort 首请求 */
  loweredEffort: boolean;
}

/** 恢复判定输入 */
export interface ReasoningRefusalRecoveryInput {
  /** provider 给出的拒答分类（须为 reasoning_extraction） */
  category?: string;
  /** 当前模型键（provider/id） */
  modelKey: string;
  /** 当前重试尝试序号（1 起） */
  attempt: number;
  /** 配置的回退链是否能接管当前模型 */
  hasFallback: boolean;
  /** 当前是否启用思考（disableReasoning 为假） */
  reasoningEnabled: boolean;
  /** 当前思考档 */
  currentEffort?: string;
  /** 该模型支持的最低思考档 */
  floorEffort?: string;
  /** 首请求目标模型与上下文尾是否仍未变（降 effort 生效前提） */
  tailUnchanged: boolean;
}

/** 恢复计划 */
export interface ReasoningRefusalRecoveryPlan {
  /** 本步动作 */
  stage: ReasoningRefusalStage;
  /** 分类原因（观测用） */
  reason: string;
  /** 仅首请求生效的一次性 effort 覆写（lower-effort 时给出） */
  firstRequestEffort?: { model: string; effort: string };
  /** 更新后的状态 */
  state: ReasoningRefusalRecoveryState;
}

/** 判断拒答分类是否为推理抽取拒答。 */
export function isReasoningExtractionRefusal(category?: string): boolean {
  return (category ?? '').trim() === 'reasoning_extraction';
}

/**
 * 首请求一次性降 effort 是否应生效：仍指向同一模型、上下文尾未变、且未禁用思考。
 * @param input 判定输入
 */
export function shouldApplyFirstRequestEffort(input: {
  modelKey: string;
  targetModelKey: string;
  reasoningEnabled: boolean;
  tailUnchanged: boolean;
}): boolean {
  return (
    input.reasoningEnabled &&
    input.tailUnchanged &&
    input.modelKey === input.targetModelKey
  );
}

/** 当前是否具备降 effort 条件（档位已知且非下限、启用思考）。 */
function canLowerEffort(input: ReasoningRefusalRecoveryInput): boolean {
  return (
    input.reasoningEnabled &&
    input.currentEffort !== undefined &&
    input.floorEffort !== undefined &&
    input.currentEffort !== input.floorEffort &&
    input.tailUnchanged
  );
}

/**
 * 规划下一步恢复动作（纯函数：返回新状态，不修改入参）。
 *
 * @param state 当前恢复状态
 * @param input 本次拒答上下文
 * @returns 恢复计划（含更新后的状态）
 */
export function planReasoningRefusalRecovery(
  state: ReasoningRefusalRecoveryState,
  input: ReasoningRefusalRecoveryInput,
): ReasoningRefusalRecoveryPlan {
  // info 非推理抽取拒答不进入本恢复链
  if (!isReasoningExtractionRefusal(input.category)) {
    return { stage: 'terminal', reason: 'not-reasoning-extraction', state: { ...state } };
  }
  // info 首次拒答：同模型重采样一次
  if (state.retriedModel !== input.modelKey) {
    return {
      stage: 'resample',
      reason: 'first-refusal',
      state: { ...state, retriedModel: input.modelKey },
    };
  }
  // info 再拒且回退链无法接管：仅降一次 effort（尾上下文未变才生效）
  if (
    !input.hasFallback &&
    !state.loweredEffort &&
    canLowerEffort(input) &&
    input.currentEffort !== undefined &&
    input.floorEffort !== undefined
  ) {
    return {
      stage: 'lower-effort',
      reason: 'repeat-refusal-no-fallback',
      firstRequestEffort: { model: input.modelKey, effort: input.floorEffort },
      state: { ...state, loweredEffort: true },
    };
  }
  // info 其余收敛为终态，附本地交接提示（不再重试）
  return {
    stage: 'terminal',
    reason: input.hasFallback ? 'fallback-available' : 'recovery-exhausted',
    state: { ...state },
  };
}

/**
 * 构造推理抽取拒答的终态文案：在原因后追加「本地交接新会话继续」提示，无需再次调用模型。
 * @param cause 原始错误原因
 */
export function buildReasoningRefusalTerminalMessage(cause: string): string {
  const trimmedCause = cause.trim();
  const hint =
    '可在新会话中继续当前任务与已记录的工具活动（本地交接，无需再次调用模型）。';
  return trimmedCause ? `${trimmedCause}\n\n${hint}` : hint;
}

/** 模型可见转写中需剔除的思考/推理块类型 */
const REASONING_PART_TYPES: ReadonlySet<string> = new Set([
  'thinking',
  'redactedThinking',
  'redacted_thinking',
  'reasoning',
]);

/**
 * 剔除消息内容中的思考/推理块（模型可见归档/诊断视图用，防止其他模型思考外泄）。
 * @param parts 内容块数组
 * @returns 仅保留非 reasoning 块的新数组
 */
export function stripReasoningParts<T extends { type?: string }>(
  parts: readonly T[],
): T[] {
  return parts.filter((part) => !REASONING_PART_TYPES.has(part.type ?? ''));
}
