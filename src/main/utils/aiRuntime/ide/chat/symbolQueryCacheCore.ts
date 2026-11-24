/**
 * symbolQueryCacheCore — 符号查询结果有界缓存（纯内存，无 IO）。
 * 按 root+query+limit 命中；任一文件索引变更时按根失效，保证查询与索引一致。
 */

import type { SymbolEntry } from './symbolIndexCore';

/** 查询结果缓存条目上限（有界 LRU，防止多查询堆积） */
export const MAX_SYMBOL_QUERY_CACHE_ENTRIES = 64;

/** 查询结果缓存形状（按 root+query+limit 命中，索引变更时按根失效） */
export type SymbolQueryCache = {
  /** 读取缓存（命中即刷新 LRU 顺序） */
  get(root: string, query: string, limit: number): SymbolEntry[] | undefined;
  /** 写入缓存（超上限淘汰最早条目） */
  set(root: string, query: string, limit: number, hits: SymbolEntry[]): void;
  /** 按工作区根失效（任一文件索引变更） */
  invalidateRoot(root: string): void;
  /** 全量失效（索引重置） */
  invalidateAll(): void;
  /** 当前缓存条目数 */
  size(): number;
};

/** 复制命中条目（隔离调用方对数组/对象的原地修改，避免污染缓存） */
function cloneHits(hits: readonly SymbolEntry[]): SymbolEntry[] {
  return hits.map((hit) => ({ ...hit }));
}

/** 创建有界查询结果缓存（LRU，默认 64 条） */
export function createSymbolQueryCache(
  maxEntries: number = MAX_SYMBOL_QUERY_CACHE_ENTRIES,
): SymbolQueryCache {
  const cache = new Map<string, SymbolEntry[]>();
  /** 缓存键（根/关键词/上限以 NUL 分隔，避免前缀串扰） */
  const keyOf = (root: string, query: string, limit: number): string =>
    `${root}\u0000${query}\u0000${limit}`;
  return {
    get: (root, query, limit) => {
      const key = keyOf(root, query, limit);
      const hit = cache.get(key);
      if (!hit) {
        return undefined;
      }
      cache.delete(key);
      cache.set(key, hit);
      // info 返回副本：调用方修改结果不会反向污染缓存
      return cloneHits(hit);
    },
    set: (root, query, limit, hits) => {
      const key = keyOf(root, query, limit);
      if (cache.has(key)) {
        cache.delete(key);
      } else if (cache.size >= maxEntries) {
        const oldest = cache.keys().next();
        if (!oldest.done) {
          cache.delete(oldest.value);
        }
      }
      // info 写入副本：调用方后续修改入参不影响已缓存结果
      cache.set(key, cloneHits(hits));
    },
    invalidateRoot: (root) => {
      const prefix = `${root}\u0000`;
      for (const key of [...cache.keys()]) {
        if (key.startsWith(prefix)) {
          cache.delete(key);
        }
      }
    },
    invalidateAll: () => {
      cache.clear();
    },
    size: () => cache.size,
  };
}
