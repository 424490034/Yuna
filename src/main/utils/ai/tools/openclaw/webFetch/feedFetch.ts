/**
 * WebFetch 订阅源识别
 * 直接识别 RSS/Atom 响应，或从页面 alternate 链接发现订阅源并转可读 Markdown
 */
import { fetchWithSsrFGuard } from '../utils/fetchGuard';
import { readResponseText } from '../utils/webShared';
import { isFeedDocument, parseAlternateLinks, parseFeedToMarkdown } from '../../websearch/feedCore';

// 备用抓取函数（测试可注入）
export type FeedPageFetcher = (url: string, timeoutSeconds: number) => Promise<string>;

// 订阅源响应体读取上限（2MB）
const FEED_MAX_BYTES = 2 * 1024 * 1024;

// 最小可用订阅正文长度（低于该长度视为无有效条目）
const MIN_FEED_CONTENT_CHARS = 40;

// 最小可用 markdown 替代正文长度（低于该长度视为导航页）
const MIN_MARKDOWN_CONTENT_CHARS = 100;

// 默认抓取：沿用 SSRF 守卫与超时
async function defaultFeedFetcher(url: string, timeoutSeconds: number): Promise<string> {
  const result = await fetchWithSsrFGuard({
    url,
    timeoutMs: timeoutSeconds * 1000,
    maxRedirects: 3,
    init: {
      headers: {
        Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8',
      },
    },
  });
  try {
    const body = await readResponseText(result.response, { maxBytes: FEED_MAX_BYTES });
    return body.text;
  } finally {
    await result.release();
  }
}

// 订阅源解析输入
export interface FeedResolutionInput {
  // 页面或响应正文
  html: string;
  // 当前页面 URL
  url: string;
  // 响应 Content-Type
  contentType?: string | null;
  // 单次抓取超时（秒）
  timeoutSeconds: number;
  // 抓取函数（缺省走 SSRF 守卫）
  fetcher?: FeedPageFetcher;
}

// 订阅源解析结果
export interface FeedResolution {
  // 可读 Markdown
  text: string;
  // 解析来源类型
  kind: 'feed' | 'markdown';
  // 订阅源标题
  title?: string;
  // 实际使用的订阅地址
  sourceUrl: string;
}

// 从 Markdown 首行提取标题
function extractFeedTitle(markdown: string): string | undefined {
  const match = /^#\s+(.+)$/m.exec(markdown);
  return match?.[1]?.trim() || undefined;
}

// 判断替代内容是否像 HTML 页面（避免把导航页当 markdown）
function looksLikeHtml(value: string): boolean {
  const head = value.slice(0, 512).trimStart().toLowerCase();
  return head.startsWith('<html') || head.startsWith('<!doctype html') || /<body\b/.test(head);
}

// 识别并解析订阅源（无命中返回 null）
export async function resolveFeedContent(input: FeedResolutionInput): Promise<FeedResolution | null> {
  // 响应本身即订阅源时直接解析
  if (isFeedDocument(input.contentType, input.html)) {
    const parsed = parseFeedToMarkdown(input.html);
    if (parsed) {
      return { text: parsed, kind: 'feed', title: extractFeedTitle(parsed), sourceUrl: input.url };
    }
  }
  // 页面 alternate 链接：优先 markdown，其次订阅源
  const alternates = parseAlternateLinks(input.html, input.url);
  if (alternates.length === 0) return null;
  const fetcher = input.fetcher ?? defaultFeedFetcher;
  const markdownAlternate = alternates.find((link) => link.kind === 'markdown');
  if (markdownAlternate) {
    try {
      const body = await fetcher(markdownAlternate.href, input.timeoutSeconds);
      const trimmed = body.trim();
      if (trimmed.length > MIN_MARKDOWN_CONTENT_CHARS && !looksLikeHtml(trimmed)) {
        return {
          text: body,
          kind: 'markdown',
          title: extractFeedTitle(body),
          sourceUrl: markdownAlternate.href,
        };
      }
    } catch {
      // markdown 候选失败时继续尝试订阅源
    }
  }
  const feedAlternates = alternates.filter((link) => link.kind === 'feed');
  for (const alternate of feedAlternates.slice(0, 2)) {
    try {
      const body = await fetcher(alternate.href, input.timeoutSeconds);
      const parsed = parseFeedToMarkdown(body);
      if (parsed && parsed.includes('## ') && parsed.trim().length > MIN_FEED_CONTENT_CHARS) {
        return { text: parsed, kind: 'feed', title: extractFeedTitle(parsed), sourceUrl: alternate.href };
      }
    } catch {
      // 单个候选失败时继续尝试下一个
    }
  }
  return null;
}
