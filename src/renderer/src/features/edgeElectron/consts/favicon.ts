// info Favicon WebSocket 事件名(与后端 faviconConstants 保持同步)

// info Favicon 事件名常量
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

// info Favicon 事件名类型
export type FaviconEventNameType = (typeof FaviconEventName)[keyof typeof FaviconEventName];

