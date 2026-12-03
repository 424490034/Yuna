/**
 * glob 原生运行器：把工具 schema 映射到原生 glob，并补做 ignore/maxDepth 后置过滤。
 *
 * 原生不支持 extglob，命中该方言时返回 null 交给 globby 旧实现。
 */

import path from 'node:path';
import ignore from 'ignore';
import { glob as nativeGlob } from '../../../../aiRuntime/native/nativeFsCore';
import { isNativeEnabled } from '../../../../aiRuntime/native/nativeFeatureFlags';
import type { NativeGlobMatch, NativeGlobOptions } from '../../../../aiRuntime/native/nativeTypes';
import { toFileRefText } from '../utils/fileRef';
import { globCandidateCap } from './candidateCap';
import type { GlobToolParams } from './tool';

/** extglob 方言探测：globset 不支持，命中即回退 */
const EXT_GLOB_PATTERN = /[!+@?*]\(/;

/** 单条输出 */
interface NativeGlobEntry {
  path: string;
  relativePath: string;
  mtime: string;
  size: number;
  isDirectory: boolean;
  file: string;
}

/** 原生运行器输出 */
export interface NativeGlobOutcome {
  success: true;
  pattern: string;
  cwd: string;
  total: number;
  returned: number;
  truncated: boolean;
  results: NativeGlobEntry[];
}

/** 转正斜杠 */
function toPosix(value: string): string {
  return value.replace(/\\/g, '/');
}

/** 构造 ignore 匹配器 */
function createIgnoreMatcher(patterns: readonly string[]): ((relPath: string) => boolean) | null {
  if (patterns.length === 0) return null;
  const instance = ignore().add([...patterns]);
  return (relPath: string): boolean => {
    if (!relPath || relPath.startsWith('..')) return false;
    try {
      return instance.ignores(relPath);
    } catch {
      return false;
    }
  };
}

/** 相对路径的目录深度：根文件为 0 */
function directoryDepth(relPath: string): number {
  return relPath.split('/').length - 1;
}

/** 组装原生入参 */
function buildOptions(params: GlobToolParams, workingDir: string): NativeGlobOptions {
  const limit = params.limit ?? 1000;
  const options: NativeGlobOptions = {
    pattern: params.pattern,
    path: workingDir,
    recursive: !params.pattern.includes('**'),
    hidden: params.dot === true,
    followLinks: params.follow === true,
    maxResults: globCandidateCap(limit),
    gitignore: true,
    sortByMtime: params.sortBy !== 'name',
  };
  if (params.nodir !== false) options.fileType = 1;
  return options;
}

/** 过滤并转换为绝对路径 */
function selectMatches(
  params: GlobToolParams,
  workingDir: string,
  matches: NativeGlobMatch[],
): Array<{ absolute: string; relativePath: string; match: NativeGlobMatch }> {
  const ignored = createIgnoreMatcher(params.ignore ?? []);
  const selected: Array<{ absolute: string; relativePath: string; match: NativeGlobMatch }> = [];
  for (const match of matches) {
    const absolute = path.resolve(workingDir, match.path);
    const relativePath = toPosix(path.relative(workingDir, absolute));
    if (ignored && ignored(relativePath)) continue;
    if (params.maxDepth !== undefined && directoryDepth(relativePath) > params.maxDepth) continue;
    selected.push({ absolute, relativePath, match });
  }
  return selected;
}

/** 构造输出条目 */
function toEntry(
  params: GlobToolParams,
  absolute: string,
  relativePath: string,
  match: NativeGlobMatch,
): NativeGlobEntry {
  const isDirectory = match.fileType === 2;
  return {
    path: params.absolute === false ? relativePath : absolute,
    relativePath,
    mtime: new Date(match.mtime ?? 0).toISOString(),
    size: match.size ?? 0,
    isDirectory,
    file: toFileRefText({ absolutePath: absolute, kind: isDirectory ? 'DIRECTORY' : 'TEXT' }),
  };
}

/** 尝试走原生 glob；不适用或失败返回 null */
export async function tryNativeGlob(
  params: GlobToolParams,
  workingDir: string,
): Promise<NativeGlobOutcome | null> {
  if (!isNativeEnabled('fs')) return null;
  if (EXT_GLOB_PATTERN.test(params.pattern)) return null;
  const limit = params.limit ?? 1000;
  try {
    const result = await nativeGlob(buildOptions(params, workingDir));
    const selected = selectMatches(params, workingDir, result.matches);
    if (params.sortBy === 'name') {
      selected.sort((left, right) => left.absolute.localeCompare(right.absolute));
    }
    const total = selected.length;
    const limited = selected.slice(0, limit);
    return {
      success: true,
      pattern: params.pattern,
      cwd: workingDir,
      total,
      returned: limited.length,
      truncated: total > limit,
      results: limited.map((item) => toEntry(params, item.absolute, item.relativePath, item.match)),
    };
  } catch {
    return null;
  }
}
