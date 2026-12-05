/**
 * 行 run 对拍桥：优先原生 diffLineRuns，原生不可用或关闭时回退 jsdiff diffArrays。
 *
 * 两个来源都只产出 {count,added,removed}，调用方无需感知底层实现。
 */

import { diffArrays } from 'diff';
import { isNativeEnabled } from './nativeFeatureFlags';
import { diffLineRunsOfLines } from './nativeDiffCore';
import type { DiffRun } from './nativeTypes';

/** 计算两个行列表的 run 序列 */
export function computeLineRuns(oldLines: readonly string[], newLines: readonly string[]): DiffRun[] {
  if (isNativeEnabled('diff')) {
    try {
      return diffLineRunsOfLines(oldLines, newLines);
    } catch {
      // info 原生不可用时静默回退，功能不因缺原生而不可用
    }
  }
  return diffArrays([...oldLines], [...newLines]).map((run) => ({
    count: run.value.length,
    added: run.added === true,
    removed: run.removed === true,
  }));
}
