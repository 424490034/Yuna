/**
 * usageJournalCore — 持久用量账本记录与行解析（纯函数，无 IO）
 *
 * 口径：
 * - 每行一条模型调用记录，按模型/调用携带用量与耗时；
 * - 空行忽略；损坏行解析返回 null，由读取侧累计跳过数量；
 * - 记录缺 at 视为损坏；缺 modelId 归入 unknown，避免丢失计费；
 * - aiuNano 缺省表示未知（NULL≠0），显式 0 是有效值；工具审批记录按主键去重合并；
 * - entryKind=approval 的审计记录只承载审批片段，聚合时不参与用量合计。
 */

import {
  normalizeToolApprovalRecords,
  type ToolApprovalRecord,
} from './toolApprovalMergeCore';
import { normalizeAgentTypeValue, type AgentType } from './usageEventClassCore';

/** 账本记录类别：用量调用 / 审批审计（审批记录不计入用量合计） */
export type UsageJournalEntryKind = 'usage' | 'approval';

/** 账本记录（一次模型调用；字段缺失表示未知） */
export interface UsageJournalRecord {
  /** 调用时刻（epoch ms） */
  at: number;
  /** 模型 id（缺失归入 unknown） */
  modelId: string;
  /** 记录类别（缺省 usage；approval 仅供审批审计合并且不参与用量合计） */
  entryKind?: UsageJournalEntryKind;
  /** 运行时 provider key */
  providerId?: string;
  /** 模型 api 名（判定类模型识别用） */
  api?: string;
  /** 会话线程 id */
  threadId?: string;
  /** 调用用途（缺省按会话轮次） */
  purpose?: string;
  /** 逻辑调用 id（与 usageKey 对应） */
  callId?: string;
  /** 用量去重键 */
  usageKey?: string;
  /** 输入 token（provider 回报口径，含缓存） */
  input?: number;
  /** 输出 token */
  output?: number;
  /** 缓存读取 token */
  cacheRead?: number;
  /** 缓存写入 token */
  cacheWrite?: number;
  /** 显式总 token（缺失按输入+输出推导） */
  totalTokens?: number;
  /** 本次调用成本 */
  costTotal?: number;
  /** 调用耗时（毫秒） */
  durationMs?: number;
  /** 首 token 时间（毫秒） */
  ttftMs?: number;
  /** 是否失败 */
  failed?: boolean;
  /** 失败错误消息 */
  errorMessage?: string;
  /** AI credits 纳额度（缺失=未知，显式 0 有效） */
  aiuNano?: number;
  /** 代理来源维度（main/subagent/advisor/unknown；旧记录缺省） */
  agentType?: AgentType;
  /** 原始代理来源文本（仅归一为 unknown 且原始值非空时保留，用于诊断） */
  agentTypeRaw?: string;
  /** 工具审批记录（同一记录携带的增量片段） */
  toolApprovals?: readonly ToolApprovalRecord[];
}

/** 解析结果 */
export interface UsageJournalParseResult {
  /** 有效记录（保持行顺序） */
  records: UsageJournalRecord[];
  /** 跳过的损坏行数量 */
  corruptLines: number;
}

/** 读取非负有限数（非法返回 undefined） */
function readNonNegative(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value;
}

/** 读取可选文本（去首尾空白，空串返回 undefined） */
function readText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** 读取可选布尔 */
function readBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * 规范化外部记录
 *
 * @param value 外部读取的未知值
 * @returns 有效记录；缺 at 或非对象返回 null
 */
