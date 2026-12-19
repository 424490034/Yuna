/**
 * 结构化消息块语义比较（账本追加 / 一致性核验 / legacy 尾部同步共用）
 *
 * 口径：对象键顺序、工具结果 output 的字符串与 `{type:'text',value}` 包装差异
 * 以及 SDK 私有字段差异不视为内容变化，保证同口径消息经不同投影路径后仍判等。
 */
import type { MessageContentBlock } from './types';

/** 稳定序列化：对象键排序后再比较，忽略 JSON 键顺序差异。 */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** 规整工具结果 output：字符串与 {type:'text',value} 视为同一投影。 */
export function normalizeToolOutput(value: unknown): unknown {
  if (typeof value === 'string') {
    return { type: 'text', value };
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (record.type === 'text' || record.type === 'error-text') {
      return { type: record.type, value: typeof record.value === 'string' ? record.value : '' };
    }
    if (record.type === 'json') {
      return { type: 'json', value: record.value };
    }
    if (record.type === 'execution-denied') {
      return value;
    }
  }
  // info 其余对象/数组按 SDK 工具结果默认投影为 json，避免账本裸对象与出站 json 包装误判
  return { type: 'json', value };
}

/** 生成用于语义比较的块投影。 */
export function comparableBlocks(blocks: readonly MessageContentBlock[]): unknown[] {
  return blocks.map((block) =>
    block.type === 'tool-result'
      ? {
          type: block.type,
          toolCallId: block.toolCallId,
          toolName: block.toolName,
          output: normalizeToolOutput(block.output),
        }
      : block,
  );
}

/** 结构化块语义相等：忽略对象键顺序、SDK 私有字段与 output 字符串/对象差异。 */
export function sameMessageBlocks(
  expected: readonly MessageContentBlock[],
  actual: readonly MessageContentBlock[],
): boolean {
  return stableJson(comparableBlocks(expected)) === stableJson(comparableBlocks(actual));
}
