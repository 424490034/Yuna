/**
 * 原生压缩结果复用缓存（有界 LRU）
 *
 * 口径：同前缀指纹只压缩一次；容量上限防止长驻进程无界增长。
 */

/** 默认容量 */
const DEFAULT_MAX_ENTRIES = 8;

/** 有界缓存接口 */
export interface CompactionPreserveStore<T> {
  /** 读取并刷新 LRU */
  get(key: string): T | undefined;
  /** 写入并淘汰最旧条目 */
  set(key: string, value: T): void;
  /** 当前条目数 */
  size(): number;
}

/**
 * 创建有界 LRU 缓存
 *
 * @param maxEntries 容量上限（缺省 8）
 * @returns 缓存实例
 */
export function createCompactionPreserveStore<T>(
  maxEntries = DEFAULT_MAX_ENTRIES,
): CompactionPreserveStore<T> {
  const limit = Math.max(1, Math.floor(maxEntries));
  const entries = new Map<string, T>();
  return {
    get(key: string): T | undefined {
      if (!entries.has(key)) {
        return undefined;
      }
      const value = entries.get(key) as T;
      entries.delete(key);
      entries.set(key, value);
      return value;
    },
    set(key: string, value: T): void {
      entries.delete(key);
      entries.set(key, value);
      while (entries.size > limit) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        entries.delete(oldest);
      }
    },
    size(): number {
      return entries.size;
    },
  };
}
