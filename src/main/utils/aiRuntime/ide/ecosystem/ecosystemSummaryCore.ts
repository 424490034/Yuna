/**
 * 生态发现摘要统计：条目总数、类型、来源与 provider 计数。
 */
import type { EcosystemItem } from './ecosystemScanCore';

/** 发现摘要 */
export interface EcosystemDiscoverySummary {
  /** 条目总数 */
  total: number;
  /** 按类型计数 */
  byKind: Record<string, number>;
  /** 按来源计数 */
  bySource: Record<string, number>;
  /** 按 provider 计数（技能条目） */
  byProvider: Record<string, number>;
}

/**
 * 统计快照摘要
 *
 * @param items 去重后的条目
 * @returns 来源与类型计数
 */
export function buildEcosystemSummary(
  items: readonly EcosystemItem[],
): EcosystemDiscoverySummary {
  const byKind: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  const byProvider: Record<string, number> = {};
  for (const item of items) {
    byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
    bySource[item.source] = (bySource[item.source] ?? 0) + 1;
    if (item.provider) {
      byProvider[item.provider] = (byProvider[item.provider] ?? 0) + 1;
    }
  }
  return { total: items.length, byKind, bySource, byProvider };
}
