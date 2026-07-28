// info 端点解析工具
// info 提供 API 端点 URL 的构建和解析功能

import { EndpointType } from './extensions/types';
import type { EndpointConfig } from './extensions/types';

// info 默认端点配置映射
const DEFAULT_ENDPOINTS: Record<string, EndpointConfig> = {
  [EndpointType.OPENAI_CHAT_COMPLETIONS]: {
    baseUrl: 'https://api.openai.com/v1',
    adapterFamily: 'openai',
  },
  [EndpointType.OPENAI_RESPONSES]: {
    baseUrl: 'https://api.openai.com/v1',
    adapterFamily: 'openai',
  },
  [EndpointType.ANTHROPIC_MESSAGES]: {
    baseUrl: 'https://api.anthropic.com',
    adapterFamily: 'anthropic',
  },
  [EndpointType.GOOGLE_GEMINI]: {
    baseUrl: 'https://generativelanguage.googleapis.com',
    adapterFamily: 'gemini',
  },
  [EndpointType.OLLAMA_CHAT]: {
    baseUrl: 'http://localhost:11434',
    adapterFamily: 'openai',
  },
};

// info 获取指定端点类型的默认配置
export function getDefaultEndpoint(endpointType: EndpointType): EndpointConfig {
  return DEFAULT_ENDPOINTS[endpointType] ?? {
    baseUrl: '',
    adapterFamily: 'openai',
  };
}

// info 构建完整的 API 请求 URL
// info baseUrl 和 path 拼接时处理尾部/头部斜杠
export function buildApiUrl(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

// info 从 baseUrl 中提取 API 基础路径
// info 例如：https://api.openai.com/v1 -> https://api.openai.com
export function extractBaseDomain(baseUrl: string): string {
  try {
    const url = new URL(baseUrl);
    return `${url.protocol}//${url.host}`;
  } catch {
    return baseUrl;
  }
}

// info 解析端点类型是否为流式兼容
export function isStreamCompatible(endpointType: EndpointType): boolean {
  switch (endpointType) {
    case EndpointType.OPENAI_CHAT_COMPLETIONS:
    case EndpointType.OPENAI_RESPONSES:
    case EndpointType.ANTHROPIC_MESSAGES:
    case EndpointType.GOOGLE_GEMINI:
      return true;
    case EndpointType.OLLAMA_CHAT:
      return true;
    default:
      return false;
  }
}

// info 根据端点类型获取对应的聊天完成路径
export function getChatCompletionPath(endpointType: EndpointType): string {
  switch (endpointType) {
    case EndpointType.OPENAI_CHAT_COMPLETIONS:
      return 'chat/completions';
    case EndpointType.OPENAI_RESPONSES:
      return 'responses';
    case EndpointType.ANTHROPIC_MESSAGES:
      return 'v1/messages';
    case EndpointType.GOOGLE_GEMINI:
      return 'v1/models';
    case EndpointType.OLLAMA_CHAT:
      return 'api/chat';
    default:
      return 'chat/completions';
  }
}