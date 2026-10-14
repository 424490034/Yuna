/**
 * readIntegration — read_file 的结构摘要接线
 * 用 TS/JS 结构扫描（经内容寻址解析缓存复用）产出折叠摘要：函数体、类体、
 * 对象/数组字面量、长块注释与连续 import 段折叠为行区间；并支持定位某行所属的最内层语法块。
 */

import { parseCached } from './parseCache';
import {
  DEFAULT_MIN_BODY_LINES,
  DEFAULT_MIN_COMMENT_LINES,
  scanStructure,
  sourceLines,
  type LineSpan,
} from './astStructure';
import { resolveLanguage, summarizeCode } from './astSummary';

/** 摘要的展开目标行数（按结构层级逐步展开到该可见规模） */
const OUTLINE_UNFOLD_UNTIL = 240;

/** 结构跨度解析（与摘要共用同一缓存键，摘要与定位互相复用解析产物） */
function structureSpans(text: string, language: string): LineSpan[] {
  const key = `${language}#${DEFAULT_MIN_BODY_LINES}#${DEFAULT_MIN_COMMENT_LINES}`;
  // info parseCached(code, lang, parse)：content 作为 code 参与内容寻址哈希并喂给解析器，
  // info lang 仅为语言分区键（此前实参顺序倒置会让解析器拿到 key 字符串而非源码，缓存键也退化为同语言共用）
  return parseCached(text, key, (source) =>
    scanStructure(source, DEFAULT_MIN_BODY_LINES, DEFAULT_MIN_COMMENT_LINES),
  );
}

/**
 * 定位第 line 行所属的最内层可折叠语法块；不在任何块内（或语言不支持）返回 null
 */
export function locateStructureBlock(
  text: string,
  path: string,
  line: number,
): LineSpan | null {
  const language = resolveLanguage(undefined, path);
  if (language === null || text === '' || line < 1) {
    return null;
  }
  let innermost: LineSpan | null = null;
  for (const span of structureSpans(text, language)) {
    if (span.start <= line && line <= span.end) {
      if (innermost === null || span.end - span.start < innermost.end - innermost.start) {
        innermost = span;
      }
    }
  }
  return innermost;
}

/**
 * 生成结构摘要文本：保留片段带行号原文，折叠片段标注行区间；
 * anchorLine 给定时先报告该行所属语法块（按行定位）。
 * 语言不可解析或文件为空时返回 null，交由调用方回退既有读取路径。
 */
export function buildReadOutline(
  text: string,
  path: string,
  anchorLine?: number,
): string | null {
  if (text === '') {
    return null;
  }
  const summary = summarizeCode({ code: text, path, unfoldUntilLines: OUTLINE_UNFOLD_UNTIL });
  if (!summary.parsed) {
    return null;
  }
  const lines = sourceLines(text);
  const out: string[] = [];
  if (anchorLine !== undefined && anchorLine >= 1) {
    const block = locateStructureBlock(text, path, anchorLine);
    out.push(
      block
        ? `[structure] line ${anchorLine} is inside block ${block.start}-${block.end}`
        : `[structure] line ${anchorLine} is outside any foldable block`,
    );
  }
  for (const segment of summary.segments) {
    if (segment.kind === 'elided') {
      const count = segment.endLine - segment.startLine + 1;
      out.push(`  … lines ${segment.startLine}-${segment.endLine} elided (${count} lines)`);
      continue;
    }
    for (let line = segment.startLine; line <= segment.endLine; line += 1) {
      out.push(`${String(line).padStart(6, ' ')}|${lines[line - 1] ?? ''}`);
    }
  }
  const folded = summary.segments.filter((segment) => segment.kind === 'elided').length;
  out.push(
    `[outline] ${summary.totalLines} lines, ${folded} folded block${folded === 1 ? '' : 's'} ` +
      `(${summary.language ?? 'unknown'})`,
  );
  return out.join('\n');
}
