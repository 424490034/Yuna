/**
 * Provider Types & UI Metadata — single source of truth for the frontend.
 *
 * NOTE: Backend provider metadata is being refactored toward the new
 * account-based registry, but the renderer still keeps a local compatibility
 * layer so TypeScript project boundaries remain stable during the migration.
 */

export const PROVIDER_TYPES = [
  'zai',
  'zai-global',
  'minimax-portal-cn',
  'moonshot',
  'deepseek',
  'siliconflow',
  'ark',
  'anthropic',
  'openai',
  'google',
  'openrouter',
  'minimax-portal',
  'qwen-portal',
  'ollama',
  'custom',
] as const;
export type ProviderType = (typeof PROVIDER_TYPES)[number];

export const BUILTIN_PROVIDER_TYPES = [
  'zai',
  'zai-global',
  'minimax-portal-cn',
  'moonshot',
  'deepseek',
  'siliconflow',
  'ark',
  'anthropic',
  'openai',
  'google',
  'openrouter',
  'minimax-portal',
  'qwen-portal',
  'ollama',
] as const;

export const OLLAMA_PLACEHOLDER_API_KEY = 'ollama-local';

export interface ProviderConfig {
  id: string;
  name: string;
  type: ProviderType;
  baseUrl?: string;
  apiProtocol?:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini';
  headers?: Record<string, string>;
  // info Provider 级 HTTP(S) 代理（如 http://127.0.0.1:7890 / socks5://host:port；空走系统代理）
  proxyUrl?: string;
  model?: string;
  fallbackModels?: string[];
  fallbackProviderIds?: string[];
  metadata?: {
    region?: string;
    email?: string;
    resourceUrl?: string;
    customModels?: string[];
    hideOAuth?: boolean;
    enableVision?: boolean;
  };
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderWithKeyInfo extends ProviderConfig {
  hasKey: boolean;
  keyMasked: string | null;
}

export interface ModelCapability {
  contextWindow?: number;
  reasoning?: boolean;
  input?: Array<'text' | 'image' | 'document'>;
}

export interface ProviderTypeInfo {
  id: ProviderType;
  name: string;
  icon: string;
  placeholder: string;
  model?: string;
  requiresApiKey: boolean;
  defaultBaseUrl?: string;
  showBaseUrl?: boolean;
  showModelId?: boolean;
  showModelIdInDevModeOnly?: boolean;
  modelIdPlaceholder?: string;
  defaultModelId?: string;
  isOAuth?: boolean;
  supportsApiKey?: boolean;
  apiKeyUrl?: string;
  docsUrl?: string;
  docsUrlZh?: string;
  codePlanPresetBaseUrl?: string;
  codePlanPresetModelId?: string;
  codePlanDocsUrl?: string;
  defaultModelCapabilities?: ModelCapability;
}

export type ProviderAuthMode =
  | 'api_key'
  | 'oauth_device'
  | 'oauth_browser'
  | 'local';

export type ProviderVendorCategory =
  | 'official'
  | 'compatible'
  | 'local'
  | 'custom';

export interface ProviderVendorInfo extends ProviderTypeInfo {
  category: ProviderVendorCategory;
  envVar?: string;
  supportedAuthModes: ProviderAuthMode[];
  defaultAuthMode: ProviderAuthMode;
  supportsMultipleAccounts: boolean;
}

export interface ProviderAccount {
  id: string;
  vendorId: ProviderType;
  label: string;
  authMode: ProviderAuthMode;
  baseUrl?: string;
  apiProtocol?:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini';
  headers?: Record<string, string>;
  // info Provider 级 HTTP(S) 代理（如 http://127.0.0.1:7890 / socks5://host:port；空走系统代理）
  proxyUrl?: string;
  model?: string;
  fallbackModels?: string[];
  fallbackAccountIds?: string[];
  enabled: boolean;
  isDefault: boolean;
  metadata?: {
    region?: string;
    email?: string;
    resourceUrl?: string;
    customModels?: string[];
    hideOAuth?: boolean;
    enableVision?: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

import { providerIcons } from '../assets/providers';
import { getModelIconPath } from './model-icons';

/** All supported provider types with UI metadata */
export const PROVIDER_TYPE_INFO: ProviderTypeInfo[] = [
  {
    id: 'zai',
    name: 'Z.AI (CN)',
    icon: 'img/icon/models/zhipu.svg',
    placeholder: 'your-z.ai-api-key',
    model: 'GLM',
    requiresApiKey: true,
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    showBaseUrl: true,
    showModelId: true,
    modelIdPlaceholder: 'glm-5.2',
    defaultModelId: 'glm-5.2',
    apiKeyUrl: 'https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys',
    docsUrl: 'https://docs.bigmodel.cn/cn/api/introduction',
    docsUrlZh: 'https://docs.bigmodel.cn/cn/api/introduction',
    codePlanPresetBaseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4',
    codePlanPresetModelId: 'glm-5.2',
    codePlanDocsUrl: 'https://docs.bigmodel.cn/cn/coding-plan/quick-start',
    defaultModelCapabilities: { contextWindow: 1000000, reasoning: true, input: ['text'] },
  },
  {
    id: 'zai-global',
    name: 'Z.AI (Global)',
    icon: 'img/icon/models/zhipu.svg',
    placeholder: 'your-z.ai-api-key',
    model: 'GLM',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.z.ai/api/paas/v4',
    showBaseUrl: true,
    showModelId: true,
    modelIdPlaceholder: 'glm-5.2',
    defaultModelId: 'glm-5.2',
    apiKeyUrl: 'https://z.ai/manage-apikey',
    docsUrl: 'https://docs.z.ai/guides/overview/quick-start',
    codePlanPresetBaseUrl: 'https://api.z.ai/api/coding/paas/v4',
    codePlanPresetModelId: 'glm-5.2',
    codePlanDocsUrl: 'https://docs.z.ai/devpack/quick-start',
    defaultModelCapabilities: { contextWindow: 1000000, reasoning: true, input: ['text'] },
  },
  {
    id: 'minimax-portal-cn',
    name: 'MiniMax (CN)',
    icon: 'img/icon/models/minimax.svg',
    placeholder: 'sk-...',
    model: 'MiniMax',
    requiresApiKey: false,
    isOAuth: true,
    supportsApiKey: true,
    defaultModelId: 'MiniMax-M3',
    apiKeyUrl: 'https://platform.minimaxi.com/',
    defaultModelCapabilities: { contextWindow: 1000000, reasoning: true, input: ['text', 'image'] },
  },
  {
    id: 'moonshot',
    name: 'Moonshot (CN)',
    icon: 'img/icon/models/moonshot.svg',
    placeholder: 'sk-...',
    model: 'Kimi',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    defaultModelId: 'kimi-k2.6',
    docsUrl: 'https://platform.moonshot.cn/',
    defaultModelCapabilities: { contextWindow: 131072, reasoning: true, input: ['text', 'image', 'document'] },
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    icon: 'img/icon/models/deepseek.svg',
    placeholder: 'sk-...',
    model: 'DeepSeek',
    requiresApiKey: true,
    showModelId: true,
    modelIdPlaceholder: 'deepseek-chat',
    defaultModelId: 'deepseek-chat',
    apiKeyUrl: 'https://platform.deepseek.com/api_keys',
    docsUrl: 'https://api-docs.deepseek.com/',
    docsUrlZh: 'https://api-docs.deepseek.com/zh-cn/',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModelCapabilities: { contextWindow: 131072, reasoning: true, input: ['text'] },
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow (CN)',
    icon: 'img/icon/models/siliconcloud.svg',
    placeholder: 'sk-...',
    model: 'Multi-Model',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    showModelId: true,
    modelIdPlaceholder: 'deepseek-ai/DeepSeek-V3',
    defaultModelId: 'deepseek-ai/DeepSeek-V3',
    docsUrl: 'https://docs.siliconflow.cn/cn/userguide/introduction',
    defaultModelCapabilities: { contextWindow: 131072, reasoning: true, input: ['text'] },
  },
  {
    id: 'ark',
    name: 'ByteDance Ark',
    icon: 'img/icon/models/bytedance.svg',
    placeholder: 'your-ark-api-key',
    model: 'Doubao',
    requiresApiKey: true,
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    showBaseUrl: true,
    showModelId: true,
    modelIdPlaceholder: 'ep-20260228000000-xxxxx',
    docsUrl: 'https://www.volcengine.com/',
    codePlanPresetBaseUrl: 'https://ark.cn-beijing.volces.com/api/coding/v3',
    codePlanPresetModelId: 'ark-code-latest',
    codePlanDocsUrl: 'https://www.volcengine.com/docs/82379/1928261?lang=zh',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    icon: 'img/icon/models/anthropic.svg',
    placeholder: 'sk-ant-api03-...',
    model: 'Claude',
    requiresApiKey: true,
    docsUrl: 'https://platform.claude.com/docs/en/api/overview',
    defaultModelCapabilities: { contextWindow: 200000, reasoning: true, input: ['text', 'image', 'document'] },
  },
  {
    id: 'openai',
    name: 'OpenAI',
    icon: 'img/icon/models/openai.svg',
    placeholder: 'sk-proj-...',
    model: 'GPT',
    requiresApiKey: true,
    isOAuth: true,
    supportsApiKey: true,
    apiKeyUrl: 'https://platform.openai.com/api-keys',
    defaultModelCapabilities: { contextWindow: 128000, reasoning: true, input: ['text', 'image', 'document'] },
  },
  {
    id: 'google',
    name: 'Google',
    icon: 'img/icon/models/google.svg',
    placeholder: 'AIza...',
    model: 'Gemini',
    requiresApiKey: true,
    isOAuth: true,
    supportsApiKey: true,
    defaultModelId: 'gemini-3.1-pro-preview',
    apiKeyUrl: 'https://aistudio.google.com/app/apikey',
    defaultModelCapabilities: { contextWindow: 1000000, reasoning: true, input: ['text', 'image', 'document'] },
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    icon: 'img/icon/models/openrouter.svg',
    placeholder: 'sk-or-v1-...',
    model: 'Multi-Model',
    requiresApiKey: true,
    showModelId: true,
    modelIdPlaceholder: 'openai/gpt-5.6-sol',
    defaultModelId: 'openai/gpt-5.6-sol',
    docsUrl: 'https://openrouter.ai/models',
    defaultModelCapabilities: { contextWindow: 128000, reasoning: true, input: ['text', 'image', 'document'] },
  },
  {
    id: 'minimax-portal',
    name: 'MiniMax (Global)',
    icon: 'img/icon/models/minimax.svg',
    placeholder: 'sk-...',
    model: 'MiniMax',
    requiresApiKey: false,
    isOAuth: true,
    supportsApiKey: true,
    defaultModelId: 'MiniMax-M3',
    apiKeyUrl: 'https://platform.minimax.io',
  },
  {
    id: 'qwen-portal',
    name: 'Qwen (Global)',
    icon: 'img/icon/models/qwen.svg',
    placeholder: 'sk-...',
    model: 'Qwen',
    requiresApiKey: false,
    isOAuth: true,
    defaultModelId: 'coder-model',
  },
  {
    id: 'ollama',
    name: 'Ollama',
    icon: 'img/icon/models/ollama.svg',
    placeholder: 'Not required',
    requiresApiKey: false,
    defaultBaseUrl: 'http://localhost:11434/v1',
    showBaseUrl: true,
    showModelId: true,
    modelIdPlaceholder: 'qwen3:latest',
  },
  {
    id: 'custom',
    name: 'Custom',
    icon: 'img/icon/models/custom.svg',
    placeholder: 'API key...',
    requiresApiKey: true,
    showBaseUrl: true,
    showModelId: true,
    modelIdPlaceholder: 'your-provider/model-id',
    docsUrl:
      'https://icnnp7d0dymg.feishu.cn/wiki/BmiLwGBcEiloZDkdYnGc8RWnn6d#Ee1ldfvKJoVGvfxc32mcILwenth',
    docsUrlZh:
      'https://icnnp7d0dymg.feishu.cn/wiki/BmiLwGBcEiloZDkdYnGc8RWnn6d#IWQCdfe5fobGU3xf3UGcgbLynGh',
  },
];

/**
 * Get the SVG logo URL for a provider type.
 * 统一使用 @lobehub/icons 图标，旧版 assets/providers 作为兜底。
 */
export function getProviderIconUrl(
  type: ProviderType | string,
): string | undefined {
  /* @lobehub/icons 优先 */
  const lobeIconPath = getModelIconPath(type);
  if (lobeIconPath) return lobeIconPath;
  /* 旧版 SVG 兜底 */
  return providerIcons[type];
}

/** Whether a provider's logo needs CSS invert in dark mode (all logos are monochrome) */
export function shouldInvertInDark(_type: ProviderType | string): boolean {
  return true;
}

/** Provider list shown in the Setup wizard */
export const SETUP_PROVIDERS = PROVIDER_TYPE_INFO;

/** Get type info by provider type id */
export function getProviderTypeInfo(
  type: ProviderType,
): ProviderTypeInfo | undefined {
  return PROVIDER_TYPE_INFO.find((t) => t.id === type);
}

export function getProviderDocsUrl(
  provider: Pick<ProviderTypeInfo, 'docsUrl' | 'docsUrlZh'> | undefined,
  language: string,
): string | undefined {
  if (!provider?.docsUrl) {
    return undefined;
  }

  if (language.startsWith('zh') && provider.docsUrlZh) {
    return provider.docsUrlZh;
  }

  return provider.docsUrl;
}

export function shouldShowProviderModelId(
  provider:
    | Pick<ProviderTypeInfo, 'showModelId' | 'showModelIdInDevModeOnly'>
    | undefined,
  devModeUnlocked: boolean,
): boolean {
  if (!provider?.showModelId) return false;
  if (provider.showModelIdInDevModeOnly && !devModeUnlocked) return false;
  return true;
}

export function resolveProviderModelForSave(
  provider:
    | Pick<
        ProviderTypeInfo,
        'defaultModelId' | 'showModelId' | 'showModelIdInDevModeOnly'
      >
    | undefined,
  modelId: string,
  devModeUnlocked: boolean,
): string | undefined {
  if (!shouldShowProviderModelId(provider, devModeUnlocked)) {
    return undefined;
  }

  const trimmedModelId = modelId.trim();
  return trimmedModelId || provider?.defaultModelId || undefined;
}

/** Normalize provider API key before saving; Ollama uses a local placeholder when blank. */
export function resolveProviderApiKeyForSave(
  type: ProviderType | string,
  apiKey: string,
): string | undefined {
  const trimmed = apiKey.trim();
  if (type === 'ollama') {
    return trimmed || OLLAMA_PLACEHOLDER_API_KEY;
  }
  return trimmed || undefined;
}
