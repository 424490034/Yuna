/**
 * TTS 预合成缓存纯核心
 *
 * 口径：
 * - 按「引擎 + 参数 + 文本」指纹保存已合成的音频文件路径；
 * - 播放命中的条目立即取走（一次性消费），避免长期占用磁盘/内存；
 * - 容量与条目数双重上限，超限按最近最少使用淘汰；
 * - 全部操作无 IO，便于单测覆盖。
 */

/** 预合成条目（键 → 音频文件路径） */
export interface PreparedEntry {
  /** 音频文件绝对路径 */
  filePath: string;
  /** 指纹 */
  key: string;
  /** 进入缓存时间（毫秒） */
  at: number;
}

/** 预合成缓存选项 */
export interface PreparedCacheOptions {
  /** 条目数上限（缺省 8） */
  maxEntries?: number;
  /** 总字节上限（缺省 96MB；内存预取给到足够容纳数段长音频） */
  maxBytes?: number;
}

/** 默认条目数上限 */
export const PREPARED_MAX_ENTRIES = 8;

/** 默认总字节上限（96MB） */
export const PREPARED_MAX_BYTES = 96 * 1024 * 1024;

/**
 * 预合成缓存（纯内存索引，文件生命周期由调用方清理）
 */
export class PreparedAudioCache {
  /** 键 → 条目 */
  #entries = new Map<string, PreparedEntry>();
  /** 键 → 字节数 */
  #sizes = new Map<string, number>();
  /** 键 → 在途预合成任务 */
  #inflight = new Map<string, Promise<void>>();
  /** 条目数上限 */
  #maxEntries: number;
  /** 总字节上限 */
  #maxBytes: number;
  /** 当前总字节 */
  #totalBytes = 0;
  /** 代次（清空时递增，用于让在途预合成放弃写入） */
  #epoch = 0;

  constructor(options: PreparedCacheOptions = {}) {
    this.#maxEntries = Math.max(1, options.maxEntries ?? PREPARED_MAX_ENTRIES);
    this.#maxBytes = Math.max(0, options.maxBytes ?? PREPARED_MAX_BYTES);
  }

  /** 当前代次（清空后变化） */
  get epoch(): number {
    return this.#epoch;
  }

  /** 当前条目数 */
  get size(): number {
    return this.#entries.size;
  }

  /** 当前总字节 */
  get totalBytes(): number {
    return this.#totalBytes;
  }

  /**
   * 存入预合成条目（同键覆盖）
   * @param key 指纹
   * @param filePath 音频文件路径
   * @param bytes 音频字节数
   * @param now 当前时间（测试可注入）
   * @returns 因容量淘汰而被丢弃的条目（调用方负责删除文件）
   */
  put(key: string, filePath: string, bytes: number, now = Date.now()): PreparedEntry[] {
    this.#drop(key);
    this.#entries.set(key, { key, filePath, at: now });
    this.#sizes.set(key, Math.max(0, bytes));
    this.#totalBytes += Math.max(0, bytes);
    return this.#evict();
  }

  /**
   * 取走条目（一次性消费：命中即从缓存移除）
   * @param key 指纹
   * @returns 命中的条目；未命中返回 null
   */
  take(key: string): PreparedEntry | null {
    const entry = this.#entries.get(key);
    if (!entry) {
      return null;
    }
    this.#drop(key);
    return entry;
  }

  /** 窥视条目（不移除） */
  peek(key: string): PreparedEntry | null {
    return this.#entries.get(key) ?? null;
  }

  /**
   * 登记同键在途预合成任务（同键复用首个任务，避免重复合成）
   * @param key 指纹
   * @param task 预合成任务
   * @returns 该键当前在途任务
   */
  runInflight(key: string, task: () => Promise<void>): Promise<void> {
    const existing = this.#inflight.get(key);
    if (existing) {
      return existing;
    }
    // info 记录登记时代次：清空后旧任务结算不得移除新登记的同键任务
    const epoch = this.#epoch;
    const run = task().finally(() => {
      if (epoch === this.#epoch) {
        this.#inflight.delete(key);
      }
    });
    this.#inflight.set(key, run);
    return run;
  }

  /**
   * 读取同键在途预合成任务
   * @param key 指纹
   * @returns 在途任务；无在途任务返回 undefined
   */
  pending(key: string): Promise<void> | undefined {
    return this.#inflight.get(key);
  }

  /**
   * 清空并返回全部条目（调用方负责删除文件）
   * @returns 被清空的条目
   */
  clear(): PreparedEntry[] {
    const dropped = [...this.#entries.values()];
    this.#entries.clear();
    this.#sizes.clear();
    this.#totalBytes = 0;
    // info 代次递增：在途预合成完成后据此丢弃，避免中断后仍写入缓存
    this.#epoch += 1;
    this.#inflight.clear();
    return dropped;
  }

  /** 移除指定键并扣减字节 */
  #drop(key: string): void {
    if (!this.#entries.has(key)) {
      return;
    }
    this.#entries.delete(key);
    this.#totalBytes -= this.#sizes.get(key) ?? 0;
    this.#sizes.delete(key);
  }

  /** 按容量上限淘汰最近最少使用条目 */
  #evict(): PreparedEntry[] {
    const dropped: PreparedEntry[] = [];
    while (
      this.#entries.size > this.#maxEntries ||
      (this.#maxBytes > 0 && this.#totalBytes > this.#maxBytes)
    ) {
      let oldest: PreparedEntry | null = null;
      for (const entry of this.#entries.values()) {
        if (!oldest || entry.at < oldest.at) {
          oldest = entry;
        }
      }
      if (!oldest) {
        break;
      }
      this.#drop(oldest.key);
      dropped.push(oldest);
    }
    return dropped;
  }
}
