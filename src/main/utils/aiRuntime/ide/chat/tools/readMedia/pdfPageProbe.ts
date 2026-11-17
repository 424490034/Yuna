/**
 * pdfPageProbe — PDF 页数探测（渲染失败后的缺页/损坏判定）。
 *
 * 仅在渲染器无明确诊断时按需加载 pdfjs-dist 读取页数；
 * 源文件超过探测上限时直接返回不可用，避免为故障分类读入超大文件。
 */

import { readFile, stat } from 'node:fs/promises';

/** 探测读取的源文件上限（字节） */
export const PDF_PROBE_MAX_SOURCE_BYTES = 64 * 1024 * 1024;

/** 页数探测结果 */
export type PdfProbeResult =
  | { ok: true; pages: number }
  | { ok: false; kind: 'corrupt' | 'encrypted' | 'unavailable' };

/** 页数探测依赖 */
export type PdfProbe = (filePath: string) => Promise<PdfProbeResult>;

/** 从错误信息判定加密/损坏 */
function classifyProbeError(message: string): PdfProbeResult {
  if (/password|encrypt/i.test(message)) {
    return { ok: false, kind: 'encrypted' };
  }
  return { ok: false, kind: 'corrupt' };
}

/** 默认探测：pdfjs-dist 缺失或文件过大时返回不可用 */
export const probePdfPageCount: PdfProbe = async (filePath) => {
  try {
    const info = await stat(filePath);
    if (!info.isFile() || info.size > PDF_PROBE_MAX_SOURCE_BYTES) {
      return { ok: false, kind: 'unavailable' };
    }
    const bytes = await readFile(filePath);
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = '';
    const document = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      useSystemFonts: true,
      isEvalSupported: false,
    }).promise;
    const pages = document.numPages;
    await document.destroy().catch(() => undefined);
    return { ok: true, pages };
  } catch (error) {
    if (error instanceof Error) {
      return classifyProbeError(error.message);
    }
    return { ok: false, kind: 'unavailable' };
  }
};
