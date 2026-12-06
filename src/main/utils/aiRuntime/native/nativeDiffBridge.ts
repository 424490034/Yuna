/**
 * 行级 diff 桥：把行列表交给 Rust native diffLineRuns，并统一暴露 run 序列。
 *
 * 调用方只依赖 {count,added,removed}，不感知底层实现。
 */

import { diffLineRunsOfLines } from './nativeDiffCore';
import type { DiffRun } from './nativeTypes';

/** 计算两个行列表的 run 序列 */
export function computeLineRuns(oldLines: readonly string[], newLines: readonly string[]): DiffRun[] {
  return diffLineRunsOfLines(oldLines, newLines);
}
