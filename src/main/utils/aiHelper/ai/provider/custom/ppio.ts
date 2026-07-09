/**
 * PPIO Provider — 派欧算力云
 *
 * OpenAI 兼容协议，默认端点 https://api.ppio.com/v1
 * 支持 Chat / Embedding 模型，includeUsage 选项用于流式 usage 统计
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info PPIO Provider 配置选项
export interface PpioProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
  includeUsage?: boolean;
}

// info 创建 PPIO Provider 实例
export function createPpioProvider(settings: PpioProviderSettings = {}): ProviderV3 {
  const { baseURL = 'https://api.ppio.com/v1', apiKey, headers, fetch: customFetch, includeUsage } = settings;

  return createOpenAICompatible({
    name: 'ppio',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
    includeUsage,
  });
}
