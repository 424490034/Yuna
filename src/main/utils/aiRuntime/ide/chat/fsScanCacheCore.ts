/**
 * fsScanCacheCore — 目录扫描缓存纯核心。
 *
 * 缓存键 = 根路径 + 完整遍历选项（任一项不同即分属不同分区，不共享扫描结果）：
 * 是否纳入点开头目录、忽略目录集（顺序无关）、文件上限、是否跟随符号链接、是否按 .gitignore 过滤。
 * 策略：TTL 1000ms / 最多 16 条 / 累计负载上限 64MiB；条目超限按最旧淘汰。
 * 空结果再校验：命中缓存且结果为空、缓存年龄 ≥200ms 时，按未缓存再跑一次扫描
 * （不覆盖原缓存条目），覆盖「首次扫描时目录尚空、随后文件才出现」的场景。
 */

/** 一次目录遍历的有效选项（参与缓存键分区） */
export interface FsWalkOptions {
  /** 是否纳入点开头目录 */
  includeDotDirs: boolean;
  /** 忽略目录集（顺序无关） */
  ignoreDirs: readonly string[];
  /** 文件枚举上限 */
  maxFiles: number;
  /** 是否跟随符号链接 */
  followLinks: boolean;
  /** 是否按 .gitignore 级联过滤（参与键分区；缺省 false） */
  respectGitignore?: boolean;
}

/** 缓存策略参数 */
export interface FsScanCachePolicy {
  /** 条目有效期（毫秒） */
  ttlMs: number;
  /** 保留条目上限 */
  maxEntries: number;
  /** 累计负载字节上限 */
  maxBytes: number;
  /** 空结果再校验的最小缓存年龄（毫秒；0 关闭） */
  emptyRecheckMs: number;
}

/** 默认缓存有效期（毫秒） */
export const FS_SCAN_CACHE_TTL_MS = 1000;
/** 默认空结果再校验年龄（毫秒） */
export const FS_SCAN_EMPTY_RECHECK_MS = 200;
/** 默认条目上限 */
export const FS_SCAN_CACHE_MAX_ENTRIES = 16;
/** 默认累计负载上限（64 MiB） */
export const FS_SCAN_CACHE_MAX_BYTES = 64 * 1024 * 1024;

/** 默认缓存策略 */
export const DEFAULT_FS_SCAN_CACHE_POLICY: FsScanCachePolicy = {
  ttlMs: FS_SCAN_CACHE_TTL_MS,
  maxEntries: FS_SCAN_CACHE_MAX_ENTRIES,
  maxBytes: FS_SCAN_CACHE_MAX_BYTES,
  emptyRecheckMs: FS_SCAN_EMPTY_RECHECK_MS,
};

/** 缓存条目 */
interface FsScanCacheEntry {
  /** 缓存根（正斜杠、去尾斜杠） */
  root: string;
  /** 完整缓存键 */
  key: string;
  /** 扫描结果（相对路径列表） */
  entries: string[];
  /** 写入时间戳 */
  storedAt: number;
  /** 负载字节估算 */
  bytes: number;
}

