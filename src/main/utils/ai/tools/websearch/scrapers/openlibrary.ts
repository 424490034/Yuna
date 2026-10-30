// info Open Library 图书抓取器(works/edition/isbn 公开 JSON API)

import type { ScrapeOptions, ScrapeResult, Scraper } from './types';
import { asString, boldField, finalizeContent, fetchJson } from './utils';

// info Open Library 域名(含 www)
const HOSTS = ['openlibrary.org'];

// info 作品结构(仅取需要字段)
interface OlWork {
  title?: unknown;
  description?: unknown;
  subjects?: unknown;
  first_publish_date?: unknown;
}

// info 版本结构(仅取需要字段)
interface OlEdition {
  title?: unknown;
  publishers?: unknown;
  publish_date?: unknown;
  number_of_pages?: unknown;
  isbn_10?: unknown;
  isbn_13?: unknown;
  description?: unknown;
}

// info ISBN books API 返回结构(键为 ISBN:xxx)
interface OlBooksApi {
  [key: string]: {
    title?: unknown;
    authors?: Array<{ name?: unknown }>;
    publishers?: Array<{ name?: unknown }>;
    publish_date?: unknown;
    notes?: unknown;
  };
}

// info 归一化描述字段(字符串或 { value } 形态)
function extractDescription(description: unknown): string {
  if (typeof description === 'string') return description;
  if (typeof description === 'object' && description !== null) {
    const record = description as Record<string, unknown>;
    if (typeof record.value === 'string') return record.value;
  }
  return '';
}

// info 字符串数组安全过滤
function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

// info URL 定位结果
interface OlTarget {
  // info 类型: work/edition/isbn
  kind: 'work' | 'edition' | 'isbn';
  // info 标识(work ID/edition ID/ISBN 号)
  key: string;
}

// info 从 URL 提取资源定位
function extractOpenLibraryTarget(url: string): OlTarget | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (!HOSTS.includes(host)) return null;
    const workMatch = parsed.pathname.match(/^\/works\/(OL\d+W)/i);
    if (workMatch) return { kind: 'work', key: workMatch[1] };
    const editionMatch = parsed.pathname.match(/^\/books\/(OL\d+M)/i);
    if (editionMatch) return { kind: 'edition', key: editionMatch[1] };
    // info 13 位在前,避免 10 位分支提前截断匹配
    const isbnMatch = parsed.pathname.match(/^\/isbn\/(\d{13}|\d{10})/i);
    if (isbnMatch) return { kind: 'isbn', key: isbnMatch[1] };
    return null;
  } catch {
    return null;
  }
}

// info 抓取作品详情并渲染 markdown
async function renderWork(workId: string, opts?: ScrapeOptions): Promise<{ title: string; md: string }> {
  const work = await fetchJson<OlWork>(
    `https://openlibrary.org/works/${workId}.json`,
    opts,
  );
  const title = asString(work.title) || workId;
  let md = `# ${title}\n\n`;
  md += boldField('首次出版', asString(work.first_publish_date));
  const description = extractDescription(work.description);
  if (description) md += `\n## 简介\n\n${description}\n\n`;
  const subjects = stringList(work.subjects);
  if (subjects.length) md += `**主题:** ${subjects.slice(0, 20).join(', ')}\n`;
  return { title, md };
}

// info 抓取版本详情并渲染 markdown
async function renderEdition(editionId: string, opts?: ScrapeOptions): Promise<{ title: string; md: string }> {
  const edition = await fetchJson<OlEdition>(
    `https://openlibrary.org/books/${editionId}.json`,
    opts,
  );
  const title = asString(edition.title) || editionId;
  let md = `# ${title}\n\n`;
  md += boldField('出版社', stringList(edition.publishers).join(', '));
  md += boldField('出版日期', asString(edition.publish_date));
  const pages = typeof edition.number_of_pages === 'number' ? edition.number_of_pages : 0;
  if (pages) md += `**页数:** ${pages}\n`;
  const isbns = [...stringList(edition.isbn_13), ...stringList(edition.isbn_10)];
  if (isbns.length) md += `**ISBN:** ${isbns[0]}\n`;
  const description = extractDescription(edition.description);
  if (description) md += `\n## 简介\n\n${description}\n\n`;
  return { title, md };
}

// info 通过 ISBN 查询书籍并渲染 markdown
async function renderIsbn(isbn: string, opts?: ScrapeOptions): Promise<{ title: string; md: string }> {
  const data = await fetchJson<OlBooksApi>(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`,
    opts,
  );
  const book = data[`ISBN:${isbn}`];
  if (!book) throw new Error(`Open Library 未收录该 ISBN: ${isbn}`);
  const title = asString(book.title) || `ISBN ${isbn}`;
  let md = `# ${title}\n\n`;
  const authors = Array.isArray(book.authors)
    ? book.authors.map((a) => asString(a.name)).filter(Boolean)
    : [];
  md += boldField('作者', authors.join(', '));
  const publishers = Array.isArray(book.publishers)
    ? book.publishers.map((p) => asString(p.name)).filter(Boolean)
    : [];
  md += boldField('出版社', publishers.join(', '));
  md += boldField('出版日期', asString(book.publish_date));
  const description = asString(book.notes);
  if (description) md += `\n## 简介\n\n${description}\n\n`;
  return { title, md };
}

// info 抓取 Open Library 资源并转为 markdown
async function scrape(url: string, opts?: ScrapeOptions): Promise<ScrapeResult> {
  // info 定位失败即失败
  const target = extractOpenLibraryTarget(url);
  if (!target) throw new Error(`无法从 URL 解析 Open Library 资源: ${url}`);

  // info 分类型渲染
  const rendered =
    target.kind === 'work'
      ? await renderWork(target.key, opts)
      : target.kind === 'edition'
        ? await renderEdition(target.key, opts)
        : await renderIsbn(target.key, opts);

  return {
    title: rendered.title,
    url,
    content: finalizeContent(rendered.md),
    fetchedAt: new Date().toISOString(),
  };
}

// info Open Library 抓取器实例
export const openLibraryScraper: Scraper = {
  id: 'openlibrary',
  hosts: HOSTS,
  scrape,
};

// info 供测试使用的定位解析函数
export const parseOpenLibraryTarget = extractOpenLibraryTarget;
