// info Agent Session API 重试状态类型
// info 当 Claude Agent SDK 发出 system/api_retry 事件时，SDK 在重新发起失败的 API 请求前进行退避
// info 该状态通过共享缓存传递（不持久化为会话内容），在内容恢复、轮次结束、错误、取消或连接关闭时清除
// info errorCategory 为 SDK 的安全错误枚举（SDKAssistantMessageError: 'rate_limit' | 'server_error' 等），
// info 此处以纯字符串类型定义，避免 @shared 层携带 SDK 依赖

// info API 重试信息
export interface AgentSessionApiRetryInfo {
  // info 当前重试次数
  attempt: number;
  // info 最大重试次数
  maxRetries: number;
  // info 重试延迟（毫秒）
  retryDelayMs: number;
  // info 错误 HTTP 状态码
  errorStatus: number | null;
  // info 错误类别（'rate_limit' | 'server_error' 等）
  errorCategory: string;
  // info 当退避属于子智能体而非主轮次时设置
  subagentType?: string;
}

// info API 重试状态联合类型
export type AgentSessionApiRetryState =
  | { status: 'idle' }
  | (AgentSessionApiRetryInfo & {
      status: 'retrying';
      // info 本次重试退避开始时间（渲染端从此时间点开始倒计时 retryDelayMs）
      startedAt: string;
    });

// info 共享缓存 key 生成函数
export const AGENT_SESSION_API_RETRY_CACHE_KEY = (
  sessionId: string,
) => `agent.session.api_retry.${sessionId}` as const;