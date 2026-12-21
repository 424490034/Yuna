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
  // assistant 消息的模型 ID
  model?: string;
  createdAt: number;
}

// 会话结果
export type ReOutcome = 'unrated' | 'solved' | 'partial' | 'failed';

// RE 会话
export interface ReSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  modelId: string | null;
  messages: ReMessage[];
  // 分析目标（文件或文件夹）
  target: string;
  // 目标说明
  goal: string;
  // 结果
  outcome: ReOutcome;
  // 笔记
  notes: string;
}

// 会话列表条目
export interface ReSessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
  outcome: ReOutcome;
  target: string;
}

// 会话轨迹摘要
export interface ReTraceInfo {
  sessionId: string;
  // 模型回复次数
  responses: number;
  // 请求工具的次数
  toolRounds: number;
  // 使用过的模型
  models: string[];
  bytes: number;
  updatedAt: number;
}

// 会话可更新的字段
export interface ReSessionPatch {
  title?: string;
  modelId?: string | null;
  target?: string;
  goal?: string;
  outcome?: ReOutcome;
  notes?: string;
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
