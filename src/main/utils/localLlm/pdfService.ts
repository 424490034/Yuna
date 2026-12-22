/**
 * PDF 读取入口：带大小 / 类型校验、超时与停止检查的读文件工具与 RAG 页读取。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { MAX_PDF_ATTACH_BYTES, type PdfAttachmentResult } from '../../../shared/localLlm/pdf';
import {
  hasPdfMagic,
  MAX_DOCUMENT_PAGES,
  MAX_PDF_BYTES,
  runPdfJob,
  type PdfJob,
  type PdfJobResult,
} from './pdfExtract';
import {
  attachmentText,
  MAX_PAGE_CHARS,
  MAX_QUERY_CHARS,
  parsePageRange,
  PdfProblem,
  renderPages,
  renderSearch,
  RESULT_BUDGET,
} from './pdfText';

// 单次读取超时
const READ_TIMEOUT_MS = 60_000;

// 工具结果
export interface PdfToolOut {
  text: string;
  isError: boolean;
}

// 失败返回
const fail = (text: string): PdfToolOut => ({ text, isError: true });

// MB 文本
const mb = (bytes: number): string => `${Math.round(bytes / 1024 / 1024)} MB`;

// 把错误说成用户能懂的话
function describe(err: unknown, target: string): string {
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return `"${target}" does not exist.`;
  if (code === 'EPERM' || code === 'EACCES') return `Access to "${target}" is denied.`;
  if (code === 'EBUSY') return `"${target}" is in use by another program.`;
  return `Couldn't read "${target}": ${(err as Error).message}`;
}

// 问题文本
const problemText = (e: unknown): string =>
  e instanceof PdfProblem ? e.message : `This PDF could not be read: ${(e as Error)?.message ?? String(e)}`;

const NETWORK_OR_DEVICE = /^[\\/]{2}/;

// 解析为真实本地文件（拒绝网络 / 设备路径）
async function localFile(full: string): Promise<string> {
  if (/^[a-z]:/i.test(full) && full.indexOf(':', 2) >= 0) {
    throw new Error(`"${full}" names a data stream; give the file's own path.`);
  }
  const real = await fs.realpath(full);
  if (NETWORK_OR_DEVICE.test(real)) {
    throw new Error(`"${full}" leads to a network or device path (${real}); only files on this computer can be read.`);
  }
  return real;
}

// 带超时跑任务
async function runWithTimeout(
  data: Uint8Array,
  job: PdfJob,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<PdfJobResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      stopped = true;
      reject(
        new PdfProblem(
          'timeout',
          `Reading this PDF took longer than ${Math.round(timeoutMs / 1000)} seconds, so it was stopped. Try a few pages with pages.`,
        ),
      );
    }, timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([runPdfJob(data, job, { stop: () => stopped }), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// 读取磁盘上的 PDF（模型工具）：pages / query / offset 三选一用法
export async function readPdfTool(
  full: string,
  args: { pages?: unknown; query?: unknown; offset?: unknown },
): Promise<PdfToolOut> {
  let real: string;
  let size: number;
  try {
    real = await localFile(full);
    const st = await fs.stat(real);
    if (st.isDirectory()) return fail(`"${full}" is a folder, not a PDF; use a file path.`);
    if (!st.isFile()) return fail(`"${full}" is not a regular file.`);
    size = st.size;
  } catch (error) {
    return fail(error instanceof Error && !(error as NodeJS.ErrnoException).code ? error.message : describe(error, full));
  }
  if (size > MAX_PDF_BYTES) {
    return fail(`"${full}" is ${mb(size)}; read_pdf reads PDFs of up to ${mb(MAX_PDF_BYTES)}.`);
  }
  let offset: number | undefined;
  let query = '';
  try {
    if (args.offset !== undefined && args.offset !== null && args.offset !== '') {
      const n = Number(args.offset);
      if (!Number.isInteger(n) || n < 0) throw new PdfProblem('range', 'offset must be a whole number of 0 or more.');
      offset = n;
    }
    query =
      typeof args.query === 'string'
        ? args.query.trim()
        : args.query === undefined || args.query === null
          ? ''
          : String(args.query).trim();
    const spec = args.pages === undefined || args.pages === null || args.pages === '' ? null : String(args.pages).trim();
    if (offset && query) throw new PdfProblem('range', 'offset and query cannot be combined: offset continues reading a long page.');
    if (query.length > MAX_QUERY_CHARS) throw new PdfProblem('range', `query can be at most ${MAX_QUERY_CHARS} characters long.`);
    const bytes = await fs.readFile(real);
    if (bytes.length > MAX_PDF_BYTES) {
      return fail(`"${full}" is larger than ${mb(MAX_PDF_BYTES)}; read_pdf reads PDFs of up to ${mb(MAX_PDF_BYTES)}.`);
    }
    if (!hasPdfMagic(bytes)) return fail(`"${full}" is not a PDF file (it does not start with %PDF-).`);
    const name = path.basename(full);
    if (query) {
      const r = await runWithTimeout(new Uint8Array(bytes), { type: 'search', pages: spec, query });
      return {
        text: renderSearch(
          { name, pageCount: r.pageCount, title: r.title },
          query,
          spec ?? '',
          r.hits ?? [],
          r.searched ?? 0,
        ),
        isError: false,
      };
    }
    const r = await runWithTimeout(new Uint8Array(bytes), {
      type: 'pages',
      pages: spec,
      maxChars: RESULT_BUDGET + Math.min(offset ?? 0, MAX_PAGE_CHARS),
    });
    const asked = parsePageRange(spec, r.pageCount);
    const out = renderPages({ name, pageCount: r.pageCount, title: r.title }, asked, r.pages ?? [], { offset });
    return { text: out.text, isError: false };
  } catch (error) {
    return fail(problemText(error));
  }
}

// 读取用户附件的 PDF 文本
export async function readPdfAttachment(
  name: unknown,
  bytes: unknown,
): Promise<PdfAttachmentResult> {
  const label = typeof name === 'string' && name.trim() ? path.basename(name.trim()) : 'The PDF';
  if (!(bytes instanceof Uint8Array)) return { ok: false, error: `${label} could not be read.` };
  const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.length > MAX_PDF_ATTACH_BYTES) {
    return { ok: false, error: `${label} is larger than ${mb(MAX_PDF_ATTACH_BYTES)}` };
  }
  if (!hasPdfMagic(data)) return { ok: false, error: `${label} is not a PDF file (it does not start with %PDF-).` };
  try {
    const r = await runWithTimeout(data, {
      type: 'document',
      pages: null,
      maxPages: MAX_DOCUMENT_PAGES,
    });
    const out = attachmentText(
      { name: label, pageCount: r.pageCount, title: r.title },
      r.pages ?? [],
    );
    if (out.noText) return { ok: false, error: `${label} has no readable text: it looks like scanned images (no OCR).` };
    return {
      ok: true,
      text: out.text,
      pageCount: r.pageCount,
      pagesIncluded: out.pagesIncluded,
      cut: out.cut,
    };
  } catch (error) {
    return { ok: false, error: problemText(error) };
  }
}

// 为一个文件路径读页（RAG 索引用）
export async function readPdfPages(
  target: string,
  signal?: AbortSignal,
): Promise<{ page: number; text: string }[]> {
  const bytes = await fs.readFile(await localFile(target));
  if (bytes.length > MAX_PDF_BYTES) throw new Error(`"${target}" is larger than ${mb(MAX_PDF_BYTES)}.`);
  if (!hasPdfMagic(new Uint8Array(bytes))) throw new Error(`"${target}" is not a PDF file.`);
  const r = await runWithTimeout(
    new Uint8Array(bytes),
    { type: 'document', pages: null, maxPages: MAX_DOCUMENT_PAGES },
    READ_TIMEOUT_MS,
  );
  if (signal?.aborted) throw new PdfProblem('stopped', 'The read was stopped.');
  return (r.pages ?? []).map((p) => ({ page: p.page, text: p.text }));
}
