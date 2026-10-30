/**
 * 引擎结果合并
 * 多关键词扇出结果的归集、错误收集与 url 去重
 */
import type { EngineSearchOutcome } from '../../websearch/engine';
import type { SearchResultItem } from '../../websearch/providers/types';

// 扇出结果归集产物
export interface MergedEngineResults {
  // 全部成功结果
  results: SearchResultItem[];
  // 失败关键词的错误消息
  errors: string[];
  // 有产出的源 ID（保序去重）
  providerIds: string[];
}

// 合并多关键词的扇出结果（单关键词失败不阻塞其余）
export function mergeEngineOutcomes(
  settled: PromiseSettledResult<EngineSearchOutcome>[],
): MergedEngineResults {
  const results: SearchResultItem[] = [];
  const errors: string[] = [];
  const providerIds: string[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      results.push(...item.value.results);
      if (!providerIds.includes(item.value.providerId)) {
        providerIds.push(item.value.providerId);
      }
    } else {
      errors.push(item.reason instanceof Error ? item.reason.message : String(item.reason));
    }
  }
  return { results, errors, providerIds };
}

// 按归一化 url 去重（小写精确匹配，保留首个）
export function dedupeEngineResults(results: SearchResultItem[]): SearchResultItem[] {
  const seen = new Set<string>();
  return results.filter((item) => {
    const key = item.url.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
