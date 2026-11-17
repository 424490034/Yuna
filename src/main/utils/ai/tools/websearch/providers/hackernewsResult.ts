/**
 * Hacker News 命中解析与结果映射（纯函数）
 * 把 Algolia 原始命中归一为引擎内部搜索结果结构
 */
import type { SearchResultItem } from './types';
import { decodeHtmlText } from './http';
import { decodeHtmlSnippet } from '../scrapers/utils';

// 检索条目类型
export type HackerNewsKind = 'story' | 'comment';

// HN 命中条目（仅保留结果映射需要的字段）
export interface HackerNewsHit {
  // 条目 ID
  objectID?: string;
  // 作者
  author?: string;
  // 创建时间（ISO）
  createdAt?: string;
  // story 标题
  title?: string;
  // story 提交的外链
  url?: string;
  // story 正文（Ask HN 等）
  storyText?: string;
  // story 分值
  points?: number;
  // story 评论数
  numComments?: number;
  // comment 正文
  commentText?: string;
  // comment 所属 story 标题
  storyTitle?: string;
}

// 判断未知值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 安全提取非空字符串（折叠空白）
function asTrimmed(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > 0 ? text : undefined;
}

// 安全提取原始字符串（保留 HTML 标记，供后续解码）
function asRaw(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

// 安全提取 ID（兼容字符串与数字）
function asIdentifier(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

// 安全提取有限数值
function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// 把 Algolia 原始命中归一为内部结构（结构非法时返回 undefined）
export function parseHackerNewsHit(raw: unknown): HackerNewsHit | undefined {
  if (!isRecord(raw)) return undefined;
  const hit: HackerNewsHit = {};
  const objectID = asIdentifier(raw.objectID);
  if (objectID) hit.objectID = objectID;
  const author = asTrimmed(raw.author);
  if (author) hit.author = author;
  const createdAt = asTrimmed(raw.created_at);
  if (createdAt) hit.createdAt = createdAt;
  const title = asTrimmed(raw.title);
  if (title) hit.title = title;
  const url = asTrimmed(raw.url);
  if (url) hit.url = url;
  const storyText = asRaw(raw.story_text);
  if (storyText) hit.storyText = storyText;
  const points = asFiniteNumber(raw.points);
  if (points !== undefined) hit.points = points;
  const numComments = asFiniteNumber(raw.num_comments);
  if (numComments !== undefined) hit.numComments = numComments;
  const commentText = asRaw(raw.comment_text);
  if (commentText) hit.commentText = commentText;
  const storyTitle = asTrimmed(raw.story_title);
  if (storyTitle) hit.storyTitle = storyTitle;
  return Object.keys(hit).length > 0 ? hit : undefined;
}

// 解码 HN 正文 HTML（先保留段落语义，再折叠空白与实体）
function decodeHackerNewsText(html: string): string {
  return decodeHtmlText(decodeHtmlSnippet(html));
}

// 构造 story 摘要（分值、评论数、作者、时间、外链与正文）
function storyContent(hit: HackerNewsHit): string {
  const stats = [`${hit.points ?? 0} points`, `${hit.numComments ?? 0} comments`];
  if (hit.author) stats.push(`by ${hit.author}`);
  if (hit.createdAt) stats.push(hit.createdAt);
  const text = hit.storyText ? decodeHackerNewsText(hit.storyText) : '';
  return [stats.join(', '), hit.url, text].filter(Boolean).join(' — ');
}

// 构造 comment 标题（作者与所属 story）
function commentTitle(hit: HackerNewsHit): string {
  const by = hit.author ? `Comment by ${hit.author}` : 'Comment';
  return hit.storyTitle ? `${by} on: ${hit.storyTitle}` : by;
}

// 构造 comment 摘要（正文与时间）
function commentContent(hit: HackerNewsHit): string {
  const text = hit.commentText ? decodeHackerNewsText(hit.commentText) : '';
  return [text, hit.createdAt].filter(Boolean).join(' — ');
}

// 把单条命中映射为搜索结果（缺少条目 ID 时返回 undefined）
export function mapHackerNewsHit(
  hit: HackerNewsHit,
  kind: HackerNewsKind,
  sourceInput: string,
): SearchResultItem | undefined {
  if (!hit.objectID) return undefined;
  const url = `https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID)}`;
  const publishedDate = hit.createdAt;
  if (kind === 'story') {
    return {
      title: hit.title || url,
      url,
      content: storyContent(hit),
      sourceInput,
      ...(publishedDate ? { publishedDate } : {}),
    };
  }
  return {
    title: commentTitle(hit),
    url,
    content: commentContent(hit),
    sourceInput,
    ...(publishedDate ? { publishedDate } : {}),
  };
}

// 合并 story 与 comment：story 占半数槽位，另一类数量不足时互相回填
export function mergeHackerNewsResults(
  stories: readonly SearchResultItem[],
  comments: readonly SearchResultItem[],
  count: number,
): SearchResultItem[] {
  const picked = stories.slice(0, Math.max(Math.ceil(count / 2), count - comments.length));
  return [...picked, ...comments.slice(0, count - picked.length)];
}
