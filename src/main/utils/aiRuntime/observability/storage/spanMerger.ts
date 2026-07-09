// info spanMerger — span 合并工具
// info 按 id 去重，overrides（更新的副本）优先
// info 用于 flush 时合并磁盘历史 span + 内存实时 span
// info 对齐 cherry-studio storage/TraceStorageService.ts 中同名函数

import type { SpanEntity } from '../traceCore/types/config';

// info 合并 spans — 按 id 去重，overrides（更新的副本）优先
// info 后写入的副本覆盖先写入的同 id span，保留所有唯一 id
export function mergeSpansById(base: SpanEntity[], overrides: SpanEntity[]): SpanEntity[] {
  const byId = new Map<string, SpanEntity>();
  for (const span of base) byId.set(span.id, span);
  for (const span of overrides) byId.set(span.id, span);
  return Array.from(byId.values());
}
