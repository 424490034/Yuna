// info arXiv 论文摘要页抓取器(export API Atom 解析)

import { parseHTML } from 'linkedom';
import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { finalizeContent, fetchText } from './utils';

// info arXiv 域名(含 www)
const HOSTS = ['arxiv.org'];

// info Atom 条目中提取的元数据
interface ArxivEntryMeta {
  // info 论文标题
  title: string;
  // info 摘要
  summary: string;
  // info 作者列表
  authors: string[];
  // info 发布日期(YYYY-MM-DD)
  published: string;
  // info 分类标签
  categories: string[];
}

// info 从 URL 提取论文 ID(支持 /abs/、/pdf/ 与旧式 cs/0123456)
function extractPaperId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!HOSTS.includes(parsed.hostname.replace(/^www\./, ''))) return null;
    const match = parsed.pathname.match(/\/(abs|pdf)\/(.+?)(?:\.pdf)?$/);
    return match?.[2] ?? null;
  } catch {
    return null;
  }
}

// info 解析 Atom feed 首个 entry 为元数据(字段缺失降级空值)
function parseAtomEntry(xml: string): ArxivEntryMeta | null {
  const { document } = parseHTML(xml, 'text/xml');
  // info 首个 entry 节点
  const entry = document.querySelector('entry');
  if (!entry) return null;

  // info 逐字段安全提取
  const title = entry.querySelector('title')?.textContent?.trim() ?? '';
  const summary = entry.querySelector('summary')?.textContent?.trim() ?? '';
  const authors = Array.from(entry.querySelectorAll('author > name'))
    .map((n) => n.textContent?.trim() ?? '')
    .filter(Boolean);
  const published = entry.querySelector('published')?.textContent?.trim() ?? '';
  const categories = Array.from(entry.querySelectorAll('category'))
    .map((c) => c.getAttribute('term') ?? '')
    .filter(Boolean);

  return { title, summary, authors, published, categories };
}

// info 抓取 arXiv 论文摘要并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 论文 ID 提取失败即失败
  const paperId = extractPaperId(url);
  if (!paperId) throw new Error(`无法从 URL 解析 arXiv 论文 ID: ${url}`);

  // info 调用 export API 获取 Atom 元数据
  const apiUrl = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(paperId)}`;
  const xml = await fetchText(apiUrl, opts);
  const meta = parseAtomEntry(xml);
  if (!meta) throw new Error(`arXiv API 未返回论文条目: ${paperId}`);

  // info 组装 markdown 输出
  let md = `# ${meta.title || paperId}\n\n`;
  if (meta.authors.length) md += `**作者:** ${meta.authors.join(', ')}\n`;
  if (meta.published) md += `**发布:** ${meta.published.split('T')[0]}\n`;
  if (meta.categories.length) md += `**分类:** ${meta.categories.join(', ')}\n`;
  md += `**arXiv:** ${paperId}\n\n`;
  if (meta.summary) md += `## 摘要\n\n${meta.summary}\n`;

  return {
    title: meta.title || paperId,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info arXiv 抓取器实例
export const arxivScraper: Scraper = {
  id: 'arxiv',
  hosts: HOSTS,
  scrape,
};
