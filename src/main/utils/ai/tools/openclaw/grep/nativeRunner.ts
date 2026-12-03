/**
 * grep 原生运行器：把工具 schema 映射到原生 grep，并还原旧输出结构。
 *
 * 仅当开关开启、且语义可对齐时走原生；其余情况返回 null 交给旧递归实现。
 */

import path from 'node:path';
import { grep as nativeGrep } from '../../../../aiRuntime/native/nativeFsCore';
import { isNativeEnabled } from '../../../../aiRuntime/native/nativeFeatureFlags';
import type {
  ContextLine,
  GrepOutputMode,
  NativeGrepMatch,
  NativeGrepOptions,
} from '../../../../aiRuntime/native/nativeTypes';
import { toFileRefText } from '../utils/fileRef';
import type { GrepToolParams } from './tool';

/** 文件级结果条目 */
interface GrepFileEntry {
  path: string;
  relativePath: string;
  count: number;
  file?: string;
}

/** 内容级结果条目 */
interface GrepContentEntry {
  file: string;
  relativePath: string;
  line: number;
  content: string;
  context?: Array<{ line: number; content: string }>;
  fileRef: string;
}

/** content 模式输出 */
interface NativeGrepContentOutcome {
  success: true;
  pattern: string;
  path: string;
  outputMode: 'content';
  total: number;
  returned: number;
  truncated: boolean;
  showLineNumbers: boolean;
  results: GrepContentEntry[];
}

/** count/files_with_matches 模式输出 */
interface NativeGrepFilesOutcome {
  success: true;
  pattern: string;
  path: string;
  outputMode: 'count' | 'files_with_matches';
  total: number;
  files: GrepFileEntry[];
}

/** 原生运行器输出 */
export type NativeGrepToolOutcome = NativeGrepContentOutcome | NativeGrepFilesOutcome;

/** 选择有效输出模式 */
function selectMode(params: GrepToolParams): GrepOutputMode {
  if (params.filesWithMatches || params.outputMode === 'files_with_matches') return 'filesWithMatches';
  if (params.countOnly || params.outputMode === 'count') return 'count';
  return 'content';
}

/** 组装原生入参 */
function buildOptions(params: GrepToolParams, workingPath: string, mode: GrepOutputMode): NativeGrepOptions {
  const options: NativeGrepOptions = {
    pattern: params.pattern,
    path: workingPath,
    hidden: true,
    gitignore: true,
    followLinks: false,
    recursive: true,
    mode,
    maxCount: params.headLimit ?? 100,
  };
  if (params.glob) options.glob = params.glob;
  if (params.type) options.type = params.type;
  if (params.exclude && params.exclude.length > 0) options.exclude = params.exclude;
  if (params.ignoreCase) options.ignoreCase = true;
  if (params.multiline) options.multiline = true;
  if (typeof params.maxCount === 'number') options.maxCountPerFile = params.maxCount;
  const before = params.beforeContext ?? params.context ?? 0;
  const after = params.afterContext ?? params.context ?? 0;
  if (before > 0) options.contextBefore = before;
  if (after > 0) options.contextAfter = after;
  return options;
}

/** 把上下文行拼成旧结构 */
function buildContext(match: NativeGrepMatch): Array<{ line: number; content: string }> | undefined {
  const before: ContextLine[] = match.contextBefore ?? [];
  const after: ContextLine[] = match.contextAfter ?? [];
  if (before.length === 0 && after.length === 0) return undefined;
  return [...before, ...after].map((item) => ({ line: item.lineNumber, content: item.line }));
}

/** 绝对路径与相对路径 */
function resolveMatchPath(workingPath: string, matchPath: string): { absolute: string; relativePath: string } {
  const absolute = path.resolve(workingPath, matchPath);
  return { absolute, relativePath: path.relative(workingPath, absolute) };
}

/** 构造 content 模式输出 */
function toContentOutcome(
  params: GrepToolParams,
  workingPath: string,
  matches: NativeGrepMatch[],
  total: number,
  limitReached: boolean,
): NativeGrepContentOutcome {
  const limit = params.headLimit ?? 100;
  const results = matches.map((match): GrepContentEntry => {
    const { absolute, relativePath } = resolveMatchPath(workingPath, match.path);
    return {
      file: absolute,
      relativePath,
      line: match.lineNumber,
      content: match.line,
      context: buildContext(match),
      fileRef: toFileRefText({ absolutePath: absolute, kind: 'TEXT' }),
    };
  });
  return {
    success: true,
    pattern: params.pattern,
    path: workingPath,
    outputMode: 'content',
    total,
    returned: results.length,
    truncated: limitReached || results.length >= limit,
    showLineNumbers: params.lineNumbers !== false,
    results,
  };
}

/** 构造 count / files_with_matches 输出 */
function toFilesOutcome(
  params: GrepToolParams,
  workingPath: string,
  mode: 'count' | 'files_with_matches',
  matches: NativeGrepMatch[],
): NativeGrepFilesOutcome {
  const files = matches.map((match): GrepFileEntry => {
    const { absolute, relativePath } = resolveMatchPath(workingPath, match.path);
    const count = match.matchCount ?? 0;
    return mode === 'files_with_matches'
      ? {
          path: absolute,
          relativePath,
          count,
          file: toFileRefText({ absolutePath: absolute, kind: 'TEXT' }),
        }
      : { path: absolute, relativePath, count };
  });
  const total = mode === 'count'
    ? files.reduce((sum, item) => sum + item.count, 0)
    : files.length;
  return {
    success: true,
    pattern: params.pattern,
    path: workingPath,
    outputMode: mode === 'count' ? 'count' : 'files_with_matches',
    total,
    files,
  };
}

/** 尝试走原生 grep；不适用或失败返回 null */
export async function tryNativeGrep(
  params: GrepToolParams,
  workingPath: string,
): Promise<NativeGrepToolOutcome | null> {
  if (!isNativeEnabled('fs')) return null;
  if (params.invertMatch) return null;
  const mode = selectMode(params);
  const nativeMode: GrepOutputMode = mode === 'filesWithMatches' ? 'count' : mode;
  try {
    const result = await nativeGrep(buildOptions(params, workingPath, nativeMode));
    if (mode === 'content') {
      return toContentOutcome(params, workingPath, result.matches, result.totalMatches, result.limitReached === true);
    }
    return toFilesOutcome(params, workingPath, mode === 'count' ? 'count' : 'files_with_matches', result.matches);
  } catch {
    return null;
  }
}
