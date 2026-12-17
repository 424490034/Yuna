/**
 * marketplaceCatalogCache — 市场清单目录解析缓存。
 *
 * 口径：
 *   - 清单解析结果按 TTL（默认 10 分钟）复用，同键并发共享一次在途解析；
 *   - 清单文件 mtime + size 戳变化立即失效，不等待 TTL；
 *   - 条目数超过上限按最后访问序号淘汰最久未使用条目；
 *   - 清单读取失败同样写入错误快照，TTL 内不重复读盘；
 *   - 读盘与 JSON 解析在独立 worker 完成，worker 不可用时回落主线程；
 *   - 状态经共享容器跨 chunk 唯一。
 */
import path from 'node:path';
import { getSharedPluginState } from './sharedPluginState';
import {
  buildMarketplaceCatalogSnapshot,
  readMarketplaceManifestRaw,
  getMarketplaceManifestStamp,
  type MarketplaceCatalogSnapshot,
} from './marketplaceCatalogSnapshot';
import {
  getDefaultMarketplaceCatalogDiskCache,
  type MarketplaceCatalogDiskCache,
} from './marketplaceCatalogDiskCache';

export {
  getMarketplaceManifestStamp,
  readMarketplaceManifestRaw,
  type MarketplaceCatalogSnapshot,
};

/** 市场清单解析缓存默认存活时长（10 分钟） */
export const DEFAULT_MARKETPLACE_CATALOG_TTL_MS = 10 * 60 * 1000;

/** 市场清单解析缓存默认条目上限 */
export const MAX_MARKETPLACE_CATALOG_CACHE_ENTRIES = 16;

/** 缓存内部条目 */
interface CatalogCacheEntry {
  /** 解析快照 */
  snapshot: MarketplaceCatalogSnapshot;
  /** 构建时清单文件戳 */
  stamp: string;
  /** 过期时间戳（毫秒） */
  expiresAt: number;
  /** 最后访问序号（LRU 依据） */
  lastAccess: number;
}

/** 缓存运行状态 */
interface CatalogCacheState {
  /** 清单路径键 → 缓存条目 */
  entries: Map<string, CatalogCacheEntry>;
  /** 解析键 → 在途解析 */
  inflight: Map<string, Promise<MarketplaceCatalogSnapshot>>;
  /** 访问序号发号器 */
  accessCounter: number;
  /** 失效代次（失效后在途解析不回写） */
  generation: number;
  /** 命中次数统计 */
  hits: number;
  /** 未命中次数统计 */
  misses: number;
}

/** 缓存可注入依赖（测试可替换时钟、TTL、容量与读取实现） */
export interface MarketplaceCatalogCacheDeps {
  /** 存活时长（毫秒） */
  ttlMs?: number;
  /** 条目上限 */
  maxEntries?: number;
  /** 时钟源 */
  now?: () => number;
  /** 清单原始对象读取函数 */
  readManifestRaw?: (manifestPath: string) => Promise<unknown>;
  /** 可选磁盘缓存（未提供则仅内存缓存） */
  diskCache?: MarketplaceCatalogDiskCache | null;
}

/** 市场清单解析缓存实例 */
export interface MarketplaceCatalogCache {
  /** 读取清单解析快照（命中/在途复用/重新解析） */
  load(manifestPath: string): Promise<MarketplaceCatalogSnapshot>;
  /** 使全部缓存失效（缓存代次递增，在途解析不回写） */
  invalidate(): void;
  /** 读取缓存统计 */
  getStats(): { size: number; inflight: number; hits: number; misses: number };
}

/**
 * 规范化缓存键（Windows 大小写不敏感）
 *
 * @param manifestPath 清单文件绝对路径
 * @returns 规范化键
 */
