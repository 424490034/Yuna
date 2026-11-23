/**
 * workspaceWalkCacheCore — 工作区遍历共享缓存纯核心（无 IO）。
 *
 * 缓存键 = 根路径 + 完整遍历选项（纳入点目录/忽略集/文件上限/符号链接策略/细节/排序/gitignore 指纹）。
 * 策略：TTL + 条目数/字节双上限（按最旧淘汰）；条目可携带「截断标记 + 快照指纹」，
 * 支持服务层做子树增量刷新（`deleteEntry`/`replaceValue`/`markStale`）；
 * `invalidate(prefix?)` 递增代际并按根前缀丢弃，同趟顺带清除过期条目，避免陈旧快照在写入后滞留。
 */

/** 一次遍历的有效选项（参与缓存键分区） */
export interface WalkOptions {
  /** 是否纳入点开头目录 */
  includeDotDirs: boolean;
  /** 忽略目录集（顺序无关） */
  ignoreDirs: readonly string[];
  /** 文件枚举上限 */
  maxFiles: number;
  /** 符号链接跟随策略 */
  followLinks: 'never' | 'roots' | 'always';
  /** 采集细节：minimal（名+类型）/ full（+mtime+size） */
  detail: 'minimal' | 'full';
  /** 目录内访问顺序 */
  order: 'unordered' | 'path';
  /** .gitignore 级联指纹（可选；规则变化即分属不同缓存键） */
  gitignoreSignature?: string;
}

/** 缓存策略参数 */
export interface WorkspaceWalkCachePolicy {
  /** 条目有效期（毫秒；<=0 关闭缓存） */
  ttlMs: number;
  /** 保留条目上限 */
  maxEntries: number;
  /** 累计负载字节上限 */
  maxBytes: number;
}

/** 默认策略（与既有目录扫描缓存节奏一致） */
export const DEFAULT_WALK_CACHE_POLICY: WorkspaceWalkCachePolicy = {
  ttlMs: 30_000,
  maxEntries: 16,
  maxBytes: 64 * 1024 * 1024,
};

/** 缓存条目 */
interface WalkCacheEntry<T> {
  /** 规范化缓存根 */
  root: string;
  /** 写入时代际 */
  generation: number;
  /** 缓存值 */
  value: T;
  /** 写入时间戳 */
  storedAt: number;
  /** 负载字节估算 */
  bytes: number;
  /** 快照是否因文件上限被截断（截断快照不可做子树增量） */
  truncated?: boolean;
  /** 快照指纹（根/路径规模/mtime/size/gitignore 派生；并发替换守卫用） */
  fingerprint?: string;
}

/** 缓存查询结果 */
export interface WalkCacheLookup<T> {
  /** 是否命中（TTL 内且代际一致） */
  hit: boolean;
  /** 命中值（未命中为 undefined） */
  value: T | undefined;
  /** 缓存年龄（毫秒；未命中为 0） */
  ageMs: number;
  /** 快照是否被文件上限截断 */
  truncated: boolean;
  /** 快照指纹 */
  fingerprint: string | undefined;
}

/** 写入附加元信息（截断标记与指纹） */
export interface WalkCacheStoreMeta {
  /** 快照是否被文件上限截断 */
  truncated?: boolean;
  /** 快照指纹 */
  fingerprint?: string;
}

/** 根迁移重建结论 */
export interface WalkCacheRebaseResult {
  /** 是否执行了重建（同目录或同一迁移已处理过时为 false） */
  rebuilt: boolean;
  /** 迁移后的规范化根 */
  root: string;
  /** 丢弃的旧根条目数 */
  dropped: number;
}

