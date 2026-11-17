import type { MediaDownloadLimits } from './types';

/** 默认媒体下载限制 */
export const DEFAULT_MEDIA_LIMITS: MediaDownloadLimits = {
  /** 清单最大 4MB */
  manifestBytes: 4 * 1024 * 1024,
  /** 最大 3000 个分片 */
  maxSegments: 3000,
  /** 并发下载 4 个分片 */
  concurrentSegments: 4,
  /** 单任务最大 4GB */
  totalBytes: 4 * 1024 * 1024 * 1024,
  /** 单分片最大 64MB */
  segmentBytes: 64 * 1024 * 1024,
  /** 密钥最大 64KB */
  keyBytes: 64 * 1024,
  /** 最多 5 次重定向 */
  redirects: 5,
  /** 请求超时 30 秒 */
  requestTimeoutMs: 30_000,
  /** 同时最多 2 个任务 */
  maxActiveTasks: 2,
  /** mux 超时 30 分钟 */
  muxTimeoutMs: 30 * 60 * 1000,
  /** 单分片自行重试 3 次 */
  segmentRetries: 3,
  /** 分片状态轮询 700 毫秒 */
  segmentPollMs: 700,
};

/** 支持的输出扩展名 */
export const MEDIA_OUTPUT_EXTENSIONS = ['.mp4', '.mkv', '.ts'] as const;

/** 默认输出扩展名 */
export const MEDIA_DEFAULT_EXTENSION = '.mp4';

/** 允许透传的请求头 */
export const MEDIA_SAFE_HEADERS = new Set([
  'accept',
  'accept-language',
  'origin',
]);

/** 解码 DRM 关键字 */
export const MEDIA_DRM_KEYWORDS = [
  'widevine',
  'playready',
  'fairplay',
  'streamingkeydelivery',
  'skd://',
  'clearkey',
];

/** HLS DRM 标记 */
export const HLS_DRM_TAGS = [
  '#EXT-X-FAXS-CM',
  '#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES',
  'com.apple.streamingkeydelivery',
];

/** 允许的 HLS 密钥算法 */
export const HLS_SUPPORTED_KEY_METHODS = ['AES-128'] as const;

/** 临时目录前缀 */
export const MEDIA_TEMP_PREFIX = 'yuna-media-download-';

/** 进度更新最小间隔（毫秒） */
export const MEDIA_PROGRESS_INTERVAL_MS = 250;
