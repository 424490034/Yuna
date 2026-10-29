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
import { CapabilityNotSupportedError } from './utils/errors';
import {
  runEngineSearch,
  assertEngineOutcome,
  DEFAULT_TIMEOUT_MS,
  type EngineConfig,
} from '../../websearch/engine';
import { fetchUrlContents } from '../../websearch/fetch';
import type { SearchResultItem } from '../../websearch/providers/types';
import { classifyAuthFailure } from '../../../../aiRuntime/core/authRetryPolicyCore';
import { aiLogger } from '../../../../logger';

/** 支持多 Key 轮转的驱动能力 */
type KeyRotatableDriver = {
  /** 可用 Key 数量 */
  getApiKeyCount?: () => number;
};

/** 从 provider 错误中提取 HTTP 状态码 */
function extractHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const record = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
  };
  const candidates = [record.status, record.statusCode, record.response?.status];
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

// 默认 Provider 映射
const DEFAULT_PROVIDER_MAP: Partial<
  Record<WebSearchCapability, WebSearchProviderId>
> = {
  searchKeywords: 'zhipu',
  fetchUrls: 'fetch',
};

// Provider 覆盖配置（由设置页面写入）
let providerOverrides: WebSearchProviderOverrides = {};

// 执行配置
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
 * 统一管理所有网页搜索和网页抓取操作（内部由 websearch 新引擎调度）
 */
export class WebSearchService {
  // Provider 实例缓存（仅旧驱动路径：fetchUrls 与 checkProvider 使用）
  private providerCache = new Map<string, WebSearchProviderDriver>();

  /**
   * 鉴权失败时按配置的多 Key 轮转重试
   *
   * @param driver Provider 驱动
   * @param run 单次请求
   * @returns 请求结果
   */
  private async runWithApiKeyRetry<T>(
    driver: WebSearchProviderDriver,
    run: () => Promise<T>,
  ): Promise<T> {
    const keyCount = (driver as KeyRotatableDriver).getApiKeyCount?.() ?? 1;
    if (keyCount <= 1) {
      return run();
    }
    let attempt = 0;
    for (;;) {
      try {
        return await run();
      } catch (error) {
        const status = extractHttpStatus(error);
        if (classifyAuthFailure(status) === 'none' || attempt >= keyCount - 1) {
          throw error;
        }
        attempt += 1;
        aiLogger.warn(
          `[webSearch:${driver.providerId}] 鉴权失败(${status})，切换备用 Key 重试 ${attempt}/${keyCount - 1}`,
        );
      }
    }
  }

  /**
   * 汇总 providerOverrides 中的 Key 与 baseUrl（引擎配置来源）
   */
  private buildEngineConfig(): EngineConfig {
    const keysByProvider: Record<string, string> = {};
    const baseUrlByProvider: Record<string, string> = {};
    for (const [id, override] of Object.entries(providerOverrides)) {
      const apiKey = override?.apiKeys?.find((key) => key.trim().length > 0);
      if (apiKey) {
        keysByProvider[id] = apiKey.trim();
      }
      const baseUrl = override?.capabilities?.searchKeywords?.apiHost;
      if (baseUrl) {
        baseUrlByProvider[id] = baseUrl;
      }
    }
    return { keysByProvider, baseUrlByProvider, timeoutMs: DEFAULT_TIMEOUT_MS };
  }

  // 引擎结果项 → 外层 WebSearchResult
  private toWebSearchResults(items: SearchResultItem[]): WebSearchResult[] {
    return items.map((item) => ({
      title: item.title,
      url: item.url,
      content: item.content,
      sourceInput: item.sourceInput,
    }));
  }

  /**
   * 搜索关键词（新引擎调度：解析查询 → 选源 → 顺序降级）
   */
  async searchKeywords(
    request: WebSearchSearchKeywordsRequest,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const keywords = normalizeSearchKeywords(request.keywords);
    const engineConfig = this.buildEngineConfig();
    // 扇出执行：多个关键词并行搜索，单关键词失败不阻塞其余
    const settledResults = await Promise.allSettled(
      keywords.map((keyword) =>
        runEngineSearch({
          query: keyword,
          signal: httpOptions?.signal ?? undefined,
          config: engineConfig,
        }).then(assertEngineOutcome),
      ),
    );

    // 合并结果
    const allResults: SearchResultItem[] = [];
    const errors: string[] = [];
    const providerIds: string[] = [];

    for (const settled of settledResults) {
      if (settled.status === 'fulfilled') {
        allResults.push(...settled.value.results);
        if (!providerIds.includes(settled.value.providerId)) {
          providerIds.push(settled.value.providerId);
        }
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

    // 去重 + 限制数量（黑名单过滤由引擎约束与 excludeDomains 承接）
    const deduped = dedupeEngineResults(allResults);

    return {
      // info 首个成功源作为主 providerId
      providerId: (providerIds[0] ?? request.providerId ?? 'duckduckgo') as WebSearchResponse['providerId'],
      ...(providerIds.length > 1
        ? { providerIds: providerIds.slice(0, providerIds.length) as WebSearchResponse['providerIds'] }
        : {}),
      capability: 'searchKeywords',
      inputs: keywords,
      results: deduped.slice(0, executionConfig.maxResults).map((item) => ({
        title: item.title,
        url: item.url,
        content: item.content,
        sourceInput: item.sourceInput,
      })),
    };
  }

  /**
   * 抓取 URL 内容（复用旧 FetchProvider 解析链）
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

    // 指定非 fetch 源（如 deepseek/jina 抓取能力）时走旧驱动路径
    if (provider.id !== 'fetch') {
      return this.fetchUrlsViaDriver(provider, urls, httpOptions);
    }

    const engineConfig = this.buildEngineConfig();
    const { results, errors } = await fetchUrlContents(urls, {
      query: '',
      parsed: { raw: '', text: '', terms: [], sites: [], excludedSites: [], hasDirectives: false },
      sites: [],
      excludedSites: [],
      count: urls.length,
      signal: httpOptions?.signal ?? undefined,
      timeoutMs: engineConfig.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });

    if (results.length === 0 && errors.length > 0) {
      throw new Error(`Web fetch failed: ${errors.join('; ')}`);
    }

    return {
      providerId: 'fetch',
      capability: 'fetchUrls',
      inputs: urls,
      results: results.map((item) => ({
        title: item.title,
        url: item.url,
        content: item.content,
        sourceInput: item.sourceInput,
      })),
    };
  }

  // 指定非 fetch 源时走旧驱动抓取路径（deepseek/jina 等原生抓取能力）
  private async fetchUrlsViaDriver(
    provider: WebSearchProvider,
    urls: string[],
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const driver = this.getOrCreateDriver(provider);
    if (!driver.fetchUrls) {
      throw new CapabilityNotSupportedError(provider.id, 'fetchUrls');
    }
    const settledResults = await Promise.allSettled(
      urls.map((url) =>
        this.runWithApiKeyRetry(driver, () =>
          driver.fetchUrls!(url, executionConfig, httpOptions),
        ),
      ),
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

// 按归一化 url 去重（小写精确匹配，保留首个）
function dedupeEngineResults(results: SearchResultItem[]): SearchResultItem[] {
  const seen = new Set<string>();
  return results.filter((item) => {
    const key = item.url.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

// 单例实例
export const webSearchService = new WebSearchService();
