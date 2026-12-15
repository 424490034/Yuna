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

import {
  parseAgentAssistantPayload,
  type AgentAssistantToolPart,
} from './structuredAssistantCore';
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
  /** 已开始执行（可能已落副作用）的工具调用 id；缺省由结构化载荷推导 */
  startedToolCallIds?: readonly string[];
  /** 最后一批工具调用所在 step（缺省取结构化载荷中 tool 块的最大 step） */
  lastToolStep?: number;
}

/** 续跑子代理映射：父 task 工具调用 id → 仍在活跃/被中断的子代理 id 列表 */
export type ContinuingSubagents = Readonly<Record<string, readonly string[]>>;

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
  meta?: { compaction?: unknown; sideContext?: unknown; voiceBrief?: unknown };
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
  if (
    !last ||
    last.role !== 'user' ||
    last.meta?.compaction ||
    last.meta?.sideContext ||
    last.meta?.voiceBrief
  ) {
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

/** 解析结构化载荷内的工具块（无结构化/畸形时返回空数组） */
function structuredToolParts(
  checkpoint: InterruptedTurnCheckpoint,
): AgentAssistantToolPart[] {
  if (!checkpoint.structured?.trim()) {
    return [];
  }
  const payload = parseAgentAssistantPayload(checkpoint.structured);
  if (!payload) {
    return [];
  }
  return payload.parts.filter(
    (part): part is AgentAssistantToolPart => part.type === 'tool',
  );
}

/** 最后一批工具调用（按 step 取最大值；旧数据缺 step 按 0 兼容） */
function lastToolBatch(checkpoint: InterruptedTurnCheckpoint): AgentAssistantToolPart[] {
  const tools = structuredToolParts(checkpoint);
  if (tools.length === 0) {
    return [];
  }
  const lastStep =
    checkpoint.lastToolStep ?? Math.max(...tools.map((tool) => tool.step ?? 0));
  return tools.filter((tool) => (tool.step ?? 0) === lastStep);
}

/**
 * 判定最后一批工具调用是否已开始执行。
 * 优先使用显式 startedToolCallIds；缺省按「tool 块存在但 result 为空」保守判定为已开始。
 * @param checkpoint 轮检查点
 */
export function lastToolBatchStarted(checkpoint: InterruptedTurnCheckpoint): boolean {
  const batch = lastToolBatch(checkpoint);
  if (batch.length === 0) {
    return false;
  }
  if (checkpoint.startedToolCallIds !== undefined) {
    const started = new Set(checkpoint.startedToolCallIds);
    return batch.some((part) => started.has(part.toolUseId));
  }
  return batch.some((part) => (part.result ?? '') === '');
}

/**
 * 从最后一批工具调用中选出仍对应续跑子代理的 id（去重、保序）。
 * @param checkpoint 轮检查点
 * @param continuing 父 task 调用 id → 子代理 id 映射
 */
export function selectContinuingSubagentsForLastBatch(
  checkpoint: InterruptedTurnCheckpoint,
  continuing?: ContinuingSubagents,
): readonly string[] {
  if (!continuing) {
    return [];
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const part of lastToolBatch(checkpoint)) {
    for (const raw of continuing[part.toolUseId] ?? []) {
      const id = raw.trim();
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

/**
 * 构造隐藏子代理中断通知（不含「仍在运行」等错误表述）。
 * @param ids 续跑/已中断子代理 id
 * @returns 通知文本；无 id 返回 null
 */
export function buildRestoredSubagentsNotice(ids: readonly string[]): string | null {
  const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))];
  if (uniqueIds.length === 0) {
    return null;
  }
  return [
    '<system-notice>',
    '应用在上一轮工具调用执行期间退出。以下子代理任务可能已被中断：',
    ...uniqueIds.map((id) => `- ${id}`),
    '请勿重新派发同 id/同目标的任务；需要结果时先查询其状态或等待恢复结果。',
    '</system-notice>',
  ].join('\n');
}

/**
 * 构造隐藏重放抑制通知：声明这些工具调用已在上一轮启动、结果未知，禁止重新发起。
 * @param ids 已启动且禁止重放的调用 id
 * @returns 通知文本；无 id 返回 null
 */
export function buildReplayGuardNotice(ids: readonly string[]): string | null {
  const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))];
  if (uniqueIds.length === 0) {
    return null;
  }
  return [
    '<system-notice>',
    '应用在上一轮工具调用执行期间退出。以下工具调用已启动但结果未知：',
    ...uniqueIds.map((id) => `- ${id}`),
    '请勿重新发起或重放这些调用；如需结果，先依据现有状态判断，不要重复执行可能产生副作用的操作。',
    '</system-notice>',
  ].join('\n');
}

