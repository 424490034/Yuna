/**
 * Codex 事件记录转换
 *
 * 口径：
 * - 事件通道只在规范化文本未由响应通道覆盖时补入；
 * - 线程改名落为标题条目；
 * - 动态工具回调暂不导入，逐条记录跳过原因。
 */

import type { MessageContentBlock } from './sessionMessageBlocksCore';
import { foreignPreview, foreignString } from './foreignSessionRecordCore';
import {
  pushCodexEntry,
  uniqueCodexId,
  type CanonicalTexts,
  type CodexState,
} from './foreignSessionCodexSharedCore';

/** 事件处理结论 */
export interface CodexEventOutcome {
  /** 最新标题 */
  title?: string;
}

/**
 * 处理单条 event_msg
 *
 * @param state 转换状态
 * @param payload 载荷
 * @param timestamp 时间戳
 * @param line 行号
 * @param canonical 规范化文本集合
 * @returns 标题变化
 */
export function handleCodexEventMessage(
  state: CodexState,
  payload: Record<string, unknown>,
  timestamp: number,
  line: number,
  canonical: CanonicalTexts,
): CodexEventOutcome {
  const type = foreignString(payload, 'type');
  if (type === 'thread_name_updated') {
    const title = foreignPreview(foreignString(payload, 'thread_name'));
    if (!title) {
      return {};
    }
    pushCodexEntry(state, {
      id: uniqueCodexId(`codex-${line}-title`, state.used),
      parentId: state.parentId,
      timestamp,
      kind: 'title_change',
      title,
    });
    return { title };
  }
  if (type === 'user_message') {
    const text = foreignString(payload, 'message');
    if (!text || canonical.users.has(text)) {
      return {};
    }
    pushCodexEntry(state, {
      id: uniqueCodexId(`codex-${line}-user`, state.used),
      parentId: state.parentId,
      timestamp,
      kind: 'message',
      role: 'user',
      content: text,
      blocks: [{ type: 'text', text }],
    });
    return {};
  }
  if (type === 'agent_message' || type === 'agent_reasoning') {
    const text = type === 'agent_message'
      ? foreignString(payload, 'message')
      : foreignString(payload, 'text');
    if (!text || canonical.assistants.has(text)) {
      return {};
    }
    const block: MessageContentBlock = type === 'agent_message'
      ? { type: 'text', text }
      : { type: 'thinking', text };
    pushCodexEntry(state, {
      id: uniqueCodexId(`codex-${line}-assistant`, state.used),
      parentId: state.parentId,
      timestamp,
      kind: 'message',
      role: 'assistant',
      content: type === 'agent_message' ? text : '',
      blocks: [block],
    });
    return {};
  }
  if (type === 'dynamic_tool_call_request' || type === 'dynamic_tool_call_response') {
    state.skipped.push({ line, reason: 'unsupported-record', detail: `动态工具记录暂不导入：${type}` });
    return {};
  }
  state.skipped.push({ line, reason: 'unsupported-record', detail: `不支持事件类型：${type ?? '空'}` });
  return {};
}
