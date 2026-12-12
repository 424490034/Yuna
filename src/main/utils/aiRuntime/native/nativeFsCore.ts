/**
 * 原生文件系统适配层：grep/glob 的默认参数、路径归一与内存搜索转发。
 *
 * 原生返回相对路径，统一在此还原为工作目录绝对路径。
 */

import path from 'node:path';
import { getNativeApi } from './nativeAddonLoader';
import {
  IdeNativesError,
  type NativeGlobOptions,
  type NativeGlobResult,
  type NativeGrepOptions,
  type NativeGrepResult,
  type NativeSearchOptions,
  type NativeSearchResult,
} from './nativeTypes';

/** 校验字符串入参 */
function requireText(label: string, value: string): void {
  if (typeof value !== 'string') {
    throw new IdeNativesError('BadRequest', `${label} 必须为字符串`);
  }
}

/** 磁盘 grep：默认包含隐藏文件并尊重 gitignore（级联 .gitignore / .ignore / .git/info/exclude） */
export async function grep(options: NativeGrepOptions): Promise<NativeGrepResult> {
  requireText('pattern', options.pattern);
  requireText('path', options.path);
  return getNativeApi('fs').grep({ hidden: true, gitignore: true, ...options });
}

/** 磁盘 glob：默认递归、排除隐藏文件并尊重 gitignore（级联 .gitignore / .ignore / .git/info/exclude） */
export async function glob(options: NativeGlobOptions): Promise<NativeGlobResult> {
  requireText('pattern', options.pattern);
  requireText('path', options.path);
  return getNativeApi('fs').glob({ recursive: true, hidden: false, gitignore: true, ...options });
}

/** 内存内容搜索 */
export function search(content: string | Uint8Array, options: NativeSearchOptions): NativeSearchResult {
  return getNativeApi('fs').search(content, options);
}

/** 内存快速命中判断 */
export function hasMatch(
  content: string | Uint8Array,
  pattern: string | Uint8Array,
  ignoreCase?: boolean,
  multiline?: boolean,
): boolean {
  return getNativeApi('fs').hasMatch(content, pattern, ignoreCase, multiline);
}

/** grep 结果路径还原为绝对路径 */
export function normalizeGrepPaths(result: NativeGrepResult, workingDir: string): NativeGrepResult {
  return {
    ...result,
    matches: result.matches.map((match) => ({
      ...match,
      path: path.resolve(workingDir, match.path),
    })),
  };
}

/** glob 结果路径还原为绝对路径 */
export function normalizeGlobPaths(result: NativeGlobResult, workingDir: string): NativeGlobResult {
  return {
    ...result,
    matches: result.matches.map((match) => ({
      ...match,
      path: path.resolve(workingDir, match.path),
    })),
  };
}
