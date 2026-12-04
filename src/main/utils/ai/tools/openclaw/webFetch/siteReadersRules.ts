/**
 * 站点 reader 规则集：按域名选择正文容器，输出清洗后的标题、正文与站点元信息
 */
import { extractHtmlTitle } from './botWallCore';
import { htmlToMarkdown } from '../utils/webFetchUtils';

// 可用的站点规则 ID
export const SITE_READER_IDS = [
  'reddit',
  'readthedocs',
  'sec-edgar',
  'github',
  'arxiv',
  'hacker-news',
  'wikipedia',
  'npm',
  'pypi',
  'mdn',
  'stack-overflow',
  'youtube',
] as const;
// 站点规则 ID 类型
export type SiteReaderId = (typeof SITE_READER_IDS)[number];
// 站点元信息
export interface SiteReaderMetadata {
  site: string;
}
// 站点提取结果
export interface SiteReaderResult {
  ruleId: SiteReaderId;
  text: string;
  title?: string;
  metadata?: SiteReaderMetadata;
}
// 站点规则提取入参
export interface SiteReaderInput {
  html: string;
  url: URL;
}
// 站点规则定义
export interface SiteReaderRule {
  id: SiteReaderId;
  matches: (url: URL) => boolean;
  extract: (input: SiteReaderInput) => SiteReaderResult | null;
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
  input: SiteReaderInput,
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
  return {
    ruleId,
    text,
    title: extractHtmlTitle(input.html),
    metadata: { site: input.url.hostname },
  };
}
// 依次尝试多个容器选择器并返回首个可读结果
function pickContainer(
  ruleId: SiteReaderId,
  input: SiteReaderInput,
  patterns: readonly RegExp[],
): SiteReaderResult | null {
  for (const pattern of patterns) {
    const result = toResult(ruleId, input, extractElementInnerHtml(input.html, pattern));
    if (result) {
      return result;
    }
  }
  return null;
}
// 域名精确或子域匹配
function matchesHost(url: URL, hosts: readonly string[]): boolean {
  return hosts.some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
  );
}

// SEC EDGAR 只命中归档中的具体文档
function matchesSecEdgar(url: URL): boolean {
  return (
    url.hostname.endsWith('sec.gov') &&
    /^\/Archives\/edgar\/data\/\d+\/.+/i.test(url.pathname) &&
    !url.pathname.endsWith('/')
  );
}

