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
import {
  dedupeByNormalUrl,
  mergeSearchSettled,
  selectMultiSourceCandidates,
  type MultiSourceProviderResult,
} from './multiSourceSearchCore';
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
   * 搜索关键词
   */
  async searchKeywords(
    request: WebSearchSearchKeywordsRequest,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const keywords = normalizeSearchKeywords(request.keywords);
    const providers = this.getResolvedProviders();
    // info 多源并行路径：未显式指定 provider 且开关开启时，并发查询全部已配置源；
    // info 显式指定 providerId 恒走单源路径（用户显式选择优先，行为与历史一致）
    if (!request.providerId && executionConfig.multiSource !== false) {
      return this.searchKeywordsMultiSource(request, keywords, providers, httpOptions);
    }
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
        this.runWithApiKeyRetry(driver, () =>
          driver.searchKeywords!(keyword, executionConfig, httpOptions),
        ),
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

    // 黑名单过滤 + 去重 + 限制数量
    const filtered = filterResultsByBlacklist(
      allResults,
      executionConfig.excludeDomains,
    );
    const deduped = dedupeByNormalUrl(filtered);

    return {
      providerId: provider.id,
      capability: 'searchKeywords',
      inputs: keywords,
      results: deduped.slice(0, executionConfig.maxResults),
    };
  }

  /**
   * 多源并行搜索：候选 = 支持关键词搜索且已配置凭证的全部源（registry 顺序），
   * 二维扇出（源 × 关键词）后合并去重；单源失败不阻塞整体，
   * 全部失败才抛出；候选为空时回退单默认源路径（行为兼容）
   */
  private async searchKeywordsMultiSource(
    request: WebSearchSearchKeywordsRequest,
    keywords: string[],
    providers: WebSearchProvider[],
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const candidates = selectMultiSourceCandidates(providers).filter((p) =>
      providerSupportsCapability(p, 'searchKeywords'),
    );
    // info 无已配置候选：回退单默认源（保持原行为，不因多源开关改变可用性）
    if (candidates.length === 0) {
      return this.searchKeywords(
        { ...request, providerId: getProviderForCapability(
            undefined,
            'searchKeywords',
            providers,
            DEFAULT_PROVIDER_MAP,
          ).id },
        httpOptions,
      );
    }
    const settled = await Promise.allSettled(
      candidates.map(async (provider): Promise<MultiSourceProviderResult<WebSearchResult>> => {
        const driver = this.getOrCreateDriver(provider);
        if (!driver.searchKeywords) {
          throw new CapabilityNotSupportedError(provider.id, 'searchKeywords');
        }
        // info 单源内多关键词并行：与单源路径同韧性语义——部分关键词失败不丢该源
        // info 已成功关键词的结果，仅整源全失败才以 reject 上报（mergeSearchSettled 归集）
        const perKeyword = await Promise.allSettled(
          keywords.map((keyword) =>
            this.runWithApiKeyRetry(driver, () =>
              driver.searchKeywords!(keyword, executionConfig, httpOptions),
            ),
          ),
        );
        const sourceResults: WebSearchResult[] = [];
        let sourceErrors = 0;
        for (const item of perKeyword) {
          if (item.status === 'fulfilled') {
            sourceResults.push(...item.value.results);
          } else {
            sourceErrors += 1;
          }
        }
        if (sourceResults.length === 0 && sourceErrors > 0) {
          const firstError = perKeyword.find(
            (item): item is PromiseRejectedResult => item.status === 'rejected',
          );
          throw firstError?.reason instanceof Error
            ? firstError.reason
            : new Error(String(firstError?.reason ?? 'keyword search failed'));
        }
        return { providerId: provider.id, results: sourceResults };
      }),
    );
    const merged = mergeSearchSettled(settled);
    // info 全部源失败才抛出（任一源有产出即返回部分结果）
    if (merged.results.length === 0 && merged.errors.length > 0) {
      throw new Error(`Web search failed: ${merged.errors.join('; ')}`);
    }
    const filtered = filterResultsByBlacklist(
      merged.results,
      executionConfig.excludeDomains,
    );
    const deduped = dedupeByNormalUrl(filtered);
    return {
      // info 首个成功源作为主 providerId；完整成功源列表在 providerIds
      providerId: (merged.providerIds[0] ?? candidates[0].id) as WebSearchResponse['providerId'],
      ...(merged.providerIds.length > 0
        ? { providerIds: merged.providerIds as WebSearchResponse['providerIds'] }
        : {}),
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

// 单例实例
export const webSearchService = new WebSearchService();
