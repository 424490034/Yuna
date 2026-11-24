/**
 * tokenizer 文本分片缓存（有界 LRU）
 *
 * 口径：
 * - 以「模型/厂商/层级 + 文本」缓存单段 token 数，历史片段命中后不再重新分词；
 * - 条目数与单段长度均有上限，超限淘汰最旧条目 / 跳过缓存，禁止无界增长；
 * - 各后端均按文本逐段累加计数，分片求和与整段计数口径一致。
 */

/** 单段文本最大缓存长度（覆盖大 system/工具定义，超出跳过缓存） */
export const FRAGMENT_CACHE_MAX_TEXT_LENGTH = 512 * 1024;

/** 分片缓存条目默认上限 */
export const FRAGMENT_CACHE_MAX_ENTRIES = 2048;

/** 分片缓存字符总量默认上限（按 LRU 淘汰，禁止无界增长） */
export const FRAGMENT_CACHE_MAX_TOTAL_CHARS = 8 * 1024 * 1024;

/** 单段文本可缓存的 scope 数上限（模型/层级组合防无界） */
const MAX_SCOPES_PER_TEXT = 8;

/** 分片缓存统计 */
export interface FragmentCacheStats {
  /** 命中次数 */
  hit: number;
  /** 未命中次数 */
  miss: number;
  /** 淘汰次数 */
  evict: number;
  /** 失效次数 */
  invalidate: number;
  /** 跳过缓存次数（超长文本） */
  skip: number;
}

/** 分片计数计划 */
export interface FragmentPlan {
  /** 已命中分片的 token 合计 */
  cachedTokens: number;
  /** 未命中的文本片段（保持原顺序，含重复） */
  missingTexts: string[];
}

/** 分片缓存实例 */
export interface FragmentCache {
  /** 读取单段缓存 */
  read(scopeKey: string, text: string): number | undefined;
  /** 写入单段缓存 */
  write(scopeKey: string, text: string, tokens: number): void;
  /** 汇总已命中片段并给出待计数片段 */
  plan(scopeKey: string, texts: readonly string[]): FragmentPlan;
  /** 清空并提升版本号 */
  invalidate(): void;
  /** 当前版本号 */
  version(): number;
  /** 读取统计快照 */
  stats(): FragmentCacheStats;
  /** 重置统计 */
  resetStats(): void;
}

/** 分片缓存选项 */
export interface FragmentCacheOptions {
  /** 条目上限，缺省取默认常量 */
  maxEntries?: number;
  /** 单段文本长度上限，缺省取默认常量 */
  maxTextLength?: number;
  /** 字符总量上限，缺省取默认常量 */
  maxTotalChars?: number;
}

/** 单段缓存值 */
interface FragmentEntry {
  /** 所属 scope 到 token 数的映射（按写入顺序可淘汰最旧 scope） */
  scopes: Map<string, number>;
}

/** 创建空统计 */
function createStats(): FragmentCacheStats {
  return { hit: 0, miss: 0, evict: 0, invalidate: 0, skip: 0 };
}

/**
 * 创建分片缓存实例（测试可注入容量上限）
 *
 * @param options 缓存选项
 * @returns 分片缓存实例
 */
