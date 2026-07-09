/**
 * 阿里百炼 (DashScope / Bailian) Provider
 *
 * OpenAI 兼容协议，默认端点 https://dashscope.aliyuncs.com/compatible-mode/v1
 * 支持 Chat / Embedding 模型
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info DashScope Provider 配置选项
export interface DashScopeProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 创建 DashScope Provider 实例
export function createDashScopeProvider(settings: DashScopeProviderSettings = {}): ProviderV3 {
  const { baseURL = 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiKey, headers, fetch: customFetch } = settings;

  return createOpenAICompatible({
    name: 'dashscope',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
  });
}
