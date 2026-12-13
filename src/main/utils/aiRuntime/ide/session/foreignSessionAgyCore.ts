/**
 * Antigravity（agy）会话转录解析核心
 *
 * 口径：
 * - 转录按 step JSONL 读取，按 step_index 排序并在重复时保留最后一条；
 * - 用户输入、规划响应、工具调用与结果、检查点转为本地条目；
 * - 无真实样本的元数据（创建时间、隐藏标记、压缩覆盖区间）不做臆造，缺失即降级。
 */

import type { MessageContentBlock } from './sessionMessageBlocksCore';
import type { ForeignParseResult, ForeignSkippedRecord } from './foreignSessionTypes';
import { foreignString, foreignTimestamp, isForeignRecord, type ForeignJsonRecord } from './foreignSessionRecordCore';
import {
  FAILED_STATUSES,
  TOOL_OUTPUT_HEADER,
  closeBatch,
  compactArgs,
  mediaBlocks,
  orderRecords,
  pushEntry,
  pushMessage,
  takeId,
  userRequestText,
  type AgyState,
} from './foreignSessionAgyStateCore';

/** 处理单条用户输入 */
function handleUserInput(state: AgyState, step: Record<string, unknown>, timestamp: number, line: number): void {
  closeBatch(state);
  const content = typeof step.content === 'string' ? step.content : '';
  const blocks: MessageContentBlock[] = [];
  const text = userRequestText(content);
  if (text) {
    blocks.push({ type: 'text', text });
  }
  blocks.push(...mediaBlocks(step.media));
  if (blocks.length === 0) {
    state.skipped.push({ line, reason: 'empty-content', detail: '用户输入无可导入内容' });
    return;
  }
  pushMessage(state, { role: 'user', blocks, timestamp, key: `u-${line}` });
}

/** 处理单条规划响应（思考 + 文本 + 工具调用） */
function handlePlanner(
  state: AgyState,
  step: Record<string, unknown>,
  status: string | undefined,
  stepIndex: number | undefined,
  timestamp: number,
): void {
  closeBatch(state);
  state.plannerOrdinal += 1;
  const label = foreignString(step, 'model');
  if (label && label !== state.modelLabel) {
    state.modelLabel = label;
    if (label !== state.lastModel) {
      state.lastModel = label;
      pushEntry(state, {
        id: takeId(state.used, `agy-${stepIndex ?? state.plannerOrdinal}-model`),
        parentId: state.parentId,
        timestamp,
        kind: 'model_change',
        modelId: `antigravity-cli/${label}`,
      });
    }
  }
  const key = stepIndex ?? `p${state.plannerOrdinal}`;
  const blocks: MessageContentBlock[] = [];
  const thinking = foreignString(step, 'thinking');
  if (thinking) {
    blocks.push({ type: 'thinking', text: thinking });
  }
  const content = typeof step.content === 'string' ? step.content : '';
  if (content) {
    blocks.push({ type: 'text', text: content });
  }
  blocks.push(...mediaBlocks(step.media));
  const rawCalls: unknown[] = Array.isArray(step.tool_calls) ? step.tool_calls : [];
  rawCalls.forEach((raw, ordinal) => {
    if (!isForeignRecord(raw)) {
      return;
    }
    const name = foreignString(raw, 'name');
    if (!name) {
      return;
    }
    const toolCallId = `agy-${key}-${ordinal}`;
    blocks.push({ type: 'tool-call', toolCallId, toolName: name, input: compactArgs(raw.args, state.compact) });
    state.calls[ordinal] = { toolCallId, toolName: name };
    state.pending += 1;
  });
  state.plannerIndex = stepIndex;
  state.resultOrdinal = 0;
  if (blocks.length === 0) {
    return;
  }
  const failed = status !== undefined && FAILED_STATUSES.has(status);
  pushMessage(state, {
    role: 'assistant',
    blocks,
    timestamp,
    key: `${key}-assistant`,
    ...(failed ? { status: 'error' } : {}),
  });
}

