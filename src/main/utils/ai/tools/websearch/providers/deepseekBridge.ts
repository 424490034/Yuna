/**
 * DeepSeek 搜索桥接
 * 复用 openclaw/web 现有 DeepseekProvider（搜索+抓取双能力），按方言回拼查询
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from './types';
import { wrapProviderFailure } from './types';
import { primaryLang, type StructuredQuery } from '../query';
import { formatQuery } from '../format';
import { withHardTimeout } from './http';
import { DeepseekProvider } from '../../openclaw/web/providers/api/DeepseekProvider';
import { mergeWebSearchProviderPreset, WEB_SEARCH_PROVIDER_PRESET_MAP } from '../../openclaw/web/utils/config';

// DeepSeek 查询长度上限（API 限制 128 字符）
const MAX_QUERY_CHARS = 128;

// 按 DeepSeek 方言回拼查询（site:/-site:/lang:/after:/before: 内联）
export function formatDeepSeekQuery(parsed: StructuredQuery): string {
  if (!parsed.hasDirectives) return parsed.raw.trim();
  const parts: string[] = [];
  // 词条部分：仅回拼短语与否定
  const text = formatQuery({ ...parsed, raw: '', sites: [], excludedSites: [], after: undefined, before: undefined }, { phrases: true, negation: true });
  if (text) parts.push(text);
  if (parsed.sites.length > 0) parts.push(parsed.sites.map((s) => `site:${s}`).join(' OR '));
  parts.push(...parsed.excludedSites.map((s) => `-site:${s}`));
  const lang = primaryLang(parsed.lang);
  if (lang) parts.push(`lang:${lang}`);
  if (parsed.after) parts.push(`after:${parsed.after}`);
  if (parsed.before) parts.push(`before:${parsed.before}`);
  return parts.join(' ');
}

// DeepSeek 搜索源（Bearer 鉴权，POST /v1/tools/search）
export class DeepseekSearchProvider implements SearchProvider {
  // 源 ID
  readonly id = 'deepseek';
  // 显示名称
  readonly label = 'DeepSeek';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：复用旧 DeepseekProvider.searchKeywords
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const query = formatDeepSeekQuery(parsed.parsed);
      if (query.length > MAX_QUERY_CHARS) {
        throw new Error(`DeepSeek 查询超长（${MAX_QUERY_CHARS} 字符上限）`);
      }
      const providerConfig = mergeWebSearchProviderPreset(WEB_SEARCH_PROVIDER_PRESET_MAP.deepseek, {
        apiKeys: parsed.apiKey ? [parsed.apiKey] : [],
      });
      const driver = new DeepseekProvider(providerConfig);
      const response = await driver.searchKeywords(
        query,
        { maxResults: parsed.count, excludeDomains: parsed.excludedSites, compression: { method: 'none', cutoffLimit: 2000 } },
        // 与原生源一致：调用方取消信号与 15s 硬超时合并
        { signal: withHardTimeout(parsed.signal, parsed.timeoutMs) },
      );
      return response.results.slice(0, parsed.count).map((item) => ({
        title: item.title,
        url: item.url,
        content: item.content,
        sourceInput: parsed.parsed.raw,
      }));
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}
