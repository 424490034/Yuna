/**
 * usageJournalService — 持久用量账本服务
 *
 * 职责：
 * - 提供账本文件路径推导、追加、读取、聚合、清空与刷盘；
 * - 追加为 fire-and-forget，失败静默，不影响统计主链路；
 * - 账本与用量快照同目录，按调用逐条落盘。
 */

import * as path from 'node:path';

import {
  getUsageJournalStoreAsync,
  type UsageJournalReadResult,
} from './usageJournalStore';
import type { UsageJournalRecord } from './usageJournalCore';
import {
  aggregateUsageJournal,
  type UsageJournalAggregate,
} from './usageJournalAggregate';

/** 账本文件名 */
export const USAGE_JOURNAL_FILE_NAME = 'usage-journal.jsonl';

/**
 * 由用量快照文件推导账本文件路径（同目录）
 *
 * @param usageStatsFile 用量快照文件路径
 * @returns 账本文件路径
 */
export function usageJournalFileOf(usageStatsFile: string): string {
  return path.join(path.dirname(usageStatsFile), USAGE_JOURNAL_FILE_NAME);
}

/**
 * 追加一条用量记录（fire-and-forget）
 *
 * @param file 账本文件路径
 * @param record 用量记录
 */
export function appendUsageJournalRecord(file: string, record: UsageJournalRecord): void {
  void getUsageJournalStoreAsync(file)
    .then((store) => store.append(record))
    .catch(() => undefined);
}

/**
 * 读取全部有效用量记录
 *
 * @param file 账本文件路径
 * @returns 记录与损坏行统计
 */
export async function readUsageJournal(file: string): Promise<UsageJournalReadResult> {
  const store = await getUsageJournalStoreAsync(file);
  return store.read();
}

/**
 * 读取账本聚合（分模型/用途/side channel/本地日）
 *
 * @param file 账本文件路径
 * @returns 聚合结果
 */
export async function readUsageJournalAggregate(file: string): Promise<UsageJournalAggregate> {
  const store = await getUsageJournalStoreAsync(file);
  const result = await store.read();
  return aggregateUsageJournal(result.records);
}

/**
 * 读取指定时间范围内的账本聚合（惰性过滤后复用统一聚合口径）
 *
 * @param file 账本文件路径
 * @param fromMs 范围起点（含）
 * @param toMs 范围终点（含）
 * @returns 范围内聚合结果
 */
export async function readUsageJournalAggregateRange(
  file: string,
  fromMs: number,
  toMs: number,
): Promise<UsageJournalAggregate> {
  const store = await getUsageJournalStoreAsync(file);
  const result = await store.read();
  // info 仅保留闭区间内的调用记录，聚合口径与全量一致
  const records = result.records.filter((record) => record.at >= fromMs && record.at <= toMs);
  return aggregateUsageJournal(records);
}

/**
 * 等待账本写入完成
 *
 * @param file 账本文件路径
 */
export async function flushUsageJournal(file: string): Promise<void> {
  const store = await getUsageJournalStoreAsync(file);
  return store.flush();
}

/**
 * 清空账本文件
 *
 * @param file 账本文件路径
 */
export async function clearUsageJournal(file: string): Promise<void> {
  const store = await getUsageJournalStoreAsync(file);
  return store.clear();
}
