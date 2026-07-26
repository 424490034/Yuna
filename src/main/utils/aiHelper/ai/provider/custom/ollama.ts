// info Ollama 本地推理服务 Provider
// info 通过 OpenAI 兼容协议与 Ollama 交互，默认端点 http://127.0.0.1:11434/v1
// info 支持 Chat / Embedding 模型，无认证（本地部署）

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info Ollama 默认 API 端点
const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434/v1';

// info Ollama Provider 配置选项
export interface OllamaProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 创建 Ollama Provider 实例
// info Ollama 本地部署通常无需认证，apiKey 可选用于远程实例
export function createOllamaProvider(settings: OllamaProviderSettings = {}): ProviderV3 {
  const { baseURL = DEFAULT_OLLAMA_BASE_URL, apiKey, headers, fetch: customFetch } = settings;

  return createOpenAICompatible({
    name: 'ollama',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
  });
}
