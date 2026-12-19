import type {
  WebSearchSearchKeywordsRequest,
  WebSearchFetchUrlsRequest,
  WebSearchResponse,
  WebSearchResult,
  WebSearchCapability,
  WebSearchProvider,
  WebSearchProviderId,
  WebSearchProviderDriver,
  WebSearchCheckProviderRequest,
  WebSearchCheckProviderResponse,
  WebSearchFailureDetail,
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
  type ProviderFailureRecord,
} from '../../websearch/engine';
import { resolveSearchTimeoutMs } from '../../websearch/timeoutCore';
import { fetchUrlContents } from '../../websearch/fetch';
import type { SearchResultItem } from '../../websearch/providers/types';
import {
  getExecutionConfig,
  resolveEngineConfig,
  resolveProviderOverrides,
} from './configRuntime';
import { mergeEngineOutcomes, dedupeEngineResults, type MergedEngineResults } from './resultMerge';
import { runWithApiKeyRetry } from './driverRetry';
import { runSearchFanout } from '../../websearch/searchFanout';
import { applyResultConstraintsBySource } from '../../websearch/searchConstraintsCore';
import { parseSearchQuery } from '../../websearch/query';

export {
  setProviderOverrides,
  getProviderOverrides,
  setExecutionConfig,
  getExecutionConfig,
  invalidateWebSearchConfigCache,
  primeWebSearchConfigCache,
} from './configRuntime';

// 默认 Provider 映射
const DEFAULT_PROVIDER_MAP: Partial<
  Record<WebSearchCapability, WebSearchProviderId>
> = {
  searchKeywords: 'zhipu',
  fetchUrls: 'fetch',
};

/**
 * 失败源记录转响应详情（同口径同类失败只保留一条）
 * @param failures 引擎/扇出失败记录
 * @returns 去重后的失败源详情
 */
function toFailureDetails(failures: readonly ProviderFailureRecord[]): WebSearchFailureDetail[] {
  const seen = new Set<string>();
  const details: WebSearchFailureDetail[] = [];
  for (const failure of failures) {
    const providerId = failure.providerId.trim();
    const message = failure.message.replace(/\s+/g, ' ').trim();
    if (!providerId || !message) {
      continue;
    }
    const key = `${providerId}\u0000${message}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    details.push({ providerId, message: message.slice(0, 240) });
  }
  return details;
}

/**
 * WebSearch 服务
 * 统一管理所有网页搜索和网页抓取操作（内部由 websearch 新引擎调度）
 */
export class WebSearchService {
  // Provider 实例缓存（仅旧驱动路径：fetchUrls 与 checkProvider 使用）
  private providerCache = new Map<string, WebSearchProviderDriver>();

  /**
   * 搜索关键词（新引擎调度：解析查询 → 选源 → 顺序降级）
   */
  async searchKeywords(
    request: WebSearchSearchKeywordsRequest,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const keywords = normalizeSearchKeywords(request.keywords);
    // 配置从库内读取并合并显式覆盖（冷启动无需先保存）
    const engineConfig = await resolveEngineConfig();
    // 结果归集（显式源走单源顺序降级，自动选源走多源扇出）
    let merged: MergedEngineResults;
    if (request.providerId) {
      const settledResults = await Promise.allSettled(
        keywords.map((keyword) =>
          runEngineSearch({
            query: keyword,
            providerId: request.providerId,
            signal: httpOptions?.signal ?? undefined,
            config: engineConfig,
          }).then(assertEngineOutcome),
        ),
      );
      merged = mergeEngineOutcomes(settledResults);
    } else {
      // 多源多查询扇出：并发与总预算由扇出核心约束
      const fanout = await runSearchFanout({
        keywords,
        signal: httpOptions?.signal ?? undefined,
        config: engineConfig,
      });
      merged = {
        results: fanout.results,
        errors: fanout.failures.map((failure) => `${failure.providerId}: ${failure.message}`),
        providerIds: fanout.providerIds,
        failures: fanout.failures,
      };
    }
    // 全部失败则抛出
    if (merged.results.length === 0 && merged.errors.length > 0) {
      throw new Error(`Web search failed: ${merged.errors.join('; ')}`);
    }

    // 去重 + 结果层约束兜底（site/filetype/日期按各关键词独立生效）
    const deduped = dedupeEngineResults(merged.results);
    const queriesBySource = new Map(keywords.map((keyword) => [keyword, parseSearchQuery(keyword)] as const));
    const { results: constrained } = applyResultConstraintsBySource({
      results: deduped,
      queriesBySource,
    });

    return {
      // info 首个成功源作为主 providerId
      providerId: (merged.providerIds[0] ?? request.providerId ?? 'duckduckgo') as WebSearchResponse['providerId'],
      ...(merged.providerIds.length > 1
        ? { providerIds: merged.providerIds as WebSearchResponse['providerIds'] }
        : {}),
      capability: 'searchKeywords',
      inputs: keywords,
      results: constrained.slice(0, getExecutionConfig().maxResults).map((item) => ({
        title: item.title,
        url: item.url,
        content: item.content,
        sourceInput: item.sourceInput,
      })),
      ...(merged.failures.length > 0 ? { failures: toFailureDetails(merged.failures) } : {}),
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
    const providers = resolveProviders(await resolveProviderOverrides());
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

    const { results, errors } = await fetchUrlContents(urls, {
      query: '',
      parsed: { raw: '', text: '', terms: [], sites: [], excludedSites: [], hasDirectives: false },
      sites: [],
      excludedSites: [],
      count: urls.length,
      signal: httpOptions?.signal ?? undefined,
      // info 抓取复用检索超时配置（1~300 秒，缺省 60 秒）
      timeoutMs: resolveSearchTimeoutMs(getExecutionConfig().timeoutSeconds),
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
        runWithApiKeyRetry(driver, () =>
          driver.fetchUrls!(url, getExecutionConfig(), httpOptions),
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
   * 获取已解析的 Provider 列表（库内配置 + 显式覆盖）
   */
  async getResolvedProviders(): Promise<WebSearchProvider[]> {
    return resolveProviders(await resolveProviderOverrides());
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

// 结果项类型导出（供测试与调用方复用）
export type { SearchResultItem };
