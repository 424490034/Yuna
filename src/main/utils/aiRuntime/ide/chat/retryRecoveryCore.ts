/**
 * retryRecoveryCore — 非压缩重试的恢复标记与流停续跑预算纯核心。
 * 涵盖两类机制：
 * 1. retryRecovery 标记：重试链最终成功后，为链中留存的错误条目逐一落标记
 *    （recovered=已被成功消息取代；superseded=错误已失去意义），
 *    重建 LLM 上下文时按标记过滤，展示转写仍保留错误行。
 * 2. 流停续跑预算：文本在流中途渲染后无法重放，保留半截并按开发者提醒续跑，每 prompt 上限 3 次；
 *    仅思考产出的流停可安全丢弃重试，上限 1 次。
 */

/** 恢复状态：recovered=已被成功消息取代；superseded=错误已失去意义 */
export type RetryRecoveryStatus = 'recovered' | 'superseded';

/** 恢复方式：plain=直接重试；wait=等待退避；credential=切换凭据；model=切换模型 */
export type RetryRecoveryKind = 'plain' | 'wait' | 'credential' | 'model';

/** 错误条目上的恢复标记 */
export interface RetryRecoveryMarker {
  /** 恢复状态 */
  status: RetryRecoveryStatus;
  /** 恢复方式 */
  kind: RetryRecoveryKind;
  /** 触发该错误的第几次重试 */
  attempt: number;
  /** 人类可读说明 */
  note: string;
  /** 取代该错误条目的成功消息标识（recovered 时设置） */
  supersededBy?: string;
}

/** 可承载恢复标记的错误条目（宽松形状：仅要求 id 字段） */
export interface RetryErrorEntry {
  /** 条目唯一标识 */
  id: string;
  /** 恢复标记（存在即视为重试链已恢复） */
  retryRecovery?: RetryRecoveryMarker;
}

/**
 * 为指定错误条目附加恢复标记（纯函数，返回新数组；未命中的条目原样引用）。
 * @param entries 历史条目
 * @param errorEntryIds 重试链留存的错误条目 id
 * @param marker 统一恢复标记（supersededBy 可逐条覆盖由调用方在 marker 内给定）
 */
export function markRetryRecovered<T extends RetryErrorEntry>(
  entries: readonly T[],
  errorEntryIds: readonly string[],
  marker: RetryRecoveryMarker,
): T[] {
  if (errorEntryIds.length === 0) {
    return entries.slice();
  }
  const targets = new Set(errorEntryIds);
  return entries.map((entry) => (targets.has(entry.id) ? { ...entry, retryRecovery: marker } : entry));
}

/**
 * 过滤已恢复的错误条目（重建 LLM 上下文时调用）：
 * 带 retryRecovery 标记的错误条目不进入模型上下文，但展示转写仍保留。
 */
export function filterRetryRecoveredEntries<T extends RetryErrorEntry>(entries: readonly T[]): T[] {
  return entries.filter((entry) => entry.retryRecovery === undefined);
}

/** 文本流停每 prompt 续跑上限 */
export const TEXT_STREAM_STALL_MAX = 3;

/** 思考-only 流停每 prompt 续跑上限 */
export const THINKING_STREAM_STALL_MAX = 1;

/** 流停类型：text=已渲染文本的流停；thinking=仅思考产出的流停 */
export type StreamStallKind = 'text' | 'thinking';

/** 流停续跑预算（按 prompt 代际维护，可原地更新） */
export interface StreamStallBudget {
  /** 已使用的文本流停续跑次数 */
  text: number;
  /** 已使用的思考流停续跑次数 */
  thinking: number;
}

/** 创建流停续跑预算 */
export function createStreamStallBudget(): StreamStallBudget {
  return { text: 0, thinking: 0 };
}

/** 该类型的流停是否仍允许续跑 */
export function canContinueStreamStall(budget: StreamStallBudget, kind: StreamStallKind): boolean {
  const cap = kind === 'text' ? TEXT_STREAM_STALL_MAX : THINKING_STREAM_STALL_MAX;
  return (kind === 'text' ? budget.text : budget.thinking) < cap;
}

/** 记录一次流停续跑（原地更新并返回） */
export function recordStreamStallContinue(budget: StreamStallBudget, kind: StreamStallKind): StreamStallBudget {
  if (kind === 'text') {
    budget.text += 1;
  } else {
    budget.thinking += 1;
  }
  return budget;
}

/** 新 prompt 到来时清预算（原地更新并返回） */
export function resetStreamStallBudget(budget: StreamStallBudget): StreamStallBudget {
  budget.text = 0;
  budget.thinking = 0;
  return budget;
}

/**
 * 依据本轮可重放的产出形态判定流停类型：
 * 已提交非空白文本或工具调用 → text（需保留半截续跑）；仅思考/空白 → thinking（可安全丢弃重试）。
 * @param hasCommittedText 是否已提交非空白可见文本
 * @param hasToolCalls 是否已发起工具调用
 */
export function classifyStreamStallKind(hasCommittedText: boolean, hasToolCalls: boolean): StreamStallKind {
  return hasCommittedText || hasToolCalls ? 'text' : 'thinking';
}

