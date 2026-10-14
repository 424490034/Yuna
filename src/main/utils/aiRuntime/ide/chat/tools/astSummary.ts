/**
 * astSummary — 结构化源码摘要（TS/JS 子集）
 * 初始把每个可折叠区间的「内部行」折叠起来，再按目标可见行数做广度优先逐层展开：
 * 某步展开会把可见行数推过硬上限时**回滚该步**，保留其折叠态并继续处理队列中的兄弟节点
 * （单个超大不可展开的叶子不再拖垮整趟展开）。结构扫描产物经内容寻址解析缓存复用。
 */

import {
  DEFAULT_MIN_BODY_LINES,
  DEFAULT_MIN_COMMENT_LINES,
  scanStructure,
  sourceLines,
  type LineSpan,
} from './astStructure';
import { parseCached } from './parseCache';

/** 摘要选项 */
export interface SummaryOptions {
  code: string;
  /** 语言别名（ts/typescript/js/javascript/json） */
  lang?: string;
  /** 用于按扩展名推断语言的路径 */
  path?: string;
  /** 折叠体/字面量前的最小总行数 */
  minBodyLines?: number;
  /** 折叠多行块注释前的最小总行数 */
  minCommentLines?: number;
  /** BFS 展开的目标可见行数；0/未设为仅保留最外层折叠 */
  unfoldUntilLines?: number;
  /** BFS 展开的硬上限，默认 unfoldUntilLines*2 */
  unfoldLimitLines?: number;
}

/** 摘要片段 */
export interface SummarySegment {
  kind: 'kept' | 'elided';
  startLine: number;
  endLine: number;
  /** kept 片段的原文；elided 片段缺省 */
  text?: string;
}

/** 摘要结果 */
export interface SummaryResult {
  language: string | null;
  parsed: boolean;
  elided: boolean;
  totalLines: number;
  segments: SummarySegment[];
}

/** 展开森林中的一个节点（子树跨度必严格含于父节点） */
interface SpanNode {
  span: LineSpan;
  children: number[];
}

/** 折叠森林（arena + 根列表） */
interface ElidableForest {
  nodes: SpanNode[];
  roots: number[];
}

/** 行数 */
function spanLines(span: LineSpan): number {
  return Math.max(0, span.end - span.start + 1);
}

/** 由区间集合构建嵌套森林（按 start 升序、end 降序，栈维护包含关系） */
export function buildForest(spans: LineSpan[]): ElidableForest {
  const nodes: SpanNode[] = spans.map((span) => ({ span, children: [] }));
  const roots: number[] = [];
  const stack: number[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    while (stack.length > 0 && nodes[stack[stack.length - 1]].span.end < nodes[i].span.end) {
      stack.pop();
    }
    if (stack.length > 0) {
      nodes[stack[stack.length - 1]].children.push(i);
    } else {
      roots.push(i);
    }
    stack.push(i);
  }
  return { nodes, roots };
}

/** BFS 逐层展开，选择最终保持折叠的区间（超限即回滚该步） */
export function selectFoldedSpans(
  forest: ElidableForest,
  totalLines: number,
  unfoldUntil: number,
  unfoldLimit: number,
): LineSpan[] {
  const folded = new Set<number>(forest.roots);
  if (unfoldUntil <= 0 || folded.size === 0) {
    return [...folded].map((index) => forest.nodes[index].span);
  }
  let visible =
    totalLines - [...folded].reduce((sum, index) => sum + spanLines(forest.nodes[index].span), 0);
  const queue = [...forest.roots];
  while (queue.length > 0) {
    if (visible >= unfoldUntil) {
      break;
    }
    const index = queue.shift() as number;
    if (!folded.has(index)) {
      continue;
    }
    const node = forest.nodes[index];
    const childLineTotal = node.children.reduce(
      (sum, child) => sum + spanLines(forest.nodes[child].span),
      0,
    );
    // info 展开即用子节点替换父节点，可见增益为两者行数之差
    const revealed = Math.max(0, spanLines(node.span) - childLineTotal);
    if (visible + revealed > unfoldLimit) {
      // info 超限回滚该步：保持折叠，继续处理队列中的兄弟
      continue;
    }
    folded.delete(index);
    for (const child of node.children) {
      folded.add(child);
      queue.push(child);
    }
    visible += revealed;
  }
  return [...folded].map((index) => forest.nodes[index].span);
}

/** 归一化区间：排序并去掉被前区间完全覆盖者 */
function normalizeSpans(spans: LineSpan[]): LineSpan[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: LineSpan[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span.start >= last.start && span.end <= last.end) {
      continue;
    }
    out.push(span);
  }
  return out;
}

/** 由折叠区间与源码构建 kept/elided 片段序列 */
function buildSegments(source: string, totalLines: number, spans: LineSpan[]): SummarySegment[] {
  const lines = sourceLines(source);
  const segments: SummarySegment[] = [];
  let cursor = 1;
  for (const span of spans) {
    if (span.start > cursor) {
      segments.push({
        kind: 'kept',
        startLine: cursor,
        endLine: span.start - 1,
        text: lines.slice(cursor - 1, span.start - 1).join('\n'),
      });
    }
    segments.push({ kind: 'elided', startLine: span.start, endLine: span.end });
    cursor = span.end + 1;
  }
  if (cursor <= totalLines) {
    segments.push({
      kind: 'kept',
      startLine: cursor,
      endLine: totalLines,
      text: lines.slice(cursor - 1).join('\n'),
    });
  }
  return segments;
}

/** 按路径推断语言别名 */
export function resolveLanguage(lang: string | undefined, path: string | undefined): string | null {
  const explicit = lang?.trim();
  if (explicit) {
    return explicit;
  }
  const lower = path?.trim().toLowerCase() ?? '';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return 'javascript';
  }
  if (lower.endsWith('.json')) return 'json';
  return null;
}

/** 未解析结果（语言未知或空源码）：单段 kept，或空片段 */
function unparsedResult(language: string | null, source: string, totalLines: number): SummaryResult {
  return {
    language,
    parsed: false,
    elided: false,
    totalLines,
    segments:
      source === ''
        ? []
        : [{ kind: 'kept', startLine: 1, endLine: totalLines, text: source }],
  };
}

/**
 * 生成源码摘要。空串或未知语言返回未解析结果；其余按折叠森林 + BFS 展开产出片段序列。
 */
export function summarizeCode(options: SummaryOptions): SummaryResult {
  const source = options.code;
  const totalLines = sourceLines(source).length;
  const language = resolveLanguage(options.lang, options.path);
  if (source === '' || language === null) {
    return unparsedResult(language, source, totalLines);
  }
  const minBodyLines = Math.max(2, options.minBodyLines ?? DEFAULT_MIN_BODY_LINES);
  const minCommentLines = Math.max(4, options.minCommentLines ?? DEFAULT_MIN_COMMENT_LINES);
  const unfoldUntil = options.unfoldUntilLines ?? 0;
  const unfoldLimit = options.unfoldLimitLines ?? unfoldUntil * 2;
  const spans = parseCached(source, `${language}#${minBodyLines}#${minCommentLines}`, (text) =>
    scanStructure(text, minBodyLines, minCommentLines),
  );
  const forest = buildForest(spans);
  const folded = normalizeSpans(selectFoldedSpans(forest, totalLines, unfoldUntil, unfoldLimit));
  return {
    language,
    parsed: true,
    elided: folded.length > 0,
    totalLines,
    segments: buildSegments(source, totalLines, folded),
  };
}