/** 规范化根路径（正斜杠 + 去尾斜杠）供键与前缀失效使用 */
function normalizeScanRoot(root: string): string {
  return root.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** 计算缓存键：根路径 + 完整遍历选项的稳定序列化 */
export function computeFsScanCacheKey(root: string, options: FsWalkOptions): string {
  const ignore = [...options.ignoreDirs].map((s) => s.trim()).filter(Boolean).sort().join('\u0000');
  return [
    normalizeScanRoot(root),
    String(options.includeDotDirs),
    String(options.followLinks),
    String(options.respectGitignore === true),
    String(options.maxFiles),
    ignore,
  ].join('\u0001');
}

/** 估算扫描结果负载字节（向量容量 + 路径字符串按 UTF-16 计入） */
export function estimateScanBytes(entries: readonly string[]): number {
  let bytes = entries.length * 8;
  for (const entry of entries) {
    bytes += (entry.length + 1) * 2;
  }
  return bytes;
}

/** 缓存查询结果 */
export interface FsScanCacheLookup {
  /** 是否命中（TTL 内） */
  hit: boolean;
  /** 命中的结果副本（未命中为空数组） */
  entries: string[];
  /** 缓存年龄（毫秒；未命中为 0） */
  ageMs: number;
}

/** 目录扫描缓存 */
export class FsScanCache {
  #byKey = new Map<string, FsScanCacheEntry>();
  #policy: FsScanCachePolicy;
  #now: () => number;
  /** 失效代数：外部改动后递增，阻止在途扫描写回陈旧结果 */
  #generation = 0;

  constructor(policy: FsScanCachePolicy = DEFAULT_FS_SCAN_CACHE_POLICY, now: () => number = Date.now) {
    this.#policy = policy;
    this.#now = now;
  }

  /** 当前条目数（供观测/测试） */
  get size(): number {
    return this.#byKey.size;
  }

  /** 当前失效代数（供观测/测试） */
  get generation(): number {
    return this.#generation;
  }

  /** 清除所有条目并推进代数 */
  clear(): void {
    this.#byKey.clear();
    this.#generation += 1;
  }

  /** 移除全部过期条目 */
  #evictExpired(): void {
    if (this.#policy.ttlMs <= 0) {
      this.#byKey.clear();
      return;
    }
    const now = this.#now();
    for (const [key, entry] of this.#byKey) {
      if (now - entry.storedAt >= this.#policy.ttlMs) {
        this.#byKey.delete(key);
      }
    }
  }

  /**
   * 查询缓存：TTL 内命中返回结果副本与年龄；同时清理过期条目。
   * @param root 扫描根
   * @param options 遍历选项（参与键分区）
   */
  lookup(root: string, options: FsWalkOptions): FsScanCacheLookup {
    this.#evictExpired();
    const key = computeFsScanCacheKey(root, options);
    const entry = this.#byKey.get(key);
    if (!entry) {
      return { hit: false, entries: [], ageMs: 0 };
    }
    return { hit: true, entries: entry.entries.slice(), ageMs: this.#now() - entry.storedAt };
  }

  /**
   * 写入缓存：超条目/字节上限时按最旧淘汰；超大或已过期结果不保留。
   * @param root 扫描根
   * @param options 遍历选项
   * @param entries 扫描结果
   * @param startGeneration 扫描开始时的失效代数（传入后中途失效则拒绝写回）
   */
  store(
    root: string,
    options: FsWalkOptions,
    entries: readonly string[],
    startGeneration?: number,
  ): void {
    if (this.#policy.ttlMs <= 0 || this.#policy.maxEntries <= 0 || this.#policy.maxBytes <= 0) {
      return;
    }
    if (startGeneration !== undefined && startGeneration !== this.#generation) {
      return;
    }
    const bytes = estimateScanBytes(entries);
    if (bytes > this.#policy.maxBytes) {
      return;
    }
    this.#evictExpired();
    const key = computeFsScanCacheKey(root, options);
    this.#byKey.set(key, {
      root: normalizeScanRoot(root),
      key,
      entries: entries.slice(),
      storedAt: this.#now(),
      bytes,
    });
    this.#evictOverflow();
  }

  /** 条目数或负载超限时按写入时间淘汰最旧条目 */
  #evictOverflow(): void {
    let totalBytes = 0;
    for (const entry of this.#byKey.values()) {
      totalBytes += entry.bytes;
    }
    if (this.#byKey.size <= this.#policy.maxEntries && totalBytes <= this.#policy.maxBytes) {
      return;
    }
    const ordered = [...this.#byKey.values()].sort((a, b) => a.storedAt - b.storedAt);
    for (const entry of ordered) {
      if (this.#byKey.size <= this.#policy.maxEntries && totalBytes <= this.#policy.maxBytes) {
        break;
      }
      this.#byKey.delete(entry.key);
      totalBytes -= entry.bytes;
    }
  }

  /**
   * 失效：无路径清空全部；有路径删除缓存根为其前缀的所有条目（覆盖新建/删除/重命名）。
   * @param targetPath 目标路径（可选）
   */
  invalidate(targetPath?: string): void {
    if (!targetPath) {
      this.#generation += 1;
      this.#byKey.clear();
      return;
    }
    this.invalidateMany([targetPath]);
  }

  /**
   * 批量失效：一次递增代数并删除命中任一路径前缀的条目。
   * @param targetPaths 目标路径列表（空数组不作废任何在途扫描）
   */
  invalidateMany(targetPaths: readonly string[]): void {
    if (targetPaths.length === 0) {
      return;
    }
    this.#generation += 1;
    const targets = targetPaths.map(normalizeScanRoot).filter((target) => target.length > 0);
    for (const [key, entry] of this.#byKey) {
      if (targets.some((target) => target === entry.root || target.startsWith(`${entry.root}/`))) {
        this.#byKey.delete(key);
      }
    }
  }
}

/** 在途扫描（同一缓存 + 键只执行一次） */
interface ScanFlight {
  /** 扫描开始时的失效代数 */
  generation: number;
  /** 扫描结果 */
  promise: Promise<string[]>;
}

/** 每个缓存实例的在途扫描表 */
const scanFlights = new WeakMap<FsScanCache, Map<string, ScanFlight>>();

/** 取缓存实例的在途扫描表 */
function flightsOf(cache: FsScanCache): Map<string, ScanFlight> {
  let flights = scanFlights.get(cache);
  if (!flights) {
    flights = new Map();
    scanFlights.set(cache, flights);
  }
  return flights;
}

/**
 * 带缓存的异步扫描执行：命中即返回副本；空结果且缓存年龄达标时重跑一次；
 * 未命中则执行扫描并写缓存。并发同键扫描合并为一次，失效代变化后拒绝陈旧写回。
 * @param cache 缓存实例
 * @param root 扫描根
 * @param options 遍历选项
 * @param scan 异步扫描函数（root/options → 相对路径列表）
 * @param policy 缓存策略（默认缺省策略）
 */
export async function runCachedScanAsync(
  cache: FsScanCache,
  root: string,
  options: FsWalkOptions,
  scan: (root: string, options: FsWalkOptions) => Promise<string[]>,
  policy: FsScanCachePolicy = DEFAULT_FS_SCAN_CACHE_POLICY,
): Promise<string[]> {
  const lookup = cache.lookup(root, options);
  const recheckMs = policy.emptyRecheckMs;
  if (lookup.hit && !(recheckMs > 0 && lookup.entries.length === 0 && lookup.ageMs >= recheckMs)) {
    return lookup.entries;
  }
  const key = computeFsScanCacheKey(root, options);
  const flights = flightsOf(cache);
  const existing = flights.get(key);
  if (existing && existing.generation === cache.generation) {
    return existing.promise;
  }
  const startGeneration = cache.generation;
  const promise = (async (): Promise<string[]> => {
    const entries = await scan(root, options);
    cache.store(root, options, entries, startGeneration);
    return entries;
  })();
  flights.set(key, { generation: startGeneration, promise });
  try {
    return await promise;
  } finally {
    const current = flights.get(key);
    if (current?.promise === promise) {
      flights.delete(key);
    }
  }
}
