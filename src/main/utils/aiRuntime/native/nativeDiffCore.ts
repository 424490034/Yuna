/**
 * 原生 diff 适配层：校验入参后转发到统一加载器，不做结果二次映射。
 *
 * 原生按 UTF-16 code unit 处理，CRLF 与孤立代理保持原样，调用方不得预转码。
 */

import { getNativeApi } from './nativeAddonLoader';
import { IdeNativesError, type DiffChange, type DiffRun, type PatchHunk } from './nativeTypes';

/** 校验字符串入参 */
function requireText(label: string, value: string): void {
  if (typeof value !== 'string') {
    throw new IdeNativesError('BadRequest', `${label} 必须为字符串`);
  }
}

/** 行级 diff，保留行尾换行 */
export function diffLines(oldText: string, newText: string): DiffChange[] {
  requireText('oldText', oldText);
  requireText('newText', newText);
  return getNativeApi('diff').diffLines(oldText, newText);
}

/** 词级 diff */
export function diffWords(oldText: string, newText: string): DiffChange[] {
  requireText('oldText', oldText);
  requireText('newText', newText);
  return getNativeApi('diff').diffWords(oldText, newText);
}

/** 行 run：对应 oldText.split('\n') 与 newText.split('\n') */
export function diffLineRuns(oldText: string, newText: string): DiffRun[] {
  requireText('oldText', oldText);
  requireText('newText', newText);
  return getNativeApi('diff').diffLineRuns(oldText, newText);
}

/** 有界行 run：编辑量超过 maxEdits 返回 null */
export function diffLineRunsWithin(oldText: string, newText: string, maxEdits: number): DiffRun[] | null {
  requireText('oldText', oldText);
  requireText('newText', newText);
  if (!Number.isInteger(maxEdits) || maxEdits < 0) {
    throw new IdeNativesError('BadRequest', 'maxEdits 必须为非负整数');
  }
  const api = getNativeApi('diff');
  if (typeof api.diffLineRunsWithin !== 'function') {
    throw new IdeNativesError('Unavailable', '原生能力缺失：diff.diffLineRunsWithin');
  }
  return api.diffLineRunsWithin(oldText, newText, maxEdits);
}

/** 结构化补丁 hunk，context 缺省由原生按 4 处理 */
export function structuredPatchHunks(oldText: string, newText: string, context?: number): PatchHunk[] {
  requireText('oldText', oldText);
  requireText('newText', newText);
  return getNativeApi('diff').structuredPatchHunks(oldText, newText, context);
}

/** 行数组版本：用换行拼装，往返无损 */
export function diffLineRunsOfLines(oldLines: readonly string[], newLines: readonly string[]): DiffRun[] {
  return diffLineRuns(oldLines.join('\n'), newLines.join('\n'));
}

/** 有界行数组版本 */
export function diffLineRunsWithinLines(
  oldLines: readonly string[],
  newLines: readonly string[],
  maxEdits: number,
): DiffRun[] | null {
  return diffLineRunsWithin(oldLines.join('\n'), newLines.join('\n'), maxEdits);
}
