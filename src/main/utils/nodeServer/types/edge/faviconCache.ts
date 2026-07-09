// info Edge Favicon缓存数据库模型
export interface EdgeFaviconCacheModel {
  // info 主键
  id: string;
  // info 规范化后的页面URL
  pageUrl: string;
  // info 页面域名
  pageDomain: string;
  // info 图标原始URL
  faviconUrl?: string;
  // info base64编码的图标数据(不含 data: 前缀)
  data?: string;
  // info MIME类型
  mimeType?: string;
  // info 图标宽度(px)
  width?: number;
  // info 图标高度(px)
  height?: number;
  // info 原始字节数
  byteSize?: number;
  // info 最后访问时间(毫秒时间戳)
  lastAccessAt: number;
  // info 累计抓取次数
  fetchCount: number;
  // info 最后抓取时间(毫秒时间戳)
  lastFetchAt?: number;
  // info 最后一次抓取失败的错误信息
  lastError?: string;
  // info 创建时间(毫秒时间戳)
  createTime: number;
  // info 更新时间(毫秒时间戳)
  updateTime: number;
}

// info Favicon缓存查询返回数据
export interface EdgeFaviconCacheData {
  // info 规范化后的页面URL
  pageUrl: string;
  // info 完整的 data URL(可直接作为 img src)
  dataUrl: string;
  // info MIME类型
  mimeType: string;
  // info 图标宽度(px)
  width?: number;
  // info 图标高度(px)
  height?: number;
}

// info Favicon缓存单个查询请求
export interface EdgeFaviconQueryRequest {
  // info 页面URL(原始传入,后端会规范化)
  pageUrl: string;
  // info 是否更新最后访问时间(默认 true,作为LRU依据)
  touch?: boolean;
}

// info Favicon缓存单个查询响应
export type EdgeFaviconQueryResponse = EdgeFaviconCacheData | null;

// info Favicon缓存批量查询请求
export interface EdgeFaviconQueryBatchRequest {
  // info 页面URL列表
  pageUrls: string[];
  // info 是否更新最后访问时间
  touch?: boolean;
}

// info Favicon缓存批量查询响应
export interface EdgeFaviconQueryBatchResponse {
  // info 缓存映射,key 为传入的 pageUrl,value 为缓存数据(未命中为 null)
  items: Record<string, EdgeFaviconCacheData | null>;
  // info 命中数
  hitCount: number;
  // info 未命中数
  missCount: number;
}

// info Favicon抓取优先级
export type EdgeFaviconRefreshPriority = 'high' | 'normal';

// info Favicon抓取跳过原因
export type EdgeFaviconRefreshSkipReason =
  // info 缓存仍然有效
  | 'cache_valid'
  // info 最近多次失败冷却中
  | 'recently_failed'
  // info 任务队列已满
  | 'queue_full';

// info Favicon抓取单个请求
export interface EdgeFaviconRefreshRequest {
  // info 页面URL
  pageUrl: string;
  // info 提示favicon URL(webview 已抓到的优先用)
  hintFaviconUrl?: string;
  // info 是否强制刷新(默认 false,缓存有效则跳过)
  force?: boolean;
  // info 优先级
  priority?: EdgeFaviconRefreshPriority;
}

// info Favicon抓取单个响应
export interface EdgeFaviconRefreshResponse {
  // info 是否已入队
  queued: boolean;
  // info 任务ID
  taskId?: string;
  // info 跳过原因
  skipReason?: EdgeFaviconRefreshSkipReason;
}

// info Favicon批量抓取请求
export interface EdgeFaviconBatchRefreshRequest {
  // info 页面URL列表
  pageUrls: string[];
  // info 是否强制刷新
  force?: boolean;
}

// info Favicon批量抓取响应
export interface EdgeFaviconBatchRefreshResponse {
  // info 任务ID
  taskId: string;
  // info 总数
  total: number;
  // info 已入队数(去重后)
  queued: number;
  // info 跳过数
  skipped: number;
}

// info Favicon取消批量任务请求
export interface EdgeFaviconCancelBatchRequest {
  // info 任务ID
  taskId: string;
}

// info Favicon取消批量任务响应
export interface EdgeFaviconCancelBatchResponse {
  // info 是否成功取消
  success: boolean;
  // info 取消前已完成数
  processedBeforeCancel: number;
}