export function createFragmentCache(options?: FragmentCacheOptions): FragmentCache {
  /** 条目数上限 */
  const maxEntries = Math.max(1, options?.maxEntries ?? FRAGMENT_CACHE_MAX_ENTRIES);
  /** 单段文本长度上限 */
  const maxTextLength = Math.max(1, options?.maxTextLength ?? FRAGMENT_CACHE_MAX_TEXT_LENGTH);
  /** 字符总量上限 */
  const maxTotalChars = Math.max(1, options?.maxTotalChars ?? FRAGMENT_CACHE_MAX_TOTAL_CHARS);
  /** 文本到分片条目的映射（插入顺序即 LRU 次序） */
  const entries = new Map<string, FragmentEntry>();
  /** 统计 */
  let stats = createStats();
  /** 版本号 */
  let cacheVersion = 1;
  /** 当前驻留字符总量 */
  let totalChars = 0;

  /** 判断文本是否可入缓存 */
  const isCacheable = (text: string): boolean => text.length <= maxTextLength;

  /** 淘汰最旧文本并回收字符计数 */
  const evictOldest = (): void => {
    const oldest = entries.keys().next();
    if (oldest.done) {
      return;
    }
    entries.delete(oldest.value);
    totalChars -= oldest.value.length;
    stats.evict += 1;
  };

  /** 命中后刷新文本 LRU 次序 */
  const touch = (text: string, entry: FragmentEntry): void => {
    entries.delete(text);
    entries.set(text, entry);
  };

  return {
    read(scopeKey: string, text: string): number | undefined {
      if (!isCacheable(text)) {
        stats.skip += 1;
        return undefined;
      }
      const entry = entries.get(text);
      const tokens = entry?.scopes.get(scopeKey);
      if (tokens === undefined) {
        stats.miss += 1;
        return undefined;
      }
      touch(text, entry as FragmentEntry);
      stats.hit += 1;
      return tokens;
    },

    write(scopeKey: string, text: string, tokens: number): void {
      if (!isCacheable(text)) {
        stats.skip += 1;
        return;
      }
      const existing = entries.get(text);
      if (existing) {
        // 单文本多 scope 时限制组合数量，超限淘汰最旧 scope
        if (!existing.scopes.has(scopeKey) && existing.scopes.size >= MAX_SCOPES_PER_TEXT) {
          const oldestScope = existing.scopes.keys().next();
          if (!oldestScope.done) {
            existing.scopes.delete(oldestScope.value);
          }
        }
        existing.scopes.set(scopeKey, tokens);
        touch(text, existing);
        return;
      }
      // 条目数与字符总量双上限：超限按 LRU 淘汰最旧文本
      while (
        entries.size > 0 &&
        (entries.size >= maxEntries || totalChars + text.length > maxTotalChars)
      ) {
        evictOldest();
      }
      const scopes = new Map<string, number>();
      scopes.set(scopeKey, tokens);
      entries.set(text, { scopes });
      totalChars += text.length;
    },

    plan(scopeKey: string, texts: readonly string[]): FragmentPlan {
      let cachedTokens = 0;
      const missingTexts: string[] = [];
      for (const text of texts) {
        if (!isCacheable(text)) {
          stats.skip += 1;
          missingTexts.push(text);
          continue;
        }
        const entry = entries.get(text);
        const tokens = entry?.scopes.get(scopeKey);
        if (tokens === undefined) {
          stats.miss += 1;
          missingTexts.push(text);
          continue;
        }
        touch(text, entry as FragmentEntry);
        stats.hit += 1;
        cachedTokens += tokens;
      }
      return { cachedTokens, missingTexts };
    },

    invalidate(): void {
      entries.clear();
      totalChars = 0;
      cacheVersion += 1;
      stats.invalidate += 1;
    },

    version(): number {
      return cacheVersion;
    },

    stats(): FragmentCacheStats {
      return { ...stats };
    },

    resetStats(): void {
      stats = createStats();
    },
  };
}

/** 共享分片缓存实例（tokenizer 调用链默认入口） */
export const sharedFragmentCache = createFragmentCache();

/**
 * 构造分片缓存 scope 键
 *
 * @param vendorId 厂商 id
 * @param modelId 模型 id
 * @param level 计量层级
 * @returns scope 键
 */
export function buildFragmentScopeKey(
  vendorId: string | undefined,
  modelId: string,
  level: string,
): string {
  return `${vendorId ?? ''}|${modelId}|${level}`;
}

/** 读取单段缓存（共享实例） */
export function readFragmentTokens(scopeKey: string, text: string): number | undefined {
  return sharedFragmentCache.read(scopeKey, text);
}

/** 写入单段缓存（共享实例） */
export function writeFragmentTokens(scopeKey: string, text: string, tokens: number): void {
  sharedFragmentCache.write(scopeKey, text, tokens);
}

/** 汇总命中片段并给出待计数片段（共享实例） */
export function planFragmentCounts(scopeKey: string, texts: readonly string[]): FragmentPlan {
  return sharedFragmentCache.plan(scopeKey, texts);
}

/** 清空分片缓存（共享实例） */
export function invalidateFragmentTokens(): void {
  sharedFragmentCache.invalidate();
}

/** 读取分片缓存统计（共享实例） */
export function readFragmentCacheStats(): FragmentCacheStats {
  return sharedFragmentCache.stats();
}

/** 重置分片缓存统计（共享实例） */
export function resetFragmentCacheStats(): void {
  sharedFragmentCache.resetStats();
}

/** 当前分片缓存版本（共享实例） */
export function currentFragmentCacheVersion(): number {
  return sharedFragmentCache.version();
}
