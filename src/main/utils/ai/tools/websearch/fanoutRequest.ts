/**
 * 扇出请求构造
 * 解析关键词上下文并按源能力回拼查询、注入超时与凭据
 */
import { DEFAULT_TIMEOUT_MS, type EngineConfig } from './engine';
import { GOOGLE_QUERY_SYNTAX, formatQuery } from './format';
import { parseSearchQuery, primaryLang, type StructuredQuery } from './query';
import type { ParsedSearchRequest, SearchProvider } from './providers/types';
import { SCRAPER_ENGINE_IDS, formatScraperQuery } from './searchConstraintsCore';

// 单个关键词的结构化上下文
export interface KeywordContext {
  // 原始关键词
  keyword: string;
  // 结构化查询
  parsed: StructuredQuery;
  // 完整方言回拼查询
  classicQuery: string;
}

// 构造关键词上下文
export function buildKeywordContext(keyword: string): KeywordContext {
  const parsed = parseSearchQuery(keyword);
  return {
    keyword,
    parsed,
    classicQuery: formatQuery(parsed, GOOGLE_QUERY_SYNTAX),
  };
}

// 构造单源请求
export function buildRequest(input: {
  context: KeywordContext;
  provider: SearchProvider;
  config: EngineConfig;
  count: number;
  signal: AbortSignal;
}): ParsedSearchRequest {
  const { context, provider, config, count, signal } = input;
  const query = SCRAPER_ENGINE_IDS.has(provider.id)
    ? formatScraperQuery(context.keyword, context.parsed)
    : context.classicQuery;
  return {
    query,
    parsed: context.parsed,
    sites: context.parsed.sites,
    excludedSites: context.parsed.excludedSites,
    after: context.parsed.after,
    before: context.parsed.before,
    lang: primaryLang(context.parsed.lang),
    count,
    signal,
    timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    apiKey: config.keysByProvider[provider.id],
    baseUrl: config.baseUrlByProvider?.[provider.id],
  };
}
