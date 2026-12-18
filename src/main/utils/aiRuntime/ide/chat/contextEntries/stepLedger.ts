/**
 * step 账本追加（每 step 增量写入）
 *
 * 口径：
 * - 每个 step 结束把本步产出（assistant 正文/思考/工具调用、tool 结果）追加到账本；
 * - steer 以条目形式登记，消费后标记 consumed，发送视图只追加未消费的 steer；
 * - 追加只写新条目，不改动既有条目内容（消费标记按不可变复制更新）。
 */
import type { ModelMessage } from 'ai';
import { canonicalizeToolResultOrder } from '../chatHistoryReplayCore';
import { sameMessageBlocks } from './blockComparison';
import { blocksFromModelMessage, blocksFromText } from './messageBlocks';
import { projectMessageRole } from './sendPathWiring';
import {
  CONTEXT_ENTRY_VERSION,
  type ContextEntry,
  type MessageContentBlock,
  type MessageContextEntry,
} from './types';

/**
 * 追加一个 step 的产出消息
 *
 * @param entries 当前账本
 * @param messages 本步产出的响应消息
 * @param now 时间戳（可注入，便于测试确定性）
 * @returns 更新后的账本（无新增时返回原引用）
 */
export function appendStepMessages(
  entries: readonly ContextEntry[],
  messages: readonly ModelMessage[],
  now: number = Date.now(),
): ContextEntry[] {
  if (messages.length === 0) {
    return entries as ContextEntry[];
  }
  // info 入账前按出站同口径归一并列工具结果顺序，避免完成序与调用序差异造成账本/派生视图误报
  const normalizedMessages = canonicalizeToolResultOrder(messages);
  const projectedList = normalizedMessages.map((message) => ({
    role: projectMessageRole(message),
    ...blocksFromModelMessage(message),
  }));
  // info prepareStep 覆盖消息后，SDK 的 response.messages 会带上已产出的历史前缀；
  // info 以账本尾部与响应前缀的最大语义重合度跳过重复部分，保证追加幂等
  const overlap = findOverlap(entries, projectedList);
  if (overlap >= projectedList.length) {
    return entries as ContextEntry[];
  }
  // info 已入账工具调用与结果 id：语义比较仍有差异时按 id 兜底防重复追加
  const knownCallIds = new Set<string>();
  const knownResultIds = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === 'message' && entry.blocks) {
      collectToolIds(entry.blocks, knownCallIds, knownResultIds);
    }
  }
  const pending = projectedList
    .slice(overlap)
    .filter((projected) => !isDuplicateByToolIds(projected, knownCallIds, knownResultIds));
  if (pending.length === 0) {
    return entries as ContextEntry[];
  }
  const result = [...entries];
  let parentId = result.length > 0 ? result[result.length - 1].id : null;
  pending.forEach((projected, index) => {
    const id = `s_${now.toString(36)}_${result.length}_${index}`;
    result.push({
      id,
      parentId,
      timestamp: now + index,
      version: CONTEXT_ENTRY_VERSION,
      kind: 'message',
      role: projected.role,
      content: projected.content,
      blocks: projected.blocks,
    });
    parentId = id;
  });
  return result;
}

/** 取消息条目用于语义比较的块数组（旧数据缺 blocks 时按正文投影） */
function entryBlocksOf(entry: MessageContextEntry): readonly MessageContentBlock[] {
  return entry.blocks && entry.blocks.length > 0 ? entry.blocks : blocksFromText(entry.content);
}

/** 收集块中的工具调用 id 与工具结果 id */
function collectToolIds(
  blocks: readonly MessageContentBlock[],
  callIds: Set<string>,
  resultIds: Set<string>,
): void {
  for (const block of blocks) {
    if (block.type === 'tool-call' && block.toolCallId) {
      callIds.add(block.toolCallId);
    } else if (block.type === 'tool-result' && block.toolCallId) {
      resultIds.add(block.toolCallId);
    }
  }
}

/** 按工具调用 / 结果 id 判断投影消息是否已入账（防止同 id 重复追加） */
function isDuplicateByToolIds(
  projected: {
    role: MessageContextEntry['role'];
    blocks: readonly MessageContentBlock[];
  },
  knownCallIds: ReadonlySet<string>,
  knownResultIds: ReadonlySet<string>,
): boolean {
  const callIds: string[] = [];
  const resultIds: string[] = [];
  for (const block of projected.blocks) {
    if (block.type === 'tool-call' && block.toolCallId) {
      callIds.push(block.toolCallId);
    } else if (block.type === 'tool-result' && block.toolCallId) {
      resultIds.push(block.toolCallId);
    }
  }
  if (projected.role === 'assistant' && callIds.length > 0) {
    return callIds.every((id) => knownCallIds.has(id));
  }
  if (projected.role === 'tool' && resultIds.length > 0) {
    return resultIds.every((id) => knownResultIds.has(id));
  }
  return false;
}

/** 账本尾部与响应前缀的最大重合条数 */
function findOverlap(
  entries: readonly ContextEntry[],
  projected: readonly {
    role: MessageContextEntry['role'];
    content: string;
    blocks: MessageContentBlock[];
  }[],
): number {
  // info 只比较消息条目：steer/notice 等插入记录不打断历史重合判定，
  // info 否则插入一条记录会把重合度归零，导致整段历史重复追加
  const messageEntries = entries.filter(
    (entry): entry is MessageContextEntry => entry.kind === 'message',
  );
  const max = Math.min(messageEntries.length, projected.length);
  for (let size = max; size > 0; size -= 1) {
    let matched = true;
    for (let index = 0; index < size; index += 1) {
      const entry = messageEntries[messageEntries.length - size + index];
      const target = projected[index];
      if (
        entry.role !== target.role ||
        !sameMessageBlocks(entryBlocksOf(entry), target.blocks)
      ) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return size;
    }
  }
  return 0;
}

/**
 * 追加一条 steer 条目
 *
 * @param entries 当前账本
 * @param content 纠偏正文
 * @param now 时间戳
 * @returns 更新后的账本
 */
export function appendSteerEntry(
  entries: readonly ContextEntry[],
  content: string,
  now: number = Date.now(),
): ContextEntry[] {
  const parentId = entries.length > 0 ? entries[entries.length - 1].id : null;
  return [
    ...entries,
    {
      id: `steer_${now.toString(36)}_${entries.length}`,
      parentId,
      timestamp: now,
      version: CONTEXT_ENTRY_VERSION,
      kind: 'steer',
      content,
      consumed: false,
    },
  ];
}

/**
 * 追加一条待注入条目（同内容已在待注入集合时不重复追加）
 *
 * 轮内注入（steer / 后台结果 / 旁注 / 重定向 / 校准提醒 / 收尾引导）在每 step
 * 请求尾部都要可见，因此整轮保持未消费；同内容重复登记只保留一条。
 *
 * @param entries 当前账本
 * @param content 注入正文
 * @param now 时间戳
 * @returns 更新后的账本（命中已有内容时返回原引用）
 */
export function appendPendingSteer(
  entries: readonly ContextEntry[],
  content: string,
  now: number = Date.now(),
): ContextEntry[] {
  const trimmed = content.trim();
  if (!trimmed) {
    return entries as ContextEntry[];
  }
  const exists = entries.some(
    (entry) => entry.kind === 'steer' && entry.consumed !== true && entry.content === content,
  );
  if (exists) {
    return entries as ContextEntry[];
  }
  return appendSteerEntry(entries, content, now);
}
