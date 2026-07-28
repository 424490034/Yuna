// info Provider 配置解析
// info 根据 Provider 定义和模型 ID 解析运行时配置

import type { AIAssistantRuntimeConfig } from '../types';
import { EndpointType } from './extensions/types';
import type { ProviderDefinition } from './extensions/types';

// info 将端点类型映射为 API 协议字符串
function mapEndpointToProtocol(endpointType: EndpointType): AIAssistantRuntimeConfig['apiProtocol'] {
  switch (endpointType) {
    case EndpointType.ANTHROPIC_MESSAGES:
      return 'anthropic-messages';
    case EndpointType.GOOGLE_GEMINI:
      return 'google-gemini';
    case EndpointType.OPENAI_RESPONSES:
      return 'openai-responses';
    case EndpointType.OLLAMA_CHAT:
      return 'openai-completions';
    case EndpointType.OPENAI_CHAT_COMPLETIONS:
    default:
      return 'openai-completions';
  }
}

// info 根据 Provider 定义和模型 ID 解析运行时配置
export function resolveProviderConfig(
  provider: ProviderDefinition,
  modelId: string,
): AIAssistantRuntimeConfig {
  const endpointType = provider.defaultChatEndpoint ?? EndpointType.OPENAI_CHAT_COMPLETIONS;
  const endpointConfig = provider.endpointConfigs?.[endpointType];

  return {
    providerKey: provider.id,
    accountId: '',
    modelId,
    modelRef: `${provider.id}/${modelId}`,
    baseUrl: endpointConfig?.baseUrl ?? '',
    apiKey: '',
    apiProtocol: mapEndpointToProtocol(endpointType),
    vendorId: provider.id,
    capabilities: undefined,
  };
}

// info 获取 Provider 的默认端点配置
export function getDefaultEndpointConfig(provider: ProviderDefinition): {
  endpointType: EndpointType;
  baseUrl: string;
  adapterFamily: string;
} {
  const endpointType = provider.defaultChatEndpoint ?? EndpointType.OPENAI_CHAT_COMPLETIONS;
  const endpointConfig = provider.endpointConfigs?.[endpointType];

  return {
    endpointType,
    baseUrl: endpointConfig?.baseUrl ?? '',
    adapterFamily: endpointConfig?.adapterFamily ?? 'openai',
  };
}