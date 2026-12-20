// info MCP host 共享 store：记录 server era 与可缓存结果
// info modern 上游一个进程服务所有会话，store 让“已知 server 无需启动进程即可列工具”
// info era 键已改为 public identity（不含凭据），store 版本升至 2；旧版本迁移保留结果、丢弃旧 era 键
// info 多进程可同时读写同一 JSON 文件：写操作经文件锁串行，避免并发迁移或丢更新

import fs from 'node:fs';
import path from 'node:path';

import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
import { isRecord, stableStringify } from './contract';
import type { McpEra } from './contract';

// info store 结构版本
const SCHEMA_VERSION = 2;
// info 文件名
const DB_FILE = 'cache.json';
// info 未被读取的条目保留时长：30 天
const UNUSED_ENTRY_MS = 30 * 24 * 60 * 60 * 1000;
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

  // info 在官方跨进程锁内重新读盘、应用变更并原子发布
  async #mutate(apply: (data: StoreFile) => void | Promise<void>): Promise<void> {
    if (this.#file === MEMORY_FILE) {
      const data = this.#data ?? emptyFile();
      await apply(data);
      this.#data = data;
      return;
    }
    await fs.promises.mkdir(path.dirname(this.#file), { recursive: true, mode: 0o700 });
    await withFileLock(this.#file, async () => {
      const { data } = this.#readFromDisk();
      this.#pruneResults(data);
      await apply(data);
      await writeFileAtomic(this.#file, JSON.stringify(data), { mode: 0o600, dirMode: 0o700 });
      this.#data = data;
    }, { waitMs: 15_000 });
  }

  // info 惰性加载；旧 schema 在官方跨进程锁内确认后迁移写回
  async #load(): Promise<StoreFile> {
    if (this.#data) return this.#data;
    if (this.#file === MEMORY_FILE) {
      this.#data = emptyFile();
      return this.#data;
    }
    const initial = this.#readFromDisk();
    if (!initial.migrated) {
      this.#pruneResults(initial.data);
      this.#data = initial.data;
      return initial.data;
    }
    await fs.promises.mkdir(path.dirname(this.#file), { recursive: true, mode: 0o700 });
    this.#data = await withFileLock(this.#file, async () => {
      const current = this.#readFromDisk();
      const data = current.data;
      // info 其他进程已完成迁移并写入更新数据：直接采用最新数据
      await writeFileAtomic(this.#file, JSON.stringify(data), { mode: 0o600, dirMode: 0o700 });
      return data;
    }, { waitMs: 15_000 });
    return this.#data;
  }

  // info 清理 30 天未读取的结果
  #pruneResults(data: StoreFile): void {
    const now = Date.now();
    for (const key of Object.keys(data.results)) {
      if (now - data.results[key].usedAt > UNUSED_ENTRY_MS) delete data.results[key];
    }
  }

  // info 读取 era 记录
  async era(key: string): Promise<McpEraRecord | undefined> {
    return (await this.#load()).eras[key];
  }

  // info 写入 era 记录
  async setEra(key: string, era: McpEra): Promise<void> {
    const probedAt = Date.now();
    await this.#mutate((data) => {
      data.eras[key] = { era, probedAt };
    });
  }

  // info 仅当记录的 era 与失败判定一致时删除，下次重新探测
  async clearEra(key: string, era: McpEra): Promise<void> {
    await this.#mutate((data) => {
      if (data.eras[key]?.era === era) delete data.eras[key];
    });
  }

  // info 读取结果（不论是否新鲜）
  async get(key: string, method: string, params: string): Promise<McpCacheEntry | undefined> {
    const data = await this.#load();
    const storedKey = resultKey(key, method, params);
    const record = data.results[storedKey];
    if (!record) return undefined;
    const entry = parseResult(record);
    if (!entry) return undefined;
    if (Date.now() - record.usedAt > 24 * 60 * 60 * 1000) {
      await this.#touch(storedKey);
    }
    return entry;
  }

  // info 刷新使用时间（只改 usedAt，避免整表重载）
  async #touch(storedKey: string): Promise<void> {
    const usedAt = Date.now();
    await this.#mutate((data) => {
      const record = data.results[storedKey];
      if (record) record.usedAt = usedAt;
    });
  }

  // info 写入结果
  async put(key: string, method: string, params: string, result: Record<string, unknown>, ttlMs: number): Promise<void> {
    const receivedAt = Date.now();
    await this.#mutate((data) => {
      data.results[resultKey(key, method, params)] = {
        result,
        receivedAt,
        ttlMs: Math.max(0, ttlMs),
        usedAt: receivedAt,
      };
    });
  }

  // info 失效指定方法（可限定参数）
  async invalidate(key: string, methods: readonly string[], params?: string): Promise<void> {
    await this.#mutate((data) => {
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
  async snapshot(): Promise<StoreFile> {
    return this.#load();
  }

  // info 关闭：下次使用重新加载
  close(): void {
    this.#data = undefined;
  }
}
