// info Favicon 缓存模块常量定义

// info 单个 favicon 二进制数据上限(64KB)
export const FAVICON_MAX_BYTE_SIZE = 64 * 1024;

// info 单次抓取超时(8秒)
export const FAVICON_FETCH_TIMEOUT_MS = 8000;

// info 抓取并发上限
export const FAVICON_MAX_CONCURRENCY = 5;

// info 任务队列上限(防止无限增长)
export const FAVICON_QUEUE_MAX_SIZE = 1000;

// info 单次批量抓取 URL 上限
export const FAVICON_BATCH_REFRESH_LIMIT = 1000;

// info 单次批量查询 URL 上限
export const FAVICON_BATCH_QUERY_LIMIT = 500;

// info 任务最大重试次数
export const FAVICON_MAX_RETRY = 1;

// info 失败冷却时间(7天)
export const FAVICON_FAILURE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

// info 触发冷却的失败次数阈值
export const FAVICON_FAILURE_THRESHOLD = 3;

// info 去重窗口(同URL 30秒内重复请求视为同一任务)
export const FAVICON_DEDUP_WINDOW_MS = 30 * 1000;

// info LRU 定时清理间隔(每日 1 次)
export const FAVICON_LRU_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

// info 默认最大保留条数
export const FAVICON_DEFAULT_MAX_COUNT = 5000;

// info 默认过期时间(30天)
export const FAVICON_DEFAULT_EXPIRED_MS = 30 * 24 * 60 * 60 * 1000;

// info HTML 抓取最大字节数(5MB,防止恶意超大页面)
export const FAVICON_HTML_FETCH_MAX_BYTES = 5 * 1024 * 1024;

// info 抓取时使用的 User-Agent
export const FAVICON_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) yuna-platform/1.0 Chrome/120.0.0.0 Safari/537.36';

// info favicon 探测时按 link rel 优先级
export const FAVICON_REL_PRIORITY = [
  'icon',
  'shortcut icon',
  'apple-touch-icon',
  'apple-touch-icon-precomposed',
  'mask-icon',
  'fluid-icon',
] as const;

// info 允许的 MIME 类型
export const FAVICON_ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/bmp',
] as const;

// info WebSocket 事件名
export const FaviconEventName = {
  // info 单个 favicon 抓取成功
  Updated: 'edge:favicon:updated',
  // info 批量任务进度
  BatchProgress: 'edge:favicon:batch:progress',
  // info 批量任务完成
  BatchDone: 'edge:favicon:batch:done',
  // info 单个抓取失败
  FetchFailed: 'edge:favicon:fetch:failed',
} as const;

// info Favicon WebSocket 事件名类型
export type FaviconEventNameType = (typeof FaviconEventName)[keyof typeof FaviconEventName];
