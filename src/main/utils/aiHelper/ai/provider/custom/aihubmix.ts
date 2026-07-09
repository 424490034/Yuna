/**
 * AiHubMix Provider — 多后端 API 网关
 *
 * OpenAI 兼容协议，默认端点 https://aihubmix.com/v1
 * Chat 请求需要携带 APP-Code header
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info AiHubMix 固定 APP-Code Header
const APP_CODE_HEADER: Record<string, string> = { 'APP-Code': 'MLTG2087' };

// info AiHubMix Provider 配置选项
export interface AihubmixProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 创建 AiHubMix Provider 实例
export function createAihubmixProvider(settings: AihubmixProviderSettings = {}): ProviderV3 {
  const { baseURL = 'https://aihubmix.com/v1', apiKey, headers, fetch: customFetch } = settings;

  return createOpenAICompatible({
    name: 'aihubmix',
    baseURL,
    apiKey,
    headers: {
      ...APP_CODE_HEADER,
      ...headers,
    },
    fetch: customFetch,
  });
}
