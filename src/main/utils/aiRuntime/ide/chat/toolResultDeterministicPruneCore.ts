/**
 * toolResultDeterministicPruneCore — 确定性工具结果中段裁剪纯核心（洋葱圈 Core 层）。
 *
 * 上下文治理的无模型第一档：工具结果正文超过字符阈值时保留头部与尾部，
 * 中段替换为固定标记。裁剪按 Unicode code point 切片，不会劈开代理对；
 * 结果长度严格回落到阈值内，重复调用天然幂等（已裁剪内容不再超阈值）。
 * 仅统计文本块，非文本块（图片/媒体引用）按原顺序完整保留。
 */

/** 固定中段裁剪标记（逐字节冻结，占位文本不得随原长度滚动） */
export const TOOL_RESULT_PRUNE_MARKER = '\n\n[... tool result middle pruned ...]\n\n';

/** 裁剪配置入参（全部可选，缺省取默认档） */
export interface ToolResultPruneConfig {
  /** 触发裁剪的文本总字符阈值（code point 计数） */
  thresholdChars?: number;
  /** 裁剪后保留的头部字符数 */
  headChars?: number;
  /** 裁剪后保留的尾部字符数 */
  tailChars?: number;
}

/** 校验并补齐后的裁剪配置 */
export interface ResolvedToolResultPruneConfig {
  thresholdChars: number;
  headChars: number;
  tailChars: number;
}

/** 默认裁剪档：8192 阈值 / 4096 头 / 1024 尾 */
export const TOOL_RESULT_PRUNE_DEFAULTS: Readonly<ResolvedToolResultPruneConfig> = Object.freeze({
  thresholdChars: 8192,
  headChars: 4096,
  tailChars: 1024,
});

/** 允许的配置键集合（未知键直接报错，避免静默忽略拼写错误） */
const CONFIG_KEYS: ReadonlySet<string> = new Set([
  'thresholdChars',
  'headChars',
  'tailChars',
]);

/** 可裁剪内容块形状（仅要求 type；文本块携带 text） */
export interface PrunableContentBlock {
  type: string;
  text?: string;
  [key: string]: unknown;
}

/** 裁剪结果（返回新数组与新文本块，不修改入参） */
export interface ToolResultPruneOutcome<T extends PrunableContentBlock = PrunableContentBlock> {
  /** 裁剪后的内容块数组 */
  blocks: T[];
  /** 裁剪前文本总字符数（code point） */
  charsBefore: number;
  /** 裁剪后文本总字符数（code point） */
  charsAfter: number;
}

/** 统计文本的 Unicode code point 数量（不拆代理对） */
export function codePointLength(text: string): number {
  return Array.from(text).length;
}

/** 校验正整数配置项 */
function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`ToolResultPruneConfig: ${name} (${value}) must be a positive integer`);
  }
}

/** 校验非负整数配置项 */
function assertNonNegativeInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`ToolResultPruneConfig: ${name} (${value}) must be a non-negative integer`);
  }
}

/** 解析并校验裁剪配置（未知键/非法值/头尾标记超阈值均抛错） */
export function resolveToolResultPruneConfig(
  config: ToolResultPruneConfig = {},
): ResolvedToolResultPruneConfig {
  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.has(key)) {
      throw new Error(
        `ToolResultPruneConfig: unknown key "${key}" (allowed: thresholdChars, headChars, tailChars)`,
      );
    }
  }
  const resolved: ResolvedToolResultPruneConfig = {
    thresholdChars: config.thresholdChars ?? TOOL_RESULT_PRUNE_DEFAULTS.thresholdChars,
    headChars: config.headChars ?? TOOL_RESULT_PRUNE_DEFAULTS.headChars,
    tailChars: config.tailChars ?? TOOL_RESULT_PRUNE_DEFAULTS.tailChars,
  };
  assertPositiveInteger('thresholdChars', resolved.thresholdChars);
  assertNonNegativeInteger('headChars', resolved.headChars);
  assertNonNegativeInteger('tailChars', resolved.tailChars);
  const emittedChars =
    resolved.headChars +
    codePointLength(TOOL_RESULT_PRUNE_MARKER) +
    resolved.tailChars;
  if (emittedChars > resolved.thresholdChars) {
    throw new Error(
      `ToolResultPruneConfig: headChars + marker + tailChars (${emittedChars}) ` +
        `must be at most thresholdChars (${resolved.thresholdChars})`,
    );
  }
  return resolved;
}

