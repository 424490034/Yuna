/**
 * 中断轮恢复核心
 *
 * 口径：
 * - 进程重启后，若存在仍在窗口内、未完成的轮检查点，则恢复其 partial 产出；
 * - 结构化载荷优先落库（工具块保留，回放层为未完成调用合成结果，避免孤立 tool result）；
 * - 续跑转录由结构化工具轨迹生成，未完成调用单独标注，避免重复执行已完成步骤；
 * - 旧记录缺少结构化字段时降级为纯文本产出；
 * - 过期检查点不恢复（避免旧残留混入）。
 */

import { parseAgentAssistantPayload } from './structuredAssistantCore';
import { transcriptChunkToText } from './subAgentTranscriptCore';
import { normalizeRunEpoch } from './runEpochCore';

/** 轮检查点 */
export interface InterruptedTurnCheckpoint {
  /** 线程 id */
  threadId: string;
  /** 最近更新时间 */
  updatedAt: number;
  /** 已产出的纯文本 */
  text: string;
  /** 结构化载荷（可选） */
  structured?: string;
  /** 轮次代次（旧记录缺失按 0 兼容） */
  epoch?: number;
  /** 轮次已启动标记：空产出 checkpoint 也需在重启后恢复为失败轮，避免首 step 前中断丢记录 */
  started?: boolean;
}

/** 恢复配置 */
export interface RestoreInterruptedTurnOptions {
  /** 恢复窗口（毫秒，缺省 24 小时） */
  maxAgeMs?: number;
  /** 当前时间 */
  now?: number;
  /** 开关（缺省开启） */
  enabled?: boolean;
}

/** 默认恢复窗口 */
export const INTERRUPTED_TURN_RESTORE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * 判断检查点是否应恢复
 *
 * @param checkpoint 检查点（缺省返回 false）
 * @param options 配置
 * @returns 是否恢复
 */
export function shouldRestoreInterruptedTurn(
  checkpoint: InterruptedTurnCheckpoint | undefined,
  options: RestoreInterruptedTurnOptions = {},
): boolean {
  if (!checkpoint || options.enabled === false) {
    return false;
  }
  // info 已启动但尚无产出的检查点同样需要恢复（落失败轮占位），否则首 step 前中断会被静默丢弃
  if (!checkpoint.text.trim() && !checkpoint.structured && checkpoint.started !== true) {
    return false;
  }
  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? INTERRUPTED_TURN_RESTORE_WINDOW_MS;
  return now - checkpoint.updatedAt <= maxAgeMs;
}

/** 结构化载荷是否含可落库块（旧记录缺失/畸形时返回 false） */
function hasStructuredParts(structured: string | undefined): boolean {
  if (!structured?.trim()) {
    return false;
  }
  const payload = parseAgentAssistantPayload(structured);
  return !!payload && payload.parts.length > 0;
}

/**
 * 构造恢复消息（失败状态，保留 partial 产出）
 *
 * 结构化载荷优先：保留工具块（未完成调用 result 为空，回放层会合成中断结果），
 * 避免只落纯文本导致工具调用/结果配对丢失。
 *
 * @param checkpoint 检查点
 * @returns 落库消息
 */
export function buildInterruptedTurnMessage(
  checkpoint: InterruptedTurnCheckpoint,
): { role: 'assistant'; content: string; status: 'failed' } {
  if (hasStructuredParts(checkpoint.structured)) {
    return {
      role: 'assistant',
      content: checkpoint.structured as string,
      status: 'failed',
    };
  }
  const body = checkpoint.text.trim() || '（中断轮未产出可读文本）';
  return {
    role: 'assistant',
    content: `${body}\n\n[本轮因应用退出中断，已恢复部分产出]`,
    status: 'failed',
  };
}

/** 尾部未完成任务候选消息 */
export interface RestorableTailMessage {
  /** 消息角色 */
  role: string;
  /** 消息文本 */
  content: string;
  /** 消息元数据（压缩卡/侧栏上下文等系统消息不参与尾部恢复） */
  meta?: { compaction?: unknown; sideContext?: unknown };
}

/**
 * 对话尾部停在用户消息时补一条失败占位。
 *
 * 这是检查点丢失/未落盘时的最终兜底：进程退出后没有助手回复，
 * 说明该轮被中断；系统通知与压缩卡不算未完成对话轮。
 *
 * @param messages 线程当前消息
 * @returns 失败占位；尾部已完成返回 null
 */
export function buildUnfinishedTailMessage(
  messages: readonly RestorableTailMessage[],
): { role: 'assistant'; content: string; status: 'failed' } | null {
  const last = messages[messages.length - 1];
  // info 侧栏上下文注入消息只是首轮参考，不代表用户待答轮次，不补中断占位
  if (!last || last.role !== 'user' || last.meta?.compaction || last.meta?.sideContext) {
    return null;
  }
  const body = String(last.content ?? '').trim();
  if (!body || body.startsWith('<system-notice>')) {
    return null;
  }
  return buildInterruptedTurnMessage({
    threadId: '',
    updatedAt: Date.now(),
    text: '',
    started: true,
  });
}

