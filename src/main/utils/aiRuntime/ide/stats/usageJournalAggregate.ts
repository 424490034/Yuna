/**
 * usageJournalAggregate — 持久用量账本聚合（纯函数）
 *
 * 口径：
 * - 总计与分组均按可加和 token/成本累计；
 * - 分模型（modelId + providerId）、分用途、分 side channel（类别 + 判定模型）、分本地日；
 * - 记录可转小时 rollup 事实，复用通用小时 rollup 口径。
 */

import { formatLocalDayKey } from '../../../../../shared/ide/usagePeriod';
import {
  HOUR_MS,
  buildUsageRollup,
  type UsageEventFacts,
  type UsageFacts,
} from './usageRollupCore';
import { isDecisionModelApi, sideChannelCategory } from './sideChannelsCore';
import { isUsageEventFailed, resolveAgentType, type AgentType } from './usageEventClassCore';
import type { UsageJournalRecord } from './usageJournalCore';
import {
  mergeToolApprovalRecords,
  type ToolApprovalRecord,
} from './toolApprovalMergeCore';

/** 可加和账本合计 */
export interface UsageJournalTotals {
  /** 请求数 */
  requests: number;
  /** 失败请求数 */
  failed: number;
  /** 输入 token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 总 token */
  totalTokens: number;
  /** 总成本 */
  costTotal: number;
  /** AI credits 纳额度（NULL=未知，不等同于 0） */
  aiuNano: number | null;
}

/** 分模型行 */
export interface UsageJournalModelRow extends UsageJournalTotals {
  /** 模型 id */
  modelId: string;
  /** 运行时 provider key */
  providerId?: string;
}

/** 分用途行 */
export interface UsageJournalPurposeRow extends UsageJournalTotals {
  /** 归一用途（缺省 turn） */
  purpose: string;
}

/** 分 side channel 行 */
export interface UsageJournalSideChannelRow extends UsageJournalTotals {
  /** 用途类别 */
  category: string;
  /** 是否由判定类模型服务 */
  decision: boolean;
}

/** 分本地日行 */
export interface UsageJournalDayRow extends UsageJournalTotals {
  /** 本地日期 YYYY-MM-DD */
  day: string;
}

/** 分代理来源行 */
export interface UsageJournalAgentTypeRow extends UsageJournalTotals {
  /** 代理来源 */
  agentType: AgentType;
}

/** 分小时 rollup 行 */
export interface UsageJournalHourRow {
  /** 小时桶起点（epoch ms） */
  hour: number;
  /** 小时可加和事实 */
  facts: UsageFacts;
}

/** 聚合结果 */
export interface UsageJournalAggregate {
  /** 全量合计 */
  total: UsageJournalTotals;
  /** 分模型（总 token 降序） */
  byModel: UsageJournalModelRow[];
  /** 分用途（请求数降序） */
  byPurpose: UsageJournalPurposeRow[];
  /** 分 side channel（请求数降序；会话轮次不在其中） */
  bySideChannel: UsageJournalSideChannelRow[];
  /** 分本地日（日期升序） */
  byDay: UsageJournalDayRow[];
  /** 分代理来源（请求数降序） */
  byAgentType: UsageJournalAgentTypeRow[];
  /** 分小时 rollup（起点升序；复用通用 rollup 聚合口径） */
  hourly: UsageJournalHourRow[];
  /** 审批记录（跨增量按 (sessionFile, toolCallId) 合并） */
  approvals: ToolApprovalRecord[];
}

/** 空合计 */
export function emptyUsageJournalTotals(): UsageJournalTotals {
  return {
    requests: 0,
    failed: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    costTotal: 0,
    aiuNano: null,
  };
}

/** 空合计常量（只读使用，聚合内部另行创建可变累计器） */
export const EMPTY_USAGE_JOURNAL_TOTALS: UsageJournalTotals = emptyUsageJournalTotals();

/** 归一用途名（去空白 + 小写；缺省 turn） */
function normalizePurpose(purpose?: string): string {
  const normalized = typeof purpose === 'string' ? purpose.trim().toLowerCase() : '';
  return normalized || 'turn';
}

