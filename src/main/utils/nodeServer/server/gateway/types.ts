// info 统一消息类型（与 AiRuntimeCore 的 YuanUIMessage 兼容）
export interface GatewayMessage {
  role: string;
  content: string | Array<{ type: string; [key: string]: unknown }>;
}

// info 协议类型
export type ProtocolType = 'openai' | 'anthropic';

// info 网关工具定义
export interface GatewayToolDefinition {
  // info 工具名称
  name: string;
  // info 工具描述
  description?: string;
  // info 工具参数 JSON Schema
  inputSchema: Record<string, unknown>;
}

// info 网关统一请求模型
export interface GatewayRequest {
  // info 协议类型
  protocol: ProtocolType;
  // info 外部 model 名称
  externalModel: string;
  // info 消息列表
  messages: GatewayMessage[];
  // info 工具定义
  tools?: GatewayToolDefinition[];
  // info 是否流式
  stream: boolean;
  // info 温度
  temperature?: number;
  // info 最大 tokens
  maxTokens?: number;
  // info top_p
  topP?: number;
  // info 系统提示
  system?: string;
  // info 停止序列
  stop?: string[];
  // info 用户标识
  user?: string;
  // info 原始请求体
  rawBody: unknown;
}

// info 模型别名
export interface ModelAlias {
  // info 外部 model 名称
  externalModel: string;
  // info 内部 provider ID
  provider: string;
  // info 内部 model ID
  modelId: string;
  // info 别名显示名
  displayName?: string;
  // info 是否启用
  enabled: boolean;
}

// info 模型别名输入
export interface ModelAliasInput {
  // info 外部 model 名称
  externalModel: string;
  // info 内部 provider ID
  provider: string;
  // info 内部 model ID
  modelId: string;
  // info 别名显示名
  displayName?: string;
  // info 是否启用
  enabled: boolean;
}

// info API Key 创建输入
export interface ApiKeyCreateInput {
  // info 备注名
  name: string;
  // info 速率限制 RPM
  rateLimitPerMinute: number;
  // info 过期时间戳
  expiresAt?: number;
}

// info API Key 创建结果
export interface ApiKeyCreateResult {
  // info key ID
  keyId: string;
  // info 明文 key
  rawKey: string;
  // info 备注名
  name: string;
  // info 创建时间
  createdAt: number;
}

// info API Key 校验结果
export interface ApiKeyVerifyResult {
  // info key ID
  keyId: string;
  // info 是否有效
  valid: boolean;
  // info 速率限制
  rateLimitPerMinute: number;
}

// info API Key 信息
export interface ApiKeyInfo {
  // info key ID
  keyId: string;
  // info 备注名
  name: string;
  // info 速率限制
  rateLimitPerMinute: number;
  // info 创建时间
  createdAt: number;
  // info 过期时间
  expiresAt?: number;
  // info 是否已吊销
  revoked: boolean;
  // info 最后使用时间
  lastUsedAt?: number;
}

// info 网关错误
export interface GatewayError {
  // info HTTP 状态码
  status: number;
  // info 错误类型
  type: 'invalid_request' | 'authentication' | 'rate_limit' | 'not_found' | 'server_error';
  // info 错误消息
  message: string;
  // info 相关参数
  param?: string;
}

// info 用量记录
export interface UsageEntry {
  // info key ID
  keyId: string;
  // info 模型名称
  model: string;
  // info 输入 tokens
  inputTokens: number;
  // info 输出 tokens
  outputTokens: number;
  // info 请求时间戳
  timestamp: number;
}

// info 时间范围
export interface TimeRange {
  // info 开始时间戳
  start: number;
  // info 结束时间戳
  end: number;
}

// info 用量汇总
export interface UsageSummary {
  // info 总请求数
  totalRequests: number;
  // info 总输入 tokens
  totalInputTokens: number;
  // info 总输出 tokens
  totalOutputTokens: number;
  // info 总 tokens
  totalTokens: number;
}

// info 消息转换器接口 — 将外部协议消息转为内部格式
export interface IMessageConverter {
  // info 解析原始请求体为 GatewayRequest
  parseRequest(rawBody: unknown): GatewayRequest;
  // info 将 GatewayRequest 转为 AiRuntimeCore 入参
  toAiRuntimeParams(req: GatewayRequest, apiKeyId: string): Promise<AiRuntimeStreamParams>;
}

// info 流式适配器接口 — 处理流式输出状态机
export interface IStreamAdapter {
  // info 构建非流式响应
  buildNonStreamingResponse(result: AiRuntimeStreamResult, req: GatewayRequest): unknown;
  // info 格式化错误响应
  formatError(error: GatewayError): { status: number; body: unknown };
}

// info SSE 格式化器接口 — 将内部 chunk 转为 SSE 格式
export interface ISseFormatter {
  // info 格式化 SSE 流
  formatSseStream(
    chunk$: AsyncIterable<StreamChunk>,
    req: GatewayRequest,
  ): AsyncIterable<string>;
}

// info 协议适配器组合接口
export interface ProtocolCompatAdapter extends IMessageConverter, IStreamAdapter, ISseFormatter {
  // info 协议类型
  readonly protocol: ProtocolType;
}

// info AiRuntime 流式参数
export interface AiRuntimeStreamParams {
  systemPrompt: string;
  userMessage: string | Array<{ type: string; [key: string]: unknown }>;
  contextMessages?: Array<{ role: string; content: string | Array<{ type: string; [key: string]: unknown }> }>;
  tools?: Record<string, unknown>;
  maxSteps?: number;
  abortSignal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stop?: string[];
  sessionId?: string;
}

// info AiRuntime 流式结果
export interface AiRuntimeStreamResult {
  text: string;
  finishReason: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
}

// info 流式 chunk
export interface StreamChunk {
  type: 'text-delta' | 'tool-call' | 'tool-result' | 'finish' | 'error';
  textDelta?: string;
  toolCall?: {
    toolCallId: string;
    toolName: string;
    args: Record<string, unknown>;
  };
  toolResult?: {
    toolCallId: string;
    result: unknown;
  };
  finishReason?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
  error?: string;
}

// info OpenAI Message 类型
export interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
  name?: string;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
}

// info OpenAI 工具调用
export interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

// info OpenAI 工具定义
export interface OpenAITool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
  };
}

// info Anthropic Content Block
export interface AnthropicContentBlock {
  type: 'text' | 'image' | 'tool_use' | 'tool_result';
  text?: string;
  source?: {
    type: 'base64';
    media_type: string;
    data: string;
  };
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string | Array<{ type: string; text?: string }>;
}