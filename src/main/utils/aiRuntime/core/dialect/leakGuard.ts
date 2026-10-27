/**
 * 协议泄漏守卫
 *
 * 口径：
 * - 协议标记只应出现在「模型到工具的调用通道」，出现在用户可见文本里即为泄漏；
 * - 检出后做确定性修复：完整块整段移除，未闭合的尾部标记移除；
 * - 多个方言块与目录块可能互相包含，修复前先合并重叠区间，避免重复删除破坏正文。
 */
import { ALL_DIALECT_PROFILES, DIALECT_MARKERS } from './types';

/** 泄漏类型 */
export type LeakKind = 'tool-call-block' | 'catalog-block' | 'partial-marker';

/** 泄漏片段 */
export interface LeakSegment {
  /** 泄漏类型 */
  kind: LeakKind;
  /** 起始下标 */
  start: number;
  /** 结束下标 */
  end: number;
  /** 原始片段 */
  raw: string;
}

/** 原始区间（合并前） */
interface RawSegment {
  start: number;
  end: number;
  kind: LeakKind;
}

/** 收集指定开始/结束标记的区间 */
function collectPairs(
  text: string,
  open: string,
  close: string,
  kind: LeakKind,
  out: RawSegment[],
): void {
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf(open, cursor);
    if (start < 0) {
      return;
    }
    const closeIndex = text.indexOf(close, start + open.length);
    if (closeIndex < 0) {
      out.push({ start, end: text.length, kind: 'partial-marker' });
      return;
    }
    out.push({ start, end: closeIndex + close.length, kind });
    cursor = closeIndex + close.length;
  }
}

/** 合并重叠或相邻区间（按 start 升序；重叠时保留更早的 kind） */
function mergeSegments(segments: readonly RawSegment[]): RawSegment[] {
  if (segments.length === 0) {
    return [];
  }
  const sorted = [...segments].sort((left, right) => left.start - right.start || right.end - left.end);
  const merged: RawSegment[] = [];
  for (const segment of sorted) {
    const last = merged[merged.length - 1];
    if (last && segment.start <= last.end) {
      last.end = Math.max(last.end, segment.end);
      if (last.kind === 'partial-marker' && segment.kind !== 'partial-marker') {
        last.kind = segment.kind;
      }
      continue;
    }
    merged.push({ ...segment });
  }
  return merged;
}

/**
 * 检出文本中的协议泄漏
 *
 * @param text 可见文本
 * @returns 泄漏片段（按位置升序、区间互不重叠）
 */
export function findLeaks(text: string): LeakSegment[] {
  const raw: RawSegment[] = [];
  for (const profile of ALL_DIALECT_PROFILES) {
    collectPairs(text, profile.callOpen, profile.callClose, 'tool-call-block', raw);
    // info 区段包装标记对：无主区段同样按泄漏整段修复（deepseek/kimi 结构块）
    for (const [open, close] of profile.wrappers ?? []) {
      collectPairs(text, open, close, 'tool-call-block', raw);
    }
    // info 原生标记对：异构方言回落运行期的泄漏修复（不参与解码与半帧保留）
    for (const [open, close] of profile.leakMarkers ?? []) {
      collectPairs(text, open, close, 'tool-call-block', raw);
    }
  }
  collectPairs(text, DIALECT_MARKERS.catalogOpen, DIALECT_MARKERS.catalogClose, 'catalog-block', raw);
  return mergeSegments(raw).map((segment) => ({
    kind: segment.kind,
    start: segment.start,
    end: segment.end,
    raw: text.slice(segment.start, segment.end),
  }));
}

/** 修复结论 */
export interface LeakRepairResult {
  /** 修复后文本 */
  text: string;
  /** 是否发生修复 */
  repaired: boolean;
  /** 泄漏片段数 */
  leakCount: number;
}

/**
 * 修复协议泄漏
 *
 * @param text 可见文本
 * @returns 修复结论
 */
export function repairLeaks(text: string): LeakRepairResult {
  const leaks = findLeaks(text);
  if (leaks.length === 0) {
    return { text, repaired: false, leakCount: 0 };
  }
  let output = text;
  for (let index = leaks.length - 1; index >= 0; index -= 1) {
    const leak = leaks[index];
    output = `${output.slice(0, leak.start)}${output.slice(leak.end)}`;
  }
  return { text: output, repaired: true, leakCount: leaks.length };
}

/**
 * 判定文本是否含协议泄漏
 *
 * @param text 文本
 * @returns 是否含泄漏
 */
export function hasLeak(text: string): boolean {
  return findLeaks(text).length > 0;
}
