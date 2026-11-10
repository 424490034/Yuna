/**
 * docxMarkdownCore — 清洗后 Markdown 转文档块的纯核心（无 IO）。
 *
 * 解析标题/段落/列表/代码块/表格为结构化块，
 * 由 docxWriteCore 负责生成 docx；本模块可单测。
 */

/** 文档块 */
export type DocBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'numbered'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'table'; rows: string[][] };

/** 标题匹配 */
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;

/** 无序列表匹配 */
const BULLET_RE = /^\s{0,3}[-*+]\s+(.+)$/;

/** 有序列表匹配 */
const NUMBERED_RE = /^\s{0,3}(\d+)[.)]\s+(.+)$/;

/** 表格分隔行匹配（|---|:--:|） */
const TABLE_SEPARATOR_RE = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;

/** 是否为表格行 */
function isTableRow(line: string): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}

/** 拆分表格单元格 */
function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

/**
 * 解析 Markdown 为文档块序列。
 * 不支持内联加粗/链接的富文本映射（保持纯文本，避免改动内容）。
 */
export function parseMarkdownBlocks(markdown: string): DocBlock[] {
  const lines = (markdown ?? '').split(/\r?\n/);
  const blocks: DocBlock[] = [];
  let paragraph: string[] = [];
  let codeFence = false;
  let codeLines: string[] = [];

  /** 提交段落缓冲 */
  const flushParagraph = (): void => {
    const text = paragraph.join(' ').trim();
    if (text) {
      blocks.push({ kind: 'paragraph', text });
    }
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim().startsWith('```')) {
      if (codeFence) {
        blocks.push({ kind: 'code', text: codeLines.join('\n') });
        codeLines = [];
        codeFence = false;
      } else {
        flushParagraph();
        codeFence = true;
      }
      continue;
    }
    if (codeFence) {
      codeLines.push(line);
      continue;
    }
    // 表格：当前行与下一行分隔行匹配
    if (isTableRow(line) && index + 1 < lines.length && TABLE_SEPARATOR_RE.test(lines[index + 1])) {
      flushParagraph();
      const rows: string[][] = [splitTableCells(line)];
      index += 2;
      while (index < lines.length && isTableRow(lines[index])) {
        rows.push(splitTableCells(lines[index]));
        index += 1;
      }
      index -= 1;
      blocks.push({ kind: 'table', rows });
      continue;
    }
    const heading = HEADING_RE.exec(line);
    if (heading) {
      flushParagraph();
      blocks.push({
        kind: 'heading',
        level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        text: heading[2].trim(),
      });
      continue;
    }
    const bullet = BULLET_RE.exec(line);
    if (bullet) {
      flushParagraph();
      blocks.push({ kind: 'bullet', text: bullet[1].trim() });
      continue;
    }
    const numbered = NUMBERED_RE.exec(line);
    if (numbered) {
      flushParagraph();
      // info 保留原序号，避免重建 docx 时丢失编号
      blocks.push({ kind: 'numbered', text: `${numbered[1]}. ${numbered[2].trim()}` });
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    paragraph.push(line.trim());
  }
  if (codeFence && codeLines.length > 0) {
    blocks.push({ kind: 'code', text: codeLines.join('\n') });
  }
  flushParagraph();
  return blocks;
}
