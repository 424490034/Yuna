/**
 * pdfPageImageService — PDF 单页图像渲染服务层。
 *
 * 职责：校验源文件与体积，渲染单页 PNG 并做输出边界；
 * 渲染器缺失、超时、缺页、损坏与加密均返回可操作错误。
 */

import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  buildPdftocairoArgs,
  isValidPdfPage,
  PDF_PAGE_MAX_SOURCE_BYTES,
} from './pdfPageCore';
import {
  emptyOutputFailure,
  missingFileFailure,
  missingRendererFailure,
  oversizedOutputFailure,
  oversizedSourceFailure,
  resolveCommandFailure,
  type PdfPageFailure,
} from './pdfPageFailure';
import { probePdfPageCount, type PdfProbe, type PdfProbeResult } from './pdfPageProbe';
import {
  execPdfCommand,
  resolvePdfRendererRuntime,
  type PdfRenderCommandResult,
  type PdfRendererRuntimeView,
} from './pdfRendererRuntime';

export type { PdfProbeResult, PdfRenderCommandResult, PdfRendererRuntimeView };
export { resolvePdfRendererRuntime };

/** 默认输出体积上限（字节） */
export const PDF_PAGE_MAX_BYTES = 5 * 1024 * 1024;

/** 渲染服务依赖（测试可注入外部工具边界） */
export interface PdfPageRenderDeps {
  /** 解析渲染器 */
  resolveRenderer: () => PdfRendererRuntimeView;
  /** 执行渲染命令 */
  runCommand: (
    binary: string,
    args: string[],
    signal?: AbortSignal,
  ) => Promise<PdfRenderCommandResult>;
  /** 创建临时目录 */
  makeTempDir: () => Promise<string>;
  /** 删除临时目录 */
  removeTempDir: (dir: string) => Promise<void>;
  /** 读取输出文件 */
  readFile: (file: string) => Promise<Buffer>;
  /** 读取源文件状态 */
  statFile: (file: string) => Promise<{ isFile: boolean; size: number }>;
  /** 渲染失败后的页数探测 */
  probePdf: PdfProbe;
}

/** 渲染入参 */
export interface PdfPageRenderInput {
  /** PDF 绝对路径 */
  filePath: string;
  /** 页号（1 起） */
  page: number;
  /** 输出 PNG 体积上限（字节） */
  maxBytes: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 渲染结果 */
export type PdfPageRenderResult = { ok: true; png: Buffer } | PdfPageFailure;

/** 缺省依赖 */
const DEFAULT_DEPS: PdfPageRenderDeps = {
  resolveRenderer: resolvePdfRendererRuntime,
  runCommand: execPdfCommand,
  makeTempDir: () => fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-pdf-page-')),
  removeTempDir: (dir) => fsp.rm(dir, { recursive: true, force: true }),
  readFile: (file) => fsp.readFile(file),
  statFile: async (file) => {
    const info = await fsp.stat(file);
    return { isFile: info.isFile(), size: info.size };
  },
  probePdf: probePdfPageCount,
};

/** 归一化体积上限 */
function normalizeMaxBytes(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : PDF_PAGE_MAX_BYTES;
}

/**
 * 渲染 PDF 单页为有界 PNG。
 * 渲染前校验源文件与体积，渲染失败后按诊断/页数探测分类。
 * @param input 渲染入参
 * @param overrides 依赖覆盖（测试注入）
 */
export async function renderPdfPageImage(
  input: PdfPageRenderInput,
  overrides?: Partial<PdfPageRenderDeps>,
): Promise<PdfPageRenderResult> {
  if (!isValidPdfPage(input.page)) {
    return {
      ok: false,
      kind: 'out-of-range',
      message: `PDF 页号超出可用范围：${input.page}（仅支持 1~2000 的单页读取）。`,
    };
  }
  const deps: PdfPageRenderDeps = { ...DEFAULT_DEPS, ...overrides };
  const runtime = deps.resolveRenderer();
  if (!runtime.available || !runtime.rendererPath) {
    return missingRendererFailure();
  }
  const sourceInfo = await deps.statFile(input.filePath).catch(() => null);
  if (!sourceInfo || !sourceInfo.isFile) {
    return missingFileFailure(input.filePath);
  }
  if (sourceInfo.size > PDF_PAGE_MAX_SOURCE_BYTES) {
    return oversizedSourceFailure(sourceInfo.size, PDF_PAGE_MAX_SOURCE_BYTES);
  }
  const maxBytes = normalizeMaxBytes(input.maxBytes);
  const tempDir = await deps.makeTempDir();
  const outputPrefix = path.join(tempDir, 'page');
  try {
    const result = await deps.runCommand(
      runtime.rendererPath,
      buildPdftocairoArgs({ inputPath: input.filePath, outputPrefix, page: input.page }),
      input.signal,
    );
    if (result.code !== 0) {
      return await resolveCommandFailure({
        page: input.page,
        filePath: input.filePath,
        code: result.code,
        stderr: result.stderr,
        timedOut: result.timedOut === true,
        probePdf: deps.probePdf,
      });
    }
    const png = await deps.readFile(`${outputPrefix}.png`).catch(() => null);
    if (!png || png.length === 0) {
      return emptyOutputFailure(input.page);
    }
    if (png.length > maxBytes) {
      return oversizedOutputFailure(input.page, png.length, maxBytes);
    }
    return { ok: true, png };
  } finally {
    await deps.removeTempDir(tempDir).catch(() => undefined);
  }
}

