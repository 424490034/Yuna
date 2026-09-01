// info 终端 AI 面板前端类型定义

// info 终端 AI 对话请求参数
export interface TerminalChatRequest {
  // info 用户消息文本
  message: string;
  // info 当前终端输出内容
  terminalOutput: string;
  // info 终端标识
  terminalKey: string;
  // info 终端类型
  terminalType: 'terminal' | 'terminalIntegration';
  // info 当前工作目录
  cwd?: string;
  // info 终端标题
  terminalTitle?: string;
  // info 会话 ID
  conversationId?: string;
  // info 历史消息
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  // info 指定模型 ID
  modelId?: string;
  // info 温度参数
  temperature?: number;
  // info 最大输出 Token 数
  maxTokens?: number;
  // info 推理力度
  reasoningEffort?: string;
  // info 是否启用 SSE 流式输出
  stream?: boolean;
  // info 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  mode?: 'resident' | 'claude' | 'opencode';
  // info 运行时模式：'default' = AI SDK 原生，'plan' = Claude Code Plan 模式
  permissionMode?: 'default' | 'plan';
  // info 渲染端生成的用户消息 ID（主进程按此持久化，统一渲染端/DB 两套 ID 体系）
  clientMessageId?: string;
}

// info 终端 AI SSE 事件
export type TerminalChatSseEvent =
  | { type: 'text-delta'; content: string }
  | { type: 'think'; content: string }
  | { type: 'tool-call'; toolName: string; args: Record<string, unknown> }
  | { type: 'tool-result'; toolName: string; result: unknown }
  | { type: 'tool-approval-request'; approvalId: string; toolCallId: string; toolName: string; providerMetadata?: Record<string, unknown> }
  | { type: 'token-usage'; inputTokens: number; outputTokens: number; cachedTokens: number; reasoningTokens: number; totalTokens: number }
  | { type: 'done'; finishReason?: string }
  | {
      type: 'error';
      message: string;
      code?: string;
      /** HTTP 状态码（如 429/401/503） */
      statusCode?: number;
      /** 是否可重试 */
      retryable?: boolean;
      /** 服务器建议重试等待（ms） */
      retryAfterMs?: number;
    };

// info 终端 AI 对话响应
export interface TerminalChatResponse {
  // info SSE 事件数组
  events: TerminalChatSseEvent[];
}

// info 对话消息（前端展示用）
export interface TerminalChatMessage {
  // info 消息唯一标识
  id: string;
  // info 消息角色
  role: 'user' | 'assistant';
  // info 消息内容
  content: string;
  // info 思考/推理内容（含 [工具调用]/[工具结果] 标记）
  thinking?: string;
  // info 消息时间戳
  timestamp: number;
}
