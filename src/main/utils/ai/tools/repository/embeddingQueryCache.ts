// info 查询向量缓存：按「嵌入模型 + 文本」缓存向量，跨知识库共享
// info 采用有界 LRU，避免长会话下无限增长；键用文本哈希避免驻留大段原文
import { createHash } from 'crypto';

// info 默认缓存条目上限（每条仅存向量与哈希，占用约数百 KB 级）
const DEFAULT_MAX_ENTRIES = 256;

// info 有界 LRU 缓存实现
export class EmbeddingQueryCache {
  // info 键 → 向量，Map 顺序即 LRU 顺序（尾部最新）
  private readonly entries = new Map<string, number[]>();

  constructor(private readonly maxEntries: number = DEFAULT_MAX_ENTRIES) {}

  // info 读取缓存并刷新为最近使用
  get(key: string): number[] | undefined {
    const vector = this.entries.get(key);
    if (!vector) {
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, vector);
    return vector;
  }

  // info 写入缓存并淘汰最久未使用的条目
  set(key: string, vector: number[]): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    this.entries.set(key, vector);

    while (this.entries.size > this.maxEntries) {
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

// info 构造缓存键：模型 ID + 文本 SHA-256，确保不同模型/文本互不串用
export function makeEmbeddingCacheKey(modelId: string, text: string): string {
  const textHash = createHash('sha256').update(text, 'utf-8').digest('hex');
  return `${modelId}\u0000${textHash}`;
}

// info 全局查询向量缓存实例
export const embeddingQueryCache = new EmbeddingQueryCache();
