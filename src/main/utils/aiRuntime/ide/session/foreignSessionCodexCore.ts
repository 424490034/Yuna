/**
 * Codex 会话记录转换核心
 *
 * 口径：
 * - response_item 与 event_msg 双通道都会产出消息，事件通道按规范化文本去重；
 * - 推理、工具调用、工具结果转为本地结构化块；
 * - 回滚与压缩记录保持顺序语义，无法识别的记录逐条记跳过原因。
 */

import type { ForeignParseResult, ForeignSkippedRecord } from './foreignSessionTypes';
import {
  foreignNumber,
  foreignString,
  foreignTimestamp,
  isForeignRecord,
  type ForeignJsonRecord,
} from './foreignSessionRecordCore';
import { handleCodexEventMessage } from './foreignSessionCodexEventCore';
import {
  handleCodexResponseItem,
  reasoningBlocks,
  responseBlocks,
} from './foreignSessionCodexResponseCore';
import {
  collectCanonicalTexts,
  pushCodexEntry,
  rollbackCodexTurns,
  uniqueCodexId,
  type CodexState,
} from './foreignSessionCodexSharedCore';

/**
 * 转换 Codex 记录为本地条目
 *
 * @param records 可读记录
 * @param skipped 跳过记录收集器
 * @param fallbackTimestamp 时间戳兜底
 * @returns 解析结果
 */
export function parseCodexRecords(
  records: readonly ForeignJsonRecord[],
  skipped: ForeignSkippedRecord[],
  fallbackTimestamp = Date.now(),
): ForeignParseResult {
  const state: CodexState = {
    entries: [],
    skipped,
    used: new Set<string>(),
    toolNames: new Map<string, string>(),
    parentId: null,
    messageCount: 0,
  };
  const canonical = collectCanonicalTexts(records, responseBlocks, reasoningBlocks);
  let sourceId = 'codex';
  let cwd: string | undefined;
  let title: string | undefined;
  let model = 'codex';
  for (const record of records) {
    const timestamp = foreignTimestamp(record.value.timestamp, fallbackTimestamp);
    const type = foreignString(record.value, 'type');
    const payload = record.value.payload;
    if (!isForeignRecord(payload)) {
      state.skipped.push({ line: record.line, reason: 'missing-required-field', detail: '缺少 payload' });
      continue;
    }
    if (type === 'session_meta') {
      sourceId = foreignString(payload, 'id') ?? sourceId;
      cwd = foreignString(payload, 'cwd') ?? cwd;
      continue;
    }
    if (type === 'turn_context') {
      const nextModel = foreignString(payload, 'model');
      if (nextModel && nextModel !== model) {
        model = nextModel;
        pushCodexEntry(state, {
          id: uniqueCodexId(`codex-${record.line}-model`, state.used),
          parentId: state.parentId,
          timestamp,
          kind: 'model_change',
          modelId: `openai-codex/${model}`,
        });
      }
      continue;
    }
    if (type === 'response_item') {
      handleCodexResponseItem(state, payload, timestamp, record.line);
      continue;
    }
    if (type === 'event_msg') {
      const outcome = handleCodexEventMessage(state, payload, timestamp, record.line, canonical);
      title = outcome.title ?? title;
      continue;
    }
    if (type === 'compacted') {
      const summary = foreignString(payload, 'message') ?? '上下文已被外部会话压缩';
      pushCodexEntry(state, {
        id: uniqueCodexId(`codex-${record.line}-compaction`, state.used),
        parentId: state.parentId,
        timestamp,
        kind: 'compaction',
        summary,
        firstKeptEntryId: state.parentId ?? '',
        tokensBefore: foreignNumber(payload, 'tokens_before') ?? 0,
        method: 'fallback',
      });
      continue;
    }
    if (type === 'thread_rolled_back') {
      rollbackCodexTurns(state, foreignNumber(payload, 'num_turns') ?? 0);
      continue;
    }
    state.skipped.push({ line: record.line, reason: 'unsupported-record', detail: `不支持记录类型：${type ?? '空'}` });
  }
  return {
    source: 'codex',
    sourceId,
    ...(title ? { title } : {}),
    ...(cwd ? { cwd } : {}),
    entries: state.entries,
    skipped: state.skipped,
  };
}
