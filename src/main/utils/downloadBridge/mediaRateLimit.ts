import {
  MEDIA_RATE_MAX_CONCURRENT,
  MEDIA_RATE_MAX_REQUESTS,
  MEDIA_RATE_WINDOW_MS,
} from './constants';
import { BridgeError } from './errors';

/** 客户端媒体流计数 */
interface MediaRateEntry {
  /** 窗口内提交时间戳 */
  timestamps: number[];
  /** 当前并发数 */
  active: number;
}

/** 媒体流限流配置 */
export interface MediaRateLimiterOptions {
  /** 时钟 */
  now?: () => number;
  /** 统计窗口 */
  windowMs?: number;
  /** 窗口内最大请求数 */
  maxRequests?: number;
  /** 最大并发数 */
  maxConcurrent?: number;
}

/** 媒体流限流器 */
export interface MediaRateLimiter {
  /**
   * 申请一次媒体流提交配额
   * @param clientId 客户端标识
   * @returns 释放函数
   */
  begin(clientId: string): () => void;
}

/**
 * 创建媒体流限流器
 * @param options 配置
 * @returns 限流器
 */
export const createMediaRateLimiter = (
  options: MediaRateLimiterOptions = {},
): MediaRateLimiter => {
  const now = options.now ?? Date.now;
  const windowMs = options.windowMs ?? MEDIA_RATE_WINDOW_MS;
  const maxRequests = options.maxRequests ?? MEDIA_RATE_MAX_REQUESTS;
  const maxConcurrent = options.maxConcurrent ?? MEDIA_RATE_MAX_CONCURRENT;
  const entries = new Map<string, MediaRateEntry>();

  return {
    begin(clientId: string): () => void {
      const timestamp = now();
      const entry = entries.get(clientId) ?? { timestamps: [], active: 0 };
      entry.timestamps = entry.timestamps.filter(
        (item) => timestamp - item < windowMs,
      );
      if (
        entry.active >= maxConcurrent ||
        entry.timestamps.length >= maxRequests
      ) {
        entries.set(clientId, entry);
        throw new BridgeError('rate-limited', '媒体流提交过于频繁', 429);
      }
      entry.timestamps.push(timestamp);
      entry.active += 1;
      entries.set(clientId, entry);
      let released = false;
      return () => {
        if (released) {
          return;
        }
        released = true;
        entry.active = Math.max(0, entry.active - 1);
      };
    },
  };
};
