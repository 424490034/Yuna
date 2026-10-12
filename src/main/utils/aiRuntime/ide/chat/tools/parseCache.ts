/**
 * parseCache — 内容寻址的结构解析缓存
 * 结构分析（摘要/块定位）的开销几乎全在解析本身；结果随调用方的可见范围变化而不可复用，
 * 可复用的是解析产物，故缓存置于此处并按内容寻址。
 * 键的哈希仅作**分桶选择**：命中后还要把来源与请求逐字节比对，
 * 因此哈希冲突最多导致重新解析（覆盖该槽），绝不会返回由不同内容构建的产物。
 * 语言进入键：同样的字节按 TS 与按 JSON 解析是不同的产物，不得共用槽位。
 */

import { fnv1a64Hex } from './editStoreCore';

/** 固定种子（进程内可复现；不离开进程，无需防 HashDoS） */
const HASH_SEED = '0x9e3779b97f4a7c15';

/** 单个来源的最大字节（超过则解析但不保留） */
export const MAX_ENTRY_SOURCE_BYTES = 4 << 20;

/** 全部槽位保留的来源字节上限 */
export const MAX_TOTAL_SOURCE_BYTES = 4 << 20;

/** 槽位上限（覆盖编码代理现实热集，同时让 LRU 扫描足够廉价） */
export const MAX_ENTRIES = 12;

/** 缓存键：哈希 + 长度 + 语言（长度参与使偶发分桶碰撞更罕见） */
export interface ParseCacheKey {
  hash: string;
  length: number;
  lang: string;
}

/** 计算缓存键 */
export function keyFor(code: string, lang: string): ParseCacheKey {
  return { hash: fnv1a64Hex(`${HASH_SEED}:${code}`), length: code.length, lang };
}

/** 一个缓存槽 */
interface CacheEntry<T> {
  /** 逐字节保留，命中时以比对而非信任哈希来确认 */
  source: string;
  value: T;
  /** 最近使用时的时钟值（最小者先被淘汰） */
  stamp: number;
}

/** 缓存诊断计数 */
export interface ParseCacheStats {
  entries: number;
  sourceBytes: number;
  hits: number;
  misses: number;
  evictions: number;
}

/** 键比对相等 */
function sameKey(a: ParseCacheKey, b: ParseCacheKey): boolean {
  return a.hash === b.hash && a.length === b.length && a.lang === b.lang;
}

/**
 * 有界内容寻址缓存（LRU 按 stamp 淘汰，受槽位数与来源字节双重约束）
 */
export class ContentParseCache<T> {
  private readonly entries: CacheEntry<T>[] = [];
  private readonly keys: ParseCacheKey[] = [];
  private sourceBytes = 0;
  private clock = 0;
  private hitCount = 0;
  private missCount = 0;
  private evictionCount = 0;
  private readonly maxEntries: number;
  private readonly maxTotalBytes: number;
  private readonly maxEntryBytes: number;

  constructor(maxEntries = MAX_ENTRIES, maxTotalBytes = MAX_TOTAL_SOURCE_BYTES, maxEntryBytes = MAX_ENTRY_SOURCE_BYTES) {
    this.maxEntries = maxEntries;
    this.maxTotalBytes = maxTotalBytes;
    this.maxEntryBytes = maxEntryBytes;
  }

  /** 取槽位；先按键定位，再逐字节比对来源 */
  get(key: ParseCacheKey, code: string): T | undefined {
    this.clock += 1;
    const at = this.keys.findIndex((existing) => sameKey(existing, key));
    if (at < 0 || this.entries[at].source !== code) {
      this.missCount += 1;
      return undefined;
    }
    this.entries[at].stamp = this.clock;
    this.hitCount += 1;
    return this.entries[at].value;
  }

  /** 写入槽位；超限先淘汰，超大来源直接拒绝保留 */
  insert(key: ParseCacheKey, code: string, value: T): void {
    if (code.length > this.maxEntryBytes) {
      return;
    }
    const at = this.keys.findIndex((existing) => sameKey(existing, key));
    if (at >= 0) {
      this.sourceBytes -= this.entries[at].source.length;
      this.entries.splice(at, 1);
      this.keys.splice(at, 1);
    }
    while (this.entries.length >= this.maxEntries || this.sourceBytes + code.length > this.maxTotalBytes) {
      if (!this.evictOldest()) {
        break;
      }
    }
    this.clock += 1;
    this.sourceBytes += code.length;
    this.entries.push({ source: code, value, stamp: this.clock });
    this.keys.push(key);
  }

  /** 丢弃全部槽位并清零计数（保留配置的界） */
  clear(): void {
    this.entries.length = 0;
    this.keys.length = 0;
    this.sourceBytes = 0;
    this.clock = 0;
    this.hitCount = 0;
    this.missCount = 0;
    this.evictionCount = 0;
  }

  /** 占用与计数（诊断用） */
  stats(): ParseCacheStats {
    return {
      entries: this.entries.length,
      sourceBytes: this.sourceBytes,
      hits: this.hitCount,
      misses: this.missCount,
      evictions: this.evictionCount,
    };
  }

  /** 淘汰最久未用槽位；无可淘汰时返回 false（终止插入的淘汰循环） */
  private evictOldest(): boolean {
    if (this.entries.length === 0) {
      return false;
    }
    let oldest = 0;
    for (let i = 1; i < this.entries.length; i += 1) {
      if (this.entries[i].stamp < this.entries[oldest].stamp) {
        oldest = i;
      }
    }
    this.sourceBytes -= this.entries[oldest].source.length;
    this.entries.splice(oldest, 1);
    this.keys.splice(oldest, 1);
    this.evictionCount += 1;
    return true;
  }
}

/** 进程级默认缓存（结构扫描产物） */
const defaultCache = new ContentParseCache<unknown>();

/**
 * 解析并按内容寻址复用产物：命中返回缓存产物，未命中调用 parse 并写入缓存。
 * 语义与裸 parse 一致，仅省去重复工作。
 */
export function parseCached<T>(code: string, lang: string, parse: (source: string) => T): T {
  const key = keyFor(code, lang);
  const hit = defaultCache.get(key, code) as T | undefined;
  if (hit !== undefined) {
    return hit;
  }
  const value = parse(code);
  defaultCache.insert(key, code, value);
  return value;
}

/** 进程级缓存占用与计数 */
export function parseCacheStats(): ParseCacheStats {
  return defaultCache.stats();
}

/** 清空进程级缓存 */
export function clearParseCache(): void {
  defaultCache.clear();
}
