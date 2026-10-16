/**
 * recallSelectCore — 记忆召回精选编排纯核心（无 IO）
 * 语义：LLM 精选优先（可用且未熔断时）→ 失败/超时/显式空/过滤后空 → 启发式打分兜底；
 * 召回与模型可用性解耦（无辅助模型配置时直接启发式，仅记忆域未初始化才零召回）。
 */

import { scoreMemoryCandidate } from './relevantMemoryCore';
import type { MemoryType } from './memoryTypesCore';
import type { TrustTier, Veracity } from './memoryTrustCore';

/** 单日毫秒数（新鲜度换算） */
const DAY_MS = 86_400_000;

/** 召回候选（扫描结果投影；打分与精选的输入视图） */
export interface RecallCandidate {
  filename: string;
  description: string;
  type: MemoryType;
  title?: string | null;
  mtimeMs: number;
  trustTier?: TrustTier;
  veracity?: Veracity;
}

/** 精选来源（llm=辅助模型精选；heuristic=启发式打分兜底） */
export type RecallSelectionSource = 'llm' | 'heuristic';

/** 精选结果 */
export interface RecallSelection {
  selected: string[];
  source: RecallSelectionSource;
}

/** LLM 精选函数签名（null 表示失败/超时；空数组表示显式无相关） */
export type RecallLlmSelector = (
  candidates: RecallCandidate[],
) => Promise<string[] | null>;

/** LLM 精选熔断器契约（(dir|model) 粒度；冷却期内不再尝试 LLM） */
export interface RecallLlmBreaker {
  shouldAttempt: (key: string, now: number) => boolean;
  markFailure: (key: string, now: number) => void;
  markSuccess: (key: string) => void;
}

/**
 * 创建 LLM 精选熔断器：失败后按 key 冷却 cooldownMs，期间直接走启发式；
 * 成功即清除冷却（防慢/坏辅助模型反复付超时等待）
 */
export function createRecallLlmBreaker(cooldownMs: number): RecallLlmBreaker {
  const cooldownUntilByKey = new Map<string, number>();
  return {
    shouldAttempt(key, now) {
      const until = cooldownUntilByKey.get(key);
      return until === undefined || now >= until;
    },
    markFailure(key, now) {
      cooldownUntilByKey.set(key, now + cooldownMs);
    },
    markSuccess(key) {
      cooldownUntilByKey.delete(key);
    },
  };
}

/**
 * 启发式精选（确定性）：过滤低信度淘汰项，按分数降序、文件名升序稳定排序，截取前 topK
 * （与既有启发式兜底语义一致：关键词重合 + 文件名重合 + 类型权重 + Weibull 新鲜度）
 */
export function selectHeuristically(
  candidates: RecallCandidate[],
  query: string,
  topK: number,
  now: number,
): string[] {
  const queryTokens = query
    .toLowerCase()
    .split(/[^\w\u4e00-\u9fa5]+/)
    .filter((t) => t.length > 1);
  return candidates
    .map((c) => ({
      filename: c.filename,
      score: scoreMemoryCandidate({
        query,
        name: c.filename,
        type: c.type,
        ageDays: Math.max(0, (now - c.mtimeMs) / DAY_MS),
        keywordHits: queryTokens.filter((t) =>
          c.description.toLowerCase().includes(t),
        ).length,
        trustTier: c.trustTier,
        veracity: c.veracity,
      }),
    }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.filename.localeCompare(b.filename))
    .slice(0, topK)
    .map((s) => s.filename);
}

/** 精选编排入参（对象入参收口） */
export interface DecideRecallSelectionInput {
  candidates: RecallCandidate[];
  query: string;
  topK: number;
  breaker: RecallLlmBreaker;
  breakerKey: string;
  /** LLM 精选实现；null 表示不可用（未配置辅助模型）直接启发式 */
  llmSelect: RecallLlmSelector | null;
  now: number;
}

/**
 * 记忆精选编排：LLM 优先（熔断放行时）→ 失败/超时/显式空/过滤后空 → 启发式兜底
 * 异常一律不外抛（召回永不阻断本轮装配）
 */
export async function decideRecallSelection(
  input: DecideRecallSelectionInput,
): Promise<RecallSelection> {
  const { candidates, query, topK, breaker, breakerKey, llmSelect, now } = input;
  if (llmSelect && breaker.shouldAttempt(breakerKey, now)) {
    let llmFiles: string[] | null = null;
    try {
      llmFiles = await llmSelect(candidates);
    } catch {
      llmFiles = null;
    }
    if (llmFiles !== null) {
      breaker.markSuccess(breakerKey);
      const known = new Set(candidates.map((c) => c.filename));
      const selected = llmFiles.filter((f) => known.has(f)).slice(0, topK);
      if (selected.length > 0) {
        return { selected, source: 'llm' };
      }
    } else {
      breaker.markFailure(breakerKey, now);
    }
  }
  return {
    selected: selectHeuristically(candidates, query, topK, now),
    source: 'heuristic',
  };
}
