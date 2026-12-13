/**
 * Claude 会话记录转换核心
 *
 * 口径：
 * - 只读取消息与标题类记录，侧链与元记录显式跳过；
 * - 文本、思考、工具调用、工具结果、图片转为本地结构化块；
 * - 模型变化落为独立条目，保证回放时可识别来源模型。
 */

import type { MessageContentBlock } from './sessionMessageBlocksCore';
import type { SessionEntry } from './sessionEntriesCore';
import type { ForeignParseResult, ForeignSkippedRecord } from './foreignSessionTypes';
import {
  foreignPreview,
  foreignString,
  foreignTimestamp,
  isForeignRecord,
  type ForeignJsonRecord,
} from './foreignSessionRecordCore';
import { claudeBashModePart, claudeUserText } from './foreignSessionClaudeTextCore';
import { pushClaudeBashPart, uniqueId, type ClaudeBashState } from './foreignSessionClaudeEntryCore';

/** 转换后的内容 */
interface ConvertedContent {
  /** 结构化块 */
  blocks: MessageContentBlock[];
  /** 纯文本正文 */
  text: string;
}

/** 转换单条内容块 */
function convertBlock(
  value: unknown,
  toolNames: Map<string, string>,
  filterInjected: boolean,
): MessageContentBlock | undefined {
  if (!isForeignRecord(value)) {
    return undefined;
  }
  const type = foreignString(value, 'type');
  if (type === 'text') {
    const text = foreignString(value, 'text');
    if (!text) {
      return undefined;
    }
    // info 外部工具注入的上下文不导入为可见文本
    if (filterInjected && claudeUserText(text) === undefined) {
      return undefined;
    }
    return { type: 'text', text };
  }
  if (type === 'thinking') {
    const text = foreignString(value, 'thinking');
    if (!text) {
      return undefined;
    }
    const signature = foreignString(value, 'signature');
    return { type: 'thinking', text, ...(signature ? { signature } : {}) };
  }
  if (type === 'tool_use') {
    const toolCallId = foreignString(value, 'id');
    const toolName = foreignString(value, 'name');
    if (!toolCallId || !toolName) {
      return undefined;
    }
    toolNames.set(toolCallId, toolName);
    return { type: 'tool-call', toolCallId, toolName, input: value.input ?? {} };
  }
  if (type === 'tool_result') {
    const toolCallId = foreignString(value, 'tool_use_id');
    if (!toolCallId) {
      return undefined;
    }
    return {
      type: 'tool-result',
      toolCallId,
      toolName: toolNames.get(toolCallId) ?? 'unknown',
      output: value.content ?? '',
    };
  }
  if (type === 'image' && isForeignRecord(value.source)) {
    const data = foreignString(value.source, 'data');
    const mediaType = foreignString(value.source, 'media_type');
    return data && mediaType ? { type: 'image', mediaType, data } : undefined;
  }
  return undefined;
}

/** 转换消息内容 */
function convertContent(
  value: unknown,
  toolNames: Map<string, string>,
  filterInjected: boolean,
): ConvertedContent {
  const blocks: MessageContentBlock[] = [];
  if (typeof value === 'string') {
    const text = value.trim();
    return { blocks: text ? [{ type: 'text', text: value }] : [], text: value };
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const block = convertBlock(item, toolNames, filterInjected);
      if (block) {
        blocks.push(block);
      }
    }
  }
  const text = blocks
    .filter((block): block is Extract<MessageContentBlock, { type: 'text' }> => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
  return { blocks, text };
}

