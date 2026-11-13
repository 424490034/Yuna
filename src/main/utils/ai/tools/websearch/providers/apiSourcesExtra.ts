/**
 * 扩展 API 搜索源
 * Sofya（Bearer Key）与 Keenable（Key 可选，无 Key 走公共端点）
 * 二者都把站点/日期约束下推为原生字段，结果统一归一为引擎格式
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from './types';
import { ProviderSearchError, asText, asUrl, classifyProviderFailure, wrapProviderFailure } from './types';
import { postJson, isHttpFailure } from './http';
import { renderTerms } from '../format';

// Sofya 搜索端点
const SOFYA_SEARCH_URL = 'https://sofya.co/v1/search';
// Sofya 默认结果数与上限
const SOFYA_DEFAULT_COUNT = 10;
const SOFYA_MAX_COUNT = 20;

// Keenable 鉴权端点与公共端点
const KEENABLE_SEARCH_URL = 'https://api.keenable.ai/v1/search';
const KEENABLE_PUBLIC_SEARCH_URL = 'https://api.keenable.ai/v1/search/public';
// 公共端点要求的应用标识
const KEENABLE_APP_TITLE = 'yuna-platform';
// Keenable 默认结果数与上限
const KEENABLE_DEFAULT_COUNT = 10;
const KEENABLE_MAX_COUNT = 50;

// 归一结果数量（非法值回退默认，越界裁剪到 [1, 上限]）
function clampCount(value: number, fallback: number, max: number): number {
  const raw = Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(Math.max(raw, 1), max);
}

// 站点值转主机名（剥离协议与路径，空值返回 undefined）
function toHost(value: string): string | undefined {
  const text = value.trim().replace(/^https?:\/\//i, '');
  const host = text.split('/')[0].trim();
  return host.length > 0 ? host : undefined;
}

// 批量站点值转主机名（过滤空值）
function toHosts(values: readonly string[]): string[] {
  const hosts: string[] = [];
  for (const value of values) {
    const host = toHost(value);
    if (host) hosts.push(host);
  }
  return hosts;
}

// 生成关键词查询：只保留短语/否定词，站点与日期交给原生字段
function buildKeywordQuery(parsed: ParsedSearchRequest): string {
  const terms = renderTerms(parsed.parsed.terms, { phrases: true, negation: true });
  if (terms.length > 0) return terms;
  // 仅约束无关键词时（如 site: 限定）回退为约束值，避免下发算子
  return [...parsed.sites, ...parsed.excludedSites].join(' ').trim();
}

// 从 postJson 返回值中提取 HTTP 失败并抛出（分类后供引擎降级）
function assertHttpOk(providerId: string, value: unknown): void {
  const failure = isHttpFailure(value);
  if (failure) {
    throw classifyProviderFailure(providerId, failure.status, failure.body);
  }
}

// 将源结果列表映射为统一结构（去重、丢弃非 http、空标题回退 URL）
function mapResults(list: readonly unknown[], sourceInput: string, count: number): SearchResultItem[] {
  const results: SearchResultItem[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const row = item as Record<string, unknown>;
    const url = asUrl(row.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    results.push({
      title: asText(row.title) ?? url,
      url,
      content: asText(row.content) ?? asText(row.snippet) ?? asText(row.description) ?? '',
      sourceInput,
    });
  }
  return results.slice(0, count);
}

// 构造 Sofya 请求体（snippets 深度，站点与日期下推）
function buildSofyaBody(parsed: ParsedSearchRequest, maxResults: number): Record<string, unknown> {
  const query = buildKeywordQuery(parsed);
  if (query.length === 0) {
    throw new ProviderSearchError('sofya', '缺少搜索关键词', 'fatal', 400);
  }
  const body: Record<string, unknown> = { query, search_depth: 'snippets', max_results: maxResults };
  const include = toHosts(parsed.sites);
  const exclude = toHosts(parsed.excludedSites);
  if (include.length > 0) body.include_domains = include;
  if (exclude.length > 0) body.exclude_domains = exclude;
  // Sofya 只接受闭合区间，开放侧补齐为起点/今天
  if (parsed.after || parsed.before) {
    body.freshness = `${parsed.after ?? '1970-01-01'}:${parsed.before ?? new Date().toISOString().slice(0, 10)}`;
  }
  return body;
}

// 构造 Keenable 请求体（单站点与日期下推，多站点留给后置过滤）
function buildKeenableBody(parsed: ParsedSearchRequest, maxResults: number): Record<string, unknown> {
  const query = buildKeywordQuery(parsed) || parsed.parsed.raw.trim();
  const body: Record<string, unknown> = { query, max_results: maxResults };
  const sites = toHosts(parsed.sites);
  if (sites.length === 1) body.site = sites[0];
  if (parsed.after) body.published_after = parsed.after;
  if (parsed.before) body.published_before = parsed.before;
  return body;
}

// Sofya 搜索源（必须配置 API Key）
export class SofyaProvider implements SearchProvider {
  // 源 ID
  readonly id = 'sofya';
  // 显示名称
  readonly label = 'Sofya';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：POST /v1/search（Bearer 鉴权）
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const maxResults = clampCount(parsed.count, SOFYA_DEFAULT_COUNT, SOFYA_MAX_COUNT);
      const body = buildSofyaBody(parsed, maxResults);
      const data = await postJson(SOFYA_SEARCH_URL, body, {
        headers: { Authorization: `Bearer ${parsed.apiKey ?? ''}` },
        signal: parsed.signal,
        timeoutMs: parsed.timeoutMs,
      });
      assertHttpOk(this.id, data);
      const record = data as { results?: unknown };
      if (!Array.isArray(record.results)) {
        throw new ProviderSearchError(this.id, '响应结构异常', 'fatal', 500);
      }
      return mapResults(record.results, parsed.parsed.raw, maxResults);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Keenable 搜索源（Key 可选：无 Key 显式选用时走公共端点）
export class KeenableProvider implements SearchProvider {
  // 源 ID
  readonly id = 'keenable';
  // 显示名称
  readonly label = 'Keenable';
  // 无需强制 Key（自动链路仍只在配置 Key 后进入）
  readonly requiresKey = false;

  // 执行搜索：POST 鉴权端点或公共端点
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const maxResults = clampCount(parsed.count, KEENABLE_DEFAULT_COUNT, KEENABLE_MAX_COUNT);
      const body = buildKeenableBody(parsed, maxResults);
      const apiKey = parsed.apiKey?.trim();
      const headers: Record<string, string> = apiKey
        ? { 'X-API-Key': apiKey }
        : { 'X-Keenable-Title': KEENABLE_APP_TITLE };
      const data = await postJson(apiKey ? KEENABLE_SEARCH_URL : KEENABLE_PUBLIC_SEARCH_URL, body, {
        headers,
        signal: parsed.signal,
        timeoutMs: parsed.timeoutMs,
      });
      assertHttpOk(this.id, data);
      const record = data as { results?: unknown };
      if (!Array.isArray(record.results)) {
        throw new ProviderSearchError(this.id, '响应结构异常', 'fatal', 500);
      }
      return mapResults(record.results, parsed.parsed.raw, maxResults);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}
