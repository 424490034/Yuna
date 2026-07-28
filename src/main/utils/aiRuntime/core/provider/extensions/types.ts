// info Provider 扩展类型定义

// info 端点类型枚举
export enum EndpointType {
  // info OpenAI Chat Completions 协议
  OPENAI_CHAT_COMPLETIONS = 'openai-chat-completions',
  // info OpenAI Responses 协议
  OPENAI_RESPONSES = 'openai-responses',
  // info Anthropic Messages 协议
  ANTHROPIC_MESSAGES = 'anthropic-messages',
  // info Google Gemini 协议
  GOOGLE_GEMINI = 'google-gemini',
  // info Ollama Chat 协议
  OLLAMA_CHAT = 'ollama-chat',
}

// info 端点配置
export interface EndpointConfig {
  // info API 基础 URL
  baseUrl: string;
  // info 适配器兼容族（用于消息转换和流格式）
  adapterFamily: string;
}

// info Provider 注册信息
export interface ProviderDefinition {
  // info Provider 唯一标识
  id: string;
  // info 显示名称
  name: string;
  // info 描述信息
  description?: string;
  // info 默认聊天端点类型
  defaultChatEndpoint?: EndpointType;
  // info 各端点的详细配置
  endpointConfigs?: Partial<Record<EndpointType, EndpointConfig>>;
  // info API 功能特性
  apiFeatures?: {
    // info 是否支持数组形式的消息内容
    arrayContent?: boolean;
    // info 是否支持 developer 角色（替代 system）
    developerRole?: boolean;
    // info 是否支持 service tier 参数
    serviceTier?: boolean;
  };
  // info 是否允许不传 API Key（如本地模型）
  authOptional?: boolean;
  // info 元数据信息
  metadata?: {
    // info 相关网站链接
    website?: {
      // info 获取 API Key 的地址
      apiKey?: string;
      // info 文档地址
      docs?: string;
      // info 模型列表地址
      models?: string;
      // info 官方网站
      official?: string;
    };
  };
}

// info Provider 扩展配置
export interface ProviderExtensionConfig {
  // info 扩展名称（Provider ID）
  name: string;
  // info 别名列表（用于兼容旧名称）
  aliases?: readonly string[];
  // info 是否支持图像生成
  supportsImageGeneration?: boolean;
  // info 创建 provider 实例的工厂函数
  create: (settings: Record<string, unknown>) => unknown;
}

// info 聊天完成请求参数
export interface ChatCompletionParams {
  // info 模型 ID
  model: string;
  // info 消息列表
  messages: Array<{
    role: string;
    content: string | Array<Record<string, unknown>>;
  }>;
  // info 温度参数
  temperature?: number;
  // info 最大 Token 数
  maxTokens?: number;
  // info 流式输出
  stream?: boolean;
  // info 额外参数
  [key: string]: unknown;
}