// 站点规则表，顺序即匹配优先级
export const SITE_READER_RULES: SiteReaderRule[] = [
  {
    id: 'reddit',
    matches: (url) => matchesHost(url, ['reddit.com']),
    extract: (input) =>
      pickContainer('reddit', input, [
        /<div\b[^>]*\bdata-test-id\s*=\s*["']post-content["'][^>]*>/i,
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bmd\b[^"']*["'][^>]*>/i,
      ]),
  },
  {
    id: 'readthedocs',
    matches: (url) => matchesHost(url, ['readthedocs.io', 'readthedocs.org']),
    extract: (input) =>
      pickContainer('readthedocs', input, [
        /<div\b[^>]*\brole\s*=\s*["']main["'][^>]*>/i,
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\b(?:document|rst-content)\b[^"']*["'][^>]*>/i,
        /<main\b[^>]*>/i,
      ]),
  },
  {
    id: 'sec-edgar',
    matches: matchesSecEdgar,
    extract: (input) =>
      pickContainer('sec-edgar', input, [
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bformContent\b[^"']*["'][^>]*>/i,
        /<div\b[^>]*\bid\s*=\s*["'](?:content|main-content)["'][^>]*>/i,
      ]),
  },
  {
    id: 'github',
    matches: (url) => matchesHost(url, ['github.com']),
    extract: (input) =>
      pickContainer('github', input, [
        /<article\b[^>]*\bclass\s*=\s*["'][^"']*\bmarkdown-body\b[^"']*["'][^>]*>/i,
        /<div\b[^>]*\bid\s*=\s*["']readme["'][^>]*>/i,
        /<div\b[^>]*\bdata-testid\s*=\s*["']issue-body["'][^>]*>/i,
        /<td\b[^>]*\bclass\s*=\s*["'][^"']*\bcomment-body\b[^"']*["'][^>]*>/i,
      ]),
  },
  {
    id: 'arxiv',
    matches: (url) => matchesHost(url, ['arxiv.org']),
    extract: (input) =>
      pickContainer('arxiv', input, [
        /<blockquote\b[^>]*\bclass\s*=\s*["'][^"']*\babstract\b[^"']*["'][^>]*>/i,
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\babstract\b[^"']*["'][^>]*>/i,
        /<article\b[^>]*>/i,
      ]),
  },
  {
    id: 'hacker-news',
    matches: (url) => matchesHost(url, ['news.ycombinator.com']),
    extract: (input) =>
      pickContainer('hacker-news', input, [
        /<table\b[^>]*\bclass\s*=\s*["'][^"']*\bcomment-tree\b[^"']*["'][^>]*>/i,
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bcomment\b[^"']*["'][^>]*>/i,
        /<td\b[^>]*\bclass\s*=\s*["'][^"']*\bdefault\b[^"']*["'][^>]*>/i,
      ]),
  },
  {
    id: 'wikipedia',
    matches: (url) => matchesHost(url, ['wikipedia.org']),
    extract: (input) =>
      pickContainer('wikipedia', input, [
        /<div\b[^>]*\bid\s*=\s*["']mw-content-text["'][^>]*>/i,
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bmw-parser-output\b[^"']*["'][^>]*>/i,
        /<main\b[^>]*>/i,
      ]),
  },
  {
    id: 'npm',
    matches: (url) => matchesHost(url, ['npmjs.com']),
    extract: (input) =>
      pickContainer('npm', input, [
        /<div\b[^>]*\bid\s*=\s*["']readme["'][^>]*>/i,
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bmarkdown-body\b[^"']*["'][^>]*>/i,
        /<article\b[^>]*>/i,
      ]),
  },
  {
    id: 'pypi',
    matches: (url) => matchesHost(url, ['pypi.org']),
    extract: (input) =>
      pickContainer('pypi', input, [
        /<div\b[^>]*\bid\s*=\s*["']description["'][^>]*>/i,
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bproject-description\b[^"']*["'][^>]*>/i,
        /<article\b[^>]*>/i,
      ]),
  },
  {
    id: 'mdn',
    matches: (url) => matchesHost(url, ['developer.mozilla.org']),
    extract: (input) =>
      pickContainer('mdn', input, [
        /<article\b[^>]*\bclass\s*=\s*["'][^"']*\bmain-page-content\b[^"']*["'][^>]*>/i,
        /<main\b[^>]*\bid\s*=\s*["']content["'][^>]*>/i,
        /<main\b[^>]*>/i,
      ]),
  },
  {
    id: 'stack-overflow',
    matches: (url) => matchesHost(url, ['stackoverflow.com']),
    extract: (input) =>
      pickContainer('stack-overflow', input, [
        /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bs-prose\b[^"']*["'][^>]*>/i,
        /<div\b[^>]*\bid\s*=\s*["']question["'][^>]*>/i,
        /<article\b[^>]*>/i,
      ]),
  },
  {
    id: 'youtube',
    matches: (url) => matchesHost(url, ['youtube.com', 'youtu.be']),
    extract: (input) =>
      pickContainer('youtube', input, [
        /<div\b[^>]*\bid\s*=\s*["']description["'][^>]*>/i,
        /<div\b[^>]*\bid\s*=\s*["']description-inline-expander["'][^>]*>/i,
        /<ytd-text-inline-expander\b[^>]*\bid\s*=\s*["']description["'][^>]*>/i,
      ]),
  },
];
