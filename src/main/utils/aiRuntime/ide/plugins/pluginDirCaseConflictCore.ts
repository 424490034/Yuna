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

/** 平台大小写敏感性判定：Windows 与 macOS 默认大小写不敏感，其余平台按大小写敏感处理 */
export function isCaseInsensitivePlatform(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'win32' || platform === 'darwin';
}

/** 单个目录名分组的大小写冲突诊断 */
export interface DirCaseConflictGroup {
  /** 分组比较键（大小写不敏感时小写；敏感时保留原大小写但统一分隔符） */
  key: string;
  /** 按保留首个规则选中的目录名 */
  kept: string;
  /** 因大小写等价被跳过的目录名（按出现顺序去重） */
  skipped: string[];
  /** 与 kept 路径完全相同的真实重复（含分隔符差异，不视为大小写冲突） */
  duplicates: string[];
  /** 解决建议 i18n key */
  suggestionKey: string;
}

/** 目录大小写冲突解析结果 */
export interface DirCaseCollisionResult {
  /** 去重后保留的目录名（按首次出现顺序） */
  kept: string[];
  /** 真正的大小写冲突分组（大小写敏感平台恒为空） */
  conflicts: DirCaseConflictGroup[];
  /** 含真实重复或大小写冲突的全部分组（诊断用） */
  groups: DirCaseConflictGroup[];
}

/** 路径归一化：统一分隔符并去除空段，保留原始大小写 */
function normalizeDirKeyPreserveCase(value: string): string {
  return String(value ?? '')
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0)
    .join('/');
}

/**
 * 解析目录名集合的大小写冲突（平台感知、保留首个）。
 * - 大小写不敏感平台：`Foo` 与 `foo` 视为同一逻辑名，保留首个、其余记入 skipped；
 *   完全相同的重复记入 duplicates，不计为冲突。
 * - 大小写敏感平台：不同大小写是不同目录，全部保留，不产生冲突。
 * @param names 目录名集合（顺序决定保留优先级）
 * @param options caseSensitive 为 true 表示按大小写敏感处理
 * @returns 保留列表与诊断分组
 */
export function resolveDirCaseCollisions(
  names: readonly string[],
  options: { caseSensitive: boolean },
): DirCaseCollisionResult {
  // info 按比较键聚合，保留首次出现项；组内再区分大小写冲突与真实重复
  const groups = new Map<string, { kept: string; keptPathKey: string; skipped: string[]; duplicates: string[] }>();
  const kept: string[] = [];
  for (const raw of names) {
    const value = String(raw ?? '').trim();
    if (!value) continue;
    const pathKey = normalizeDirKeyPreserveCase(value);
    if (!pathKey) continue;
    const groupKey = options.caseSensitive ? pathKey : pathKey.toLowerCase();
    const group = groups.get(groupKey);
    if (!group) {
      groups.set(groupKey, { kept: value, keptPathKey: pathKey, skipped: [], duplicates: [] });
      kept.push(value);
      continue;
    }
    // info 路径键相同仅是分隔符差异，属真实重复；路径键不同说明大小写不同，才是冲突
    if (pathKey === group.keptPathKey) {
      if (!group.duplicates.includes(value)) group.duplicates.push(value);
    } else if (!group.skipped.includes(value)) {
      group.skipped.push(value);
    }
  }

  // info 汇总诊断分组（仅含真实重复或冲突的组）
  const diagnostics: DirCaseConflictGroup[] = [];
  for (const [key, group] of groups) {
    if (group.skipped.length === 0 && group.duplicates.length === 0) continue;
    diagnostics.push({
      key,
      kept: group.kept,
      skipped: group.skipped,
      duplicates: group.duplicates,
      suggestionKey: PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY,
    });
  }

  return {
    kept,
    conflicts: diagnostics.filter((group) => group.skipped.length > 0),
    groups: diagnostics,
  };
}

/**
 * 在已存在目录名中查找与目标大小写等价但大小写不同的项（完全同名或仅分隔符差异不算冲突）。
 * @param names 已存在目录名集合
 * @param desired 目标目录名
 * @param options caseSensitive 为 true 时大小写等价不构成冲突，直接返回 null
 * @returns 冲突的已有目录名（无冲突返回 null）
 */
export function findDirCaseEquivalent(
  names: readonly string[],
  desired: string,
  options: { caseSensitive: boolean },
): string | null {
  if (options.caseSensitive) return null;
  const desiredPathKey = normalizeDirKeyPreserveCase(desired);
  if (!desiredPathKey) return null;
  const desiredKey = desiredPathKey.toLowerCase();
  for (const raw of names) {
    const value = String(raw ?? '').trim();
    if (!value) continue;
    const pathKey = normalizeDirKeyPreserveCase(value);
    if (!pathKey) continue;
    if (pathKey.toLowerCase() !== desiredKey) continue;
    // info 路径键完全一致说明只是分隔符/同名差异，交给调用方按已存在处理
    if (pathKey === desiredPathKey) continue;
    return value;
  }
  return null;
}

/**
 * 生成大小写冲突分组的中文可读诊断（用于日志与安装拒绝）。
 * @param group 冲突分组
 * @returns 含保留项与被跳过项的稳定消息
 */
export function formatDirCaseConflictGroup(group: DirCaseConflictGroup): string {
  const skipped = group.skipped.length > 0 ? group.skipped.join('", "') : '(none)';
  return `plugin-dir-case-conflict: keep "${group.kept}" and skip "${skipped}" on a case-insensitive filesystem. Rename or remove the conflicting directory.`;
}
