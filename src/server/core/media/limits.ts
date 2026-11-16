import type { MediaLimits } from './types';

/** 默认媒体下载限制 */
export const DEFAULT_MEDIA_LIMITS: MediaLimits = {
  /** 清单最大 4MB */
  manifestBytes: 4 * 1024 * 1024,
  /** 最多 3000 个分片 */
  maxSegments: 3000,
  /** 并发 4 个分片 */
  concurrentSegments: 4,
  /** 单分片最大 64MB */
  segmentBytes: 64 * 1024 * 1024,
  /** 密钥最大 64KB */
  keyBytes: 64 * 1024,
  /** 最多 5 次重定向 */
  redirects: 5,
  /** 请求超时 30 秒 */
  requestTimeoutMs: 30_000,
  /** 合并超时 30 分钟 */
  muxTimeoutMs: 30 * 60 * 1000,
  /** 分片最多重试 3 次 */
  segmentRetries: 3,
};

/**
 * 合并媒体限制
 * @param overrides 覆盖项
 * @returns 合并后的限制
 */
export const mergeMediaLimits = (
  overrides: Partial<MediaLimits> = {},
): MediaLimits => ({
  ...DEFAULT_MEDIA_LIMITS,
  ...overrides,
});
