/**
 * recoveredStreamDedupCore — 流断轮询恢复的去重纯函数
 *
 * 流中途断开后按响应 id 轮询拿到的最终全文，可能包含断流前已流出的增量：
 * 本模块按已产出进度过滤恢复事件，已 emit 的文本/思考增量不重复下发，
 * finish（含 usage）只产一次，已下发的工具调用不重复。
 */

import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';

/** 已产出进度（断流前实际 yield 给下游的内容） */
export interface RecoveredStreamProgress {
  /** 已发出的文本全文 */
  text: string;
  /** 文本块 id（恢复事件沿用，避免出现无 start 的 end） */
  textId?: string;
  /** 文本块是否已结束 */
  textEnded: boolean;
  /** 已发出的思考全文 */
  reasoning: string;
  /** 思考块 id */
  reasoningId?: string;
  /** 思考块是否已结束 */
  reasoningEnded: boolean;
  /** 已发出的工具调用 id 集合 */
  toolCallIds: Set<string>;
  /** finish 是否已发出（usage 只记一次） */
  finishEmitted: boolean;
}

/** 创建空进度 */
export function createRecoveredStreamProgress(): RecoveredStreamProgress {
  return {
    text: '',
    textEnded: false,
    reasoning: '',
    reasoningEnded: false,
    toolCallIds: new Set<string>(),
    finishEmitted: false,
  };
}

/** 记录一条已下发的流事件 */
export function recordEmittedStreamPart(
  progress: RecoveredStreamProgress,
  part: LanguageModelV3StreamPart,
): void {
  switch (part.type) {
    case 'text-start':
      progress.textId = part.id;
      return;

    case 'text-delta':
      progress.text += part.delta;
      progress.textId ??= part.id;
      return;

    case 'text-end':
      progress.textId ??= part.id;
      progress.textEnded = true;
      return;

    case 'reasoning-start':
      progress.reasoningId = part.id;
      return;

    case 'reasoning-delta':
      progress.reasoning += part.delta;
      progress.reasoningId ??= part.id;
      return;

    case 'reasoning-end':
      progress.reasoningId ??= part.id;
      progress.reasoningEnded = true;
      return;

    case 'tool-input-start':
    case 'tool-input-end':
      progress.toolCallIds.add(part.id);
      return;

    case 'tool-call':
      progress.toolCallIds.add(part.toolCallId);
      return;

    case 'finish':
      progress.finishEmitted = true;
      return;

    default:
      return;
  }
}

/** 计算恢复增量相对已发全文的新增后缀（无新增返回空串） */
function resolveRecoveredDelta(emitted: string, delta: string): string {
  if (!emitted) {
    return delta;
  }
  if (!delta) {
    return '';
  }
  // info 常用形态：恢复全文以已发前缀开头 → 只补发后缀
  if (delta.startsWith(emitted)) {
    return delta.slice(emitted.length);
  }
  // info 恢复内容已被完整发出 → 不重复
  if (emitted.includes(delta)) {
    return '';
  }
  // info 无法判定前缀关系时保守下发，避免丢内容
  return delta;
}

/**
 * 过滤恢复事件：去掉已下发的文本/思考增量、重复工具调用与二次 finish。
 */
export function dedupeRecoveredStreamParts(
  progress: RecoveredStreamProgress,
  parts: readonly LanguageModelV3StreamPart[],
): LanguageModelV3StreamPart[] {
  let text = progress.text;
  let textId = progress.textId;
  let textEnded = progress.textEnded;
  let reasoning = progress.reasoning;
  let reasoningId = progress.reasoningId;
  let reasoningEnded = progress.reasoningEnded;
  let finishEmitted = progress.finishEmitted;
  const toolCallIds = new Set(progress.toolCallIds);
  const result: LanguageModelV3StreamPart[] = [];

  for (const part of parts) {
    switch (part.type) {
      case 'stream-start':
        continue;

      case 'text-start':
        if (text.length > 0) {
          textId ??= part.id;
          continue;
        }
        textId = part.id;
        result.push(part);
        continue;

      case 'text-delta': {
        const delta = resolveRecoveredDelta(text, part.delta);
        if (!delta) {
          continue;
        }
        textId ??= part.id;
        result.push({ ...part, id: textId, delta });
        text += delta;
        continue;
      }

      case 'text-end':
        if (text.length > 0) {
          if (textEnded) {
            continue;
          }
          // info 已有文本块：沿用原 id 结束，避免出现无 start 的 end
          result.push({ type: 'text-end', id: textId ?? part.id });
          textEnded = true;
          continue;
        }
        result.push(part);
        continue;

      case 'reasoning-start':
        if (reasoning.length > 0) {
          reasoningId ??= part.id;
          continue;
        }
        reasoningId = part.id;
        result.push(part);
        continue;

      case 'reasoning-delta': {
        const delta = resolveRecoveredDelta(reasoning, part.delta);
        if (!delta) {
          continue;
        }
        reasoningId ??= part.id;
        result.push({ ...part, id: reasoningId, delta });
        reasoning += delta;
        continue;
      }

      case 'reasoning-end':
        if (reasoning.length > 0) {
          if (reasoningEnded) {
            continue;
          }
          result.push({ type: 'reasoning-end', id: reasoningId ?? part.id });
          reasoningEnded = true;
          continue;
        }
        result.push(part);
        continue;

      case 'tool-input-start':
      case 'tool-input-delta':
      case 'tool-input-end':
        if (toolCallIds.has(part.id)) {
          continue;
        }
        result.push(part);
        continue;

      case 'tool-call':
        if (toolCallIds.has(part.toolCallId)) {
          continue;
        }
        toolCallIds.add(part.toolCallId);
        result.push(part);
        continue;

      case 'finish':
        if (finishEmitted) {
          continue;
        }
        finishEmitted = true;
        result.push(part);
        continue;

      default:
        result.push(part);
        continue;
    }
  }

  return result;
}
