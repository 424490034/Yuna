/**
 * asyncJobFileChangeCore — 后台任务文件变更摘要纯函数。
 * 按时间窗与代理归属汇总编辑日志中的文件写入，未发生的写入不补造。
 */

import type { JournalRecord } from './commit/changeJournalCore';

/** 单任务文件变更摘要 */
export interface IdeAsyncJobFileChangeSummary {
  /** 变更写入次数（含同一文件重复写入） */
  count: number;
  /** 涉及文件路径（按最后写入倒序，最多摘要文件数） */
  files: string[];
}

/** 汇总时间窗与代理归属 */
export interface JobFileChangeWindow {
  /** 窗口起点（含，毫秒） */
  start: number;
  /** 窗口终点（含，毫秒；运行中缺省到当前时刻） */
  end?: number;
  /** 归属代理 id（main 或子任务 id） */
  agent?: string;
}

/** 摘要最多列出的文件数 */
const MAX_SUMMARY_FILES = 8;

/**
 * 汇总窗口内的文件变更。
 * @param records 编辑日志记录
 * @param window 时间窗与代理归属
 * @param now 当前时刻（窗口无终点时使用）
 * @returns 变更摘要；无匹配变更时返回 undefined
 */
export function summarizeJobFileChanges(
  records: readonly JournalRecord[],
  window: JobFileChangeWindow,
  now = Date.now(),
): IdeAsyncJobFileChangeSummary | undefined {
  const end = window.end ?? now;
  /** 各文件最后一次写入时刻 */
  const lastWriteAt = new Map<string, number>();
  let count = 0;
  for (const record of records) {
    if (record.type !== 'change') {
      continue;
    }
    if (window.agent !== undefined && record.agent !== window.agent) {
      continue;
    }
    if (record.at < window.start || record.at > end) {
      continue;
    }
    count += 1;
    lastWriteAt.set(record.path, Math.max(lastWriteAt.get(record.path) ?? 0, record.at));
  }
  if (count === 0) {
    return undefined;
  }
  const files = [...lastWriteAt.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, MAX_SUMMARY_FILES)
    .map(([path]) => path);
  return { count, files };
}
