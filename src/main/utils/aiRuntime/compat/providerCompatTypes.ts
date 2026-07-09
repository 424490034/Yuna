import type {
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider';

// info Provider 兼容族，用于将不同厂商归并到统一兼容策略
export type ProviderCompatFamily =
  | 'anthropic'
  | 'deepseek'
  | 'gemini'
  | 'openai'
  | 'zai'
  | 'unknown';

// info Provider 兼容上下文，贯穿请求补丁和流包装
export interface AiRuntimeProviderCompatContext {
  // info Provider 运行时 key
  providerKey: string;
  // info 厂商 ID
  vendorId: string;
  // info 模型 ID
  modelId: string;
  // info API 协议
  apiProtocol: string;
  // info Base URL
  baseUrl: string;
  // info 归一化后的兼容族
  family: ProviderCompatFamily;
}

// info 构建额外请求参数时的上下文
export interface ProviderPrepareExtraParamsContext {
  // info Provider 兼容上下文
  compatContext: AiRuntimeProviderCompatContext;
  // info 当前请求体
  body: Record<string, unknown>;
  // info 是否为流式请求
  stream: boolean;
  // info 原始调用选项
  options: LanguageModelV3CallOptions;
  // info 已解析出的推理力度
  reasoningEffort?: string;
}

// info 包装请求体时的上下文
export type ProviderWrapRequestBodyContext = ProviderPrepareExtraParamsContext;

// info 包装响应流时的上下文
export interface ProviderWrapResponseStreamContext {
  // info Provider 兼容上下文
  compatContext: AiRuntimeProviderCompatContext;
  // info 基础 SSE 解析后的流
  stream: AsyncIterable<LanguageModelV3StreamPart>;
  // info 原始 HTTP 响应
  response: Response;
  // info 实际发出的请求体
  requestBody: Record<string, unknown>;
  // info 原始调用选项
  options: LanguageModelV3CallOptions;
}

// info 解析 thinking 配置时的上下文
export interface ProviderResolveThinkingProfileContext {
  // info Provider 兼容上下文
  compatContext: AiRuntimeProviderCompatContext;
  // info 原始调用选项
  options: LanguageModelV3CallOptions;
  // info 当前默认推理力度
  reasoningEffort?: string;
}

// info tool call 参数编码策略，后续用于兼容不同 provider 的 tool-call 载荷格式
export type ProviderToolCallArgumentsEncoding =
  | 'json-string'
  | 'json-value'
  | undefined;

// info 单个 provider/family 可提供的一组兼容 hooks
export interface ProviderCompatHooks {
  // info 请求级额外参数注入
  prepareExtraParams?: (
    ctx: ProviderPrepareExtraParamsContext,
  ) => Record<string, unknown> | undefined;
  // info 请求体最终包装
  wrapRequestBody?: (
    ctx: ProviderWrapRequestBodyContext,
  ) => Record<string, unknown>;
  // info 响应流包装
  wrapResponseStream?: (
    ctx: ProviderWrapResponseStreamContext,
  ) => AsyncIterable<LanguageModelV3StreamPart>;
  // info 推理配置解析
  resolveThinkingProfile?: (
    ctx: ProviderResolveThinkingProfileContext,
  ) => string | undefined;
  // info tool call 参数编码策略解析
  resolveToolCallArgumentsEncoding?: (
    compatContext: AiRuntimeProviderCompatContext,
  ) => ProviderToolCallArgumentsEncoding;
}