/** 结构化工具轨迹 → 续跑转录（文本 + [tool]/[result] 标记；未完成调用不补 result） */
function structuredPartsToTranscript(structured: string): string {
  const payload = parseAgentAssistantPayload(structured);
  if (!payload) {
    return '';
  }
  const chunks: string[] = [];
  for (const part of payload.parts) {
    if (part.type === 'text') {
      chunks.push(transcriptChunkToText({ kind: 'text', text: part.text }));
      continue;
    }
    chunks.push(
      transcriptChunkToText({
        kind: 'tool-call',
        name: part.name,
        argsJson: JSON.stringify(part.args),
      }),
    );
    if (part.result) {
      chunks.push(
        transcriptChunkToText({
          kind: 'tool-result',
          name: part.name,
          success: part.success,
        }),
      );
    }
  }
  return chunks.join('');
}

/**
 * 构造续跑转录：优先用结构化工具轨迹（可识别未完成调用），旧记录降级纯文本。
 *
 * @param checkpoint 检查点
 * @returns 转录文本（空返回 null，调用方仅落库失败消息不自动续跑）
 */
export function buildInterruptedTurnTranscript(
  checkpoint: InterruptedTurnCheckpoint,
): string | null {
  if (hasStructuredParts(checkpoint.structured)) {
    const transcript = structuredPartsToTranscript(checkpoint.structured as string).trim();
    if (transcript) {
      return transcript;
    }
  }
  const text = checkpoint.text.trim();
  return text ? text : null;
}

/** 可参与重复判定的消息最小形状 */
export interface RestorableTurnMessage {
  /** 消息角色 */
  role: string;
  /** 消息正文 */
  content: string;
}

/** 恢复动作（固定顺序：先恢复记录，再 salvage 续跑） */
export type InterruptedTurnRestoreAction = 'restore-record' | 'salvage';

/** 单检查点恢复计划 */
export interface InterruptedTurnRestorePlan {
  /** 幂等键（线程 + 代次 + 更新时间 + 内容） */
  key: string;
  /** 有序动作序列（无效或重复时为空） */
  actions: readonly InterruptedTurnRestoreAction[];
  /** 需追加的失败记录 */
  record: { role: 'assistant'; content: string; status: 'failed' } | null;
  /** salvage 续跑转录 */
  transcript: string | null;
  /** 是否应清理检查点 */
  clear: boolean;
  /** 是否命中重复或已恢复（幂等跳过插入） */
  duplicate: boolean;
}

/** 恢复计划入参 */
export interface InterruptedTurnRestorePlanInput {
  /** 检查点 */
  checkpoint: InterruptedTurnCheckpoint | undefined;
  /** 线程现有消息 */
  messages: readonly RestorableTurnMessage[] | undefined;
  /** 已恢复检查点幂等键（并发/二次恢复去重） */
  restoredKeys?: ReadonlySet<string>;
  /** 当前时间 */
  now?: number;
  /** 恢复窗口 */
  maxAgeMs?: number;
  /** 开关 */
  enabled?: boolean;
}

/**
 * 构造检查点幂等键（旧记录缺代次按 0 兼容）
 *
 * @param checkpoint 检查点
 * @returns 幂等键
 */
export function buildInterruptedTurnCheckpointKey(
  checkpoint: InterruptedTurnCheckpoint,
): string {
  return [
    checkpoint.threadId,
    String(normalizeRunEpoch(checkpoint.epoch)),
    String(checkpoint.updatedAt),
    checkpoint.structured ?? '',
    checkpoint.text,
    checkpoint.started === true ? 'started' : '',
  ].join('\u0000');
}

/**
 * 构造空计划（无恢复动作）
 *
 * @param key 幂等键
 * @param duplicate 是否命中重复
 * @returns 空计划
 */
function emptyRestorePlan(key: string, duplicate = false): InterruptedTurnRestorePlan {
  return {
    key,
    actions: [],
    record: null,
    transcript: null,
    clear: true,
    duplicate,
  };
}

/**
 * 构造单检查点恢复计划：记录恢复固定先于 salvage 续跑，重复检查点不重复插入。
 *
 * @param input 计划入参
 * @returns 恢复计划
 */
export function buildInterruptedTurnRestorePlan(
  input: InterruptedTurnRestorePlanInput,
): InterruptedTurnRestorePlan {
  const checkpoint = input.checkpoint;
  if (!checkpoint) {
    return emptyRestorePlan('');
  }
  const key = buildInterruptedTurnCheckpointKey(checkpoint);
  if (
    !shouldRestoreInterruptedTurn(checkpoint, {
      ...(input.now !== undefined ? { now: input.now } : {}),
      ...(input.maxAgeMs !== undefined ? { maxAgeMs: input.maxAgeMs } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    })
  ) {
    return emptyRestorePlan(key);
  }
  // info 并发/二次恢复幂等：已处理过的检查点不再插入
  if (input.restoredKeys?.has(key)) {
    return emptyRestorePlan(key, true);
  }
  const record = buildInterruptedTurnMessage(checkpoint);
  const duplicate = (input.messages ?? []).some(
    (message) => message.role === 'assistant' && message.content === record.content,
  );
  if (duplicate) {
    return emptyRestorePlan(key, true);
  }
  const transcript = buildInterruptedTurnTranscript(checkpoint);
  return {
    key,
    actions: transcript ? ['restore-record', 'salvage'] : ['restore-record'],
    record,
    transcript,
    clear: true,
    duplicate: false,
  };
}
