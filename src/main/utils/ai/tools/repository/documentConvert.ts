/**
 * documentConvert — 统一文档转 Markdown（真实依赖加载）
 *
 * 口径：
 * - 复用已安装依赖：pdfjs-dist / mammoth / xlsx / jszip / turndown；
 * - 依赖缺失时抛出明确错误（由统一入口转成 error 字段），不静默降级；
 * - PDF/DOCX/XLSX 走成熟解析库，PPTX/EPUB 走 OOXML/EPUB 容器解包。
 */

import fs from 'node:fs/promises';
import { loadPdfJs } from '../../../pdf/pdfjsLoader';
import TurndownService from 'turndown';
import JSZip from 'jszip';
import {
  convertDocumentToMarkdown,
  decodeXmlEntities,
  extractXmlTextNodes,
  renderMarkdownTable,
  type DocumentConvertLoaders,
  type DocumentConvertResult,
} from './documentConvertCore';

/** 创建 Markdown 转换器（复用同一实例） */
function createTurndown(): TurndownService {
  return new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
}

/** 读取依赖失败时给出明确报错 */
function missingDependency(name: string, error: unknown): Error {
  return new Error(
    `缺少依赖 ${name}：${error instanceof Error ? error.message : String(error)}`,
  );
}

/** PDF 转 Markdown（按页输出标题与正文） */
async function convertPdf(filePath: string): Promise<string> {
  let pdfjs: typeof import('pdfjs-dist');
  try {
    pdfjs = await loadPdfJs();
  } catch (error) {
    throw missingDependency('pdfjs-dist', error);
  }
  const doc = await pdfjs.getDocument(filePath).promise;
  const sections: string[] = [];
  for (let pageNo = 1; pageNo <= doc.numPages; pageNo += 1) {
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ('str' in item ? String(item.str) : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) {
      sections.push(`## 第 ${pageNo} 页\n\n${text}`);
    }
  }
  return sections.join('\n\n');
}

/** DOCX 转 Markdown（mammoth 转 HTML 后 turndown 转 Markdown） */
async function convertDocx(filePath: string): Promise<string> {
  let mammoth: typeof import('mammoth');
  try {
    mammoth = await import('mammoth');
  } catch (error) {
    throw missingDependency('mammoth', error);
  }
  const result = await mammoth.convertToHtml({ path: filePath });
  return createTurndown().turndown(result.value).trim();
}

/** XLSX 转 Markdown（每个工作表渲染为 Markdown 表格） */
async function convertXlsx(filePath: string): Promise<string> {
  let XLSX: typeof import('xlsx');
  try {
    XLSX = await import('xlsx');
  } catch (error) {
    throw missingDependency('xlsx', error);
  }
  const workbook = XLSX.readFile(filePath, { type: 'file' });
  const sections: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false });
    const table = renderMarkdownTable(rows as readonly (readonly unknown[])[]);
    if (table) {
      sections.push(`## ${sheetName}\n\n${table}`);
    }
  }
  return sections.join('\n\n');
}

/** 按数值顺序排列幻灯片路径 */
function sortSlides(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    const na = Number(/(\d+)\.xml$/.exec(a)?.[1] ?? 0);
    const nb = Number(/(\d+)\.xml$/.exec(b)?.[1] ?? 0);
    return na - nb;
  });
}

/** PPTX 转 Markdown（解包 slides XML 提取文本） */
async function convertPptx(filePath: string): Promise<string> {
  const zip = await JSZip.loadAsync(await fs.readFile(filePath));
  const slidePaths = sortSlides(
    Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)),
  );
  const sections: string[] = [];
  for (let index = 0; index < slidePaths.length; index += 1) {
    const xml = await zip.file(slidePaths[index])?.async('string');
    if (!xml) {
      continue;
    }
    const lines = extractXmlTextNodes(xml, 'a:t');
    if (lines.length > 0) {
      sections.push(`## 幻灯片 ${index + 1}\n\n${lines.join('\n\n')}`);
    }
  }
  return sections.join('\n\n');
}

/** 从 OPF 清单解析 href（按 idref 顺序） */
function parseEpubSpine(opfXml: string): string[] {
  const manifest = new Map<string, string>();
  const itemRegex = /<item\b[^>]*>/gi;
  let item: RegExpExecArray | null;
  while ((item = itemRegex.exec(opfXml)) !== null) {
    const id = /\bid="([^"]+)"/.exec(item[0])?.[1];
    const href = /\bhref="([^"]+)"/.exec(item[0])?.[1];
    if (id && href) {
      manifest.set(id, decodeXmlEntities(href));
    }
  }
  const spine: string[] = [];
  const refRegex = /<itemref\b[^>]*>/gi;
  let ref: RegExpExecArray | null;
  while ((ref = refRegex.exec(opfXml)) !== null) {
    const idref = /\bidref="([^"]+)"/.exec(ref[0])?.[1];
    const href = idref ? manifest.get(idref) : undefined;
    if (href) {
      spine.push(href);
    }
  }
  return spine;
}

/** 解析 EPUB 根目录（container.xml 内的 rootfile） */
async function resolveEpubRoot(zip: JSZip): Promise<string> {
  const container = await zip.file('META-INF/container.xml')?.async('string');
  const rootPath = container
    ? /full-path="([^"]+)"/.exec(container)?.[1]
    : undefined;
  return rootPath ? decodeXmlEntities(rootPath) : '';
}

/** EPUB 转 Markdown（按 spine 顺序拼接章节正文） */
async function convertEpub(filePath: string): Promise<string> {
  const zip = await JSZip.loadAsync(await fs.readFile(filePath));
  const rootPath = await resolveEpubRoot(zip);
  if (!rootPath) {
    throw new Error('EPUB 缺少 container.xml rootfile');
  }
  const opfXml = await zip.file(rootPath)?.async('string');
  if (!opfXml) {
    throw new Error(`EPUB 找不到 OPF 文件：${rootPath}`);
  }
  const baseDir = rootPath.includes('/') ? rootPath.slice(0, rootPath.lastIndexOf('/') + 1) : '';
  const turndown = createTurndown();
  const sections: string[] = [];
  for (const href of parseEpubSpine(opfXml)) {
    const entryPath = href.includes('/') ? href : `${baseDir}${href}`;
    const html = await zip.file(entryPath)?.async('string');
    if (!html) {
      continue;
    }
    const markdown = turndown.turndown(html).trim();
    if (markdown) {
      sections.push(markdown);
    }
  }
  return sections.join('\n\n');
}

/** 默认转换器集合（真实依赖） */
export function createDocumentConvertLoaders(): DocumentConvertLoaders {
  return {
    convertPdf,
    convertDocx,
    convertPptx,
    convertEpub,
    convertXlsx,
  };
}

/** 统一入口：按扩展名转换任意受支持文档为 Markdown */
export function convertDocumentByPath(
  filePath: string,
  loaders: DocumentConvertLoaders = createDocumentConvertLoaders(),
): Promise<DocumentConvertResult> {
  return convertDocumentToMarkdown({ filePath, loaders });
}
