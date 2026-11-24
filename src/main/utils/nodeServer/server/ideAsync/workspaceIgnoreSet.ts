/**
 * workspaceIgnoreSet — 工作区忽略目录单一来源。
 *
 * 索引/搜索/监听统一从此取默认忽略集，避免各模块各维护一份常量导致行为分叉。
 * 目录名匹配在 win32 大小写不敏感，posix 大小写敏感，与文件系统语义一致。
 */

import type { WorkspacePathPlatform } from './workspacePathCanonical';

/** 默认忽略目录集（依赖/产物/版本控制/缓存等噪音目录） */
export const DEFAULT_WORKSPACE_IGNORE_DIRS: readonly string[] = Object.freeze([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.jj',
  'dist',
  'out',
  'build',
  '.next',
  '.turbo',
  'coverage',
  '.cache',
]);

/** 运行平台（匹配大小写语义） */
const HOST_PLATFORM: WorkspacePathPlatform = process.platform === 'win32' ? 'win32' : 'posix';

/** 解析生效平台（缺省跟随运行平台） */
function resolvePlatform(platform?: WorkspacePathPlatform): WorkspacePathPlatform {
  return platform ?? HOST_PLATFORM;
}

/**
 * 规范化忽略目录列表：去首尾空白、丢空项、按大小写语义去重。
 * @param names 原始忽略目录列表
 * @param platform 平台（决定去重是否大小写不敏感）
 */
export function normalizeIgnoreDirNames(
  names: readonly string[] | undefined,
  platform?: WorkspacePathPlatform,
): string[] {
  const caseInsensitive = resolvePlatform(platform) === 'win32';
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names ?? []) {
    const name = (raw ?? '').trim();
    if (!name) {
      continue;
    }
    const key = caseInsensitive ? name.toLowerCase() : name;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(name);
  }
  return result;
}

/**
 * 判定目录名是否命中忽略集（按平台大小写语义）。
 * @param name 目录名（非完整路径）
 * @param ignore 已规范化/任意忽略目录集合
 * @param platform 平台（决定匹配是否大小写不敏感）
 */
export function isIgnoredDirName(
  name: string,
  ignore: ReadonlySet<string>,
  platform?: WorkspacePathPlatform,
): boolean {
  if (!name) {
    return false;
  }
  if (ignore.has(name)) {
    return true;
  }
  if (resolvePlatform(platform) !== 'win32') {
    return false;
  }
  const lower = name.toLowerCase();
  for (const candidate of ignore) {
    if (candidate.toLowerCase() === lower) {
      return true;
    }
  }
  return false;
}
