/**
 * 生态发现与去重
 *
 * 口径：
 * - 从多来源（内置 / 插件 / 用户 / 项目）发现技能、命令、代理、插件；
 * - 同名同类型只保留优先级最高者，被覆盖项全部记录（不静默丢弃）；
 * - 默认优先级：项目 > 用户 > 插件 > 内置。
 */

/** 生态来源 */
export type EcosystemSource = 'builtin' | 'plugin' | 'user' | 'project';

/** 发现项类型 */
export type EcosystemItemKind = 'skill' | 'command' | 'agent' | 'plugin';

/** 发现项 */
export interface DiscoveredItem {
  /** 类型 */
  kind: EcosystemItemKind;
  /** 名称（去重键的一部分） */
  name: string;
  /** 来源 */
  source: EcosystemSource;
  /** 路径 */
  path: string;
  /** 版本（可选） */
  version?: string;
}

/** 去重结论 */
export interface DedupResult {
  /** 保留项（来源优先级降序、同类同名唯一） */
  items: DiscoveredItem[];
  /** 覆盖记录 */
  duplicates: Array<{
    /** 类型 */
    kind: EcosystemItemKind;
    /** 名称 */
    name: string;
    /** 保留项 */
    kept: DiscoveredItem;
    /** 被覆盖项 */
    dropped: DiscoveredItem[];
  }>;
}

/** 默认来源优先级（数值越小优先级越高） */
export const DEFAULT_SOURCE_PRIORITY: Readonly<Record<EcosystemSource, number>> = Object.freeze({
  project: 0,
  user: 1,
  plugin: 2,
  builtin: 3,
});

/**
 * 去重发现项
 *
 * @param items 发现项
 * @param options 优先级覆盖
 * @returns 去重结论
 */
export function dedupeDiscoveredItems(
  items: readonly DiscoveredItem[],
  options?: { priority?: Partial<Record<EcosystemSource, number>> },
): DedupResult {
  const priority: Record<EcosystemSource, number> = {
    ...DEFAULT_SOURCE_PRIORITY,
    ...(options?.priority ?? {}),
  };
  const buckets = new Map<string, DiscoveredItem[]>();
  for (const item of items) {
    const key = `${item.kind}\u0000${item.name.toLowerCase()}`;
    const bucket = buckets.get(key) ?? [];
    bucket.push(item);
    buckets.set(key, bucket);
  }

  const kept: DiscoveredItem[] = [];
  const duplicates: DedupResult['duplicates'] = [];
  for (const bucket of buckets.values()) {
    const ranked = [...bucket].sort(
      (left, right) => (priority[left.source] ?? 99) - (priority[right.source] ?? 99),
    );
    const winner = ranked[0];
    kept.push(winner);
    if (ranked.length > 1) {
      duplicates.push({
        kind: winner.kind,
        name: winner.name,
        kept: winner,
        dropped: ranked.slice(1),
      });
    }
  }

  kept.sort(
    (left, right) =>
      left.kind.localeCompare(right.kind) ||
      left.name.localeCompare(right.name) ||
      (priority[left.source] ?? 99) - (priority[right.source] ?? 99),
  );
  return { items: kept, duplicates };
}
