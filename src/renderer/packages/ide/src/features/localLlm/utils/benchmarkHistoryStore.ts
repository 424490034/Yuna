/**
 * 速度测试历史记录（本地持久化，最多保留 30 条）。
 */
import type { LocalLlmBenchmarkResult } from '../../../../../../../shared/localLlm/contracts';

// 一条测速历史
export interface BenchmarkHistoryItem {
  id: string;
  modelId: string;
  at: number;
  medianTokensPerSecond: number | null;
  medianElapsedMs: number;
}

// 历史上限
export const MAX_BENCHMARK_HISTORY = 30;

// 存储键
const STORAGE_KEY = 'local-llm-benchmark-history-v1';

// 读取历史（最新在前）
export function readBenchmarkHistory(): BenchmarkHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is BenchmarkHistoryItem =>
        Boolean(item) && typeof (item as BenchmarkHistoryItem).modelId === 'string',
    );
  } catch {
    return [];
  }
}

// 追加一次测试结果，返回最新历史
export function appendBenchmarkHistory(
  modelId: string,
  result: LocalLlmBenchmarkResult,
  now = Date.now(),
): BenchmarkHistoryItem[] {
  const current = readBenchmarkHistory();
  const next: BenchmarkHistoryItem[] = [
    {
      id: `${now}-${modelId}`,
      modelId,
      at: now,
      medianTokensPerSecond: result.medianTokensPerSecond,
      medianElapsedMs: result.medianElapsedMs,
    },
    ...current,
  ].slice(0, MAX_BENCHMARK_HISTORY);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 存储满时忽略持久化，仍返回内存结果
  }
  return next;
}

// 清空历史
export function clearBenchmarkHistory(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 忽略存储异常
  }
}
