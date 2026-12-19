/**
 * 搜索调度引擎
 * 解析查询 → 选源（显式 → 已配 Key 源 → 免费链）→ 顺序降级 fallback
 */
import { parseSearchQuery, primaryLang, type StructuredQuery } from './query';
import { formatQuery, GOOGLE_QUERY_SYNTAX } from './format';
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from './providers/types';
import { ProviderSearchError, wrapProviderFailure } from './providers/types';
import { FREE_CHAIN_IDS, BASE_URL_REQUIRED_IDS, loadProvider, PROVIDER_IDS } from './providers/registry';
import { HACKER_NEWS_PROVIDER_ID, isHackerNewsScopedSites } from './providers/hackernewsQuery';
import { filterScopedResults } from './domains';
import { resolveSearchTimeoutMs } from './timeoutCore';

// 默认硬超时（毫秒；配置项为 1~300 秒，缺省 60 秒）
export const DEFAULT_TIMEOUT_MS = resolveSearchTimeoutMs(undefined);

// 默认结果数量
export const DEFAULT_COUNT = 5;

// 引擎运行时配置（由 WebSearchService 外壳注入）
export interface EngineConfig {
  // 已配置 Key 的源 ID → apiKey（apiKeys[0]）
  keysByProvider: Record<string, string>;
  // 源 ID → baseUrl（searxng/google 等）
  baseUrlByProvider?: Record<string, string>;
  // 硬超时（毫秒，缺省 15s）
  timeoutMs?: number;
  // 结果排除域名（含子域）
  excludeDomains?: string[];
}

// 单源失败记录（聚合错误用）
export interface ProviderFailureRecord {
  // 源 ID
  providerId: string;
  // 错误消息
  message: string;
}

// 引擎执行结果
export interface EngineSearchOutcome {
  // 实际成功出结果的源 ID
  providerId: string;
  // 结果列表
  results: SearchResultItem[];
  // 全链失败记录（部分成功时为空）
  failures: ProviderFailureRecord[];
}

// 引擎内部请求上下文（含结构化查询与方言回拼结果）
interface EngineContext {
  // 结构化查询
  parsed: StructuredQuery;
  // 经典方言回拼（免费链/经典引擎用）
  classicQuery: string;
  // 纯关键词查询（自然语言 API 用）
  keywordQuery: string;
}

// 构造引擎上下文（解析一次，多源复用）
function buildContext(query: string): EngineContext {
  const parsed = parseSearchQuery(query);
  return {
    parsed,
    classicQuery: formatQuery(parsed, GOOGLE_QUERY_SYNTAX),
    keywordQuery: formatQuery(parsed, {}),
  };
}

