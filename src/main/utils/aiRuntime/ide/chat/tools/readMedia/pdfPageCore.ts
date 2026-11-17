/**
 * pdfPageCore — PDF 单页图像渲染参数纯核心（AG4）。
 *
 * 口径：一次只渲染一页、长边有界、单文件 PNG 输出；
 * 页号范围在解析层收敛，避免把任意成员名当成页号。
 */

/** 单页渲染长边上限（像素） */
export const PDF_PAGE_MAX_EDGE = 2048;

/** 允许的最大页号（防御异常超大页号） */
export const PDF_PAGE_MAX_INDEX = 2000;

/** 单页渲染允许的源 PDF 字节上限（渲染前拦截超大文件） */
export const PDF_PAGE_MAX_SOURCE_BYTES = 256 * 1024 * 1024;

/** 页图渲染诊断分类 */
export type PdfRenderDiagnosticKind = 'page-not-found' | 'corrupt' | 'encrypted';

/**
 * 从 pdftocairo 标准错误判定故障类型。
 * 缺页优先于语法错误，避免 "Invalid page" 被当作文件损坏。
 */
export function classifyPdfRendererDiagnostics(stderr: string): PdfRenderDiagnosticKind | null {
  const text = stderr.toLowerCase();
  if (/password|encrypt/.test(text)) {
    return 'encrypted';
  }
  if (/invalid page|page (?:number|range)|wrong page|out of range/.test(text)) {
    return 'page-not-found';
  }
  if (
    /may not be a pdf|not a pdf|trailer|damaged|syntax error|repair|xref/.test(text)
  ) {
    return 'corrupt';
  }
  return null;
}

/** 渲染参数入参 */
export interface PdfPageArgsInput {
  /** PDF 绝对路径 */
  inputPath: string;
  /** 输出前缀（pdftocairo 追加 .png） */
  outputPrefix: string;
  /** 页号（1 起） */
  page: number;
}

/** 构造 pdftocairo 单页渲染参数 */
export function buildPdftocairoArgs(input: PdfPageArgsInput): string[] {
  return [
    '-png',
    '-f',
    String(input.page),
    '-l',
    String(input.page),
    '-scale-to',
    String(PDF_PAGE_MAX_EDGE),
    '-singlefile',
    input.inputPath,
    input.outputPrefix,
  ];
}

/** 判定页号是否在可用范围内 */
export function isValidPdfPage(page: number): boolean {
  return Number.isSafeInteger(page) && page > 0 && page <= PDF_PAGE_MAX_INDEX;
}