/**
 * 从结构化载荷提取「已启动但结果未知」的工具调用 id（检查点写入侧使用）。
 * 已回填结果的调用无需重放，只有 result 为空的调用属于必须禁止重放的批次。
 * @param structured 结构化载荷
 */
export function collectStartedToolCallIds(
  structured: string | undefined,
): readonly string[] {
  if (!structured?.trim()) {
    return [];
  }
  const payload = parseAgentAssistantPayload(structured);
  if (!payload) {
    return [];
  }
  return payload.parts
    .filter((part): part is AgentAssistantToolPart => part.type === 'tool')
    .filter((part) => (part.result ?? '') === '')
    .map((part) => part.toolUseId);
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

/** 恢复动作（固定顺序：先恢复记录，再声明续跑子代理，最后 salvage 续跑） */
export type InterruptedTurnRestoreAction =
  | 'restore-record'
  | 'restored-subagents'
  | 'salvage';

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
  /** 最后一批工具调用是否已开始；false=禁止任何机械重放/自动派发 */
  replayToolsAllowed: boolean;
  /** 已开始且禁止重放的调用 id（供上层/日志观测） */
  suppressedToolCallIds: readonly string[];
  /** 需向模型声明的续跑/已中断子代理 id */
  restoredSubagentIds: readonly string[];
  /** 隐藏通知文本（无子代理为 null） */
  restoredSubagentsNotice: string | null;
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
  /** 父 task 调用仍对应子代理的映射（缺省空） */
  continuingSubagents?: ContinuingSubagents;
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

/** 恢复计划中的重放/子代理元信息（无效/重复计划也需携带，供二次恢复禁止重放） */
interface RestorePlanMeta {
  /** 是否允许重放最后一批工具调用 */
  replayToolsAllowed: boolean;
  /** 已开始且禁止重放的调用 id */
  suppressedToolCallIds: readonly string[];
  /** 续跑/已中断子代理 id */
  restoredSubagentIds: readonly string[];
  /** 隐藏通知文本 */
  restoredSubagentsNotice: string | null;
}

/**
 * 构造空计划（无恢复动作）
 *
 * @param key 幂等键
 * @param duplicate 是否命中重复
 * @param meta 重放/子代理元信息（缺省允许重放）
 * @returns 空计划
 */
function emptyRestorePlan(
  key: string,
  duplicate = false,
  meta?: RestorePlanMeta,
): InterruptedTurnRestorePlan {
  return {
    key,
    actions: [],
    record: null,
    transcript: null,
    clear: true,
    duplicate,
    replayToolsAllowed: meta?.replayToolsAllowed ?? true,
    suppressedToolCallIds: meta?.suppressedToolCallIds ?? [],
    restoredSubagentIds: meta?.restoredSubagentIds ?? [],
    restoredSubagentsNotice: meta?.restoredSubagentsNotice ?? null,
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
  // info 重放语义先于幂等/重复判定：二次恢复仍需携带抑制集合，避免上层误重放
  const started = lastToolBatchStarted(checkpoint);
  const suppressedToolCallIds = started
    ? lastToolBatch(checkpoint).map((part) => part.toolUseId)
    : [];
  const restoredSubagentIds = selectContinuingSubagentsForLastBatch(
    checkpoint,
    input.continuingSubagents,
  );
  const restoredSubagentsNotice = buildRestoredSubagentsNotice(restoredSubagentIds);
  const meta: RestorePlanMeta = {
    replayToolsAllowed: !started,
    suppressedToolCallIds,
    restoredSubagentIds,
    restoredSubagentsNotice,
  };
  if (
    !shouldRestoreInterruptedTurn(checkpoint, {
      ...(input.now !== undefined ? { now: input.now } : {}),
      ...(input.maxAgeMs !== undefined ? { maxAgeMs: input.maxAgeMs } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    })
  ) {
    return emptyRestorePlan(key, false, meta);
  }
  // info 并发/二次恢复幂等：已处理过的检查点不再插入
  if (input.restoredKeys?.has(key)) {
    return emptyRestorePlan(key, true, meta);
  }
  const record = buildInterruptedTurnMessage(checkpoint);
  const duplicate = (input.messages ?? []).some(
    (message) => message.role === 'assistant' && message.content === record.content,
  );
  if (duplicate) {
    return emptyRestorePlan(key, true, meta);
  }
  const transcript = buildInterruptedTurnTranscript(checkpoint);
  const actions: InterruptedTurnRestoreAction[] = ['restore-record'];
  if (restoredSubagentsNotice) {
    actions.push('restored-subagents');
  }
  // info 已开始批次绝不自动 salvage，模型只能依据已记录/未知结果作答
  if (transcript && meta.replayToolsAllowed) {
    actions.push('salvage');
  }
  return {
    key,
    actions,
    record,
    transcript,
    clear: true,
    duplicate: false,
    replayToolsAllowed: meta.replayToolsAllowed,
    suppressedToolCallIds,
    restoredSubagentIds,
    restoredSubagentsNotice,
  };
}

/** 恢复期待追加消息的产出原因（观测/测试用） */
export type RestoredTurnEmissionKind = 'record' | 'restored-subagents' | 'replay-guard';

/** 恢复期待追加消息（display=false 表示仅模型可见、渲染层隐藏） */
export interface RestoredTurnEmission {
  /** 角色 */
  role: 'user' | 'assistant';
  /** 正文 */
  content: string;
  /** assistant 失败状态（仅 record） */
  status?: 'failed';
  /** 是否在渲染层展示：false 仅注入模型上下文 */
  display?: boolean;
  /** 产出原因 */
  kind: RestoredTurnEmissionKind;
}

/**
 * 把恢复计划展开为待追加消息：失败记录 + 隐藏子代理通知 + 隐藏重放抑制通知。
 * 重放抑制使用 suppressedToolCallIds，确保该集合在真实恢复路径生效（不依赖未被消费的 salvage 动作）。
 *
 * @param plan 恢复计划
 * @returns 待追加消息序列（无动作/过期计划返回空）
 */
export function buildInterruptedTurnRestoreEmissions(
  plan: InterruptedTurnRestorePlan,
): RestoredTurnEmission[] {
  // info 仅有效恢复或二次恢复产出消息；过期检查点（无动作且非重复）不注入任何内容
  if (plan.actions.length === 0 && !plan.duplicate) {
    return [];
  }
  const emissions: RestoredTurnEmission[] = [];
  // info 失败记录只落一次（plan.record 在重复计划中为 null，隐式对应 restore-record 动作）
  if (plan.actions.includes('restore-record') && plan.record) {
    emissions.push({
      role: 'assistant',
      content: plan.record.content,
      status: 'failed',
      kind: 'record',
    });
  }
  // info 消费 restored-subagents 动作：二次恢复（动作已清空）按 duplicate 补齐隐藏通知
  const emitSubagents =
    plan.actions.includes('restored-subagents') || plan.duplicate;
  if (emitSubagents && plan.restoredSubagentsNotice) {
    emissions.push({
      role: 'user',
      content: plan.restoredSubagentsNotice,
      display: false,
      kind: 'restored-subagents',
    });
  }
  // info 已启动批次禁止重放：把抑制集合显式注入模型上下文，避免机械重发
  if (!plan.replayToolsAllowed) {
    const guard = buildReplayGuardNotice(plan.suppressedToolCallIds);
    if (guard) {
      emissions.push({
        role: 'user',
        content: guard,
        display: false,
        kind: 'replay-guard',
      });
    }
  }
  return emissions;
}
