import type {
  JSONObject,
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from '@ai-sdk/provider';
import { aiLogger } from '../../logger';

// info B-P2-13: SSE 分帧 buffer 上限（字符）— 超过后强制按行切分，防止无界增长
const MAX_SSE_BUFFER_CHARS = 1024 * 1024;

interface SseDeltaToolCall {
  index: number;
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface SseChunk {
  id?: string;
  model?: string;
  choices?: Array<{
    index: number;
    delta?: {
      content?: string;
      reasoning_content?: string;
      tool_calls?: SseDeltaToolCall[];
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

interface ToolCallState {
  id: string;
  name: string;
  argsAcc: string;
  started: boolean;
}

interface StreamState {
  textId: string;
  textStarted: boolean;
  reasoningId: string;
  reasoningStarted: boolean;
  toolCalls: Map<number, ToolCallState>;
  finishReason: LanguageModelV3FinishReason;
  usage: LanguageModelV3Usage;
}

function mapFinishReason(raw: string | null | undefined): LanguageModelV3FinishReason {
  switch (raw) {
    case 'stop':
      return { unified: 'stop', raw };
    case 'length':
      return { unified: 'length', raw };
    case 'content_filter':
      return { unified: 'content-filter', raw };
    case 'tool_calls':
      return { unified: 'tool-calls', raw };
    case 'error':
      return { unified: 'error', raw };
    default:
      return { unified: 'other', raw: raw ?? undefined };
  }
}

function createEmptyUsage(): LanguageModelV3Usage {
  return {
    inputTokens: {
      total: undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: undefined,
      text: undefined,
      reasoning: undefined,
    },
  };
}

function createStreamState(): StreamState {
  return {
    textId: 'text-0',
    textStarted: false,
    reasoningId: 'reasoning-0',
    reasoningStarted: false,
    toolCalls: new Map(),
    finishReason: { unified: 'other', raw: undefined },
    usage: createEmptyUsage(),
  };
}

function createErrorPart(error: unknown): LanguageModelV3StreamPart {
  return {
    type: 'error',
    error,
  };
}

export async function* parseSseStream(
  response: Response,
): AsyncIterable<LanguageModelV3StreamPart> {
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    aiLogger.error(
      `[NativeSSE] HTTP ${response.status}: ${errorBody.substring(0, 500)}`,
    );

    // info 尝试从 JSON error body 提取可读的 message 字段
    let userMessage = `HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(errorBody) as { error?: { message?: string; code?: string } };
      if (parsed?.error?.message) {
        userMessage = `HTTP ${response.status}: ${parsed.error.message}`;
      }
    } catch {
      // info 非 JSON 或解析失败，使用原始 body
      userMessage = `HTTP ${response.status}: ${errorBody.substring(0, 200)}`;
    }

    const error = new Error(userMessage);
    // info 保留 HTTP 状态码供下游 classifyStreamError 识别（429→RATE_LIMITED 等）
    (error as unknown as Record<string, unknown>).statusCode = response.status;
    (error as unknown as Record<string, unknown>).status = response.status;
    yield createErrorPart(error);
    return;
  }

  if (!response.body) {
    aiLogger.error('[NativeSSE] 响应体为空');
    yield createErrorPart(new Error('响应体为空'));
    return;
  }

  const state = createStreamState();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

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

    let chunk: SseChunk;
    try {
      chunk = JSON.parse(joinedData) as SseChunk;
    } catch (error) {
      aiLogger.warn(
        `[NativeSSE] JSON 解析失败: ${String(error)}, data=${joinedData.substring(0, 200)}`,
      );
      return;
    }

    if (chunk.usage) {
      state.usage = {
        inputTokens: {
          total: chunk.usage.prompt_tokens,
          noCache: chunk.usage.prompt_tokens,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: {
          total: chunk.usage.completion_tokens,
          text: chunk.usage.completion_tokens,
          reasoning: undefined,
        },
        raw: chunk.usage as unknown as JSONObject,
      };
    }

    for (const choice of chunk.choices ?? []) {
      const delta = choice.delta;
      if (!delta) {
        continue;
      }

      if (typeof delta.content === 'string' && delta.content.length > 0) {
        if (!state.textStarted) {
          yield {
            type: 'text-start',
            id: state.textId,
          };
          state.textStarted = true;
        }

        yield {
          type: 'text-delta',
          id: state.textId,
          delta: delta.content,
        };
      }

      if (
        typeof delta.reasoning_content === 'string' &&
        delta.reasoning_content.length > 0
      ) {
        if (!state.reasoningStarted) {
          yield {
            type: 'reasoning-start',
            id: state.reasoningId,
          };
          state.reasoningStarted = true;
        }

        yield {
          type: 'reasoning-delta',
          id: state.reasoningId,
          delta: delta.reasoning_content,
        };
      }

      for (const toolCall of delta.tool_calls ?? []) {
        let toolCallState = state.toolCalls.get(toolCall.index);

        if (!toolCallState) {
          toolCallState = {
            id: toolCall.id ?? `tool-${toolCall.index}`,
            name: toolCall.function?.name ?? '',
            argsAcc: '',
            started: false,
          };
          state.toolCalls.set(toolCall.index, toolCallState);
        }

        if (toolCall.id && !toolCallState.started) {
          // info B-P2-8: 仅首次产出 start 前可更新 id — start 后冻结，
          // info 保证 tool-input-start/delta/end 的 id 全链路一致（AI SDK 要求 start/delta/end id 相同）
          toolCallState.id = toolCall.id;
        }
        if (toolCall.function?.name) {
          toolCallState.name = toolCall.function.name;
        }

        const deltaArguments = toolCall.function?.arguments ?? '';
        if (!deltaArguments) {
          continue;
        }

        if (!toolCallState.started) {
          yield {
            type: 'tool-input-start',
            id: toolCallState.id,
            toolName: toolCallState.name,
          };
          toolCallState.started = true;
        }

        toolCallState.argsAcc += deltaArguments;
        yield {
          type: 'tool-input-delta',
          id: toolCallState.id,
          delta: deltaArguments,
        };
      }

      if (choice.finish_reason) {
        state.finishReason = mapFinishReason(choice.finish_reason);
      }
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

      // info B-P2-13: 分帧 buffer 无界增长防御 — 上游持续输出 data 行但无空行分隔时，
      // info buffer 会无限增长；超过上限后按行强制切分（单行 data 可被 handleEventBlock 解析）
      if (buffer.length > MAX_SSE_BUFFER_CHARS) {
        aiLogger.warn(
          `[NativeSSE] 分帧 buffer 超过 ${MAX_SSE_BUFFER_CHARS} 字符，强制按行切分（上游可能缺少空行分隔符）`,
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
    reader.releaseLock();
  }

  if (state.textStarted) {
    yield {
      type: 'text-end',
      id: state.textId,
    };
  }

  if (state.reasoningStarted) {
    yield {
      type: 'reasoning-end',
      id: state.reasoningId,
    };
  }

  for (const toolCallState of state.toolCalls.values()) {
    if (toolCallState.started) {
      yield {
        type: 'tool-input-end',
        id: toolCallState.id,
      };

      yield {
        type: 'tool-call',
        toolCallId: toolCallState.id,
        toolName: toolCallState.name,
        input: toolCallState.argsAcc,
      };
    }
  }

  yield {
    type: 'finish',
    usage: state.usage,
    finishReason: state.finishReason,
  };
}
