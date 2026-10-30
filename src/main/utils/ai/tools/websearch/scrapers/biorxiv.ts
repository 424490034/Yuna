// info bioRxiv/medRxiv 预印本抓取器(details API JSON 接口)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, boldField, finalizeContent, fetchJson } from './utils';

// info bioRxiv/medRxiv 域名(含 www)
const HOSTS = ['biorxiv.org', 'medrxiv.org'];

// info details API 返回结构(仅取需要字段)
interface BiorxivResponse {
  // info 版本集合(最后一个为最新版)
  collection?: Array<{
    title?: unknown;
    authors?: unknown;
    abstract?: unknown;
    biorxiv_doi?: unknown;
    medrxiv_doi?: unknown;
    date?: unknown;
    category?: unknown;
    server?: unknown;
  }>;
}

// info 从 URL 提取 DOI 与所属服务器
function extractPreprintTarget(
  url: string,
): { doi: string; server: 'biorxiv' | 'medrxiv' } | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    // info 判定服务器
    const server = host === 'biorxiv.org' ? 'biorxiv' : host === 'medrxiv.org' ? 'medrxiv' : null;
    if (!server) return null;
    // info 提取 DOI(/content/10.xxxx/xxxx)
    const match = parsed.pathname.match(/\/content\/(10\.\d{4,}\/[^\s?#]+)/);
    if (!match) return null;
    // info 清理版本与全文后缀
    const doi = match[1].replace(/v\d+$/, '').replace(/\.full(\.pdf)?$/, '');
    return { doi, server };
  } catch {
    return null;
  }
}

// info 抓取预印本元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 定位失败即失败
  const target = extractPreprintTarget(url);
  if (!target) throw new Error(`无法从 URL 解析预印本 DOI: ${url}`);

  // info 调用 details API
  const data = await fetchJson<BiorxivResponse>(
    `https://api.${target.server}.org/details/${target.server}/${target.doi}/na/json`,
    opts,
  );
  const collection = Array.isArray(data.collection) ? data.collection : [];
  // info 取最新版本(数组末位)
  const paper = collection[collection.length - 1];
  if (!paper) throw new Error(`预印本接口未返回记录: ${target.doi}`);

  // info 组装 markdown 输出
  const title = asString(paper.title) || '未命名预印本';
  let md = `# ${title}\n\n`;
  md += `**DOI:** ${asString(paper.biorxiv_doi) || asString(paper.medrxiv_doi) || target.doi}\n`;
  md += boldField('作者', asString(paper.authors));
  md += boldField('发布日期', asString(paper.date));
  md += boldField('分类', asString(paper.category));
  md += boldField('服务器', asString(paper.server) || target.server);
  if (asString(paper.abstract)) md += `\n## 摘要\n\n${asString(paper.abstract)}\n`;

  return {
    title,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info bioRxiv/medRxiv 抓取器实例
export const biorxivScraper: Scraper = {
  id: 'biorxiv',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的定位解析函数
export const parseBiorxivTarget = extractPreprintTarget;
