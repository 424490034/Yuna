/**
 * 免费链 HTML 搜索源：startpage / mojeek / ecosia
 * 无 Key，浏览器 UA 直接抓取服务端渲染结果页并解析
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from '../providers/types';
import { HTML_QUERY_SYNTAX, formatQuery } from '../format';
import { wrapProviderFailure } from '../providers/types';
import { decodeHtmlText } from '../providers/http';
import { fetchSearchPage } from './searchPageFetch';
import { extractClass, extractHref, resolveAbsoluteUrl, toScrapedResult, type ScrapedResult } from './parse';

// Startpage 搜索入口（GET 即可返回服务端渲染结果页）
const STARTPAGE_SEARCH_URL = 'https://www.startpage.com/sp/search';
// Mojeek 搜索入口（独立索引，无需 Key）
const MOJEEK_SEARCH_URL = 'https://www.mojeek.com/search';
// Ecosia 搜索入口
const ECOSIA_SEARCH_URL = 'https://www.ecosia.org/search';

// 从结果块片段中提取指定 class 的子元素文本
function textOfClass(segment: string, classToken: string, from: number): string | undefined {
  const lower = segment.toLowerCase();
  const idx = lower.indexOf(classToken.toLowerCase(), from);
  if (idx < 0) return undefined;
  const tagStart = segment.lastIndexOf('<', idx);
  if (tagStart < 0) return undefined;
  const contentStart = segment.indexOf('>', idx);
  if (contentStart < 0) return undefined;
  const close = segment.indexOf('</', contentStart);
  if (close < 0) return undefined;
  return decodeHtmlText(segment.slice(contentStart + 1, close));
}

// 判断 URL 主机是否属于给定站点（精确或子域）
function isHostOf(url: string, host: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === host || parsed.hostname.endsWith(`.${host}`);
  } catch {
    return false;
  }
}

// 解析 Startpage 结果页：div.result 容器 + a.result-link 直链标题 + p.description 摘要
function parseStartpage(html: string): ScrapedResult[] {
  const results: ScrapedResult[] = [];
  const seen = new Set<string>();
  const lower = html.toLowerCase();
  // 逐个定位 a.result-link 标题锚
  let cursor = 0;
  for (;;) {
    const anchorIdx = lower.indexOf('result-link', cursor);
    if (anchorIdx < 0) break;
    const tagStart = html.lastIndexOf('<', anchorIdx);
    const tagEnd = html.indexOf('>', anchorIdx);
    if (tagStart < 0 || tagEnd < 0) break;
    const tag = html.slice(tagStart, tagEnd + 1);
    cursor = tagEnd;
    if (!/<a\b/i.test(tag)) continue;
    const href = extractHref(tag);
    if (!href) continue;
    const url = resolveAbsoluteUrl(href, STARTPAGE_SEARCH_URL);
    // 过滤站内导航与重复项
    if (!url || seen.has(url) || isHostOf(url, 'startpage.com')) continue;
    const close = lower.indexOf('</a>', tagEnd);
    if (close < 0) break;
    const title = decodeHtmlText(html.slice(tagEnd + 1, close));
    // 摘要：同块内向后找 p.description
    const nextAnchor = lower.indexOf('result-link', close);
    const blockEnd = nextAnchor < 0 ? html.length : nextAnchor;
    const descIdx = lower.indexOf('description', close);
    const snippet = descIdx > 0 && descIdx < blockEnd ? textOfClass(html, 'description', descIdx) : undefined;
    const result = toScrapedResult(title, url, snippet);
    if (result) {
      seen.add(url);
      results.push(result);
    }
    cursor = close;
  }
  return results;
}

// 解析 Mojeek 结果页：ul.results-standard > li + a.title 直链标题 + p.s 摘要
function parseMojeek(html: string): ScrapedResult[] {
  const results: ScrapedResult[] = [];
  const seen = new Set<string>();
  const lower = html.toLowerCase();
  let cursor = 0;
  for (;;) {
    const anchorIdx = lower.indexOf('class="title"', cursor);
    if (anchorIdx < 0) break;
    const tagStart = html.lastIndexOf('<', anchorIdx);
    const tagEnd = html.indexOf('>', anchorIdx);
    if (tagStart < 0 || tagEnd < 0) break;
    cursor = tagEnd;
    const tag = html.slice(tagStart, tagEnd + 1);
    if (!/<a\b/i.test(tag)) continue;
    const href = extractHref(tag);
    if (!href) continue;
    const url = resolveAbsoluteUrl(href, MOJEEK_SEARCH_URL);
    // 过滤 Mojeek 站内导航与重复项
    if (!url || seen.has(url) || isHostOf(url, 'mojeek.com')) continue;
    const close = lower.indexOf('</a>', tagEnd);
    if (close < 0) break;
    const title = decodeHtmlText(html.slice(tagEnd + 1, close));
    // 摘要：class="s" 的 p 元素
    const nextAnchor = lower.indexOf('class="title"', close);
    const blockEnd = nextAnchor < 0 ? html.length : nextAnchor;
    const snippetIdx = lower.indexOf('class="s"', close);
    const snippet = snippetIdx > 0 && snippetIdx < blockEnd ? textOfClass(html, 'class="s"', snippetIdx) : undefined;
    const result = toScrapedResult(title, url, snippet);
    if (result) {
      seen.add(url);
      results.push(result);
    }
    cursor = close;
  }
  return results;
}

// 解析 Ecosia 结果页：article[data-test-id=organic-result] + result-title 标题 + web-result-description 摘要
function parseEcosia(html: string): ScrapedResult[] {
  const results: ScrapedResult[] = [];
  const seen = new Set<string>();
  const lower = html.toLowerCase();
  // 逐个扫描 <a> 锚：标题锚的特征是标签属性含 result-title（含 result-title-link 变体）
  const anchorPattern = /<a\b[^>]*>/gi;
  for (const anchorMatch of html.matchAll(anchorPattern)) {
    const tag = anchorMatch[0];
    if (!/\bresult-title/i.test(extractClass(tag)) && !/data-test-id="[^"]*result-title/i.test(tag)) continue;
    const href = extractHref(tag);
    if (!href) continue;
    const url = resolveAbsoluteUrl(href, ECOSIA_SEARCH_URL);
    if (!url || seen.has(url)) continue;
    // 标题文本：锚内容（含 h2 标题）
    const start = (anchorMatch.index ?? 0) + tag.length;
    const close = lower.indexOf('</a>', start);
    if (close < 0) continue;
    const title = decodeHtmlText(html.slice(start, close));
    // 摘要：data-test-id="web-result-description"，止于下一个锚
    const nextAnchor = lower.indexOf('<a', close);
    const blockEnd = nextAnchor < 0 ? html.length : nextAnchor;
    const descIdx = lower.indexOf('web-result-description', close);
    const snippet = descIdx > 0 && descIdx < blockEnd ? textOfClass(html, 'web-result-description', descIdx) : undefined;
    const result = toScrapedResult(title, url, snippet);
    if (result) {
      seen.add(url);
      results.push(result);
    }
  }
  return results;
}

// Startpage 搜索源
export class StartpageProvider implements SearchProvider {
  // 源 ID
  readonly id = 'startpage';
  // 显示名称
  readonly label = 'Startpage';
  // 无需 API Key
  readonly requiresKey = false;

  // 执行搜索：GET 查询串请求结果页并解析
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const requestUrl = `${STARTPAGE_SEARCH_URL}?query=${encodeURIComponent(formatQuery(parsed.parsed, HTML_QUERY_SYNTAX))}`;
      const html = await fetchSearchPage(requestUrl, {
        headers: { Referer: 'https://www.startpage.com/' },
        signal: parsed.signal,
        timeoutMs: parsed.timeoutMs,
      });
      return parseStartpage(html)
        .slice(0, parsed.count)
        .map((item) => ({ title: item.title, url: item.url, content: item.snippet ?? '', sourceInput: parsed.parsed.raw }));
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Mojeek 搜索源
export class MojeekProvider implements SearchProvider {
  // 源 ID
  readonly id = 'mojeek';
  // 显示名称
  readonly label = 'Mojeek';
  // 无需 API Key
  readonly requiresKey = false;

  // 执行搜索：GET 查询串请求结果页并解析
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const requestUrl = `${MOJEEK_SEARCH_URL}?q=${encodeURIComponent(formatQuery(parsed.parsed, HTML_QUERY_SYNTAX))}`;
      const html = await fetchSearchPage(requestUrl, {
        signal: parsed.signal,
        timeoutMs: parsed.timeoutMs,
      });
      return parseMojeek(html)
        .slice(0, parsed.count)
        .map((item) => ({ title: item.title, url: item.url, content: item.snippet ?? '', sourceInput: parsed.parsed.raw }));
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Ecosia 搜索源
export class EcosiaProvider implements SearchProvider {
  // 源 ID
  readonly id = 'ecosia';
  // 显示名称
  readonly label = 'Ecosia';
  // 无需 API Key
  readonly requiresKey = false;

  // 执行搜索：GET 查询串请求结果页并解析
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const requestUrl = `${ECOSIA_SEARCH_URL}?q=${encodeURIComponent(formatQuery(parsed.parsed, HTML_QUERY_SYNTAX))}`;
      const html = await fetchSearchPage(requestUrl, {
        signal: parsed.signal,
        timeoutMs: parsed.timeoutMs,
      });
      const scraped = parseEcosia(html);
      // 空结果打印一次结构化日志，便于定位页面结构变化或跳转
      if (scraped.length === 0) {
        console.warn('[websearch] ecosia 空结果', { query: parsed.query, htmlLength: html.length });
      }
      return scraped
        .slice(0, parsed.count)
        .map((item) => ({ title: item.title, url: item.url, content: item.snippet ?? '', sourceInput: parsed.parsed.raw }));
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}
