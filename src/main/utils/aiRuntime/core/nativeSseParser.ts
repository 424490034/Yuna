import type {
  JSONObject,
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from '@ai-sdk/provider';
import { aiLogger } from '../../logger';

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

          let chunk: SseChunk;
          try {
            chunk = JSON.parse(dataLine) as SseChunk;
          } catch (error) {
            aiLogger.warn(
              `[NativeSSE] JSON 解析失败: ${String(error)}, data=${dataLine.substring(0, 200)}`,
            );
            continue;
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

              if (toolCall.id) {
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
      }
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
