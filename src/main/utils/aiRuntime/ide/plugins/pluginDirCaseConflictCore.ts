/**
 * pluginDirCaseConflictCore — 插件目录大小写冲突检测纯逻辑。
 *
 * 背景：Windows 文件系统大小写不敏感，`Foo` 与 `foo` 会落到同一目录；
 * 若扫描/安装不检测，会出现同名不同大小写并存、互相覆盖的问题。
 * 本模块只做字符串归一与分组，不读盘，便于单测覆盖冲突/无冲突/嵌套路径。
 */

/** 冲突解决建议的 i18n key（面板按当前语言渲染） */
export const PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY = 'settings.plugins.caseConflict.suggestion';

/** 插件目录大小写冲突 */
export interface PluginDirCaseConflict {
  /** 归一化键（小写 + 统一分隔符） */
  key: string;
  /** 冲突双方原始目录/路径（保留原始大小写，按首次出现顺序） */
  names: string[];
  /** 解决建议 i18n key */
  suggestionKey: string;
}

/**
 * 归一化目录/路径为大小写不敏感比较键。
 * 分隔符统一为 `/`，逐段转小写；嵌套路径按完整相对路径比较，避免误判不同父目录。
 * @param value 目录名或相对路径
 * @returns 归一化键（空输入返回空串）
 */
export function normalizePluginDirKey(value: string): string {
  return String(value ?? '')
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.toLowerCase())
    .join('/');
}

/**
 * 检测目录/路径集合中的大小写冲突。
 * @param names 目录名或相对路径集合
 * @returns 冲突列表（仅包含真正大小写不同、归一化后相同的分组）
 */
export function detectPluginDirCaseConflicts(names: readonly string[]): PluginDirCaseConflict[] {
  const groups = new Map<string, string[]>();
  for (const raw of names) {
    const value = String(raw ?? '').trim();
    if (!value) {
      continue;
    }
    const key = normalizePluginDirKey(value);
    if (!key) {
      continue;
    }
    const group = groups.get(key);
    if (group) {
      group.push(value);
    } else {
      groups.set(key, [value]);
    }
  }
  const conflicts: PluginDirCaseConflict[] = [];
  for (const [key, group] of groups) {
    // info 完全相同的重复项不算冲突，只有保留原始大小写后仍不同的才是冲突
    if (new Set(group).size > 1) {
      conflicts.push({
        key,
        names: [...new Set(group)],
        suggestionKey: PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY,
      });
    }
  }
  return conflicts;
}

/**
 * 在目录/路径集合中查找与目标大小写等价的已有项。
 * @param names 目录名或相对路径集合
 * @param desired 目标目录名或相对路径
 * @returns 已有项原始值（无匹配返回 null）
 */
export function findPluginDirCaseMatch(names: readonly string[], desired: string): string | null {
  const desiredKey = normalizePluginDirKey(desired);
  if (!desiredKey) {
    return null;
  }
  for (const raw of names) {
    const value = String(raw ?? '').trim();
    if (!value) {
      continue;
    }
    if (normalizePluginDirKey(value) === desiredKey) {
      return value;
    }
  }
  return null;
}

/**
 * 生成冲突的可读消息（用于安装拒绝与诊断日志）。
 * @param conflict 冲突项
 * @returns 含冲突双方与解决建议的稳定消息
 */
export function formatPluginDirCaseConflict(conflict: PluginDirCaseConflict): string {
  const [first, second] = conflict.names;
  return `plugin-dir-case-conflict: "${first}" conflicts with "${second}" on a case-insensitive filesystem. Rename or remove the conflicting directory before installing.`;
}