/** 规范化根路径（正斜杠 + 去尾斜杠 + 小写盘符归一由调用方保证大小写语义） */
function normalizeRoot(root: string): string {
  return root.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** 计算缓存键：根 + 遍历选项稳定序列化 */
export function computeWalkCacheKey(root: string, options: WalkOptions): string {
  const ignore = [...options.ignoreDirs].map((s) => s.trim()).filter(Boolean).sort().join('\u0000');
  return [
    normalizeRoot(root),
    String(options.includeDotDirs),
    String(options.followLinks),
    String(options.detail),
    String(options.order),
    String(options.maxFiles),
    ignore,
    options.gitignoreSignature ?? '',
  ].join('\u0001');
}

/**
 * 工作区遍历共享缓存。
 * 泛型值由调用方决定（如相对路径列表）；本核心只负责键分区、TTL 与淘汰。
 */
export class WorkspaceWalkCache<T> {
  #byKey = new Map<string, WalkCacheEntry<T>>();
  #generation = 0;
  // info 已处理过的根迁移（from\u0002to）：同一迁移只重建一次，防每轮重复丢弃与重走
  #rebasedPairs = new Set<string>();
  readonly #policy: WorkspaceWalkCachePolicy;
  readonly #now: () => number;

  constructor(policy: WorkspaceWalkCachePolicy = DEFAULT_WALK_CACHE_POLICY, now: () => number = Date.now) {
    this.#policy = policy;
    this.#now = now;
  }

  /** 当前条目数（观测/测试） */
  get size(): number {
    return this.#byKey.size;
  }

  /** 当前代际（观测/测试） */
  get generation(): number {
    return this.#generation;
  }

  /** 清空全部条目（代际递增，作废在途写入） */
  clear(): void {
    this.#byKey.clear();
    this.#generation += 1;
  }

  /** 移除过期条目 */
  #evictExpired(now: number): void {
    if (this.#policy.ttlMs <= 0) {
      this.#byKey.clear();
      return;
    }
    for (const [key, entry] of this.#byKey) {
      if (now - entry.storedAt >= this.#policy.ttlMs) {
        this.#byKey.delete(key);
      }
    }
  }

  /** 查询缓存：TTL 内返回命中值与年龄（失效按前缀精确丢弃，不用代际门控读取） */
  lookup(root: string, options: WalkOptions): WalkCacheLookup<T> {
    this.#evictExpired(this.#now());
    const entry = this.#byKey.get(computeWalkCacheKey(root, options));
    if (!entry) {
      return { hit: false, value: undefined, ageMs: 0, truncated: false, fingerprint: undefined };
    }
    return {
      hit: true,
      value: entry.value,
      ageMs: this.#now() - entry.storedAt,
      truncated: entry.truncated ?? false,
      fingerprint: entry.fingerprint,
    };
  }

  /**
   * 写入缓存：超限按最旧淘汰；超大或策略关闭时不保留。
   * 传入 `startGeneration` 时，仅当期间无 `invalidate`（代际未变）才写入（防并发在途写入回填陈旧快照）。
   * @param meta 截断标记与快照指纹（可选）
   */
  store(
    root: string,
    options: WalkOptions,
    value: T,
    bytes: number,
    startGeneration?: number,
    meta?: WalkCacheStoreMeta,
  ): void {
    if (this.#policy.ttlMs <= 0 || this.#policy.maxEntries <= 0 || this.#policy.maxBytes <= 0) {
      return;
    }
    if (bytes > this.#policy.maxBytes) {
      return;
    }
    if (startGeneration !== undefined && startGeneration !== this.#generation) {
      return;
    }
    const now = this.#now();
    this.#evictExpired(now);
    this.#byKey.set(computeWalkCacheKey(root, options), {
      root: normalizeRoot(root),
      generation: this.#generation,
      value,
      storedAt: now,
      bytes,
      truncated: meta?.truncated,
      fingerprint: meta?.fingerprint,
    });
    this.#evictOverflow();
  }

  /** 精确删除单条缓存（子树刷新失败/整根重建前使用）；返回是否命中 */
  deleteEntry(root: string, options: WalkOptions): boolean {
    return this.#byKey.delete(computeWalkCacheKey(root, options));
  }

  /**
   * 原位替换已缓存条目的值（子树增量刷新用），刷新写入时间但不换代。
   * 条目缺失时不写入（交由下次查询重建），返回是否替换成功。
   * @param meta 更新后的截断标记与指纹（可选）
   */
  replaceValue(
    root: string,
    options: WalkOptions,
    value: T,
    bytes: number,
    meta?: WalkCacheStoreMeta,
  ): boolean {
    const entry = this.#byKey.get(computeWalkCacheKey(root, options));
    if (!entry || bytes > this.#policy.maxBytes) {
      return false;
    }
    entry.value = value;
    entry.bytes = bytes;
    entry.storedAt = this.#now();
    if (meta?.truncated !== undefined) {
      entry.truncated = meta.truncated;
    }
    if (meta?.fingerprint !== undefined) {
      entry.fingerprint = meta.fingerprint;
    }
    this.#evictOverflow();
    return true;
  }

  /** 仅递增代际作废在途写入，保留现有条目（子树增量刷新前调用） */
  markStale(): void {
    this.#generation += 1;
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
    const ordered = [...this.#byKey.entries()].sort((a, b) => a[1].storedAt - b[1].storedAt);
    for (const [key, entry] of ordered) {
      if (this.#byKey.size <= this.#policy.maxEntries && totalBytes <= this.#policy.maxBytes) {
        break;
      }
      this.#byKey.delete(key);
      totalBytes -= entry.bytes;
    }
  }

  /**
   * 根迁移重建：记录目录丢失/移动后，把旧根条目整批丢弃并换代，让新根下次查询重新遍历。
   *
   * 同目录（归一后相等）不重建；同一 (旧根 → 新根) 迁移只重建一次，
   * 恢复路径每轮都能安全调用。过期条目同趟清理。
   *
   * @param recordedRoot 会话记录的旧根
   * @param currentRoot 当前生效的新根
   * @returns 重建结论
   */
  rebaseRoot(recordedRoot: string, currentRoot: string): WalkCacheRebaseResult {
    const from = normalizeRoot(recordedRoot);
    const to = normalizeRoot(currentRoot);
    if (!from || !to || from === to) {
      return { rebuilt: false, root: to, dropped: 0 };
    }
    const pair = `${from}\u0002${to}`;
    if (this.#rebasedPairs.has(pair)) {
      return { rebuilt: false, root: to, dropped: 0 };
    }
    this.#rebasedPairs.add(pair);
    this.#generation += 1;
    let dropped = 0;
    const now = this.#now();
    for (const [key, entry] of this.#byKey) {
      // info 旧根条目整体丢弃；过期条目同趟清理
      if (entry.root === from || now - entry.storedAt >= this.#policy.ttlMs) {
        this.#byKey.delete(key);
        if (entry.root === from) {
          dropped += 1;
        }
      }
    }
    return { rebuilt: true, root: to, dropped };
  }

  /**
   * 失效：无路径清空全部；有路径删除缓存根为其前缀的条目（覆盖新建/删除/重命名）。
   * 两种路径都同趟清理已过期条目（失效多发生在写后，顺带释放陈旧快照占用的配额）。
   * 无论哪种情况都递增代际，作废并发在途写入。
   */
  invalidate(prefix?: string): void {
    if (!prefix) {
      this.#generation += 1;
      this.#byKey.clear();
      return;
    }
    this.invalidateMany([prefix]);
  }

  /**
   * 批量失效：一次递增代际并删除命中任一前缀的条目，避免监听器逐路径调用时
   * 反复作废同一批在途扫描；空数组视为无失效。
   * @param prefixes 目标路径列表（新建/删除/重命名后的受影响路径）
   */
  invalidateMany(prefixes: readonly string[]): void {
    if (prefixes.length === 0) {
      return;
    }
    this.#generation += 1;
    const targets = prefixes.map(normalizeRoot).filter((target) => target.length > 0);
    const now = this.#now();
    for (const [key, entry] of this.#byKey) {
      // info 命中任一路径前缀（含精确相等）或已过期 → 同趟删除
      if (
        targets.some((target) => target === entry.root || target.startsWith(`${entry.root}/`)) ||
        now - entry.storedAt >= this.#policy.ttlMs
      ) {
        this.#byKey.delete(key);
      }
    }
  }
}
