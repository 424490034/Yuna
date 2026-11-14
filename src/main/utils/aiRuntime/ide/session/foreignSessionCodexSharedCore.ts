/**
 * Codex 转换公共状态
 *
 * 口径：
 * - 统一维护条目 id、父指针、工具名与去重集合；
 * - 回滚只按用户轮次截断，与来源语义保持一致。
 */

import type { MessageContentBlock } from './sessionMessageBlocksCore';
import type { SessionEntry } from './sessionEntriesCore';
import type { ForeignSkippedRecord } from './foreignSessionTypes';
import { foreignString, isForeignRecord } from './foreignSessionRecordCore';

/** 转换状态 */
export interface CodexState {
  /** 条目序列 */
  entries: SessionEntry[];
  /** 跳过记录 */
  skipped: ForeignSkippedRecord[];
  /** 已用条目 id */
  used: Set<string>;
  /** 工具调用 id → 名称 */
  toolNames: Map<string, string>;
  /** 父条目 id */
  parentId: string | null;
  /** 消息条数 */
  messageCount: number;
}

/** 规范化文本集合 */
export interface CanonicalTexts {
  /** 用户文本 */
  users: Set<string>;
  /** 助手文本 */
  assistants: Set<string>;
  /** 工具调用 id */
  toolCalls: Set<string>;
}

/** 生成不重复的条目 id */
export function uniqueCodexId(base: string, used: Set<string>): string {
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
export function pushCodexEntry(state: CodexState, entry: SessionEntry): void {
  state.entries.push(entry);
  state.parentId = entry.id;
  if (entry.kind === 'message') {
    state.messageCount += 1;
  }
}

/** 收集规范化文本，供事件通道去重 */
export function collectCanonicalTexts(
  records: readonly { line: number; value: Record<string, unknown> }[],
  readBlocks: (value: unknown) => MessageContentBlock[],
  readReasoning: (value: Record<string, unknown>) => MessageContentBlock[],
): CanonicalTexts {
  const texts: CanonicalTexts = { users: new Set(), assistants: new Set(), toolCalls: new Set() };
  for (const { value } of records) {
    if (value.type !== 'response_item' || !isForeignRecord(value.payload)) {
      continue;
    }
    const payload = value.payload;
    const type = foreignString(payload, 'type');
    const callId = foreignString(payload, 'call_id') ?? foreignString(payload, 'id');
    if (callId && type?.includes('call')) {
      texts.toolCalls.add(callId);
    }
    if (type === 'message') {
      const text = readBlocks(payload.content)
        .filter((block): block is Extract<MessageContentBlock, { type: 'text' }> => block.type === 'text')
        .map((block) => block.text)
        .join('\n');
      if (!text) {
        continue;
      }
      if (payload.role === 'user') {
        texts.users.add(text);
      } else if (payload.role === 'assistant') {
        texts.assistants.add(text);
      }
    } else if (type === 'reasoning') {
      for (const block of readReasoning(payload)) {
        if (block.type === 'thinking') {
          texts.assistants.add(block.text);
        }
      }
    }
  }
  return texts;
}

/** 回滚最近若干轮用户消息 */
export function rollbackCodexTurns(state: CodexState, turns: number): void {
  for (let remaining = turns; remaining > 0; remaining -= 1) {
    let userIndex = -1;
    for (let index = state.entries.length - 1; index >= 0; index -= 1) {
      const entry = state.entries[index];
      if (entry.kind === 'message' && entry.role === 'user') {
        userIndex = index;
        break;
      }
    }
    if (userIndex < 0) {
      return;
    }
    state.entries.splice(userIndex);
    state.parentId = state.entries.at(-1)?.id ?? null;
  }
}
