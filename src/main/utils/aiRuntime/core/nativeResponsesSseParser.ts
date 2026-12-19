import type {
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from '@ai-sdk/provider';
import { aiLogger } from '../../logger';
import {
  parseCompactionOutputItems,
  validateCompactionItems,
} from '../ide/chat/nativeCompaction/responsesCompactionParseCore';
import { buildInBandStreamError } from './inBandStreamErrorCore';
import { getZeroRateLimitHeader } from './fetchRetryQuotaCore';
import { formatZeroAllowanceNotice } from './llmErrorClassifyCore';
import { summarizeHtmlErrorBody } from './htmlBodyCore';
import { buildResponsesLanguageUsage } from './responsesUsageCore';
import { buildThinkingDurationMetadata } from './thinkingDurationCore';

// info B-P2-13: SSE 分帧 buffer 上限（字符）— 超过后强制按行切分，防止无界增长
const MAX_SSE_BUFFER_CHARS = 1024 * 1024;

interface ResponsesUsage {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  // info 输入明细（OpenAI 兼容 cached_tokens）
  input_tokens_details?: {
    cached_tokens?: number;
  };
  // info 顶层缓存读取/写入（Anthropic/Codex 形态）
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  // info 缓存写入 TTL 桶（仅报桶时按桶求和）
  cache_write_tokens_details?:
    | number
    | Record<string, number | undefined>;
  output_tokens_details?: {
    reasoning_tokens?: number;
  };
  // info xAI 语音计费字段（顶层 seconds）随 usage.raw 原样透传
  seconds?: number;
}

export interface ResponsesSseEvent {
  type?: string;
  delta?: string;
  arguments?: string;
  item_id?: string;
  output_index?: number;
  /** 顶层 error 帧（部分网关以 type:'error' 报告中途错误） */
  error?: {
    message?: string;
    code?: string;
    status?: string;
    details?: unknown[];
  };
  response?: {
    id?: string;
    model?: string;
    status?: string;
    usage?: ResponsesUsage;
    error?: {
      message?: string;
      code?: string;
      status?: string;
      details?: unknown[];
    };
    output?: Array<Record<string, unknown>>;
  };
  /** 失败/未完成时的结构化明细（部分网关携带 code/message） */
  status_details?: {
    type?: string;
    error?: {
      message?: string;
      code?: string;
    };
  };
  incomplete_details?: {
    reason?: string;
  };
  item?: Record<string, unknown>;
}

/** 事件处理附加上下文（响应头等不进入事件载荷的信息） */
export interface ResponsesEventContext {
  // info 原始响应头（x-should-retry 供统一重试裁决）
  headers?: Headers;
}

interface ResponsesToolCallState {
  id: string;
  toolCallId: string;
  toolName: string;
  /** 参数分片数组（收尾一次性 join，避免流式 delta 反复字符串拼接的 O(n²) 开销） */
  argsChunks: string[];
  started: boolean;
  completed: boolean;
}

export interface ResponsesStreamState {
  textId: string;
  textStarted: boolean;
  textEnded: boolean;
  // info reasoning 输出状态（response.reasoning_summary_text 事件）
  reasoningId: string;
  reasoningStarted: boolean;
  // info 思考块开始时间戳（逐块 duration 计时）
  reasoningStartedAt?: number;
  toolCalls: Map<string, ResponsesToolCallState>;
  toolCallAliases: Map<string, string>;
  finishReason: LanguageModelV3FinishReason;
  usage: LanguageModelV3Usage;
}

// info 将 OpenAI Responses usage 转为 AI SDK V3 usage（含缓存读写归属）
function buildUsage(usage?: ResponsesUsage): LanguageModelV3Usage {
  return buildResponsesLanguageUsage(usage);
}

// info 创建默认 Responses stream 状态
export function createStreamState(): ResponsesStreamState {
  return {
    textId: 'text-0',
    textStarted: false,
    textEnded: false,
    reasoningId: 'reasoning-0',
    reasoningStarted: false,
    toolCalls: new Map(),
    toolCallAliases: new Map(),
    finishReason: { unified: 'other', raw: undefined },
    usage: buildUsage(),
  };
}

// info 创建错误 stream part
function createErrorPart(error: unknown): LanguageModelV3StreamPart {
  return {
    type: 'error',
    error,
  };
}

// info 根据 Responses 状态映射 finish reason
function mapFinishReason(status: string | undefined): LanguageModelV3FinishReason {
  switch (status) {
    case 'completed':
      return { unified: 'stop', raw: status };
    case 'incomplete':
      return { unified: 'length', raw: status };
    case 'failed':
      return { unified: 'error', raw: status };
    default:
      return { unified: 'other', raw: status };
  }
}

// info 生成工具调用候选 key
function getToolCallKeys(event: ResponsesSseEvent): string[] {
  const keys: string[] = [];

  if (typeof event.item_id === 'string' && event.item_id) {
    keys.push(event.item_id);
  }

  if (event.item) {
    const itemId = event.item.id;
    const callId = event.item.call_id;
    if (typeof itemId === 'string' && itemId) {
      keys.push(itemId);
    }
    if (typeof callId === 'string' && callId) {
      keys.push(callId);
    }
  }

  if (typeof event.output_index === 'number') {
    keys.push(`output-${event.output_index}`);
  }

  return keys.length > 0 ? [...new Set(keys)] : ['tool-0'];
}

// info 解析工具调用主 key
function resolveToolCallKey(
  state: ResponsesStreamState,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const canonicalKey = state.toolCallAliases.get(key) ?? key;
    if (state.toolCalls.has(canonicalKey)) {
      return canonicalKey;
    }
  }

  return undefined;
}

