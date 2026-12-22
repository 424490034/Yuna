/**
 * usageEventClassCore — 用量事件分类与用途分组（纯函数）
 *
 * 口径：
 * - turn：主轮成功/失败（purpose 缺省、turn、turn-error）；
 * - step：轮内/轮旁副调用（cache-warm、title、step），消耗真实 token 但不计入主轮命中率；
 * - subagent：子代理与团队轮（subagent、team）；
 * - background：后台任务（background 标记或 background 用途），优先于 subagent 归类；
 * - 逻辑去重：有 usageKey 按键首条生效；无键仅剔除完全重复的同一事件。
 */

import type { UsageEventKind } from '../../../../../shared/ide/usageEventKind';
import {
  normalizeAgentType,
  normalizeAgentTypeValue,
  type AgentType,
  type KnownAgentType,
  type NormalizedAgentType,
} from './agentTypeCore';

export type { UsageEventKind } from '../../../../../shared/ide/usageEventKind';
export { normalizeAgentType, normalizeAgentTypeValue };
export type { AgentType, KnownAgentType, NormalizedAgentType };

/** 分类输入所需的最小事件字段 */
export interface UsageEventClassInput {
  /** 事件时刻（epoch ms） */
  at: number;
  /** 模型 id（去重签名用；缺省空串） */
  modelId?: string;
  /** 事件用途（缺省按主轮） */
  purpose?: string;
  /** 后台任务标记（与用途正交；为真时优先归 background） */
  background?: boolean;
  /** 逻辑用量去重键 */
  usageKey?: string;
  /** 输入 token（含缓存口径） */
  input?: number;
  /** 输出 token */
  output?: number;
  /** 缓存读取 token */
  cacheRead?: number;
  /** 缓存写入 token */
  cacheWrite?: number;
  /** 失败时的 provider 错误消息（用于失败数） */
  errorMessage?: string;
}

/** 分组 token 事实（可加和） */
export interface UsageEventClassTotals {
  /** 请求数 */
  requests: number;
  /** 失败请求数 */
  failed: number;
  /** 输入 token（provider 回报口径，含缓存） */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 输入 + 输出（不重复叠加缓存腿） */
  totalTokens: number;
}

/** 按用途分组的行 */
export interface UsagePurposeGroupRow extends UsageEventClassTotals {
  /** 归一后的用途名 */
  purpose: string;
  /** 归类 */
  kind: UsageEventKind;
}

/** 按归类分组的行 */
export interface UsageKindGroupRow extends UsageEventClassTotals {
  /** 归类 */
  kind: UsageEventKind;
}

/** 用途分组结果 */
export interface UsagePurposeGroupResult {
  /** 全量合计 */
  total: UsageEventClassTotals;
  /** 按用途（首次出现顺序） */
  byPurpose: UsagePurposeGroupRow[];
  /** 按归类（首次出现顺序） */
  byKind: UsageKindGroupRow[];
}

/** 空合计 */
function emptyClassTotals(): UsageEventClassTotals {
  return {
    requests: 0,
    failed: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
  };
}

/** 归一用途名（去空白 + 小写；缺省 turn） */
export function normalizeUsagePurpose(purpose?: string): string {
  const normalized = typeof purpose === 'string' ? purpose.trim().toLowerCase() : '';
  return normalized || 'turn';
}

/**
 * 按既有事件来源解析代理来源维度（显式字段优先，其次按用途归类）
 *
 * @param event 含显式代理来源、用途与后台标记的事件
 * @returns 代理来源（缺省 main）
 */
export function resolveAgentType(event: {
  agentType?: unknown;
  purpose?: string;
  background?: boolean;
}): AgentType {
  // info 显式来源存在即以其为准（脏值/未知统一为 unknown），仅字段缺省时按旧数据用途映射
  if (event.agentType !== undefined) {
    return normalizeAgentType(event.agentType);
  }
  const purpose = normalizeUsagePurpose(event.purpose);
  // info 子代理与团队轮按现有用途归入子代理来源
  if (purpose === 'subagent' || purpose === 'team') {
    return 'subagent';
  }
  return 'main';
}

/**
 * 归类单个用量事件
 *
 * @param event 含用途与后台标记的事件
 * @returns 四类归类之一
 */
