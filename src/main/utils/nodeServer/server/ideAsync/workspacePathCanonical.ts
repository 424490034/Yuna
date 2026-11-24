/**
 * workspacePathCanonical — 工作区路径规范化单一来源（词法规范化 + realpath 去重）。
 *
 * 统一处理：Windows 大小写、正/反分隔符、尾部分隔符、`.`/`..` 折叠、符号链接/目录联接（junction）去重；
 * 盘符根与 UNC 共享根在去尾分隔时保留，不被降级为普通目录。
 * 无法 realpath 的路径（不存在/跨平台模拟）降级为词法规范化，不影响判定与调用方返回字段。
 */

import fs from 'node:fs';
import path from 'node:path';

/** 路径平台（win32 大小写不敏感；posix 大小写敏感） */
export type WorkspacePathPlatform = 'win32' | 'posix';

/** 规范化选项 */
export interface WorkspacePathCanonicalOptions {
  /** 平台（默认跟随运行平台；测试可注入） */
  platform?: WorkspacePathPlatform;
  /** 是否解析符号链接（默认 true；无法 realpath 时自动降级为词法） */
  resolveSymlinks?: boolean;
}

/** 路径实现类型（win32 与 posix 结构一致） */
type PathImpl = typeof path.win32;

/** 运行平台 */
const HOST_PLATFORM: WorkspacePathPlatform = process.platform === 'win32' ? 'win32' : 'posix';

/** 解析生效平台（缺省跟随运行平台） */
function resolvePlatform(options?: WorkspacePathCanonicalOptions): WorkspacePathPlatform {
  return options?.platform ?? HOST_PLATFORM;
}

/** 取平台路径实现 */
function pathImpl(platform: WorkspacePathPlatform): PathImpl {
  return platform === 'win32' ? path.win32 : path.posix;
}

/** 去尾分隔符但保留根（盘符根 `C:\` / UNC 共享根 / posix `/`） */
function stripTrailingSeparators(abs: string, impl: PathImpl): string {
  const root = impl.parse(abs).root;
  // info 根自身（含 `C:\`、`/`、UNC 共享根）保持原样，避免被削成相对片段
  if (!root || abs.length <= root.length) {
    return abs;
  }
  let result = abs;
  while (result.length > root.length && /[\\/]$/.test(result)) {
    result = result.slice(0, -1);
  }
  return result;
}

/** 词法规范化：绝对化 + 折叠 `.`/`..` + 去尾分隔符（保留大小写与平台分隔符） */
export function normalizeWorkspacePath(
  input: string,
  options?: WorkspacePathCanonicalOptions,
): string {
  const trimmed = (input ?? '').trim();
  if (!trimmed) {
    return '';
  }
  const impl = pathImpl(resolvePlatform(options));
  return stripTrailingSeparators(impl.resolve(trimmed), impl);
}

/** realpath 解析（缺失路径回退到最近存在祖先后拼接余下片段）；跨平台模拟或失败返回 null */
function realpathWithAncestor(input: string, platform: WorkspacePathPlatform): string | null {
  // info 仅运行平台可访问真实文件系统；注入其他平台时直接降级词法
  if (platform !== HOST_PLATFORM) {
    return null;
  }
  try {
    return fs.realpathSync.native(input);
  } catch {
    // info 目标不存在时向祖先回溯，已存在祖先的 realpath + 余下片段即稳定真身
  }
  const root = path.parse(input).root;
  let current = input;
  const remainder: string[] = [];
  while (current && current !== root) {
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    remainder.unshift(path.basename(current));
    current = parent;
    try {
      return path.join(fs.realpathSync.native(current), ...remainder);
    } catch {
      // info 继续向更上一层回溯，直到根
    }
  }
  return null;
}

/** 规范化比对键：词法（可选 realpath）规范化 + 正斜杠 + win32 小写 */
export function workspacePathKey(
  input: string,
  options?: WorkspacePathCanonicalOptions,
): string {
  const platform = resolvePlatform(options);
  const normalized = normalizeWorkspacePath(input, { platform });
  if (!normalized) {
    return '';
  }
  const real = options?.resolveSymlinks === false ? normalized : (realpathWithAncestor(normalized, platform) ?? normalized);
  const impl = pathImpl(platform);
  const withSlash = stripTrailingSeparators(real, impl).replace(/\\/g, '/');
  return platform === 'win32' ? withSlash.toLowerCase() : withSlash;
}

/** 纯词法比对键（不解析 realpath；高频路径判定用） */
export function workspacePathLexicalKey(
  input: string,
  options?: WorkspacePathCanonicalOptions,
): string {
  return workspacePathKey(input, { ...options, resolveSymlinks: false });
}

/** 判定键 a 是否包含键 b（含相等，按 / 分隔符边界） */
function isKeyWithin(rootKey: string, targetKey: string): boolean {
  if (!rootKey || !targetKey) {
    return false;
  }
  if (targetKey === rootKey) {
    return true;
  }
  const prefix = rootKey.endsWith('/') ? rootKey : `${rootKey}/`;
  return targetKey.startsWith(prefix);
}

/** 是否同一路径（规范化键比较；默认 realpath 去重） */
export function isSameWorkspacePath(
  a: string,
  b: string,
  options?: WorkspacePathCanonicalOptions,
): boolean {
  const keyA = workspacePathKey(a, options);
  const keyB = workspacePathKey(b, options);
  return keyA !== '' && keyA === keyB;
}

/** 是否位于根内（含根自身；默认 realpath，防 junction/符号链接逃逸） */
export function isWithinWorkspaceRoot(
  root: string,
  target: string,
  options?: WorkspacePathCanonicalOptions,
): boolean {
  return isKeyWithin(workspacePathKey(root, options), workspacePathKey(target, options));
}

/** 是否位于根内（纯词法；不触达文件系统，高频判定用） */
export function isWithinWorkspaceRootLexical(
  root: string,
  target: string,
  options?: WorkspacePathCanonicalOptions,
): boolean {
  return isKeyWithin(
    workspacePathLexicalKey(root, options),
    workspacePathLexicalKey(target, options),
  );
}

/**
 * 多根去重：按规范化键（默认 realpath）合并同一目录，保留首次出现与原字符串。
 * @param paths 根路径列表（保持传入顺序）
 * @returns 去重后的根路径（原始写法，不改写调用方已存路径）
 */
export function dedupeWorkspacePaths(
  paths: readonly string[],
  options?: WorkspacePathCanonicalOptions,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of paths) {
    const candidate = (raw ?? '').trim();
    if (!candidate) {
      continue;
    }
    const key = workspacePathKey(candidate, options);
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(candidate);
  }
  return result;
}
