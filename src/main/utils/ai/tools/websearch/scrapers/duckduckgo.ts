/**
 * DuckDuckGo 免费链搜索源
 * 无 Key，走 html.duckduckgo.com 的无 JS HTML 前端，解析结果标题/URL/摘要
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from '../providers/types';
import { HTML_QUERY_SYNTAX, formatQuery } from '../format';
import { wrapProviderFailure } from '../providers/types';
import { decodeHtmlText } from '../providers/http';
import { fetchSearchPage } from './searchPageFetch';
import { extractClass, extractHref, resolveAbsoluteUrl, toScrapedResult, type ScrapedResult } from './parse';

// DuckDuckGo 无 JS HTML 搜索入口
const DDG_HTML_URL = 'https://html.duckduckgo.com/html/';

// 解析结果块：标题链接 + 摘要（DDG 的 a.result__a / .result__snippet 结构）
function parseHtmlResults(html: string): ScrapedResult[] {
  const results: ScrapedResult[] = [];
  const seen = new Set<string>();
  // 逐个扫描 result__a 标题链接
  const linkPattern = /<a\b[^>]*>/gi;
  for (const linkMatch of html.matchAll(linkPattern)) {
    const tag = linkMatch[0];
    if (!/\bresult__a\b/i.test(extractClass(tag))) continue;
    const href = extractHref(tag);
    if (!href) continue;
    // DDG 出口链接常包裹为 /l/?uddg=<encoded>，需还原目标 URL
    const url = unwrapDdgUrl(href);
    if (!url || seen.has(url)) continue;
    // 标题文本：起始标签后到 </a> 的内容
    const start = (linkMatch.index ?? 0) + tag.length;
    const end = html.toLowerCase().indexOf('</a>', start);
    if (end < 0) continue;
    const titleText = decodeHtmlText(html.slice(start, end));
    // 摘要：最近的 result__snippet 标签起至其闭合（不跨下一条标题链接）
    const lower = html.toLowerCase();
    const snippetTagIdx = lower.indexOf('result__snippet', end);
    const nextTitleIdx = lower.indexOf('result__a', end);
    let snippetText = '';
    if (snippetTagIdx > 0 && (nextTitleIdx < 0 || snippetTagIdx < nextTitleIdx)) {
      const snippetStart = html.indexOf('>', snippetTagIdx);
      const snippetClose = html.toLowerCase().indexOf('</a>', snippetStart);
      if (snippetStart > 0 && snippetClose > snippetStart) {
        snippetText = decodeHtmlText(html.slice(snippetStart + 1, snippetClose));
      }
    }
    const result = toScrapedResult(titleText, url, snippetText || undefined);
    if (result) {
      seen.add(url);
      results.push(result);
    }
  }
  return results;
}

// 还原 DDG 包裹的出口 URL（uddg 参数解码；协议相对链接补 https）
function unwrapDdgUrl(href: string): string | undefined {
  const decoded = href.replace(/&amp;/gi, '&');
  const wrapMatch = /[?&]uddg=([^&]+)/.exec(decoded);
  if (wrapMatch?.[1]) {
    try {
      return decodeURIComponent(wrapMatch[1]);
    } catch {
      return undefined;
    }
  }
  if (decoded.startsWith('//')) return resolveAbsoluteUrl(decoded, 'https://duckduckgo.com');
  return resolveAbsoluteUrl(decoded, DDG_HTML_URL);
}

// DuckDuckGo 搜索源实现
export class DuckDuckGoProvider implements SearchProvider {
  // 源 ID
  readonly id = 'duckduckgo';
  // 显示名称
  readonly label = 'DuckDuckGo';
  // 无需 API Key
  readonly requiresKey = false;

  // 执行搜索：GET 查询串请求 HTML 前端并解析结果
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const requestUrl = `${DDG_HTML_URL}?q=${encodeURIComponent(formatQuery(parsed.parsed, HTML_QUERY_SYNTAX))}`;
      const html = await fetchSearchPage(requestUrl, {
        headers: { Referer: 'https://html.duckduckgo.com/' },
        signal: parsed.signal,
        timeoutMs: parsed.timeoutMs,
      });
      const scraped = parseHtmlResults(html).slice(0, parsed.count);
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
