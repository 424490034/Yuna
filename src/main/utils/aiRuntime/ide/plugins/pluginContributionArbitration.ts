/**
 * pluginContributionArbitration — 插件贡献冲突裁决（纯函数）
 *
 * 口径：
 * - 项目域优先于用户域；同域保持扫描顺序，先到先得；
 * - 不同贡献类型互不遮蔽，空键条目全部保留；
 * - 被遮蔽条目完整记录，供面板与诊断排查。
 */

/** 贡献类型（技能/代理共用技能面但保留独立键空间） */
export type PluginContributionType =
  | 'skill'
  | 'agent'
  | 'command'
  | 'mcp'
  | 'lsp'
  | 'hook'
  | 'tool'
  | 'setting';

/** 贡献来源域 */
export type PluginContributionScope = 'user' | 'project';

/** 单条候选贡献 */
export interface PluginContributionCandidate<T> {
  /** 贡献内容 */
  item: T;
  /** 冲突键（空串表示不参与裁决） */
  key: string;
  /** 贡献类型 */
  type: PluginContributionType;
  /** 来源域 */
  scope: PluginContributionScope;
  /** 插件展示名 */
  pluginName: string;
  /** 贡献键（scope:installDir） */
  pluginId: string;
}

/** 冲突来源描述 */
export interface PluginContributionOrigin {
  /** 插件展示名 */
  pluginName: string;
  /** 贡献键 */
  pluginId: string;
  /** 来源域 */
  scope: PluginContributionScope;
}

/** 单条冲突记录 */
export interface PluginContributionConflict {
  /** 贡献类型 */
  type: PluginContributionType;
  /** 冲突键 */
  key: string;
  /** 存活来源 */
  kept: PluginContributionOrigin;
  /** 被遮蔽来源 */
  dropped: PluginContributionOrigin[];
}

/** 裁决结果 */
export interface PluginContributionArbitrationResult<T> {
  /** 存活贡献（项目域在前，同域保持扫描顺序） */
  items: T[];
  /** 冲突记录 */
  conflicts: PluginContributionConflict[];
}

/** 来源域优先级（数值越小越优先） */
const SCOPE_PRIORITY: Readonly<Record<PluginContributionScope, number>> = Object.freeze({
  project: 0,
  user: 1,
});

/** 构造冲突键（类型 + 归一化键，空键返回 null） */
function resolveConflictKey(type: PluginContributionType, key: string): string | null {
  const normalized = key.trim().toLowerCase();
  return normalized ? `${type}\u0000${normalized}` : null;
}

/**
 * 裁决插件贡献冲突。
 * @param candidates 候选贡献（输入顺序用于同优先级决胜）
 * @returns 存活贡献与冲突记录
 */
export function arbitratePluginContributions<T>(
  candidates: readonly PluginContributionCandidate<T>[],
): PluginContributionArbitrationResult<T> {
  const ordered = candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort(
      (left, right) =>
        SCOPE_PRIORITY[left.candidate.scope] - SCOPE_PRIORITY[right.candidate.scope] ||
        left.index - right.index,
    );
  const keyed = new Map<string, PluginContributionCandidate<T>>();
  const conflictsByKey = new Map<string, PluginContributionConflict>();
  const unkeyed: T[] = [];
  for (const { candidate } of ordered) {
    const key = resolveConflictKey(candidate.type, candidate.key);
    if (!key) {
      unkeyed.push(candidate.item);
      continue;
    }
    const owner = keyed.get(key);
    if (!owner) {
      keyed.set(key, candidate);
      continue;
    }
    const conflict = conflictsByKey.get(key) ?? {
      type: candidate.type,
      key: candidate.key,
      kept: { pluginName: owner.pluginName, pluginId: owner.pluginId, scope: owner.scope },
      dropped: [],
    };
    conflict.dropped.push({
      pluginName: candidate.pluginName,
      pluginId: candidate.pluginId,
      scope: candidate.scope,
    });
    conflictsByKey.set(key, conflict);
  }
  return {
    items: [...keyed.values()].map((candidate) => candidate.item).concat(unkeyed),
    conflicts: [...conflictsByKey.values()],
  };
}
