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
  /** 隐藏标记：占同名键但不参与注入/展示 */
  hide?: boolean;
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
  /** 预过滤丢弃条目（filter 态；无条目时字段缺省） */
  filtered?: DiscoveredItem[];
  /** 等效遮挡条目（equivalent 态；无条目时字段缺省） */
  equivalentShadowed?: DiscoveredItem[];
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

/** 构造同名去重键 */
function dedupeKey(item: DiscoveredItem): string {
  return `${item.kind}\u0000${item.name.toLowerCase()}`;
}

/**
 * 去重发现项
 *
 * @param items 发现项
 * @param options 优先级覆盖与四态遮蔽判定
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
  const filtered: DiscoveredItem[] = [];
  const disabled: DiscoveredItem[] = [];
  const suppressed: DiscoveredItem[] = [];
  const equivalentShadowed: DiscoveredItem[] = [];
  const candidates: Array<{
    /** 候选条目 */
    item: DiscoveredItem;
    /** 排序档位 */
    rank: number;
    /** 原始顺序（稳定排序） */
    order: number;
    /** 是否占用同名键但不存活 */
    suppressed: boolean;
  }> = [];

  items.forEach((item, order) => {
    // info filter 命中项当作从未出现：不存活也不占用去重键
    if (options?.filter?.(item) === true) {
      filtered.push(item);
      return;
    }
    // info 停用来源保留登记但不参与同名键竞争，避免遮挡已启用的低优先级来源
    if (options?.isItemDisabled?.(item) === true) {
      disabled.push(item);
      return;
    }
    // info suppress 条目仍占用同名键，但后续不进入存活列表
    const isSuppressed = options?.suppress?.(item) === true;
    if (isSuppressed) {
      suppressed.push(item);
    }
    candidates.push({
      item,
      rank: resolveItemRank(item, priority),
      order,
      suppressed: isSuppressed,
    });
  });

  // info 全局按优先级裁决，保证 suppress/等效判定与同名键口径一致
  candidates.sort((left, right) => left.rank - right.rank || left.order - right.order);
  const keyOwners = new Map<string, DiscoveredItem>();
  const droppedByKey = new Map<string, DiscoveredItem[]>();
  const kept: DiscoveredItem[] = [];
  const equivalent = options?.equivalent;

  /** 记录同级键被覆盖条目 */
  const recordDrop = (winner: DiscoveredItem, dropped: DiscoveredItem): void => {
    const key = dedupeKey(winner);
    const list = droppedByKey.get(key) ?? [];
    list.push(dropped);
    droppedByKey.set(key, list);
  };

  for (const candidate of candidates) {
    const key = dedupeKey(candidate.item);
    // info suppress 条目占键但不存活，也不参与等价遮蔽
    if (candidate.suppressed) {
      if (!keyOwners.has(key)) {
        keyOwners.set(key, candidate.item);
      }
      continue;
    }
    const owner = keyOwners.get(key);
    if (owner) {
      recordDrop(owner, candidate.item);
      continue;
    }
    keyOwners.set(key, candidate.item);
    // info equivalent 态：不同键但语义相同，只保留优先级最高者
    if (equivalent) {
      const survivor = kept.find((existing) => equivalent(existing, candidate.item) === true);
      if (survivor) {
        equivalentShadowed.push(candidate.item);
        recordDrop(survivor, candidate.item);
        continue;
      }
    }
    kept.push(candidate.item);
  }

  const duplicates: DedupDuplicate[] = [];
  for (const [key, dropped] of droppedByKey) {
    const owner = keyOwners.get(key);
    if (!owner || dropped.length === 0) {
      continue;
    }
    duplicates.push({
      kind: owner.kind,
      name: owner.name,
      kept: owner,
      dropped,
    });
  }

  kept.sort(
    (left, right) =>
      left.kind.localeCompare(right.kind) ||
      left.name.localeCompare(right.name) ||
      resolveItemRank(left, priority) - resolveItemRank(right, priority),
  );
  return {
    items: kept,
    disabled,
    suppressed,
    duplicates,
    ...(filtered.length > 0 ? { filtered } : {}),
    ...(equivalentShadowed.length > 0 ? { equivalentShadowed } : {}),
  };
}

/** 归一化路径（跨平台分隔符与大小写），用于等效判定 */
export function normalizeDiscoveredPath(value: string): string {
  return value.replaceAll('\\', '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 默认等效判定：同一真实文件/目录视为同一能力（跨来源别名） */
export function isEquivalentDiscoveredItem(
  left: DiscoveredItem,
  right: DiscoveredItem,
): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  return normalizeDiscoveredPath(left.path) === normalizeDiscoveredPath(right.path);
}
