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

/** 去重选项 */
export interface DedupeOptions {
  /** 来源优先级覆盖 */
  priority?: Partial<Record<EcosystemSource, number>>;
  /** 停用条目判定：命中项保留登记但不占用同名键 */
  isItemDisabled?: (item: DiscoveredItem) => boolean;
  /** 预过滤：返回 false 的条目在去重前丢弃，不占键（filter 态） */
  filter?: (item: DiscoveredItem) => boolean;
  /** 抑制：命中项保留同名键但不出现在结果中（suppress 态） */
  suppress?: (item: DiscoveredItem) => boolean;
  /** 等效判定：不同键但语义相同的条目只保留最高优先级者（equivalent 态） */
  equivalent?: (left: DiscoveredItem, right: DiscoveredItem) => boolean;
}

/** 去重结论 */
export interface DedupResult {
  /** 保留项（来源优先级降序、同类同名唯一） */
  items: DiscoveredItem[];
  /** 停用来源条目（不占键，供面板排查） */
  disabled: DiscoveredItem[];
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
  /** 预过滤丢弃条目（filter 态；无条目时字段缺省） */
  filtered?: DiscoveredItem[];
  /** 被抑制条目（suppress 态；无条目时字段缺省） */
  suppressed?: DiscoveredItem[];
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
  const filtered: DiscoveredItem[] = [];
  const disabled: DiscoveredItem[] = [];
  const suppressed: DiscoveredItem[] = [];
  const equivalentShadowed: DiscoveredItem[] = [];
  const candidates: Array<{
    item: DiscoveredItem;
    rank: number;
    order: number;
    suppressed: boolean;
  }> = [];

  items.forEach((item, order) => {
    // info filter 态：去重前丢弃且不占键，避免遮挡任何已启用条目
    if (options?.filter && options.filter(item) === false) {
      filtered.push(item);
      return;
    }
    // info 停用来源保留登记但不参与同名键竞争，避免遮挡已启用的低优先级来源
    if (options?.isItemDisabled?.(item) === true) {
      disabled.push(item);
      return;
    }
    // info suppress 态：仍参与同名键裁决，但不出现在结果中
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
  const seenKeys = new Set<string>();
  const keyOwners = new Map<string, DiscoveredItem>();
  const droppedByKey = new Map<string, DiscoveredItem[]>();
  const kept: DiscoveredItem[] = [];
  const equivalent = options?.equivalent;
  for (const candidate of candidates) {
    const key = `${candidate.item.kind}\u0000${candidate.item.name.toLowerCase()}`;
    if (candidate.suppressed) {
      seenKeys.add(key);
      if (!keyOwners.has(key)) {
        keyOwners.set(key, candidate.item);
      }
      continue;
    }
    if (seenKeys.has(key)) {
      const owner = keyOwners.get(key);
      if (owner) {
        const dropped = droppedByKey.get(key) ?? [];
        dropped.push(candidate.item);
        droppedByKey.set(key, dropped);
      }
      continue;
    }
    seenKeys.add(key);
    keyOwners.set(key, candidate.item);
    // info equivalent 态：不同键但语义相同，只保留优先级最高者
    if (equivalent && kept.some((existing) => equivalent(existing, candidate.item))) {
      equivalentShadowed.push(candidate.item);
      continue;
    }
    kept.push(candidate.item);
  }

  const duplicates: DedupResult['duplicates'] = [];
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
    duplicates,
    ...(filtered.length > 0 ? { filtered } : {}),
    ...(suppressed.length > 0 ? { suppressed } : {}),
    ...(equivalentShadowed.length > 0 ? { equivalentShadowed } : {}),
  };
}

// info 归一化路径（跨平台分隔符与大小写），用于等效判定
export function normalizeDiscoveredPath(value: string): string {
  return value.replaceAll('\\', '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase();
}

// info 默认等效判定：同一真实文件/目录视为同一能力（跨来源别名）
export function isEquivalentDiscoveredItem(
  left: DiscoveredItem,
  right: DiscoveredItem,
): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  return normalizeDiscoveredPath(left.path) === normalizeDiscoveredPath(right.path);
}
