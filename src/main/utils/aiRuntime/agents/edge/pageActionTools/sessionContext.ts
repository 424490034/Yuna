// info F37-AI浏览器智能体 会话上下文工具
// info 提供从 requestContext 读取当前 conversationId 的统一入口
// info 重构：从废弃的 elementIndexStore 抽离，所有页面操作工具共用

import { getRequestContextValue } from '../../../core/requestContext';

/**
 * 获取当前会话的 conversationId（从 requestContext 读取）
 * @returns conversationId，未找到抛出错误
 */
export function getConversationId(): string {
  // info 从请求上下文读取会话 ID
  const conversationId = getRequestContextValue<string>('conversationId');
  if (!conversationId) {
    throw new Error('无法获取 conversationId，请确保在 Edge AI 会话中调用');
  }
  return conversationId;
}
