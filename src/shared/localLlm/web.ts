/**
 * 内置网页工具：web_search 与 fetch_url 的设置、结果类型与文本格式化。
 */

// 搜索提供方
export type WebSearchProvider = 'duckduckgo' | 'brave' | 'searxng';

// 网页工具设置
export interface WebToolSettings {
  enabled: boolean;
  provider: WebSearchProvider;
  searxngUrl: string;
  // 是否允许打开本机 / 内网地址
  allowLocal: boolean;
  // Brave Search API 密钥（提供方为 brave 时使用）
  braveKey: string;
}

// 默认设置
export const DEFAULT_WEB_SETTINGS: WebToolSettings = {
  enabled: false,
  provider: 'duckduckgo',
  searxngUrl: '',
  allowLocal: false,
  braveKey: '',
};

// 工具名
export const WEB_SEARCH_TOOL = 'web_search';
export const FETCH_URL_TOOL = 'fetch_url';
export const WEB_TOOLS = [WEB_SEARCH_TOOL, FETCH_URL_TOOL];

// 提供方标签
export const WEB_PROVIDER_LABELS: Record<WebSearchProvider, string> = {
  duckduckgo: 'DuckDuckGo（无需密钥）',
  brave: 'Brave Search API（密钥）',
  searxng: 'SearXNG（自建实例）',
};

// 搜索结果
export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

// 结果格式化为模型可读文本
export function formatResults(query: string, results: WebSearchResult[]): string {
  if (results.length === 0) return `No results for "${query}".`;
  return [
    `Results for "${query}":`,
    ...results.map(
      (r, i) => `${i + 1}. ${r.title || r.url}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`,
    ),
    '',
    'Use fetch_url to read a page.',
  ].join('\n');
}
