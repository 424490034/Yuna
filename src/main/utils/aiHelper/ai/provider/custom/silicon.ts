/**
 * 硅基流动 (SiliconFlow) Provider
 *
 * OpenAI 兼容协议，默认端点 https://api.siliconflow.cn/v1
 * 支持 Chat / Embedding 模型，includeUsage 选项用于流式 usage 统计
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info 硅基流动 Provider 配置选项
export interface SiliconProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
  includeUsage?: boolean;
}

// info 创建硅基流动 Provider 实例
export function createSiliconProvider(settings: SiliconProviderSettings = {}): ProviderV3 {
  const { baseURL = 'https://api.siliconflow.cn/v1', apiKey, headers, fetch: customFetch, includeUsage } = settings;

  return createOpenAICompatible({
    name: 'silicon',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
    includeUsage,
  });
}
