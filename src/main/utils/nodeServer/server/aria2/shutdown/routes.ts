/** 完成后关机接口路由 */
export const COMPLETION_SHUTDOWN_ROUTES = {
  /** 查询当前状态 */
  getState: '/aria2/shutdown/get-state',
  /** 启用或关闭 */
  setEnabled: '/aria2/shutdown/set-enabled',
  /** 取消倒计时 */
  cancel: '/aria2/shutdown/cancel',
} as const;

/** 完成后关机接口路由键 */
export type CompletionShutdownRouteKey =
  (typeof COMPLETION_SHUTDOWN_ROUTES)[keyof typeof COMPLETION_SHUTDOWN_ROUTES];
