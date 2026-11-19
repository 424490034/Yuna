/**
 * officeDocService — DOCX/XLSX/PPTX 文本与结构抽取服务。
 *
 * DOCX 复用 mammoth 转 HTML 后转 Markdown，XLSX 按工作表渲染表格，
 * PPTX 解包 OOXML 抽取幻灯片文本、表格与备注；全程有体积与数量边界。
 */

import { stat } from 'node:fs/promises';

import {
  detectOfficeFormat,
  normalizeDocxTablesHtml,
  parsePptxPresentation,
  parsePptxSlide,
  renderMarkdownTable,
  type OfficeFormat,
} from './officeDocCore';
import { mediaReadFailure, type MediaReadResult } from '../chat/tools/readMedia/mediaReadCoreTypes';

/** 源文件体积上限（字节） */
export const OFFICE_MAX_FILE_BYTES = 100 * 1024 * 1024;

/** 单次抽取字符上限 */
export const OFFICE_MAX_CHARS = 200_000;

/** 最多处理的工作表数 */
const OFFICE_MAX_SHEETS = 100;

/** 单个工作表最多处理的行数 */
const OFFICE_MAX_ROWS = 5000;

/** 最多处理的幻灯片数 */
const OFFICE_MAX_SLIDES = 200;

/** Office 抽取结果 */
export interface OfficeDocValue {
  /** 抽取格式 */
  format: OfficeFormat;
  /** Markdown 文本 */
  markdown: string;
}

/** 抽取入参 */
export interface OfficeDocInput {
  /** 文件绝对路径 */
  filePath: string;
  /** 显式格式（缺省按扩展名识别） */
  format?: OfficeFormat;
  /** 源文件体积上限覆盖（测试用） */
  maxBytes?: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 取消检查 */
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Office 文档抽取已取消');
  }
}

/** 截断到字符预算 */
function truncateMarkdown(markdown: string): string {
  if (markdown.length <= OFFICE_MAX_CHARS) {
    return markdown;
  }
  return `${markdown.slice(0, OFFICE_MAX_CHARS)}\n\n[... 内容超过 ${OFFICE_MAX_CHARS} 字符，已截断]`;
}

/** 抽取 DOCX：HTML 表格先归一为 Markdown，再整体转 Markdown */
async function extractDocx(filePath: string, signal?: AbortSignal): Promise<string> {
  const mammoth = await import('mammoth');
  const turndownModule = await import('turndown');
  throwIfAborted(signal);
  const result = await mammoth.convertToHtml(
    { path: filePath },
    {
      convertImage: mammoth.images.imgElement(async () => ({ src: '', alt: 'image' })),
    },
  );
  throwIfAborted(signal);
  const turndown = new turndownModule.default({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  return turndown.turndown(normalizeDocxTablesHtml(result.value)).trim();
}

/** 抽取 XLSX：逐工作表渲染 Markdown 表格 */
async function extractXlsx(filePath: string, signal?: AbortSignal): Promise<string> {
  const XLSX = await import('xlsx');
  throwIfAborted(signal);
  const workbook = XLSX.readFile(filePath, { type: 'file' });
  const sections: string[] = [];
  for (const sheetName of workbook.SheetNames.slice(0, OFFICE_MAX_SHEETS)) {
    throwIfAborted(signal);
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      blankrows: false,
      raw: false,
      defval: '',
    });
    const table = renderMarkdownTable(rows.slice(0, OFFICE_MAX_ROWS));
    if (table) {
      sections.push(`## ${sheetName}\n\n${table}`);
    }
  }
  return sections.join('\n\n');
}

/** 抽取 PPTX：按演示顺序输出文本、表格与备注 */
async function extractPptx(filePath: string, signal?: AbortSignal): Promise<string> {
  const fs = await import('node:fs/promises');
  const JSZipModule = await import('jszip');
  throwIfAborted(signal);
  const zip = await JSZipModule.default.loadAsync(await fs.readFile(filePath));
  const members = Object.keys(zip.files);
  const [presentationXml, relsXml] = await Promise.all([
    zip.file('ppt/presentation.xml')?.async('string'),
    zip.file('ppt/_rels/presentation.xml.rels')?.async('string'),
  ]);
  if (!presentationXml) {
    throw new Error('PPTX 缺少 presentation.xml');
  }
  const slidePaths = parsePptxPresentation(presentationXml, relsXml ?? '', members);
  const sections: string[] = [];
  for (let index = 0; index < slidePaths.length && index < OFFICE_MAX_SLIDES; index += 1) {
    throwIfAborted(signal);
    const slideXml = await zip.file(slidePaths[index])?.async('string');
    if (!slideXml) {
      continue;
    }
    const notesPath = slidePaths[index].replace('slides/slide', 'notesSlides/notesSlide');
    const notesXml = await zip.file(notesPath)?.async('string');
    const content = parsePptxSlide(slideXml, notesXml);
    const lines = [`## 幻灯片 ${index + 1}`];
    if (content.texts.length > 0) {
      lines.push(content.texts.join('\n\n'));
    }
    lines.push(...content.tables);
    if (content.notes.length > 0) {
      lines.push('### 备注', content.notes.join('\n'));
    }
    if (lines.length > 1) {
      sections.push(lines.join('\n\n'));
    }
  }
  return sections.join('\n\n');
}

/** 抽取 Office 文档为 Markdown */
export async function extractOfficeDocument(
  input: OfficeDocInput,
): Promise<MediaReadResult<OfficeDocValue>> {
  const format = input.format ?? detectOfficeFormat(input.filePath);
  if (!format) {
    return mediaReadFailure('unsupported_format', `不支持的文件类型: ${input.filePath}`);
  }
  const maxBytes = input.maxBytes ?? OFFICE_MAX_FILE_BYTES;
  try {
    const info = await stat(input.filePath);
    if (!info.isFile()) {
      return mediaReadFailure('read_failed', `Office 路径不是文件: ${input.filePath}`);
    }
    if (info.size > maxBytes) {
      return mediaReadFailure(
        'office_file_too_large',
        `Office 文件大小 ${info.size} 字节，超过上限 ${maxBytes} 字节`,
      );
    }
  } catch (error) {
    return mediaReadFailure(
      'read_failed',
      `无法访问 Office 文件: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    const markdown =
      format === 'docx'
        ? await extractDocx(input.filePath, input.signal)
        : format === 'xlsx'
          ? await extractXlsx(input.filePath, input.signal)
          : await extractPptx(input.filePath, input.signal);
    if (!markdown.trim()) {
      return mediaReadFailure('office_no_text', `Office 文档未包含可抽取文本: ${input.filePath}`);
    }
    return { ok: true, value: { format, markdown: truncateMarkdown(markdown) } };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/Cannot find module|Cannot find package|ERR_MODULE_NOT_FOUND/.test(message)) {
      return mediaReadFailure('office_dependency_missing', `Office 抽取依赖缺失: ${message}`);
    }
    return mediaReadFailure('office_parse_failed', `Office 文档解析失败: ${message}`);
  }
}
