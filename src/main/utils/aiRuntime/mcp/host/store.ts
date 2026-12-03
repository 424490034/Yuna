// info MCP host 共享 store：记录 server era 与可缓存结果
// info modern 上游一个进程服务所有会话，store 让“已知 server 无需启动进程即可列工具”
// info era 键已改为 public identity（不含凭据），store 版本升至 2；旧版本迁移保留结果、丢弃旧 era 键
// info 多进程可同时读写同一 JSON 文件：写操作经文件锁串行，避免并发迁移或丢更新

import fs from 'node:fs';
import path from 'node:path';
import { isRecord, stableStringify } from './contract';
import type { McpEra } from './contract';

// info store 结构版本
const SCHEMA_VERSION = 2;
// info 文件名
const DB_FILE = 'cache.json';
// info 未被读取的条目保留时长：30 天
const UNUSED_ENTRY_MS = 30 * 24 * 60 * 60 * 1000;
// info 锁文件被认为是陈旧锁的年龄
const LOCK_STALE_MS = 5000;
// info 获取锁的最长等待
const LOCK_WAIT_MS = 2000;
// info 获取锁的轮询间隔
const LOCK_POLL_MS = 10;

// info legacy server 的默认新鲜窗口（server 自身不声明 TTL）
export const MCP_LEGACY_TTL_MS = UNUSED_ENTRY_MS;

// info legacy 判定重新探测窗口：server 升级后能重新变为共享
export const MCP_ERA_RECHECK_MS = 7 * 24 * 60 * 60 * 1000;

// info 一个 server 最近一次探测到的 era
export interface McpEraRecord {
  era: McpEra;
  probedAt: number;
}

// info 缓存结果与到达时的提示
export interface McpCacheEntry {
  result: Record<string, unknown>;
  receivedAt: number;
  ttlMs: number;
}

// info 落盘结构
interface StoreFile {
  version: number;
  eras: Record<string, McpEraRecord>;
  results: Record<string, McpCacheEntry & { usedAt: number }>;
}

// info 内存模式标识
const MEMORY_FILE = ':memory:';

// info 缓存键：身份 + 方法 + 参数
function resultKey(key: string, method: string, params: string): string {
  return `${key}\u0000${method}\u0000${params}`;
}

// info 空 store
function emptyFile(): StoreFile {
  return { version: SCHEMA_VERSION, eras: {}, results: {} };
}

// info 判断缓存是否新鲜
export function isFresh(entry: McpCacheEntry, now = Date.now()): boolean {
  return now < entry.receivedAt + entry.ttlMs;
}

// info 请求参数缓存键：只保留影响结果的字段（`_meta` 按调用方隔离，不参与）
// info capabilitiesKey 非默认时追加到键尾，避免不同能力声明的请求共享缓存
export function cacheParamsKey(
  params: Record<string, unknown> | undefined,
  capabilitiesKey?: string,
): string {
  const base = params ? stableStringify(stripMeta(params)) : '{}';
  return capabilitiesKey && capabilitiesKey !== 'roots' ? `${base}\u0000${capabilitiesKey}` : base;
}

// info 去掉 `_meta`（缓存键只关心影响结果的业务参数）
function stripMeta(params: Record<string, unknown>): Record<string, unknown> {
  const { _meta: _ignored, ...rest } = params;
  return rest;
}

// info 校验落盘结果
function parseResult(value: unknown): McpCacheEntry | undefined {
  if (!isRecord(value)) return undefined;
  if (!isRecord(value.result)) return undefined;
  if (typeof value.receivedAt !== 'number' || typeof value.ttlMs !== 'number') return undefined;
  return { result: value.result, receivedAt: value.receivedAt, ttlMs: value.ttlMs };
}

// info 同步短睡，避免拿锁时阻塞事件循环过久
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// info 纯内存迁移：v1 保留结果、丢弃旧 era 键；未知版本重建
function normalizeStoreFile(value: unknown): { data: StoreFile; migrated: boolean } {
  const data = emptyFile();
  if (!isRecord(value)) return { data, migrated: false };
  const version = typeof value.version === 'number' ? value.version : 0;
  // info v1 → v2：era 键语义变化，旧记录不可复用；结果结构未变
  const migrated = version === 1;
  if (version !== 1 && version !== SCHEMA_VERSION) return { data, migrated: false };
  if (version === SCHEMA_VERSION && isRecord(value.eras)) {
    for (const key of Object.keys(value.eras)) {
      const record = value.eras[key];
      if (!isRecord(record)) continue;
      if (record.era !== 'modern' && record.era !== 'legacy') continue;
      if (typeof record.probedAt !== 'number') continue;
      data.eras[key] = { era: record.era, probedAt: record.probedAt };
    }
  }
  if (isRecord(value.results)) {
    for (const key of Object.keys(value.results)) {
      const record = value.results[key];
      const entry = parseResult(record);
      if (!entry || !isRecord(record)) continue;
      const usedAt = typeof record.usedAt === 'number' ? record.usedAt : entry.receivedAt;
      data.results[key] = { ...entry, usedAt };
    }
  }
  return { data, migrated };
}

// info MCP 共享 store
export class McpStore {
  readonly #file: string;
  #data: StoreFile | undefined;

  private constructor(file: string) {
    this.#file = file;
  }

  // info 打开 `<dir>/cache.json`
  static open(dir: string): McpStore {
    return new McpStore(path.join(dir, DB_FILE));
  }

  // info 进程内 store：测试与无持久化场景
  static memory(): McpStore {
    return new McpStore(MEMORY_FILE);
  }