export function classifyUsageEventKind(event: {
  purpose?: string;
  background?: boolean;
}): UsageEventKind {
  const purpose = normalizeUsagePurpose(event.purpose);
  // info 后台标记与后台用途优先归类，避免后台子代理落入 subagent 统计
  if (event.background === true || purpose === 'background') {
    return 'background';
  }
  // info 本地模型网关调用单独归类，避免混入主轮口径
  if (purpose === 'local-gateway') {
    return 'local-gateway';
  }
  if (purpose === 'subagent' || purpose === 'team') {
    return 'subagent';
  }
  // info 轮内/轮旁副调用单列，避免标题与预热污染主轮口径
  if (purpose === 'cache-warm' || purpose === 'title' || purpose === 'step') {
    return 'step';
  }
  return 'turn';
}

/**
 * 判定用量事件是否失败。
 * 主轮失败以 purpose=turn-error 落账且不带 errorMessage，仅按 errorMessage 判定会漏报；
 * 失败轮与携带错误信息的副调用统一视为失败。
 * @param event 含用途与错误信息的事件
 * @returns 失败时 true
 */
export function isUsageEventFailed(event: { purpose?: string; errorMessage?: string }): boolean {
  return event.purpose === 'turn-error' || Boolean(event.errorMessage);
}

/** 累加一条事件到合计（input 含缓存，total 不重复叠加缓存腿） */
function addEvent(totals: UsageEventClassTotals, event: UsageEventClassInput): void {
  const input = Math.max(0, event.input ?? 0);
  const output = Math.max(0, event.output ?? 0);
  totals.requests += 1;
  totals.failed += isUsageEventFailed(event) ? 1 : 0;
  totals.inputTokens += input;
  totals.outputTokens += output;
  totals.cacheReadTokens += Math.max(0, event.cacheRead ?? 0);
  totals.cacheWriteTokens += Math.max(0, event.cacheWrite ?? 0);
  totals.totalTokens += input + output;
}

/**
 * 按用途与归类聚合用量事件
 *
 * @param events 用量事件
 * @returns 全量、按用途、按归类分组
 */
export function groupUsageByPurpose(
  events: readonly UsageEventClassInput[],
): UsagePurposeGroupResult {
  const total = emptyClassTotals();
  const purposeRows = new Map<string, UsagePurposeGroupRow>();
  const kindRows = new Map<UsageEventKind, UsageKindGroupRow>();
  for (const event of events) {
    const purpose = normalizeUsagePurpose(event.purpose);
    const kind = classifyUsageEventKind(event);
    addEvent(total, event);
    let purposeRow = purposeRows.get(purpose);
    if (!purposeRow) {
      purposeRow = { purpose, kind, ...emptyClassTotals() };
      purposeRows.set(purpose, purposeRow);
    }
    addEvent(purposeRow, event);
    let kindRow = kindRows.get(kind);
    if (!kindRow) {
      kindRow = { kind, ...emptyClassTotals() };
      kindRows.set(kind, kindRow);
    }
    addEvent(kindRow, event);
  }
  return {
    total,
    byPurpose: [...purposeRows.values()],
    byKind: [...kindRows.values()],
  };
}

/** 逻辑去重签名（无 usageKey 时仅识别完全重复） */
function dedupeSignatureOf(event: UsageEventClassInput): string {
  return [
    event.at,
    event.modelId ?? '',
    normalizeUsagePurpose(event.purpose),
    event.background === true ? '1' : '0',
    event.input ?? 0,
    event.output ?? 0,
    event.cacheRead ?? 0,
    event.cacheWrite ?? 0,
    event.errorMessage ?? '',
  ].join('\u0000');
}

/**
 * 用量事件逻辑去重
 *
 * - 有 usageKey：同键保留首条（与入账账本同语义）；
 * - 无 usageKey：仅剔除签名完全一致的事件，旧形态不同时刻仍按次数统计。
 *
 * @param events 用量事件（不改动入参）
 * @returns 去重后的事件（保持原顺序）
 */
export function dedupeUsageEvents<T extends UsageEventClassInput>(
  events: readonly T[],
): T[] {
  const seenKeys = new Set<string>();
  const seenSignatures = new Set<string>();
  const result: T[] = [];
  for (const event of events) {
    const usageKey = typeof event.usageKey === 'string' ? event.usageKey.trim() : '';
    if (usageKey) {
      if (seenKeys.has(usageKey)) {
        continue;
      }
      seenKeys.add(usageKey);
      result.push(event);
      continue;
    }
    const signature = dedupeSignatureOf(event);
    if (seenSignatures.has(signature)) {
      continue;
    }
    seenSignatures.add(signature);
    result.push(event);
  }
  return result;
}
