/**
 * Hacker News 搜索源（Algolia HN Search API，无需 Key）
 * 检索 story 与 comment，并复用纯函数完成解析与结果映射
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from './types';
import { ProviderSearchError, classifyProviderFailure, wrapProviderFailure } from './types';
import { withHardTimeout } from './http';
import {
  HACKER_NEWS_PROVIDER_ID,
  buildHackerNewsKeywordQuery,
  buildHackerNewsNumericFilters,
} from './hackernewsQuery';
import {
  mapHackerNewsHit,
  mergeHackerNewsResults,
  parseHackerNewsHit,
  type HackerNewsKind,
} from './hackernewsResult';

// HN Search API 地址
const HN_SEARCH_URL = 'https://hn.algolia.com/api/v1/search';

// 默认结果数量
const DEFAULT_COUNT = 10;

// 单类结果最大数量
const MAX_COUNT = 30;

// 注入依赖（测试可替换 HTTP 实现）
export interface HackerNewsSearchDeps {
  // fetch 实现（缺省使用全局 fetch）
  fetchImpl?: typeof fetch;
}

// 判断未知值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 归一结果数量到 1..30
function clampCount(count: number): number {
  if (!Number.isFinite(count)) return DEFAULT_COUNT;
  return Math.min(MAX_COUNT, Math.max(1, Math.floor(count)));
}

// 解析响应 JSON（失败返回 undefined）
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

// 拉取单类命中列表（非 2xx 归类为源错误）
async function fetchHits(
  fetchImpl: typeof fetch,
  url: string,
  parsed: ParsedSearchRequest,
): Promise<unknown[]> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: withHardTimeout(parsed.signal, parsed.timeoutMs),
    });
  } catch (error) {
    throw wrapProviderFailure(HACKER_NEWS_PROVIDER_ID, error);
  }
  const text = await response.text();
  if (!response.ok) {
    throw classifyProviderFailure(HACKER_NEWS_PROVIDER_ID, response.status, text);
  }
  const data = parseJson(text);
  if (!isRecord(data)) {
    throw new ProviderSearchError(HACKER_NEWS_PROVIDER_ID, '响应不是合法 JSON', 'retriable', 502);
  }
  return Array.isArray(data.hits) ? data.hits : [];
}

// 执行 HN 搜索（story 与 comment 分别请求后合并）
export async function searchHackerNews(
  parsed: ParsedSearchRequest,
  deps?: HackerNewsSearchDeps,
): Promise<SearchResultItem[]> {
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const count = clampCount(parsed.count);
  const keywords = buildHackerNewsKeywordQuery(parsed.parsed);
  const query = new URLSearchParams({
    query: keywords,
    advancedSyntax: 'true',
    hitsPerPage: String(count),
  });
  const filters = buildHackerNewsNumericFilters(parsed.parsed);
  if (filters.length > 0) query.set('numericFilters', filters.join(','));

  // 按类型请求并把命中映射为统一结果
  const searchKind = async (kind: HackerNewsKind): Promise<SearchResultItem[]> => {
    const hits = await fetchHits(fetchImpl, `${HN_SEARCH_URL}?${query.toString()}&tags=${kind}`, parsed);
    const results: SearchResultItem[] = [];
    for (const raw of hits) {
      const hit = parseHackerNewsHit(raw);
      if (!hit) continue;
      const item = mapHackerNewsHit(hit, kind, parsed.parsed.raw);
      if (item) results.push(item);
    }
    return results;
  };

  const [stories, comments] = await Promise.all([
    searchKind('story'),
    keywords ? searchKind('comment') : Promise.resolve([]),
  ]);
  return mergeHackerNewsResults(stories, comments, count);
}

// Hacker News 搜索源实例
export class HackerNewsProvider implements SearchProvider {
  // 源 ID
  readonly id = HACKER_NEWS_PROVIDER_ID;
  // 显示名称
  readonly label = 'Hacker News';
  // 无需 API Key
  readonly requiresKey = false;

  // 执行搜索
  search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    return searchHackerNews(parsed);
  }
}

// 结果映射纯函数导出（供测试与调用方复用）
export { mapHackerNewsHit, parseHackerNewsHit } from './hackernewsResult';
export type { HackerNewsHit, HackerNewsKind } from './hackernewsResult';
