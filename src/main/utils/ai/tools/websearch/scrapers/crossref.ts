// info Crossref DOI 元数据抓取器(api.crossref.org/works 公开接口)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asNumber, asString, boldField, finalizeContent, fetchJson } from './utils';

// info DOI 跳转域名
const HOSTS = ['doi.org', 'dx.doi.org'];

// info Crossref works 返回结构(仅取需要字段)
interface CrossrefMessage {
  title?: unknown;
  author?: unknown;
  'container-title'?: unknown;
  publisher?: unknown;
  published?: { 'date-parts'?: unknown };
  issued?: { 'date-parts'?: unknown };
  DOI?: unknown;
  abstract?: unknown;
  'is-referenced-by-count'?: unknown;
}

// info 从 URL 提取 DOI(路径去掉前导斜杠)
function extractDoi(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    const raw = parsed.pathname.replace(/^\/+/, '');
    return raw ? decodeURIComponent(raw) : null;
  } catch {
    return null;
  }
}

// info 作者数组格式化为逗号分隔字符串
function formatAuthors(authors: unknown): string {
  if (!Array.isArray(authors)) return '';
  return authors
    .map((author) => {
      const record = author as Record<string, unknown>;
      // info 机构名或 given+family 组合
      if (asString(record.name)) return asString(record.name);
      return [asString(record.given), asString(record.family)].filter(Boolean).join(' ');
    })
    .filter(Boolean)
    .join(', ');
}

// info 日期部分格式化为 YYYY-MM-DD
function formatDate(date: unknown): string {
  const parts = (date as { 'date-parts'?: unknown } | undefined)?.['date-parts'];
  if (!Array.isArray(parts) || !Array.isArray(parts[0])) return '';
  const values = parts[0] as unknown[];
  const year = asNumber(values[0]);
  if (!year) return '';
  const month = asNumber(values[1]);
  const day = asNumber(values[2]);
  // info 逐级拼接(缺月/日时省略)
  const segments = [String(year)];
  if (month) segments.push(String(month).padStart(2, '0'));
  if (month && day) segments.push(String(day).padStart(2, '0'));
  return segments.join('-');
}

// info 抓取 DOI 元数据并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info DOI 提取失败即失败
  const doi = extractDoi(url);
  if (!doi) throw new Error(`无法从 URL 解析 DOI: ${url}`);

  // info 调用 Crossref works 接口
  const data = await fetchJson<{ message?: CrossrefMessage }>(
    `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
    { ...opts, headers: { Accept: 'application/json' } },
  );
  const message = data.message;
  if (!message) throw new Error(`Crossref 未返回元数据: ${doi}`);

  // info 组装 markdown 输出
  const titles = Array.isArray(message.title)
    ? message.title.filter((t): t is string => typeof t === 'string')
    : [];
  const title = titles[0] || doi;
  let md = `# ${title}\n\n`;
  md += `**DOI:** ${asString(message.DOI) || doi}\n`;
  md += boldField('作者', formatAuthors(message.author));
  const containers = Array.isArray(message['container-title'])
    ? message['container-title'].filter((t): t is string => typeof t === 'string')
    : [];
  md += boldField('期刊', containers[0] ?? '');
  md += boldField('出版商', asString(message.publisher));
  md += boldField('发表日期', formatDate(message.published) || formatDate(message.issued));
  md += `**被引次数:** ${asNumber(message['is-referenced-by-count'])}\n`;

  // info 摘要(JATS XML 片段,清洗标签)
  if (asString(message.abstract)) {
    const abstract = asString(message.abstract)
      .replace(/<\/?jats:[^>]+>/g, '')
      .trim();
    if (abstract) md += `\n## 摘要\n\n${abstract}\n`;
  }

  return {
    title,
    url,
    content: finalizeContent(md),
    fetchedAt: new Date().toISOString(),
  };
}

// info Crossref 抓取器实例
export const crossrefScraper: Scraper = {
  id: 'crossref',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的 DOI 提取函数
export const extractCrossrefDoi = extractDoi;
