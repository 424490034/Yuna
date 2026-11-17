/**
 * 引擎结果合并
 * 多关键词扇出结果的归集、错误收集与 url 去重
 */
import type { EngineSearchOutcome, ProviderFailureRecord } from '../../websearch/engine';
import type { SearchResultItem } from '../../websearch/providers/types';

// 扇出结果归集产物
export interface MergedEngineResults {
  // 全部成功结果
  results: SearchResultItem[];
  // 失败关键词的错误消息
  errors: string[];
  // 有产出的源 ID（保序去重）
  providerIds: string[];
  // 失败源详情（含部分成功前的降级源）
  failures: ProviderFailureRecord[];
}

// 合并多关键词的扇出结果（单关键词失败不阻塞其余）
export function mergeEngineOutcomes(
  settled: PromiseSettledResult<EngineSearchOutcome>[],
): MergedEngineResults {
  const results: SearchResultItem[] = [];
  const errors: string[] = [];
  const providerIds: string[] = [];
  const failures: ProviderFailureRecord[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      results.push(...item.value.results);
      failures.push(...item.value.failures);
      if (!providerIds.includes(item.value.providerId)) {
        providerIds.push(item.value.providerId);
      }
    } else {
      const message = item.reason instanceof Error ? item.reason.message : String(item.reason);
      errors.push(message);
      // info 引擎聚合错误携带逐源失败记录，优先透传
      const carried = (item.reason as { failures?: unknown } | null)?.failures;
      if (Array.isArray(carried) && carried.length > 0) {
        for (const failure of carried as ProviderFailureRecord[]) {
          if (typeof failure?.providerId === 'string' && typeof failure?.message === 'string') {
            failures.push(failure);
          }
        }
      } else {
        failures.push({ providerId: 'engine', message });
      }
    }
  }
  return { results, errors, providerIds, failures };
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