// info 注册工具调用 key 别名
function registerToolCallAliases(
  state: ResponsesStreamState,
  canonicalKey: string,
  keys: string[],
): void {
  for (const key of keys) {
    state.toolCallAliases.set(key, canonicalKey);
  }
}

// info 将工具调用状态绑定到稳定 key
function bindToolCallState(
  state: ResponsesStreamState,
  toolCall: ResponsesToolCallState,
  event: ResponsesSseEvent,
): void {
  const canonicalKey = toolCall.id || toolCall.toolCallId;
  const keys = [...getToolCallKeys(event), toolCall.id, toolCall.toolCallId].filter(
    (key) => key,
  );

  state.toolCalls.set(canonicalKey, toolCall);
  registerToolCallAliases(state, canonicalKey, keys);
}

// info 提取思考项 done 事件自带的摘要文本（此前无摘要增量时借它首吐，保证签名有正文可挂）
function readReasoningSummaryText(item: Record<string, unknown>): string {
  const summary = item.summary;
  if (!Array.isArray(summary)) {
    return '';
  }
  return summary
    .map((entry) => {
      const text = (entry as { text?: unknown } | null)?.text;
      return typeof text === 'string' ? text : '';
    })
    .filter(Boolean)
    .join('\n');
}

// info 从 Responses item 中读取工具调用状态
function readToolCallFromItem(item: Record<string, unknown>): {
  id: string;
  toolCallId: string;
  toolName: string;
  args: string;
} | undefined {
  if (item.type !== 'function_call') {
    return undefined;
  }

  const id = String(item.id ?? item.call_id ?? 'tool-0');
  return {
    id,
    toolCallId: String(item.call_id ?? id),
    toolName: String(item.name ?? ''),
    args: typeof item.arguments === 'string' ? item.arguments : '',
  };
}

// info 追加流式参数分片（数组累计，收尾一次性 join）
function appendToolArgs(toolCall: ResponsesToolCallState, delta: string): void {
  toolCall.argsChunks.push(delta);
}

// info 以完整参数覆盖累计分片（done 事件/item 自带完整 arguments 时）
function replaceToolArgs(toolCall: ResponsesToolCallState, args: string): void {
  toolCall.argsChunks = args ? [args] : [];
}

// info 连接参数分片（保持分片顺序，与既有字符串拼接结果完全一致）
function joinToolArgs(toolCall: ResponsesToolCallState): string {
  return toolCall.argsChunks.join('');
}

// info 确保工具调用状态存在
function ensureToolCallState(
  state: ResponsesStreamState,
  event: ResponsesSseEvent,
): ResponsesToolCallState {
  const keys = getToolCallKeys(event);
  const existingKey = resolveToolCallKey(state, keys);
  if (existingKey) {
    registerToolCallAliases(state, existingKey, keys);
    return state.toolCalls.get(existingKey) as ResponsesToolCallState;
  }

  const itemCall = event.item ? readToolCallFromItem(event.item) : undefined;
  const key = keys[0] ?? 'tool-0';
  const toolCall: ResponsesToolCallState = {
    id: itemCall?.id ?? key,
    toolCallId: itemCall?.toolCallId ?? key,
    toolName: itemCall?.toolName ?? '',
    argsChunks: itemCall?.args ? [itemCall.args] : [],
    started: false,
    completed: false,
  };

  state.toolCalls.set(key, toolCall);
  registerToolCallAliases(state, key, keys);
  return toolCall;
}

