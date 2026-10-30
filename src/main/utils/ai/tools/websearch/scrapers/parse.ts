/**
 * 免费链 HTML 搜索源通用解析工具
 * 供 duckduckgo/startpage/mojeek/ecosia 等无 Key 源复用的结果抽取逻辑
 */
import { asText } from '../providers/types';

// 解析出的单条结果
export interface ScrapedResult {
  // 结果标题
  title: string;
  // 结果 URL
  url: string;
  // 结果摘要（可缺失）
  snippet?: string;
}

// 从属性片段中提取 href 值（兼容单双引号）
export function extractHref(tag: string): string | undefined {
  const match = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  if (!match) return undefined;
  const href = match[1] ?? match[2] ?? match[3] ?? '';
  return href.length > 0 ? href : undefined;
}

// 从标签片段中提取 class 属性值
export function extractClass(tag: string): string {
  const match = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : '';
}

// 相对 URL 解析为绝对 URL（非 http/https 或解析失败返回 undefined）
export function resolveAbsoluteUrl(href: string, base: string): string | undefined {
  try {
    const url = new URL(href, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

// 逐段扫描 HTML：按起始标签切段并回调（段含起始标签到下一同级起始标签前的内容）
export function forEachSegment(
  html: string,
  startPattern: RegExp,
  onNext: (segment: string, openingTag: string) => void,
): void {
  const pattern = new RegExp(startPattern.source, 'gi');
  const positions: Array<{ index: number; tag: string }> = [];
  for (const match of html.matchAll(pattern)) {
    positions.push({ index: match.index ?? 0, tag: match[0] });
  }
  for (let i = 0; i < positions.length; i++) {
    const start = positions[i];
    const end = i + 1 < positions.length ? positions[i + 1].index : html.length;
    onNext(html.slice(start.index, end), start.tag);
  }
}

// 校验结果三元组合法性（标题与 URL 必须非空）
export function toScrapedResult(titleText: string, url: string, snippetText: string | undefined): ScrapedResult | undefined {
  const title = asText(titleText);
  if (!title || !url) return undefined;
  return snippetText ? { title, url, snippet: asText(snippetText) } : { title, url };
}
