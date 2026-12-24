/**
 * PDF 文本抽取：用 pdf.js（legacy 构建，假 worker）读取字节并跑任务；只取文本，不渲染、不执行脚本。
 */
import { existsSync } from 'node:fs';
import {
  itemsToText,
  matchesOnPage,
  parsePageRange,
  PdfProblem,
  SEARCH_PAGES_SHOWN,
  MAX_PAGE_CHARS,
  type PageMatches,
  type PageText,
  type TextItemLike,
} from './pdfText';

// 可读取的 PDF 最大字节数
export const MAX_PDF_BYTES = 200 * 1024 * 1024;

// 一次文档任务最多读取的页数
export const MAX_DOCUMENT_PAGES = 500;

// 读取任务
export type PdfJob =
  // 读取若干页文本
  | { type: 'pages'; pages: string | null; maxChars: number }
  // 在若干页里搜索
  | { type: 'search'; pages: string | null; query: string }
  // 整篇文档（给模型 / RAG 用）
  | { type: 'document'; pages: string | null; maxPages: number };

// 任务结果
export interface PdfJobResult {
  pageCount: number;
  title: string;
  pages?: PageText[];
  hits?: PageMatches[];
  searched?: number;
}

// pdf.js 模块类型
type PdfjsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs');

// 懒加载的 pdf.js
let loaded: Promise<PdfjsModule> | null = null;

// 加载 pdf.js 与假 worker（浏览器类缺失时用空壳顶上，文本读取不渲染所以无影响）
export function loadPdfjs(): Promise<PdfjsModule> {
  loaded ??= (async () => {
    const g = globalThis as Record<string, unknown>;
    g.DOMMatrix ??= class StubMatrix {};
    g.Path2D ??= class StubPath {};
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    g.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    return pdfjs;
  })().catch((error) => {
    loaded = null;
    throw error;
  });
  return loaded;
}

// pdf.js 的错误名映射为读取失败原因
function problemOf(err: unknown): PdfProblem {
  const name = (err as { name?: string })?.name ?? '';
  if (name === 'PasswordException') {
    return new PdfProblem('password', 'This PDF is password-protected, so it cannot be read.');
  }
  if (
    name === 'InvalidPDFException' ||
    name === 'FormatError' ||
    name === 'MissingPDFException' ||
    name === 'UnknownErrorException'
  ) {
    return new PdfProblem('damaged', 'This PDF is damaged or is not a readable PDF file.');
  }
  return new PdfProblem('damaged', `This PDF could not be read: ${(err as Error)?.message ?? String(err)}`);
}

// 清理标题里的控制字符（码位小于 32 的换成空格）
const cleanTitle = (t: unknown): string =>
  typeof t === 'string'
    ? Array.from(t, (ch) => (ch.charCodeAt(0) < 32 ? ' ' : ch))
        .join('')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200)
    : '';

// PDF 以 "%PDF-" 开头（允许前 1024 字节里有少量杂点）
export function hasPdfMagic(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i + 5 <= head.length; i += 1) {
    if (
      head[i] === 0x25 &&
      head[i + 1] === 0x50 &&
      head[i + 2] === 0x44 &&
      head[i + 3] === 0x46 &&
      head[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

// 在字节上跑一个读取任务；stop 在页间检查，返回已读部分
export async function runPdfJob(
  data: Uint8Array,
  job: PdfJob,
  opts: { cmapDir?: string; stop?: () => boolean } = {},
): Promise<PdfJobResult> {
  const pdfjs = await loadPdfjs();
  // pdf.js 把目录当 URL，结尾必须带 "/"
  const cmaps =
    opts.cmapDir && existsSync(opts.cmapDir)
      ? { cMapUrl: `${opts.cmapDir.replace(/[\\/]+$/, '')}/`, cMapPacked: true }
      : {};
  const task = pdfjs.getDocument({
    data,
    ...cmaps,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    useWorkerFetch: false,
    isOffscreenCanvasSupported: false,
    verbosity: 0,
  });
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (error) {
    await task.destroy().catch(() => undefined);
    throw problemOf(error);
  }
  try {
    const pageCount = doc.numPages;
    let title = '';
    try {
      title = cleanTitle(((await doc.getMetadata()).info as { Title?: unknown } | undefined)?.Title);
    } catch {
      // 坏的信息字典只损失标题
    }
    const wanted = parsePageRange(job.pages, pageCount);
    const readPage = async (pn: number): Promise<PageText> => {
      try {
        const page = await doc.getPage(pn);
        const content = await page.getTextContent();
        page.cleanup();
        const text = itemsToText(content.items as TextItemLike[]);
        if (text.length <= MAX_PAGE_CHARS) return { page: pn, text };
        return {
          page: pn,
          text: `${text.slice(0, MAX_PAGE_CHARS)}\n[This page has more text than can be read (${MAX_PAGE_CHARS.toLocaleString('en-US')} characters); the rest is left out.]`,
        };
      } catch {
        return { page: pn, text: '', failed: true };
      }
    };
    if (job.type === 'document') {
      if (wanted.length > job.maxPages) {
        throw new PdfProblem(
          'range',
          `it has ${wanted.length.toLocaleString('en-US')} pages${job.pages ? ' in the range asked for' : ''}; at most ${job.maxPages.toLocaleString('en-US')} are read from one document. Name the pages to read with "pages", such as "1-50".`,
        );
      }
      const pages: PageText[] = [];
      for (const pn of wanted) {
        if (opts.stop?.()) break;
        pages.push(await readPage(pn));
      }
      return { pageCount, title, pages };
    }
    if (job.type === 'pages') {
      const pages: PageText[] = [];
      let chars = 0;
      for (const pn of wanted) {
        if (opts.stop?.()) break;
        const p = await readPage(pn);
        pages.push(p);
        chars += p.text.length;
        if (chars > job.maxChars) break;
      }
      return { pageCount, title, pages };
    }
    const hits: PageMatches[] = [];
    for (const pn of wanted) {
      if (opts.stop?.()) break;
      const p = await readPage(pn);
      const m = matchesOnPage(pn, p.text, job.query);
      if (m) hits.push(hits.length < SEARCH_PAGES_SHOWN ? m : { ...m, snippets: [] });
    }
    return { pageCount, title, hits, searched: wanted.length };
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
