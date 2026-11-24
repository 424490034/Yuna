/**
 * workspaceIndexQueryCore — 工作区索引查询结果投影纯核心（无 IO）。
 * 把遍历条目投影为消费方契约形状：仅文件相对路径（保序），或携带 mtime 的文件条目。
 */

import type { CollectedEntry } from './workspaceWalkCore';
import { samplePerfSync } from '../../perf/perfSampling';
import { buildIndexPerfDimensions } from '../../perf/perfDimensions';

/**
 * 投影为文件相对路径列表（仅文件、保序遍历顺序）。
 * @param entries 遍历条目
 */
export function projectFilePaths(entries: readonly CollectedEntry[]): string[] {
  // info 按条目数量分桶根规模，索引样本同时落总览与维度窗口
  const dimensions = buildIndexPerfDimensions(entries.length);
  // info 索引查询结果投影计时写入 index 指标，供看门狗 P95 阈值匹配
  return samplePerfSync(
    'index',
    () => {
      const out: string[] = [];
      for (const entry of entries) {
        if (entry.type === 'file') {
          out.push(entry.rel);
        }
      }
      return out;
    },
    dimensions,
  );
}

/**
 * 投影为携带 mtime 的文件条目（mtime 缺省为 0）。
 * @param entries 遍历条目
 */
export function projectFileEntriesWithMtime(
  entries: readonly CollectedEntry[],
): Array<{ rel: string; mtimeMs: number }> {
  // info 按条目数量分桶根规模，索引样本同时落总览与维度窗口
  const dimensions = buildIndexPerfDimensions(entries.length);
  // info 索引查询结果投影计时写入 index 指标，供看门狗 P95 阈值匹配
  return samplePerfSync(
    'index',
    () => {
      const out: Array<{ rel: string; mtimeMs: number }> = [];
      for (const entry of entries) {
        if (entry.type === 'file') {
          out.push({ rel: entry.rel, mtimeMs: entry.mtimeMs ?? 0 });
        }
      }
      return out;
    },
    dimensions,
  );
}
