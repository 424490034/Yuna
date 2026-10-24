/**
 * 上下文条目迁移（版本化）
 *
 * 迁移策略：
 * - v0（历史无 `version` 字段的既有条目）→ v1：补齐 `version` 并补齐新字段默认值；
 * - v1 → v1：原样返回（幂等）；
 * - 未知版本 → 按 v1 尽力迁移并标记 `version`（保兼容，不丢数据）；
 * - 非法条目 → 返回 null（读盘容错，调用方跳过）。
 */
import {
  CONTEXT_ENTRY_VERSION,
  type ContextEntry,
  type ContextEntryKind,
} from './types';
import { blocksFromText, parseMessageBlocks } from './messageBlocks';

/** 条目原始形状（读盘容错视角） */
type RawEntry = Record<string, unknown>;

/** 判定原始值是否为对象 */
function isRecord(value: unknown): value is RawEntry {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取字符串字段 */
function readString(record: RawEntry, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

/** 读取数字字段 */
function readNumber(record: RawEntry, key: string): number {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** 读取布尔字段 */
function readBoolean(record: RawEntry, key: string): boolean | undefined {
  const value = record[key];
  return typeof value === 'boolean' ? value : undefined;
}

/** 读取字符串数组字段 */
function readStringArray(record: RawEntry, key: string): string[] {
  const value = record[key];
  if (!Array.isArray(value)) {
    return [];
  }
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      result.push(item);
    }
  }
  return result;
}

/** 支持迁移的判别集合 */
const SUPPORTED_KINDS: readonly ContextEntryKind[] = [
  'message',
  'model_usage',
  'thinking_level_change',
  'model_change',
  'compaction',
  'branch_summary',
  'reset_boundary',
  'custom',
  'custom_message',
  'label',
  'title_change',
  'mode_change',
  'budget_trim',
  'steer',
  'context_edit',
];

/** 判定判别是否受支持 */
function isSupportedKind(kind: string): kind is ContextEntryKind {
  return (SUPPORTED_KINDS as readonly string[]).includes(kind);
}

/** 迁移单条条目 */
function migrateEntry(record: RawEntry): ContextEntry | null {
  const kind = readString(record, 'kind');
  if (!isSupportedKind(kind)) {
    return null;
  }
  const id = readString(record, 'id');
  if (!id) {
    return null;
  }
  const base = {
    id,
    parentId: typeof record.parentId === 'string' ? record.parentId : null,
    timestamp: readNumber(record, 'timestamp'),
    version: CONTEXT_ENTRY_VERSION,
  };
  switch (kind) {
    case 'message': {
      const role = readString(record, 'role');
      const safeRole: 'user' | 'assistant' | 'tool' | 'system' =
        role === 'user' || role === 'assistant' || role === 'tool' || role === 'system' ? role : 'user';
      const status = readString(record, 'status');
      // info 结构化块优先；旧数据只有字符串时投影为单个文本块
      const rawContent = readString(record, 'content');
      const blocks = parseMessageBlocks(record.blocks) ?? blocksFromText(rawContent);
      return {
        ...base,
        kind: 'message',
        role: safeRole,
        content: rawContent,
        blocks,
        ...(status ? { status } : {}),
      };
    }
    case 'custom_message': {
      const role = readString(record, 'role');
      const safeRole: 'user' | 'assistant' = role === 'assistant' ? 'assistant' : 'user';
      return {
        ...base,
        kind: 'custom_message',
        role: safeRole,
        content: readString(record, 'content'),
      };
    }
    case 'model_usage': {
      const activeLeafId = readString(record, 'activeLeafId');
      return { ...base, kind: 'model_usage', ...(activeLeafId ? { activeLeafId } : {}) };
    }
    case 'thinking_level_change':
      return { ...base, kind: 'thinking_level_change', level: readString(record, 'level') };
    case 'model_change':
      return { ...base, kind: 'model_change', modelId: readString(record, 'modelId') };
    case 'compaction': {
      const method = readString(record, 'method');
      const line = readString(record, 'line');
      const signature = readString(record, 'signature');
      const warning = readString(record, 'warning');
      const toolsRevision = readString(record, 'toolsRevision');
      const tokensAfter = record.tokensAfter;
      const rawUsage = record.usage;
      const usage =
        rawUsage && typeof rawUsage === 'object'
          ? {
              ...(typeof (rawUsage as { inputTokens?: unknown }).inputTokens === 'number'
                ? { inputTokens: (rawUsage as { inputTokens: number }).inputTokens }
                : {}),
              ...(typeof (rawUsage as { outputTokens?: unknown }).outputTokens === 'number'
                ? { outputTokens: (rawUsage as { outputTokens: number }).outputTokens }
                : {}),
            }
          : undefined;
      return {
        ...base,
        kind: 'compaction',
        summary: readString(record, 'summary'),
        firstKeptEntryId: readString(record, 'firstKeptEntryId'),
        tokensBefore: readNumber(record, 'tokensBefore'),
        ...(typeof tokensAfter === 'number' ? { tokensAfter } : {}),
        ...(warning ? { warning } : {}),
        ...(method === 'summary' || method === 'fallback' ? { method } : {}),
        ...(line === 'native' || line === 'local-summary' ? { line } : {}),
        ...(signature ? { signature } : {}),
        ...(usage && Object.keys(usage).length > 0 ? { usage } : {}),
        ...(toolsRevision ? { toolsRevision } : {}),
      };
    }
    case 'branch_summary':
      return { ...base, kind: 'branch_summary', summary: readString(record, 'summary') };
    case 'reset_boundary':
      return { ...base, kind: 'reset_boundary' };
    case 'custom':
      return { ...base, kind: 'custom', ...(record.data === undefined ? {} : { data: record.data }) };
    case 'label':
      return { ...base, kind: 'label', label: readString(record, 'label') };
    case 'title_change':
      return { ...base, kind: 'title_change', title: readString(record, 'title') };
    case 'mode_change':
      return { ...base, kind: 'mode_change', mode: readString(record, 'mode') };
    case 'budget_trim': {
      const placeholder = readString(record, 'placeholder');
      return {
        ...base,
        kind: 'budget_trim',
        targetTokens: readNumber(record, 'targetTokens'),
        freedTokens: readNumber(record, 'freedTokens'),
        trimmedEntryIds: readStringArray(record, 'trimmedEntryIds'),
        ...(placeholder ? { placeholder } : {}),
      };
    }
    case 'steer': {
      const consumed = readBoolean(record, 'consumed');
      return {
        ...base,
        kind: 'steer',
        content: readString(record, 'content'),
        ...(consumed === undefined ? {} : { consumed }),
      };
    }
    case 'context_edit': {
      const action = readString(record, 'action');
      const replacement = readString(record, 'replacement');
      return {
        ...base,
        kind: 'context_edit',
        action: action === 'replace' ? 'replace' : 'delete',
        targetEntryId: readString(record, 'targetEntryId'),
        ...(replacement ? { replacement } : {}),
      };
    }
    default:
      return null;
  }
}

/**
 * 迁移单条原始条目
 *
 * @param raw 原始条目（来自磁盘或旧结构）
 * @returns 迁移后的条目；非法条目返回 null
 */
export function migrateContextEntry(raw: unknown): ContextEntry | null {
  if (!isRecord(raw)) {
    return null;
  }
  return migrateEntry(raw);
}

/**
 * 批量迁移条目序列
 *
 * @param raws 原始条目序列
 * @returns 迁移后的条目序列（非法条目被跳过）
 */
export function migrateContextEntries(raws: readonly unknown[]): ContextEntry[] {
  const entries: ContextEntry[] = [];
  for (const raw of raws) {
    const entry = migrateContextEntry(raw);
    if (entry) {
      entries.push(entry);
    }
  }
  return entries;
}
