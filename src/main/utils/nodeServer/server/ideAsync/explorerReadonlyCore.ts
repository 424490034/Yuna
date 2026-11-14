/**
 * explorerReadonlyCore — 写操作只读 glob 判定（主进程侧，纯函数）。
 *
 * 与渲染端同语义：目标相对路径自身或任一祖先命中 include，且自身与祖先均未命中 exclude
 * 时视为只读；include 为空表示不启用只读规则。写操作 RPC 的 options.readonlyGlobs 由此解析。
 */

import { isPathExcludedByGlobs } from '../../../../../shared/ide/explorerGlob';

/** 只读 glob 配置 */
export type ExplorerReadonlyGlobs = {
  /** 只读命中规则（空列表不启用） */
  include: readonly string[];
  /** 只读豁免规则（命中则不置只读） */
  exclude: readonly string[];
};

/** 只读拒绝错误码（沿用既有渲染端文案契约） */
export type ExplorerReadonlyError = 'path-readonly' | 'source-readonly';

/**
 * 路径归一：去空白、反斜杠转正斜杠、去掉首尾斜杠。
 * @param relPath 工作区相对路径
 */
function normalizeRel(relPath: string): string {
  return relPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

/**
 * 路径自身或任一祖先命中 glob 规则（祖先一律按目录类型判定）。
 * @param relPath 工作区相对路径
 * @param isDirectory 末段是否为目录
 * @param patterns glob 列表
 */
export function isPathOrAncestorInGlobs(
  relPath: string,
  isDirectory: boolean,
  patterns: readonly string[],
): boolean {
  if (patterns.length === 0) {
    return false;
  }
  const normalized = normalizeRel(relPath);
  if (!normalized) {
    return false;
  }
  const segments = normalized.split('/').filter(Boolean);
  for (let index = 1; index <= segments.length; index += 1) {
    const isLast = index === segments.length;
    const prefix = segments.slice(0, index).join('/');
    if (isPathExcludedByGlobs(prefix, isLast ? isDirectory : true, patterns)) {
      return true;
    }
  }
  return false;
}

/**
 * 判断路径是否因只读 glob 配置而只读。
 * @param relPath 工作区相对路径
 * @param isDirectory 是否目录
 * @param globs 只读 glob 配置
 */
export function isReadonlyByGlobs(
  relPath: string,
  isDirectory: boolean,
  globs: ExplorerReadonlyGlobs,
): boolean {
  if (globs.include.length === 0) {
    return false;
  }
  if (!isPathOrAncestorInGlobs(relPath, isDirectory, globs.include)) {
    return false;
  }
  return !isPathOrAncestorInGlobs(relPath, isDirectory, globs.exclude);
}

/**
 * 将未知值收窄为字符串数组（过滤非字符串与空串）。
 * @param value 待收窄值
 */
function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * 从 RPC options 解析只读 glob；include 为空或无配置返回 null（不启用门禁）。
 * @param options 写操作 options 对象
 */
export function readonlyGlobsFromOptions(options: unknown): ExplorerReadonlyGlobs | null {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return null;
  }
  const raw = (options as Record<string, unknown>).readonlyGlobs;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const include = asStringList(record.include);
  if (include.length === 0) {
    return null;
  }
  return { include, exclude: asStringList(record.exclude) };
}

/**
 * 目标路径只读判定（类型已知场景：文件/目录）。
 * @param options 写操作 options 对象
 * @param relPath 目标相对路径
 * @param isDirectory 目标是否为目录
 */
export function readonlyErrorFor(
  options: unknown,
  relPath: string,
  isDirectory: boolean,
): ExplorerReadonlyError | null {
  const globs = readonlyGlobsFromOptions(options);
  if (!globs) {
    return null;
  }
  return isReadonlyByGlobs(relPath, isDirectory, globs) ? 'path-readonly' : null;
}

/**
 * 目标路径只读判定（类型未知场景：文件/目录两种语义都命中才拒绝，目录专属规则不误伤文件）。
 * @param options 写操作 options 对象
 * @param relPath 目标相对路径
 */
export function readonlyAnyTypeErrorFor(
  options: unknown,
  relPath: string,
): ExplorerReadonlyError | null {
  const globs = readonlyGlobsFromOptions(options);
  if (!globs) {
    return null;
  }
  const readonly =
    isReadonlyByGlobs(relPath, false, globs) || isReadonlyByGlobs(relPath, true, globs);
  return readonly ? 'path-readonly' : null;
}

/**
 * 源路径只读判定（移动/剪切语义，命中返回 source-readonly）。
 * @param options 写操作 options 对象
 * @param relPath 源相对路径
 */
export function sourceReadonlyErrorFor(
  options: unknown,
  relPath: string,
): ExplorerReadonlyError | null {
  return readonlyAnyTypeErrorFor(options, relPath) ? 'source-readonly' : null;
}
