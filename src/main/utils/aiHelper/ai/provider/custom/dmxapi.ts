/**
 * DMXAPI Provider — 多后端 API 网关
 *
 * OpenAI 兼容协议，默认无端点（用户自建网关）
 * 支持 Chat / Embedding 模型，默认追加 /v1 到 baseURL（如未已有）
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info DMXAPI Provider 配置选项
export interface DmxapiProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 规范化 DMXAPI baseURL：若未以 /v1 结尾则追加
function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/v1')) {
    return trimmed;
  }
  return `${trimmed}/v1`;
}

// info 创建 DMXAPI Provider 实例
export function createDmxapiProvider(settings: DmxapiProviderSettings = {}): ProviderV3 {
  const { baseURL = '', apiKey, headers, fetch: customFetch } = settings;

  const normalizedBaseUrl = baseURL ? normalizeBaseUrl(baseURL) : '';

  return createOpenAICompatible({
    name: 'dmxapi',
    baseURL: normalizedBaseUrl,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
  });
}
