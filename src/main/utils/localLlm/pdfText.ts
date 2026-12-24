/**
 * PDF 文本处理（纯逻辑）：页码范围、文本项拼行、页内搜索与工具结果排版。
 */

// pdf.js 文本项中拼行用到的部分
export interface TextItemLike {
  str?: string;
  // [a,b,c,d,e,f]：e/f 为文字起点，d 约为字高
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

// 读取失败原因
export class PdfProblem extends Error {
  constructor(
    readonly code:
      | 'password'
      | 'damaged'
      | 'range'
      | 'timeout'
      | 'crash'
      | 'stopped'
      | 'busy'
      | 'unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'PdfProblem';
  }
}

// 无文本页占位
export const NO_TEXT_PAGE = '(no readable text on this page; it may be a scan)';
// 读取失败页占位
export const FAILED_PAGE = '(this page could not be read; the file may be damaged)';

// 单次工具结果大约输出多少字符，按页边界截断
export const RESULT_BUDGET = 20_000;
// PDF 最大页数（页数来自文件本身，可能被夸大）
export const MAX_PAGES = 100_000;
// pages 文本最长
const MAX_RANGE_CHARS = 2000;
// 单页最长文本
export const MAX_PAGE_CHARS = 2_000_000;
// 搜索词最长
export const MAX_QUERY_CHARS = 200;
// 命中片段左右上下文字符数
const SNIPPET_SIDE = 70;
// 每页最多列出的片段数
const SNIPPETS_PER_PAGE = 3;
// 搜索结果最多列出的页数
export const SEARCH_PAGES_SHOWN = 30;

// 千分位数字
const n = (v: number): string => v.toLocaleString('en-US');

// 把 "3"、"2-5"、"1,4-6"、"7-" 解析为升序去重的页号
export function parsePageRange(spec: unknown, pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 0 || pageCount > MAX_PAGES) {
    throw new PdfProblem(
      'damaged',
      `This PDF says it has ${n(pageCount)} pages; only PDFs of up to ${n(MAX_PAGES)} pages can be read.`,
    );
  }
  if (spec === undefined || spec === null || spec === '') {
    return Array.from({ length: pageCount }, (_, i) => i + 1);
  }
  const text = typeof spec === 'number' ? String(spec) : typeof spec === 'string' ? spec.trim() : '';
  if (!text) throw new PdfProblem('range', 'pages must be text such as "3", "2-5" or "1,4-6".');
  if (text.length > MAX_RANGE_CHARS) {
    throw new PdfProblem('range', `pages can be at most ${n(MAX_RANGE_CHARS)} characters long.`);
  }
  const ranges: [number, number][] = [];
  for (const part of text.split(',')) {
    const m = /^\s*(\d+)\s*(?:(-)\s*(\d*))?\s*$/.exec(part);
    if (!m) {
      throw new PdfProblem('range', `"${part.trim()}" is not a page or page range. Use "3", "2-5" or "1,4-6".`);
    }
    const from = Number(m[1]);
    const to = m[2] ? (m[3] ? Number(m[3]) : pageCount) : from;
    if (from < 1) throw new PdfProblem('range', 'Pages are numbered from 1.');
    if (to < from) throw new PdfProblem('range', `"${part.trim()}" runs backwards; write the lower page first.`);
    if (from > pageCount) {
      throw new PdfProblem(
        'range',
        `This PDF has ${pageCount} page${pageCount === 1 ? '' : 's'}; page ${from} does not exist.`,
      );
    }
    if (to > pageCount) {
      throw new PdfProblem(
        'range',
        `This PDF has ${pageCount} page${pageCount === 1 ? '' : 's'}; "${part.trim()}" goes past the end.`,
      );
    }
    ranges.push([from, to]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  let last = 0;
  for (const [from, to] of ranges) {
    for (let p = Math.max(from, last + 1); p <= to; p += 1) out.push(p);
    last = Math.max(last, to);
  }
  return out;
}

// 页号列表转短范围文本：[1,2,3,7] -> "1-3,7"
export function formatPageList(pages: number[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < pages.length) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j += 1;
    out.push(j > i ? `${pages[i]}-${pages[j]}` : String(pages[i]));
    i = j + 1;
  }
  return out.join(',');
}

// 清理不可见字符（保留连字零宽符）
const clean = (s: string): string =>
  s
    .split('\u0000')
    .join('')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[\u200b\u2060\ufeff\u00ad]/g, '');

