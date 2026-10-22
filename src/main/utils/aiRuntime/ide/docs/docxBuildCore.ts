/**
 * DOCX 文档生成
 *
 * 口径：
 * - 支持标题、段落、项目符号、有序列表、代码块与表格；
 * - 段落内换行转为 `<w:br/>`，正文与属性全部转义；
 * - 产出为 ZIP 字节，可直接落盘为 .docx。
 */

import { buildStoredZip } from './zipStoreCore';
import { escapeXml, xmlDeclaration } from './ooxmlXmlCore';
import {
  DOCX_APP_PROPS,
  DOCX_CONTENT_TYPES,
  DOCX_DOCUMENT_RELS,
  DOCX_NUMBERING,
  DOCX_ROOT_RELS,
  DOCX_SECTION_PROPS,
  DOCX_STYLES,
  docxCoreProps,
} from './docxPartsCore';

/** 文档块 */
export type DocxBlock =
  /** 标题 */
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  /** 段落 */
  | { type: 'paragraph'; text: string }
  /** 项目符号列表 */
  | { type: 'bullet'; items: readonly string[] }
  /** 有序列表 */
  | { type: 'numbered'; items: readonly string[] }
  /** 代码块 */
  | { type: 'code'; text: string }
  /** 表格 */
  | { type: 'table'; rows: readonly (readonly string[])[]; header?: boolean };

/** 生成选项 */
export interface DocxOptions {
  /** 标题（写入属性） */
  title?: string;
  /** 作者 */
  author?: string;
}

/** 单行内容转 run */
function runs(text: string, bold = false): string {
  const lines = text.split(/\r?\n/);
  return lines
    .map((line) => {
      if (line.length === 0) return '<w:br/>';
      return `<w:r><w:rPr>${bold ? '<w:b/>' : ''}</w:rPr><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`;
    })
    .join('<w:br/>');
}

/**
 * 段落
 *
 * @param text 文本
 * @param style 样式名
 * @param bold 是否加粗
 * @returns 段落 XML
 */
function paragraph(text: string, style?: string, bold = false): string {
  const properties = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  return `<w:p>${properties}${runs(text, bold)}</w:p>`;
}

/** 列表段落 */
function listParagraph(text: string, numId: number): string {
  return `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr></w:pPr>${runs(text)}</w:p>`;
}

/** 表格 */
function table(rows: readonly (readonly string[])[], header: boolean): string {
  if (rows.length === 0) return '';
  const columnCount = Math.max(...rows.map((row) => row.length), 1);
  const width = Math.floor(9360 / columnCount);
  const grid = Array.from({ length: columnCount }, () => `<w:gridCol w:w="${width}"/>`).join('');
  const borders =
    '<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:left w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:right w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/></w:tblBorders>';
  const body = rows
    .map((row, rowIndex) => {
      const cells = Array.from({ length: columnCount }, (_, cellIndex) => {
        const value = row[cellIndex] ?? '';
        const isHeader = header && rowIndex === 0;
        return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paragraph(value, undefined, isHeader)}</w:tc>`;
      }).join('');
      return `<w:tr>${cells}</w:tr>`;
    })
    .join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${borders}</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>${paragraph('')}`;
}

/** 块转 XML */
function renderBlock(block: DocxBlock): string {
  switch (block.type) {
    case 'heading':
      return paragraph(block.text, `Heading${block.level}`);
    case 'paragraph':
      return paragraph(block.text);
    case 'bullet':
      return block.items.map((item) => listParagraph(item, 1)).join('');
    case 'numbered':
      return block.items.map((item) => listParagraph(item, 2)).join('');
    case 'code':
      return paragraph(block.text, 'Code');
    case 'table':
      return table(block.rows, block.header ?? true);
    default:
      return '';
  }
}

/**
 * 生成 DOCX
 *
 * @param blocks 内容块
 * @param options 选项
 * @returns 文档字节
 */
export function buildDocx(blocks: readonly DocxBlock[], options: DocxOptions = {}): Buffer {
  const title = options.title ?? '文档';
  const author = options.author ?? 'yuan';
  const body = blocks.map(renderBlock).join('');
  const document = `${xmlDeclaration()}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}${DOCX_SECTION_PROPS}</w:body></w:document>`;

  return buildStoredZip([
    { path: '[Content_Types].xml', content: DOCX_CONTENT_TYPES },
    { path: '_rels/.rels', content: DOCX_ROOT_RELS },
    { path: 'word/document.xml', content: document },
    { path: 'word/_rels/document.xml.rels', content: DOCX_DOCUMENT_RELS },
    { path: 'word/styles.xml', content: DOCX_STYLES },
    { path: 'word/numbering.xml', content: DOCX_NUMBERING },
    { path: 'docProps/core.xml', content: docxCoreProps(title, author) },
    { path: 'docProps/app.xml', content: DOCX_APP_PROPS },
  ]);
}
