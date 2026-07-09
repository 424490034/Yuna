/**
 * OVMS (OpenVINO Model Server) Provider — 本地推理服务
 *
 * OpenAI 兼容协议，默认端点 http://localhost:8080
 * 无认证（本地部署），支持 Chat / Embedding 模型
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

// info OVMS Provider 配置选项
export interface OvmsProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 创建 OVMS Provider 实例
export function createOvmsProvider(settings: OvmsProviderSettings = {}): ProviderV3 {
  const { baseURL = 'http://localhost:8080/v1', apiKey, headers, fetch: customFetch } = settings;

  return createOpenAICompatible({
    name: 'ovms',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
  });
}
