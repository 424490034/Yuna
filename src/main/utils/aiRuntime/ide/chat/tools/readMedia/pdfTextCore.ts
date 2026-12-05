/**
 * pdfTextCore — PDF 文本抽取的类型、预算与渲染纯核心
 * 解析器通过可插拔接口注入：默认实现使用已安装的 pdfjs-dist，
 * 不可用时返回明确错误，不做伪文本输出。
 */

/** PDF 抽取预算 */
export interface PdfExtractionLimits {
  /** 最多读取页数 */
  maxPages: number;
  /** 输出字符上限 */
  maxChars: number;
}

/** 默认抽取预算 */
export const DEFAULT_PDF_LIMITS: PdfExtractionLimits = {
  maxPages: 500,
  maxChars: 50_000,
};

/** PDF 文件字节上限（避免一次读入过大文件） */
export const PDF_MAX_FILE_BYTES = 64 * 1024 * 1024;

/** 单页文本 */
export interface PdfPageText {
  /** 页码（1 起） */
  pageNumber: number;
  /** 该页文本（单行归一，兼容旧调用方） */
  text: string;
  /** 该页按视觉行拆分的文本（供 Markdown 结构识别；缺失时回退到 text） */
  lines?: string[];
}

/** PDF 抽取结果 */
export interface PdfTextValue {
  /** 已抽取页面 */
  pages: PdfPageText[];
  /** 文档总页数 */
  totalPages: number;
  /** 是否因页数上限截断 */
  truncatedPages: boolean;
  /** 拼接后的全文 */
  text: string;
  /** 是否因字符上限截断 */
  truncatedChars: boolean;
}

/** 解析器页面接口（最小使用面） */
export interface PdfParserPage {
  /** 读取页面文本内容 */
  getTextContent(): Promise<{ items: unknown[] }>;
}

/** 解析器文档接口（最小使用面） */
export interface PdfParserDocument {
  /** 总页数 */
  numPages: number;
  /** 取指定页 */
  getPage(pageNumber: number): Promise<PdfParserPage>;
  /** 释放文档资源 */
  destroy(): Promise<void>;
}

/** 文档来源（由服务层读取文件字节后注入，避免解析器自行处理路径） */
export interface PdfDocumentSource {
  /** PDF 字节内容 */
  data: Uint8Array;
  /** 是否启用系统字体 */
  useSystemFonts?: boolean;
  /** 是否允许 eval（默认关闭） */
  isEvalSupported?: boolean;
}

/** 解析器模块接口（最小使用面） */
export interface PdfParserModule {
  /** 全局 worker 配置 */
  GlobalWorkerOptions: { workerSrc: string };
  /** 打开文档 */
  getDocument(source: PdfDocumentSource): { promise: Promise<PdfParserDocument> };
}

/** 解析器加载器（可注入替身或返回 null 表示不可用） */
export type PdfParserLoader = () => Promise<PdfParserModule | null>;

/** 把一页的文本项归一为单行文本 */
export function normalizePdfPageItems(items: readonly unknown[]): string {
  const parts: string[] = [];
  for (const item of items) {
    if (typeof item === 'object' && item !== null && 'str' in item) {
      const value = (item as { str: unknown }).str;
      if (typeof value === 'string') {
        parts.push(value);
      }
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** 读取文本项的基线纵坐标（transform 第 6 位）；缺失时返回 null */
function readItemBaselineY(transform: unknown): number | null {
  if (!Array.isArray(transform) || transform.length < 6) {
    return null;
  }
  const baseline: unknown = transform[5];
  return typeof baseline === 'number' && Number.isFinite(baseline) ? baseline : null;
}

/** 判断字符是否为中日韩文字或全角标点 */
function isCjkTextChar(char: string): boolean {
  return /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(char);
}

/** 把一页的文本项归一为视觉行数组（按换行标记与纵坐标分组） */
export function normalizePdfPageLines(items: readonly unknown[]): string[] {
  const lines: string[] = [];
  let line = '';
  let hasContent = false;
  let bufferY: number | null = null;
  // 冲刷当前行：合并空白并丢弃空行
  const flush = () => {
    if (!hasContent) {
      return;
    }
    const text = line.replace(/[ \t]+/g, ' ').trim();
    if (text.length > 0) {
      lines.push(text);
    }
    line = '';
    hasContent = false;
    bufferY = null;
  };
  // 追加文本片段：逐字中文之间不补空格，其余片段之间补空格
  const append = (text: string) => {
    if (!hasContent) {
      line = text;
      hasContent = true;
      return;
    }
    const left = line.slice(-1);
    const right = text.slice(0, 1);
    const keepTight = text.length === 1 && isCjkTextChar(left) && isCjkTextChar(right);
    line += keepTight ? text : ` ${text}`;
  };
  for (const item of items) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as { str?: unknown; hasEOL?: unknown; transform?: unknown };
    const text = typeof record.str === 'string' ? record.str : '';
    const baseline = readItemBaselineY(record.transform);
    // 纵坐标跳变说明进入新的一行（容差 2 像素，避免同基线抖动被误拆）
    if (
      text.length > 0 &&
      bufferY !== null &&
      baseline !== null &&
      Math.abs(baseline - bufferY) > 2
    ) {
      flush();
    }
    if (text.length > 0) {
      append(text);
      if (baseline !== null) {
        bufferY = baseline;
      }
    }
    // 显式换行标记作为行结束信号
    if (record.hasEOL === true) {
      flush();
    }
  }
  flush();
  return lines;
}

/** 拼接页面文本并应用字符预算 */
export function buildPdfTextValue(input: {
  pages: readonly PdfPageText[];
  totalPages: number;
  truncatedPages: boolean;
  maxChars: number;
}): PdfTextValue {
  const sections = input.pages
    .filter((page) => page.text.length > 0)
    .map((page) => `--- page ${page.pageNumber} ---\n${page.text}`);
  const joined = sections.join('\n\n');
  const maxChars = Math.max(1, Math.floor(input.maxChars));
  const truncatedChars = joined.length > maxChars;
  return {
    pages: [...input.pages],
    totalPages: input.totalPages,
    truncatedPages: input.truncatedPages,
    text: truncatedChars ? joined.slice(0, maxChars) : joined,
    truncatedChars,
  };
}

/** 渲染 PDF 文本（附来源、页数与截断说明） */
export function renderPdfText(input: { sourceName: string; value: PdfTextValue }): string {
  const readPages = input.value.pages.length;
  const header = `PDF: ${input.sourceName} (${readPages}/${input.value.totalPages} pages)`;
  const notices: string[] = [];
  if (input.value.truncatedPages) {
    notices.push(`[仅读取前 ${readPages} 页，超出页数上限]`);
  }
  if (input.value.truncatedChars) {
    notices.push(`[文本已截断，仅展示前 ${input.value.text.length} 字符]`);
  }
  return [header, ...notices, input.value.text].filter((item) => item.length > 0).join('\n');
}
