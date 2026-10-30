// info MDN 文档页抓取器(index.json 结构化内容接口)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, decodeHtmlSnippet, finalizeContent, fetchJson } from './utils';

// info MDN 域名
const HOSTS = ['developer.mozilla.org'];

// info MDN 正文 section 结构(仅取需要字段)
interface MdnSection {
  // info section 类型(prose/code_example/definition_list 等)
  type?: unknown;
  // info section 内容
  value?: {
    title?: unknown;
    content?: unknown;
    isH3?: unknown;
    code?: unknown;
    language?: unknown;
    items?: unknown;
  };
}

// info MDN index.json 顶层结构
interface MdnDoc {
  // info doc 节点
  doc?: {
    title?: unknown;
    summary?: unknown;
    body?: unknown;
  };
}

// info 从 URL 构造 index.json 接口地址(仅处理 /docs/ 路径)
function buildJsonUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    if (!parsed.pathname.includes('/docs/')) return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}/index.json`;
  } catch {
    return null;
  }
}

// info 单个 section 转 markdown(字段缺失降级空串)
function sectionToMarkdown(section: MdnSection): string {
  const type = asString(section.type);
  const value = section.value ?? {};

  // info prose 段落(可带标题)
  if (type === 'prose') {
    const body = decodeHtmlSnippet(asString(value.content));
    const title = asString(value.title);
    if (!body && !title) return '';
    const level = value.isH3 === true ? '###' : '##';
    return title ? `${level} ${title}\n\n${body}` : body;
  }

  // info 代码示例
  if (type === 'code_example') {
    const title = asString(value.title);
    const code = asString(value.code);
    const lang = asString(value.language);
    const parts: string[] = [];
    if (title) parts.push(`### ${title}`);
    if (code) parts.push(`\`\`\`${lang}\n${code}\n\`\`\``);
    return parts.join('\n\n');
  }

  // info 定义列表
  if (type === 'definition_list' && Array.isArray(value.items)) {
    return value.items
      .map((item) => {
        const record = item as Record<string, unknown>;
        return `**${asString(record.term)}**\n${decodeHtmlSnippet(asString(record.description))}`;
      })
      .join('\n\n');
  }

  // info 其余类型(兼容性表/规范)给出指引占位
  if (type === 'browser_compatibility' || type === 'specifications') {
    const title = asString(value.title);
    return title ? `## ${title}\n\n(详见 MDN 原页面)` : '';
  }

  return '';
}

// info 抓取 MDN 文档并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 接口地址构造失败即失败
  const jsonUrl = buildJsonUrl(url);
  if (!jsonUrl) throw new Error(`无法从 URL 解析 MDN 文档路径: ${url}`);

  // info 请求结构化 JSON
  const data = await fetchJson<MdnDoc>(jsonUrl, opts);
  const doc = data.doc ?? {};
  const title = asString(doc.title);
  if (!title) throw new Error(`MDN 接口未返回文档标题: ${jsonUrl}`);

  // info 拼装标题 + 摘要 + 正文 sections
  let md = `# ${title}\n\n`;
  if (asString(doc.summary)) md += `${decodeHtmlSnippet(asString(doc.summary))}\n\n`;

  // info 遍历正文 sections
  if (Array.isArray(doc.body)) {
    const parts = (doc.body as MdnSection[])
      .map(sectionToMarkdown)
      .filter((part) => part.length > 0);
    if (parts.length) md += parts.join('\n\n');
  }

  return {
    title,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info MDN 抓取器实例
export const mdnScraper: Scraper = {
  id: 'mdn',
  hosts: HOSTS,
  scrape,
};
