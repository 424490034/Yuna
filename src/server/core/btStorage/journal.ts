import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { logWarn } from '../../logger';
import {
  isPlainRecord,
  normalizeJournalRecord,
} from './journalRecord';
import type {
  BtStorageJournalRecord,
  StorageJournal,
  StorageJournalPatch,
} from './types';

/** journal 文件版本 */
const JOURNAL_VERSION = 1;

/** 默认终态保留时长（7 天） */
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** journal 文件结构 */
interface JournalFile {
  /** 文件版本 */
  version: number;
  /** 记录列表 */
  records: BtStorageJournalRecord[];
}

/** journal 选项 */
export interface StorageJournalOptions {
  /** journal 文件路径 */
  filePath: string;
}

/**
 * 创建存储操作 journal
 * @param options journal 选项
 * @returns journal 实例
 */
export const createStorageJournal = (
  options: StorageJournalOptions,
): StorageJournal => {
  const filePath = path.resolve(options.filePath);
  let records = new Map<string, BtStorageJournalRecord>();

  /** 读取 journal 文件 */
  const load = (): void => {
    records = new Map();
    if (!existsSync(filePath)) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
      if (!isPlainRecord(parsed) || !Array.isArray(parsed.records)) {
        return;
      }
      for (const item of parsed.records) {
        const record = normalizeJournalRecord(item);
        if (record) {
          records.set(record.id, record);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`读取存储 journal 失败：${message}`);
    }
  };

  /** 原子写入 journal 文件 */
  const persist = (): void => {
    const directory = path.dirname(filePath);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const payload: JournalFile = {
      version: JOURNAL_VERSION,
      records: Array.from(records.values()),
    };
    const temporary = path.join(
      directory,
      `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
    );
    try {
      writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, {
        mode: 0o600,
      });
      renameSync(temporary, filePath);
    } catch (error) {
      rmSync(temporary, { force: true });
      throw error;
    }
  };

  load();

  return {
    create(record: BtStorageJournalRecord): void {
      records.set(record.id, { ...record });
      persist();
    },
    update(id: string, patch: StorageJournalPatch): void {
      const current = records.get(id);
      if (!current) {
        return;
      }
      records.set(id, {
        ...current,
        ...patch,
        updatedAt: patch.updatedAt ?? Date.now(),
      });
      persist();
    },
    get(id: string): BtStorageJournalRecord | undefined {
      const record = records.get(id);
      return record ? { ...record } : undefined;
    },
    listRunning(): BtStorageJournalRecord[] {
      return Array.from(records.values())
        .filter((record) => record.state === 'running')
        .sort((left, right) => left.createdAt - right.createdAt)
        .map((record) => ({ ...record }));
    },
    remove(id: string): void {
      if (records.delete(id)) {
        persist();
      }
    },
    cleanup(maxAgeMs = DEFAULT_MAX_AGE_MS): void {
      const cutoff = Date.now() - maxAgeMs;
      let changed = false;
      for (const [id, record] of records) {
        if (record.state !== 'running' && record.updatedAt < cutoff) {
          records.delete(id);
          changed = true;
        }
      }
      if (changed) {
        persist();
      }
    },
  };
};