/** 单条记录总 token（显式值优先；否则按输入+输出推导，避免缓存腿重复叠加） */
function totalTokensOf(record: UsageJournalRecord): number {
  if (record.totalTokens !== undefined) {
    return record.totalTokens;
  }
  const input = Math.max(0, record.input ?? 0);
  const output = Math.max(0, record.output ?? 0);
  const cached = Math.max(0, record.cacheRead ?? 0) + Math.max(0, record.cacheWrite ?? 0);
  return input + output + (input >= cached ? 0 : cached);
}

/** 出现畸形 aiuNano 的行（该行合计固定为 null，不被后续有效值污染） */
const poisonedAiuTotals = new WeakSet<UsageJournalTotals>();

/** aiuNano 是否为有效上报值 */
function isValidAiuNano(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

/**
 * 累加一条记录的 AI credits
 *
 * 缺失保持 null（未知）；有效值参与求和；畸形值使该行合计变为 null。
 */
function accumulateAiuNano(totals: UsageJournalTotals, value: number | undefined): void {
  if (value === undefined) {
    return;
  }
  if (!isValidAiuNano(value)) {
    poisonedAiuTotals.add(totals);
    totals.aiuNano = null;
    return;
  }
  if (poisonedAiuTotals.has(totals)) {
    return;
  }
  totals.aiuNano = totals.aiuNano === null ? value : totals.aiuNano + value;
}

/** 累计一条记录到合计 */
function accumulate(totals: UsageJournalTotals, record: UsageJournalRecord): void {
  totals.requests += 1;
  // info 失败轮旧记录可能只有 purpose=turn-error 而无 failed 标记，按统一失败口径计入
  totals.failed += record.failed === true || isUsageEventFailed(record) ? 1 : 0;
  totals.inputTokens += Math.max(0, record.input ?? 0);
  totals.outputTokens += Math.max(0, record.output ?? 0);
  totals.cacheReadTokens += Math.max(0, record.cacheRead ?? 0);
  totals.cacheWriteTokens += Math.max(0, record.cacheWrite ?? 0);
  totals.totalTokens += totalTokensOf(record);
  totals.costTotal += Math.max(0, record.costTotal ?? 0);
  accumulateAiuNano(totals, record.aiuNano);
}

/** 取分组行，不存在则创建 */
function ensureRow<K extends string, T extends UsageJournalTotals>(
  map: Map<K, T>,
  key: K,
  create: () => T,
): T {
  const existing = map.get(key);
  if (existing) {
    return existing;
  }
  const created = create();
  map.set(key, created);
  return created;
}

/**
 * 聚合 side channel 归属（会话轮次不入列；按类别 + 判定模型分列）
 *
 * @param records 账本记录
 * @returns side channel 行（请求数降序）
 */
export function aggregateSideChannels(
  records: readonly UsageJournalRecord[],
): UsageJournalSideChannelRow[] {
  const sideChannels = new Map<string, UsageJournalSideChannelRow>();
  for (const record of records) {
    // info 审批审计记录不属于任何 side channel
    if (record.entryKind === 'approval') {
      continue;
    }
    const category = sideChannelCategory(record.purpose);
    if (category === null) {
      continue;
    }
    const decision = isDecisionModelApi(record.api);
    const sideKey = `${decision ? '1' : '0'}\u0000${category}`;
    accumulate(
      ensureRow(sideChannels, sideKey, () => ({
        category,
        decision,
        ...emptyUsageJournalTotals(),
      })),
      record,
    );
  }
  return [...sideChannels.values()].sort(
    (left, right) =>
      right.requests - left.requests ||
      left.category.localeCompare(right.category) ||
      Number(right.decision) - Number(left.decision),
  );
}

/**
 * 聚合账本记录
 *
 * @param records 账本记录
 * @returns 总计与多维分组
 */
export function aggregateUsageJournal(
  records: readonly UsageJournalRecord[],
): UsageJournalAggregate {
  const total = emptyUsageJournalTotals();
  const models = new Map<string, UsageJournalModelRow>();
  const purposes = new Map<string, UsageJournalPurposeRow>();
  const days = new Map<string, UsageJournalDayRow>();
  const agentTypes = new Map<AgentType, UsageJournalAgentTypeRow>();
  /** 跨增量审批片段（含普通用量记录携带的审批增量） */
  const approvalFragments: ToolApprovalRecord[] = [];
  for (const record of records) {
    if (record.toolApprovals && record.toolApprovals.length > 0) {
      approvalFragments.push(...record.toolApprovals);
    }
    // info 审批审计记录只进入审批视图，不参与用量/成本/请求数口径
    if (record.entryKind === 'approval') {
      continue;
    }
    accumulate(total, record);
    const modelKey = `${record.modelId}\u0000${record.providerId ?? ''}`;
    accumulate(
      ensureRow(models, modelKey, () => ({
        modelId: record.modelId,
        ...(record.providerId ? { providerId: record.providerId } : {}),
        ...emptyUsageJournalTotals(),
      })),
      record,
    );
    const purpose = normalizePurpose(record.purpose);
    accumulate(
      ensureRow(purposes, purpose, () => ({ purpose, ...emptyUsageJournalTotals() })),
      record,
    );
    const day = formatLocalDayKey(new Date(record.at));
    accumulate(ensureRow(days, day, () => ({ day, ...emptyUsageJournalTotals() })), record);
    const agentType = resolveAgentType({ agentType: record.agentType, purpose: record.purpose });
    accumulate(
      ensureRow(agentTypes, agentType, () => ({ agentType, ...emptyUsageJournalTotals() })),
      record,
    );
  }
  return {
    total,
    byModel: [...models.values()].sort(
      (left, right) =>
        right.totalTokens - left.totalTokens ||
        right.requests - left.requests ||
        left.modelId.localeCompare(right.modelId),
    ),
    byPurpose: [...purposes.values()].sort(
      (left, right) =>
        right.requests - left.requests || left.purpose.localeCompare(right.purpose),
    ),
    bySideChannel: aggregateSideChannels(records),
    byDay: [...days.values()].sort((left, right) => left.day.localeCompare(right.day)),
    byAgentType: [...agentTypes.values()].sort(
      (left, right) =>
        right.requests - left.requests || left.agentType.localeCompare(right.agentType),
    ),
    hourly: [...buildUsageRollupFromJournal(records).entries()]
      .map(([hour, facts]) => ({ hour, facts }))
      .sort((left, right) => left.hour - right.hour),
    approvals: mergeToolApprovalRecords([], approvalFragments),
  };
}

/**
 * 账本记录 → 小时 rollup 事件事实
 *
 * @param record 账本记录
 * @returns rollup 事件事实
 */
export function journalRecordToUsageEventFacts(record: UsageJournalRecord): UsageEventFacts {
  return {
    at: record.at,
    input: record.input,
    output: record.output,
    cacheRead: record.cacheRead,
    cacheWrite: record.cacheWrite,
    total: record.totalTokens,
    failed: record.failed === true || isUsageEventFailed(record),
    ttftMs: record.ttftMs,
    durationMs: record.durationMs,
    costTotal: record.costTotal,
    aiuNano: record.aiuNano,
    agentType: record.agentType,
  };
}

/**
 * 账本记录构建小时 rollup（复用通用 rollup 聚合口径）
 *
 * @param records 账本记录
 * @param hourMs 小时毫秒数（缺省 1 小时）
 * @returns 小时桶起点 → 聚合事实
 */
export function buildUsageRollupFromJournal(
  records: readonly UsageJournalRecord[],
  hourMs: number = HOUR_MS,
): Map<number, UsageFacts> {
  // info 审批审计记录无 token 用量，不得进入 rollup 请求数
  const usageRecords = records.filter((record) => record.entryKind !== 'approval');
  return buildUsageRollup(usageRecords.map(journalRecordToUsageEventFacts), hourMs);
}
