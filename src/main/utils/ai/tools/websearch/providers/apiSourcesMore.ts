/**
 * 已配置 Key 的 API 搜索源（第二组）
 * kagi/firecrawl/perplexity 三源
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

// Kagi 搜索源（Bearer 鉴权）
export class KagiProvider implements SearchProvider {
  // 源 ID
  readonly id = 'kagi';
  // 显示名称
  readonly label = 'Kagi';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：GET 语义 API 实际用 POST body 携带查询
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const data = await postJson(
        'https://kagi.com/api/v0/search',
        { q: parsed.query, limit: parsed.count },
        requestOptions(parsed, { Authorization: `Bearer ${parsed.apiKey ?? ''}` }),
      );
      assertHttpOk(this.id, data);
      const record = data as { data?: { results?: unknown } };
      const list = Array.isArray(record.data?.results) ? record.data.results : [];
      const results: SearchResultItem[] = [];
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as { title?: unknown; url?: unknown; snippet?: unknown };
        const url = asUrl(row.url);
        if (!url) continue;
        results.push({
          title: asText(row.title) ?? url,
          url,
          content: asText(row.snippet) ?? '',
          sourceInput: parsed.parsed.raw,
        });
      }
      return results.slice(0, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Firecrawl 搜索源（Bearer 鉴权）
export class FirecrawlProvider implements SearchProvider {
  // 源 ID
  readonly id = 'firecrawl';
  // 显示名称
  readonly label = 'Firecrawl';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：POST /v1/search
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const data = await postJson(
        'https://api.firecrawl.dev/v1/search',
        { query: parsed.query, limit: parsed.count, sources: [{ type: 'web' }] },
        requestOptions(parsed, { Authorization: `Bearer ${parsed.apiKey ?? ''}` }),
      );
      assertHttpOk(this.id, data);
      const record = data as { data?: unknown; success?: unknown; error?: unknown };
      if (record.success === false) {
        throw new Error(asText(record.error) ?? 'Firecrawl request failed');
      }
      const list = Array.isArray(record.data) ? record.data : [];
      const results: SearchResultItem[] = [];
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as { title?: unknown; url?: unknown; description?: unknown; markdown?: unknown };
        const url = asUrl(row.url);
        if (!url) continue;
        results.push({
          title: asText(row.title) ?? url,
          url,
          content: asText(row.description) ?? asText(row.markdown) ?? '',
          sourceInput: parsed.parsed.raw,
        });
      }
      return results.slice(0, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Perplexity 搜索源（Bearer 鉴权，搜索模式 API）
export class PerplexityProvider implements SearchProvider {
  // 源 ID
  readonly id = 'perplexity';
  // 显示名称
  readonly label = 'Perplexity';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：POST /search（JSON 响应模式）
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const body: Record<string, unknown> = { query: parsed.query };
      if (parsed.sites.length > 0) body.search_domain_filter = parsed.sites;
      const data = await postJson(
        'https://api.perplexity.ai/search',
        body,
        requestOptions(parsed, { Authorization: `Bearer ${parsed.apiKey ?? ''}` }),
      );
      assertHttpOk(this.id, data);
      const record = data as { results?: unknown; search_results?: unknown };
      const list = Array.isArray(record.results)
        ? record.results
        : Array.isArray(record.search_results)
          ? record.search_results
          : [];
      const results: SearchResultItem[] = [];
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as { title?: unknown; url?: unknown; snippet?: unknown; date?: unknown };
        const url = asUrl(row.url);
        if (!url) continue;
        results.push({
          title: asText(row.title) ?? url,
          url,
          content: asText(row.snippet) ?? '',
          sourceInput: parsed.parsed.raw,
        });
      }
      return results.slice(0, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}
