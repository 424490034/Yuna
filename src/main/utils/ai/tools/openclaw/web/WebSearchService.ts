import type {
  WebSearchSearchKeywordsRequest,
  WebSearchFetchUrlsRequest,
  WebSearchResponse,
  WebSearchResult,
  WebSearchExecutionConfig,
  WebSearchCapability,
  WebSearchProvider,
  WebSearchProviderId,
  WebSearchProviderOverrides,
  WebSearchProviderDriver,
  WebSearchCheckProviderRequest,
  WebSearchCheckProviderResponse,
} from '../../_shared/webSearchTypes';
import {
  createWebSearchProvider,
  providerSupportsCapability,
} from './providers/factory';
import {
  getProviderForCapability,
  resolveProviders,
} from './utils/config';
import { normalizeSearchKeywords, normalizeFetchUrls } from './utils/input';
import { filterResultsByBlacklist } from './utils/blacklist';
import { CapabilityNotSupportedError } from './utils/errors';

// 默认 Provider 映射
const DEFAULT_PROVIDER_MAP: Partial<
  Record<WebSearchCapability, WebSearchProviderId>
> = {
  searchKeywords: 'zhipu',
  fetchUrls: 'fetch',
};

// Provider 覆盖配置（由设置页面写入）
// eslint-disable-next-line prefer-const
let providerOverrides: WebSearchProviderOverrides = {};

// 执行配置
// eslint-disable-next-line prefer-const
let executionConfig: WebSearchExecutionConfig = {
  maxResults: 5,
  excludeDomains: [],
  compression: { method: 'none', cutoffLimit: 2000 },
};

/** 设置 Provider 覆盖配置 */
export function setProviderOverrides(overrides: WebSearchProviderOverrides): void {
  providerOverrides = overrides;
}

/** 获取 Provider 覆盖配置 */
export function getProviderOverrides(): WebSearchProviderOverrides {
  return providerOverrides;
}

/** 设置执行配置 */
export function setExecutionConfig(config: WebSearchExecutionConfig): void {
  executionConfig = config;
}

/** 获取执行配置 */
export function getExecutionConfig(): WebSearchExecutionConfig {
  return executionConfig;
}

/**
 * WebSearch 服务
 * 统一管理所有网页搜索和网页抓取操作
 */
export class WebSearchService {
  // Provider 实例缓存
  private providerCache = new Map<string, WebSearchProviderDriver>();

  /**
   * 搜索关键词
   */
  async searchKeywords(
    request: WebSearchSearchKeywordsRequest,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const keywords = normalizeSearchKeywords(request.keywords);
    const providers = this.getResolvedProviders();
    const provider = getProviderForCapability(
      request.providerId,
      'searchKeywords',
      providers,
      DEFAULT_PROVIDER_MAP,
    );

    if (!providerSupportsCapability(provider, 'searchKeywords')) {
      throw new CapabilityNotSupportedError(provider.id, 'searchKeywords');
    }

    const driver = this.getOrCreateDriver(provider);
    if (!driver.searchKeywords) {
      throw new CapabilityNotSupportedError(provider.id, 'searchKeywords');
    }

    // 扇出执行：多个关键词并行搜索
    const settledResults = await Promise.allSettled(
      keywords.map((keyword) =>
        driver.searchKeywords!(keyword, executionConfig, httpOptions),
      ),
    );

    // 合并结果
    const allResults: WebSearchResult[] = [];
    const errors: string[] = [];

    for (const settled of settledResults) {
      if (settled.status === 'fulfilled') {
        allResults.push(...settled.value.results);
      } else {
        errors.push(
          settled.reason instanceof Error
            ? settled.reason.message
            : String(settled.reason),
        );
      }
    }

    // 全部失败则抛出
    if (allResults.length === 0 && errors.length > 0) {
      throw new Error(`Web search failed: ${errors.join('; ')}`);
    }

    // 黑名单过滤
    const filtered = filterResultsByBlacklist(
      allResults,
      executionConfig.excludeDomains,
    );

    // 去重 + 限制数量
    const seen = new Set<string>();
    const deduped = filtered.filter((r) => {
      const key = r.url.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return {
      providerId: provider.id,
      capability: 'searchKeywords',
      inputs: keywords,
      results: deduped.slice(0, executionConfig.maxResults),
    };
  }

  /**
   * 抓取 URL 内容
   */
  async fetchUrls(
    request: WebSearchFetchUrlsRequest,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const urls = normalizeFetchUrls(request.urls);
    const providers = this.getResolvedProviders();
    const provider = getProviderForCapability(
      request.providerId,
      'fetchUrls',
      providers,
      DEFAULT_PROVIDER_MAP,
    );

    if (!providerSupportsCapability(provider, 'fetchUrls')) {
      throw new CapabilityNotSupportedError(provider.id, 'fetchUrls');
    }

    const driver = this.getOrCreateDriver(provider);
    if (!driver.fetchUrls) {
      throw new CapabilityNotSupportedError(provider.id, 'fetchUrls');
    }

    // 扇出执行：多个 URL 并行抓取
    const settledResults = await Promise.allSettled(
      urls.map((url) => driver.fetchUrls!(url, executionConfig, httpOptions)),
    );

    const allResults: WebSearchResult[] = [];
    const errors: string[] = [];

    for (const settled of settledResults) {
      if (settled.status === 'fulfilled') {
        allResults.push(...settled.value.results);
      } else {
        errors.push(
          settled.reason instanceof Error
            ? settled.reason.message
            : String(settled.reason),
        );
      }
    }

    if (allResults.length === 0 && errors.length > 0) {
      throw new Error(`Web fetch failed: ${errors.join('; ')}`);
    }

    return {
      providerId: provider.id,
      capability: 'fetchUrls',
      inputs: urls,
      results: allResults,
    };
  }

  /**
   * 验证 Provider 连接
   */
  async checkProvider(
    request: WebSearchCheckProviderRequest,
  ): Promise<WebSearchCheckProviderResponse> {
    const driver = this.getOrCreateDriver(request.provider);
    return (
      driver.checkProvider?.(request.capability || 'searchKeywords') ?? {
        valid: true,
      }
    );
  }

  /**
   * 获取已解析的 Provider 列表
   */
  getResolvedProviders(): WebSearchProvider[] {
    return resolveProviders(providerOverrides);
  }

  /**
   * 获取或创建 Provider 驱动实例
   */
  private getOrCreateDriver(
    provider: WebSearchProvider,
  ): WebSearchProviderDriver {
    const key = `${provider.id}:${provider.capabilities.map((c) => c.feature).join(',')}`;
    let driver = this.providerCache.get(key);
    if (!driver) {
      driver = createWebSearchProvider(provider);
      this.providerCache.set(key, driver);
    }
    return driver;
  }

  /**
   * 清除 Provider 缓存
   */
  clearCache(): void {
    this.providerCache.clear();
  }
}

// 单例实例
export const webSearchService = new WebSearchService();
