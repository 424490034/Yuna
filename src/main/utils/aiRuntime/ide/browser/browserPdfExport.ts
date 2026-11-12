// info 内嵌浏览器 PDF 导出：打印参数映射与落盘结果构造
// info 纯函数模块，Electron printToPDF 调用留在动作层完成

import * as os from 'node:os';
import * as path from 'node:path';

/** 支持的纸张规格 */
export type BrowserPdfPaperFormat =
  | 'A3'
  | 'A4'
  | 'A5'
  | 'Legal'
  | 'Letter'
  | 'Tabloid';

/** 导出动作入参 */
export interface BrowserPdfExportOptions {
  /** 纸张规格（缺省 A4） */
  paperFormat?: string;
  /** 是否横向 */
  landscape?: boolean;
  /** 是否打印背景 */
  printBackground?: boolean;
}

/** Electron printToPDF 参数最小集合 */
export interface BrowserPdfPrintOptions {
  /** 纸张规格 */
  pageSize: BrowserPdfPaperFormat;
  /** 是否横向 */
  landscape: boolean;
  /** 是否打印背景 */
  printBackground: boolean;
}

/** 导出结果 */
export interface BrowserPdfExportResult {
  /** 落盘绝对路径 */
  path: string;
  /** 工作区相对路径（无工作区为 null） */
  relPath: string | null;
  /** 文件字节数 */
  sizeBytes: number;
  /** 导出时页面 URL */
  url: string;
}

/** 合法纸张规格集合 */
const PAPER_FORMATS: readonly BrowserPdfPaperFormat[] = [
  'A3',
  'A4',
  'A5',
  'Legal',
  'Letter',
  'Tabloid',
];

/** 归一化纸张规格（未知值回退 A4） */
export function normalizePdfPaperFormat(raw?: string): BrowserPdfPaperFormat {
  const value = String(raw ?? '').trim();
  return (PAPER_FORMATS as readonly string[]).includes(value)
    ? (value as BrowserPdfPaperFormat)
    : 'A4';
}

/** 构造 Electron printToPDF 参数 */
export function buildPdfPrintOptions(
  options: BrowserPdfExportOptions,
): BrowserPdfPrintOptions {
  return {
    pageSize: normalizePdfPaperFormat(options.paperFormat),
    landscape: options.landscape === true,
    printBackground: options.printBackground !== false,
  };
}

/** 解析导出落盘路径（工作区 .yuna/exports 优先，否则系统临时目录） */
export function resolvePdfOutputPath(options: {
  workspaceRoot: string | null;
  filePath?: string;
  now?: Date;
}): { path: string; relPath: string | null } {
  const stamp = (options.now ?? new Date())
    .toISOString()
    .replace(/[:.]/g, '-');
  const requested = String(options.filePath ?? '').trim();
  if (requested) {
    const root = path.resolve(options.workspaceRoot ?? process.cwd());
    const abs = path.resolve(root, requested);
    const rel = path.relative(root, abs);
    const inside = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
    return { path: abs, relPath: inside ? rel.replace(/\\/g, '/') : null };
  }
  if (options.workspaceRoot) {
    const rel = path.posix.join('.yuna', 'exports', `page-${stamp}.pdf`);
    return {
      path: path.resolve(options.workspaceRoot, rel),
      relPath: rel,
    };
  }
  return {
    path: path.join(os.tmpdir(), 'yuna-exports', `page-${stamp}.pdf`),
    relPath: null,
  };
}

/** 构造导出结果（字节数来自实际写入的 buffer） */
export function buildPdfExportResult(input: {
  path: string;
  relPath: string | null;
  sizeBytes: number;
  url: string;
}): BrowserPdfExportResult {
  return {
    path: input.path,
    relPath: input.relPath,
    sizeBytes: input.sizeBytes,
    url: input.url,
  };
}
