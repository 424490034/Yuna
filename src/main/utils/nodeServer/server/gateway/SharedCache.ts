/**
 * info 共享缓存 — 运行时状态缓存层
 *
 * 提供内存缓存与持久化存储的双重管理，
 * 支持热重载状态变更通知。
 *
 * 参考：Cherry Studio SharedCache
 */

// info 缓存变更回调
type CacheChangeCallback<T> = (key: string, value: T | undefined) => void;

// info 缓存条目
interface CacheEntry<T> {
  // info 缓存值
  value: T;
  // info 写入时间戳
  timestamp: number;
  // info 是否持久化
  persistent: boolean;
}

// info 共享缓存
export class SharedCache<T = unknown> {
  // info 命名空间
  private readonly namespace: string;
  // info 内存缓存
  private cache: Map<string, CacheEntry<T>> = new Map();
  // info 变更监听器
  private listeners: Set<CacheChangeCallback<T>> = new Set();
  // info 持久化存储 key
  private readonly storeKey: string;

  // info 构造函数
  constructor(namespace: string, storeKey: string) {
    this.namespace = namespace;
    this.storeKey = storeKey;
  }

  // info 获取缓存值
  get(key: string): T | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    return entry.value;
  }

  // info 设置缓存值
  set(key: string, value: T, persistent = true): void {
    const entry: CacheEntry<T> = {
      value,
      timestamp: Date.now(),
      persistent,
    };
    this.cache.set(key, entry);

    // info 通知监听器
    this.notifyListeners(key, value);
  }

  // info 删除缓存
  delete(key: string): boolean {
    const existed = this.cache.delete(key);
    if (existed) {
      this.notifyListeners(key, undefined);
    }
    return existed;
  }

  // info 检查缓存是否存在
  has(key: string): boolean {
    return this.cache.has(key);
  }

  // info 清空缓存
  clear(): void {
    this.cache.clear();
  }

  // info 获取所有缓存 key
  keys(): string[] {
    return Array.from(this.cache.keys());
  }

  // info 获取所有缓存条目
  entries(): Array<{ key: string; value: T; timestamp: number }> {
    return Array.from(this.cache.entries()).map(([key, entry]) => ({
      key,
      value: entry.value,
      timestamp: entry.timestamp,
    }));
  }

  // info 获取缓存大小
  size(): number {
    return this.cache.size;
  }

  // info 注册变更监听器
  onChange(callback: CacheChangeCallback<T>): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  // info 通知所有监听器
  private notifyListeners(key: string, value: T | undefined): void {
    for (const listener of this.listeners) {
      try {
        listener(key, value);
      } catch {
        // info 忽略监听器错误
      }
    }
  }

  // info 获取持久化数据
  getPersistentData(): Record<string, T> {
    const data: Record<string, T> = {};
    for (const [key, entry] of this.cache) {
      if (entry.persistent) {
        data[key] = entry.value;
      }
    }
    return data;
  }

  // info 从持久化数据恢复
  restoreFromPersistent(data: Record<string, T>): void {
    for (const [key, value] of Object.entries(data)) {
      this.cache.set(key, {
        value,
        timestamp: Date.now(),
        persistent: true,
      });
    }
  }
}

// info 全局缓存实例 map
const cacheInstances = new Map<string, SharedCache<unknown>>();

// info 获取或创建缓存实例
export function getOrCreateCache<T>(namespace: string, storeKey: string): SharedCache<T> {
  const key = `${namespace}:${storeKey}`;
  const existing = cacheInstances.get(key);
  if (existing) {
    return existing as SharedCache<T>;
  }
  const cache = new SharedCache<T>(namespace, storeKey);
  cacheInstances.set(key, cache as SharedCache<unknown>);
  return cache;
}