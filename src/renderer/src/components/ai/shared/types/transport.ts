// info 传输层类型 — ChatTransport 协议接口 + UIMessageChunk + ChatRequestOptions

import type { YuanUIMessage } from './message';

// info 发送消息选项
export interface SendMessagesOptions {
  // info 触发方式
  trigger: 'submit-message' | 'regenerate-message';
  // info 对话 ID
  chatId: string;
  // info 消息 ID（regenerate 时需要）
  messageId?: string;
  // info 消息列表
  messages: YuanUIMessage[];
  // info 中止信号
  abortSignal?: AbortSignal;
  // info 额外请求体参数
  body?: Record<string, unknown>;
  // info 额外请求头
  headers?: Record<string, string>;
}

// info 重连选项
export interface ReconnectOptions {
  // info 对话 ID
  chatId: string;
}

// info ChatTransport 抽象传输接口 — 隔离具体通信方式（SSE/WebSocket/IPC）
export interface ChatTransport {
  // info 发送消息 / 重生成 → 返回可读流
  sendMessages(options: SendMessagesOptions): Promise<ReadableStream<UIMessageChunk>>;

  // info 重连到进行中的流 → 浏览器窗口重载/切换后
  reconnectToStream(options: ReconnectOptions): Promise<ReadableStream<UIMessageChunk> | null>;

  // info 中止当前流
  abort(chatId: string): void;
}

// info ChatTransport 协议接口 — 对应 AI SDK Transport 接口
// info 保留旧接口名兼容
export type { ChatTransport as ChatTransportProtocol };

// info UI 消息块 — 流式输出的基本单元
export interface UIMessageChunk {
  // info 消息 ID（同一消息的多个 chunk 共享）
  messageId: string;
  // info 消息块类型
  type: 'text-delta' | 'tool-call' | 'tool-result' | 'think' | 'citation' | 'error' | 'done';
  // info 文本增量
  content?: string;
  // info 工具调用 ID
  toolCallId?: string;
  // info 工具名称
  toolName?: string;
  // info 工具参数（tool-call 时）
  args?: Record<string, unknown>;
  // info 工具结果（tool-result 时）
  result?: string;
  // info 错误信息（error 时）
  error?: string;
}

// info 流式块负载
export interface StreamChunkPayload {
  // info 话题 ID
  topicId: string;
  // info 执行 ID
  executionId: string;
  // info 消息块
  chunk: UIMessageChunk;
}

// info 聊天请求选项
export interface ChatRequestOptions {
  // info 用户消息内容
  message: string;
  // info 会话 ID
  conversationId: string;
  // info 历史消息
  history?: YuanUIMessage[];
  // info 选中的 Skills
  selectedSkills?: string[];
  // info 权限模式
  permissionMode?: 'explore' | 'ask' | 'auto';
  // info 附加上下文
  context?: Record<string, unknown>;
  // info 中止信号
  abortSignal?: AbortSignal;
  // info 模型 ID 覆盖
  modelId?: string;
  // info 温度参数覆盖
  temperature?: number;
}
