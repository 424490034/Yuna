/**
 * Spotlight 源码片段核心：按查询词定位命中行，保留邻接上下文并合并重叠窗口。
 * 仅做纯计算；片段文本统一 LF，行号为真实 1 基行号。
 */

import { tokenizeQuery } from './spotlightScoreCore';
import type { SpotlightSourcePassage } from './spotlightTypes';

/** 片段构造选项 */
export interface SpotlightPassageOptions {
  /** 文件内容 */
  content: string;
  /** 查询串 */
  query: string;
  /** 命中行前后保留的上下文行数 */
  contextLines?: number;
  /** 单行最大字符数 */
  maxLineLength?: number;
  /** 片段最大行数 */
  maxLines?: number;
}

/** 默认上下文行数 */
const DEFAULT_CONTEXT_LINES = 2;

/** 默认单行最大字符数 */
const DEFAULT_MAX_LINE_LENGTH = 240;

/** 默认片段最大行数 */
const DEFAULT_MAX_LINES = 12;

/** 单行最大字符数下限 */
const MIN_LINE_LENGTH = 16;

/** 命中窗口 */
interface HitRange {
  /** 起始行下标（0 基，含） */
  start: number;
  /** 结束行下标（0 基，含） */
  end: number;
  /** 命中行下标（0 基，升序去重） */
  hits: number[];
}

/** 去重查询词 */
function uniqueTokens(query: string): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const token of tokenizeQuery(query)) {
    if (!seen.has(token)) {
      seen.add(token);
      tokens.push(token);
    }
  }
  return tokens;
}

/** 收敛整数下限 */
function clampInt(value: number | undefined, fallback: number, min: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.floor(value));
}

/** 拆分内容为行（统一 LF 并去掉末尾空行） */
function splitLines(content: string): string[] {
  const normalized = content.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/** 判断单行是否命中任一查询词 */
function isHitLine(line: string, tokens: readonly string[]): boolean {
  const lower = line.toLowerCase();
  return tokens.some((token) => lower.includes(token));
}

/**
 * 合并命中窗口：重叠或相邻的上下文窗口归为一簇，命中行升序去重。
 * @param hits 命中行下标
 * @param lineCount 总行数
 * @param contextLines 上下文行数
 * @returns 合并后的窗口列表
 */
function mergeRanges(hits: readonly number[], lineCount: number, contextLines: number): HitRange[] {
  const ranges: HitRange[] = [];
  for (const hit of hits) {
    const start = Math.max(0, hit - contextLines);
    const end = Math.min(lineCount - 1, hit + contextLines);
    const last = ranges[ranges.length - 1];
    // info 相邻或重叠窗口合并，避免上下文重复
    if (last && start <= last.end + 1) {
      last.end = Math.max(last.end, end);
      last.hits.push(hit);
      continue;
    }
    ranges.push({ start, end, hits: [hit] });
  }
  return ranges;
}

/** 选取命中最多的一簇（同分取最早） */
function pickBestRange(ranges: readonly HitRange[]): HitRange | null {
  let best: HitRange | null = null;
  for (const range of ranges) {
    if (!best || range.hits.length > best.hits.length) {
      best = range;
      continue;
    }
    if (range.hits.length === best.hits.length && range.start < best.start) {
      best = range;
    }
  }
  return best;
}

/** 按最大行数收敛窗口并保留命中行 */
function boundRange(range: HitRange, maxLines: number): HitRange {
  const span = range.end - range.start + 1;
  if (span <= maxLines) {
    return range;
  }
  const firstHit = range.hits[0] ?? range.start;
  const lastHit = range.hits[range.hits.length - 1] ?? range.start;
  const hitSpan = lastHit - firstHit + 1;
  let start: number;
  if (hitSpan >= maxLines) {
    start = firstHit;
  } else {
    const padding = maxLines - hitSpan;
    start = Math.max(range.start, firstHit - Math.floor(padding / 2));
  }
  start = Math.min(start, range.end - maxLines + 1);
  const end = start + maxLines - 1;
  return {
    start,
    end,
    hits: range.hits.filter((hit) => hit >= start && hit <= end),
  };
}

/** 裁剪超长行 */
function clipLine(line: string, maxLineLength: number): { text: string; clipped: boolean } {
  if (line.length <= maxLineLength) {
    return { text: line, clipped: false };
  }
  return { text: line.slice(0, maxLineLength), clipped: true };
}

/**
 * 构造源码片段。
 * @param options 片段选项
 * @returns 片段（无内容或无命中时为 null）
 */
export function buildSpotlightPassage(options: SpotlightPassageOptions): SpotlightSourcePassage | null {
  const tokens = uniqueTokens(options.query);
  if (tokens.length === 0) {
    return null;
  }
  const lines = splitLines(options.content);
  if (lines.length === 0) {
    return null;
  }
  const hits: number[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (isHitLine(lines[index] ?? '', tokens)) {
      hits.push(index);
    }
  }
  if (hits.length === 0) {
    return null;
  }
  const contextLines = clampInt(options.contextLines, DEFAULT_CONTEXT_LINES, 0);
  const maxLineLength = clampInt(options.maxLineLength, DEFAULT_MAX_LINE_LENGTH, MIN_LINE_LENGTH);
  const maxLines = clampInt(options.maxLines, DEFAULT_MAX_LINES, 1);
  const best = pickBestRange(mergeRanges(hits, lines.length, contextLines));
  if (!best) {
    return null;
  }
  const bounded = boundRange(best, maxLines);
  let clipped = false;
  const text = lines
    .slice(bounded.start, bounded.end + 1)
    .map((line) => {
      const result = clipLine(line, maxLineLength);
      clipped = clipped || result.clipped;
      return result.text;
    })
    .join('\n');
  return {
    startLine: bounded.start + 1,
    endLine: bounded.end + 1,
    text,
    hitLines: bounded.hits.map((hit) => hit + 1),
    clipped,
  };
}
