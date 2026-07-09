// info F37-AI浏览器智能体 页面操作错误处理
// info 统一错误码推断与错误结果创建

import type {
  PageActionError,
  PageActionErrorCode,
  PageActionResponse,
  PagePerceiveResult,
} from '../types';

/**
 * 根据错误信息推断错误码（替代硬编码 TIMEOUT）
 * @param err 错误对象
 * @returns 对应的 PageActionErrorCode
 */
function inferErrorCode(err: unknown): PageActionErrorCode {
  // info 提取错误信息字符串
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('WEBVIEW_NOT_READY') || message.includes('WebView 未就绪')) {
    return 'WEBVIEW_NOT_READY';
  }
  // info webview executeJavaScript 执行失败（guest 未就绪/导航中/渲染进程异常），
  // info 属于 webview 执行上下文问题，比 TIMEOUT 更准确
  if (
    message.includes('Script failed to execute') ||
    message.includes('GUEST_VIEW_MANAGER_CALL')
  ) {
    return 'WEBVIEW_NOT_READY';
  }
  if (message.includes('CSP') || message.includes('CSP_BLOCKED')) {
    return 'CSP_BLOCKED';
  }
  if (message.includes('超时') || message.includes('timeout')) {
    return 'TIMEOUT';
  }
  if (message.includes('会话') && message.includes('不可用')) {
    return 'WEBVIEW_NOT_READY';
  }
  // info 默认返回 TIMEOUT（IPC 层面的未知错误通常是超时相关）
  return 'TIMEOUT';
}

/**
 * 创建错误结果（统一错误码推断）
 * @param err 错误对象
 * @returns PageActionError
 */
export function createErrorResult(err: unknown): PageActionError {
  return {
    success: false,
    error: err instanceof Error ? err.message : String(err),
    errorCode: inferErrorCode(err),
  };
}

/**
 * 格式化操作结果为 JSON 字符串（供 AI 阅读）
 * @param result 操作结果
 * @returns JSON 字符串
 */
export function formatResult(result: PageActionResponse | PagePerceiveResult): string {
  return JSON.stringify(result, null, 2);
}