function normalizeCatalogKey(manifestPath: string): string {
  const resolved = path.resolve(manifestPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 创建市场清单解析缓存实例
 *
 * @param deps 可注入依赖（缺省使用默认时钟、TTL、容量与 worker 读取）
 * @returns 缓存实例
 */
export function createMarketplaceCatalogCache(
  deps: MarketplaceCatalogCacheDeps = {},
): MarketplaceCatalogCache {
  // 存活时长
  const ttlMs = Math.max(0, Math.floor(deps.ttlMs ?? DEFAULT_MARKETPLACE_CATALOG_TTL_MS));
  // 条目上限
  const maxEntries = Math.max(1, Math.floor(deps.maxEntries ?? MAX_MARKETPLACE_CATALOG_CACHE_ENTRIES));
  // 时钟源
  const now = deps.now ?? (() => Date.now());
  // 清单读取函数
  const readManifestRaw = deps.readManifestRaw ?? readMarketplaceManifestRaw;
  // 磁盘缓存（可选）
  const diskCache = deps.diskCache ?? null;
  // 缓存运行状态
  const state: CatalogCacheState = {
    entries: new Map(),
    inflight: new Map(),
    accessCounter: 0,
    generation: 0,
    hits: 0,
    misses: 0,
  };

  /** 写入缓存并按 LRU 淘汰超限条目 */
  const writeEntry = (key: string, snapshot: MarketplaceCatalogSnapshot): void => {
    state.accessCounter += 1;
    state.entries.set(key, {
      snapshot,
      stamp: snapshot.stamp,
      expiresAt: now() + ttlMs,
      lastAccess: state.accessCounter,
    });
    while (state.entries.size > maxEntries) {
      let oldestKey: string | null = null;
      let oldestAccess = Number.POSITIVE_INFINITY;
      for (const [candidateKey, entry] of state.entries) {
        if (entry.lastAccess < oldestAccess) {
          oldestAccess = entry.lastAccess;
          oldestKey = candidateKey;
        }
      }
      if (!oldestKey) {
        break;
      }
      state.entries.delete(oldestKey);
    }
  };

  return {
    // 读取清单解析快照（命中/在途复用/重新解析）
    async load(manifestPath: string): Promise<MarketplaceCatalogSnapshot> {
      const resolvedPath = path.resolve(manifestPath);
      const key = normalizeCatalogKey(resolvedPath);
      const stamp = getMarketplaceManifestStamp(resolvedPath);
      const currentTime = now();
      const cached = state.entries.get(key);
      if (cached && cached.stamp === stamp && cached.expiresAt > currentTime) {
        state.accessCounter += 1;
        cached.lastAccess = state.accessCounter;
        state.hits += 1;
        return cached.snapshot;
      }
      const inflightKey = `${key}|${stamp}`;
      const pending = state.inflight.get(inflightKey);
      if (pending) {
        state.hits += 1;
        return pending;
      }
      state.misses += 1;
      const generation = state.generation;
      const build = (async (): Promise<MarketplaceCatalogSnapshot> => {
        // 磁盘快照戳一致时直接复用，跳过读盘与解析
        const diskHit = diskCache?.read(resolvedPath, stamp) ?? null;
        if (diskHit) {
          if (state.generation === generation) {
            writeEntry(key, diskHit);
          }
          return diskHit;
        }
        const snapshot = await buildMarketplaceCatalogSnapshot(resolvedPath, stamp, readManifestRaw);
        if (state.generation === generation) {
          writeEntry(key, snapshot);
          diskCache?.write(snapshot);
        }
        return snapshot;
      })();
      state.inflight.set(inflightKey, build);
      try {
        return await build;
      } finally {
        if (state.inflight.get(inflightKey) === build) {
          state.inflight.delete(inflightKey);
        }
      }
    },
    // 使全部缓存失效
    invalidate(): void {
      state.generation += 1;
      state.entries.clear();
      state.inflight.clear();
    },
    // 读取缓存统计
    getStats(): { size: number; inflight: number; hits: number; misses: number } {
      return {
        size: state.entries.size,
        inflight: state.inflight.size,
        hits: state.hits,
        misses: state.misses,
      };
    },
  };
}

/** 默认共享缓存实例（跨 chunk 单例；附带 userData 磁盘 LRU 快照） */
const defaultCatalogCache: MarketplaceCatalogCache = getSharedPluginState(
  'marketplaceCatalog.cache',
  () => {
    // userData 不可用（例如平台权限异常）时仅内存缓存
    try {
      const diskCache = getDefaultMarketplaceCatalogDiskCache();
      return createMarketplaceCatalogCache(diskCache ? { diskCache } : {});
    } catch {
      return createMarketplaceCatalogCache();
    }
  },
);

/**
 * 读取市场清单解析快照（默认共享缓存）
 *
 * @param manifestPath 清单文件绝对路径
 * @returns 解析快照
 */
export function loadMarketplaceCatalogSnapshot(
  manifestPath: string,
): Promise<MarketplaceCatalogSnapshot> {
  return defaultCatalogCache.load(manifestPath);
}

/** 使默认市场清单缓存全部失效（市场增删改/存储清空时调用） */
export function invalidateMarketplaceCatalogCache(): void {
  defaultCatalogCache.invalidate();
}
