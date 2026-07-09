// info 配置构建器
// info 适配 yuan-platform 的 AIAssistantRuntimeConfig，构建 AI SDK 所需的 ProviderConfig

import type { AIAssistantRuntimeConfig } from '../../../aiRuntime/core/types';
import type { ResolvedEndpoint } from './endpoint';
import { resolveEndpoint } from './endpoint';

// info 标准化 Provider 配置
export interface ProviderConfig {
  // info Provider 标识符
  providerId: string;
  // info Provider 实例化 settings（apiKey、baseURL、headers 等）
  settings: Record<string, unknown>;
  // info 解析后的端点信息
  endpoint: ResolvedEndpoint;
}

// info 从 yuan-platform AIAssistantRuntimeConfig 构建 ProviderConfig
// info 与 cherry-studio 的 providerToAiSdkConfig 对应，但输入是 yuan-platform 自有配置格式
export function buildProviderConfig(config: AIAssistantRuntimeConfig): ProviderConfig {
  const endpoint = resolveEndpoint(config);

  const settings: Record<string, unknown> = {
    apiKey: config.apiKey,
    baseURL: endpoint.baseUrl,
  };

  // info 自定义请求头（如果存在）
  if (config.headers && Object.keys(config.headers).length > 0) {
    settings.headers = config.headers;
  }

  return {
    providerId: endpoint.providerId,
    settings,
    endpoint,
  };
}
