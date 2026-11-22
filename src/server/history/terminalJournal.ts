import path from 'node:path';
import type {
  TerminalJournalEntry,
  TerminalJournalPort,
} from '../core/history';
import { logWarn } from '../logger';
import {
  appendJournalText,
  fsyncJournalFile,
  readJournalFile,
  rewriteJournalFile,
} from './terminalJournalFile';
import {
  JOURNAL_VERSION,
  parseJournalLine,
  serializeJournalLine,
  toTerminalLine,
} from './terminalJournalLines';

/** journal 读取结果 */
export interface TerminalJournalLoadResult {
  /** 待恢复记录（新到旧） */
  entries: TerminalJournalEntry[];
  /** 无法解析的行数 */
  corruptLines: number;
}

/** 终态 journal 存储 */
export interface TerminalJournalStore extends TerminalJournalPort {
  /** 读取待恢复记录 */
  load(): TerminalJournalLoadResult;
  /** 追加终态记录并 fsync */
  append(entry: TerminalJournalEntry): void;
  /** 批量追加终态记录并 fsync */
  appendMany(entries: TerminalJournalEntry[]): void;
  /** 追加已应用标记 */
  markApplied(gid: string): void;
  /** 重写文件，仅保留待恢复记录 */
  compact(): void;
  /** 将 journal 文件同步到磁盘 */
  flush(): void;
  /** 待恢复记录数量 */
  pendingCount(): number;
}

/**
 * 创建终态 journal 存储
 * 终态记录追加写 + fsync；应用标记与压缩使用临时文件 + rename
 * @param filePath journal 文件路径
 * @returns journal 存储
 */
export const createTerminalJournal = (
  filePath: string,
): TerminalJournalStore => {
  /** journal 绝对路径 */
  const resolvedPath = path.resolve(filePath);
  /** 内存待恢复记录 */
  let pending: Map<string, TerminalJournalEntry> | null = null;

  /**
   * 加载文件并填充内存索引
   * @returns 待恢复记录与损坏行数
   */
  const loadFromDisk = (): TerminalJournalLoadResult => {
    const records = new Map<string, TerminalJournalEntry>();
    let corruptLines = 0;
    let raw: string | null = null;
    try {
      raw = readJournalFile(resolvedPath);
    } catch (error) {
      logWarn(
        `[yuna-server] 读取终态 journal 失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    for (const line of (raw ?? '').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      const parsed = parseJournalLine(trimmed);
      if (!parsed) {
        corruptLines += 1;
        continue;
      }
      if (parsed.kind === 'applied') {
        records.delete(parsed.gid);
        continue;
      }
      // 保留首个待恢复终态，避免后续 removed 顶掉 complete 统计
      if (records.has(parsed.gid)) {
        continue;
      }
      records.set(parsed.gid, {
        gid: parsed.gid,
        status: parsed.status,
        occurredAt: parsed.occurredAt,
        task: parsed.task,
      });
    }
    if (corruptLines > 0) {
      logWarn(`[yuna-server] 终态 journal 存在 ${corruptLines} 行损坏记录，已跳过`);
    }
    pending = records;
    const entries = Array.from(records.values()).sort(
      (left, right) => right.occurredAt - left.occurredAt,
    );
    return { entries, corruptLines };
  };

  /**
   * 确保内存索引已加载
   * @returns 待恢复记录
   */
  const ensureLoaded = (): Map<string, TerminalJournalEntry> => {
    if (!pending) {
      loadFromDisk();
    }
    return pending ?? new Map();
  };

  /**
   * 读取待恢复记录
   * @returns 待恢复记录与损坏行数
   */
  const load = (): TerminalJournalLoadResult => {
    pending = null;
    return loadFromDisk();
  };

  /**
   * 追加终态记录
   * @param entry 终态记录
   */
  const append = (entry: TerminalJournalEntry): void => {
    appendMany([entry]);
  };

  /**
   * 批量追加终态记录
   * @param entries 终态记录
   */
  const appendMany = (entries: TerminalJournalEntry[]): void => {
    if (entries.length === 0) {
      return;
    }
    const records = ensureLoaded();
    const payload = entries.map((entry) => serializeJournalLine(toTerminalLine(entry))).join('');
    appendJournalText(resolvedPath, payload, true);
    entries.forEach((entry) => {
      if (!records.has(entry.gid)) {
        records.set(entry.gid, entry);
      }
    });
  };

  /**
   * 标记记录已应用
   * 应用标记不单独 fsync，最终压缩时统一落盘
   * @param gid 任务标识
   */
  const markApplied = (gid: string): void => {
    const records = ensureLoaded();
    if (!records.has(gid)) {
      return;
    }
    appendJournalText(
      resolvedPath,
      serializeJournalLine({
        version: JOURNAL_VERSION,
        kind: 'applied',
        gid,
        appliedAt: Date.now(),
      }),
      false,
    );
    records.delete(gid);
    if (records.size === 0) {
      rewriteJournalFile(resolvedPath, '');
    }
  };

  /**
   * 压缩 journal
   */
  const compact = (): void => {
    const records = ensureLoaded();
    const payload = Array.from(records.values())
      .map((entry) => serializeJournalLine(toTerminalLine(entry)))
      .join('');
    rewriteJournalFile(resolvedPath, payload);
  };

  /**
   * 将 journal 文件同步到磁盘
   */
  const flush = (): void => {
    fsyncJournalFile(resolvedPath);
  };

  /**
   * 读取待恢复记录数量
   * @returns 数量
   */
  const pendingCount = (): number => {
    return ensureLoaded().size;
  };

  return {
    load,
    append,
    appendMany,
    markApplied,
    compact,
    flush,
    pendingCount,
  };
};
