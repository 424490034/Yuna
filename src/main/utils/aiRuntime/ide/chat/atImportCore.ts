/**
 * atImportCore — 规则文件内 @path 引用语法解析纯核心（洋葱圈 Core 层）
 * 语义：@ 位于行首或空白后视为引用 token（带引号路径支持空格、裸路径支持 \ 转义空格）；
 * fence 代码块与行内代码内不算引用；裸路径尾部标点不参与路径。
 * 展开执行（递归内联/环路防护/缺失占位/超限截断）见 atImportExpandCore。
 */

/** 裸路径首字符（路径形态才可成引用，防 user@host、@@ 误判） */
const PATH_FIRST_RE = /[./~A-Za-z0-9_-]/;

/** 裸路径尾部标点（结尾锚定剥离，@a.md 的 .md 不受影响） */
const TRAILING_PUNCT_RE = /[.,;:!?)\]}"']+$/;

/** fence 围栏行（行首空白后 ≥3 个反引号或波浪线） */
const FENCE_RE = /^[ \t]*([`~]{3,})/;

/** 行内引用（start/end 为行内偏移，end 为 exclusive） */
export interface LineRef {
  /** @ 起始行内偏移 */
  start: number;
  /** 引用 token 结束行内偏移（exclusive） */
  end: number;
  /** 解析后的目标路径（引号已剥、\ 转义空格已还原） */
  importPath: string;
}

/** 行内代码奇偶扫描：pos 之前反引号按游程配对，奇数游程后视为处于 code span */
export function isInsideInlineCode(line: string, pos: number): boolean {
  let inSpan = false;
  let i = 0;
  while (i < pos && i < line.length) {
    if (line[i] === '`') {
      while (i < line.length && line[i] === '`') {
        i += 1;
      }
      inSpan = !inSpan;
    } else {
      i += 1;
    }
  }
  return inSpan;
}

/** 自 @ 位解析引用 token：带引号路径（含空格）或裸路径（\ 转义空格 + 尾标点剥离） */
export function parseRefAt(line: string, at: number): LineRef | null {
  const quote = line[at + 1];
  if (quote === '"' || quote === "'") {
    const close = line.indexOf(quote, at + 2);
    // info 引号未闭合不成引用（保守保留原文）
    if (close < 0) {
      return null;
    }
    const inner = line.slice(at + 2, close);
    return inner ? { start: at, end: close + 1, importPath: inner } : null;
  }
  if (!quote || !PATH_FIRST_RE.test(quote)) {
    return null;
  }
  let j = at + 1;
  while (j < line.length) {
    // info \ 转义空格属路径内部，其余空白结束路径
    if (line[j] === '\\' && line[j + 1] === ' ') {
      j += 2;
      continue;
    }
    if (/\s/.test(line[j])) {
      break;
    }
    j += 1;
  }
  const token = line.slice(at + 1, j).replace(TRAILING_PUNCT_RE, '');
  // info 尾标点剥离后为空不成引用
  if (!token) {
    return null;
  }
  return { start: at, end: at + 1 + token.length, importPath: token.replace(/\\ /g, ' ') };
}

/** 扫描单行引用（行首/空白后 @ 才成引用；行内 code span 内剔除） */
export function collectLineRefs(line: string): LineRef[] {
  if (!line.includes('@')) {
    return [];
  }
  const refs: LineRef[] = [];
  let i = 0;
  while (i < line.length) {
    const atBoundary = i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t';
    if (line[i] === '@' && atBoundary) {
      const ref = parseRefAt(line, i);
      if (ref && !isInsideInlineCode(line, i)) {
        refs.push(ref);
        i = ref.end;
        continue;
      }
    }
    i += 1;
  }
  return refs;
}

/** fence 分段（fenced 段整段保留不展开；各段顺序拼接与输入逐字节一致） */
export function splitFenceSegments(content: string): Array<{ fenced: boolean; text: string }> {
  const lines = content.split('\n');
  const segments: Array<{ fenced: boolean; lines: string[] }> = [];
  let buf: string[] = [];
  let fenced = false;
  let fenceChar = '';
  let fenceLen = 0;
  const flush = (): void => {
    if (buf.length > 0) {
      segments.push({ fenced, lines: buf });
      buf = [];
    }
  };
  for (const line of lines) {
    const marks = FENCE_RE.exec(line)?.[1] ?? '';
    if (!fenced && marks) {
      flush();
      fenced = true;
      fenceChar = marks[0];
      fenceLen = marks.length;
      buf.push(line);
    } else if (fenced && marks && marks[0] === fenceChar && marks.length >= fenceLen) {
      buf.push(line);
      flush();
      fenced = false;
      fenceChar = '';
      fenceLen = 0;
    } else {
      buf.push(line);
    }
  }
  flush();
  // info 还原换行结构：段内行以 \n 连接，段间补回被 split 消耗的 \n（末段除外）
  return segments.map((seg, idx) => ({
    fenced: seg.fenced,
    text: seg.lines.join('\n') + (idx < segments.length - 1 ? '\n' : ''),
  }));
}

/**
 * 收集内容中的 @ 引用路径（按出现顺序去重；fence/行内代码内不算引用）
 * @param content 待扫描文本
 * @returns 引用路径列表（无引用返回空数组）
 */
export function collectAtImportRefs(content: string): string[] {
  if (!content.includes('@')) {
    return [];
  }
  const order: string[] = [];
  const seen = new Set<string>();
  for (const seg of splitFenceSegments(content)) {
    if (seg.fenced) {
      continue;
    }
    for (const line of seg.text.split('\n')) {
      for (const ref of collectLineRefs(line)) {
        if (!seen.has(ref.importPath)) {
          seen.add(ref.importPath);
          order.push(ref.importPath);
        }
      }
    }
  }
  return order;
}
