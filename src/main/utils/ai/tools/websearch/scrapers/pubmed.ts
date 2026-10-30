// info PubMed 文献抓取器(E-utilities esummary JSON 接口)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, boldField, finalizeContent, fetchJson } from './utils';

// info PubMed 主域与 NCBI 跳转域
const HOSTS = ['pubmed.ncbi.nlm.nih.gov', 'ncbi.nlm.nih.gov'];

// info esummary 返回结构(仅取需要字段)
interface EsummaryResponse {
  // info result 节点
  result?: {
    // info 以 PMID 为键的文献条目
    [pmid: string]: {
      title?: unknown;
      authors?: unknown;
      fulljournalname?: unknown;
      pubdate?: unknown;
      volume?: unknown;
      issue?: unknown;
      pages?: unknown;
      elocationid?: unknown;
    };
  };
}

// info 从 URL 提取 PMID(两种域名形态)
function extractPmid(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host === 'pubmed.ncbi.nlm.nih.gov') {
      const match = parsed.pathname.match(/^\/(\d+)/);
      return match ? match[1] : null;
    }
    if (host === 'ncbi.nlm.nih.gov') {
      const match = parsed.pathname.match(/^\/pubmed\/(\d+)/);
      return match ? match[1] : null;
    }
    return null;
  } catch {
    return null;
  }
}

// info 抓取文献元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info PMID 提取失败即失败
  const pmid = extractPmid(url);
  if (!pmid) throw new Error(`无法从 URL 解析 PMID: ${url}`);

  // info 调用 E-utilities esummary
  const data = await fetchJson<EsummaryResponse>(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${pmid}&retmode=json`,
    opts,
  );
  const article = data.result?.[pmid];
  if (!article) throw new Error(`PubMed esummary 未返回文献: ${pmid}`);

  // info 组装 markdown 输出
  const title = asString(article.title) || `PubMed 文献 ${pmid}`;
  let md = `# ${title}\n\n`;
  md += `**PMID:** ${pmid}\n`;

  // info 作者列表
  const authors = Array.isArray(article.authors)
    ? article.authors
        .map((a) => asString((a as Record<string, unknown>).name))
        .filter(Boolean)
    : [];
  if (authors.length) md += `**作者:** ${authors.join(', ')}\n`;
  md += boldField('期刊', asString(article.fulljournalname));
  md += boldField('发表日期', asString(article.pubdate));

  // info 卷期页拼接
  const pageInfo = [asString(article.issue), asString(article.pages)].filter(Boolean).join(':');
  const volume = asString(article.volume);
  if (volume || pageInfo) md += `**卷期页:** ${volume}${pageInfo ? `(${pageInfo})` : ''}\n`;

  // info DOI
  const elocation = asString(article.elocationid);
  if (elocation) md += `**DOI:** ${elocation.replace(/^doi:\s*/i, '')}\n`;

  return {
    title,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info PubMed 抓取器实例
export const pubMedScraper: Scraper = {
  id: 'pubmed',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的 PMID 提取函数
export const extractPubMedPmid = extractPmid;