// info Favicon手动清理请求
export interface EdgeFaviconCleanupRequest {
  // info 最大保留条数(默认 5000)
  maxCount?: number;
  // info 过期时间(毫秒,默认 30 天)
  expiredMs?: number;
  // info 是否仅清理失败的记录
  onlyFailed?: boolean;
}

// info Favicon手动清理响应
export interface EdgeFaviconCleanupResponse {
  // info 清理前总数
  beforeCount: number;
  // info 清理后总数
  afterCount: number;
  // info 删除条数
  deletedCount: number;
  // info 耗时(毫秒)
  durationMs: number;
}

// info Favicon缓存统计请求(无入参)
export type EdgeFaviconStatsRequest = Record<string, never>;

// info Favicon任务队列状态
export interface EdgeFaviconTaskQueueStats {
  // info 队列中待处理任务数
  pending: number;
  // info 正在处理的任务数
  running: number;
  // info 今日已完成任务数
  completedToday: number;
}

// info Favicon缓存统计响应
export interface EdgeFaviconStatsResponse {
  // info 总条数
  totalCount: number;
  // info 总占用字节(base64 编码后)
  totalBytes: number;
  // info 平均单个占用字节
  avgBytes: number;
  // info 有 data 字段的条数
  validCount: number;
  // info 失败条数(lastError 非空)
  failedCount: number;
  // info 7 天内抓取数
  recentFetchCount: number;
  // info 最早记录时间(毫秒)
  oldestRecordAt?: number;
  // info 最近记录时间(毫秒)
  newestRecordAt?: number;
  // info 任务队列状态
  taskQueue: EdgeFaviconTaskQueueStats;
}

// info Favicon抓取结果(供 FaviconService 内部使用)
export interface FaviconFetchResult {
  // info 是否成功
  success: boolean;
  // info 图标原始URL
  faviconUrl?: string;
  // info base64 数据(不含 data: 前缀)
  data?: string;
  // info MIME类型
  mimeType?: string;
  // info 宽度
  width?: number;
  // info 高度
  height?: number;
  // info 原始字节数
  byteSize?: number;
  // info 失败原因
  error?: string;
}

// info Favicon单条任务参数
export interface FaviconTaskItem {
  // info 任务ID
  taskId: string;
  // info 页面URL
  pageUrl: string;
  // info 提示favicon URL(webview 已抓到的)
  hintFaviconUrl?: string;
  // info 是否强制刷新
  force: boolean;
  // info 重试次数
  retryCount: number;
  // info 优先级
  priority: EdgeFaviconRefreshPriority;
  // info 所属批量任务ID(用于完成后回调更新批量进度)
  batchTaskId?: string;
}

// info Favicon批量任务状态
export interface FaviconBatchTaskStatus {
  // info 任务ID
  taskId: string;
  // info 总数
  total: number;
  // info 已处理数
  processed: number;
  // info 成功数
  successCount: number;
  // info 失败数
  failedCount: number;
  // info 任务状态
  status: 'running' | 'done' | 'cancelled';
  // info 任务开始时间(毫秒)
  startedAt: number;
  // info 任务结束时间(毫秒)
  finishedAt?: number;
  // info 当前正在处理的URL
  currentUrl?: string;
}

// info Favicon更新事件载荷(WebSocket 推送)
export interface EdgeFaviconUpdatedEvent {
  // info 页面URL
  pageUrl: string;
  // info 完整的 data URL
  dataUrl: string;
  // info MIME类型
  mimeType: string;
}

// info Favicon批量任务进度事件载荷
export interface EdgeFaviconBatchProgressEvent {
  // info 任务ID
  taskId: string;
  // info 已处理数
  processed: number;
  // info 总数
  total: number;
  // info 成功数
  successCount: number;
  // info 失败数
  failedCount: number;
  // info 当前URL
  currentUrl?: string;
}

// info Favicon批量任务完成事件载荷
export interface EdgeFaviconBatchDoneEvent {
  // info 任务ID
  taskId: string;
  // info 成功数
  successCount: number;
  // info 失败数
  failedCount: number;
  // info 总耗时(毫秒)
  durationMs: number;
}

// info Favicon抓取失败事件载荷
export interface EdgeFaviconFetchFailedEvent {
  // info 页面URL
  pageUrl: string;
  // info 错误信息
  error: string;
}
