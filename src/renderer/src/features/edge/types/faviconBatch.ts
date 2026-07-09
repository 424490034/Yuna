// info Favicon 批量任务进度
export interface FaviconBatchProgress {
  // info 已处理数
  processed: number;
  // info 总数
  total: number;
  // info 成功数
  successCount: number;
  // info 失败数
  failedCount: number;
}