// info 产出工具输入开始事件
function* startToolInput(
  toolCall: ResponsesToolCallState,
): Iterable<LanguageModelV3StreamPart> {
  if (toolCall.started) {
    return;
  }

  yield {
    type: 'tool-input-start',
    id: toolCall.toolCallId,
    toolName: toolCall.toolName,
  };
  toolCall.started = true;
}

// info 结束工具调用并产出最终 tool-call
function* finishToolCall(
  toolCall: ResponsesToolCallState,
): Iterable<LanguageModelV3StreamPart> {
  if (toolCall.completed || !toolCall.started) {
    return;
  }

  yield {
    type: 'tool-input-end',
    id: toolCall.toolCallId,
  };

  yield {
    type: 'tool-call',
    toolCallId: toolCall.toolCallId,
    toolName: toolCall.toolName,
    input: joinToolArgs(toolCall) || '{}',
  };
  toolCall.completed = true;
}

// info 处理 Responses SSE 单个事件
export function* handleResponsesEvent(
  event: ResponsesSseEvent,
  state: ResponsesStreamState,
  context?: ResponsesEventContext,
): Iterable<LanguageModelV3StreamPart> {
  switch (event.type) {
    case 'response.created':
      if (event.response?.id || event.response?.model) {
        yield {
          type: 'response-metadata',
          id: event.response.id,
          modelId: event.response.model,
        };
      }
      return;

    case 'response.output_text.delta':
      if (!event.delta) {
        return;
      }
      if (!state.textStarted) {
        yield { type: 'text-start', id: state.textId };
        state.textStarted = true;
      }
      yield { type: 'text-delta', id: state.textId, delta: event.delta };
      return;

    case 'response.output_text.done':
      if (state.textStarted && !state.textEnded) {
        yield { type: 'text-end', id: state.textId };
        state.textEnded = true;
      }
      return;

    // info 思考摘要增量（o 系/GPT-5 Responses 流式；
    // info response.reasoning_summary_text.delta → onThinkingDelta；含 reasoning_text 变体）
    case 'response.reasoning_summary_text.delta':
    case 'response.reasoning_text.delta': {
      if (!event.delta) {
        return;
      }
      if (!state.reasoningStarted) {
        yield { type: 'reasoning-start', id: state.reasoningId };
        state.reasoningStarted = true;
        state.reasoningStartedAt = Date.now();
      }
      yield {
        type: 'reasoning-delta',
        id: state.reasoningId,
        delta: event.delta,
      };
      return;
    }

    // info 顶层 error 帧（部分网关中途报错时流「正常」结束、无 usage 无结论——显式上报终止）
    case 'error': {
      state.finishReason = mapFinishReason('failed');
      yield createErrorPart(
        buildInBandStreamError(event.error ?? { message: 'Responses API 流式错误' }, context),
      );
      return;
    }

    case 'response.output_item.added': {
      if (!event.item) {
        return;
      }
      const itemCall = readToolCallFromItem(event.item);
      if (!itemCall) {
        return;
      }
      const toolCall = ensureToolCallState(state, event);
      toolCall.id = itemCall.id;
      toolCall.toolCallId = itemCall.toolCallId;
      toolCall.toolName = itemCall.toolName;
      bindToolCallState(state, toolCall, event);
      if (itemCall.args && toolCall.argsChunks.length === 0) {
        replaceToolArgs(toolCall, itemCall.args);
      }
      return;
    }

    case 'response.function_call_arguments.delta': {
      const toolCall = ensureToolCallState(state, event);
      yield* startToolInput(toolCall);
      if (event.delta) {
        appendToolArgs(toolCall, event.delta);
        yield {
          type: 'tool-input-delta',
          id: toolCall.toolCallId,
          delta: event.delta,
        };
      }
      return;
    }

    case 'response.function_call_arguments.done': {
      const toolCall = ensureToolCallState(state, event);
      if (typeof event.arguments === 'string') {
        replaceToolArgs(toolCall, event.arguments);
      }
      yield* startToolInput(toolCall);
      yield* finishToolCall(toolCall);
      return;
    }

    case 'response.output_item.done': {
      if (!event.item) {
        return;
      }
      // info 原生压缩项：经解析/校验内核确认唯一性与保留内容，不当作工具调用继续下发
      if (event.item.type === 'compaction') {
        const parsed = parseCompactionOutputItems([
          { type: 'response.output_item.done', item: event.item },
        ]);
        const validation = validateCompactionItems(parsed.items, undefined, false);
        if (!validation.ok) {
          aiLogger.warn(`[responses] 原生压缩项校验失败: ${validation.reason ?? 'unknown'}`);
          return;
        }
        aiLogger.info(
          `[responses] 原生压缩项: summaryLen=${
            typeof event.item.summary === 'string' ? event.item.summary.length : 0
          }`,
        );
        return;
      }
      const itemCall = readToolCallFromItem(event.item);
      if (!itemCall) {
        // info 思考项完成且携带密文（include 生效）：以整项 JSON 走签名槽下发，
        // info 回放时按整项重建 reasoning 输入项（id/encrypted_content 必须成对回传）；
        // info 若此前无摘要增量，借 done 项自带 summary 首吐文本，避免空文本签名块被落库侧丢弃
        if (event.item.type === 'reasoning') {
          const encrypted = event.item.encrypted_content;
          if (typeof encrypted === 'string' && encrypted) {
            const alreadyStarted = state.reasoningStarted;
            if (!alreadyStarted) {
              yield { type: 'reasoning-start', id: state.reasoningId };
              state.reasoningStarted = true;
              state.reasoningStartedAt = Date.now();
            }
            yield {
              type: 'reasoning-delta',
              id: state.reasoningId,
              delta: alreadyStarted ? '' : readReasoningSummaryText(event.item),
              providerMetadata: { openai: { reasoningItem: event.item } },
            } as LanguageModelV3StreamPart;
          }
        }
        return;
      }
      const toolCall = ensureToolCallState(state, event);
      toolCall.id = itemCall.id;
      toolCall.toolCallId = itemCall.toolCallId;
      toolCall.toolName = itemCall.toolName;
      bindToolCallState(state, toolCall, event);
      if (itemCall.args) {
        replaceToolArgs(toolCall, itemCall.args);
      }
      yield* startToolInput(toolCall);
      yield* finishToolCall(toolCall);
      return;
    }

    case 'response.completed':
      state.finishReason = mapFinishReason(event.response?.status ?? 'completed');
      state.usage = buildUsage(event.response?.usage);
      return;

    case 'response.incomplete': {
      state.finishReason = mapFinishReason('incomplete');
      state.usage = buildUsage(event.response?.usage);
      // info 未完成但携带结构化失败明细时按 in-band 错误上报，避免静默按长度截断收尾
      if (event.status_details?.error) {
        yield createErrorPart(buildInBandStreamError(event.status_details.error, context));
      }
      return;
    }

    case 'response.failed': {
      state.finishReason = mapFinishReason('failed');
      // info 失败载荷可能落在 response.error 或 status_details.error，二者统一归入 in-band 错误
      const failure =
        event.response?.error ??
        event.status_details?.error ??
        { message: 'Responses API 调用失败', code: event.response?.status };
      yield createErrorPart(buildInBandStreamError(failure, context));
      return;
    }

    default:
      return;
  }
}

