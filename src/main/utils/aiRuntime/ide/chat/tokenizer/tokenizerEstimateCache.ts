/**
 * 计量估算缓存（版本化 + 内容指纹失效）
 *
 * 缓存键 = `模型 id | 计量层级 | 内容指纹`：
 * - 内容变更 → 指纹变化 → 自动失效（不依赖显式清理）；
 * - 版本号变化（配置或后端切换）→ 整体失效。
 *
 * 缓存仅用于「估算结果」，不缓存 provider 实测值。
 *
 * 兼容口径：
 * - `readEstimateCache` / `writeEstimateCache` 保留旧的整段键入口；
 * - 实际 tokenizer 调用链走 `tokenizerFragmentCache` 的分片 LRU，历史片段增量复用。
 */
import {
  invalidateFragmentTokens,
  readFragmentCacheStats,
  resetFragmentCacheStats,
} from './tokenizerFragmentCache';

/** 缓存条目 */
interface EstimateCacheEntry {
  /** 版本号 */
  version: number;
  /** token 数 */
  tokens: number;
}

/** 估算缓存表 */
const cache = new Map<string, EstimateCacheEntry>();

/** 缓存容量上限（超出按插入顺序淘汰最早条目） */
const MAX_CACHE_ENTRIES = 512;

/** 整段入口单段文本上限（兼容旧口径，超过不入缓存） */
export const ESTIMATE_CACHE_MAX_TEXT_LENGTH = 16 * 1024;

/** 全局版本号（配置变更时自增，整表失效） */
let cacheVersion = 1;

/** 估算缓存计数快照 */
export interface EstimateCacheStats {
  /** 命中次数 */
  hit: number;
  /** 未命中次数（缺失或版本不符） */
  miss: number;
  /** 容量淘汰次数 */
  evict: number;
  /** 整表失效次数 */
  invalidate: number;
  /** 不可缓存跳过次数 */
  skip: number;
}

/** 模块级计数（零额外 IO，仅自增） */
let estimateCacheStats: EstimateCacheStats = {
  hit: 0,
  miss: 0,
  evict: 0,
  invalidate: 0,
  skip: 0,
};

/** 读取计数快照（整段入口 + 分片入口合并，防外部修改） */
export function readEstimateCacheStats(): EstimateCacheStats {
  const fragment = readFragmentCacheStats();
  return {
    hit: estimateCacheStats.hit + fragment.hit,
    miss: estimateCacheStats.miss + fragment.miss,
    evict: estimateCacheStats.evict + fragment.evict,
    invalidate: estimateCacheStats.invalidate + fragment.invalidate,
    skip: estimateCacheStats.skip + fragment.skip,
  };
}

/** 重置计数（整段入口 + 分片入口，仅测试使用） */
export function resetEstimateCacheStats(): void {
  estimateCacheStats = { hit: 0, miss: 0, evict: 0, invalidate: 0, skip: 0 };
  resetFragmentCacheStats();
}

/** 判定文本片段是否适合入缓存 */
function isCacheableTexts(texts: readonly string[]): boolean {
  for (const text of texts) {
    if (text.length > ESTIMATE_CACHE_MAX_TEXT_LENGTH) {
      return false;
    }
  }
  return true;
}

/** 内容指纹（长度 + 滚动哈希，避免整段文本驻留为键） */
export function fingerprintText(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  }
  return `${text.length}:${hash.toString(36)}`;
}

/** 组合缓存键 */
function buildCacheKey(modelId: string, level: string, texts: readonly string[]): string {
  const parts: string[] = [];
  for (const text of texts) {
    parts.push(fingerprintText(text));
  }
  return `${modelId}|${level}|${parts.join(',')}`;
}

/**
 * 读取缓存
 *
 * @param modelId 模型 id
 * @param level 计量层级
 * @param texts 文本片段
 * @returns 命中的 token 数；未命中返回 undefined
 */
export function readEstimateCache(
  modelId: string,
  level: string,
  texts: readonly string[],
): number | undefined {
  if (!isCacheableTexts(texts)) {
    estimateCacheStats.skip += 1;
    return undefined;
  }
  const key = buildCacheKey(modelId, level, texts);
  const entry = cache.get(key);
  if (!entry || entry.version !== cacheVersion) {
    estimateCacheStats.miss += 1;
    return undefined;
  }
  estimateCacheStats.hit += 1;
  return entry.tokens;
}

/**
 * 写入缓存
 *
 * @param modelId 模型 id
 * @param level 计量层级
 * @param texts 文本片段
 * @param tokens token 数
 */
export function writeEstimateCache(
  modelId: string,
  level: string,
  texts: readonly string[],
  tokens: number,
): void {
  if (!isCacheableTexts(texts)) {
    estimateCacheStats.skip += 1;
    return;
  }
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next();
    if (!oldest.done) {
      cache.delete(oldest.value);
      estimateCacheStats.evict += 1;
    }
  }
  cache.set(buildCacheKey(modelId, level, texts), { version: cacheVersion, tokens });
}

/** 递增版本号并清空缓存（后端切换或配置变更时调用，整段入口与分片入口同步失效） */
export function invalidateEstimateCache(): void {
  cacheVersion += 1;
  cache.clear();
  estimateCacheStats.invalidate += 1;
  invalidateFragmentTokens();
}

/** 当前缓存版本号 */
export function currentCacheVersion(): number {
  return cacheVersion;
}
