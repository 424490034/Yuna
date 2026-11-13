/**
 * 站点特化 reader 规则：按域名选择提取容器，规则可整体关闭或按 ID 禁用
 */
import { extractHtmlTitle } from './botWallCore';
import { htmlToMarkdown } from '../utils/webFetchUtils';

// 可用的站点规则 ID
export const SITE_READER_IDS = ['reddit', 'readthedocs', 'sec-edgar'] as const;

// 站点规则 ID 类型
export type SiteReaderId = (typeof SITE_READER_IDS)[number];

// 站点提取结果
export interface SiteReaderResult {
  ruleId: SiteReaderId;
  text: string;
  title?: string;
}

// 站点规则查询条件
export interface SiteReaderQuery {
  enabled?: boolean;
  disabledIds?: readonly string[];
}

// 站点规则定义
interface SiteReaderRule {
  id: SiteReaderId;
  matches: (url: URL) => boolean;
  extract: (html: string) => SiteReaderResult | null;
}

// 按开标签定位并取出内部 HTML 片段
function extractElementInnerHtml(html: string, openingTag: RegExp): string | null {
  const opening = openingTag.exec(html);
  if (!opening) {
    return null;
  }
  const tagName = /^<([a-zA-Z][\w-]*)/.exec(opening[0])?.[1];
  if (!tagName) {
    return null;
  }
  if (/\/>$/.test(opening[0])) {
    return null;
  }
  const innerStart = opening.index + opening[0].length;
  const tagPattern = new RegExp(`<(/?)${tagName}\\b[^>]*>`, 'gi');
  tagPattern.lastIndex = innerStart;
  let depth = 1;
  let match: RegExpExecArray | null = tagPattern.exec(html);
  while (match) {
    if (match[1] === '/') {
      depth -= 1;
    } else if (!/\/>$/.test(match[0])) {
      depth += 1;
    }
    if (depth === 0) {
      return html.slice(innerStart, match.index);
    }
    match = tagPattern.exec(html);
  }
  return null;
}

// 把 HTML 片段转为可读结果
function toResult(
  ruleId: SiteReaderId,
  html: string,
  fragment: string | null,
): SiteReaderResult | null {
  if (!fragment) {
    return null;
  }
  const rendered = htmlToMarkdown(fragment);
  const text = rendered.text.trim();
  if (!text) {
    return null;
  }
  return { ruleId, text, title: extractHtmlTitle(html) };
}

// Reddit：优先新界面帖子容器，其次旧界面正文
function extractReddit(html: string): SiteReaderResult | null {
  const fragment =
    extractElementInnerHtml(
      html,
      /<div\b[^>]*\bdata-test-id\s*=\s*["']post-content["'][^>]*>/i,
    ) ??
    extractElementInnerHtml(
      html,
      /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bmd\b[^"']*["'][^>]*>/i,
    );
  return toResult('reddit', html, fragment);
}

// Read the Docs：优先主内容容器
function extractReadTheDocs(html: string): SiteReaderResult | null {
  const fragment =
    extractElementInnerHtml(html, /<div\b[^>]*\brole\s*=\s*["']main["'][^>]*>/i) ??
    extractElementInnerHtml(
      html,
      /<div\b[^>]*\bclass\s*=\s*["'][^"']*\b(?:document|rst-content)\b[^"']*["'][^>]*>/i,
    ) ??
    extractElementInnerHtml(html, /<main\b[^>]*>/i);
  return toResult('readthedocs', html, fragment);
}

// SEC EDGAR：只处理归档中的具体文档
function extractSecEdgar(html: string): SiteReaderResult | null {
  const fragment =
    extractElementInnerHtml(
      html,
      /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bformContent\b[^"']*["'][^>]*>/i,
    ) ??
    extractElementInnerHtml(html, /<div\b[^>]*\bid\s*=\s*["'](?:content|main-content)["'][^>]*>/i);
  return toResult('sec-edgar', html, fragment);
}

// 站点规则表
const RULES: SiteReaderRule[] = [
  {
    id: 'reddit',
    matches: (url) =>
      url.hostname === 'reddit.com' || url.hostname.endsWith('.reddit.com'),
    extract: extractReddit,
  },
  {
    id: 'readthedocs',
    matches: (url) =>
      url.hostname.endsWith('.readthedocs.io') ||
      url.hostname === 'readthedocs.org' ||
      url.hostname === 'www.readthedocs.org',
    extract: extractReadTheDocs,
  },
  {
    id: 'sec-edgar',
    matches: (url) =>
      url.hostname.endsWith('sec.gov') &&
      /^\/Archives\/edgar\/data\/\d+\/.+/i.test(url.pathname) &&
      !url.pathname.endsWith('/'),
    extract: extractSecEdgar,
  },
];

// 列出所有规则 ID
export function listSiteReaderIds(): SiteReaderId[] {
  return SITE_READER_IDS.slice();
}

// 按 URL 解析命中的规则
export function resolveSiteReader(
  rawUrl: string,
  query: SiteReaderQuery = {},
): { id: SiteReaderId } | undefined {
  if (query.enabled === false) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return undefined;
  }
  const disabled = new Set(query.disabledIds ?? []);
  const rule = RULES.find((item) => !disabled.has(item.id) && item.matches(url));
  return rule ? { id: rule.id } : undefined;
}

// 应用站点规则提取内容
export function applySiteReader(
  params: { url: string; html: string } & SiteReaderQuery,
): SiteReaderResult | null {
  if (params.enabled === false) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(params.url);
  } catch {
    return null;
  }
  const disabled = new Set(params.disabledIds ?? []);
  const rule = RULES.find((item) => !disabled.has(item.id) && item.matches(url));
  if (!rule) {
    return null;
  }
  try {
    return rule.extract(params.html);
  } catch {
    return null;
  }
}
