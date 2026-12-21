/**
 * Reverse engineering 模式的共享类型：REA 工具信息、会话与消息。
 */

// 可用的 REA 工具
export interface ReToolInfo {
  serverId: string;
  serverName: string;
  // 工具名（如 rea__open_binary）
  name: string;
  description: string;
  // JSON Schema
  inputSchema: unknown;
}

// 工具调用
export interface ReToolCall {
  id: string;
  name: string;
  // JSON 字符串
  arguments: string;
}

// 会话消息
export interface ReMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  // assistant 的工具调用
  toolCalls?: ReToolCall[];
  // tool 消息对应的调用 id
  toolCallId?: string;
  // tool 消息的工具名
  name?: string;
  createdAt: number;
}

// RE 会话
export interface ReSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  modelId: string | null;
  messages: ReMessage[];
}

// 会话列表条目
export interface ReSessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
}

// 发送一条消息的请求
export interface ReChatRequest {
  sessionId: string;
  text: string;
}

// 发送消息的结果
export interface ReChatResponse {
  session: ReSession;
  // 最后一条助手文本
  reply: string;
  // 本轮调用过的工具名
  toolsUsed: string[];
}
