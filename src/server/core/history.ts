import type { TaskDto } from './types';

/** 任务终态集合 */
export const TERMINAL_TASK_STATUSES = ['complete', 'error', 'removed'] as const;

/** 任务终态类型 */
export type TerminalTaskStatus = (typeof TERMINAL_TASK_STATUSES)[number];

/**
 * 判断任务状态是否为终态
 * @param status 任务状态
 * @returns 是否终态
 */
export const isTerminalTaskStatus = (
  status: string,
): status is TerminalTaskStatus => {
  return (TERMINAL_TASK_STATUSES as readonly string[]).includes(status);
};

/** 终态 journal 记录 */
export interface TerminalJournalEntry {
  /** 任务标识 */
  gid: string;
  /** 终态 */
  status: TerminalTaskStatus;
  /** 终态发生时间（毫秒） */
  occurredAt: number;
  /** 终态任务快照 */
  task: TaskDto;
}

/** 终态 journal 写入接口 */
export interface TerminalJournalPort {
  /** 追加终态记录并落盘 */
  append(entry: TerminalJournalEntry): void;
  /** 批量追加终态记录并落盘 */
  appendMany?(entries: TerminalJournalEntry[]): void;
  /** 标记记录已写入常规历史 */
  markApplied(gid: string): void;
}

/** 历史任务记录 */
export interface HistoryRecord {
  /** 任务快照 */
  task: TaskDto;
  /** 首次采集时间 */
  recordedAt: number;
}

/** 历史持久化接口 */
export interface HistoryPersistence {
  /** 读取历史记录 */
  read(): Promise<HistoryRecord[]>;
  /** 写入历史记录 */
  write(records: HistoryRecord[]): Promise<void>;
  /** 删除单条历史记录 */
  remove(gid: string): Promise<void>;
  /** 清空历史记录 */
  clear(): Promise<void>;
}

/**
 * 合并历史记录：更新同 GID 快照，保留首次采集时间
 * @param stored 已持久化记录（新到旧）
 * @param incoming 本次采集任务（新到旧）
 * @param recordedAt 新任务采集时间
 * @param maxRecords 最大保留条数
 * @returns 合并后的记录（新到旧）
 */
export const mergeHistoryRecords = (
  stored: HistoryRecord[],
  incoming: TaskDto[],
  recordedAt: number,
  maxRecords: number,
): HistoryRecord[] => {
  const existing = new Map(stored.map((record) => [record.task.gid, record]));
  const merged: HistoryRecord[] = [];
  const seen = new Set<string>();

  for (const task of incoming) {
    if (!task.gid || seen.has(task.gid)) {
      continue;
    }
    seen.add(task.gid);
    const previous = existing.get(task.gid);
    if (previous) {
      existing.delete(task.gid);
      merged.push({ task, recordedAt: previous.recordedAt });
      continue;
    }
    merged.push({ task, recordedAt });
  }

  for (const record of stored) {
    if (seen.has(record.task.gid) || !existing.has(record.task.gid)) {
      continue;
    }
    existing.delete(record.task.gid);
    merged.push(record);
  }

  return merged.slice(0, Math.max(1, maxRecords));
};
