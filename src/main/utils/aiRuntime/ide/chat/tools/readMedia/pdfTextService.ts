/**
 * pdfTextService — PDF 文本抽取服务层
 * 默认解析器使用运行环境已安装的 pdfjs-dist；加载失败时返回明确不可用错误。
 * 解析器通过 PdfParserLoader 注入，便于替换实现与单元测试。
 */

import { readFile, stat } from 'node:fs/promises';

import { loadPdfJs } from '../../../../../pdf/pdfjsLoader';
import {
  buildPdfTextValue,
  DEFAULT_PDF_LIMITS,
  normalizePdfPageItems,
  normalizePdfPageLines,
  PDF_MAX_FILE_BYTES,
  type PdfExtractionLimits,
  type PdfPageText,
  type PdfParserDocument,
  type PdfParserLoader,
  type PdfParserModule,
  type PdfTextValue,
} from './pdfTextCore';
import { mediaReadFailure, type MediaReadResult } from './mediaReadCoreTypes';

/** 默认解析器加载：动态导入 pdfjs-dist，缺失时返回 null */
const defaultPdfLoader: PdfParserLoader = async () => {
  try {
    return (await loadPdfJs()) as unknown as PdfParserModule;
  } catch {
    return null;
  }
};

/**
 * 抽取 PDF 全文文本。
 * 解析器不可用时返回 parser_unavailable；扫描件无文本时返回 no_text；
 * 解析异常统一转为 parse_failed，不向调用方抛出。
 */
export async function extractPdfText(input: {
  filePath: string;
  limits?: Partial<PdfExtractionLimits>;
  loader?: PdfParserLoader;
}): Promise<MediaReadResult<PdfTextValue>> {
  const limits: PdfExtractionLimits = {
    ...DEFAULT_PDF_LIMITS,
    ...input.limits,
  };
  let parser: PdfParserModule | null = null;
  try {
    parser = await (input.loader ?? defaultPdfLoader)();
  } catch {
    parser = null;
  }
  if (!parser) {
    return mediaReadFailure(
      'parser_unavailable',
      'PDF 文本抽取需要可用的 pdfjs-dist；当前解析器不可用，请修复依赖或改用外部 PDF 转换工具',
    );
  }
  let fileBytes: Buffer;
  try {
    const info = await stat(input.filePath);
    if (!info.isFile()) {
      return mediaReadFailure('read_failed', `PDF 路径不是文件: ${input.filePath}`);
    }
    if (info.size > PDF_MAX_FILE_BYTES) {
      return mediaReadFailure(
        'file_too_large',
        `PDF 大小 ${info.size} 字节，超过上限 ${PDF_MAX_FILE_BYTES} 字节`,
      );
    }
    fileBytes = await readFile(input.filePath);
  } catch (error) {
    return mediaReadFailure(
      'read_failed',
      `无法读取 PDF 文件: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let document: PdfParserDocument | null = null;
  try {
    document = await parser.getDocument({
      data: new Uint8Array(fileBytes),
      useSystemFonts: true,
      isEvalSupported: false,
    }).promise;
    const totalPages = document.numPages;
    const pageCount = Math.min(
      Math.max(0, totalPages),
      Math.max(0, Math.floor(limits.maxPages)),
    );
    const pages: PdfPageText[] = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      // 同时保留单行文本（兼容旧链路）与视觉行（供 Markdown 结构识别）
      pages.push({
        pageNumber,
        text: normalizePdfPageItems(content.items),
        lines: normalizePdfPageLines(content.items),
      });
    }
    const value = buildPdfTextValue({
      pages,
      totalPages,
      truncatedPages: pageCount < totalPages,
      maxChars: Math.max(1, Math.floor(limits.maxChars)),
    });
    if (value.text.trim().length === 0) {
      return mediaReadFailure(
        'no_text',
        'PDF 未包含可抽取文本（可能是扫描件或纯图像页面），请使用 OCR 或外部转换工具',
      );
    }
    return { ok: true, value };
  } catch (error) {
    return mediaReadFailure(
      'parse_failed',
      `PDF 文本抽取失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    try {
      await document?.destroy();
    } catch {
      /* 释放失败不影响结果 */
    }
  }
}
