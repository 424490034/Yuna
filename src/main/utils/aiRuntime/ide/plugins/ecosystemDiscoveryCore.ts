/**
 * 生态发现与去重
 *
 * 口径：
 * - 从多来源（内置 / 插件 / 用户 / 项目）发现技能、命令、代理、插件；
 * - 同名同类型只保留优先级最高者，被覆盖项全部记录（不静默丢弃）；
 * - 默认优先级：项目 > 用户 > 插件 > 内置。
 */

import { resolveSkillProviderPriority } from '../../../../../shared/ide/skillProviders';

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
  /** 细粒度来源 provider（技能条目；用于来源启停与冲突裁决） */
  provider?: string;
}

/** 去重选项（四态遮蔽：filter / suppress / isItemDisabled / equivalent） */
export interface DedupeOptions {
  /** 来源优先级覆盖 */
  priority?: Partial<Record<EcosystemSource, number>>;
  /** 去重前完全剔除：命中项既不存活也不占用同名键 */
  filter?: (item: DiscoveredItem) => boolean;
  /** 剔除但占用同名键：不存活，也不参与等价遮蔽 */
  suppress?: (item: DiscoveredItem) => boolean;
  /** 停用条目判定：命中项保留登记但不占用同名键 */
  isItemDisabled?: (item: DiscoveredItem) => boolean;
  /** 跨键等价判定：不同名称视为同一资源，先到者存活 */
  equivalent?: (left: DiscoveredItem, right: DiscoveredItem) => boolean;
}

/** 覆盖记录 */
export interface DedupDuplicate {
  /** 类型 */
  kind: EcosystemItemKind;
  /** 名称 */
  name: string;
  /** 占用键的条目（可能已被 suppress，不在结果中） */
  kept: DiscoveredItem;
  /** 被覆盖项 */
  dropped: DiscoveredItem[];
}

/** 去重结论 */
export interface DedupResult {
  /** 保留项（来源优先级降序、同类同名唯一） */
  items: DiscoveredItem[];
  /** 停用来源条目（不占键，供面板排查） */
  disabled: DiscoveredItem[];
  /** 被 suppress 的条目（占键但不存活） */
  suppressed: DiscoveredItem[];
  /** 覆盖记录 */
  duplicates: DedupDuplicate[];
}

/** 默认来源优先级（数值越小优先级越高） */
export const DEFAULT_SOURCE_PRIORITY: Readonly<Record<EcosystemSource, number>> = Object.freeze({
  project: 0,
  user: 1,
  plugin: 2,
  builtin: 3,
});

/**
 * 发现项排序档位：技能按 provider 优先级（与注入侧同口径），其余按来源优先级。
 * 未携带 provider 的条目落在来源档，保证既有命令/代理排序不变。
 */
function resolveItemRank(
  item: DiscoveredItem,
  priority: Record<EcosystemSource, number>,
): number {
  if (item.kind === 'skill' && item.provider) {
    return resolveSkillProviderPriority(item.provider);
  }
  return 100 + (priority[item.source] ?? 99);
}

/**
 * 去重发现项
 *
 * @param items 发现项
 * @param options 优先级覆盖与停用判定
 * @returns 去重结论
 */
export function dedupeDiscoveredItems(
  items: readonly DiscoveredItem[],
  options?: DedupeOptions,
): DedupResult {
  const priority: Record<EcosystemSource, number> = {
    ...DEFAULT_SOURCE_PRIORITY,
    ...(options?.priority ?? {}),
  };
  const dedupeKey = (item: DiscoveredItem): string =>
    `${item.kind}\u0000${item.name.toLowerCase()}`;
  const disabled: DiscoveredItem[] = [];
  const suppressed: DiscoveredItem[] = [];
  const active: DiscoveredItem[] = [];
  for (const item of items) {
    // info filter 命中的条目当作从未出现：不存活也不占用去重键
    if (options?.filter?.(item) === true) {
      continue;
    }
    // info 停用来源保留登记但不参与同名键竞争，避免遮挡已启用的低优先级来源
    if (options?.isItemDisabled?.(item) === true) {
      disabled.push(item);
      continue;
    }
    active.push(item);
  }
  // info 先按优先级稳定排序，保证高优先级条目先占用去重键
  active.sort(
    (left, right) => resolveItemRank(left, priority) - resolveItemRank(right, priority),
  );

  const claimants = new Map<string, DiscoveredItem>();
  const kept: DiscoveredItem[] = [];
  const duplicateMap = new Map<string, DedupDuplicate>();
  const recordDrop = (winner: DiscoveredItem, dropped: DiscoveredItem): void => {
    const id = dedupeKey(winner);
    const existing = duplicateMap.get(id);
    if (existing) {
      existing.dropped.push(dropped);
      return;
    }
    duplicateMap.set(id, {
      kind: winner.kind,
      name: winner.name,
      kept: winner,
      dropped: [dropped],
    });
  };

  for (const item of active) {
    const key = dedupeKey(item);
    // info suppress 条目占用同名键，但不存活、也不参与等价遮蔽
    if (options?.suppress?.(item) === true) {
      suppressed.push(item);
      if (!claimants.has(key)) {
        claimants.set(key, item);
      }
      continue;
    }
    const claimant = claimants.get(key);
    if (claimant) {
      recordDrop(claimant, item);
      continue;
    }
    const equivalentSurvivor = options?.equivalent
      ? kept.find((existing) => options.equivalent?.(existing, item) === true)
      : undefined;
    if (equivalentSurvivor) {
      recordDrop(equivalentSurvivor, item);
      continue;
    }
    claimants.set(key, item);
    kept.push(item);
  }

  kept.sort(
    (left, right) =>
      left.kind.localeCompare(right.kind) ||
      left.name.localeCompare(right.name) ||
      resolveItemRank(left, priority) - resolveItemRank(right, priority),
  );
  return { items: kept, disabled, suppressed, duplicates: [...duplicateMap.values()] };
}
