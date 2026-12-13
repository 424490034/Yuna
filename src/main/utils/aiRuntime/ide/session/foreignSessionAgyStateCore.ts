/**
 * Antigravity（agy）转录解析公共状态
 *
 * 口径：
 * - 统一维护条目 id、父指针、调用槽位与批次计数；
 * - 提供用户输入提取、附件注记、紧凑参数还原与 step 排序等纯函数。
 */

import type { MessageContentBlock } from './sessionMessageBlocksCore';
import type { SessionEntry } from './sessionEntriesCore';
import type { ForeignSkippedRecord } from './foreignSessionTypes';
import { foreignString, isForeignRecord, type ForeignJsonRecord } from './foreignSessionRecordCore';

/** 用户输入包裹标记 */
const USER_REQUEST = /<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/g;

/** agy 在每个工具输出前追加的记账头 */
export const TOOL_OUTPUT_HEADER = /^(?:Step Id: \d+\n)?Created At: [^\n]*\n(?:Completed At: [^\n]*\n)?/;

/** 视为失败状态的集合 */
export const FAILED_STATUSES: ReadonlySet<string> = new Set(['ERROR', 'INVALID', 'CANCELED', 'INTERRUPTED']);

/** 单次已登记的调用 */
export interface AgyCall {
  /** 调用 id */
  toolCallId: string;
  /** 工具名 */
  toolName: string;
}

/** 解析状态 */
export interface AgyState {
  /** 条目序列 */
  entries: SessionEntry[];
  /** 跳过记录 */
  skipped: ForeignSkippedRecord[];
  /** 已用条目 id */
  used: Set<string>;
  /** 父条目 id */
  parentId: string | null;
  /** 当前规划步的调用槽位（按位置） */
  calls: Array<AgyCall | undefined>;
  /** 待回填结果数 */
  pending: number;
  /** 当前规划步的 step_index */
  plannerIndex?: number;
  /** 结果序号兜底 */
  resultOrdinal: number;
  /** 规划步计数 */
  plannerOrdinal: number;
  /** 当前模型标签 */
  modelLabel: string;
  /** 上一条模型变更 id */
  lastModel?: string;
  /** 是否紧凑转录（参数被重编码为 JSON 字符串） */
  compact: boolean;
}

/** 生成不重复的条目 id */
export function takeId(used: Set<string>, base: string): string {
  let id = base;
  let suffix = 2;
  while (used.has(id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  used.add(id);
  return id;
}

/** 追加条目并推进父指针 */
export function pushEntry(state: AgyState, entry: SessionEntry): void {
  state.entries.push(entry);
  state.parentId = entry.id;
}

/** 合并文本块正文 */
function textOf(blocks: readonly MessageContentBlock[]): string {
  return blocks
    .filter((block): block is Extract<MessageContentBlock, { type: 'text' }> => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

/** 追加一条消息条目 */
export function pushMessage(
  state: AgyState,
  input: {
    role: 'user' | 'assistant' | 'tool';
    blocks: MessageContentBlock[];
    timestamp: number;
    key: string;
    status?: string;
  },
): void {
  pushEntry(state, {
    id: takeId(state.used, `agy-${input.key}`),
    parentId: state.parentId,
    timestamp: input.timestamp,
    kind: 'message',
    role: input.role,
    content: textOf(input.blocks),
    blocks: input.blocks,
    ...(input.status ? { status: input.status } : {}),
  });
}

/** 结束当前规划批次的调用槽位 */
export function closeBatch(state: AgyState): void {
  state.calls = [];
  state.pending = 0;
}

/** 提取用户输入正文 */
export function userRequestText(content: string): string {
  const matches = Array.from(content.matchAll(USER_REQUEST), (match) => match[1] ?? '');
  return matches.length > 0 ? matches.join('\n\n') : content;
}

/** 附件媒体转为文本注记（不内联原始字节） */
export function mediaBlocks(value: unknown): MessageContentBlock[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const blocks: MessageContentBlock[] = [];
  for (const item of value) {
    if (!isForeignRecord(item)) {
      continue;
    }
    const mime = foreignString(item, 'mime_type') ?? 'application/octet-stream';
    blocks.push({ type: 'text', text: `[附件: ${mime}]` });
  }
  return blocks;
}

/** 紧凑转录把参数值重编码为 JSON 字符串，此处还原 */
export function compactArgs(value: unknown, compact: boolean): Record<string, unknown> {
  if (!isForeignRecord(value)) {
    return {};
  }
  if (!compact) {
    return value;
  }
  const args: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const raw = value[key];
    if (typeof raw !== 'string') {
      args[key] = raw;
      continue;
    }
    try {
      args[key] = JSON.parse(raw);
    } catch {
      args[key] = raw;
    }
  }
  return args;
}

/** 按 step_index 排序并去重（重复时保留最后一条），缺失时保持文件顺序 */
export function orderRecords(records: readonly ForeignJsonRecord[]): ForeignJsonRecord[] {
  if (!records.every((record) => typeof record.value.step_index === 'number')) {
    return [...records];
  }
  const byIndex = new Map<number, ForeignJsonRecord>();
  for (const record of records) {
    byIndex.set(record.value.step_index as number, record);
  }
  return [...byIndex.values()].sort(
    (left, right) => (left.value.step_index as number) - (right.value.step_index as number),
  );
}
