/**
 * 消息去重器
 * 使用lru-cache替代自实现LRU逻辑
 * 基于eventId去重，防止Gateway重复推送事件导致消息重复
 * lru-cache提供TTL支持、size计算等高级特性
 */
import { LRUCache } from 'lru-cache';

/* LRU缓存最大容量 */
const MAX_CACHE_SIZE = 1000;

/* 事件ID缓存TTL（毫秒），30分钟后自动淘汰 */
const EVENT_TTL_MS = 30 * 60 * 1000;

/**
 * 消息去重器
 * 基于lru-cache的eventId去重，防止重复消息
 */
export class MessageDeduplicator {
  /* 已见事件ID的LRU缓存（value为时间戳，用于调试） */
  private cache: LRUCache<string, number>;

  constructor() {
    this.cache = new LRUCache<string, number>({
      max: MAX_CACHE_SIZE,
      ttl: EVENT_TTL_MS,
      allowStaleOnFetchAbort: true,
    });
  }

  /**
   * 检查事件是否重复
   * @param eventId 事件唯一ID
   * @returns true表示重复，false表示新事件
   */
  isDuplicate(eventId: string): boolean {
    if (!eventId) return false;
    if (this.cache.has(eventId)) {
      return true;
    }
    this.cache.set(eventId, Date.now());
    return false;
  }

  /**
   * 手动标记事件ID为已见
   * @param eventId 事件唯一ID
   */
  markSeen(eventId: string): void {
    if (!eventId) return;
    this.cache.set(eventId, Date.now());
  }

  /**
   * 清空去重缓存
   */
  clear(): void {
    this.cache.clear();
  }

  /**
   * 获取当前缓存大小
   */
  get size(): number {
    return this.cache.size;
  }
}

/* 全局消息去重器实例 */
let globalDeduplicator: MessageDeduplicator | null = null;

/**
 * 获取全局消息去重器
 * @returns MessageDeduplicator实例
 */
export function getMessageDeduplicator(): MessageDeduplicator {
  if (!globalDeduplicator) {
    globalDeduplicator = new MessageDeduplicator();
  }
  return globalDeduplicator;
}

/**
 * 销毁全局消息去重器
 */
export function disposeMessageDeduplicator(): void {
  if (globalDeduplicator) {
    globalDeduplicator.clear();
    globalDeduplicator = null;
  }
}
