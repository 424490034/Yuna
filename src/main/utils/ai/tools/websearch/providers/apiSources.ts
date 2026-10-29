/**
 * 已配置 Key 的 API 搜索源（第一组）
 * brave/tavily/exa/jina 四源
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from './types';
import { asText, asUrl, classifyProviderFailure, wrapProviderFailure } from './types';
import { postJson, isHttpFailure } from './http';

// 从 postJson 返回值中提取 HTTP 失败并抛出（分类后供引擎降级）
function assertHttpOk(providerId: string, value: unknown): void {
  const failure = isHttpFailure(value);
  if (failure) {
    throw classifyProviderFailure(providerId, failure.status, failure.body);
  }
}

// 生成带鉴权与请求头的 postJson 选项
function requestOptions(parsed: ParsedSearchRequest, headers: Record<string, string>) {
  return { headers, signal: parsed.signal, timeoutMs: parsed.timeoutMs };
}

// Brave 搜索源（X-Subscription-Token 鉴权）
export class BraveProvider implements SearchProvider {
  // 源 ID
  readonly id = 'brave';
  // 显示名称
  readonly label = 'Brave';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：GET 语义 API 实际用 POST body 携带查询参数
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const body: Record<string, unknown> = { q: parsed.query, count: parsed.count };
      if (parsed.after || parsed.before) {
        body.freshness = `${parsed.after ?? '1970-01-01'}to${parsed.before ?? new Date().toISOString().slice(0, 10)}`;
      }
      const data = await postJson(
        'https://api.search.brave.com/res/v1/web/search',
        body,
        requestOptions(parsed, { 'X-Subscription-Token': parsed.apiKey ?? '', Accept: 'application/json' }),
      );
      assertHttpOk(this.id, data);
      const record = data as { web?: { results?: unknown } };
      const list = Array.isArray(record.web?.results) ? record.web.results : [];
      const results: SearchResultItem[] = [];
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as { title?: unknown; url?: unknown; description?: unknown; age?: unknown };
        const url = asUrl(row.url);
        if (!url) continue;
        results.push({
          title: asText(row.title) ?? url,
          url,
          content: asText(row.description) ?? '',
          sourceInput: parsed.parsed.raw,
        });
      }
      return results.slice(0, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Tavily 搜索源（Bearer 鉴权，原生域名/日期过滤）
export class TavilyProvider implements SearchProvider {
  // 源 ID
  readonly id = 'tavily';
  // 显示名称
  readonly label = 'Tavily';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：POST /search，约束映射为原生参数
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const body: Record<string, unknown> = {
        query: parsed.query,
        max_results: parsed.count,
        search_depth: 'basic',
        include_answer: false,
      };
      if (parsed.sites.length > 0) body.include_domains = parsed.sites;
      if (parsed.excludedSites.length > 0) body.exclude_domains = parsed.excludedSites;
      if (parsed.after) body.start_date = parsed.after;
      if (parsed.before) body.end_date = parsed.before;
      const data = await postJson(
        'https://api.tavily.com/search',
        body,
        requestOptions(parsed, { Authorization: `Bearer ${parsed.apiKey ?? ''}` }),
      );
      assertHttpOk(this.id, data);
      const record = data as { results?: unknown };
      const list = Array.isArray(record.results) ? record.results : [];
      const results: SearchResultItem[] = [];
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as { title?: unknown; url?: unknown; content?: unknown };
        const url = asUrl(row.url);
        if (!url) continue;
        results.push({
          title: asText(row.title) ?? url,
          url,
          content: asText(row.content) ?? '',
          sourceInput: parsed.parsed.raw,
        });
      }
      return results.slice(0, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Exa 搜索源（x-api-key 鉴权，神经检索）
export class ExaProvider implements SearchProvider {
  // 源 ID
  readonly id = 'exa';
  // 显示名称
  readonly label = 'Exa';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：POST /search，约束映射为原生参数
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const body: Record<string, unknown> = {
        query: parsed.query,
        numResults: parsed.count,
        contents: { text: false },
      };
      if (parsed.sites.length > 0) body.includeDomains = parsed.sites;
      if (parsed.excludedSites.length > 0) body.excludeDomains = parsed.excludedSites;
      if (parsed.after) body.startPublishedDate = parsed.after;
      if (parsed.before) body.endPublishedDate = parsed.before;
      const data = await postJson(
        'https://api.exa.ai/search',
        body,
        requestOptions(parsed, { 'x-api-key': parsed.apiKey ?? '' }),
      );
      assertHttpOk(this.id, data);
      const record = data as { results?: unknown };
      const list = Array.isArray(record.results) ? record.results : [];
      const results: SearchResultItem[] = [];
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as { title?: unknown; url?: unknown; text?: unknown; summary?: unknown };
        const url = asUrl(row.url);
        if (!url) continue;
        results.push({
          title: asText(row.title) ?? url,
          url,
          content: asText(row.summary) ?? asText(row.text) ?? '',
          sourceInput: parsed.parsed.raw,
        });
      }
      return results.slice(0, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Jina 搜索源（s.jina.ai，Bearer 鉴权）
export class JinaProvider implements SearchProvider {
  // 源 ID
  readonly id = 'jina';
  // 显示名称
  readonly label = 'Jina';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：GET /{query}，头携带数量与返回格式
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const url = `https://s.jina.ai/${encodeURIComponent(parsed.query)}?count=${parsed.count}`;
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${parsed.apiKey ?? ''}`,
          'X-Respond-With': 'no-content',
          'X-Retain-Images': 'none',
        },
        signal: AbortSignal.any([parsed.signal, AbortSignal.timeout(parsed.timeoutMs)].filter(Boolean) as AbortSignal[]),
      });
      if (!response.ok) {
        const text = await response.text();
        throw classifyProviderFailure(this.id, response.status, text);
      }
      const data: unknown = await response.json();
      // 兼容裸数组与 {data: [...]} 两种包裹
      const list = Array.isArray(data)
        ? data
        : Array.isArray((data as { data?: unknown }).data)
          ? ((data as { data: unknown[] }).data as unknown[])
          : [];
      const results: SearchResultItem[] = [];
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as { title?: unknown; url?: unknown; description?: unknown; content?: unknown };
        const resultUrl = asUrl(row.url);
        if (!resultUrl) continue;
        results.push({
          title: asText(row.title) ?? resultUrl,
          url: resultUrl,
          content: asText(row.description) ?? asText(row.content) ?? '',
          sourceInput: parsed.parsed.raw,
        });
      }
      return results.slice(0, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}
