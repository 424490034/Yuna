/**
 * 复制负载收缩：长字符串截断、数组裁剪、深层嵌套与环引用替换为标记。
 * 目标是在不引入外部依赖的前提下保证单条 entry/op 不超过复制预算。
 */
import { estimateJsonBytes } from './queueCore';
import type { CollabEntry } from './types';

/** 收缩预算 */
export interface ReplicationShrinkLimits {
  /** 最大 UTF-8 字节数 */
  maxBytes: number;
  /** 最大嵌套深度 */
  maxDepth: number;
  /** 字符串最大字符数 */
  maxStringChars: number;
  /** 数组最大元素数 */
  maxArrayItems: number;
  /** 对象最大键数 */
  maxObjectKeys: number;
}

/** 默认收缩预算 */
export const DEFAULT_REPLICATION_SHRINK_LIMITS: ReplicationShrinkLimits = {
  maxBytes: 256 * 1024,
  maxDepth: 64,
  maxStringChars: 16 * 1024,
  maxArrayItems: 256,
  maxObjectKeys: 512,
};

/** 渐进收缩档位 */
const SHRINK_PASSES: readonly ReplicationShrinkLimits[] = [
  { maxBytes: 256 * 1024, maxDepth: 64, maxStringChars: 16 * 1024, maxArrayItems: 256, maxObjectKeys: 512 },
  { maxBytes: 256 * 1024, maxDepth: 48, maxStringChars: 4 * 1024, maxArrayItems: 64, maxObjectKeys: 256 },
  { maxBytes: 256 * 1024, maxDepth: 32, maxStringChars: 512, maxArrayItems: 16, maxObjectKeys: 128 },
  { maxBytes: 256 * 1024, maxDepth: 16, maxStringChars: 64, maxArrayItems: 1, maxObjectKeys: 32 },
];

/** 截断长字符串并附加省略标记 */
function clipString(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }
  const head = Math.max(0, maxChars - 32);
  return `${value.slice(0, head)}…[${value.length - head} chars elided]`;
}

/** 递归收缩任意 JSON 值 */
function shrinkValue(
  value: unknown,
  limits: ReplicationShrinkLimits,
  depth: number,
  ancestors: WeakSet<object>,
): unknown {
  if (typeof value === 'string') {
    return clipString(value, limits.maxStringChars);
  }
  if (value === null || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value === undefined) {
    return null;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value !== 'object') {
    return '…[unsupported value elided]';
  }
  if (depth >= limits.maxDepth) {
    return '…[deeper levels elided]';
  }
  if (ancestors.has(value)) {
    return '…[cyclic reference elided]';
  }
  ancestors.add(value);
  if (Array.isArray(value)) {
    const keep = Math.min(value.length, limits.maxArrayItems);
    const out: unknown[] = [];
    for (let index = 0; index < keep; index += 1) {
      out.push(shrinkValue(value[index], limits, depth + 1, ancestors));
    }
    if (value.length > keep) {
      out.push(`…[${value.length - keep} items elided]`);
    }
    ancestors.delete(value);
    return out;
  }
  const source = value as Record<string, unknown>;
  const keys = Object.keys(source).slice(0, limits.maxObjectKeys);
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    Object.defineProperty(out, key, {
      value: shrinkValue(source[key], limits, depth + 1, ancestors),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  if (Object.keys(source).length > keys.length) {
    Object.defineProperty(out, '_collabElidedKeys', {
      value: Object.keys(source).length - keys.length,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  ancestors.delete(value);
  return out;
}

/** 按预算收缩任意值；逐档收紧直到满足字节上限 */
export function shrinkForReplication(value: unknown, limits = DEFAULT_REPLICATION_SHRINK_LIMITS): unknown {
  if (estimateJsonBytes(value) <= limits.maxBytes) {
    return value;
  }
  for (const pass of SHRINK_PASSES) {
    const shrunk = shrinkValue(value, { ...pass, maxBytes: limits.maxBytes }, 0, new WeakSet<object>());
    if (estimateJsonBytes(shrunk) <= limits.maxBytes) {
      return shrunk;
    }
  }
  return '…[payload omitted for collab replication]';
}

/** 收缩单条会话条目；仍超预算时保留身份字段并替换为可见占位 */
export function shrinkEntryForReplication(
  entry: CollabEntry,
  maxBytes = DEFAULT_REPLICATION_SHRINK_LIMITS.maxBytes,
): CollabEntry {
  const shrunk = shrinkForReplication(entry, { ...DEFAULT_REPLICATION_SHRINK_LIMITS, maxBytes });
  if (typeof shrunk === 'object' && shrunk !== null && !Array.isArray(shrunk)) {
    return shrunk as CollabEntry;
  }
  const placeholder: CollabEntry = {
    id: entry.id,
    parentId: entry.parentId,
    timestamp: entry.timestamp,
    kind: entry.kind,
    _collabOmitted: true,
    content: '…[entry omitted for collab replication: too large]',
  };
  return placeholder;
}
