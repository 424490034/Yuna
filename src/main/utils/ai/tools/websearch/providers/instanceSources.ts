/**
 * Key 可选/本地实例搜索源：zai / parallel / tinyfish / synthetic / ollama / searxng / google
 * ollama 与 searxng 依赖本地或实例地址（baseUrl），google 走 CSE API
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from './types';
import { asText, asUrl, classifyProviderFailure, wrapProviderFailure } from './types';
import { postJson, isHttpFailure } from './http';

// 从 postJson 返回值中提取 HTTP 失败并抛出
function assertHttpOk(providerId: string, value: unknown): void {
  const failure = isHttpFailure(value);
  if (failure) {
    throw classifyProviderFailure(providerId, failure.status, failure.body);
  }
}

// 从结果数组批量映射为统一结果（兼容 title/url/snippet|content 字段命名）
function mapResultList(list: readonly unknown[], sourceInput: string, count: number): SearchResultItem[] {
  const results: SearchResultItem[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const row = item as Record<string, unknown>;
    const url = asUrl(row.url) ?? asUrl(row.link);
    if (!url) continue;
    results.push({
      title: asText(row.title) ?? url,
      url,
      content: asText(row.content) ?? asText(row.snippet) ?? asText(row.description) ?? '',
      sourceInput,
    });
  }
  return results.slice(0, count);
}

// Z.AI 搜索源（api.z.ai 开放平台）
export class ZaiProvider implements SearchProvider {
  // 源 ID
  readonly id = 'zai';
  // 显示名称
  readonly label = 'Z.AI';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：POST /api/paas/v4/web_search
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const data = await postJson(
        'https://api.z.ai/api/paas/v4/web_search',
        { search_engine: 'search-prime', search_query: parsed.query, count: parsed.count },
        { headers: { Authorization: `Bearer ${parsed.apiKey ?? ''}` }, signal: parsed.signal, timeoutMs: parsed.timeoutMs },
      );
      assertHttpOk(this.id, data);
      const record = data as { search_result?: unknown; data?: unknown };
      const list = Array.isArray(record.search_result)
        ? record.search_result
        : Array.isArray((record.data as { search_result?: unknown } | undefined)?.search_result)
          ? ((record.data as { search_result: unknown[] }).search_result as unknown[])
          : [];
      return mapResultList(list, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Parallel 搜索源（parallel.ai Search API）
export class ParallelProvider implements SearchProvider {
  // 源 ID
  readonly id = 'parallel';
  // 显示名称
  readonly label = 'Parallel';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：POST /v1beta/search
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const body: Record<string, unknown> = {
        objective: parsed.query,
        search_queries: [parsed.query],
        mode: 'fast',
      };
      if (parsed.after) body.source_policy = { after_date: parsed.after };
      const data = await postJson(
        'https://api.parallel.ai/v1beta/search',
        body,
        { headers: { 'x-api-key': parsed.apiKey ?? '' }, signal: parsed.signal, timeoutMs: parsed.timeoutMs },
      );
      assertHttpOk(this.id, data);
      const record = data as { results?: unknown; excerpts?: unknown };
      const list = Array.isArray(record.results)
        ? record.results
        : Array.isArray(record.excerpts)
          ? record.excerpts
          : [];
      return mapResultList(list, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// TinyFish 搜索源（X-API-Key 鉴权）
export class TinyFishProvider implements SearchProvider {
  // 源 ID
  readonly id = 'tinyfish';
  // 显示名称
  readonly label = 'TinyFish';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：GET 查询串请求
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const url = new URL('https://api.search.tinyfish.ai');
      url.searchParams.set('query', parsed.query);
      url.searchParams.set('num_results', String(parsed.count));
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'X-API-Key': parsed.apiKey ?? '' },
        signal: parsed.signal ? AbortSignal.any([parsed.signal, AbortSignal.timeout(parsed.timeoutMs)]) : AbortSignal.timeout(parsed.timeoutMs),
      });
      if (!response.ok) {
        throw classifyProviderFailure(this.id, response.status, await response.text());
      }
      const data: unknown = await response.json();
      const list = Array.isArray((data as { results?: unknown }).results) ? (data as { results: unknown[] }).results : [];
      return mapResultList(list, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Synthetic 搜索源（零数据留存搜索 API）
export class SyntheticProvider implements SearchProvider {
  // 源 ID
  readonly id = 'synthetic';
  // 显示名称
  readonly label = 'Synthetic';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：POST /v2/search
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const data = await postJson(
        'https://api.synthetic.new/v2/search',
        { query: parsed.query },
        { headers: { Authorization: `Bearer ${parsed.apiKey ?? ''}` }, signal: parsed.signal, timeoutMs: parsed.timeoutMs },
      );
      assertHttpOk(this.id, data);
      const list = Array.isArray((data as { results?: unknown }).results) ? (data as { results: unknown[] }).results : [];
      return mapResultList(list, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Ollama 本地搜索源（本地 OLLAMA_HOST，无需 Key）
export class OllamaProvider implements SearchProvider {
  // 源 ID
  readonly id = 'ollama';
  // 显示名称
  readonly label = 'Ollama';
  // 无需 API Key
  readonly requiresKey = false;

  // 执行搜索：POST {baseUrl}/api/web_search
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const base = (parsed.baseUrl ?? 'http://localhost:11434').replace(/\/+$/, '');
      const data = await postJson(
        `${base}/api/web_search`,
        { query: parsed.query, max_results: parsed.count },
        { signal: parsed.signal, timeoutMs: parsed.timeoutMs },
      );
      assertHttpOk(this.id, data);
      const list = Array.isArray((data as { results?: unknown }).results) ? (data as { results: unknown[] }).results : [];
      return mapResultList(list, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// SearXNG 实例搜索源（JSON API，无需 Key）
export class SearxngProvider implements SearchProvider {
  // 源 ID
  readonly id = 'searxng';
  // 显示名称
  readonly label = 'SearXNG';
  // 无需 API Key（依赖实例地址）
  readonly requiresKey = false;

  // 执行搜索：GET {baseUrl}/search?format=json
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      if (!parsed.baseUrl) {
        throw new Error('SearXNG 实例地址未配置');
      }
      const base = parsed.baseUrl.replace(/\/+$/, '');
      const url = new URL(`${base}/search`);
      url.searchParams.set('q', parsed.query);
      url.searchParams.set('format', 'json');
      if (parsed.lang) url.searchParams.set('language', parsed.lang);
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: parsed.signal ? AbortSignal.any([parsed.signal, AbortSignal.timeout(parsed.timeoutMs)]) : AbortSignal.timeout(parsed.timeoutMs),
      });
      if (!response.ok) {
        throw classifyProviderFailure(this.id, response.status, await response.text());
      }
      const data: unknown = await response.json();
      const list = Array.isArray((data as { results?: unknown }).results) ? (data as { results: unknown[] }).results : [];
      return mapResultList(list, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Google CSE 搜索源（key + cx 自定义搜索）
export class GoogleProvider implements SearchProvider {
  // 源 ID
  readonly id = 'google';
  // 显示名称
  readonly label = 'Google CSE';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：GET customsearch/v1（key+cx 查询串）
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      if (!parsed.baseUrl) {
        throw new Error('Google CSE cx 未配置');
      }
      const url = new URL('https://www.googleapis.com/customsearch/v1');
      url.searchParams.set('key', parsed.apiKey ?? '');
      url.searchParams.set('cx', parsed.baseUrl);
      url.searchParams.set('q', parsed.query);
      url.searchParams.set('num', String(Math.min(parsed.count, 10)));
      if (parsed.after) url.searchParams.set('dateRestrict', `after:${parsed.after}`);
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: parsed.signal ? AbortSignal.any([parsed.signal, AbortSignal.timeout(parsed.timeoutMs)]) : AbortSignal.timeout(parsed.timeoutMs),
      });
      if (!response.ok) {
        throw classifyProviderFailure(this.id, response.status, await response.text());
      }
      const data: unknown = await response.json();
      const list = Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : [];
      return mapResultList(list, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}
