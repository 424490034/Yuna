/**
 * 协议泄漏守卫
 *
 * 口径：
 * - 协议标记只应出现在「模型到工具的调用通道」，出现在用户可见文本里即为泄漏；
 * - 检出后做**确定性修复**：完整调用块整段移除；未闭合的尾部标记移除；
 * - 修复不改变其余文本（除块内内容外不做任何归一化）。
 */
import { DIALECT_MARKERS } from './types';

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

/**
 * 检出文本中的协议泄漏
 *
 * @param text 可见文本
 * @returns 泄漏片段（按位置升序）
 */
export function findLeaks(text: string): LeakSegment[] {
  const leaks: LeakSegment[] = [];

  // info 完整调用块
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf(DIALECT_MARKERS.callOpen, cursor);
    if (open < 0) {
      break;
    }
    const close = text.indexOf(DIALECT_MARKERS.callClose, open);
    if (close < 0) {
      leaks.push({ kind: 'partial-marker', start: open, end: text.length, raw: text.slice(open) });
      cursor = text.length;
      break;
    }
    const end = close + DIALECT_MARKERS.callClose.length;
    leaks.push({ kind: 'tool-call-block', start: open, end, raw: text.slice(open, end) });
    cursor = end;
  }

  // info 完整目录块
  cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf(DIALECT_MARKERS.catalogOpen, cursor);
    if (open < 0) {
      break;
    }
    const close = text.indexOf(DIALECT_MARKERS.catalogClose, open);
    const end = close < 0 ? text.length : close + DIALECT_MARKERS.catalogClose.length;
    leaks.push({
      kind: close < 0 ? 'partial-marker' : 'catalog-block',
      start: open,
      end,
      raw: text.slice(open, end),
    });
    cursor = end;
  }

  return leaks.sort((left, right) => left.start - right.start);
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
  // info 从后向前删除，避免下标漂移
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
