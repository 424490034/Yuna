import {
  mergeHistoryRecords,
  type HistoryPersistence,
  type HistoryRecord,
} from '../core/history';
import { logInfo, logWarn } from '../logger';
import type { TerminalJournalStore } from './terminalJournal';

/** 终态 journal 回放选项 */
export interface TerminalReplayOptions {
  /** 终态 journal */
  journal: TerminalJournalStore;
  /** 历史存储 */
  historyStore: HistoryPersistence;
  /** 历史最大保留条数 */
  maxHistory: number;
  /** 当前时间，用于排序兜底 */
  now?: number;
}

/** 终态 journal 回放结果 */
export interface TerminalReplayResult {
  /** 已恢复记录数 */
  recovered: number;
  /** 跳过的损坏行数 */
  corruptLines: number;
}

/**
 * 回放终态 journal 到常规历史
 * 始终执行一次写入，确保崩溃在 JSON 与 SQLite 之间时仍能补齐活动与传输统计
 * @param options 回放选项
 * @returns 回放结果
 */
export const replayTerminalJournal = async (
  options: TerminalReplayOptions,
): Promise<TerminalReplayResult> => {
  const loaded = options.journal.load();
  if (loaded.entries.length === 0) {
    return { recovered: 0, corruptLines: loaded.corruptLines };
  }

  const stored = await options.historyStore.read();
  const now = options.now ?? Date.now();
  let records: HistoryRecord[] = stored;
  for (const entry of loaded.entries) {
    const recordedAt = Number.isFinite(entry.occurredAt)
      ? entry.occurredAt
      : now;
    records = mergeHistoryRecords(
      records,
      [entry.task],
      recordedAt,
      options.maxHistory,
    );
  }

  await options.historyStore.write(records);
  let applied = 0;
  for (const entry of loaded.entries) {
    try {
      options.journal.markApplied(entry.gid);
      applied += 1;
    } catch (error) {
      logWarn(
        `[yuna-server] 终态 journal 标记失败：${entry.gid}：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  options.journal.compact();
  logInfo(
    `[yuna-server] 终态 journal 已恢复 ${applied}/${loaded.entries.length} 条记录`,
  );
  return { recovered: applied, corruptLines: loaded.corruptLines };
};
