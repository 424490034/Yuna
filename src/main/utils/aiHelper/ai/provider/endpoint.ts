// info 端点解析器
// info 优先级：AIAssistantRuntimeConfig.baseUrl → Provider 默认端点 → OpenAI Chat Completions 兜底

import type { AIAssistantRuntimeConfig } from '../../../aiRuntime/core/types';

// info OpenAI 默认 Base URL（Chat Completions）
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

// info Anthropic 默认 Base URL（Messages API）
export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1';

// info Google Gemini 默认 Base URL
export const DEFAULT_GOOGLE_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

// info Azure OpenAI 默认 Base URL（占位符，resource 需替换为实际资源名）
export const DEFAULT_AZURE_BASE_URL = 'https://{resource}.openai.azure.com/openai/v1';

// info Groq 默认 Base URL
export const DEFAULT_GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

// info Mistral 默认 Base URL
export const DEFAULT_MISTRAL_BASE_URL = 'https://api.mistral.ai/v1';

// info Perplexity 默认 Base URL
export const DEFAULT_PERPLEXITY_BASE_URL = 'https://api.perplexity.ai';

// info xAI 默认 Base URL
export const DEFAULT_XAI_BASE_URL = 'https://api.x.ai/v1';

// info TogetherAI 默认 Base URL
export const DEFAULT_TOGETHER_BASE_URL = 'https://api.together.xyz/v1';

// info Cerebras 默认 Base URL
export const DEFAULT_CEREBRAS_BASE_URL = 'https://api.cerebras.ai/v1';

// info Cohere 默认 Base URL
export const DEFAULT_COHERE_BASE_URL = 'https://api.cohere.ai/v1';

// info HuggingFace 推断端点默认 Base URL
export const DEFAULT_HUGGINGFACE_BASE_URL = 'https://api-inference.huggingface.com/v1';

// info 端点类型枚举（供 feature 门控使用）
export enum ENDPOINT_TYPE {
  OPENAI_COMPLETIONS = 'openai-completions',
  OPENAI_RESPONSES = 'openai-responses',
  ANTHROPIC_MESSAGES = 'anthropic-messages',
  GOOGLE_GEMINI = 'google-gemini'
}

// info EndpointType 类型别名
export type EndpointType = string;

// info 解析后的端点信息
export interface ResolvedEndpoint {
  // info 请求 Base URL
  baseUrl: string;
  // info API 协议类型
  apiProtocol: string;
  // info Provider ID
  providerId: string;
}

// info 解析端点：优先使用 config 中的 baseUrl，否则使用协议默认值
export function resolveEndpoint(config: AIAssistantRuntimeConfig): ResolvedEndpoint {
  const providerId = resolveProviderEndpointId(config);
  const baseUrl = config.baseUrl || getDefaultBaseUrl(config.apiProtocol);

  return {
    baseUrl,
    apiProtocol: config.apiProtocol,
    providerId,
  };
}

// info 根据 AIAssistantRuntimeConfig 解析 Provider Endpoint ID
// info 将 apiProtocol + vendorId 组合映射到 provider ID
function resolveProviderEndpointId(config: AIAssistantRuntimeConfig): string {
  switch (config.apiProtocol) {
    case 'openai-completions':
    case 'openai-responses':
      return config.vendorId === 'azure' ? 'azure' : 'openai';
    case 'anthropic-messages':
      return 'anthropic';
    case 'google-gemini':
      return 'google';
    default:
      return 'openai-compatible';
  }
}

// info 根据 apiProtocol 获取默认 Base URL
function getDefaultBaseUrl(apiProtocol: string): string {
  switch (apiProtocol) {
    case 'openai-completions':
    case 'openai-responses':
      return DEFAULT_OPENAI_BASE_URL;
    case 'anthropic-messages':
      return DEFAULT_ANTHROPIC_BASE_URL;
    case 'google-gemini':
      return DEFAULT_GOOGLE_BASE_URL;
    default:
      return DEFAULT_OPENAI_BASE_URL;
  }
}
