/**
 * documentConvertCore — 统一文档转 Markdown 分派核心
 *
 * 口径：
 * - 按扩展名分派到注入的转换器，缺失依赖由转换器给出明确错误；
 * - 纯函数负责格式识别、Markdown 表格渲染与 XML 文本清洗，便于单测替身注入；
 * - 统一返回 markdown + 格式 + 错误，不抛异常到调用方。
 */

/** 支持的文档格式 */
export type DocumentFormat = 'pdf' | 'docx' | 'pptx' | 'epub' | 'xlsx';

/** 格式到扩展名映射 */
const EXTENSION_FORMAT: Readonly<Record<string, DocumentFormat>> = {
  '.pdf': 'pdf',
  '.docx': 'docx',
  '.pptx': 'pptx',
  '.epub': 'epub',
  '.xlsx': 'xlsx',
  '.xls': 'xlsx',
};

/** 转换器注入契约 */
export interface DocumentConvertLoaders {
  /** PDF 转 Markdown */
  convertPdf(filePath: string): Promise<string>;
  /** DOCX 转 Markdown */
  convertDocx(filePath: string): Promise<string>;
  /** PPTX 转 Markdown */
  convertPptx(filePath: string): Promise<string>;
  /** EPUB 转 Markdown */
  convertEpub(filePath: string): Promise<string>;
  /** XLSX 转 Markdown */
  convertXlsx(filePath: string): Promise<string>;
}

/** 转换结论 */
export interface DocumentConvertResult {
  /** 是否成功 */
  ok: boolean;
  /** 输出 Markdown */
  markdown: string;
  /** 识别到的格式 */
  format: DocumentFormat | null;
  /** 错误信息 */
  error?: string;
}

/** 由文件路径识别格式（小写扩展名） */
export function detectDocumentFormat(filePath: string): DocumentFormat | null {
  const index = filePath.lastIndexOf('.');
  if (index < 0) {
    return null;
  }
  return EXTENSION_FORMAT[filePath.slice(index).toLowerCase()] ?? null;
}

/** 是否受支持的文档格式 */
export function isSupportedDocument(filePath: string): boolean {
  return detectDocumentFormat(filePath) !== null;
}

/** 解码 XML/HTML 常见实体 */
export function decodeXmlEntities(text: string): string {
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

/** 转义 Markdown 表格单元格（竖线与换行） */
export function escapeMarkdownCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

/** 渲染 Markdown 表格（首行为表头） */
export function renderMarkdownTable(rows: readonly (readonly unknown[])[]): string {
  if (rows.length === 0) {
    return '';
  }
  const header = rows[0].map(escapeMarkdownCell);
  const body = rows.slice(1);
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
  ];
  for (const row of body) {
    const cells = header.map((_, index) => escapeMarkdownCell(row[index]));
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}

/** 从 PPTX/EPUB XML 中按正则提取文本节点 */
export function extractXmlTextNodes(xml: string, tagPattern: string): string[] {
  const regex = new RegExp(`<${tagPattern}[^>]*>([\\s\\S]*?)</${tagPattern}>`, 'gi');
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const text = decodeXmlEntities(match[1].replace(/<[^>]+>/g, '')).trim();
    if (text) {
      out.push(text);
    }
  }
  return out;
}

/** 统一转换入口（按扩展名分派；不支持格式明确报错） */
export async function convertDocumentToMarkdown(params: {
  filePath: string;
  loaders: DocumentConvertLoaders;
}): Promise<DocumentConvertResult> {
  const format = detectDocumentFormat(params.filePath);
  if (!format) {
    return {
      ok: false,
      markdown: '',
      format: null,
      error: `不支持的文档格式：${params.filePath}`,
    };
  }
  try {
    const markdown = await (() => {
      switch (format) {
        case 'pdf':
          return params.loaders.convertPdf(params.filePath);
        case 'docx':
          return params.loaders.convertDocx(params.filePath);
        case 'pptx':
          return params.loaders.convertPptx(params.filePath);
        case 'epub':
          return params.loaders.convertEpub(params.filePath);
        case 'xlsx':
          return params.loaders.convertXlsx(params.filePath);
        default:
          return Promise.reject(new Error(`未实现的格式：${format}`));
      }
    })();
    return { ok: true, markdown, format };
  } catch (error) {
    return {
      ok: false,
      markdown: '',
      format,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
