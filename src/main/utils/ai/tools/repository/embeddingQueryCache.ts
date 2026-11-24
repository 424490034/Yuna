// info 查询向量缓存：按「嵌入模型 + 索引版本 + 文本」缓存向量，跨知识库共享
// info 采用有界 LRU，避免长会话下无限增长；键用文本哈希避免驻留大段原文
import { createHash } from 'crypto';

// info 默认缓存条目上限
const DEFAULT_MAX_ENTRIES = 256;

// info 通用有界 LRU 缓存，供查询向量与查询结果复用
export class BoundedLruCache<T> {
  // info 键 → 值，Map 顺序即 LRU 顺序（尾部最新）
  private readonly entries = new Map<string, T>();

  constructor(private readonly maxEntries: number = DEFAULT_MAX_ENTRIES) {}

  // info 读取缓存并刷新为最近使用
  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value === undefined) {
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  // info 写入缓存并淘汰最久未使用的条目
  set(key: string, value: T): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    this.entries.set(key, value);

    const limit = Math.max(1, Math.floor(this.maxEntries));
    while (this.entries.size > limit) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.entries.delete(oldestKey);
    }
  }

  // info 清空缓存
  clear(): void {
    this.entries.clear();
  }

  // info 当前缓存条目数
  get size(): number {
    return this.entries.size;
  }
}

// info 查询向量缓存：键命中后直接复用向量，避免重复请求嵌入模型
export class EmbeddingQueryCache {
  // info 底层有界 LRU
  private readonly cache: BoundedLruCache<number[]>;

  constructor(maxEntries: number = DEFAULT_MAX_ENTRIES) {
    this.cache = new BoundedLruCache<number[]>(maxEntries);
  }

  // info 读取缓存并刷新为最近使用
  get(key: string): number[] | undefined {
    return this.cache.get(key);
  }

  // info 写入缓存并淘汰最久未使用的条目
  set(key: string, vector: number[]): void {
    this.cache.set(key, vector);
  }

  // info 清空缓存
  clear(): void {
    this.cache.clear();
  }

  // info 当前缓存条目数
  get size(): number {
    return this.cache.size;
  }
}

// info 构造缓存键：模型 ID + 索引版本 + 文本 SHA-256，确保模型/版本/文本互不串用
export function makeEmbeddingCacheKey(
  modelId: string,
  text: string,
  indexVersion = 0,
): string {
  const textHash = createHash('sha256').update(text, 'utf-8').digest('hex');
  return `${modelId}\u0000v${indexVersion}\u0000${textHash}`;
}

// info 全局查询向量缓存实例
export const embeddingQueryCache = new EmbeddingQueryCache();
