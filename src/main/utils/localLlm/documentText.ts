/**
 * 通用文档文本提取：支持 PDF、Office（docx/xlsx/pptx）与常见文本文件，带大小与输出长度上限保护。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { readPdfPages } from './pdfService';
import { readOffice } from './officeText';

// 支持的文档扩展名（小写带点）
export const DOCUMENT_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.pptx', '.txt', '.md', '.markdown', '.csv'] as const;

// Office 扩展名集合
export const OFFICE_FILE_EXTENSIONS = new Set(['.docx', '.xlsx', '.pptx']);

// 默认最大提取字符数（防止超长文档撑爆上下文）
export const DEFAULT_DOC_MAX_CHARS = 60_000;

// 提取单个文件纯文本（供对话附件与 RE 文档工具复用）
export async function readDocumentFileText(
  filePath: string,
  options: { maxChars?: number } = {},
): Promise<{ text: string; truncated: boolean }> {
  const ext = path.extname(filePath).toLowerCase();
  if (!(DOCUMENT_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new Error(`不支持的文档格式 ${ext || '(无扩展名)'}，支持 PDF、docx、xlsx、pptx、txt、md、csv`);
  }
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) throw new Error('目标路径不是文件');
  if (stat.size > 80 * 1024 * 1024) throw new Error('文件过大（超过 80MB），请拆分后再读取');
  let text = '';
  if (ext === '.pdf') {
    const pages = await readPdfPages(filePath);
    text = pages.map((p) => p.text).filter((t) => t.trim()).join('\n\n');
  } else if (OFFICE_FILE_EXTENSIONS.has(ext)) {
    const bytes = await fs.readFile(filePath);
    text = readOffice(new Uint8Array(bytes)).text;
  } else {
    text = await fs.readFile(filePath, 'utf8');
  }
  const maxChars = options.maxChars && options.maxChars > 0 ? Math.floor(options.maxChars) : DEFAULT_DOC_MAX_CHARS;
  const trimmed = text.trim();
  if (trimmed.length > maxChars) {
    return { text: trimmed.slice(0, maxChars), truncated: true };
  }
  return { text: trimmed, truncated: false };
}
