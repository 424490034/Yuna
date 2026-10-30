// info Hacker News 条目页抓取器(Algolia 公开 items API)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asNumber, asString, decodeHtmlSnippet, finalizeContent, fetchJson } from './utils';

// info HN 域名(含 www)
const HOSTS = ['news.ycombinator.com'];

// info Algolia item 结构(仅取需要字段)
interface HnItem {
  // info 条目 ID
  id?: unknown;
  // info 标题(story 有)
  title?: unknown;
  // info 正文/评论文本
  text?: unknown;
  // info 外链 URL(story 有)
  url?: unknown;
  // info 作者
  author?: unknown;
  // info 分数(story 有)
  points?: unknown;
  // info 子评论列表
  children?: unknown;
}

// info 从 URL 提取条目 ID(/item?id=123)
function extractItemId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    if (parsed.pathname !== '/item') return null;
    const id = parsed.searchParams.get('id');
    return id && /^\d+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

// info 递归渲染评论(限深度 2、每层前 5 条,防止请求放大)
function renderComments(items: unknown, depth: number, md: string): string {
  // info 终止条件
  if (depth > 2 || !Array.isArray(items)) return md;
  let output = md;

  // info 逐条渲染
  for (const item of (items as HnItem[]).slice(0, 5)) {
    const author = asString(item.author);
    const text = asString(item.text);
    if (!author && !text) continue;
    output += `${'  '.repeat(depth)}**${author || '匿名'}**\n`;
    if (text) {
      // info 缩进评论文本
      const lines = decodeHtmlSnippet(text).split('\n');
      output += `${lines.map((line) => `${'  '.repeat(depth)}${line}`).join('\n')}\n`;
    }
    output += '\n';
    output = renderComments(item.children, depth + 1, output);
  }
  return output;
}

// info 抓取 HN 条目及其评论并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 条目 ID 提取失败即失败
  const itemId = extractItemId(url);
  if (!itemId) throw new Error(`无法从 URL 解析 Hacker News 条目: ${url}`);

  // info 调用 Algolia items API
  const item = await fetchJson<HnItem>(
    `https://hn.algolia.com/api/v1/items/${itemId}`,
    opts,
  );

  // info 组装 markdown 输出
  const title = asString(item.title) || `Hacker News 条目 ${itemId}`;
  let md = `# ${title}\n\n`;
  if (asString(item.url)) md += `**链接:** ${asString(item.url)}\n`;
  md += `**作者:** ${asString(item.author) || '匿名'} · **分数:** ${asNumber(item.points)}\n\n`;

  // info 正文(story 自述或评论主体)
  if (asString(item.text)) md += `${decodeHtmlSnippet(asString(item.text))}\n\n`;

  // info 评论树
  if (Array.isArray(item.children) && item.children.length > 0) {
    md += `---\n\n## 评论\n\n`;
    md = renderComments(item.children, 0, md);
  }

  return {
    title,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info Hacker News 抓取器实例
export const hackerNewsScraper: Scraper = {
  id: 'hackernews',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的条目 ID 提取函数
export const extractHackerNewsItemId = extractItemId;
