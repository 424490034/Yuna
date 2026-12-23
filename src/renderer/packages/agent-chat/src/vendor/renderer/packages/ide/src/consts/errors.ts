/** ide 独立页面 — 错误消息常量映射表，key 为错误码，value 为用户可读的错误提示 */
export const ErrorMessageRecord = {
  // info 通用错误
  REQUEST_FAILED: '请求失败，请稍后重试',
  REQUEST_TIMEOUT: '请求超时，请检查网络连接',
  UNAUTHORIZED: '认证失败，请重新登录',
} as const;
