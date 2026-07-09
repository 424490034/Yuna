import type {
  JSONObject,
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from '@ai-sdk/provider';
import { aiLogger } from '../../logger';

interface ResponsesUsage {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  output_tokens_details?: {
    reasoning_tokens?: number;
  };
}

interface ResponsesSseEvent {
  type?: string;
  delta?: string;
  arguments?: string;
  item_id?: string;
  output_index?: number;
  response?: {
    id?: string;
    model?: string;
    status?: string;
    usage?: ResponsesUsage;
    error?: {
      message?: string;
      code?: string;
    };
    output?: Array<Record<string, unknown>>;
  };
  item?: Record<string, unknown>;
}

interface ResponsesToolCallState {
  id: string;
  toolCallId: string;
  toolName: string;
  argsAcc: string;
  started: boolean;
  completed: boolean;
}

interface ResponsesStreamState {
  textId: string;
  textStarted: boolean;
  textEnded: boolean;
  toolCalls: Map<string, ResponsesToolCallState>;
  toolCallAliases: Map<string, string>;
  finishReason: LanguageModelV3FinishReason;
  usage: LanguageModelV3Usage;
}

// info 将 OpenAI Responses usage 转为 AI SDK V3 usage
function buildUsage(usage?: ResponsesUsage): LanguageModelV3Usage {
  return {
    inputTokens: {
      total: usage?.input_tokens,
      noCache: usage?.input_tokens,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: usage?.output_tokens,
      text: usage?.output_tokens,
      reasoning: usage?.output_tokens_details?.reasoning_tokens,
    },
    raw: usage as unknown as JSONObject,
  };
}

// info 创建默认 Responses stream 状态
function createStreamState(): ResponsesStreamState {
  return {
    textId: 'text-0',
    textStarted: false,
    textEnded: false,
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
    argsAcc: itemCall?.args ?? '',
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
    input: toolCall.argsAcc || '{}',
  };
  toolCall.completed = true;
}

// info 处理 Responses SSE 单个事件
function* handleResponsesEvent(
  event: ResponsesSseEvent,
  state: ResponsesStreamState,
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
      if (itemCall.args && !toolCall.argsAcc) {
        toolCall.argsAcc = itemCall.args;
      }
      return;
    }

    case 'response.function_call_arguments.delta': {
      const toolCall = ensureToolCallState(state, event);
      yield* startToolInput(toolCall);
      if (event.delta) {
        toolCall.argsAcc += event.delta;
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
        toolCall.argsAcc = event.arguments;
      }
      yield* startToolInput(toolCall);
      yield* finishToolCall(toolCall);
      return;
    }

    case 'response.output_item.done': {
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
      if (itemCall.args) {
        toolCall.argsAcc = itemCall.args;
      }
      yield* startToolInput(toolCall);
      yield* finishToolCall(toolCall);
      return;
    }

    case 'response.completed':
      state.finishReason = mapFinishReason(event.response?.status ?? 'completed');
      state.usage = buildUsage(event.response?.usage);
      return;

    case 'response.incomplete':
      state.finishReason = mapFinishReason('incomplete');
      state.usage = buildUsage(event.response?.usage);
      return;

    case 'response.failed':
      state.finishReason = mapFinishReason('failed');
      yield createErrorPart(
        new Error(event.response?.error?.message ?? 'Responses API 调用失败'),
      );
      return;

    default:
      return;
  }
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
    yield createErrorPart(
      new Error(`HTTP ${response.status}: ${errorBody.substring(0, 200)}`),
    );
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

  yield {
    type: 'stream-start',
    warnings: [],
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const event of events) {
        const trimmed = event.trim();
        if (!trimmed) {
          continue;
        }

        const dataLines = trimmed
          .split('\n')
          .filter((line) => line.startsWith('data: '))
          .map((line) => line.slice(6));

        for (const dataLine of dataLines) {
          if (!dataLine || dataLine === '[DONE]') {
            continue;
          }

          let parsed: ResponsesSseEvent;
          try {
            parsed = JSON.parse(dataLine) as ResponsesSseEvent;
          } catch (error) {
            aiLogger.warn(
              `[ResponsesSSE] JSON 解析失败: ${String(error)}, data=${dataLine.substring(0, 200)}`,
            );
            continue;
          }

          yield* handleResponsesEvent(parsed, state);
        }
      }
    }
  } catch (error) {
    yield createErrorPart(error);
    state.finishReason = { unified: 'error', raw: 'stream_error' };
  } finally {
    reader.releaseLock();
  }

  if (state.textStarted && !state.textEnded) {
    yield {
      type: 'text-end',
      id: state.textId,
    };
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
