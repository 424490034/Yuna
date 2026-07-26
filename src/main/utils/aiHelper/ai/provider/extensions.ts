// info 额外 Provider Extension 注册入口
// info 补充核心扩展和应用扩展未覆盖的 Provider
// info 包含 Google Vertex MaaS、GitHub Copilot、Ollama、Voyage 四个扩展
// info 提供 registerProviderExtensions(registry) 支持依赖注入式注册

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createVertexMaas } from '@ai-sdk/google-vertex/maas/edge';
import type { ProviderV3 } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';

import { ProviderExtension } from '../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../aiCore/core/providers/types';
import type { ExtensionRegistry } from '../../aiCore/core/providers/core/ExtensionRegistry';

import { createOllamaProvider } from './custom/ollama';

// ============================================================================
// GitHub Copilot Provider（OpenAI 兼容协议回退实现）
// ============================================================================

// info GitHub Copilot 默认 API 端点
const GITHUB_COPILOT_BASE_URL = 'https://api.githubcopilot.com';

// info GitHub Copilot 必需请求头
const GITHUB_COPILOT_HEADERS: Record<string, string> = {
  'X-GitHub-Api-Version': '2024-05-15',
  'Editor-Version': 'vscode/1.90.0',
  'Editor-Plugin-Version': 'copilot/1.0.0',
};

// info GitHub Copilot Provider 配置选项
export interface GitHubCopilotProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 创建 GitHub Copilot Provider 实例
// info 基于OpenAI 兼容协议，携带 GitHub Copilot 专用请求头
function createGitHubCopilotProvider(settings: GitHubCopilotProviderSettings = {}): ProviderV3 {
  const { baseURL = GITHUB_COPILOT_BASE_URL, apiKey, headers, fetch: customFetch } = settings;

  return createOpenAICompatible({
    name: 'github-copilot',
    baseURL,
    apiKey,
    headers: {
      ...GITHUB_COPILOT_HEADERS,
      ...headers,
    },
    fetch: customFetch,
  });
}

// ============================================================================
// Voyage Provider（OpenAI 兼容协议回退实现，主要用于 Embedding）
// ============================================================================

// info Voyage 默认 API 端点
const VOYAGE_BASE_URL = 'https://api.voyageai.com/v1';

// info Voyage Provider 配置选项
export interface VoyageProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

// info 创建 Voyage Provider 实例
// info 基于OpenAI 兼容协议，主要用于 Embedding 和 Reranking
function createVoyageProvider(settings: VoyageProviderSettings = {}): ProviderV3 {
  const { baseURL = VOYAGE_BASE_URL, apiKey, headers, fetch: customFetch } = settings;

  return createOpenAICompatible({
    name: 'voyage',
    baseURL,
    apiKey,
    headers: {
      ...headers,
    },
    fetch: customFetch,
  });
}

// ============================================================================
// Provider Extension 定义
// ============================================================================

// info Google Vertex MaaS Extension
// info 开放/合作模型（Llama、DeepSeek、Qwen 等），通过 Vertex 的 OpenAI 兼容端点提供服务
const GoogleVertexMaaSExtension = ProviderExtension.create({
  name: 'google-vertex-maas',
  aliases: ['vertexai-maas'] as const,
  supportsImageGeneration: false,
  create: createVertexMaas as unknown as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info GitHub Copilot Extension
// info 通过 OpenAI 兼容协议提供 GitHub Copilot 模型访问
const GitHubCopilotExtension = ProviderExtension.create({
  name: 'github-copilot',
  aliases: ['copilot', 'github-copilot-openai-compatible'] as const,
  supportsImageGeneration: false,
  create: createGitHubCopilotProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info Ollama Extension
// info 本地推理服务，支持 Chat 和 Embedding
const OllamaExtension = ProviderExtension.create({
  name: 'ollama',
  supportsImageGeneration: true,
  create: createOllamaProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info Voyage AI Extension
// info 专注于 Embedding 和 Reranking 的 AI 服务
const VoyageExtension = ProviderExtension.create({
  name: 'voyage',
  aliases: ['voyageai'] as const,
  supportsImageGeneration: false,
  create: createVoyageProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// ============================================================================
// 注册函数
// ============================================================================

// info 额外扩展列表（补充核心扩展和应用扩展未覆盖的 Provider）
export const additionalExtensions = [
  GoogleVertexMaaSExtension,
  GitHubCopilotExtension,
  OllamaExtension,
  VoyageExtension,
] as const;

// info 将额外 Provider Extension 注册到指定 Registry
// info 采用依赖注入方式，支持传入自定义 Registry 实例
// info 幂等操作 - 已注册的 Extension 会被跳过
export function registerProviderExtensions(registry: ExtensionRegistry): ExtensionRegistry {
  for (const ext of additionalExtensions) {
    if (!registry.has(ext.config.name as string)) {
      registry.register(ext);
    }
  }

  return registry;
}
