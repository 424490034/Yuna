/**
 * ModelScope (魔搭) Provider
 *
 * OpenAI 兼容协议，默认端点 https://api-inference.modelscope.cn/v1
 * 支持 Chat / Embedding 模型
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info ModelScope Provider 配置选项
export interface ModelscopeProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 创建 ModelScope Provider 实例
export function createModelscopeProvider(settings: ModelscopeProviderSettings = {}): ProviderV3 {
  const { baseURL = 'https://api-inference.modelscope.cn/v1', apiKey, headers, fetch: customFetch } = settings;

  return createOpenAICompatible({
    name: 'modelscope',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
  });
}