// 把 pdf.js 文本项拼成行：基线变化换行，明显空隙补空格
export function itemsToText(items: TextItemLike[]): string {
  let out = '';
  let prev: { y: number; end: number; size: number } | null = null;
  const endsWithBreak = (): boolean => out === '' || out.endsWith('\n');
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const str = clean(it.str);
    const t = it.transform;
    const x = t && Number.isFinite(t[4]) ? t[4] : null;
    const y = t && Number.isFinite(t[5]) ? t[5] : null;
    const size = Math.abs(it.height || (t && t[3]) || 0) || 10;
    if (str.length && prev && x !== null && y !== null) {
      const dy = Math.abs(y - prev.y);
      if (dy > Math.max(prev.size, size) * 0.5) {
        out = out.replace(/ +$/, '');
        if (!endsWithBreak()) out += dy > Math.max(prev.size, size) * 1.9 ? '\n\n' : '\n';
        else if (dy > Math.max(prev.size, size) * 1.9 && !out.endsWith('\n\n')) out += '\n';
      } else if (
        !endsWithBreak() &&
        !/\s$/.test(out) &&
        !/^\s/.test(str) &&
        x - prev.end > Math.max(prev.size, size) * 0.15
      ) {
        out += ' ';
      }
    }
    out += str;
    if (str.length && x !== null && y !== null) prev = { y, end: x + (it.width || 0), size };
    if (it.hasEOL) {
      out = out.replace(/ +$/, '');
      if (!endsWithBreak()) out += '\n';
    }
  }
  return out
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// 一页的命中
export interface PageMatches {
  page: number;
  count: number;
  snippets: string[];
}

// 压平空白
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();

// 一页中的大小写不敏感纯文本命中（空白都按一个空格）
export function matchesOnPage(page: number, text: string, query: string): PageMatches | null {
  const q = flat(query).toLowerCase();
  if (!q) return null;
  const body = flat(text);
  const lower = body.toLowerCase();
  const snippets: string[] = [];
  let count = 0;
  let lastEnd = -1;
  for (let at = lower.indexOf(q); at !== -1; at = lower.indexOf(q, at + q.length)) {
    count += 1;
    if (snippets.length >= SNIPPETS_PER_PAGE || at < lastEnd) continue;
    const from = Math.max(0, at - SNIPPET_SIDE);
    const to = Math.min(body.length, at + q.length + SNIPPET_SIDE);
    lastEnd = to;
    snippets.push(`${from > 0 ? '…' : ''}${body.slice(from, to)}${to < body.length ? '…' : ''}`);
  }
  return count ? { page, count, snippets } : null;
}

// 文档信息
export interface PdfInfo {
  name: string;
  pageCount: number;
  title?: string;
}

// 一页文本
export interface PageText {
  page: number;
  text: string;
  failed?: boolean;
}

// 结果头部
const header = (info: PdfInfo): string =>
  `${info.name}: ${info.pageCount} page${info.pageCount === 1 ? '' : 's'}${info.title ? `, title "${info.title}"` : ''}`;

// 页体
const pageBody = (p: PageText): string => (p.failed ? FAILED_PAGE : p.text.trim() ? p.text : NO_TEXT_PAGE);

// 排版结果
export interface RenderedPages {
  text: string;
  // 续读参数（页号 / 页内偏移）；全部显示完为 null
  next: { pages: string; offset?: number } | null;
  // 所有读取的页都无文本
  noText: boolean;
}

// 在行 / 词边界收尾一段文本
function sliceAtBreak(body: string, start: number, end: number): number {
  const window = body.slice(Math.max(start, end - 300), end);
  const nl = window.lastIndexOf('\n');
  if (nl > 0) return end - window.length + nl + 1;
  const sp = window.lastIndexOf(' ');
  return sp > 0 ? end - window.length + sp + 1 : end;
}

