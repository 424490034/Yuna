// info Provider 模型列表请求构造与分页游标读取

import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_ANTHROPIC_BASE_URL,
  DEFAULT_GOOGLE_BASE_URL,
} from './endpoint';
import type { ApiProtocol, ListModelsConfig } from './listModelsTypes';

// info Anthropic API 版本号
const ANTHROPIC_VERSION = '2023-06-01';

// info 移除 URL 末尾的斜杠
function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

// info 根据协议解析默认 Base URL
function resolveBaseUrl(config: ListModelsConfig): string {
  if (config.baseUrl) {
    return withoutTrailingSlash(config.baseUrl);
  }

  switch (config.apiProtocol) {
    case 'anthropic-messages':
      return DEFAULT_ANTHROPIC_BASE_URL;
    case 'google-gemini':
      return DEFAULT_GOOGLE_BASE_URL;
    case 'openai-completions':
    case 'openai-responses':
    default:
      return DEFAULT_OPENAI_BASE_URL;
  }
}

// info 构建模型列表请求 URL（pageToken 存在时追加下一页游标）
export function buildModelsUrl(
  config: ListModelsConfig,
  pageToken?: string,
): string {
  const baseUrl = resolveBaseUrl(config);

  switch (config.apiProtocol) {
    case 'openai-completions':
    case 'openai-responses': {
      // info OpenAI 兼容协议：GET ${baseUrl}/models
      return `${baseUrl}/models`;
    }

    case 'anthropic-messages': {
      // info Anthropic 协议：GET ${baseUrl}/models?after_id=...
      const cursor = pageToken
        ? `?after_id=${encodeURIComponent(pageToken)}`
        : '';
      return `${baseUrl}/models${cursor}`;
    }

    case 'google-gemini': {
      // info Gemini 协议：GET ${baseUrl}/models?key=...&pageToken=...
      const apiKey = config.apiKey || '';
      const cursor = pageToken
        ? `&pageToken=${encodeURIComponent(pageToken)}`
        : '';
      return `${baseUrl}/models?key=${encodeURIComponent(apiKey)}${cursor}`;
    }

    default:
      return `${baseUrl}/models`;
  }
}

// info 构建请求头（按协议区分鉴权方式）
export function buildHeaders(config: ListModelsConfig): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(config.headers || {}),
  };

  switch (config.apiProtocol) {
    case 'anthropic-messages': {
      // info Anthropic 使用 x-api-key + anthropic-version 鉴权，不走 Bearer
      if (config.apiKey) {
        headers['x-api-key'] = config.apiKey;
      }
      headers['anthropic-version'] = ANTHROPIC_VERSION;
      break;
    }

    case 'google-gemini': {
      // info Gemini 通过 query param 传递 key，header 不需要鉴权字段
      break;
    }

    case 'openai-completions':
    case 'openai-responses':
    default: {
      // info OpenAI 兼容协议使用 Bearer 鉴权
      if (config.apiKey) {
        headers['Authorization'] = `Bearer ${config.apiKey}`;
      }
      break;
    }
  }

  return headers;
}

// info 读取下一页游标（Google nextPageToken / Anthropic has_more + last_id）
export function readNextPageToken(
  rawResponse: unknown,
  protocol: ApiProtocol,
): string | undefined {
  if (!rawResponse || typeof rawResponse !== 'object') {
    return undefined;
  }

  const response = rawResponse as Record<string, unknown>;

  if (protocol === 'google-gemini') {
    const token = response.nextPageToken;
    return typeof token === 'string' && token.length > 0 ? token : undefined;
  }

  if (protocol === 'anthropic-messages') {
    if (response.has_more !== true) {
      return undefined;
    }
    const lastId = response.last_id;
    return typeof lastId === 'string' && lastId.length > 0 ? lastId : undefined;
  }

  return undefined;
}