/** 解析一行消息记录 */
function parseMessageRecord(input: {
  record: ForeignJsonRecord;
  entries: SessionEntry[];
  skipped: ForeignSkippedRecord[];
  used: Set<string>;
  toolNames: Map<string, string>;
  fallbackTimestamp: number;
  parentId: string | null;
  lastModel?: string;
  bashState: ClaudeBashState;
}): { parentId: string | null; lastModel?: string; messageCount: number } {
  const { record, entries, skipped, used, toolNames, bashState } = input;
  const value = record.value;
  if (value.isSidechain === true) {
    skipped.push({ line: record.line, reason: 'sidechain', detail: '侧链记录不导入' });
    return { parentId: input.parentId, lastModel: input.lastModel, messageCount: 0 };
  }
  if (value.isMeta === true) {
    skipped.push({ line: record.line, reason: 'meta-record', detail: '元记录不导入' });
    return { parentId: input.parentId, lastModel: input.lastModel, messageCount: 0 };
  }
  if (!isForeignRecord(value.message)) {
    skipped.push({ line: record.line, reason: 'missing-required-field', detail: '缺少 message' });
    return { parentId: input.parentId, lastModel: input.lastModel, messageCount: 0 };
  }
  const timestamp = foreignTimestamp(value.timestamp, input.fallbackTimestamp);
  const sourceUuid = foreignString(value, 'uuid') ?? `line-${record.line}`;
  const role = value.type === 'assistant' ? 'assistant' : 'user';
  let parentId = input.parentId;
  let lastModel = input.lastModel;
  if (role === 'assistant') {
    const model = foreignString(value.message, 'model');
    if (model && model !== lastModel) {
      const modelId = uniqueId(`claude-${sourceUuid}-model`, used);
      entries.push({ id: modelId, parentId, timestamp, kind: 'model_change', modelId });
      parentId = modelId;
      lastModel = model;
    }
  }
  // info `!` 命令与外部工具注入的用户轮：还原为 bash 卡或跳过，不当作真人提问导入
  if (role === 'user' && typeof value.message.content === 'string') {
    const raw = value.message.content;
    const bash = claudeBashModePart(raw);
    if (bash) {
      return pushClaudeBashPart({ record, entries, skipped, used, bashState, bash, parentId, timestamp, sourceUuid, lastModel });
    }
    const shown = claudeUserText(raw);
    if (shown === undefined) {
      skipped.push({ line: record.line, reason: 'injected-context', detail: '注入上下文不导入为用户消息' });
      return { parentId, lastModel, messageCount: 0 };
    }
    if (shown !== raw) {
      const cmdEntryId = uniqueId(`claude-${sourceUuid}-${record.line}`, used);
      entries.push({
        id: cmdEntryId,
        parentId,
        timestamp,
        kind: 'message',
        role: 'user',
        content: shown,
        blocks: [{ type: 'text', text: shown }],
      });
      return { parentId: cmdEntryId, lastModel, messageCount: 1 };
    }
  }
  const content = convertContent(value.message.content, toolNames, role === 'user');
  if (content.blocks.length === 0) {
    skipped.push({ line: record.line, reason: 'empty-content', detail: '消息无可导入内容' });
    return { parentId, lastModel, messageCount: 0 };
  }
  const entryId = uniqueId(`claude-${sourceUuid}-${record.line}`, used);
  entries.push({
    id: entryId,
    parentId,
    timestamp,
    kind: 'message',
    role,
    content: content.text,
    blocks: content.blocks,
  });
  return { parentId: entryId, lastModel, messageCount: 1 };
}

/**
 * 转换 Claude 记录为本地条目
 *
 * @param records 可读记录
 * @param skipped 跳过记录收集器
 * @param fallbackTimestamp 时间戳兜底
 * @returns 解析结果
 */
export function parseClaudeRecords(
  records: readonly ForeignJsonRecord[],
  skipped: ForeignSkippedRecord[],
  fallbackTimestamp = Date.now(),
): ForeignParseResult {
  const entries: SessionEntry[] = [];
  const used = new Set<string>();
  const toolNames = new Map<string, string>();
  const bashState: ClaudeBashState = { pendingCallId: null };
  let customTitle: string | undefined;
  let aiTitle: string | undefined;
  let cwd: string | undefined;
  let parentId: string | null = null;
  let lastModel: string | undefined;
  let firstLine = records[0]?.line ?? 1;
  for (const record of records) {
    const type = foreignString(record.value, 'type');
    if (!cwd) {
      cwd = foreignString(record.value, 'cwd');
    }
    if (type === 'custom-title') {
      customTitle = foreignPreview(foreignString(record.value, 'customTitle')) ?? customTitle;
      continue;
    }
    if (type === 'ai-title') {
      aiTitle = foreignPreview(foreignString(record.value, 'aiTitle')) ?? aiTitle;
      continue;
    }
    if (type !== 'user' && type !== 'assistant') {
      skipped.push({ line: record.line, reason: 'unsupported-record', detail: `不支持类型：${type ?? '空'}` });
      continue;
    }
    const result = parseMessageRecord({
      record,
      entries,
      skipped,
      used,
      toolNames,
      fallbackTimestamp,
      parentId,
      ...(lastModel ? { lastModel } : {}),
      bashState,
    });
    parentId = result.parentId;
    lastModel = result.lastModel;
  }
  firstLine = records[0]?.line ?? firstLine;
  const sourceId = records.length > 0
    ? foreignString(records[0].value, 'sessionId') ?? `claude-${firstLine}`
    : `claude-${firstLine}`;
  return {
    source: 'claude',
    sourceId,
    ...(customTitle ?? aiTitle ? { title: customTitle ?? aiTitle } : {}),
    ...(cwd ? { cwd } : {}),
    entries,
    skipped,
  };
}
