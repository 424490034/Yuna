/**
 * fetchUrls 薄包装
 * 复用 openclaw/web 现有 FetchProvider（linkedom + Readability 抓取解析）
 */
import type { ParsedSearchRequest, SearchResultItem } from './providers/types';
import { wrapProviderFailure } from './providers/types';
import { withHardTimeout } from './providers/http';
import { FetchProvider } from '../openclaw/web/providers/api/FetchProvider';
import { mergeWebSearchProviderPreset, WEB_SEARCH_PROVIDER_PRESET_MAP } from '../openclaw/web/utils/config';

// fetch 源 ID（与旧配置体系一致）
export const FETCH_PROVIDER_ID = 'fetch';

// 抓取单个 URL（复用旧 FetchProvider，返回统一结果项）
export async function fetchUrlContent(url: string, request: ParsedSearchRequest): Promise<SearchResultItem> {
  try {
    const providerConfig = mergeWebSearchProviderPreset(WEB_SEARCH_PROVIDER_PRESET_MAP.fetch, {});
    const driver = new FetchProvider(providerConfig);
    const response = await driver.fetchUrls(
      url,
      { maxResults: 1, excludeDomains: [], compression: { method: 'none', cutoffLimit: 2000 } },
      // 与搜索源一致：调用方取消信号与 15s 硬超时合并
      { signal: withHardTimeout(request.signal, request.timeoutMs) },
    );
    const first = response.results[0];
    return {
      title: first?.title ?? url,
      url: first?.url ?? url,
      content: first?.content ?? '',
      sourceInput: url,
    };
  } catch (error) {
    throw wrapProviderFailure(FETCH_PROVIDER_ID, error);
  }
}

// 批量抓取（并行，单条失败不阻塞整体；返回成功项与失败消息）
export async function fetchUrlContents(
  urls: string[],
  request: ParsedSearchRequest,
): Promise<{ results: SearchResultItem[]; errors: string[] }> {
  const settled = await Promise.allSettled(urls.map((url) => fetchUrlContent(url, request)));
  const results: SearchResultItem[] = [];
  const errors: string[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      results.push(item.value);
    } else {
      errors.push(item.reason instanceof Error ? item.reason.message : String(item.reason));
    }
  }
  return { results, errors };
}
