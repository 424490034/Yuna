/**
 * pdfMarkdownCore — PDF 文本转 Markdown 的纯核心。
 *
 * 按页读取视觉行，基于行文本模式识别标题 / 列表 / 段落 / 页码，
 * 输出带页分隔的 Markdown；结构化结果为空时回退到原始文本，
 * 字符预算沿用 PDF 抽取的既有上限。
 */

import { DEFAULT_PDF_LIMITS, type PdfTextValue } from './pdfTextCore';

/** 页分隔线 */
const PAGE_SEPARATOR = '\n\n---\n\n';

/** 页码行判定：纯数字、Page N、第 N 页、N/M 等常见形态 */
export function isPdfPageNumberLine(line: string): boolean {
  const text = line.trim();
  if (text.length === 0) {
    return false;
  }
  if (/^[-–—]?\s*\d{1,4}\s*[-–—]?$/.test(text)) {
    return true;
  }
  if (/^(?:page|p\.)\s*\d{1,4}$/i.test(text)) {
    return true;
  }
  if (/^第\s*\d{1,4}\s*页$/.test(text)) {
    return true;
  }
  return /^\d{1,4}\s*\/\s*\d{1,4}$/.test(text);
}

/** 列表项解析结果 */
export interface PdfListItem {
  /** Markdown 列表标记（有序保留原序号，无序统一为 -） */
  marker: string;
  /** 列表项正文 */
  content: string;
}

/** 解析列表行：项目符号 / 数字序号 / 中文括号序号；非列表返回 null */
export function parsePdfListLine(line: string): PdfListItem | null {
  const text = line.trim();
  const bullet = /^[-*+•·▪◦]\s+(.+)$/.exec(text);
  if (bullet) {
    return { marker: '-', content: bullet[1].trim() };
  }
  const ordered = /^(\d{1,3})[.)、．]\s+(.+)$/.exec(text);
  if (ordered) {
    return { marker: `${Number(ordered[1])}.`, content: ordered[2].trim() };
  }
  const cnOrdered = /^[（(]\s*(?:\d{1,3}|[一二三四五六七八九十]+)\s*[）)]\s*(.+)$/.exec(text);
  if (cnOrdered) {
    return { marker: '-', content: cnOrdered[1].trim() };
  }
  return null;
}

/** 标题行判定：显式 #、多级编号、章节模式、常见英文标题、全大写或中文枚举标题 */
export function isPdfHeadingLine(line: string): boolean {
  const text = line.trim();
  if (text.length === 0 || text.length > 80) {
    return false;
  }
  // 已是 Markdown 标题时直接保留
  if (/^#{1,6}\s+\S/.test(text)) {
    return true;
  }
  // 句末标点说明是正文句而非标题
  if (/[。．.，,、；;：:！!？?]$/.test(text)) {
    return false;
  }
  // 多级编号标题（如 1.2 / 2.3.1 后跟正文）
  if (/^\d+(?:\.\d+)+\s+\S/.test(text)) {
    return true;
  }
  // 中文章节标题（如 第一章 / 第 2 节）
  if (/^第\s*[一二三四五六七八九十百千万0-9]+\s*[章节篇部]/.test(text)) {
    return true;
  }
  // 中文枚举标题（如 一、概述）
  if (/^[一二三四五六七八九十]+[、.．]\s*\S/.test(text)) {
    return true;
  }
  // 中文常见章节名
  if (/^(?:前言|序言|目录|摘要|概述|背景|方法|结果|讨论|结论|总结|参考文献|附录|致谢)$/.test(text)) {
    return true;
  }
  // 英文常见章节名
  if (
    /^(?:abstract|introduction|conclusion|conclusions|references|appendix|summary|contents|table of contents|chapter|background|methods|results|discussion)\b/i.test(
      text,
    )
  ) {
    return true;
  }
  // 全大写短行（至少两个字母）
  const letters = text.replace(/[^A-Za-z]/g, '');
  return letters.length >= 2 && letters === letters.toUpperCase() && !/[a-z]/.test(text);
}

/** 判断字符是否为中日韩文字或全角标点 */
function isCjkChar(char: string): boolean {
  return /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(char);
}

/** 合并段落行：中文相邻不加空格，西文相邻补空格 */
function joinParagraphLines(lines: readonly string[]): string {
  let result = '';
  for (const line of lines) {
    if (result.length === 0) {
      result = line;
      continue;
    }
    const left = result.slice(-1);
    const right = line.slice(0, 1);
    result += isCjkChar(left) || isCjkChar(right) ? '' : ' ';
    result += line;
  }
  return result;
}