  // info 从磁盘读取并迁移；文件缺失或彻底损坏时返回空
  #readFromDisk(): { data: StoreFile; migrated: boolean } {
    try {
      const raw = fs.readFileSync(this.#file, 'utf8');
      return normalizeStoreFile(JSON.parse(raw));
    } catch {
      return { data: emptyFile(), migrated: false };
    }
  }

  // info 原子写：先写临时文件再 rename
  #writeAtomic(data: StoreFile): void {
    const tmp = `${this.#file}.${process.pid}.${Date.now()}.tmp`;
    fs.mkdirSync(path.dirname(this.#file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
    fs.renameSync(tmp, this.#file);
  }

  // info 在文件锁内执行写操作；拿不到锁时退化为尽力写（缓存可重建）
  #withLock<T>(fn: () => T): T {
    const lock = `${this.#file}.lock`;
    const deadline = Date.now() + LOCK_WAIT_MS;
    let fd: number | undefined;
    while (fd === undefined) {
      try {
        fd = fs.openSync(lock, 'wx');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') return fn();
        try {
          if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) {
            fs.rmSync(lock, { force: true });
            continue;
          }
        } catch {
          // info 锁在对端释放间隙消失：重试
        }
        if (Date.now() > deadline) return fn();
        sleepSync(LOCK_POLL_MS);
      }
    }
    try {
      return fn();
    } finally {
      try {
        fs.closeSync(fd);
      } catch {
        // info 关闭失败忽略
      }
      try {
        fs.rmSync(lock, { force: true });
      } catch {
        // info 清理失败忽略
      }
    }
  }

  // info 写操作：锁内重新读盘，应用变更后原子写，避免并发丢更新
  #mutate(apply: (data: StoreFile) => void): void {
    if (this.#file === MEMORY_FILE) {
      const data = this.#data ?? emptyFile();
      apply(data);
      this.#data = data;
      return;
    }
    fs.mkdirSync(path.dirname(this.#file), { recursive: true });
    this.#withLock(() => {
      const { data } = this.#readFromDisk();
      this.#pruneResults(data);
      apply(data);
      this.#writeAtomic(data);
      this.#data = data;
    });
  }

  // info 惰性加载：迁移结果一次写回
  #load(): StoreFile {
    if (this.#data) return this.#data;
    if (this.#file === MEMORY_FILE) {
      this.#data = emptyFile();
      return this.#data;
    }
    const { data, migrated } = this.#readFromDisk();
    // info 迁移当次不按使用时间清理，保证旧版本缓存完整迁移后再参与后续淘汰
    if (!migrated) {
      this.#pruneResults(data);
    }
    this.#data = data;
    if (migrated) this.#persistMigrated(data);
    return this.#data;
  }

  // info 迁移写回：锁内确认仍是旧版本再写，避免覆盖其他进程已迁移的数据
  #persistMigrated(data: StoreFile): void {
    this.#withLock(() => {
      const current = this.#readFromDisk();
      // info 其他进程已完成迁移并写入更新数据：放弃本次写回
      if (!current.migrated) return;
      this.#writeAtomic(data);
    });
  }

  // info 清理 30 天未读取的结果
  #pruneResults(data: StoreFile): void {
    const now = Date.now();
    for (const key of Object.keys(data.results)) {
      if (now - data.results[key].usedAt > UNUSED_ENTRY_MS) delete data.results[key];
    }
  }

  // info 读取 era 记录
  era(key: string): McpEraRecord | undefined {
    return this.#load().eras[key];
  }

  // info 写入 era 记录
  setEra(key: string, era: McpEra): void {
    const probedAt = Date.now();
    this.#mutate((data) => {
      data.eras[key] = { era, probedAt };
    });
  }

  // info 仅当记录的 era 与失败判定一致时删除，下次重新探测
  clearEra(key: string, era: McpEra): void {
    this.#mutate((data) => {
      if (data.eras[key]?.era === era) delete data.eras[key];
    });
  }

  // info 读取结果（不论是否新鲜）
  get(key: string, method: string, params: string): McpCacheEntry | undefined {
    const data = this.#load();
    const storedKey = resultKey(key, method, params);
    const record = data.results[storedKey];
    if (!record) return undefined;
    const entry = parseResult(record);
    if (!entry) return undefined;
    if (Date.now() - record.usedAt > 24 * 60 * 60 * 1000) {
      this.#touch(storedKey);
    }
    return entry;
  }

  // info 刷新使用时间（只改 usedAt，避免整表重载）
  #touch(storedKey: string): void {
    if (this.#file === MEMORY_FILE) {
      const record = this.#data?.results[storedKey];
      if (record) record.usedAt = Date.now();
      return;
    }
    const usedAt = Date.now();
    this.#mutate((data) => {
      const record = data.results[storedKey];
      if (record) record.usedAt = usedAt;
    });
  }

  // info 写入结果
  put(key: string, method: string, params: string, result: Record<string, unknown>, ttlMs: number): void {
    const receivedAt = Date.now();
    this.#mutate((data) => {
      data.results[resultKey(key, method, params)] = {
        result,
        receivedAt,
        ttlMs: Math.max(0, ttlMs),
        usedAt: receivedAt,
      };
    });
  }

  // info 失效指定方法（可限定参数）
  invalidate(key: string, methods: readonly string[], params?: string): void {
    this.#mutate((data) => {
      for (const method of methods) {
        const prefix = `${key}\u0000${method}\u0000`;
        for (const stored of Object.keys(data.results)) {
          if (!stored.startsWith(prefix)) continue;
          if (params !== undefined && stored !== resultKey(key, method, params)) continue;
          delete data.results[stored];
        }
      }
    });
  }

  // info 当前落盘数据快照（只读）
  snapshot(): StoreFile {
    return this.#load();
  }

  // info 关闭：下次使用重新加载
  close(): void {
    this.#data = undefined;
  }
}
