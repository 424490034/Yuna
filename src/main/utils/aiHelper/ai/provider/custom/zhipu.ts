/**
 * 智谱 AI Provider
 *
 * OpenAI 兼容协议，默认端点 https://open.bigmodel.cn/api/paas/v4
 * 支持 Chat / Embedding / Image 模型，includeUsage 选项用于流式 usage 统计
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info 智谱 Provider 配置选项
export interface ZhipuProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
  includeUsage?: boolean;
}

// info 创建智谱 AI Provider 实例
export function createZhipuProvider(settings: ZhipuProviderSettings = {}): ProviderV3 {
  const { baseURL = 'https://open.bigmodel.cn/api/paas/v4', apiKey, headers, fetch: customFetch, includeUsage } = settings;

  return createOpenAICompatible({
    name: 'zhipu',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
    includeUsage,
  });
}