/** 统计内容块数组中全部文本块的 code point 总字符数（非文本块计 0） */
export function measureToolResultTextChars(
  blocks: readonly PrunableContentBlock[],
): number {
  let chars = 0;
  for (const block of blocks) {
    if (block.type === 'text' && typeof block.text === 'string') {
      chars += codePointLength(block.text);
    }
  }
  return chars;
}

/**
 * 对内容块数组执行确定性中段裁剪：
 * 文本总字符未超阈值返回 null（零拷贝快路径）；超阈值时按头/标记/尾保留，
 * 跨多个文本块时只插入一次标记，非文本块按原顺序保留。
 */
export function pruneToolResultContentBlocks<T extends PrunableContentBlock>(
  blocks: readonly T[],
  config?: ToolResultPruneConfig,
): ToolResultPruneOutcome<T> | null {
  const resolved = resolveToolResultPruneConfig(config);
  const charsBefore = measureToolResultTextChars(blocks);
  if (charsBefore <= resolved.thresholdChars) {
    return null;
  }
  const removedStart = resolved.headChars;
  const removedEnd = charsBefore - resolved.tailChars;
  const pruned: T[] = [];
  let consumed = 0;
  let markerInserted = false;
  for (const block of blocks) {
    if (block.type !== 'text' || typeof block.text !== 'string') {
      pruned.push(block);
      continue;
    }
    const points = Array.from(block.text);
    const blockStart = consumed;
    const blockEnd = blockStart + points.length;
    const headEnd = Math.min(points.length, Math.max(0, removedStart - blockStart));
    const tailStart = Math.min(points.length, Math.max(0, removedEnd - blockStart));
    const intersectsRemoved = blockStart < removedEnd && blockEnd > removedStart;
    const marker = intersectsRemoved && !markerInserted ? TOOL_RESULT_PRUNE_MARKER : '';
    if (marker.length > 0) {
      markerInserted = true;
    }
    const text = points.slice(0, headEnd).join('') + marker + points.slice(tailStart).join('');
    if (text.length > 0) {
      pruned.push({ ...block, text });
    }
    consumed = blockEnd;
  }
  if (!markerInserted) {
    throw new Error('tool-result prune: failed to locate the removed text span');
  }
  const charsAfter = measureToolResultTextChars(pruned);
  if (charsAfter > resolved.thresholdChars || charsAfter >= charsBefore) {
    throw new Error('tool-result prune: replacement must be smaller and within threshold');
  }
  return { blocks: pruned, charsBefore, charsAfter };
}

/**
 * 纯文本便捷入口：超阈值返回裁剪后文本，否则返回 null。
 * 切片口径与内容块路径完全一致（Unicode code point）。
 */
export function pruneToolResultText(
  text: string,
  config?: ToolResultPruneConfig,
): { text: string; charsBefore: number; charsAfter: number } | null {
  const outcome = pruneToolResultContentBlocks([{ type: 'text', text }], config);
  if (!outcome) {
    return null;
  }
  const first = outcome.blocks[0];
  return {
    text: first && typeof first.text === 'string' ? first.text : '',
    charsBefore: outcome.charsBefore,
    charsAfter: outcome.charsAfter,
  };
}

/** 判定文本是否已带确定性裁剪标记（幂等/防重复裁剪识别用） */
export function hasToolResultPruneMarker(text: string): boolean {
  return text.includes(TOOL_RESULT_PRUNE_MARKER);
}
