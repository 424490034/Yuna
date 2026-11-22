/**
 * 线性时间正则 · 字符集
 *
 * 提供内置字符类（数字/单词/空白/点号）、区间合并与大小写折叠匹配。
 * 统一按 UTF-16 码元处理，索引与原生 RegExp 的区间口径一致。
 */
import type { CharRange, CharSet } from './linearRegexpTypes';

/** 码元上界 */
export const MAX_CODE_UNIT = 0xffff;

/** 数字集合 */
export const DIGIT_SET: CharSet = { ranges: [{ from: 0x30, to: 0x39 }], negated: false };

/** 单词字符集合（字母、数字、下划线） */
export const WORD_SET: CharSet = {
  ranges: [
    { from: 0x30, to: 0x39 },
    { from: 0x41, to: 0x5a },
    { from: 0x61, to: 0x7a },
    { from: 0x5f, to: 0x5f },
  ],
  negated: false,
};

/** 空白集合（ECMAScript \s 口径） */
export const SPACE_SET: CharSet = {
  ranges: [
    { from: 0x09, to: 0x0d },
    { from: 0x20, to: 0x20 },
    { from: 0xa0, to: 0xa0 },
    { from: 0x1680, to: 0x1680 },
    { from: 0x2000, to: 0x200a },
    { from: 0x2028, to: 0x2029 },
    { from: 0x202f, to: 0x202f },
    { from: 0x205f, to: 0x205f },
    { from: 0x3000, to: 0x3000 },
    { from: 0xfeff, to: 0xfeff },
  ],
  negated: false,
};

/** 行终止符集合 */
const LINE_TERMINATOR_RANGES: readonly CharRange[] = [
  { from: 0x0a, to: 0x0a },
  { from: 0x0d, to: 0x0d },
  { from: 0x2028, to: 0x2029 },
];

/** 点号集合（默认不跨行终止符） */
export const DOT_SET: CharSet = { ranges: LINE_TERMINATOR_RANGES, negated: true };

/** 点号集合（dotAll） */
export const DOT_ALL_SET: CharSet = { ranges: [{ from: 0, to: MAX_CODE_UNIT }], negated: false };

/** 合并重叠/相邻区间 */
export function mergeRanges(ranges: readonly CharRange[]): CharRange[] {
  const sorted = [...ranges].sort((left, right) => left.from - right.from || left.to - right.to);
  const merged: CharRange[] = [];
  for (const range of sorted) {
    if (range.to < range.from) {
      continue;
    }
    const last = merged[merged.length - 1];
    if (last && range.from <= last.to + 1) {
      last.to = Math.max(last.to, range.to);
    } else {
      merged.push({ from: range.from, to: range.to });
    }
  }
  return merged;
}

/** 求区间在码元范围内的补集 */
export function complementRanges(ranges: readonly CharRange[]): CharRange[] {
  const merged = mergeRanges(ranges);
  const output: CharRange[] = [];
  let next = 0;
  for (const range of merged) {
    if (range.from > next) {
      output.push({ from: next, to: range.from - 1 });
    }
    next = Math.max(next, range.to + 1);
  }
  if (next <= MAX_CODE_UNIT) {
    output.push({ from: next, to: MAX_CODE_UNIT });
  }
  return output;
}

/** 把可能为反集的集合展开成正向区间 */
export function materializeRanges(set: CharSet): CharRange[] {
  return set.negated ? complementRanges(set.ranges) : mergeRanges(set.ranges);
}

/** 码元是否落在某个正向区间 */
function inRanges(ranges: readonly CharRange[], code: number): boolean {
  for (const range of ranges) {
    if (code >= range.from && code <= range.to) {
      return true;
    }
  }
  return false;
}

/** 码元大小写折叠后的候选码（无法折叠时返回原码） */
function foldCase(code: number, mode: 'lower' | 'upper'): number {
  const char = String.fromCharCode(code);
  const folded = mode === 'lower' ? char.toLowerCase() : char.toUpperCase();
  return folded.length === 1 ? folded.charCodeAt(0) : code;
}

/** 集合是否匹配某个码元（含忽略大小写） */
export function charsetContains(set: CharSet, code: number, ignoreCase: boolean): boolean {
  let hit = inRanges(set.ranges, code);
  if (!hit && ignoreCase) {
    const lower = foldCase(code, 'lower');
    const upper = foldCase(code, 'upper');
    hit = inRanges(set.ranges, lower) || inRanges(set.ranges, upper);
  }
  return set.negated ? !hit : hit;
}

/** 码元是否为单词字符 */
export function isWordCode(code: number): boolean {
  return inRanges(WORD_SET.ranges, code);
}

/** 码元是否为行终止符 */
export function isLineTerminator(code: number): boolean {
  return inRanges(LINE_TERMINATOR_RANGES, code);
}

/** 由转义字母取内置字符集（未命中返回 undefined） */
export function setFromEscape(letter: string): CharSet | undefined {
  switch (letter) {
    case 'd':
      return DIGIT_SET;
    case 'D':
      return { ranges: DIGIT_SET.ranges, negated: true };
    case 'w':
      return WORD_SET;
    case 'W':
      return { ranges: WORD_SET.ranges, negated: true };
    case 's':
      return SPACE_SET;
    case 'S':
      return { ranges: SPACE_SET.ranges, negated: true };
    default:
      return undefined;
  }
}
