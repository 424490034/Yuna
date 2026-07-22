// info KnowledgeIndexStore 实例缓存
// info 基于 Map 缓存 per-base 的 KnowledgeIndexStore 实例，避免重复创建和打开数据库连接
import { KnowledgeIndexStore } from './KnowledgeIndexStore';

export class KnowledgeIndexStoreCache {
  private cache = new Map<string, KnowledgeIndexStore>();

  // info 获取指定知识库的索引存储实例
  // info 如果缓存中没有，则创建新实例并缓存
  get(baseId: string): KnowledgeIndexStore {
    if (!this.cache.has(baseId)) {
      this.cache.set(baseId, new KnowledgeIndexStore(baseId));
    }
    return this.cache.get(baseId)!;
  }

  // info 失效指定知识库的缓存，关闭其数据库连接并移除
  async invalidate(baseId: string): Promise<void> {
    const store = this.cache.get(baseId);
    if (store) {
      store.close();
      this.cache.delete(baseId);
    }
  }

  // info 清空所有缓存，关闭所有数据库连接
  async clear(): Promise<void> {
    for (const store of this.cache.values()) {
      store.close();
    }
    this.cache.clear();
  }

  // info 当前缓存的知识库数量
  get size(): number {
    return this.cache.size;
  }
}

export const knowledgeIndexStoreCache = new KnowledgeIndexStoreCache();