/** 处理单条工具结果（按规划步序号配对调用） */
function handleToolResult(
  state: AgyState,
  step: Record<string, unknown>,
  status: string | undefined,
  stepIndex: number | undefined,
  timestamp: number,
  line: number,
): void {
  const ordinal =
    stepIndex !== undefined && state.plannerIndex !== undefined
      ? stepIndex - state.plannerIndex - 1
      : state.resultOrdinal;
  state.resultOrdinal += 1;
  const call = state.calls[ordinal];
  if (!call) {
    state.skipped.push({ line, reason: 'unsupported-record', detail: '工具结果无对应调用' });
    return;
  }
  state.calls[ordinal] = undefined;
  state.pending -= 1;
  const content = typeof step.content === 'string' ? step.content : '';
  const error = foreignString(step, 'error');
  let output = content.replace(TOOL_OUTPUT_HEADER, '') || error || '';
  if (!output && status === 'CLEARED') {
    output = '(输出已被 Antigravity 清理)';
  }
  pushMessage(state, {
    role: 'tool',
    blocks: [{ type: 'tool-result', toolCallId: call.toolCallId, toolName: call.toolName, output }],
    timestamp,
    key: `${stepIndex ?? state.resultOrdinal}-result`,
  });
}

/** 处理检查点（压缩摘要） */
function handleCheckpoint(state: AgyState, step: Record<string, unknown>, timestamp: number): void {
  closeBatch(state);
  const content = typeof step.content === 'string' ? step.content : '';
  const stepIndex = typeof step.step_index === 'number' ? step.step_index : 'checkpoint';
  const id = takeId(state.used, `agy-${stepIndex}-compact`);
  pushEntry(state, {
    id,
    parentId: state.parentId,
    timestamp,
    kind: 'compaction',
    summary: content || '上下文已被外部会话压缩',
    firstKeptEntryId: id,
    tokensBefore: 0,
    method: 'fallback',
  });
}

/**
 * 把 agy 转录记录解析为本地条目
 *
 * @param records 可读记录
 * @param skipped 跳过记录收集器
 * @param fallbackTimestamp 时间戳兜底
 * @param compact 是否为紧凑转录（参数被重编码）
 * @returns 解析结果
 */
export function parseAgyRecords(
  records: readonly ForeignJsonRecord[],
  skipped: ForeignSkippedRecord[],
  fallbackTimestamp = Date.now(),
  compact = false,
): ForeignParseResult {
  const state: AgyState = {
    entries: [],
    skipped,
    used: new Set<string>(),
    parentId: null,
    calls: [],
    pending: 0,
    resultOrdinal: 0,
    plannerOrdinal: 0,
    modelLabel: 'unknown',
    compact,
  };
  let fallback = fallbackTimestamp;
  for (const record of orderRecords(records)) {
    const step = record.value;
    const type = foreignString(step, 'type') ?? 'UNSPECIFIED';
    const source = foreignString(step, 'source');
    const status = foreignString(step, 'status');
    const stepIndex = typeof step.step_index === 'number' ? step.step_index : undefined;
    const timestamp = foreignTimestamp(step.created_at, fallback);
    fallback = Math.max(fallback, timestamp);
    if (type === 'USER_INPUT') {
      handleUserInput(state, step, timestamp, record.line);
      continue;
    }
    if (type === 'PLANNER_RESPONSE') {
      handlePlanner(state, step, status, stepIndex, timestamp);
      continue;
    }
    if (type === 'ERROR_MESSAGE') {
      const error = foreignString(step, 'error') ?? (typeof step.content === 'string' ? step.content : '');
      const blocks: MessageContentBlock[] = [{ type: 'text', text: error || 'Antigravity 报告错误' }];
      blocks.push(...mediaBlocks(step.media));
      pushMessage(state, { role: 'assistant', blocks, timestamp, key: `${record.line}-error`, status: 'error' });
      continue;
    }
    if (type === 'CHECKPOINT') {
      handleCheckpoint(state, step, timestamp);
      continue;
    }
    if (source === 'MODEL') {
      handleToolResult(state, step, status, stepIndex, timestamp, record.line);
      continue;
    }
    state.skipped.push({ line: record.line, reason: 'unsupported-record', detail: `不支持记录类型：${type}` });
  }
  return {
    source: 'agy',
    sourceId: 'agy',
    entries: state.entries,
    skipped: state.skipped,
  };
}
