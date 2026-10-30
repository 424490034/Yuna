// info Reddit 帖子抓取器(公开 .json 后缀接口)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asNumber, asString, finalizeContent, fetchJson } from './utils';

// info Reddit 域名(含 www/old)
const HOSTS = ['reddit.com'];

// info 帖子结构(仅取需要字段)
interface RedditPost {
  title?: unknown;
  selftext?: unknown;
  author?: unknown;
  score?: unknown;
  num_comments?: unknown;
  subreddit?: unknown;
  url?: unknown;
  is_self?: unknown;
}

// info 评论结构(仅取需要字段)
interface RedditComment {
  body?: unknown;
  author?: unknown;
  score?: unknown;
}

// info listing 子项(kind + data)
interface ListingChild {
  kind?: unknown;
  data?: unknown;
}

// info 从 URL 构造 .json 接口地址(去掉 www 与末尾斜杠)
function buildRedditJsonUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^(www|old)\./, '');
    if (!HOSTS.includes(host)) return null;
    const cleanPath = parsed.pathname.replace(/\/$/, '').replace(/\.json$/, '');
    if (!cleanPath) return null;
    return `${parsed.origin}${cleanPath}.json${parsed.search}`;
  } catch {
    return null;
  }
}

// info 渲染单个帖子及前 10 条评论
function renderPost(
  // info 帖子 listing 子项
  postChildren: ListingChild[],
  // info 评论 listing 子项(可为空)
  commentChildren: ListingChild[],
): { title: string; md: string } | null {
  // info 帖子主体
  const postData = postChildren[0]?.data;
  if (!postData) return null;
  const post = postData as RedditPost;
  const title = asString(post.title) || 'Reddit 帖子';

  // info 元信息行
  let md = `# ${title}\n\n`;
  md += `**r/${asString(post.subreddit)}** · u/${asString(post.author)} · ${asNumber(post.score)} 分 · ${asNumber(post.num_comments)} 评论\n\n`;

  // info 自述文本或外链
  if (post.is_self === true && asString(post.selftext)) {
    md += `${asString(post.selftext)}\n\n`;
  } else if (!post.is_self) {
    md += `**链接:** ${asString(post.url)}\n\n`;
  }

  // info 评论列表
  if (commentChildren.length > 0) {
    md += `## 热门评论\n\n`;
    for (const child of commentChildren.slice(0, 10)) {
      if (asString(child.kind) !== 't1') continue;
      const comment = child.data as RedditComment;
      md += `### u/${asString(comment.author)} · ${asNumber(comment.score)} 分\n\n`;
      md += `${asString(comment.body)}\n\n---\n\n`;
    }
  }
  return { title, md };
}

// info 抓取 Reddit 帖子并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info JSON 地址构造失败即失败
  const jsonUrl = buildRedditJsonUrl(url);
  if (!jsonUrl) throw new Error(`无法从 URL 解析 Reddit 帖子: ${url}`);

  // info Reddit .json 接口返回 listing 数组
  const data = await fetchJson<unknown>(jsonUrl, { ...opts, headers: { Accept: 'application/json' } });
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error(`Reddit 接口返回结构异常: ${jsonUrl}`);
  }

  // info 提取帖子 listing 的 children
  const firstListing = data[0] as { data?: { children?: unknown } };
  const postChildren = Array.isArray(firstListing?.data?.children)
    ? (firstListing.data.children as ListingChild[])
    : [];

  // info 提取评论 listing 的 children(可缺失)
  const secondListing = data.length > 1 ? (data[1] as { data?: { children?: unknown } }) : undefined;
  const commentChildren = Array.isArray(secondListing?.data?.children)
    ? (secondListing.data.children as ListingChild[])
    : [];

  const rendered = renderPost(postChildren, commentChildren);
  if (!rendered) throw new Error(`Reddit 帖子数据缺失: ${url}`);

  return {
    title: rendered.title,
    url,
    content: finalizeContent(rendered.md),
    fetchedAt: new Date().toISOString(),
  };
}

// info Reddit 抓取器实例
export const redditScraper: Scraper = {
  id: 'reddit',
  hosts: HOSTS,
  scrape,
};