export function normalizeUsageJournalRecord(value: unknown): UsageJournalRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.at !== 'number' || !Number.isFinite(raw.at)) {
    return null;
  }
  const record: UsageJournalRecord = {
    at: raw.at,
    modelId: readText(raw.modelId) ?? 'unknown',
  };
  // info 审批审计记录显式标记；缺省/非法按普通用量记录处理
  const entryKind = raw.entryKind;
  if (entryKind === 'approval' || entryKind === 'usage') {
    record.entryKind = entryKind;
  }
  const providerId = readText(raw.providerId);
  if (providerId) record.providerId = providerId;
  const api = readText(raw.api);
  if (api) record.api = api;
  const threadId = readText(raw.threadId);
  if (threadId) record.threadId = threadId;
  const purpose = readText(raw.purpose);
  if (purpose) record.purpose = purpose;
  const callId = readText(raw.callId);
  if (callId) record.callId = callId;
  const usageKey = readText(raw.usageKey);
  if (usageKey) record.usageKey = usageKey;
  const input = readNonNegative(raw.input);
  if (input !== undefined) record.input = input;
  const output = readNonNegative(raw.output);
  if (output !== undefined) record.output = output;
  const cacheRead = readNonNegative(raw.cacheRead);
  if (cacheRead !== undefined) record.cacheRead = cacheRead;
  const cacheWrite = readNonNegative(raw.cacheWrite);
  if (cacheWrite !== undefined) record.cacheWrite = cacheWrite;
  const totalTokens = readNonNegative(raw.totalTokens);
  if (totalTokens !== undefined) record.totalTokens = totalTokens;
  const costTotal = readNonNegative(raw.costTotal);
  if (costTotal !== undefined) record.costTotal = costTotal;
  const durationMs = readNonNegative(raw.durationMs);
  if (durationMs !== undefined) record.durationMs = durationMs;
  const ttftMs = readNonNegative(raw.ttftMs);
  if (ttftMs !== undefined) record.ttftMs = ttftMs;
  const failed = readBoolean(raw.failed);
  if (failed !== undefined) record.failed = failed;
  const errorMessage = readText(raw.errorMessage);
  if (errorMessage) record.errorMessage = errorMessage;
  // info aiuNano 显式 0 为有效值，缺省/非法不产生键
  const aiuNano = readNonNegative(raw.aiuNano);
  if (aiuNano !== undefined) record.aiuNano = aiuNano;
  // info 代理来源仅接受已定义类型；未知/空归一为 unknown，非空原始文本保留用于诊断
  if (raw.agentType !== undefined) {
    const normalizedAgentType = normalizeAgentTypeValue(raw.agentType);
    record.agentType = normalizedAgentType.agentType;
    // info 归一为 unknown 时保留原始文本；兼容已序列化的 agentTypeRaw 字段
    const rawAgentType = normalizedAgentType.raw ?? readText(raw.agentTypeRaw);
    if (normalizedAgentType.agentType === 'unknown' && rawAgentType) {
      record.agentTypeRaw = rawAgentType;
    }
  }
  // info 审批片段按主键去重合并，空数组不产生键
  const toolApprovals = normalizeToolApprovalRecords(raw.toolApprovals);
  if (toolApprovals.length > 0) record.toolApprovals = toolApprovals;
  return record;
}

/**
 * 序列化为单行 JSON（不含换行）
 *
 * @param record 账本记录
 * @returns JSON 文本
 */
export function serializeUsageJournalRecord(record: UsageJournalRecord): string {
  return JSON.stringify(record);
}

/**
 * 解析单行记录
 *
 * @param line 单行文本
 * @returns 有效记录；空行或损坏行返回 null
 */
export function parseUsageJournalLine(line: string): UsageJournalRecord | null {
  const trimmed = line.trim();
  if (!trimmed) {
    return null;
  }
  try {
    return normalizeUsageJournalRecord(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

/**
 * 解析整份账本文本
 *
 * @param text 账本文本
 * @returns 有效记录与损坏行数量
 */
export function parseUsageJournalText(text: string): UsageJournalParseResult {
  const records: UsageJournalRecord[] = [];
  let corruptLines = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const record = parseUsageJournalLine(line);
    if (record) {
      records.push(record);
    } else {
      corruptLines += 1;
    }
  }
  return { records, corruptLines };
}
