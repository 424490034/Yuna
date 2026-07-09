/**
 * NewAPI (O3) Provider — 多后端 API 网关
 *
 * OpenAI 兼容协议，默认无端点（用户自建网关）
 * 支持 Chat / Embedding 模型
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info NewAPI Provider 配置选项
export interface NewApiProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 创建 NewAPI Provider 实例
export function createNewApiProvider(settings: NewApiProviderSettings = {}): ProviderV3 {
  const { baseURL = '', apiKey, headers, fetch: customFetch } = settings;

  return createOpenAICompatible({
    name: 'newapi',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
  });
}