/** 标题行渲染为二级标题（保留已有的 # 前缀） */
function renderHeadingLine(line: string): string {
  return /^#{1,6}\s+\S/.test(line) ? line : `## ${line}`;
}

/**
 * 把一页的视觉行渲染为 Markdown。
 * 首页/末页的纯数字行视为页码并剔除，其余按标题、列表、段落归类后拼接。
 */
export function renderPdfPageLinesToMarkdown(lines: readonly string[]): string {
  const trimmed = lines.map((line) => line.replace(/[ \t]+/g, ' ').trim());
  const nonEmptyIndexes = trimmed
    .map((line, index) => (line.length > 0 ? index : -1))
    .filter((index) => index >= 0);
  const firstIndex = nonEmptyIndexes[0] ?? -1;
  const lastIndex = nonEmptyIndexes[nonEmptyIndexes.length - 1] ?? -1;
  const blocks: string[] = [];
  let paragraph: string[] = [];
  // 冲刷段落缓冲为单个段落块
  const flushParagraph = () => {
    if (paragraph.length === 0) {
      return;
    }
    blocks.push(joinParagraphLines(paragraph));
    paragraph = [];
  };
  trimmed.forEach((line, index) => {
    if (line.length === 0) {
      flushParagraph();
      return;
    }
    // 仅首末行的纯数字按页码剔除，避免误删正文中的数字
    if ((index === firstIndex || index === lastIndex) && isPdfPageNumberLine(line)) {
      flushParagraph();
      return;
    }
    const listItem = parsePdfListLine(line);
    if (listItem) {
      flushParagraph();
      blocks.push(`${listItem.marker} ${listItem.content}`);
      return;
    }
    if (isPdfHeadingLine(line)) {
      flushParagraph();
      blocks.push(renderHeadingLine(line));
      return;
    }
    paragraph.push(line);
  });
  flushParagraph();
  return blocks.join('\n\n');
}

/** PDF Markdown 渲染入参 */
export interface PdfMarkdownInput {
  /** 展示用来源名（通常是工作区相对路径） */
  sourceName: string;
  /** PDF 文本抽取结果 */
  value: PdfTextValue;
  /** 正文字符上限（缺省沿用 PDF 抽取预算） */
  maxChars?: number;
}

/** 把单行文本拆分为行数组（兼容没有 lines 的旧结果） */
function splitFallbackLines(text: string): string[] {
  return text.split(/\r?\n/);
}

/**
 * 渲染整篇 PDF Markdown。
 * 逐页输出页标记与结构化正文，页面间用水平分隔线；正文超过字符预算时截断并提示。
 */
export function renderPdfMarkdown(input: PdfMarkdownInput): string {
  const maxChars = Math.max(1, Math.floor(input.maxChars ?? DEFAULT_PDF_LIMITS.maxChars));
  const readPages = input.value.pages.length;
  const header = `PDF: ${input.sourceName} (${readPages}/${input.value.totalPages} pages)`;
  const renderedPages = input.value.pages.map((page) => {
    const lines =
      page.lines && page.lines.length > 0 ? page.lines : splitFallbackLines(page.text);
    return { pageNumber: page.pageNumber, body: renderPdfPageLinesToMarkdown(lines) };
  });
  // 任一页存在结构化正文时输出页标记；全部为空时回退到原始文本
  const hasBody = renderedPages.some((page) => page.body.length > 0);
  const rawBody = hasBody
    ? renderedPages
        .map((page) =>
          page.body.length > 0
            ? `<!-- page ${page.pageNumber} -->\n\n${page.body}`
            : `<!-- page ${page.pageNumber} -->`,
        )
        .join(PAGE_SEPARATOR)
    : input.value.text.trim();
  const truncatedChars = rawBody.length > maxChars;
  const body = truncatedChars ? rawBody.slice(0, maxChars) : rawBody;
  const notices: string[] = [];
  if (input.value.truncatedPages) {
    notices.push(`[仅读取前 ${readPages} 页，超出页数上限]`);
  }
  if (truncatedChars) {
    notices.push(`[文本已截断，仅展示前 ${body.length} 字符]`);
  }
  return [header, ...notices, body].filter((item) => item.length > 0).join('\n');
}
