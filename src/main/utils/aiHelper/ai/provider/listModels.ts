// info Provider 模型列表拉取服务
// info 根据 apiProtocol 分发到对应厂商的模型列表端点，统一解析为 { id, name? } 格式

import { aiLogger } from '../../../logger';
import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_ANTHROPIC_BASE_URL,
  DEFAULT_GOOGLE_BASE_URL,
} from './endpoint';
import {
  hasDiscoveredModelMetadata,
  parseDiscoveredModelMetadata,
  type DiscoveredModelMetadata,
} from './discoveredModelMetadataCore';

// info 支持的 API 协议类型
export type ApiProtocol =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-gemini';

// info 模型列表项（统一格式）
export interface ModelListItem {
  // info 模型唯一标识
  id: string;
  // info 模型显示名称（可选）
  name?: string;
  // info 发现到的元数据（可选；无可用字段时不产生该键）
  metadata?: DiscoveredModelMetadata;
}

// info listModels 输入配置
export interface ListModelsConfig {
  // info API 协议
  apiProtocol: ApiProtocol;
  // info API Base URL（可选，缺省取协议默认值）
  baseUrl?: string;
  // info API Key（可选，部分协议需要）
  apiKey?: string;
  // info 自定义请求头（可选）
  headers?: Record<string, string>;
  // info 厂商 ID（可选，用于日志区分）
  vendorId?: string;
  // info fetch 注入（可选；调用方传提供商代理 fetch，缺省走全局 fetch）
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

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

// info 构建模型列表请求 URL
function buildModelsUrl(config: ListModelsConfig): string {
  const baseUrl = resolveBaseUrl(config);

  switch (config.apiProtocol) {
    case 'openai-completions':
    case 'openai-responses': {
      // info OpenAI 兼容协议：GET ${baseUrl}/models
      return `${baseUrl}/models`;
    }

    case 'anthropic-messages': {
      // info Anthropic 协议：GET ${baseUrl}/models
      return `${baseUrl}/models`;
    }

    case 'google-gemini': {
      // info Gemini 协议：GET ${baseUrl}/models?key=${apiKey}
      const apiKey = config.apiKey || '';
      return `${baseUrl}/models?key=${encodeURIComponent(apiKey)}`;
    }

    default:
      return `${baseUrl}/models`;
  }
}

// info 构建请求头（按协议区分鉴权方式）
function buildHeaders(config: ListModelsConfig): Record<string, string> {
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

// info 解析不同协议的原始响应，统一为 ModelListItem[]
// info rawResponse 为已解析的 JSON 对象
export function parseModelList(
  rawResponse: unknown,
  protocol: ApiProtocol,
): ModelListItem[] {
  // info 非对象输入直接返回空列表
  if (!rawResponse || typeof rawResponse !== 'object') {
    return [];
  }

  const response = rawResponse as Record<string, unknown>;

  switch (protocol) {
    case 'google-gemini': {
      // info Gemini 格式：{ models: [{ name, displayName, ... }] }
      const models = response.models;
      if (!Array.isArray(models)) {
        return [];
      }

      return models
        .map((item: unknown): ModelListItem | null => {
          if (!item || typeof item !== 'object') {
            return null;
          }

          const model = item as Record<string, unknown>;
          const rawName = typeof model.name === 'string' ? model.name : '';
          if (!rawName) {
            return null;
          }

          // info 去掉 "models/" 前缀作为 id
          const id = rawName.startsWith('models/')
            ? rawName.slice(7)
            : rawName;
          const displayName =
            typeof model.displayName === 'string' ? model.displayName : undefined;
          const metadata = parseDiscoveredModelMetadata(model);

          return {
            id,
            name: displayName || id,
            ...(hasDiscoveredModelMetadata(metadata) ? { metadata } : {}),
          };
        })
        .filter((m): m is ModelListItem => m !== null);
    }

    case 'anthropic-messages': {
      // info Anthropic 格式：{ data: [{ id, display_name, ... }] }
      const data = response.data;
      if (!Array.isArray(data)) {
        return [];
      }

      return data
        .map((item: unknown): ModelListItem | null => {
          if (!item || typeof item !== 'object') {
            return null;
          }

          const model = item as Record<string, unknown>;
          const id = typeof model.id === 'string' ? model.id : '';
          if (!id) {
            return null;
          }

          const displayName =
            typeof model.display_name === 'string'
              ? model.display_name
              : undefined;
          const metadata = parseDiscoveredModelMetadata(model);

          return {
            id,
            name: displayName || id,
            ...(hasDiscoveredModelMetadata(metadata) ? { metadata } : {}),
          };
        })
        .filter((m): m is ModelListItem => m !== null);
    }

    case 'openai-completions':
    case 'openai-responses':
    default: {
      // info OpenAI 格式：{ data: [{ id, name?, owned_by?, ... }] }
      const data = response.data;
      if (!Array.isArray(data)) {
        return [];
      }

      return data
        .map((item: unknown): ModelListItem | null => {
          if (!item || typeof item !== 'object') {
            return null;
          }

          const model = item as Record<string, unknown>;
          const id = typeof model.id === 'string' ? model.id : '';
          if (!id) {
            return null;
          }

          const name =
            typeof model.name === 'string' ? model.name : undefined;
          const metadata = parseDiscoveredModelMetadata(model);

          return {
            id,
            name,
            ...(hasDiscoveredModelMetadata(metadata) ? { metadata } : {}),
          };
        })
        .filter((m): m is ModelListItem => m !== null);
    }
  }
}

// info 拉取 provider 可用模型列表
// info 失败时抛出 Error，调用方可通过 try/catch 区分网络/认证/解析错误
export async function listModels(
  config: ListModelsConfig,
  abortSignal?: AbortSignal,
): Promise<ModelListItem[]> {
  const url = buildModelsUrl(config);
  const headers = buildHeaders(config);

  const vendorLabel = config.vendorId || config.apiProtocol;

  try {
    const doFetch = config.fetchImpl ?? fetch;
    const response = await doFetch(url, {
      method: 'GET',
      headers,
      signal: abortSignal,
    });

    // info 认证错误（401/403）：API Key 无效或权限不足
    if (response.status === 401 || response.status === 403) {
      const errorBody = await response.text().catch(() => '');
      throw new Error(
        `认证失败 (${response.status}): ${errorBody || response.statusText}`,
      );
    }

    // info 其他 HTTP 错误
    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      throw new Error(
        `listModels 请求失败: ${response.status} ${response.statusText}${errorBody ? ` - ${errorBody}` : ''}`,
      );
    }

    // info 解析 JSON 响应（解析错误处理）
    let raw: unknown;
    try {
      raw = await response.json();
    } catch (parseError) {
      throw new Error(
        `响应 JSON 解析失败: ${parseError instanceof Error ? parseError.message : String(parseError)}`,
      );
    }

    // info 按协议解析模型列表
    const models = parseModelList(raw, config.apiProtocol);

    aiLogger.info(
      `[listModels] ${vendorLabel} 拉取成功，共 ${models.length} 个模型`,
    );

    return models;
  } catch (error) {
    // info 网络错误（fetch 抛出 TypeError 等）
    const errorMsg = error instanceof Error ? error.message : String(error);

    aiLogger.error(
      `[listModels] ${vendorLabel} 拉取失败: ${errorMsg}`,
    );

    throw error;
  }
}
