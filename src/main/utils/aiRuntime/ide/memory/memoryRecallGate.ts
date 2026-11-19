/**
 * memoryRecallGate — 记忆召回门控接线层
 * 把精选后的正文条目换算为「相关度 × 可信度」，再按可信阈值、条数与 token 预算裁剪；
 * 低可信条目在此被过滤并记录日志，确保不可靠记忆不会进入模型上下文。
 */

import { aiLogger } from '../../../logger';
import { estimateMemoryEntryTokens } from './recallBudgetCore';
import {
  selectRecallItems,
  taskRelevanceScore,
  type RecallItem,
} from './recallGateCore';
import {
  shouldEvictLowTrust,
  trustWeight,
} from './memoryTrustCore';
import { scoreMemoryCandidate, truncateMemoryBody, type RelevantMemoryEntry } from './relevantMemoryCore';
import type { RecallCandidate } from './recallSelectCore';

/** 默认最低可信度（低于该值不参与召回） */
export const MEMORY_RECALL_MIN_TRUST = 0.2;

/** 默认最低任务相关性（低于该值的条目视为与当前任务无关，不注入上下文） */
export const MEMORY_RECALL_MIN_RELEVANCE = 0.15;

/** 默认可信度回退（候选缺失时按来源默认层 STATED/unknown 折算） */
const FALLBACK_TRUST = 0.8;

/** 单日毫秒数（新鲜度换算） */
const DAY_MS = 86_400_000;

/** 召回门控入参 */
export interface MemoryRecallGateInput {
  /** 精选后的正文条目（保持精选顺序） */
  entries: readonly RelevantMemoryEntry[];
  /** 全量候选（可信度与打分数据源） */
  candidates: readonly RecallCandidate[];
  /** 当前查询（关键词相关度） */
  query: string;
  /** 条数上限 */
  maxItems: number;
  /** token 预算 */
  maxTokens: number;
  /** 最低可信度（缺省 0.2） */
  minTrust?: number;
  /** 最低任务相关性（缺省 0.15） */
  minRelevance?: number;
  /** 时间源（毫秒） */
  now?: number;
  /** 日志标签（主记忆与子代理记忆区分） */
  label?: string;
}

/** 召回门控结论 */
export interface MemoryRecallGateOutcome {
  /** 通过门控的正文条目（按综合分降序） */
  entries: RelevantMemoryEntry[];
  /** 因可信度被过滤的条目名 */
  filteredByTrust: string[];
  /** 因任务相关性过低被过滤的条目名 */
  filteredByRelevance: string[];
  /** 因条数被截断的条目名 */
  truncatedByCount: string[];
  /** 因 token 预算被截断的条目名 */
  truncatedByBudget: string[];
}

/** 查询关键词切分（与启发式打分口径一致） */
function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\w\u4e00-\u9fa5]+/)
    .filter((token) => token.length > 1);
}

/**
 * 应用召回门控
 *
 * @param input 精选条目与配额参数
 * @returns 门控后的条目与过滤/截断明细
 */
export function applyMemoryRecallGate(
  input: MemoryRecallGateInput,
): MemoryRecallGateOutcome {
  const now = input.now ?? Date.now();
  const tokens = queryTokens(input.query);
  const candidateByName = new Map(
    input.candidates.map((candidate) => [candidate.filename, candidate]),
  );
  // info 逐条换算相关度与可信度；候选缺失时按默认可信层折算，保持召回可用
  const scored = input.entries.map((entry, index) => {
    const candidate = candidateByName.get(entry.name);
    const ageDays = candidate ? Math.max(0, (now - candidate.mtimeMs) / DAY_MS) : 0;
    const trustTier = candidate?.trustTier ?? 'STATED';
    const veracity = candidate?.veracity ?? 'unknown';
    const evicted = shouldEvictLowTrust(trustTier, veracity, ageDays);
    const rawScore = candidate
      ? scoreMemoryCandidate({
          query: input.query,
          name: candidate.filename,
          type: candidate.type,
          ageDays,
          keywordHits: tokens.filter((token) =>
            candidate.description.toLowerCase().includes(token),
          ).length,
          // info 相关度只取基础分：可信度在门控中以独立乘子参与，避免重复加权
          trustTier: 'STATED',
          veracity: 'true',
          ...(candidate.useCount !== undefined ? { useCount: candidate.useCount } : {}),
          ...(candidate.lastUsedAtMs !== undefined
            ? { lastUsedAtMs: candidate.lastUsedAtMs }
            : {}),
          nowMs: now,
        })
      : 0;
    return {
      entry,
      rawScore,
      trust: evicted ? 0 : candidate ? trustWeight(trustTier, veracity) : FALLBACK_TRUST,
      index,
    };
  });
  const maxScore = scored.reduce((max, item) => Math.max(max, item.rawScore), 0);
  // info 相关度归一：有分值按最大值归一到 0~1；全零时按精选顺序递减，保留既有排序意图
  const items: RecallItem[] = scored.map((item) => {
    const candidate = candidateByName.get(item.entry.name);
    // info 任务相关性只看描述与正文的词面重合：与当前任务无关的条目不应占用注入预算
    const taskRelevance = taskRelevanceScore(
      input.query,
      `${candidate?.description ?? ''}\n${item.entry.content}`,
    );
    return {
      id: item.entry.name,
      text: item.entry.content,
      relevance:
        maxScore > 0
          ? Math.min(1, item.rawScore / maxScore)
          : (scored.length - item.index) / scored.length,
      taskRelevance,
      trust: item.trust,
      tokens: estimateMemoryEntryTokens(
        item.entry,
        item.index + 1,
        truncateMemoryBody(item.entry.content),
      ),
    };
  });
  const result = selectRecallItems(items, {
    maxItems: input.maxItems,
    maxTokens: input.maxTokens,
    minTrust: input.minTrust ?? MEMORY_RECALL_MIN_TRUST,
    minRelevance: input.minRelevance ?? MEMORY_RECALL_MIN_RELEVANCE,
  });
  // info 可观测性：过滤/截断明细落日志，避免低可信/低相关记忆被静默注入
  if (
    result.filteredByTrust.length > 0 ||
    result.filteredByRelevance.length > 0 ||
    result.truncatedByCount.length > 0 ||
    result.truncatedByBudget.length > 0
  ) {
    aiLogger.info(
      `[ide-agent] 记忆召回门控: label=${input.label ?? 'Relevant memories'}, ` +
        `kept=${result.selected.length}/${input.entries.length}, ` +
        `trustFiltered=${result.filteredByTrust.join(',') || '-'}, ` +
        `relevanceFiltered=${result.filteredByRelevance.join(',') || '-'}, ` +
        `countTruncated=${result.truncatedByCount.join(',') || '-'}, ` +
        `budgetTruncated=${result.truncatedByBudget.join(',') || '-'}`,
    );
  }
  const entryByName = new Map(input.entries.map((entry) => [entry.name, entry]));
  const selectedEntries: RelevantMemoryEntry[] = [];
  for (const item of result.selected) {
    const entry = entryByName.get(item.id);
    if (entry) {
      selectedEntries.push(entry);
    }
  }
  return {
    entries: selectedEntries,
    filteredByTrust: result.filteredByTrust,
    filteredByRelevance: result.filteredByRelevance,
    truncatedByCount: result.truncatedByCount,
    truncatedByBudget: result.truncatedByBudget,
  };
}
