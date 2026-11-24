/**
 * toolOutputMetaCore — 工具输出截断的统一元数据纯核心（洋葱圈 Core 层）
 * ：为 head/tail/middle 三种截断方向生成结构化元数据
 * （保留/原始的字符数与行数、省略量）与统一格式的尾部提示，
 * 让模型可依据行号区间精确重读，替代各截断点各自为政的自由文案。
 */

/** 截断方向：head 保留前缀 / tail 保留后缀 / middle 首尾均保留省略中段 */
export type ToolOutputTruncateDirection = 'head' | 'tail' | 'middle';

/** 截断元数据（行号语义 1-based：keptLines 为保留的行数） */
export interface ToolOutputTruncateMeta {
  direction: ToolOutputTruncateDirection;
  keptChars: number;
  originalChars: number;
  omittedChars: number;
  originalLines: number;
  keptLines: number;
  /** middle 方向头段保留字符数（缺省时按 keptChars 汇总展示） */
  headChars?: number;
  /** middle 方向头段保留行数 */
  headLines?: number;
  /** middle 方向尾段保留字符数 */
  tailChars?: number;
  /** middle 方向尾段保留行数 */
  tailLines?: number;
}

/** 统计文本行数（按换行计数；空串计 0 行；线性扫描避免大结果切分分配） */
export function countLines(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  let lines = 1;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) {
      lines += 1;
    }
  }
  return lines;
}

/** 构建截断元数据（kept 为截断后实际保留的内容） */
export function buildTruncateMeta(args: {
  original: string;
  kept: string;
  direction: ToolOutputTruncateDirection;
  /** 调用方已单遍统计的原文行数（缺省时才扫描原文） */
  originalLines?: number;
}): ToolOutputTruncateMeta {
  const { original, kept, direction } = args;
  return {
    direction,
    keptChars: kept.length,
    originalChars: original.length,
    omittedChars: Math.max(0, original.length - kept.length),
    originalLines: args.originalLines ?? countLines(original),
    keptLines: countLines(kept),
  };
}

/**
 * 构建 middle 方向的截断元数据（头段、尾段分别记录字符与行数）。
 * 与 buildTruncateMeta 的汇总口径不同：头尾分离后提示才能给出准确的行号区间，
 * 让模型知道尾部告警（limit/parse error）已被保留。
 */
export function buildMiddleTruncateMeta(args: {
  original: string;
  head: string;
  tail: string;
  /** 调用方已单遍统计的原文行数（缺省时才扫描原文） */
  originalLines?: number;
}): ToolOutputTruncateMeta {
  const { original, head, tail } = args;
  const keptChars = head.length + tail.length;
  return {
    direction: 'middle',
    keptChars,
    originalChars: original.length,
    omittedChars: Math.max(0, original.length - keptChars),
    originalLines: args.originalLines ?? countLines(original),
    keptLines: countLines(head) + countLines(tail),
    headChars: head.length,
    headLines: countLines(head),
    tailChars: tail.length,
    tailLines: countLines(tail),
  };
}

/** 统一格式的截断提示（含方向、字符/行区间与重读指引） */
export function formatTruncateNotice(meta: ToolOutputTruncateMeta): string {
  if (meta.direction === 'head') {
    return `[output truncated: head kept — first ${meta.keptChars}/${meta.originalChars} chars (lines 1-${meta.keptLines} of ${meta.originalLines}); tail omitted — narrow the query or use offset to read further]`;
  }
  if (meta.direction === 'tail') {
    // info 尾方向起始行 = 总行数 - 保留行数 + 1（1-based 区间）
    const firstKeptLine = meta.originalLines - meta.keptLines + 1;
    return `[output truncated: tail kept — last ${meta.keptChars}/${meta.originalChars} chars (lines ${firstKeptLine}-${meta.originalLines} of ${meta.originalLines}); head omitted]`;
  }
  // info 头尾分离时给出两端行号区间；旧调用方未提供分离字段时回退汇总口径
  if (
    meta.headChars !== undefined &&
    meta.headLines !== undefined &&
    meta.tailChars !== undefined &&
    meta.tailLines !== undefined
  ) {
    const tailStart = Math.max(meta.headLines + 1, meta.originalLines - meta.tailLines + 1);
    return `[output truncated: middle omitted (${meta.omittedChars} chars); kept lines 1-${meta.headLines} and ${tailStart}-${meta.originalLines} of ${meta.originalLines}; full output saved to the path listed above]`;
  }
  return `[output truncated: middle omitted (${meta.omittedChars} chars); kept head+tail ${meta.keptChars}/${meta.originalChars} chars (lines 1-${meta.keptLines} of ${meta.originalLines})]`;
}

/**
 * 按方向截断并附统一元数据提示（未超上限返回 null 表示无需截断）
 * @returns body 为截断后正文，meta 为结构化元数据，notice 为统一提示（调用方自行拼接）
 */
export function truncateToolOutput(
  original: string,
  maxChars: number,
  direction: 'head' | 'tail',
): { body: string; meta: ToolOutputTruncateMeta; notice: string } | null {
  if (original.length <= maxChars) {
    return null;
  }
  const body =
    direction === 'head' ? original.slice(0, maxChars) : original.slice(-maxChars);
  const meta = buildTruncateMeta({ original, kept: body, direction });
  return { body, meta, notice: formatTruncateNotice(meta) };
}