// 排版读取的页：头部 + "--- Page N ---"，按预算截断并给出续读参数
export function renderPages(
  info: PdfInfo,
  asked: number[],
  pages: PageText[],
  opts: { offset?: number; budget?: number } = {},
): RenderedPages {
  const budget = opts.budget ?? RESULT_BUDGET;
  const head = header(info);
  if (pages.length === 0) return { text: `${head}\nNo pages were read.`, next: null, noText: false };
  if (pages.every((p) => !p.failed && !p.text.trim())) {
    const range =
      pages.length === 1
        ? `page ${pages[0].page}`
        : `${pages.length} pages (${formatPageList(pages.map((p) => p.page))})`;
    const rest = asked.filter((a) => a > pages[pages.length - 1].page);
    return {
      text: `${head}\nNo readable text on ${range}: it looks like scanned images. This tool reads text only, with no OCR.`,
      next: rest.length ? { pages: formatPageList(rest) } : null,
      noText: !rest.length,
    };
  }
  const parts: string[] = [head];
  let used = head.length;
  let shown = 0;
  let next: RenderedPages['next'] = null;
  for (let i = 0; i < pages.length; i += 1) {
    const p = pages[i];
    const body = pageBody(p);
    const start = i === 0 ? Math.min(opts.offset ?? 0, body.length) : 0;
    const piece = body.slice(start);
    const label = `\n\n--- Page ${p.page} ---\n`;
    if (shown > 0 && used + label.length + piece.length > budget) {
      next = { pages: formatPageList(asked.filter((a) => a >= p.page)) };
      break;
    }
    if (shown === 0 && label.length + piece.length > budget) {
      const end = start + Math.max(1000, budget - used - label.length - 200);
      const cut = end < body.length ? sliceAtBreak(body, start, end) : body.length;
      parts.push(`${label}${body.slice(start, cut)}`);
      if (cut < body.length) {
        const left = formatPageList(asked.filter((a) => a >= p.page));
        parts.push(
          `\n\n(Page ${p.page} continues: characters ${n(start)}-${n(cut)} of ${n(body.length)} shown. Call again with pages "${left}" and offset ${cut}.)`,
        );
        return { text: parts.join(''), next: { pages: left, offset: cut }, noText: false };
      }
      used += label.length + body.length - start;
      shown += 1;
      continue;
    }
    parts.push(`${label}${piece}`);
    used += label.length + piece.length;
    shown += 1;
  }
  if (!next) {
    const rest = asked.filter((a) => a > pages[pages.length - 1].page);
    if (rest.length) next = { pages: formatPageList(rest) };
  }
  if (next) parts.push(`\n\n(More pages follow. Call again with pages "${next.pages}".)`);
  return { text: parts.join(''), next, noText: false };
}

// 排版搜索结果
export function renderSearch(
  info: PdfInfo,
  query: string,
  scope: string,
  hits: PageMatches[],
  pagesSearched: number,
): string {
  const head = header(info);
  const where = scope ? `pages ${scope}` : 'all pages';
  if (hits.length === 0) {
    return `${head}\nNo matches for "${query}" in ${where} (${n(pagesSearched)} page${pagesSearched === 1 ? '' : 's'} searched).`;
  }
  const total = hits.reduce((s, h) => s + h.count, 0);
  const lines: string[] = [];
  let used = head.length;
  for (const h of hits.slice(0, SEARCH_PAGES_SHOWN)) {
    const line = `Page ${h.page} (${h.count} match${h.count === 1 ? '' : 'es'}):\n` + h.snippets.map((s) => `  ${s}`).join('\n');
    if (lines.length && used + line.length + 2 > RESULT_BUDGET) break;
    lines.push(line);
    used += line.length + 2;
  }
  const left = hits.length - lines.length;
  const more = left
    ? `\n\n(${left} more page${left === 1 ? ' has' : 's have'} matches, from page ${hits[lines.length].page} on. Search again with pages "${hits[lines.length].page}-${hits[hits.length - 1].page}", or for something more specific.)`
    : '';
  return `${head}\n${n(total)} match${total === 1 ? '' : 'es'} for "${query}" on ${hits.length} page${hits.length === 1 ? '' : 's'} (${where}).\n\n${lines.join('\n\n')}${more}\nRead a page with pages "N".`;
}

// 附件文本的字符上限
export const MAX_ATTACH_CHARS = 400_000;

// 附件文本结果
export interface AttachmentText {
  text: string;
  pagesIncluded: number;
  cut: boolean;
  noText: boolean;
}

// 把读取的页排版为附件文本（按页边界截断到上限）
export function attachmentText(
  info: PdfInfo,
  pages: PageText[],
  cap: number = MAX_ATTACH_CHARS,
): AttachmentText {
  if (pages.length === 0 || pages.every((p) => !p.failed && !p.text.trim())) {
    return { text: '', pagesIncluded: 0, cut: false, noText: true };
  }
  const parts: string[] = [];
  let used = 0;
  let included = 0;
  let cutInside = false;
  for (const p of pages) {
    const section = `--- Page ${p.page} ---\n${pageBody(p)}`;
    const sep = parts.length ? 2 : 0;
    if (included > 0 && used + sep + section.length > cap) break;
    if (included === 0 && section.length > cap) {
      parts.push(section.slice(0, cap));
      cutInside = true;
      included += 1;
      break;
    }
    parts.push(section);
    used += sep + section.length;
    included += 1;
  }
  const last = pages[included - 1].page;
  const cut = cutInside || included < pages.length || last < info.pageCount;
  let text = parts.join('\n\n');
  if (cut) {
    text += `\n\n[The text stops${cutInside ? ' inside' : ' after'} page ${last} of ${info.pageCount}: a chat attachment holds at most ${n(cap)} characters of PDF text, so the rest of this PDF is not included.]`;
  }
  return { text: `${header(info)}\n\n${text}`, pagesIncluded: included, cut, noText: false };
}
