/**
 * judgmentCache — 统一判官结果缓存（消息指纹 → 判定值）
 *
 * TTL 过期失效 + 容量上限 FIFO 淘汰（淘汰口径与既有续跑判定缓存一致），
 * 同指纹判定在 TTL 内直接本地命中，不重复调用模型。
 * 判定值泛型：判官各消费方可缓存档位、布尔等任意判定结论。
 */

/** 缓存条目默认存活时长（30 分钟：跨轮复用且不长期滞留陈旧判定） */
export const JUDGMENT_CACHE_TTL_MS = 30 * 60 * 1000;

/** 缓存条目默认容量上限（与既有续跑判定缓存一致） */
export const JUDGMENT_CACHE_MAX_ENTRIES = 200;

/** 缓存选项 */
export interface JudgmentCacheOptions {
  /** 条目存活时长（缺省取 JUDGMENT_CACHE_TTL_MS） */
  ttlMs?: number;
  /** 容量上限（缺省取 JUDGMENT_CACHE_MAX_ENTRIES） */
  maxEntries?: number;
  /** 时钟源（测试可注入受控时钟，缺省系统时间） */
  now?: () => number;
}

/** 缓存条目 */
interface JudgmentCacheEntry<V> {
  /** 判定值 */
  value: V;
  /** 写入时刻（TTL 计算基准） */
  storedAt: number;
}

/** 统一判官结果缓存（FIFO 淘汰，命中不刷新顺序，与既有续跑判定缓存口径一致） */
export class JudgmentCache<V> {
  /** key → 条目（Map 插入序即淘汰序） */
  private readonly entries = new Map<string, JudgmentCacheEntry<V>>();
  /** 条目存活时长 */
  private readonly ttlMs: number;
  /** 容量上限 */
  private readonly maxEntries: number;
  /** 时钟源 */
  private readonly now: () => number;

  constructor(options: JudgmentCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? JUDGMENT_CACHE_TTL_MS;
    this.maxEntries = options.maxEntries ?? JUDGMENT_CACHE_MAX_ENTRIES;
    this.now = options.now ?? Date.now;
  }

  /**
   * 读取缓存：命中返回判定值；过期条目即时删除并返回 undefined。
   *
   * @param key 缓存键（消息指纹）
   * @param at 读取时刻（缺省时钟源）
   * @returns 判定值或 undefined
   */
  get(key: string, at: number = this.now()): V | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return undefined;
    }
    if (at - entry.storedAt >= this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  /**
   * 写入缓存：容量已满先淘汰最早条目（FIFO）。
   *
   * @param key 缓存键
   * @param value 判定值
   * @param at 写入时刻（缺省时钟源）
   */
  set(key: string, value: V, at: number = this.now()): void {
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) {
        this.entries.delete(oldest);
      }
    }
    this.entries.set(key, { value, storedAt: at });
  }

  /**
   * 删除指定条目（主动失效）。
   *
   * @param key 缓存键
   */
  delete(key: string): void {
    this.entries.delete(key);
  }

  /**
   * 当前条目数量（观测/测试用）。
   *
   * @returns 条目数
   */
  size(): number {
    return this.entries.size;
  }

  /** 清空全部条目 */
  clear(): void {
    this.entries.clear();
  }
}

/**
 * 消息指纹：FNV-1a 32 位哈希 + 长度前缀（避免长文本直接作 key，
 * 与既有续跑判定缓存键同口径，保证迁移前后缓存命中特性一致）。
 *
 * @param text 消息文本
 * @returns 指纹键
 */
export function judgmentFingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length}:${(hash >>> 0).toString(16)}`;
}
