/**
 * judgeCacheWorkerCore — find 判官答案缓存的纯核心（主线程与 worker 共用口径）
 *
 * 口径：
 * - 缓存键 = FNV 指纹(`find\0modelId\0规范化请求`)；
 * - 规范化复用统一判定缓存的键排序序列化，保证同构请求命中同一键；
 * - 条目按写入顺序 FIFO 淘汰，超过 TTL 读取即失效。
 */

import {
  JUDGMENT_CACHE_MAX_ENTRIES,
  JUDGMENT_CACHE_TTL_MS,
  judgmentFingerprint,
} from '../../../core/judgment/judgmentCache';
import { stableStringifyJson } from '../../../inference/judgmentAnswerCache';

/** 缓存条目默认存活时长（复用统一判定缓存口径） */
export const FIND_JUDGE_CACHE_TTL_MS = JUDGMENT_CACHE_TTL_MS;

/** 缓存容量上限（复用统一判定缓存口径） */
export const FIND_JUDGE_CACHE_MAX_ENTRIES = JUDGMENT_CACHE_MAX_ENTRIES;

/**
 * 构建 find 判官缓存键：模型 + 规范化请求的指纹。
 *
 * @param modelId 判官模型标识
 * @param request 判定请求（任一可序列化结构）
 * @returns 缓存键
 */
export function findJudgeCacheKey(modelId: string, request: unknown): string {
  return judgmentFingerprint(`find\u0000${modelId}\u0000${stableStringifyJson(request)}`);
}

/** 缓存条目 */
interface FindJudgeCacheEntry {
  /** 模型原始回复文本 */
  value: string;
  /** 写入时刻（TTL 计算基准） */
  storedAt: number;
}

/** find 判官回复缓存（TTL + FIFO，值恒为字符串） */
export class FindJudgeReplyCache {
  /** 键 → 条目（Map 插入序即淘汰序） */
  private readonly entries = new Map<string, FindJudgeCacheEntry>();

  /**
   * @param ttlMs 条目存活时长
   * @param maxEntries 容量上限
   * @param now 时钟源（测试可注入）
   */
  constructor(
    private readonly ttlMs: number = FIND_JUDGE_CACHE_TTL_MS,
    private readonly maxEntries: number = FIND_JUDGE_CACHE_MAX_ENTRIES,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * 读取缓存：命中返回回复文本；过期条目即时删除并返回 undefined。
   *
   * @param key 缓存键
   * @param at 读取时刻（缺省时钟源）
   * @returns 回复文本或 undefined
   */
  get(key: string, at: number = this.now()): string | undefined {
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
   * 写入缓存：容量已满先淘汰最早条目。
   *
   * @param key 缓存键
   * @param value 回复文本
   * @param at 写入时刻（缺省时钟源）
   */
  set(key: string, value: string, at: number = this.now()): void {
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) {
        this.entries.delete(oldest);
      }
    }
    this.entries.set(key, { value, storedAt: at });
  }

  /** 当前条目数量（观测/测试用） */
  size(): number {
    return this.entries.size;
  }

  /** 清空全部条目 */
  clear(): void {
    this.entries.clear();
  }
}
