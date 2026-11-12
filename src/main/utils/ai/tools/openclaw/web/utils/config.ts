import type { 
  WebSearchProviderId, 
  WebSearchCapability, 
  WebSearchProvider, 
  WebSearchProviderOverride,
  WebSearchProviderOverrides, 
  WebSearchExecutionConfig, 
  WebSearchProviderPresetConfig
} from '../../../_shared/webSearchTypes';

// 默认配置常量
const DEFAULT_MAX_RESULTS = 5;
const DEFAULT_CUTOFF_LIMIT = 2000;

/**
 * WebSearch 预设配置映射
 * 定义了所有 Provider 的默认配置（只读）
 */
export const WEB_SEARCH_PROVIDER_PRESET_MAP: Record<WebSearchProviderId, WebSearchProviderPresetConfig> = {
  zhipu: {
    name: 'Zhipu',
    type: 'api',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'https://open.bigmodel.cn/api/paas/v4' }
    ]
  },
  tavily: {
    name: 'Tavily',
    type: 'api',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'https://api.tavily.com' }
    ]
  },
  searxng: {
    name: 'SearXNG',
    type: 'api',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'http://localhost:8080' }
    ]
  },
  exa: {
    name: 'Exa',
    type: 'api',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'https://api.exa.ai' },
      { feature: 'fetchUrls', apiHost: 'https://api.exa.ai' }
    ]
  },
  'exa-mcp': {
    name: 'ExaMCP',
    type: 'mcp',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'https://mcp.exa.ai/mcp' },
      { feature: 'fetchUrls', apiHost: 'https://mcp.exa.ai/mcp' }
    ]
  },
  bocha: {
    name: 'Bocha',
    type: 'api',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'https://api.bochaai.com' }
    ]
  },
  querit: {
    name: 'Querit',
    type: 'api',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'https://api.querit.ai' }
    ]
  },
  fetch: {
    name: 'Fetch',
    type: 'api',
    capabilities: [
      { feature: 'fetchUrls' }
    ]
  },
  jina: {
    name: 'Jina',
    type: 'api',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'https://s.jina.ai' },
      { feature: 'fetchUrls', apiHost: 'https://r.jina.ai' }
    ]
  },
  deepseek: {
    name: 'DeepSeek',
    type: 'api',
    capabilities: [
      { feature: 'searchKeywords', apiHost: 'https://api.deepseek.com' },
      { feature: 'fetchUrls', apiHost: 'https://api.deepseek.com' }
    ]
  }
};

/**
 * 合并 Provider 预设配置和用户覆盖
 * @param preset - 预设配置
 * @param override - 用户覆盖配置
 * @returns 合并后的 Provider 配置
 */
export function mergeWebSearchProviderPreset(
  preset: WebSearchProviderPresetConfig,
  override?: WebSearchProviderOverride
): WebSearchProvider {
  const capabilities = preset.capabilities.map((cap) => ({
    ...cap,
    apiHost: override?.capabilities?.[cap.feature]?.apiHost ?? cap.apiHost
  }));

  return {
    id: preset.name.toLowerCase() as WebSearchProviderId,
    name: preset.name,
    type: preset.type,
    capabilities,
    apiKeys: override?.apiKeys ?? [],
    engines: override?.engines,
    basicAuthUsername: override?.basicAuthUsername,
    basicAuthPassword: override?.basicAuthPassword
  };
}

/**
 * 解析所有 Provider（合并预设+覆盖）
 * @param providerOverrides - 用户覆盖集合
 * @returns 所有 Provider 配置列表
 */
export function resolveProviders(providerOverrides: WebSearchProviderOverrides): WebSearchProvider[] {
  const providerIds = Object.keys(WEB_SEARCH_PROVIDER_PRESET_MAP) as WebSearchProviderId[];
  return providerIds.map((id) => {
    const preset = WEB_SEARCH_PROVIDER_PRESET_MAP[id];
    const override = providerOverrides[id];
    return mergeWebSearchProviderPreset(preset, override);
  });
}

/**
 * 获取运行时执行配置
 * @param options - 配置选项
 * @returns 执行配置
 */
export function getRuntimeConfig(options?: {
  maxResults?: number;
  excludeDomains?: string[];
  compressionMethod?: 'none' | 'cutoff';
  cutoffLimit?: number;
}): WebSearchExecutionConfig {
  return {
    maxResults: options?.maxResults ?? DEFAULT_MAX_RESULTS,
    excludeDomains: options?.excludeDomains ?? [],
    compression: {
      method: options?.compressionMethod ?? 'none',
      cutoffLimit: options?.cutoffLimit ?? DEFAULT_CUTOFF_LIMIT
    }
  };
}

/**
 * 获取指定 capability 的 Provider
 * @param providerId - 指定的 Provider ID（可选）
 * @param capability - 需要的能力
 * @param resolvedProviders - 已解析的 Provider 列表
 * @param defaultProviderMap - 默认 Provider 映射
 * @returns 匹配的 Provider
 */
export function getProviderForCapability(
  providerId: WebSearchProviderId | undefined,
  capability: WebSearchCapability,
  resolvedProviders: WebSearchProvider[],
  defaultProviderMap: Partial<Record<WebSearchCapability, WebSearchProviderId>>
): WebSearchProvider {
  // 指定了 Provider ID 则优先使用
  if (providerId) {
    const provider = resolvedProviders.find((p) => p.id === providerId);
    if (!provider) {
      throw new Error(`Provider ${providerId} not found`);
    }
    return provider;
  }

  // 使用默认 Provider
  const defaultId = defaultProviderMap[capability];
  if (defaultId) {
    const provider = resolvedProviders.find((p) => p.id === defaultId);
    if (provider) {
      return provider;
    }
  }

  throw new Error(`No provider configured for capability: ${capability}`);
}