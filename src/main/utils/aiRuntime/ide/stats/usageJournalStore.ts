/**
 * usageJournalStore — 持久用量账本的文件追加与读取（JSONL）
 *
 * 口径：
 * - 追加按文件串行化（同进程并发安全），使用 O_APPEND 逐条写入；
 * - 追加前确保文件以换行结尾，避免崩溃残留的半截行与下一条粘连；
 * - 读取逐行解析，损坏行跳过并计数；文件缺失按空数据处理；
 * - 同一路径共享同一个存储实例，避免多实例互踩写入顺序。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
  normalizeUsageJournalRecord,
  parseUsageJournalText,
  serializeUsageJournalRecord,
  type UsageJournalParseResult,
  type UsageJournalRecord,
} from './usageJournalCore';
import {
  readStatsStoreFileLockFree,
  withStatsStoreLock,
  type StatsStoreLockOptions,
} from './statsStoreLock';
import { createAsyncSingleton, type AsyncSingleton } from './statsSingletonCore';

/** 存储选项 */
export interface UsageJournalStoreOptions {
  /** 账本文件绝对路径 */
  file: string;
  /** 写锁等待超时（毫秒；缺省沿用统计存储默认） */
  lockTimeoutMs?: number;
  /** 陈旧锁回收阈值（毫秒；缺省沿用统计存储默认） */
  lockStaleMs?: number;
  /** 写锁重试间隔（毫秒；缺省沿用统计存储默认） */
  lockPollMs?: number;
}

/** 读取结果 */
export interface UsageJournalReadResult extends UsageJournalParseResult {
  /** 文件是否存在 */
  fileExists: boolean;
}

/** 账本存储 */
export interface UsageJournalStore {
  /** 账本文件绝对路径 */
  readonly file: string;
  /** 追加一条记录（无效记录返回 false） */
  append(record: UsageJournalRecord): Promise<boolean>;
  /** 批量追加（返回写入条数） */
  appendMany(records: readonly UsageJournalRecord[]): Promise<number>;
  /** 读取全部有效记录 */
  read(): Promise<UsageJournalReadResult>;
  /** 清空账本文件 */
  clear(): Promise<void>;
  /** 等待已排队的写入完成 */
  flush(): Promise<void>;
}

/** 确保文件以换行结尾（不存在时留给追加创建） */
async function ensureTrailingNewline(file: string): Promise<void> {
  try {
    const stat = await fs.stat(file);
    if (stat.size === 0) {
      return;
    }
    const handle = await fs.open(file, 'r');
    try {
      const buffer = Buffer.alloc(1);
      await handle.read(buffer, 0, 1, stat.size - 1);
      if (buffer[0] !== 0x0a) {
        await fs.appendFile(file, '\n', 'utf8');
      }
    } finally {
      await handle.close();
    }
  } catch {
    // info 文件尚未创建：交由追加流程创建
  }
}

/**
 * 创建账本存储
 *
 * @param options 存储选项
 * @returns 存储实例
 */
export function createUsageJournalStore(options: UsageJournalStoreOptions): UsageJournalStore {
  const file = path.resolve(options.file);
  // info 串行队列保证同实例写入顺序；失败不阻塞后续任务
  let tail: Promise<unknown> = Promise.resolve();
  // info 仅在首次追加时检查结尾换行，减少读取开销
  let newlineReady = false;
  // info 写锁选项：跨进程串行化追加，超时由调用方处理
  const lockOptions: StatsStoreLockOptions = {};
  if (options.lockTimeoutMs !== undefined) lockOptions.timeoutMs = options.lockTimeoutMs;
  if (options.lockStaleMs !== undefined) lockOptions.staleMs = options.lockStaleMs;
  if (options.lockPollMs !== undefined) lockOptions.pollMs = options.lockPollMs;

  /** 串行执行任务 */
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task, task);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /** 写入文本行（先建目录，再在写锁内保证结尾换行并追加） */
  async function writeLines(lines: string): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await withStatsStoreLock(
      file,
      async () => {
        if (!newlineReady) {
          await ensureTrailingNewline(file);
          newlineReady = true;
        }
        await fs.appendFile(file, lines, 'utf8');
      },
      lockOptions,
    );
  }

  /** 读取已提交账本（不获取写锁，避免被在途写入阻塞） */
  async function readCommitted(): Promise<UsageJournalReadResult> {
    const text = await readStatsStoreFileLockFree(file);
    if (text === null) {
      return { records: [], corruptLines: 0, fileExists: false };
    }
    return { ...parseUsageJournalText(text), fileExists: true };
  }

  return {
    file,
    append(record) {
      return enqueue(async () => {
        const normalized = normalizeUsageJournalRecord(record);
        if (!normalized) {
          return false;
        }
        await writeLines(`${serializeUsageJournalRecord(normalized)}\n`);
        return true;
      });
    },
    appendMany(records) {
      const normalized: UsageJournalRecord[] = [];
      for (const record of records) {
        const valid = normalizeUsageJournalRecord(record);
        if (valid) {
          normalized.push(valid);
        }
      }
      if (normalized.length === 0) {
        return Promise.resolve(0);
      }
      const text = normalized.map((item) => `${serializeUsageJournalRecord(item)}\n`).join('');
      return enqueue(async () => {
        await writeLines(text);
        return normalized.length;
      });
    },
    read() {
      // info 读取走锁外路径：写锁被占用时仍返回最后一次提交内容
      return readCommitted();
    },
    clear() {
      return enqueue(async () => {
        newlineReady = false;
        await withStatsStoreLock(file, () => fs.rm(file, { force: true }), lockOptions);
      });
    },
    flush() {
      return enqueue(async () => undefined);
    },
  };
}

/** 同路径存储实例表 */
const storeRegistry = new Map<string, UsageJournalStore>();

/** 同路径异步单例表（并发初始化只触发一次） */
const asyncStoreRegistry = new Map<string, AsyncSingleton<UsageJournalStore>>();

/**
 * 获取（或创建）指定文件的账本存储
 *
 * @param file 账本文件路径
 * @returns 共享存储实例
 */
export function getUsageJournalStore(file: string): UsageJournalStore {
  const key = path.resolve(file);
  const existing = storeRegistry.get(key);
  if (existing) {
    return existing;
  }
  const created = createUsageJournalStore({ file: key });
  storeRegistry.set(key, created);
  return created;
}

/**
 * 异步获取（或创建）指定文件的账本存储
 *
 * 并发调用共享同一个初始化 Promise，避免重复建实例。
 *
 * @param file 账本文件路径
 * @returns 共享存储实例
 */
export function getUsageJournalStoreAsync(file: string): Promise<UsageJournalStore> {
  const key = path.resolve(file);
  let singleton = asyncStoreRegistry.get(key);
  if (!singleton) {
    singleton = createAsyncSingleton(async () => getUsageJournalStore(key));
    asyncStoreRegistry.set(key, singleton);
  }
  return singleton.get();
}

/** 重置存储实例表（测试用） */
export function resetUsageJournalStoresForTest(): void {
  storeRegistry.clear();
  asyncStoreRegistry.clear();
}