/** 失败尾裁剪可识别的历史条目最小形状（宽松：仅要求 role，其余可选） */
export interface RetryTurnEntry {
  /** 条目角色（assistant / tool / toolResult / user / custom 等） */
  role: string;
  /** assistant 结束原因（error/aborted/stop 等） */
  stopReason?: string;
  /** assistant/tool 结果状态（failed/completed/error 等） */
  status?: string;
  /** 正文（用于断链保护与异步结果透传） */
  content?: string;
  /** assistant 一轮发起的工具调用（用于失败尾配对删除） */
  toolCalls?: readonly { toolCallId: string; toolName?: string }[];
  /** tool 结果对应的调用 id */
  toolCallId?: string;
}

/** 失败尾裁剪结果 */
export interface PruneTerminalFailureResult<T> {
  /** 裁剪后的条目 */
  entries: T[];
  /** 是否发生裁剪 */
  pruned: boolean;
  /** 被删除失败尾携带的工具调用 id */
  removedToolCallIds: readonly string[];
}

/** 终态失败结束原因集合 */
const TERMINAL_FAILURE_REASONS: ReadonlySet<string> = new Set([
  'error',
  'aborted',
  'abort',
  'refused',
  'timeout',
]);

/** 是否工具结果条目（兼容多种历史条目命名） */
function isToolResultEntry(entry: RetryTurnEntry): boolean {
  return entry.role === 'tool' || entry.role === 'toolResult' || entry.role === 'tool_result';
}

/** assistant 条目是否为终态失败（失败尾裁剪判定） */
function isTerminalFailureAssistant(entry: RetryTurnEntry): boolean {
  if (entry.role !== 'assistant') {
    return false;
  }
  if (entry.status === 'failed') {
    return true;
  }
  return entry.stopReason !== undefined && TERMINAL_FAILURE_REASONS.has(entry.stopReason);
}

/**
 * 裁剪失败 assistant 尾及其后的合成 tool result（保持 tool_use/tool_result 配对不变量）。
 * 仅当尾部由「失败 assistant + 对应工具结果」构成时裁剪；健康完成轮或尾部有其它条目时原样返回。
 *
 * @param entries 历史条目
 */
export function pruneTerminalFailure<T extends RetryTurnEntry>(
  entries: readonly T[],
): PruneTerminalFailureResult<T> {
  let lastNonTool = entries.length - 1;
  while (lastNonTool >= 0 && isToolResultEntry(entries[lastNonTool]!)) {
    lastNonTool -= 1;
  }
  if (lastNonTool < 0) {
    return { entries: entries.slice(), pruned: false, removedToolCallIds: [] };
  }
  const assistant = entries[lastNonTool]!;
  if (!isTerminalFailureAssistant(assistant)) {
    return { entries: entries.slice(), pruned: false, removedToolCallIds: [] };
  }
  const toolCallIds = (assistant.toolCalls ?? []).map((call) => call.toolCallId);
  const callIdSet = new Set(toolCallIds);
  // info 尾部若存在不属于该失败 assistant 的结果（异常历史），保守放弃裁剪
  if (callIdSet.size > 0) {
    for (let i = lastNonTool + 1; i < entries.length; i += 1) {
      const entry = entries[i]!;
      if (!isToolResultEntry(entry)) {
        return { entries: entries.slice(), pruned: false, removedToolCallIds: [] };
      }
      if (entry.toolCallId && !callIdSet.has(entry.toolCallId)) {
        return { entries: entries.slice(), pruned: false, removedToolCallIds: [] };
      }
    }
  }
  return {
    entries: entries.slice(0, lastNonTool),
    pruned: true,
    removedToolCallIds: toolCallIds,
  };
}

/** 重试计划输入 */
export interface RetryPlanInput {
  /** 是否允许重放最后一批工具调用（已开始批次必须 false） */
  replayTools: boolean;
}

/** 重试计划（provider 上下文与重放调用集合分离） */
export interface RetryPlan<T> {
  /** 原始/裁剪后的条目 */
  entries: T[];
  /** 是否发生失败尾裁剪 */
  pruned: boolean;
  /** 是否允许重放工具 */
  replayToolsAllowed: boolean;
  /** 允许重放的工具调用 id */
  replayToolCallIds: readonly string[];
  /** 发往 provider 的上下文条目 */
  requestContext: T[];
}

/**
 * 构造重试计划：replayTools=true 返回最后失败轮的工具调用 id；
 * replayTools=false 裁剪失败尾并清空重放集合（已开始批次禁止机械重放）。
 *
 * @param entries 历史条目
 * @param input 重放选项
 */
export function buildRetryPlan<T extends RetryTurnEntry>(
  entries: readonly T[],
  input: RetryPlanInput,
): RetryPlan<T> {
  if (input.replayTools) {
    let lastNonTool = entries.length - 1;
    while (lastNonTool >= 0 && isToolResultEntry(entries[lastNonTool]!)) {
      lastNonTool -= 1;
    }
    const assistant = lastNonTool >= 0 ? entries[lastNonTool]! : undefined;
    const replayToolCallIds =
      assistant && isTerminalFailureAssistant(assistant)
        ? (assistant.toolCalls ?? []).map((call) => call.toolCallId)
        : [];
    return {
      entries: entries.slice(),
      pruned: false,
      replayToolsAllowed: true,
      replayToolCallIds,
      requestContext: entries.slice(),
    };
  }
  const pruned = pruneTerminalFailure(entries);
  return {
    entries: pruned.entries,
    pruned: pruned.pruned,
    replayToolsAllowed: false,
    replayToolCallIds: [],
    requestContext: pruned.entries,
  };
}