// 构造单源请求（注入 Key/baseUrl/超时/取消信号）
function buildRequest(base: ParsedSearchRequest, provider: SearchProvider, config: EngineConfig): ParsedSearchRequest {
  const key = config.keysByProvider[provider.id];
  const baseUrl = config.baseUrlByProvider?.[provider.id];
  return {
    ...base,
    apiKey: key,
    baseUrl,
    timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

// 判断源是否可用（requiresKey 源必须有 Key；实例源必须有 baseUrl）
function isProviderUsable(provider: SearchProvider, config: EngineConfig): boolean {
  if (provider.requiresKey && !config.keysByProvider[provider.id]) {
    return false;
  }
  if (BASE_URL_REQUIRED_IDS.has(provider.id) && !config.baseUrlByProvider?.[provider.id]) {
    return false;
  }
  return true;
}

// 计算候选源顺序：显式指定 → HN 限定优先 → 已配 Key 源 → 免费链
export function planCandidateIds(
  explicitProviderId: string | undefined,
  config: EngineConfig,
  sites: readonly string[] = [],
): string[] {
  const candidates: string[] = [];
  if (explicitProviderId) {
    candidates.push(explicitProviderId);
    return candidates;
  }
  // HN 限定查询优先尝试站内搜索 API，其余候选保留为降级链
  if (isHackerNewsScopedSites(sites)) {
    candidates.push(HACKER_NEWS_PROVIDER_ID);
  }
  // 已配 Key 源在前（保持注册表顺序）
  for (const id of Object.keys(config.keysByProvider)) {
    if (!candidates.includes(id)) {
      candidates.push(id);
    }
  }
  // 免费链兜底
  for (const id of FREE_CHAIN_IDS) {
    if (!candidates.includes(id)) {
      candidates.push(id);
    }
  }
  return candidates;
}

// 引擎执行单次搜索（顺序降级：源失败记 failure 后试下一源）
export async function runEngineSearch(input: {
  // 原始查询串
  query: string;
  // 显式指定的源 ID（可选）
  providerId?: string;
  // 期望结果数量（缺省 5）
  count?: number;
  // 取消信号
  signal?: AbortSignal;
  // 运行时配置
  config: EngineConfig;
}): Promise<EngineSearchOutcome> {
  const context = buildContext(input.query);
  const count = input.count ?? DEFAULT_COUNT;
  const candidateIds = planCandidateIds(input.providerId, input.config, context.parsed.sites);
  const failures: ProviderFailureRecord[] = [];

  // 基础请求骨架（方言回拼默认用经典方言；源内部可按需改用 keywordQuery）
  const baseRequest: ParsedSearchRequest = {
    query: context.classicQuery,
    parsed: context.parsed,
    sites: context.parsed.sites,
    excludedSites: context.parsed.excludedSites,
    after: context.parsed.after,
    before: context.parsed.before,
    lang: primaryLang(context.parsed.lang),
    count,
    signal: input.signal,
    timeoutMs: input.config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };

  for (const id of candidateIds) {
    // 未注册的源 ID：记失败后跳过
    if (!isKnownProvider(id)) {
      failures.push({ providerId: id, message: '未知的搜索源' });
      continue;
    }
    let provider: SearchProvider;
    try {
      provider = await loadProvider(id);
    } catch (error) {
      failures.push({ providerId: id, message: error instanceof Error ? error.message : String(error) });
      continue;
    }
    // 源不可用：显式指定时记录具体原因，自动选源时静默跳过
    if (!isProviderUsable(provider, input.config)) {
      if (input.providerId) {
        failures.push({ providerId: id, message: describeUnavailable(provider, input.config) });
      }
      continue;
    }
    try {
      const request = buildRequest(baseRequest, provider, input.config);
      // 站点包含/排除与全局域名过滤在源结果之后统一执行（含子域）
      const results = filterScopedResults(await provider.search(request), {
        sites: context.parsed.sites,
        excludedSites: context.parsed.excludedSites,
        excludeDomains: input.config.excludeDomains,
      });
      // 空结果视为该源失败，继续降级
      if (results.length === 0) {
        failures.push({ providerId: id, message: '无结果' });
        continue;
      }
      return { providerId: id, results, failures };
    } catch (error) {
      const providerError = wrapProviderFailure(id, error);
      failures.push({ providerId: id, message: providerError.message });
      // 用户主动取消：不再降级，直接终止
      if (input.signal?.aborted) {
        break;
      }
      // 致命错误（如参数非法）：直接抛出可读错误，不再降级换源
      if (providerError.kind === 'fatal') {
        throw providerError;
      }
    }
  }
  return { providerId: '', results: [], failures };
}

// 判断是否为已注册源（与注册表同口径，避免双写漂移）
function isKnownProvider(id: string): boolean {
  return PROVIDER_IDS.has(id);
}

// 描述源不可用原因（显式指定时用于错误透传）
function describeUnavailable(provider: SearchProvider, config: EngineConfig): string {
  if (provider.requiresKey && !config.keysByProvider[provider.id]) {
    return '未配置 API Key';
  }
  if (BASE_URL_REQUIRED_IDS.has(provider.id) && !config.baseUrlByProvider?.[provider.id]) {
    return '未配置实例地址';
  }
  return '源不可用';
}

// 引擎错误（全链失败时抛出，聚合各源失败原因）
export class WebSearchEngineError extends Error {
  // 各源失败记录
  readonly failures: ProviderFailureRecord[];

  constructor(failures: ProviderFailureRecord[]) {
    super(`Web search failed: ${failures.map((f) => `${f.providerId}: ${f.message}`).join('; ')}`);
    this.name = 'WebSearchEngineError';
    this.failures = failures;
  }
}

// 断言引擎结果（全失败时抛出聚合错误）
export function assertEngineOutcome(outcome: EngineSearchOutcome): EngineSearchOutcome {
  if (outcome.results.length === 0) {
    throw new WebSearchEngineError(
      outcome.failures.length > 0 ? outcome.failures : [{ providerId: 'engine', message: '无可用搜索源' }],
    );
  }
  return outcome;
}

// 导出类型供外壳复用
export type { ProviderSearchError };
