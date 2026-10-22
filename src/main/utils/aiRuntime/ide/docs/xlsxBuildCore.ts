/**
 * XLSX 表格生成
 *
 * 口径：
 * - 单元格支持字符串（内联字符串）、数字、布尔与空值；
 * - 表头行可选加粗并冻结首行，列宽按显式配置写入；
 * - 工作表名按 Excel 约束清洗并去重，至少保留一张表。
 */

import { buildStoredZip } from './zipStoreCore';
import { escapeXml, xmlDeclaration } from './ooxmlXmlCore';
import {
  XLSX_APP_PROPS,
  XLSX_ROOT_RELS,
  XLSX_STYLES,
  xlsxContentTypes,
  xlsxCoreProps,
  xlsxWorkbook,
  xlsxWorkbookRels,
} from './xlsxPartsCore';

/** 单元格值 */
export type XlsxCellValue = string | number | boolean | null | undefined;

/** 工作表 */
export interface XlsxSheet {
  /** 表名 */
  name: string;
  /** 行数据 */
  rows: readonly (readonly XlsxCellValue[])[];
  /** 首行是否表头 */
  header?: boolean;
  /** 列宽（字符数） */
  columnWidths?: readonly number[];
}

/** 生成选项 */
export interface XlsxOptions {
  /** 标题（写入属性） */
  title?: string;
  /** 作者 */
  author?: string;
}

/** 列号转字母 */
export function columnLetter(index: number): string {
  let value = index + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

/** 清洗表名 */
function sanitizeSheetName(name: string, index: number, used: Set<string>): string {
  const cleaned = name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31);
  let candidate = cleaned.length > 0 ? cleaned : `Sheet${index + 1}`;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tail = ` (${suffix})`;
    candidate = `${candidate.slice(0, 31 - tail.length)}${tail}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/** 单元格 XML */
function cellXml(reference: string, value: XlsxCellValue, styleIndex: number): string {
  const style = styleIndex > 0 ? ` s="${styleIndex}"` : '';
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    return `<c r="${reference}"${style}><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${reference}" t="b"${style}><v>${value ? 1 : 0}</v></c>`;
  }
  return `<c r="${reference}" t="inlineStr"${style}><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

/** 工作表 XML */
function sheetXml(sheet: XlsxSheet): string {
  const rows = sheet.rows;
  const columnCount = Math.max(0, ...rows.map((row) => row.length));
  const lastColumn = columnCount > 0 ? columnLetter(columnCount - 1) : 'A';
  const dimension = `A1:${lastColumn}${Math.max(1, rows.length)}`;

  const columns =
    sheet.columnWidths && sheet.columnWidths.length > 0
      ? `<cols>${sheet.columnWidths
          .map(
            (width, index) =>
              `<col min="${index + 1}" max="${index + 1}" width="${Math.max(1, width)}" customWidth="1"/>`,
          )
          .join('')}</cols>`
      : '';

  const sheetData = rows
    .map((row, rowIndex) => {
      const isHeader = sheet.header === true && rowIndex === 0;
      const cells = row
        .map((value, columnIndex) => cellXml(`${columnLetter(columnIndex)}${rowIndex + 1}`, value, isHeader ? 1 : 0))
        .join('');
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join('');

  const freeze =
    sheet.header === true && rows.length > 1
      ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
      : '';

  return `${xmlDeclaration()}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="${dimension}"/><sheetViews><sheetView workbookViewId="0">${freeze}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${columns}<sheetData>${sheetData}</sheetData></worksheet>`;
}

/**
 * 生成 XLSX
 *
 * @param sheets 工作表
 * @param options 选项
 * @returns 表格字节
 */
export function buildXlsx(sheets: readonly XlsxSheet[], options: XlsxOptions = {}): Buffer {
  if (sheets.length === 0) throw new Error('至少需要一张工作表');
  const used = new Set<string>();
  const normalized = sheets.map((sheet, index) => ({
    ...sheet,
    name: sanitizeSheetName(sheet.name, index, used),
  }));
  const title = options.title ?? '表格';
  const author = options.author ?? 'yuan';

  const entries = [
    { path: '[Content_Types].xml', content: xlsxContentTypes(normalized.length) },
    { path: '_rels/.rels', content: XLSX_ROOT_RELS },
    { path: 'xl/workbook.xml', content: xlsxWorkbook(normalized.map((sheet) => sheet.name)) },
    { path: 'xl/_rels/workbook.xml.rels', content: xlsxWorkbookRels(normalized.length) },
    { path: 'xl/styles.xml', content: XLSX_STYLES },
    ...normalized.map((sheet, index) => ({ path: `xl/worksheets/sheet${index + 1}.xml`, content: sheetXml(sheet) })),
    { path: 'docProps/core.xml', content: xlsxCoreProps(title, author) },
    { path: 'docProps/app.xml', content: XLSX_APP_PROPS },
  ];

  return buildStoredZip(entries);
}
