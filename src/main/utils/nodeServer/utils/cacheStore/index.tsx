import { store } from '../../io/index';
import { StoreStorageKey } from '../../../../consts';

interface CacheData<T> {
  data: T;
  timestamp: number;
  customDuration?: number;
}

class CacheManager<T> {
  private cacheDuration = 180000;

  public updateCacheDuration(cacheDuration: number) {
    this.cacheDuration = cacheDuration;
  }

  // 缓存数据并记录时间戳
  cacheData<T>(projectId: string, data: T, customCacheDuration?: number): void {
    const safeProjectId = projectId.replace(/\./g, '_');
    const timestamp = Date.now();
    const cache: CacheData<T> = {
      data,
      timestamp,
      customDuration: customCacheDuration,
    };
    store.set(`${StoreStorageKey.LocalCacheStore}@${safeProjectId}`, cache);
  }

  // 获取缓存数据，如果超出缓存时间则返回 null
  getCachedData<T>(
    projectId: string,
    cacheDuration = this.cacheDuration,
  ): T | null {
    const safeProjectId = projectId.replace(/\./g, '_');
    const cache = store.get(
      `${StoreStorageKey.LocalCacheStore}@${safeProjectId}`,
    ) as CacheData<T> | undefined;

    if (cache) {
      const currentTime = Date.now();
      // 使用自定义缓存时间或默认缓存时间
      const effectiveCacheDuration = cache.customDuration || cacheDuration;

      // 检查是否超出缓存时间
      if (currentTime - cache.timestamp < effectiveCacheDuration) {
        return cache.data;
      } else {
        // 缓存超时，删除缓存并返回 null
        store.delete(`${StoreStorageKey.LocalCacheStore}@${safeProjectId}`);
        return null;
      }
    }

    // 如果缓存不存在，返回 null
    return null;
  }

  // 定期清理超时缓存数据
  public cleanUpExpiredCache(): void {
    const currentTime = Date.now();

    const keys = store.store;

    for (const key in keys) {
      if (key.startsWith(`${StoreStorageKey.LocalCacheStore}@`)) {
        const cache = store.get(key) as CacheData<T>;

        if (cache) {
          // 使用自定义缓存时间或默认缓存时间
          const effectiveCacheDuration =
            cache.customDuration || this.cacheDuration;

          if (currentTime - cache.timestamp >= effectiveCacheDuration) {
            store.delete(key); // 删除超时缓存
          }
        }
      }
    }
  }
}

export const StoreCacheManager = new CacheManager();
