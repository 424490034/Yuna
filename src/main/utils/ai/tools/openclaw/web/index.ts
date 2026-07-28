// WebSearch 模块
// 提供统一的多 Provider 网页搜索和网页抓取能力

// 类型
export type {
  WebSearchResult,
  WebSearchResponse,
  WebSearchProvider,
  WebSearchProviderId,
  WebSearchCapability,
  WebSearchExecutionConfig,
  WebSearchCompressionConfig,
  WebSearchSearchKeywordsRequest,
  WebSearchFetchUrlsRequest,
  WebSearchCheckProviderRequest,
  WebSearchCheckProviderResponse,
  WebSearchProviderDriver,
  WebSearchProviderOverrides,
  WebSearchProviderOverride
} from '../../_shared/webSearchTypes';

export {
  WEB_SEARCH_PROVIDER_IDS,
  WEB_SEARCH_PROVIDER_TYPES,
  WEB_SEARCH_CAPABILITIES
} from '../../_shared/webSearchTypes';

// 服务
export { WebSearchService, webSearchService, setProviderOverrides, getProviderOverrides, setExecutionConfig, getExecutionConfig } from './WebSearchService';

// Provider
export { createWebSearchProvider, providerSupportsCapability } from './providers/factory';
export { WEB_SEARCH_PROVIDER_REGISTRY } from './providers/registry';
export { BaseWebSearchProvider } from './providers/base/BaseProvider';

// 配置
export {
  WEB_SEARCH_PROVIDER_PRESET_MAP,
  mergeWebSearchProviderPreset,
  resolveProviders,
  getRuntimeConfig,
  getProviderForCapability
} from './utils/config';

// 工具
export { normalizeSearchKeywords, normalizeFetchUrls } from './utils/input';
export { filterResultsByBlacklist, isUrlBlacklisted } from './utils/blacklist';
export { WebSearchError, CapabilityNotSupportedError, ApiKeyMissingError } from './utils/errors';

// Provider 实现
export { ZhipuProvider } from './providers/api/ZhipuProvider';
export { TavilyProvider } from './providers/api/TavilyProvider';
export { JinaProvider } from './providers/api/JinaProvider';
export { FetchProvider } from './providers/api/FetchProvider';