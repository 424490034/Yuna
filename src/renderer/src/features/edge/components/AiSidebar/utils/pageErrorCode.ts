// info F37-AI浏览器智能体 渲染端页面操作错误码推断
// info 仅用于 renderer 侧（pagePerceiver/pageOperator）的 catch 错误码归一
// info 注意：最终面向 AI 的错误码由主进程 pageActionErrors.inferErrorCode 决定（bridge 仅回传 error 文本）

import type { PageActionErrorCode } from '../../../../../../../main/utils/aiRuntime/agents/edge/types';

/**
 * 根据错误信息推断页面操作错误码（渲染端版本）
 * 与主进程 pageActionErrors.inferErrorCode 保持一致逻辑，但不跨进程导入运行时函数
 * @param errorMessage 错误信息字符串
 * @returns 对应的 PageActionErrorCode
 */
export function inferRendererErrorCode(errorMessage: string): PageActionErrorCode {
  // info WebView 未就绪（ref 为空 / 会话未注册）
  if (errorMessage.includes('WEBVIEW_NOT_READY') || errorMessage.includes('WebView 未就绪')) {
    return 'WEBVIEW_NOT_READY';
  }
  // info executeJavaScript 执行失败（guest 未就绪 / 导航中 / 渲染进程异常）
  if (
    errorMessage.includes('Script failed to execute') ||
    errorMessage.includes('GUEST_VIEW_MANAGER_CALL')
  ) {
    return 'WEBVIEW_NOT_READY';
  }
  // info CSP 阻止 / 协议不支持
  if (errorMessage.includes('CSP') || errorMessage.includes('CSP_BLOCKED')) {
    return 'CSP_BLOCKED';
  }
  // info 超时
  if (errorMessage.includes('超时') || errorMessage.includes('timeout')) {
    return 'TIMEOUT';
  }
  // info 会话不可用归为 webview 未就绪
  if (errorMessage.includes('会话') && errorMessage.includes('不可用')) {
    return 'WEBVIEW_NOT_READY';
  }
  // info 默认超时
  return 'TIMEOUT';
}