/**
 * 流收尾：补齐未关闭的文本/思考块、落定在途工具调用，并产出 finish。
 * SSE 解析与 WebSocket 帧解码共用，保证两条传输的事件归一完全一致。
 */
export function* finalizeResponsesStream(
  state: ResponsesStreamState,
): Iterable<LanguageModelV3StreamPart> {
  if (state.textStarted && !state.textEnded) {
    yield {
      type: 'text-end',
      id: state.textId,
    };
  }

  if (state.reasoningStarted) {
    const durationMs =
      state.reasoningStartedAt !== undefined
        ? Math.max(0, Date.now() - state.reasoningStartedAt)
        : undefined;
    yield {
      type: 'reasoning-end',
      id: state.reasoningId,
      ...(durationMs !== undefined
        ? { providerMetadata: buildThinkingDurationMetadata(durationMs) }
        : {}),
    };
    state.reasoningStarted = false;
    state.reasoningStartedAt = undefined;
  }

  for (const toolCall of state.toolCalls.values()) {
    yield* finishToolCall(toolCall);
  }

  yield {
    type: 'finish',
    usage: state.usage,
    finishReason: state.finishReason,
  };
}

// info 解析 OpenAI Responses API SSE 流
export async function* parseResponsesSseStream(
  response: Response,
): AsyncIterable<LanguageModelV3StreamPart> {
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    aiLogger.error(
      `[ResponsesSSE] HTTP ${response.status}: ${errorBody.substring(0, 500)}`,
    );
    // info HTML 错误页压成单行摘要；普通正文按原文截断
    const summary =
      summarizeHtmlErrorBody(errorBody, response.status, response.headers.get('content-type')) ??
      errorBody;
    const error = new Error(
      `HTTP ${response.status}: ${summary.substring(0, 200)}`,
    );
    // info 429 零额度头不随持久化轮次保留，写入消息供重试裁决与用户提示识别
    const zeroAllowanceHeader =
      response.status === 429 ? getZeroRateLimitHeader(response.headers) : undefined;
    if (zeroAllowanceHeader) {
      error.message += ` ${formatZeroAllowanceNotice(zeroAllowanceHeader)}`;
    }
    // info B-P2-9: 附带 HTTP 状态码 — 与 nativeSseParser 一致，
    // info 使 429/401 能触发 Key 轮转、4xx 能被 shouldRetry 永久性排除（此前兜底分支无状态码，
    // info 会被未知错误策略重试 3 次且轮转失效）
    (error as unknown as Record<string, unknown>).statusCode = response.status;
    (error as unknown as Record<string, unknown>).status = response.status;
    (error as unknown as Record<string, unknown>).headers = response.headers;
    yield createErrorPart(error);
    return;
  }

  if (!response.body) {
    aiLogger.error('[ResponsesSSE] 响应体为空');
    yield createErrorPart(new Error('响应体为空'));
    return;
  }

  const state = createStreamState();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  // info 是否自然读完（false 表示提前终止/中止，收尾需显式取消底层流释放连接）
  let naturallyEnded = false;

  // info 处理一个完整 SSE 事件块（块间以空行分隔），多行 data 按规范以 \n 拼接后解析
  function* handleEventBlock(block: string): Generator<LanguageModelV3StreamPart, void> {
    const trimmed = block.trim();
    if (!trimmed) {
      return;
    }

    // info 提取所有 data: 行（兼容 "data: " 与 "data:" 两种前缀）
    const dataLines: string[] = [];
    for (const rawLine of trimmed.split('\n')) {
      if (rawLine.startsWith('data: ')) {
        dataLines.push(rawLine.slice(6).replace(/\r$/, ''));
      } else if (rawLine.startsWith('data:')) {
        dataLines.push(rawLine.slice(5).replace(/\r$/, ''));
      }
    }

    // info 多行 data 按 SSE 规范以 \n 拼接为一条
    const joinedData = dataLines.join('\n');
    if (!joinedData || joinedData === '[DONE]') {
      return;
    }

    let parsed: ResponsesSseEvent;
    try {
      parsed = JSON.parse(joinedData) as ResponsesSseEvent;
    } catch (error) {
      aiLogger.warn(
        `[ResponsesSSE] JSON 解析失败: ${String(error)}, data=${joinedData.substring(0, 200)}`,
      );
      return;
    }

    const parts = handleResponsesEvent(parsed, state, { headers: response.headers });
    for (const part of parts) {
      yield part;
    }
  }

  yield {
    type: 'stream-start',
    warnings: [],
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        naturallyEnded = true;
        break;
      }

      // info 统一将 CRLF 规范化为 LF，避免 \r\n\r\n 无法按 \n\n 分割
      const text = decoder.decode(value, { stream: true });
      buffer += text.replace(/\r\n/g, '\n');
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const event of events) {
        yield* handleEventBlock(event);
      }

      // info B-P2-13: 分帧 buffer 无界增长防御 — 与 nativeSseParser 一致
      if (buffer.length > MAX_SSE_BUFFER_CHARS) {
        aiLogger.warn(
          `[ResponsesSSE] 分帧 buffer 超过 ${MAX_SSE_BUFFER_CHARS} 字符，强制按行切分（上游可能缺少空行分隔符）`,
        );
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          yield* handleEventBlock(line);
        }
      }
    }

    // info 流结束 flush 尾部未以空行结尾的残留数据
    if (buffer.trim()) {
      yield* handleEventBlock(buffer);
      buffer = '';
    }
  } catch (error) {
    yield createErrorPart(error);
    state.finishReason = { unified: 'error', raw: 'stream_error' };
  } finally {
    // info 中止/提前终止时显式取消底层流，立即释放连接；正常读完仅需释放锁
    if (!naturallyEnded) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }

  // info 收尾（未闭合块兜底 + finish）走共享实现，WebSocket 通道同口径
  yield* finalizeResponsesStream(state);
}
