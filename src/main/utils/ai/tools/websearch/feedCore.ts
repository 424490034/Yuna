/**
 * Feed 发现与解析核心
 * 从 HTML <link rel="alternate"> 发现 RSS/Atom，并把订阅源转为可读 Markdown
 */

// 发现的替代表示链接
export interface FeedAlternateLink {
  // 已解析为绝对地址的链接
  href: string;
  // 替代表示类型
  kind: 'markdown' | 'feed';
}

// 站点级订阅源特征（不应作为当前页面替代表示）
const SITE_WIDE_FEED_MARKERS = ['RecentChanges', 'Special:', '/feed/', 'action=feed'];

// 默认最大条目数
const DEFAULT_MAX_ITEMS = 10;

// 单条摘要最大字符数
const MAX_SUMMARY_CHARS = 500;

// 提取 head 片段（限制扫描窗口，避免大页面全量扫描）
export function extractHeadHtml(html: string): string {
  const headStart = html.search(/<head\b/i);
  if (headStart === -1) return html.slice(0, 32 * 1024);
  const headTagEnd = html.indexOf('>', headStart);
  if (headTagEnd === -1 || headTagEnd - headStart > 4096) {
    return html.slice(headStart, headStart + 32 * 1024);
  }
  const tail = html.slice(headTagEnd + 1, headTagEnd + 1 + 128 * 1024);
  const closeOffset = tail.search(/<\/head\s*>/i);
  if (closeOffset === -1) return html.slice(headStart, headTagEnd + 1 + tail.length);
  return html.slice(headStart, headTagEnd + 1 + closeOffset + 7);
}

// 读取标签属性值（兼容单双引号）
function readAttribute(tag: string, name: string): string | undefined {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = pattern.exec(tag);
  if (!match) return undefined;
  return match[1] ?? match[2] ?? match[3] ?? '';
}

// 解析 head 中的 alternate 链接（仅页面自身，跳过站点级订阅）
export function parseAlternateLinks(html: string, pageUrl: string): FeedAlternateLink[] {
  const links: FeedAlternateLink[] = [];
  try {
    const pagePath = new URL(pageUrl).pathname.replace(/\/$/, '');
    const headHtml = extractHeadHtml(html);
    const linkTags = headHtml.match(/<link\b[^>]*>/gi) ?? [];
    for (const tag of linkTags) {
      const rel = (readAttribute(tag, 'rel') ?? '').toLowerCase();
      if (!rel.split(/\s+/).includes('alternate')) continue;
      const href = readAttribute(tag, 'href');
      if (!href) continue;
      if (SITE_WIDE_FEED_MARKERS.some((marker) => href.includes(marker))) continue;
      const resolved = new URL(href, pageUrl);
      const alternatePath = resolved.pathname;
      const pageSpecific =
        alternatePath === pagePath ||
        (pagePath !== '' && (alternatePath.startsWith(`${pagePath}/`) || alternatePath.startsWith(`${pagePath}.`)));
      if (!pageSpecific) continue;
      const type = (readAttribute(tag, 'type') ?? '').toLowerCase();
      if (type.includes('markdown')) {
        links.push({ href: resolved.toString(), kind: 'markdown' });
      } else if (pagePath !== '' && (type.includes('rss') || type.includes('atom') || type.includes('feed'))) {
        links.push({ href: resolved.toString(), kind: 'feed' });
      }
    }
  } catch {
    return links;
  }
  return links;
}

// 判断响应是否为订阅源（按 Content-Type 或正文特征）
export function isFeedDocument(contentType: string | null | undefined, body: string): boolean {
  const mime = (contentType ?? '').toLowerCase();
  if (mime.includes('rss') || mime.includes('atom') || mime.includes('feed')) return true;
  const head = body.slice(0, 2048);
  return /<rss\b/i.test(head) || /<feed\b/i.test(head) || /<rdf:RDF\b/i.test(head);
}

// 解码常见 HTML/XML 实体
function decodeFeedEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gi, (_, dec: string) => String.fromCharCode(Number.parseInt(dec, 10)));
}

// 清理订阅文本（去 CDATA、去标签、反转义、折叠空白）
function cleanFeedText(value: string): string {
  const stripped = value
    .replace(/<!\[CDATA\[/g, '')
    .replace(/\]\]>/g, '')
    .replace(/<[^>]+>/g, ' ');
  return decodeFeedEntities(stripped).replace(/\s+/g, ' ').trim();
}

// 转义正则字面量
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 读取指定标签的首个文本内容
function firstTagText(block: string, tagNames: readonly string[]): string {
  for (const name of tagNames) {
    const pattern = new RegExp(`<${escapeRegExp(name)}\\b[^>]*>([\\s\\S]*?)<\\/${escapeRegExp(name)}>`, 'i');
    const match = pattern.exec(block);
    if (match?.[1] !== undefined) return match[1];
  }
  return '';
}

// 读取首个链接地址（优先 Atom 的 href 属性，其次 RSS 的文本链接）
function firstLinkHref(block: string): string {
  const attribute = /<link\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(block);
  if (attribute) return (attribute[1] ?? attribute[2] ?? '').trim();
  return cleanFeedText(firstTagText(block, ['link']));
}

// 截断摘要
function truncateSummary(value: string): string {
  if (value.length <= MAX_SUMMARY_CHARS) return value;
  return `${value.slice(0, MAX_SUMMARY_CHARS)}...`;
}

// 按标签提取块内容
function extractBlocks(content: string, tagName: string): string[] {
  const pattern = new RegExp(`<${escapeRegExp(tagName)}\\b[^>]*>([\\s\\S]*?)<\\/${escapeRegExp(tagName)}>`, 'gi');
  const blocks: string[] = [];
  for (const match of content.matchAll(pattern)) {
    if (match[1] !== undefined) blocks.push(match[1]);
  }
  return blocks;
}

// 解析 RSS/Atom 为 Markdown（无法识别返回 null）
export function parseFeedToMarkdown(content: string, maxItems = DEFAULT_MAX_ITEMS): string | null {
  const isRss = /<rss\b/i.test(content) || /<channel\b/i.test(content);
  const isAtom = /<feed\b/i.test(content);
  if (!isRss && !isAtom) return null;
  const container = isRss
    ? (extractBlocks(content, 'channel')[0] ?? content)
    : content;
  const feedTitle =
    cleanFeedText(firstTagText(container, ['title'])) || (isRss ? 'RSS Feed' : 'Atom Feed');
  const itemTag = isRss ? 'item' : 'entry';
  const items = extractBlocks(container, itemTag).slice(0, Math.max(1, Math.floor(maxItems)));
  const lines: string[] = [`# ${feedTitle}`, ''];
  for (const item of items) {
    const itemTitle = cleanFeedText(firstTagText(item, ['title'])) || 'Untitled';
    const link = firstLinkHref(item);
    const date = cleanFeedText(firstTagText(item, ['pubDate', 'published', 'updated', 'dc:date']));
    const summary = cleanFeedText(
      firstTagText(item, ['description', 'summary', 'content:encoded', 'content']),
    );
    lines.push(`## ${itemTitle}`);
    if (date) lines.push(`*${date}*`, '');
    if (summary) lines.push(truncateSummary(summary), '');
    if (link) lines.push(`[Read more](${link})`, '');
    lines.push('---', '');
  }
  return lines.join('\n');
}
