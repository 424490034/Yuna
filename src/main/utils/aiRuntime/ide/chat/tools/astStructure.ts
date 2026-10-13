/**
 * astStructure — TS/JS 子集的结构扫描（可折叠区间提取）
 * 单趟扫描（引号/注释感知）收集可折叠区间的「内部行」：
 * - 声明/字面量上下文的花括号体（函数体、类体、对象/数组字面量、控制块）；
 * - 行数达阈值的长块注释（折叠注释标记之间的正文行）；
 * - 连续 import 段（保留首尾两条，折叠中间）。
 * 产物为按源码顺序排列的 1 基闭区间行跨度。
 */

/** 折叠函数体/字面量的最小行数默认值 */
export const DEFAULT_MIN_BODY_LINES = 4;
/** 折叠多行块注释的最小行数默认值 */
export const DEFAULT_MIN_COMMENT_LINES = 6;

/** 1 基闭区间行跨度 */
export interface LineSpan {
  start: number;
  end: number;
}

/** 按行切分源码（空串 0 行，语义与逐行迭代一致） */
export function sourceLines(source: string): string[] {
  return source === '' ? [] : source.split('\n');
}

/** 判断 `{` 前文是否属于声明/字面量上下文（可折叠体） */
function isDeclContext(source: string, index: number): boolean {
  const before = source.slice(Math.max(0, index - 160), index).replace(/\s+$/, '');
  if (before === '') {
    return true;
  }
  if (/[)\]>]$/.test(before) || /[:=,]$/.test(before) || /=>$/.test(before)) {
    return true;
  }
  return /\b(class|interface|namespace|module|enum|type|function|else|try|do|switch|case)\b[^;{}]*$/.test(
    before,
  );
}

/** 扫描可折叠区间（体 / 块注释 / 连续 import 段） */
export function scanStructure(
  source: string,
  minBodyLines: number,
  minCommentLines: number,
): LineSpan[] {
  const spans: LineSpan[] = [];
  const braces: Array<{ char: string; line: number; decl: boolean }> = [];
  let line = 1;
  let i = 0;
  const push = (start: number, end: number): void => {
    if (start <= end) {
      spans.push({ start, end });
    }
  };
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    // info 行注释：跳到行尾
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    // info 块注释：折叠正文行（去掉开闭标记所在行）
    if (ch === '/' && source[i + 1] === '*') {
      const startLine = line;
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      if (line - startLine + 1 >= minCommentLines) {
        push(startLine + 1, line - 1);
      }
      continue;
    }
    // info 字符串/模板字面量：整体跳过（转义与换行计行）
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '\n') {
          line += 1;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '{' || ch === '[') {
      braces.push({ char: ch, line, decl: isDeclContext(source, i) });
      i += 1;
      continue;
    }
    if (ch === '}' || ch === ']') {
      const open = braces.pop();
      const matched = open && (open.char === '{') === (ch === '}');
      if (open && matched && open.decl && line - open.line + 1 >= minBodyLines) {
        push(open.line + 1, line - 1);
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  appendImportRunSpans(source, minBodyLines, push);
  return spans.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** 连续 import 段的中间行折叠（首尾两条保持可见） */
function appendImportRunSpans(
  source: string,
  minBodyLines: number,
  push: (start: number, end: number) => void,
): void {
  const lines = sourceLines(source);
  let runStart = -1;
  const flush = (from: number, to: number): void => {
    if (from >= 0 && to - from + 1 >= minBodyLines && to - from >= 2) {
      // info 1 基：首条 = from+1，末条 = to+1；折叠严格位于中间的 from+2 .. to
      push(from + 2, to);
    }
  };
  for (let at = 0; at < lines.length; at += 1) {
    if (/^\s*import\s/.test(lines[at])) {
      if (runStart < 0) {
        runStart = at;
      }
    } else {
      flush(runStart, at - 1);
      runStart = -1;
    }
  }
  flush(runStart, lines.length - 1);
}
