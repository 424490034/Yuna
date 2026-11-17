/**
 * Bing 免费搜索源
 * 无 Key，GET 搜索结果页并解析 li.b_algo 结果块
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from '../providers/types';
import { HTML_QUERY_SYNTAX, formatQuery } from '../format';
import { wrapProviderFailure } from '../providers/types';
import { decodeHtmlText } from '../providers/http';
import { fetchSearchPage } from './searchPageFetch';
import {
  extractClass,
  extractHref,
  forEachSegment,
  resolveAbsoluteUrl,
  toScrapedResult,
  type ScrapedResult,
} from './parse';

// Bing 搜索入口
const BING_SEARCH_URL = 'https://www.bing.com/search';
// 默认结果数量
const DEFAULT_COUNT = 5;
// 最大结果数量
const MAX_COUNT = 50;

// 判断 URL 主机是否属于 Bing（过滤站内跳转残留）
function isBingHost(url: string): boolean {
  try {
    const hostname = new URL(url).hostname;
    return hostname === 'bing.com' || hostname.endsWith('.bing.com');
  } catch {
    return false;
  }
}

// 解码 Bing 跳转参数：u=a1<base64url> 还原真实 URL，失败返回 undefined
function decodeWrappedUrl(raw: string): string | undefined {
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    value = raw;
  }
  // 非 a1 前缀按普通 URL 处理（兼容旧版包裹格式）
  if (!value.startsWith('a1')) {
    return resolveAbsoluteUrl(value, BING_SEARCH_URL);
  }
  let target = '';
  try {
    target = Buffer.from(value.slice(2), 'base64url').toString('utf8');
  } catch {
    return undefined;
  }
  // 解码结果必须是 http/https 直链，否则丢弃
  if (!/^https?:\/\//i.test(target)) return undefined;
  return resolveAbsoluteUrl(target, BING_SEARCH_URL);
}

// 还原 Bing 结果链接：优先解包裹跳转，其次按直链解析
function unwrapBingUrl(href: string): string | undefined {
  const decoded = href.replace(/&amp;/gi, '&');
  // 仅对 ck/a 跳转或 a1 前缀参数解包，避免误伤直链的普通 u 查询参数
  const wrapped = /\/ck\/a\?[^"']*?\bu=([^&]+)/i.exec(decoded) ?? /[?&]u=(a1[^&]+)/i.exec(decoded);
  if (wrapped?.[1]) {
    const target = decodeWrappedUrl(wrapped[1]);
    if (!target || isBingHost(target)) return undefined;
    return target;
  }
  const direct = resolveAbsoluteUrl(decoded, BING_SEARCH_URL);
  if (!direct || isBingHost(direct)) return undefined;
  return direct;
}

// 从结果块提取 h2 内标题锚的标题与真实 URL
function extractTitleAnchor(segment: string): { title: string; url: string } | undefined {
  const heading = /<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(segment);
  if (!heading?.[1]) return undefined;
  const inner = heading[1];
  const anchor = /<a\b[^>]*>/i.exec(inner);
  if (!anchor) return undefined;
  const href = extractHref(anchor[0]);
  if (!href) return undefined;
  const url = unwrapBingUrl(href);
  if (!url) return undefined;
  const start = (anchor.index ?? 0) + anchor[0].length;
  const close = inner.toLowerCase().indexOf('</a>', start);
  if (close < 0) return undefined;
  return { title: decodeHtmlText(inner.slice(start, close)), url };
}

// 提取结果块摘要：优先 b_caption 内段落，回退首个 p
function extractSnippet(segment: string): string | undefined {
  const caption = /<div\b[^>]*class="[^"]*\bb_caption\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(segment);
  const scope = caption?.[1] ?? segment;
  const paragraph = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(scope);
  return paragraph?.[1] ? decodeHtmlText(paragraph[1]) : undefined;
}

// 解析 Bing 结果页：逐个 li.b_algo 块抽取标题/URL/摘要
export function parseBing(html: string): ScrapedResult[] {
  const results: ScrapedResult[] = [];
  const seen = new Set<string>();
  forEachSegment(html, /<li\b[^>]*>/gi, (segment, openingTag) => {
    const classes = extractClass(openingTag).toLowerCase().split(/\s+/);
    if (!classes.includes('b_algo')) return;
    const anchor = extractTitleAnchor(segment);
    if (!anchor || seen.has(anchor.url)) return;
    const result = toScrapedResult(anchor.title, anchor.url, extractSnippet(segment));
    if (!result) return;
    seen.add(result.url);
    results.push(result);
  });
  return results;
}

// 收敛结果数量：非法值回退默认，上限 50
function clampCount(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return DEFAULT_COUNT;
  return Math.min(Math.floor(count), MAX_COUNT);
}

// Bing 搜索源实现
export class BingProvider implements SearchProvider {
  // 源 ID
  readonly id = 'bing';
  // 显示名称
  readonly label = 'Bing';
  // 无需 API Key
  readonly requiresKey = false;

  // 执行搜索：GET 查询串请求结果页并解析
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const requestUrl = `${BING_SEARCH_URL}?q=${encodeURIComponent(formatQuery(parsed.parsed, HTML_QUERY_SYNTAX))}`;
      const html = await fetchSearchPage(requestUrl, {
        headers: {
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          Referer: 'https://www.bing.com/',
        },
        signal: parsed.signal,
        timeoutMs: parsed.timeoutMs,
      });
      const scraped = parseBing(html).slice(0, clampCount(parsed.count));
      // 空结果打印一次结构化日志，便于定位页面结构变化
      if (scraped.length === 0) {
        console.warn('[websearch] bing 空结果', { query: parsed.query, htmlLength: html.length });
      }
      return scraped.map((item) => ({
        title: item.title,
        url: item.url,
        content: item.snippet ?? '',
        sourceInput: parsed.parsed.raw,
      }));
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}
