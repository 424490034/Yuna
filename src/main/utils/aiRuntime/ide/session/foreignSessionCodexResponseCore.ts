/**
 * Codex 响应记录转换
 *
 * 口径：
 * - message/reasoning 转为本地消息与结构化块；
 * - 工具调用与工具结果按 call_id 配对，未知结果标记 unknown；
 * - 不支持的响应类型逐条记录跳过原因。
 */

import type { MessageContentBlock } from './sessionMessageBlocksCore';
import { foreignString, isForeignRecord } from './foreignSessionRecordCore';
import {
  pushCodexEntry,
  uniqueCodexId,
  type CodexState,
} from './foreignSessionCodexSharedCore';

/** 转换响应内容块 */
export function responseBlocks(value: unknown): MessageContentBlock[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const blocks: MessageContentBlock[] = [];
  for (const item of value) {
    if (!isForeignRecord(item)) {
      continue;
    }
    const type = foreignString(item, 'type');
    const text = foreignString(item, 'text');
    if ((type === 'input_text' || type === 'output_text' || type === 'text') && text) {
      blocks.push({ type: 'text', text });
    }
  }
  return blocks;
}

/** 转换推理内容块 */
export function reasoningBlocks(value: Record<string, unknown>): MessageContentBlock[] {
  const blocks: MessageContentBlock[] = [];
  for (const key of ['summary', 'content']) {
    const list = value[key];
    if (!Array.isArray(list)) {
      continue;
    }
    for (const item of list) {
      if (!isForeignRecord(item)) {
        continue;
      }
      const text = foreignString(item, 'text');
      if (text) {
        blocks.push({ type: 'thinking', text });
      }
    }
  }
  return blocks;
}

/** 合并文本块正文 */
export function codexBlocksText(blocks: MessageContentBlock[]): string {
  return blocks
    .filter((block): block is Extract<MessageContentBlock, { type: 'text' }> => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

/** 文本化工具输出 */
function toolOutputText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value === undefined) {
    return '';
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * 处理单条 response_item
 *
 * @param state 转换状态
 * @param payload 载荷
 * @param timestamp 时间戳
 * @param line 行号
 */
export function handleCodexResponseItem(
  state: CodexState,
  payload: Record<string, unknown>,
  timestamp: number,
  line: number,
): void {
  const type = foreignString(payload, 'type');
  if (type === 'message') {
    const blocks = responseBlocks(payload.content);
    if (blocks.length === 0) {
      state.skipped.push({ line, reason: 'empty-content', detail: '消息无可导入内容' });
      return;
    }
    const role = payload.role === 'assistant' ? 'assistant' : 'user';
    pushCodexEntry(state, {
      id: uniqueCodexId(`codex-${line}-message`, state.used),
      parentId: state.parentId,
      timestamp,
      kind: 'message',
      role,
      content: codexBlocksText(blocks),
      blocks,
    });
    return;
  }
  if (type === 'reasoning') {
    const blocks = reasoningBlocks(payload);
    if (blocks.length === 0) {
      return;
    }
    pushCodexEntry(state, {
      id: uniqueCodexId(`codex-${line}-reasoning`, state.used),
      parentId: state.parentId,
      timestamp,
      kind: 'message',
      role: 'assistant',
      content: '',
      blocks,
    });
    return;
  }
  if (
    type === 'function_call' ||
    type === 'custom_tool_call' ||
    type === 'web_search_call' ||
    type === 'tool_search_call'
  ) {
    const callId = foreignString(payload, 'call_id') ?? foreignString(payload, 'id');
    const rawName = foreignString(payload, 'name');
    const toolName = type === 'web_search_call'
      ? 'web_search'
      : type === 'tool_search_call'
        ? 'tool_search'
        : rawName;
    if (!callId || !toolName) {
      state.skipped.push({ line, reason: 'missing-required-field', detail: '工具调用缺少 id 或名称' });
      return;
    }
    state.toolNames.set(callId, toolName);
    const input = type === 'web_search_call' ? payload.action : payload.arguments ?? payload.input ?? {};
    pushCodexEntry(state, {
      id: uniqueCodexId(`codex-${line}-call`, state.used),
      parentId: state.parentId,
      timestamp,
      kind: 'message',
      role: 'assistant',
      content: '',
      blocks: [{ type: 'tool-call', toolCallId: callId, toolName, input }],
    });
    return;
  }
  if (
    type === 'function_call_output' ||
    type === 'custom_tool_call_output' ||
    type === 'tool_search_output'
  ) {
    const callId = foreignString(payload, 'call_id');
    if (!callId) {
      state.skipped.push({ line, reason: 'missing-required-field', detail: '工具结果缺少 call_id' });
      return;
    }
    const output = payload.output ?? payload.tools ?? '';
    pushCodexEntry(state, {
      id: uniqueCodexId(`codex-${line}-result`, state.used),
      parentId: state.parentId,
      timestamp,
      kind: 'message',
      role: 'tool',
      content: toolOutputText(output),
      blocks: [{
        type: 'tool-result',
        toolCallId: callId,
        toolName: state.toolNames.get(callId) ?? 'unknown',
        output,
      }],
    });
    return;
  }
  state.skipped.push({ line, reason: 'unsupported-record', detail: `不支持响应类型：${type ?? '空'}` });
}
