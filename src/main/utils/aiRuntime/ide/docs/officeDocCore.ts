/**
 * officeDocCore — Office 文档抽取的纯核心。
 *
 * 负责格式识别、DOCX 表格 HTML 归一与 PPTX 幻灯片解析；
 * 不执行文件系统或解压 IO，便于单测。
 */

/** Office 文档格式 */
export type OfficeFormat = 'docx' | 'xlsx' | 'pptx';

/** 扩展名到格式映射 */
const OFFICE_EXTENSIONS: Readonly<Record<string, OfficeFormat>> = {
  '.docx': 'docx',
  '.xlsx': 'xlsx',
  '.pptx': 'pptx',
};

/** 按扩展名识别 Office 格式 */
export function detectOfficeFormat(filePath: string): OfficeFormat | null {
  const index = filePath.lastIndexOf('.');
  if (index < 0) {
    return null;
  }
  return OFFICE_EXTENSIONS[filePath.slice(index).toLowerCase()] ?? null;
}

/** 解码常见 HTML/XML 实体 */
export function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");
}

/** 清洗单元格文本 */
function normalizeCell(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** 渲染 Markdown 表格；无有效行时返回空串 */
export function renderMarkdownTable(rows: readonly (readonly unknown[])[]): string {
  if (rows.length === 0) {
    return '';
  }
  const matrix = rows.map((row) =>
    row.map((cell) => normalizeCell(String(cell ?? '')).replace(/\|/g, '\\|')),
  );
  const columnCount = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  if (columnCount === 0) {
    return '';
  }
  const normalized = matrix.map((row) => {
    const copy = [...row];
    while (copy.length < columnCount) {
      copy.push('');
    }
    return copy;
  });
  const [header, ...body] = normalized;
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
  ];
  for (const row of body) {
    lines.push(`| ${row.join(' | ')} |`);
  }
  return lines.join('\n');
}

/** 把 HTML 表格块转换为 Markdown 表格 */
function convertTableHtml(tableHtml: string): string {
  const rows: string[][] = [];
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
    const cells: string[] = [];
    const cellRegex = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      cells.push(normalizeCell(cellMatch[1]));
    }
    if (cells.length > 0) {
      rows.push(cells);
    }
  }
  return renderMarkdownTable(rows);
}

/** 把 DOCX 生成的 HTML 表格转为 Markdown，其余标签留给 Markdown 转换器 */
export function normalizeDocxTablesHtml(html: string): string {
  return html.replace(/<table\b[\s\S]*?<\/table>/gi, (tableHtml) => {
    const table = convertTableHtml(tableHtml);
    return table ? `\n\n${table}\n\n` : '';
  });
}

/** 抽取 XML 中所有 `a:t` 文本 */
function extractTextNodes(xml: string): string[] {
  const texts: string[] = [];
  const regex = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const text = decodeEntities(match[1]).trim();
    if (text) {
      texts.push(text);
    }
  }
  return texts;
}

/** 抽取 XML 中的表格并渲染为 Markdown */
function extractTables(xml: string): string[] {
  const tables: string[] = [];
  const tableRegex = /<a:tbl>([\s\S]*?)<\/a:tbl>/gi;
  let tableMatch: RegExpExecArray | null;
  while ((tableMatch = tableRegex.exec(xml)) !== null) {
    const rows: string[][] = [];
    const rowRegex = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRegex.exec(tableMatch[1])) !== null) {
      const cells: string[] = [];
      const cellRegex = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
        cells.push(extractTextNodes(cellMatch[1]).join(' '));
      }
      rows.push(cells);
    }
    const table = renderMarkdownTable(rows);
    if (table) {
      tables.push(table);
    }
  }
  return tables;
}

/** 幻灯片解析结果 */
export interface PptxSlideContent {
  /** 形状文本 */
  texts: string[];
  /** Markdown 表格 */
  tables: string[];
  /** 备注文本 */
  notes: string[];
}

/** 解析单页幻灯片与备注 */
export function parsePptxSlide(slideXml: string, notesXml?: string): PptxSlideContent {
  return {
    texts: extractTextNodes(slideXml.replace(/<a:tbl>[\s\S]*?<\/a:tbl>/gi, '')),
    tables: extractTables(slideXml),
    notes: notesXml ? extractTextNodes(notesXml) : [],
  };
}

/** 从 presentation 关系解析幻灯片顺序；缺失时回退编号排序 */
export function parsePptxPresentation(
  presentationXml: string,
  relsXml: string,
  members: readonly string[] = [],
): string[] {
  const targets = new Map<string, string>();
  const relRegex = /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/gi;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    targets.set(relMatch[1], relMatch[2]);
  }
  const paths: string[] = [];
  const slideRegex = /<p:sldId\b[^>]*r:id="([^"]+)"/gi;
  let slideMatch: RegExpExecArray | null;
  while ((slideMatch = slideRegex.exec(presentationXml)) !== null) {
    const target = targets.get(slideMatch[1]);
    if (target) {
      paths.push(target.startsWith('/') ? target.slice(1) : `ppt/${target}`);
    }
  }
  if (paths.length > 0) {
    return paths;
  }
  return [...members]
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((left, right) => slideNumber(left) - slideNumber(right));
}

/** 取幻灯片编号 */
function slideNumber(name: string): number {
  return Number(/slide(\d+)\.xml$/.exec(name)?.[1] ?? 0);
}
