// info MCP host 共享 store：记录 server era 与可缓存结果
// info modern 上游一个进程服务所有会话，store 让“已知 server 无需启动进程即可列工具”
// info 键是 contract.ts 的身份哈希；不保存配置、请求头或环境值
// info P0 使用原子写的 JSON 文件，进程内多会话共享；跨进程共享留给 P8-04 daemon 统一存储

import fs from 'node:fs';
import path from 'node:path';
import { isRecord, stableStringify } from './contract';
import type { McpEra } from './contract';

// info store 结构版本
const SCHEMA_VERSION = 1;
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
export function cacheParamsKey(params: Record<string, unknown> | undefined): string {
  if (!params) return '{}';
  const { _meta: _ignored, ...rest } = params;
  return stableStringify(rest);
}

// info 校验落盘结果
function parseResult(value: unknown): McpCacheEntry | undefined {
  if (!isRecord(value)) return undefined;
  if (!isRecord(value.result)) return undefined;
  if (typeof value.receivedAt !== 'number' || typeof value.ttlMs !== 'number') return undefined;
  return { result: value.result, receivedAt: value.receivedAt, ttlMs: value.ttlMs };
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

  // info 惰性加载：文件缺失或损坏时重建；损坏文件先备份再重建
  #load(): StoreFile {
    if (this.#data) return this.#data;
    if (this.#file === MEMORY_FILE) {
      this.#data = emptyFile();
      return this.#data;
    }
    try {
      fs.mkdirSync(path.dirname(this.#file), { recursive: true });
      const raw = fs.readFileSync(this.#file, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      this.#data = normalizeStoreFile(parsed);
    } catch {
      this.#data = emptyFile();
    }
    this.#prune();
    return this.#data;
  }

  // info 清理 30 天未读取的结果
  #prune(): void {
    if (!this.#data || this.#file === MEMORY_FILE) return;
    const now = Date.now();
    let changed = false;
    for (const key of Object.keys(this.#data.results)) {
      if (now - this.#data.results[key].usedAt > UNUSED_ENTRY_MS) {
        delete this.#data.results[key];
        changed = true;
      }
    }
    if (changed) this.#persist();
  }

  // info 原子落盘：先写临时文件再 rename
  #persist(): void {
    if (!this.#data || this.#file === MEMORY_FILE) return;
    const tmp = `${this.#file}.${process.pid}.${Date.now()}.tmp`;
    fs.mkdirSync(path.dirname(this.#file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(this.#data), 'utf8');
    fs.renameSync(tmp, this.#file);
  }

  // info 读取 era 记录
  era(key: string): McpEraRecord | undefined {
    return this.#load().eras[key];
  }

  // info 写入 era 记录
  setEra(key: string, era: McpEra): void {
    const data = this.#load();
    data.eras[key] = { era, probedAt: Date.now() };
    this.#persist();
  }

  // info 删除错误判定，下次重新探测
  clearEra(key: string): void {
    const data = this.#load();
    delete data.eras[key];
    this.#persist();
  }

  // info 读取结果（不论是否新鲜）
  get(key: string, method: string, params: string): McpCacheEntry | undefined {
    const data = this.#load();
    const record = data.results[resultKey(key, method, params)];
    if (!record) return undefined;
    const entry = parseResult(record);
    if (!entry) return undefined;
    if (Date.now() - record.usedAt > 24 * 60 * 60 * 1000) {
      record.usedAt = Date.now();
      this.#persist();
    }
    return entry;
  }

  // info 写入结果
  put(key: string, method: string, params: string, result: Record<string, unknown>, ttlMs: number): void {
    const data = this.#load();
    const now = Date.now();
    data.results[resultKey(key, method, params)] = {
      result,
      receivedAt: now,
      ttlMs: Math.max(0, ttlMs),
      usedAt: now,
    };
    this.#persist();
  }

  // info 失效指定方法（可限定参数）
  invalidate(key: string, methods: readonly string[], params?: string): void {
    const data = this.#load();
    let changed = false;
    for (const method of methods) {
      const prefix = `${key}\u0000${method}\u0000`;
      for (const stored of Object.keys(data.results)) {
        if (!stored.startsWith(prefix)) continue;
        if (params !== undefined && stored !== resultKey(key, method, params)) continue;
        delete data.results[stored];
        changed = true;
      }
    }
    if (changed) this.#persist();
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

// info 校验并归一化落盘结构，非法项直接丢弃
function normalizeStoreFile(value: unknown): StoreFile {
  const data = emptyFile();
  if (!isRecord(value) || value.version !== SCHEMA_VERSION) return data;
  if (isRecord(value.eras)) {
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
  return data;
}
