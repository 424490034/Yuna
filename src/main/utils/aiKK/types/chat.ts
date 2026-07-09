import type { AIKKApiResponse } from './api';
import type {
  AIKKAgentDiagnostic,
  AIKKGatewayDiagnostic,
  AIKKQueueDiagnostic,
} from './diagnostic';

export type AIKKChatSource = 'settings-test' | 'desktop' | 'notify' | 'chat-send';

export type AIKKCommunicationTestSource = 'settings-test' | 'desktop' | 'notify';

export interface AIKKChatSendRequest {
  /** 消息内容 */
  message: string;
  /** 请求来源 */
  source?: AIKKChatSource;
  /** 指定 Agent ID */
  agentId?: string;
  /** 请求 ID */
  requestId?: string;
}

export interface AIKKChatSendResult {
  /** 原始 RPC 结果 */
  result: unknown;
  /** 回复内容 */
  reply: string;
  /** 情绪 */
  emotion: string;
  /** mood */
  mood: string;
  /** mood 持续时间 */
  moodDuration: number;
  /** 使用的 Agent ID */
  agentId: string;
  /** Agent 名称 */
  agentName: string;
  /** sessionKey */
  sessionKey: string;
  /** 请求 ID */
  requestId: string;
  /** 耗时 */
  elapsedMs: number;
}

export interface AIKKCommunicationTestRequest {
  /** 消息内容 */
  message: string;
}

export interface AIKKCommunicationTestResult {
  /** 回复内容 */
  reply: string | null;
  /** 情绪 */
  emotion: string | null;
  /** 耗时 */
  elapsedMs: number | null;
  /** 请求 ID */
  requestId: string | null;
  /** 请求来源 */
  source: AIKKCommunicationTestSource;
  /** Agent 诊断 */
  agent: AIKKAgentDiagnostic;
  /** Gateway 诊断 */
  gateway: AIKKGatewayDiagnostic;
  /** 队列诊断 */
  queue: AIKKQueueDiagnostic;
}

export type AIKKCommunicationTestResponse = AIKKApiResponse<AIKKCommunicationTestResult>;

export interface AIKKChatQueueSnapshot {
  /** 队列是否运行中 */
  running: boolean;
  /** 待处理数量 */
  pendingCount: number;
  /** 当前请求 ID */
  activeRequestId: string | null;
  /** 最近成功时间 */
  lastSuccessAt: number | null;
  /** 最近错误时间 */
  lastErrorAt: number | null;
  /** 最近错误 */
  lastError: string | null;
}
