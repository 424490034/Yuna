/**
 * archiveIndexCache — 归档成员索引的 LRU 缓存。
 *
 * 以文件路径为键，按 inode/时间/大小判定同一版本；
 * 同时限制条目数与总成员数，避免翻页读取反复解析归档。
 */

import type { ArchiveMember } from './mediaReadCoreTypes';

/** 归档文件版本标识 */
export interface ArchiveCacheIdentity {
  /** inode（平台不支持时为 0） */
  ino: number;
  /** 修改时间 */
  mtimeMs: number;
  /** 状态变更时间 */
  ctimeMs: number;
  /** 文件字节数 */
  size: number;
}

/** 缓存快照 */
export interface ArchiveIndexSnapshot {
  /** 成员列表 */
  members: ArchiveMember[];
  /** 是否因成员数上限截断 */
  truncated: boolean;
}

/** 缓存统计 */
export interface ArchiveIndexCacheStats {
  /** 命中次数 */
  hits: number;
  /** 未命中次数 */
  misses: number;
  /** 当前条目数 */
  size: number;
  /** 当前缓存成员总数 */
  members: number;
}

/** 缓存条目 */
interface CacheEntry {
  /** 文件版本标识 */
  identity: ArchiveCacheIdentity;
  /** 索引快照 */
  snapshot: ArchiveIndexSnapshot;
  /** 成员权重 */
  weight: number;
}

/** 归档索引 LRU 缓存 */
export class ArchiveIndexCache {
  readonly #maxEntries: number;

  readonly #maxMembers: number;

  readonly #entries = new Map<string, CacheEntry>();

  #hits = 0;

  #misses = 0;

  #members = 0;

  constructor(maxEntries = 8, maxMembers = 50_000) {
    this.#maxEntries = Math.max(1, Math.floor(maxEntries));
    this.#maxMembers = Math.max(1, Math.floor(maxMembers));
  }

  /** 缓存容量（条目数） */
  capacity(): number {
    return this.#maxEntries;
  }

  /** 读取缓存；版本不一致时删除并返回 undefined */
  get(key: string, identity: ArchiveCacheIdentity): ArchiveIndexSnapshot | undefined {
    const entry = this.#entries.get(key);
    if (!entry || !sameIdentity(entry.identity, identity)) {
      if (entry) {
        this.#delete(key);
      }
      this.#misses += 1;
      return undefined;
    }
    // 命中后重新插入以维护 LRU 顺序
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    this.#hits += 1;
    return entry.snapshot;
  }

  /** 写入缓存并按条目/成员双上限淘汰 */
  set(key: string, identity: ArchiveCacheIdentity, snapshot: ArchiveIndexSnapshot): void {
    const weight = Math.max(1, snapshot.members.length);
    if (weight > this.#maxMembers) {
      return;
    }
    this.#delete(key);
    this.#entries.set(key, { identity, snapshot, weight });
    this.#members += weight;
    while (this.#entries.size > this.#maxEntries || this.#members > this.#maxMembers) {
      const oldest = this.#entries.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.#delete(oldest);
    }
  }

  /** 清空缓存与统计 */
  clear(): void {
    this.#entries.clear();
    this.#hits = 0;
    this.#misses = 0;
    this.#members = 0;
  }

  /** 读取统计 */
  stats(): ArchiveIndexCacheStats {
    return {
      hits: this.#hits,
      misses: this.#misses,
      size: this.#entries.size,
      members: this.#members,
    };
  }

  /** 删除单个条目 */
  #delete(key: string): void {
    const entry = this.#entries.get(key);
    if (!entry) {
      return;
    }
    this.#entries.delete(key);
    this.#members -= entry.weight;
  }
}

/** 判定版本标识是否一致 */
function sameIdentity(left: ArchiveCacheIdentity, right: ArchiveCacheIdentity): boolean {
  return (
    left.ino === right.ino &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs &&
    left.size === right.size
  );
}

/** 进程级归档索引缓存 */
export const archiveIndexCache = new ArchiveIndexCache();
