// info Semantic Scholar 论文抓取器(graph API v1 公开接口)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asNumber, asString, finalizeContent, fetchJson } from './utils';

// info Semantic Scholar 主域与 API 域
const HOSTS = ['semanticscholar.org', 'api.semanticscholar.org'];

// info 论文结构(仅取需要字段)
interface S2Paper {
  // info 标题
  title?: unknown;
  // info 摘要
  abstract?: unknown;
  // info 作者列表
  authors?: unknown;
  // info 年份
  year?: unknown;
  // info 引用数
  citationCount?: unknown;
  // info 学科领域
  fieldsOfStudy?: unknown;
  // info 一句话总结
  tldr?: { text?: unknown };
  // info 外部 ID
  externalIds?: { DOI?: unknown; ArXiv?: unknown };
}

// info 需要返回的字段列表
const FIELDS = [
  'title',
  'abstract',
  'authors',
  'year',
  'citationCount',
  'fieldsOfStudy',
  'externalIds',
  'tldr',
].join(',');

// info 从 URL 提取论文 ID(40 位 16 进制或 URL: 前缀形态)
function extractPaperId(url: string): string | null {
  // info 逐个尝试匹配模式
  const patterns = [
    /semanticscholar\.org\/paper\/[^/]+\/([a-f0-9]{40})/i,
    /semanticscholar\.org\/paper\/([a-f0-9]{40})/i,
    /api\.semanticscholar\.org\/graph\/v1\/paper\/(.+?)(?:\?|$)/i,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

// info 抓取论文元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 论文 ID 提取失败即失败
  const paperId = extractPaperId(url);
  if (!paperId) throw new Error(`无法从 URL 解析 Semantic Scholar 论文 ID: ${url}`);

  // info 调用 graph API
  const paper = await fetchJson<S2Paper>(
    `https://api.semanticscholar.org/graph/v1/paper/${paperId}?fields=${FIELDS}`,
    opts,
  );

  // info 组装 markdown 输出
  const title = asString(paper.title) || '未知论文';
  let md = `# ${title}\n\n`;

  // info 作者列表
  const authors = Array.isArray(paper.authors)
    ? paper.authors.map((a) => asString((a as Record<string, unknown>).name)).filter(Boolean)
    : [];
  if (authors.length) md += `**作者:** ${authors.join(', ')}\n`;
  if (paper.year) md += `**年份:** ${asNumber(paper.year)}\n`;
  md += `**引用数:** ${asNumber(paper.citationCount)}\n`;

  // info 学科领域
  const fields = Array.isArray(paper.fieldsOfStudy)
    ? paper.fieldsOfStudy.filter((f): f is string => typeof f === 'string')
    : [];
  if (fields.length) md += `**领域:** ${fields.join(', ')}\n`;

  // info 外部 ID
  const doi = asString(paper.externalIds?.DOI);
  const arxivId = asString(paper.externalIds?.ArXiv);
  if (doi) md += `**DOI:** ${doi}\n`;
  if (arxivId) md += `**arXiv:** ${arxivId}\n`;

  // info 一句话总结与摘要
  const tldr = asString(paper.tldr?.text);
  if (tldr) md += `\n**TL;DR:** ${tldr}\n`;
  if (asString(paper.abstract)) md += `\n## 摘要\n\n${asString(paper.abstract)}\n`;

  return {
    title,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info Semantic Scholar 抓取器实例
export const semanticScholarScraper: Scraper = {
  id: 'semantic-scholar',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的论文 ID 提取函数
export const extractSemanticScholarPaperId = extractPaperId;
